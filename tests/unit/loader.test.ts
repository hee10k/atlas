import assert from "node:assert/strict";
import { test } from "node:test";
import { createTopicLoader, LoadError, type Manifest } from "../../src/loader.ts";

const manifest: Manifest = {
  version: "0123456789abcdef",
  topics: { k8s: { file: "topics/k8s.json", hash: "fedcba9876543210", bytes: 10 } },
};

type Handler = (url: string, init: RequestInit) => Promise<Response>;

function fakeFetch(handler: Handler): typeof fetch {
  return ((input: string | URL, init?: RequestInit) => handler(String(input), init ?? {})) as typeof fetch;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

test("주제를 읽으면 캐시하고 두 번째 호출은 요청하지 않는다", async () => {
  const urls: string[] = [];
  const loader = createTopicLoader({
    manifest,
    base: "https://example.test/atlas/",
    fetchImpl: fakeFetch(async (url) => {
      urls.push(url);
      return jsonResponse({ topic: { id: "k8s" } });
    }),
  });
  const a = await loader.load("k8s");
  const b = await loader.load("k8s");
  assert.deepEqual(a, { topic: { id: "k8s" } });
  assert.strictEqual(a, b);
  assert.deepEqual(urls, ["https://example.test/atlas/topics/k8s.json"]);
});

test("목록에 없는 주제는 unknown 오류다", async () => {
  const loader = createTopicLoader({ manifest, base: "https://example.test/", fetchImpl: fakeFetch(async () => jsonResponse({})) });
  await assert.rejects(loader.load("nope"), (e: unknown) => e instanceof LoadError && e.kind === "unknown");
});

test("HTTP 오류는 http, 네트워크 오류는 network, JSON 오류는 parse다", async () => {
  const http = createTopicLoader({ manifest, base: "https://example.test/", fetchImpl: fakeFetch(async () => new Response("", { status: 404 })) });
  await assert.rejects(http.load("k8s"), (e: unknown) => e instanceof LoadError && e.kind === "http");

  const network = createTopicLoader({ manifest, base: "https://example.test/", fetchImpl: fakeFetch(async () => { throw new TypeError("boom"); }) });
  await assert.rejects(network.load("k8s"), (e: unknown) => e instanceof LoadError && e.kind === "network");

  const parse = createTopicLoader({ manifest, base: "https://example.test/", fetchImpl: fakeFetch(async () => new Response("{", { status: 200 })) });
  await assert.rejects(parse.load("k8s"), (e: unknown) => e instanceof LoadError && e.kind === "parse");
});

test("취소된 요청은 aborted다", async () => {
  const ac = new AbortController();
  ac.abort();
  const loader = createTopicLoader({
    manifest,
    base: "https://example.test/",
    fetchImpl: fakeFetch(async () => jsonResponse({})),
  });
  // 실제 fetch는 취소된 신호를 받으면 요청을 보내지 않고 거부한다. 가짜 fetch도 같은 동작을 흉내 낸다.
  const aborted = createTopicLoader({
    manifest,
    base: "https://example.test/",
    fetchImpl: fakeFetch(async (_url, init) => {
      if (init.signal?.aborted) throw new DOMException("aborted", "AbortError");
      return jsonResponse({});
    }),
  });
  await assert.rejects(aborted.load("k8s", ac.signal), (e: unknown) => e instanceof LoadError && e.kind === "aborted");
});

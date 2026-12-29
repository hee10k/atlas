import assert from "node:assert/strict";
import { test } from "node:test";
import { createTopicLoader, LoadError, type Manifest } from "../../src/loader.ts";
import { contentHash } from "../../scripts/manifest.ts";

const topic = JSON.stringify({ topic: { id: "k8s" } });
const guide = { nodes: { user: { detail: "해설" } }, edges: { "user--cluster": "요청을 보냅니다." } };
const asset = (file: string, text: string) => ({ file, hash: contentHash(text), bytes: Buffer.byteLength(text) });
const manifest: Manifest = {
  version: "0123456789abcdef",
  topics: {
    k8s: {
      ...asset("topics/k8s.json", topic),
      title: "Kubernetes", root: "C1-01", mapCount: 1,
      guides: { "C1-01": asset("guides/k8s/C1-01.json", JSON.stringify(guide)) },
    },
  },
  search: asset("search-index.json", "{}"),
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

  const parse = createTopicLoader({
    manifest: { ...manifest, topics: { k8s: { ...manifest.topics.k8s, ...asset("topics/k8s.json", "{") } } },
    base: "https://example.test/",
    fetchImpl: fakeFetch(async () => new Response("{")),
  });
  await assert.rejects(parse.load("k8s"), (e: unknown) => e instanceof LoadError && e.kind === "parse");
});

test("크기가 같은 이전 버전은 캐시하지 않고 다음 요청으로 복구한다", async () => {
  let stale = true;
  const loader = createTopicLoader({
    manifest, base: "https://example.test/",
    fetchImpl: fakeFetch(async () => new Response(stale ? topic.replace("k8s", "old") : topic)),
  });
  await assert.rejects(loader.load("k8s"), { kind: "version" });
  assert.equal(loader.loaded("k8s"), false);
  stale = false;
  assert.equal((await loader.load("k8s")).topic.id, "k8s");
});

test("동시 해설 요청은 공유하고 실패한 해설은 다시 요청한다", async () => {
  let requests = 0;
  const loader = createTopicLoader({
    manifest, base: "https://example.test/",
    fetchImpl: fakeFetch(async () => ++requests === 1
      ? new Response("", { status: 503 })
      : jsonResponse(guide)),
  });
  const open = () => loader.loadGuide("k8s", "C1-01");
  await Promise.all([assert.rejects(open(), { kind: "http" }), assert.rejects(open(), { kind: "http" })]);
  const [a, b] = await Promise.all([open(), open()]);
  assert.equal(a.nodes.user.detail, "해설");
  assert.equal(b.edges["user--cluster"], "요청을 보냅니다.");
  assert.equal(a, b);
  assert.equal(requests, 2);
});

test("오프라인 파일에 검색 인덱스가 빠져도 외부로 요청하지 않는다", async () => {
  const loader = createTopicLoader({
    manifest, base: "file:///atlas.html", embedded: { "topics/k8s.json": topic },
    fetchImpl: fakeFetch(async () => assert.fail("오프라인 외부 요청")),
  });
  assert.equal((await loader.load("k8s")).topic.id, "k8s");
  await assert.rejects(loader.loadSearch(), { kind: "version" });
});

test("취소된 요청은 aborted다", async () => {
  const ac = new AbortController();
  ac.abort();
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

import { test } from "node:test";
import assert from "node:assert/strict";
import { readTopics } from "../../scripts/build.ts";
import { buildSearchIndex } from "../../src/search-index.ts";
import { normSearch } from "../../src/search.ts";
import { store } from "../../src/store.ts";

test("buildSearchIndex는 3개 주제의 topicTitle, sections, 한영 별칭을 포함한다", () => {
  const topics = readTopics(process.cwd());
  const index = buildSearchIndex(topics);

  assert.deepEqual(Object.keys(index), ["k8s", "network", "os"]);
  for (const id of ["k8s", "network", "os"] as const) {
    assert.ok(index[id]!.topicTitle.length > 0, `${id} topicTitle 누락`);
    assert.ok(index[id]!.sections.length >= 20, `${id} sections 수 부족: ${index[id]!.sections.length}`);
  }

  const hasTerm = (topicId: string, q: string, expectedTitle: RegExp): boolean => {
    const nq = normSearch(q);
    const t = index[topicId]!;
    return [...t.nodes, ...t.maps, ...t.sections].some(
      (item) => expectedTitle.test(item.title) && item.fields.some((f) => normSearch(f).includes(nq)),
    );
  };

  assert.ok(hasTerm("k8s", "인그레스", /Ingress/i), "인그레스 별칭으로 Ingress를 찾지 못함");
  assert.ok(hasTerm("k8s", "로드밸런서", /LoadBalancer|부하 분산|서비스/i), "로드밸런서 별칭 누락");
  assert.ok(hasTerm("os", "뮤텍스", /Mutex|뮤텍스|락|동기화/i), "뮤텍스 별칭 누락");
});

test("normSearch는 공백, 구두점, 대소문자를 무시한다", () => {
  assert.equal(normSearch("Crash-Loop_Back.Off / (Pod)"), "crashloopbackoffpod");
  assert.equal(normSearch("TCP·IP 소켓"), "tcpip소켓");
  assert.equal(normSearch("  Load Balancer  "), "loadbalancer");
});

test("store.exportJson과 importJson은 학습 기록을 왕복하고 잘못된 JSON을 거부한다", () => {
  const original = store.exportJson();
  const sample = {
    read: ["k8s/C1-01", "os/C2-04"],
    marks: ["k8s/C1-01"],
    mastery: { "k8s/C1-01": "done", "os/C2-04": "review" },
    wrongQuizzes: ["network/C2-04"],
  };
  assert.equal(store.importJson(JSON.stringify(sample)), true);
  assert.deepEqual(JSON.parse(store.exportJson()), sample);

  assert.equal(store.importJson("not-json"), false);
  assert.equal(store.importJson(JSON.stringify({ read: [], marks: [], mastery: { a: "invalid" }, wrongQuizzes: [] })), false);
  assert.equal(store.importJson(JSON.stringify({ read: [123], marks: [], mastery: {}, wrongQuizzes: [] })), false);
  assert.deepEqual(JSON.parse(store.exportJson()), sample);

  assert.equal(store.importJson(original), true);
});

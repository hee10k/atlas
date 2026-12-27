import test from "node:test";
import assert from "node:assert/strict";
import { formatBookHash, formatHash, parseBookHash, parseHash, parsePortalTarget } from "../../src/route.ts";

test("지도 주소를 읽는다", () => {
  assert.deepEqual(parseHash("#/k8s/C2-01"), { topic: "k8s", mapId: "C2-01", selection: null });
  assert.deepEqual(parseHash("#/integrated/SYS-01"), { topic: "integrated", mapId: "SYS-01", selection: null });
  assert.deepEqual(parseHash("#/integrated/L5-02"), { topic: "integrated", mapId: "L5-02", selection: null });
});

test("노드, 선, 단계 선택을 읽는다", () => {
  assert.deepEqual(parseHash("#/k8s/C2-01/node/kubelet"), { topic: "k8s", mapId: "C2-01", selection: { type: "node", id: "kubelet" } });
  assert.deepEqual(parseHash("#/k8s/C2-01/edge/apiserver--etcd"), { topic: "k8s", mapId: "C2-01", selection: { type: "edge", id: "apiserver--etcd" } });
  assert.deepEqual(parseHash("#/k8s/DYN-01/step/3"), { topic: "k8s", mapId: "DYN-01", selection: { type: "step", index: 2 } });
});

test("알 수 없는 선택 종류는 무시한다", () => {
  assert.deepEqual(parseHash("#/k8s/C2-01/bogus/x"), { topic: "k8s", mapId: "C2-01", selection: null });
});

test("빈 주소와 잘못된 주소는 null을 돌려준다", () => {
  assert.equal(parseHash(""), null);
  assert.equal(parseHash("#/k8s"), null);
});

test("주소를 만든다", () => {
  assert.equal(formatHash({ topic: "k8s", mapId: "C2-01", selection: null }), "#/k8s/C2-01");
  assert.equal(formatHash({ topic: "k8s", mapId: "DYN-01", selection: { type: "step", index: 2 } }), "#/k8s/DYN-01/step/3");
});

test("책 읽기 주소를 읽고 만든다", () => {
  assert.deepEqual(parseBookHash("#/k8s/book/ch1/sec-c2-01"), { topic: "k8s", chapterId: "ch1", sectionId: "sec-c2-01" });
  assert.deepEqual(parseBookHash("#/k8s/book/ch1"), { topic: "k8s", chapterId: "ch1" });
  assert.equal(parseBookHash("#/k8s/C2-01"), null);
  assert.equal(formatBookHash("k8s", "ch1", "sec-c2-01"), "#/k8s/book/ch1/sec-c2-01");
});

test("크로스-토픽 포털 대상을 파싱한다", () => {
  assert.deepEqual(parsePortalTarget("C2-04"), { mapId: "C2-04" });
  assert.deepEqual(parsePortalTarget("k8s:C3-01"), { topic: "k8s", mapId: "C3-01" });
  assert.deepEqual(parsePortalTarget("network:ST-01"), { topic: "network", mapId: "ST-01" });
  assert.equal(parsePortalTarget("bad topic:C2-01"), null);
  assert.equal(parsePortalTarget("k8s:INVALID"), null);
});

test("다른 주제(os, network, integrated)의 지도, 단계, 책 해시를 읽고 만든다", () => {
  assert.deepEqual(parseHash("#/os/C2-01/node/scheduler"), {
    topic: "os",
    mapId: "C2-01",
    selection: { type: "node", id: "scheduler" },
  });
  assert.deepEqual(parseHash("#/network/DYN-01/step/3"), {
    topic: "network",
    mapId: "DYN-01",
    selection: { type: "step", index: 2 },
  });
  assert.equal(formatHash({ topic: "network", mapId: "DYN-01", selection: { type: "step", index: 2 } }), "#/network/DYN-01/step/3");
  assert.deepEqual(parseHash("#/my_topic-2/C1-01"), { topic: "my_topic-2", mapId: "C1-01", selection: null });
  assert.deepEqual(parseBookHash("#/os/book/ch1/sec-sched"), { topic: "os", chapterId: "ch1", sectionId: "sec-sched" });
  assert.equal(formatBookHash("os", "ch1", "sec-sched"), "#/os/book/ch1/sec-sched");
});

test("허용되지 않는 주제 슬러그는 null을 돌려준다", () => {
  assert.equal(parseHash("#/OS/C2-01"), null);
  assert.equal(parseHash("#/../C2-01"), null);
  assert.equal(parseHash("#/bad slug/C2-01"), null);
  assert.equal(parseBookHash("#/OS/book/ch1"), null);
});

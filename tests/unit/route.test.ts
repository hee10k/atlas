import test from "node:test";
import assert from "node:assert/strict";
import { formatHash, parseHash } from "../../src/route.ts";

test("지도 주소를 읽는다", () => {
  assert.deepEqual(parseHash("#/k8s/C2-01"), { topic: "k8s", mapId: "C2-01", selection: null });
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

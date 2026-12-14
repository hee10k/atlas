import test from "node:test";
import assert from "node:assert/strict";
import { validate, type TopicInput } from "../../scripts/validate.ts";
import type { GraphDiagram, SequenceDiagram } from "../../src/types.ts";

function input(): TopicInput {
  return {
    topic: { id: "t", title: "T", root: "C1-01", levels: {}, edgeKinds: {}, glossary: {} },
    elements: {
      nodes: {
        a: { name: "A", kind: "k", summary: "설명 a", related: ["b"] },
        b: { name: "B", kind: "k", summary: "설명 b", related: [] },
        c: { name: "C", kind: "k", summary: "설명 c", related: [] },
      },
      edges: {
        "a--b": { from: "a", to: "b", label: "라벨", kind: "request", explanation: "a가 b에 요청한다" },
        "b--c": { from: "b", to: "c", label: "라벨", kind: "data", explanation: "b가 c의 데이터를 읽는다" },
        "a-->b": { from: "a", to: "b", label: "요청", kind: "request", explanation: "a가 b에 메시지를 보낸다" },
        "b-->a": { from: "b", to: "a", label: "응답", kind: "data", explanation: "b가 a에 응답한다" },
      },
    },
    maps: [
      {
        id: "C1-01", level: "context", title: "전체", order: 1, summary: "요약",
        diagram: {
          kind: "graph",
          nodes: [{ id: "a", drill: "C2-01" }, { id: "b" }, { id: "c" }],
          edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }],
        },
      },
      {
        id: "C2-01", level: "container", title: "A 내부", order: 2, summary: "요약",
        diagram: { kind: "graph", nodes: [{ id: "b", drill: "DYN-01" }, { id: "c" }], edges: [{ from: "b", to: "c" }] },
      },
      {
        id: "DYN-01", level: "detail", title: "동작", order: 3, summary: "요약",
        diagram: {
          kind: "sequence",
          participants: ["a", "b"],
          steps: [{ from: "a", to: "b" }, { from: "b", to: "a" }],
        },
      },
    ],
  };
}

const graph = (m: { diagram: unknown }): GraphDiagram => m.diagram as GraphDiagram;

test("올바른 주제는 오류가 없다", () => {
  assert.deepEqual(validate(input()), []);
});

test("없는 노드를 참조하는 선은 오류다", () => {
  const i = input();
  graph(i.maps[0]!).edges.push({ from: "a", to: "missing" });
  assert.deepEqual(validate(i), ["C1-01: 선의 끝 노드가 지도에 없다: a--missing"]);
});

test("drill 대상 지도가 없으면 오류다", () => {
  const i = input();
  graph(i.maps[0]!).nodes[1]!.drill = "C2-99";
  assert.deepEqual(validate(i), ["C1-01: 노드 b의 drill 대상 지도가 없다: C2-99"]);
});

test("선의 설명이 없으면 오류다", () => {
  const i = input();
  graph(i.maps[0]!).edges.push({ from: "a", to: "c" });
  assert.deepEqual(validate(i), ["C1-01: 선의 설명이 없다: a--c"]);
});

test("선 종류가 정의되지 않으면 오류다", () => {
  const i = input();
  i.elements.edges["a--b"]!.kind = "unknown";
  assert.deepEqual(validate(i), ["elements: 알 수 없는 선 종류다: unknown (a--b)"]);
});

test("순서 다이어그램이 detail 계층이 아니면 오류다", () => {
  const i = input();
  i.maps[2]!.level = "component";
  assert.deepEqual(validate(i), [
    "DYN-01: 계층 component과 ID 접두사가 맞지 않는다",
    "DYN-01: 순서 다이어그램은 detail 계층에만 쓸 수 있다",
  ]);
});

test("순서 단계의 보내는 쪽이 참여자가 아니면 오류다", () => {
  const i = input();
  (i.maps[2]!.diagram as SequenceDiagram).steps.push({ from: "c", to: "a" });
  assert.deepEqual(validate(i), ["DYN-01: 참여자가 아닌 단계가 있다: c"]);
});

test("순서 단계의 설명이 없으면 오류다", () => {
  const i = input();
  (i.maps[2]!.diagram as SequenceDiagram).steps.push({ from: "a", to: "b" });
  delete i.elements.edges["a-->b"];
  assert.deepEqual(validate(i), ["DYN-01: 단계의 설명이 없다: a-->b"]);
});

test("학습 순번이 중복되면 오류다", () => {
  const i = input();
  i.maps[1]!.order = 1;
  assert.deepEqual(validate(i), ["C2-01: 학습 순번 1이 중복된다"]);
});

test("시작 지도가 없으면 오류다", () => {
  const i = input();
  i.topic.root = "C9-99";
  assert.deepEqual(validate(i), ["topic.root: 지도가 없다: C9-99"]);
});

test("관련 노드가 없으면 오류다", () => {
  const i = input();
  i.elements.nodes.a!.related.push("nobody");
  assert.deepEqual(validate(i), ["elements: 노드 a의 관련 노드가 없다: nobody"]);
});

test("drill로 도달할 수 없는 지도는 오류다", () => {
  const i = input();
  delete graph(i.maps[0]!).nodes[0]!.drill;
  delete graph(i.maps[1]!).nodes[0]!.drill;
  assert.deepEqual(validate(i), [
    "C2-01: 시작 지도에서 drill로 도달할 수 없다",
    "DYN-01: 시작 지도에서 drill로 도달할 수 없다",
  ]);
});

test("상위 drill이 끊기면 그 아래 지도도 도달할 수 없다", () => {
  const i = input();
  delete graph(i.maps[0]!).nodes[0]!.drill;
  assert.deepEqual(validate(i), [
    "C2-01: 시작 지도에서 drill로 도달할 수 없다",
    "DYN-01: 시작 지도에서 drill로 도달할 수 없다",
  ]);
});

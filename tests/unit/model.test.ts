import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readTopic } from "../../scripts/validate.ts";
import { Model, type C4TreeNode } from "../../src/model.ts";
import type { TopicBundle } from "../../src/types.ts";

function flattenTree(nodes: C4TreeNode[]): C4TreeNode[] {
  const out: C4TreeNode[] = [];
  const walk = (list: C4TreeNode[]): void => {
    for (const n of list) {
      out.push(n);
      walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

for (const topicId of ["integrated", "k8s", "os", "network"]) {
  test(`${topicId} 주제의 model.tree()는 모든 지도를 중복 없이 계층 트리로 구성한다`, () => {
    const bundle = readTopic(resolve(process.cwd(), "content", "topics", topicId));
    const model = new Model(bundle);
    const roots = model.tree();
    assert.ok(roots.length >= 1);
    assert.equal(roots[0]!.map.id, bundle.topic.root);
    assert.equal(roots[0]!.depth, 0);

    const flat = flattenTree(roots);
    const ids = flat.map((n) => n.map.id);
    assert.equal(new Set(ids).size, bundle.maps.length, `${topicId}: 중복 없는 전체 지도 수 일치`);
    assert.equal(ids.length, bundle.maps.length);
    if (topicId === "integrated") {
      assert.ok(Math.max(...flat.map((n) => n.depth)) >= 4, "integrated: 5단계(depth 4) 이상 계층 깊이 확보");
    }
  });
}

test("N-단계 추상화 깊이가 5단 이상일 때도 tree()와 ladder()가 상한 절단 없이 동작한다", () => {
  const bundle: TopicBundle = {
    topic: {
      id: "deep",
      title: "Deep Atlas",
      root: "SYS-01",
      levels: {},
      layers: [
        { depth: 0, code: "L1", name: "시스템 전경" },
        { depth: 1, code: "L2", name: "도메인 구조" },
        { depth: 2, code: "L3", name: "경계면" },
        { depth: 3, code: "L4", name: "컴포넌트 내부" },
        { depth: 4, code: "L5", name: "커널·패킷 해부" },
      ],
      edgeKinds: {},
      glossary: {},
    },
    elements: {
      nodes: {
        n0: { name: "N0", kind: "계층", summary: "s", related: [] },
        n1: { name: "N1", kind: "계층", summary: "s", related: [] },
        n2: { name: "N2", kind: "계층", summary: "s", related: [] },
        n3: { name: "N3", kind: "계층", summary: "s", related: [] },
        n4: { name: "N4", kind: "계층", summary: "s", related: [] },
      },
      edges: {},
    },
    maps: [
      { id: "SYS-01", level: "context", depth: 0, order: 1, title: "L1", summary: "s", diagram: { kind: "graph", nodes: [{ id: "n0", drill: "L2-01" }], edges: [] } },
      { id: "L2-01", level: "container", depth: 1, order: 2, title: "L2", summary: "s", diagram: { kind: "graph", nodes: [{ id: "n1", drill: "L3-01" }], edges: [] } },
      { id: "L3-01", level: "component", depth: 2, order: 3, title: "L3", summary: "s", diagram: { kind: "graph", nodes: [{ id: "n2", drill: "L4-01" }], edges: [] } },
      { id: "L4-01", level: "detail", depth: 3, order: 4, title: "L4", summary: "s", diagram: { kind: "graph", nodes: [{ id: "n3", drill: "L5-01" }], edges: [] } },
      { id: "L5-01", level: "detail", depth: 4, order: 5, title: "L5", summary: "s", diagram: { kind: "graph", nodes: [{ id: "n4" }], edges: [] } },
    ],
  };

  const model = new Model(bundle);
  const flat = flattenTree(model.tree());
  assert.deepEqual(flat.map((n) => n.depth), [0, 1, 2, 3, 4]);
  const ladder = model.ladder("L3-01");
  assert.deepEqual(ladder.map((e) => e.label), ["L1", "L2", "L3", "L4", "L5"]);
  assert.equal(ladder.find((e) => e.current)?.label, "L3");
  assert.equal(ladder[4]!.map?.id, "L5-01");
});

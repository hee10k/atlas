import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readTopic } from "../../scripts/validate.ts";
import { Model, type C4TreeNode } from "../../src/model.ts";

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

for (const topicId of ["k8s", "os", "network"]) {
  test(`${topicId} 주제의 model.tree()는 모든 지도를 중복 없이 최대 4단 C4 계층 트리로 구성한다`, () => {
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
    assert.ok(flat.every((n) => n.depth >= 0 && n.depth <= 3), `${topicId}: C4 깊이 0..3 유지`);
  });
}

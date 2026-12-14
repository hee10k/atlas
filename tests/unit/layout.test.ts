import test from "node:test";
import assert from "node:assert/strict";
import { CELL, layoutGraph, type PlacedNode } from "../../src/layout.ts";
import type { EdgeRef } from "../../src/types.ts";

const ids = (nodes: PlacedNode[]): string[] => nodes.map((n) => n.id);

test("선의 방향에 따라 열을 정한다", () => {
  const edges: EdgeRef[] = [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "a", to: "c" }];
  const nodes = layoutGraph(["a", "b", "c"], edges);
  const x = Object.fromEntries(nodes.map((n) => [n.id, n.x]));
  assert.ok(x.a! < x.b! && x.b! < x.c!);
});

test("같은 열의 노드는 세로로 고르게 놓인다", () => {
  const nodes = layoutGraph(["a", "b", "c"], [{ from: "a", to: "b" }, { from: "a", to: "c" }]);
  const b = nodes.find((n) => n.id === "b")!;
  const c = nodes.find((n) => n.id === "c")!;
  assert.equal(b.x, c.x);
  assert.notEqual(b.y, c.y);
});

test("고정 좌표가 있으면 격자 칸을 픽셀로 환산해 놓는다", () => {
  const nodes = layoutGraph(["a", "b"], [{ from: "a", to: "b" }], { b: { x: 7, y: 3 } });
  const b = nodes.find((n) => n.id === "b")!;
  assert.deepEqual([b.x, b.y], [7 * (CELL.width + CELL.gapX), 3 * (CELL.height + CELL.gapY)]);
});

test("순환 구조에서도 모든 노드의 위치가 정해진다", () => {
  const nodes = layoutGraph(["a", "b", "c"], [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }]);
  assert.deepEqual(ids(nodes).sort(), ["a", "b", "c"]);
  assert.ok(nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
});

test("고정 좌표 노드는 이웃의 세로 배치에 빈 줄을 만들지 않는다", () => {
  const nodes = layoutGraph(["a", "b", "c"], [{ from: "a", to: "b" }, { from: "a", to: "c" }], { b: { x: 7, y: 3 } });
  const y = Object.fromEntries(nodes.map((n) => [n.id, n.y]));
  assert.equal(y.a, y.c);
});

test("고립된 노드는 마지막 열 다음에 놓인다", () => {
  const nodes = layoutGraph(["a", "b", "lonely"], [{ from: "a", to: "b" }]);
  const x = Object.fromEntries(nodes.map((n) => [n.id, n.x]));
  assert.ok(x.lonely! > x.b!);
});

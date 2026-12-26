import test from "node:test";
import assert from "node:assert/strict";
import { CELL, groupBounds, layoutGraph, type PlacedNode } from "../../src/layout.ts";
import { placeLabelBox, resolveBidirectionalOffset, type Box } from "../../src/graph.ts";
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

test("양방향 선(a->b, b->a)은 서로 반대 방향으로 분리되어 라벨이 겹치지 않는다", () => {
  const edgeSet = new Set(["a--b", "b--a", "a--c"]);
  const ab = resolveBidirectionalOffset("a", "b", edgeSet);
  const ba = resolveBidirectionalOffset("b", "a", edgeSet);
  const ac = resolveBidirectionalOffset("a", "c", edgeSet);
  assert.notEqual(ab, 0);
  assert.equal(ab, -ba);
  assert.equal(ac, 0);
});

test("placeLabelBox는 기존 노드 및 라벨 영역을 피해 빈 좌표를 반환한다", () => {
  const occupied: Box[] = [{ l: 100, r: 220, t: 80, b: 120 }];
  const pos = placeLabelBox(160, 100, 80, 22, occupied);
  const overlaps = !(pos.x + 40 < 100 || 220 < pos.x - 40 || pos.y + 11 < 80 || 120 < pos.y - 11);
  assert.equal(overlaps, false);

  const pos2 = placeLabelBox(160, 100, 80, 22, occupied);
  const overlapsFirst = !(pos2.x + 40 <= pos.x - 40 || pos.x + 40 <= pos2.x - 40 || pos2.y + 11 <= pos.y - 11 || pos.y + 11 <= pos2.y - 11);
  assert.equal(overlapsFirst, false);
});

test("groupBounds는 그룹 소속 노드를 감싸는 여백 사각형을 반환하고 빈 그룹은 생략한다", () => {
  const placed: PlacedNode[] = [
    { id: "a", x: 60, y: 60 },
    { id: "b", x: 420, y: 60 },
    { id: "c", x: 60, y: 240 },
  ];
  const groups = groupBounds(
    [
      { id: "g1", label: "제어 영역", tone: "blue" },
      { id: "empty", label: "빈 그룹" },
    ],
    placed,
    [{ id: "a", group: "g1" }, { id: "b", group: "g1" }, { id: "c" }],
  );
  assert.equal(groups.length, 1);
  const g = groups[0]!;
  assert.equal(g.id, "g1");
  assert.equal(g.tone, "blue");
  assert.ok(g.x < 60 && g.y < 60);
  assert.ok(g.x + g.width > 420 + CELL.width);
  assert.ok(g.y + g.height > 60 + CELL.height);
});

test("노드 카드 높이와 세로 간격은 역할 설명을 담을 만큼 충분하다", () => {
  assert.ok(CELL.height >= 92);
  assert.ok(CELL.gapY >= 76);
});

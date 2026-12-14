import type { EdgeRef, NodeRef } from "./types.ts";

export const CELL = { width: 220, height: 96, gapX: 140, gapY: 80, margin: 60 };

export interface PlacedNode {
  id: string;
  x: number;
  y: number;
}

/** 노드의 왼쪽 위 좌표를 정한다. 고정 좌표(x, y)가 있는 노드는 격자 칸의 위치로 환산한다. */
export function layoutGraph(
  ids: string[],
  edges: EdgeRef[],
  fixed: Record<string, { x: number; y: number }> = {},
): PlacedNode[] {
  const columns = new Map<string, number>();
  for (const id of ids) columns.set(id, 0);
  for (let pass = 0; pass < ids.length; pass += 1) {
    let changed = false;
    for (const { from, to } of edges) {
      if (from === to) continue;
      const next = columns.get(from)! + 1;
      if (next > columns.get(to)!) {
        columns.set(to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // 연결이 없는 노드는 가장 오른쪽 열 다음에 모아 둔다.
  const linked = new Set(edges.filter((e) => e.from !== e.to).flatMap((e) => [e.from, e.to]));
  const lastColumn = Math.max(0, ...[...columns.values()]);
  for (const id of ids) {
    if (!linked.has(id)) columns.set(id, lastColumn + 1);
  }

  // 고정 좌표가 있는 노드는 자동 열에 자리를 차지하지 않는다. 그렇지 않으면 이웃 노드가 빈 줄을 세며 어긋난다.
  const members = new Map<number, string[]>();
  for (const id of ids) {
    if (fixed[id]) continue;
    const col = columns.get(id)!;
    const list = members.get(col);
    if (list) list.push(id);
    else members.set(col, [id]);
  }
  const maxRows = Math.max(1, ...[...members.values()].map((m) => m.length));

  return ids.map((id) => {
    if (fixed[id]) return { id, x: fixed[id]!.x * (CELL.width + CELL.gapX), y: fixed[id]!.y * (CELL.height + CELL.gapY) };
    const col = columns.get(id)!;
    const rows = members.get(col)!;
    const row = rows.indexOf(id);
    const offset = ((maxRows - rows.length) / 2) * (CELL.height + CELL.gapY);
    return {
      id,
      x: CELL.margin + col * (CELL.width + CELL.gapX),
      y: CELL.margin + offset + row * (CELL.height + CELL.gapY),
    };
  });
}

export function boundsOf(nodes: PlacedNode[]): { width: number; height: number } {
  const width = Math.max(0, ...nodes.map((n) => n.x + CELL.width)) + CELL.margin;
  const height = Math.max(0, ...nodes.map((n) => n.y + CELL.height)) + CELL.margin;
  return { width, height };
}

export function fixedOf(nodes: NodeRef[]): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  for (const node of nodes) {
    if (node.x !== undefined && node.y !== undefined) out[node.id] = { x: node.x, y: node.y };
  }
  return out;
}

import { DEFAULT_LEVELS, edgeId, type EdgeInfo, type Level, type Map, type NodeRef, type TopicBundle } from "./types.ts";

// `Map`은 콘텐츠의 지도 타입이다. 내장 Map은 다른 이름으로 쓴다.
const BuiltInMap = globalThis.Map;

export const LEVEL_ORDER: Record<Level, number> = {
  context: 0, container: 1, component: 2, detail: 3,
};

export const LEVEL_LADDER: readonly { level: Level; label: string }[] = [
  { level: "context", label: "L1" },
  { level: "container", label: "L2" },
  { level: "component", label: "L3" },
  { level: "detail", label: "L4" },
];

export interface LadderEntry {
  level: Level;
  label: string;
  map: Map | null;
  current: boolean;
}

export class Model {
  private readonly byId: globalThis.Map<string, Map>;

  readonly bundle: TopicBundle;

  constructor(bundle: TopicBundle) {
    this.bundle = bundle;
    this.byId = new BuiltInMap(bundle.maps.map((m) => [m.id, m] as const));
  }

  map(id: string): Map {
    const map = this.byId.get(id);
    if (!map) throw new Error(`지도가 없다: ${id}`);
    return map;
  }

  levelName(level: Level): string {
    const name = this.bundle.topic.levels[level] ?? DEFAULT_LEVELS[level];
    return `${name.name} · ${name.c4}`;
  }

  /** 학습 순번 순서로 정렬한 지도 목록. 계층, 순번 순으로 정렬한다. */
  ordered(): Map[] {
    return [...this.bundle.maps].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.order - b.order);
  }

  /** 시작 지도부터 이 지도까지의 경로. 첫 항목은 항상 시작 지도다. */
  crumbs(mapId: string): Map[] {
    const root = this.bundle.topic.root;
    if (mapId === root) return [this.map(root)];
    const prev = new BuiltInMap<string, string | null>([[root, null]]);
    const queue = [root];
    while (queue.length) {
      const current = queue.shift()!;
      const map = this.map(current);
      if (map.diagram.kind !== "graph") continue;
      for (const node of map.diagram.nodes) {
        if (!node.drill || prev.has(node.drill)) continue;
        prev.set(node.drill, current);
        if (node.drill === mapId) {
          const path: Map[] = [];
          for (let id: string | null = mapId; id !== null; id = prev.get(id) ?? null) path.unshift(this.map(id));
          return path;
        }
        queue.push(node.drill);
      }
    }
    return [this.map(mapId)];
  }

  /** 현재 지도의 상위·하위 drill 사다리를 따라 L1~L4 계층별 이동 대상을 찾는다. */
  ladder(mapId: string): LadderEntry[] {
    const current = this.map(mapId);
    const byLevel = new BuiltInMap<Level, Map>();
    for (const ancestor of this.crumbs(mapId)) byLevel.set(ancestor.level, ancestor);

    const visited = new Set<string>([mapId]);
    const queue: string[] = [mapId];
    while (queue.length) {
      const id = queue.shift()!;
      const map = this.map(id);
      if (map.diagram.kind !== "graph") continue;
      for (const node of map.diagram.nodes) {
        if (!node.drill || visited.has(node.drill)) continue;
        visited.add(node.drill);
        const child = this.map(node.drill);
        if (!byLevel.has(child.level)) byLevel.set(child.level, child);
        queue.push(node.drill);
      }
    }

    return LEVEL_LADDER.map(({ level, label }) => ({
      level,
      label,
      map: byLevel.get(level) ?? null,
      current: current.level === level,
    }));
  }

  /** 이 노드가 하위 지도를 가진 상위 지도와 그 지도 안의 노드 참조를 찾는다. */
  parentOf(mapId: string): { map: Map; node: NodeRef } | null {
    const crumbs = this.crumbs(mapId);
    if (crumbs.length < 2) return null;
    const parent = crumbs[crumbs.length - 2]!;
    if (parent.diagram.kind !== "graph") return null;
    const node = parent.diagram.nodes.find((n) => n.drill === mapId);
    return node ? { map: parent, node } : null;
  }

  /** 지도 위 노드에 닿는 선. 방향은 노드가 받는 쪽이면 in, 보내는 쪽이면 out이다. */
  touchingEdges(mapId: string, nodeId: string): { id: string; direction: "in" | "out"; info: EdgeInfo }[] {
    const map = this.map(mapId);
    if (map.diagram.kind !== "graph") return [];
    return map.diagram.edges
      .filter((e) => e.from === nodeId || e.to === nodeId)
      .map((e) => ({
        id: edgeId(e.from, e.to),
        direction: e.from === nodeId ? "out" : "in",
        info: this.bundle.elements.edges[edgeId(e.from, e.to)]!,
      }));
  }

  /** 이 노드가 다른 지도에도 나타나면 그 지도들을 돌려준다. 현재 지도는 제외한다. */
  otherMaps(mapId: string, nodeId: string): Map[] {
    return this.bundle.maps.filter(
      (m) => m.id !== mapId && m.diagram.kind === "graph" && m.diagram.nodes.some((n) => n.id === nodeId),
    );
  }

  /** 이 노드가 나오는 지도 중 학습 순번이 가장 빠른 지도. 없으면 null. */
  findNode(id: string): string | null {
    const hit = this.ordered().find((m) => m.diagram.kind === "graph" && m.diagram.nodes.some((n) => n.id === id));
    return hit ? hit.id : null;
  }
}

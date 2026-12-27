import { DEFAULT_LEVELS, edgeId, type EdgeInfo, type Level, type Map, type NodeRef, type TopicBundle } from "./types.ts";

// `Map`은 콘텐츠의 지도 타입이다. 내장 Map은 다른 이름으로 쓴다.
const BuiltInMap = globalThis.Map;

export const LEVEL_ORDER: Record<Level, number> = {
  context: 0, container: 1, component: 2, detail: 3,
};

const DEPTH_TO_FALLBACK_LEVEL: readonly Level[] = ["context", "container", "component", "detail"];

export interface LadderEntry {
  depth: number;
  level: Level;
  label: string;
  name: string;
  map: Map | null;
  current: boolean;
}

export interface C4TreeNode {
  map: Map;
  depth: number;
  parentNodeName?: string;
  children: C4TreeNode[];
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

  /** 지도의 추상화 깊이(0부터 시작). 명시적 depth가 없으면 기존 level 기본 깊이를 쓴다. */
  depthOf(map: Map): number {
    return map.depth ?? LEVEL_ORDER[map.level];
  }

  /** 지도의 짧은 계층 코드 (예: L1, L2, ..., L6). */
  layerCode(map: Map): string {
    const d = this.depthOf(map);
    const meta = this.bundle.topic.layers?.find((l) => l.depth === d);
    return meta?.code ?? `L${d + 1}`;
  }

  /** 지도의 계층 표시 이름. */
  layerName(map: Map): string {
    if (map.layerLabel) return map.layerLabel;
    const d = this.depthOf(map);
    const meta = this.bundle.topic.layers?.find((l) => l.depth === d);
    if (meta) return meta.subtitle ? `${meta.name} · ${meta.subtitle}` : meta.name;
    return this.levelName(map.level);
  }

  levelName(level: Level): string {
    const name = this.bundle.topic.levels[level] ?? DEFAULT_LEVELS[level];
    return `${name.name} · ${name.c4}`;
  }

  /** 학습 순번 순서로 정렬한 지도 목록. 추상화 깊이, 순번 순으로 정렬한다. */
  ordered(): Map[] {
    return [...this.bundle.maps].sort((a, b) => this.depthOf(a) - this.depthOf(b) || a.order - b.order);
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
      if (map.diagram.kind === "graph") {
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
      for (const rv of map.relatedViews ?? []) {
        if (prev.has(rv.mapId)) continue;
        prev.set(rv.mapId, current);
        if (rv.mapId === mapId) {
          const path: Map[] = [];
          for (let id: string | null = mapId; id !== null; id = prev.get(id) ?? null) path.unshift(this.map(id));
          return path;
        }
        queue.push(rv.mapId);
      }
    }
    return [this.map(mapId)];
  }

  /** 현재 지도의 상위·하위 drill 사다리를 따라 실제 추상화 깊이(L1..Ln)별 이동 대상을 동적으로 구성한다. */
  ladder(mapId: string): LadderEntry[] {
    const current = this.map(mapId);
    const currentDepth = this.depthOf(current);
    const byDepth = new BuiltInMap<number, Map>();
    for (const ancestor of this.crumbs(mapId)) {
      byDepth.set(this.depthOf(ancestor), ancestor);
    }

    const visited = new Set<string>([mapId]);
    const queue: string[] = [mapId];
    while (queue.length) {
      const id = queue.shift()!;
      const map = this.map(id);
      if (map.diagram.kind === "graph") {
        for (const node of map.diagram.nodes) {
          if (!node.drill || visited.has(node.drill)) continue;
          visited.add(node.drill);
          const child = this.map(node.drill);
          const cd = this.depthOf(child);
          if (cd > currentDepth && !byDepth.has(cd)) byDepth.set(cd, child);
          queue.push(node.drill);
        }
      }
      for (const rv of map.relatedViews ?? []) {
        if (visited.has(rv.mapId)) continue;
        visited.add(rv.mapId);
        const child = this.map(rv.mapId);
        const cd = this.depthOf(child);
        if (cd > currentDepth && !byDepth.has(cd)) byDepth.set(cd, child);
        queue.push(rv.mapId);
      }
    }

    const declaredLayers = this.bundle.topic.layers;
    let depths: number[];
    if (declaredLayers && declaredLayers.length > 0) {
      const depthSet = new Set<number>(declaredLayers.map((l) => l.depth));
      for (const d of byDepth.keys()) depthSet.add(d);
      depths = [...depthSet].sort((a, b) => a - b);
    } else {
      const maxD = Math.max(3, currentDepth, ...Array.from(byDepth.keys()));
      depths = Array.from({ length: maxD + 1 }, (_, i) => i);
    }

    return depths.map((d) => {
      const target = byDepth.get(d) ?? null;
      const meta = declaredLayers?.find((l) => l.depth === d);
      const fallbackLevel = DEPTH_TO_FALLBACK_LEVEL[Math.min(d, DEPTH_TO_FALLBACK_LEVEL.length - 1)]!;
      const level = target?.level ?? fallbackLevel;
      const label = meta?.code ?? `L${d + 1}`;
      const name = meta
        ? (meta.subtitle ? `${meta.name} · ${meta.subtitle}` : meta.name)
        : this.levelName(level);
      return {
        depth: d,
        level,
        label,
        name,
        map: target,
        current: d === currentDepth,
      };
    });
  }

  /** 이 지도를 하위 지도로 품은 상위 지도와 그 지도 안의 노드 참조를 찾는다. */
  parentOf(mapId: string): { map: Map; node?: NodeRef } | null {
    const crumbs = this.crumbs(mapId);
    if (crumbs.length < 2) return null;
    const current = this.map(mapId);
    const parent = crumbs[crumbs.length - 2]!;
    if (parent.diagram.kind === "graph") {
      const node = parent.diagram.nodes.find((n) => n.drill === mapId);
      if (node) return { map: parent, node };
    }
    // 같은 깊이의 relatedViews 형제 지도를 통해 도달한 경우 공통 상위 부모를 돌려준다.
    if (this.depthOf(parent) === this.depthOf(current) && crumbs.length >= 3) {
      const grand = crumbs[crumbs.length - 3]!;
      if (grand.diagram.kind === "graph") {
        const node = grand.diagram.nodes.find((n) => n.drill === parent.id);
        return { map: grand, node };
      }
      return { map: grand };
    }
    return { map: parent };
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

  /** 루트부터 최단 경로(BFS)로 실제 추상화 계층 트리를 N-단계 깊이로 구성한다. */
  tree(): C4TreeNode[] {
    const rootId = this.bundle.topic.root;
    const parentOfMap = new BuiltInMap<string, { parentId: string; parentNodeName?: string }>();
    const visited = new Set<string>([rootId]);
    const queue: string[] = [rootId];

    // 1단계: 추상화 깊이가 깊어지는(strict downward) 드릴을 우선 BFS로 연결한다.
    while (queue.length) {
      const curId = queue.shift()!;
      const cur = this.byId.get(curId);
      if (!cur || cur.diagram.kind !== "graph") continue;
      const curDepth = this.depthOf(cur);
      for (const ref of cur.diagram.nodes) {
        if (!ref.drill || visited.has(ref.drill)) continue;
        const child = this.byId.get(ref.drill);
        if (!child || this.depthOf(child) <= curDepth) continue;
        visited.add(ref.drill);
        parentOfMap.set(ref.drill, { parentId: curId, parentNodeName: this.bundle.elements.nodes[ref.id]?.name });
        queue.push(ref.drill);
      }
    }

    // 2단계: 아직 연결되지 않은 동일 계층/연관 시각화 지도는 crumbs() 최단 경로의 직계 부모에 붙인다.
    for (const m of this.ordered()) {
      if (visited.has(m.id)) continue;
      const path = this.crumbs(m.id);
      const anc = [...path].reverse().find((a) => a.id !== m.id && visited.has(a.id));
      visited.add(m.id);
      if (anc) parentOfMap.set(m.id, { parentId: anc.id });
    }

    const childrenByParent = new BuiltInMap<string, { id: string; parentNodeName?: string }[]>();
    const rootIds: string[] = [];
    for (const m of this.ordered()) {
      const link = parentOfMap.get(m.id);
      if (!link) rootIds.push(m.id);
      else {
        const list = childrenByParent.get(link.parentId) ?? [];
        list.push({ id: m.id, parentNodeName: link.parentNodeName });
        childrenByParent.set(link.parentId, list);
      }
    }

    const buildNode = (mapId: string, depth: number, parentNodeName?: string): C4TreeNode | null => {
      const map = this.byId.get(mapId);
      if (!map) return null;
      const rawChildren = childrenByParent.get(mapId) ?? [];
      const children = rawChildren
        .map((c) => buildNode(c.id, depth + 1, c.parentNodeName))
        .filter((c): c is C4TreeNode => c !== null)
        .sort((a, b) => this.depthOf(a.map) - this.depthOf(b.map) || a.map.order - b.map.order);
      return { map, depth, parentNodeName, children };
    };

    const orderedRoots = [rootId, ...rootIds.filter((id) => id !== rootId)];
    return orderedRoots
      .map((id) => buildNode(id, 0))
      .filter((n): n is C4TreeNode => n !== null);
  }

  /** 이 노드가 나오는 지도 중 학습 순번이 가장 빠른 지도. 없으면 null. */
  findNode(id: string): string | null {
    const hit = this.ordered().find((m) => m.diagram.kind === "graph" && m.diagram.nodes.some((n) => n.id === id));
    return hit ? hit.id : null;
  }
}

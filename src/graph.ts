import { on, svg } from "./dom.ts";
import { CELL, boundsOf, fixedOf, layoutGraph, type PlacedNode } from "./layout.ts";
import { DEFAULT_EDGE_KINDS, edgeId, type EdgeInfo, type EdgeKind, type Map, type Selection, type TopicBundle } from "./types.ts";

// `Map`은 콘텐츠의 지도 타입이다. 내장 Map은 다른 이름으로 쓴다.
const BuiltInMap = globalThis.Map;

const DASH: Record<EdgeKind["pattern"], string | undefined> = { solid: undefined, dash: "8 6", dot: "2 6" };

function edgeKinds(bundle: TopicBundle): Record<string, EdgeKind> {
  return { ...DEFAULT_EDGE_KINDS, ...bundle.topic.edgeKinds };
}

interface EdgeLine {
  d: string;
  head: string;    // 끝 노드에 닿는 화살표 삼각형. 끝점에서 곡선은 정확히 수평 또는 수직이다
  lx: number;      // 선 이름의 위치
  ly: number;
}

function edgePath(from: PlacedNode, to: PlacedNode): EdgeLine {
  const vertical = from.x === to.x;
  const down = from.y < to.y;
  if (vertical) {
    const x = from.x + CELL.width / 2;
    const y1 = from.y + (down ? CELL.height : 0);
    const y2 = to.y + (down ? 0 : CELL.height);
    const my = (y1 + y2) / 2;
    const base = down ? y2 - 10 : y2 + 10;
    return { d: `M${x},${y1} C${x},${my} ${x},${my} ${x},${y2}`, head: `M${x - 5},${base} L${x},${y2} L${x + 5},${base} z`, lx: x + 14, ly: my };
  }
  const right = from.x < to.x;
  const y1 = from.y + CELL.height / 2;
  const y2 = to.y + CELL.height / 2;
  const x1 = from.x + (right ? CELL.width : 0);
  const x2 = to.x + (right ? 0 : CELL.width);
  const mx = (x1 + x2) / 2;
  const base = right ? x2 - 10 : x2 + 10;
  return { d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`, head: `M${base},${y2 - 5} L${x2},${y2} L${base},${y2 + 5} z`, lx: mx, ly: (y1 + y2) / 2 - 8 };
}

export class Graph {
  readonly root: SVGSVGElement;
  readonly placed: PlacedNode[];
  readonly size: { width: number; height: number };
  readonly map: Map;
  private readonly bundle: TopicBundle;
  private readonly onSelect: (selection: Selection) => void;
  private readonly onOpen: (nodeId: string) => void;
  private readonly nodeEls = new BuiltInMap<string, SVGGElement>();
  private readonly edgeEls = new BuiltInMap<string, SVGGElement>();

  constructor(bundle: TopicBundle, map: Map, onSelect: (selection: Selection) => void, onOpen: (nodeId: string) => void) {
    this.map = map;
    this.bundle = bundle;
    this.onSelect = onSelect;
    this.onOpen = onOpen;
    const diagram = map.diagram;
    if (diagram.kind !== "graph") throw new Error(`${map.id}: 지도가 아니다`);
    this.placed = layoutGraph(
      diagram.nodes.map((n) => n.id),
      diagram.edges,
      fixedOf(diagram.nodes),
    );
    this.size = boundsOf(this.placed);
    this.root = svg("svg", { width: this.size.width, height: this.size.height, role: "group" });
    const byId = new BuiltInMap(this.placed.map((n) => [n.id, n] as const));
    const kinds = edgeKinds(bundle);

    for (const edge of diagram.edges) {
      const id = edgeId(edge.from, edge.to);
      const info: EdgeInfo = bundle.elements.edges[id]!;
      const kind = kinds[info.kind]!;
      const { d, head, lx, ly } = edgePath(byId.get(edge.from)!, byId.get(edge.to)!);
      const g = svg("g", { class: "edge", "data-id": id, role: "button", tabindex: 0, "aria-label": `${info.label} (${id})` });
      g.append(
        svg("path", { class: "hit", d }),
        svg("path", { class: "line", d, fill: "none", stroke: kind.color, "stroke-width": 2, "stroke-dasharray": DASH[kind.pattern] }),
        svg("path", { class: "head", d: head, fill: kind.color }),
        svg("text", { x: lx, y: ly }, info.label),
      );
      on(g, "click", () => this.onSelect({ type: "edge", id }));
      on(g, "keydown", (e) => {
        if (isActivate(e)) {
          e.preventDefault();
          this.onSelect({ type: "edge", id });
        }
      });
      this.edgeEls.set(id, g);
      this.root.append(g);
    }

    for (const node of diagram.nodes) {
      const { x, y } = byId.get(node.id)!;
      const info = bundle.elements.nodes[node.id]!;
      const g = svg("g", { class: "node", "data-id": node.id, transform: `translate(${x} ${y})`, role: "button", tabindex: 0, "aria-label": info.name });
      g.append(
        svg("rect", { width: CELL.width, height: CELL.height, rx: 8 }),
        svg("text", { x: CELL.width / 2, y: CELL.height / 2 - 2 }, info.name),
        svg("text", { class: "kind", x: CELL.width / 2, y: CELL.height / 2 + 18 }, info.kind),
      );
      if (node.drill) {
        g.append(
          svg("circle", { class: "drill", cx: CELL.width - 16, cy: 16, r: 10 }),
          svg("text", { class: "drill-mark", x: CELL.width - 16, y: 21 }, "+"),
        );
      }
      on(g, "click", (e) => {
        e.stopPropagation();
        this.onSelect({ type: "node", id: node.id });
      });
      on(g, "dblclick", (e) => { e.stopPropagation(); if (node.drill) this.onOpen(node.id); });
      on(g, "keydown", (e) => {
        if (!(e instanceof KeyboardEvent)) return;
        if (e.key === "Enter") this.onSelect({ type: "node", id: node.id });
        if (e.key === " ") {
          e.preventDefault();
          if (node.drill) this.onOpen(node.id);
        }
      });
      this.nodeEls.set(node.id, g);
      this.root.append(g);
    }
  }

  /** 선택을 화면에 반영한다. 선이 선택되면 그 선과 양 끝 노드만 밝게 한다. */
  select(selection: Selection | null): void {
    const ends = new Set<string>();
    if (selection?.type === "edge") {
      // 노드 ID에는 "--"가 들어올 수 있어 선 ID를 나누지 않는다. 설명에 든 양 끝을 쓴다.
      const info = this.bundle.elements.edges[selection.id]!;
      ends.add(info.from);
      ends.add(info.to);
    }
    for (const [id, el] of this.nodeEls) {
      el.classList.toggle("lit", selection?.type === "node" ? id === selection.id : ends.has(id));
      el.classList.toggle("faded", selection !== null && !el.classList.contains("lit"));
    }
    for (const [id, el] of this.edgeEls) {
      el.classList.toggle("lit", selection?.type === "edge" && id === selection.id);
      el.classList.toggle("faded", selection !== null && !el.classList.contains("lit"));
    }
  }

  /** 계층 전환 애니메이션을 위해 노드의 화면 정보를 돌려준다. */
  nodeCenter(id: string): { x: number; y: number } {
    const node = this.placed.find((n) => n.id === id);
    if (!node) throw new Error(`노드가 없다: ${id}`);
    return { x: node.x + CELL.width / 2, y: node.y + CELL.height / 2 };
  }

  drillTarget(id: string): string | undefined {
    const diagram = this.map.diagram;
    return diagram.kind === "graph" ? diagram.nodes.find((n) => n.id === id)?.drill : undefined;
  }
}

function isActivate(e: Event): boolean {
  return e instanceof KeyboardEvent && (e.key === "Enter" || e.key === " ");
}

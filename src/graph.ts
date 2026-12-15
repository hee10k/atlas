import { on, svg } from "./dom.ts";
import { CELL, boundsOf, fixedOf, layoutGraph, type PlacedNode } from "./layout.ts";
import { DASH, DEFAULT_EDGE_KINDS, edgeId, type EdgeInfo, type EdgeKind, type Map, type Selection, type TopicBundle } from "./types.ts";

// `Map`은 콘텐츠의 지도 타입이다. 내장 Map은 다른 이름으로 쓴다.
const BuiltInMap = globalThis.Map;


function edgeKinds(bundle: TopicBundle): Record<string, EdgeKind> {
  return { ...DEFAULT_EDGE_KINDS, ...bundle.topic.edgeKinds };
}

/** 선 이름의 폭을 글자 수로 추정한다. 한글은 넓고 그 밖은 좁다. */
function labelWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += /[\uac00-\ud7a3\u3000-\u303f\uff00-\uffef]/.test(ch) ? 13 : 7;
  return w;
}

/** 놓인 이름과 노드 상자의 영역. 다음 이름은 이 영역을 피한다. */
class Occupied {
  private readonly boxes: { l: number; r: number; t: number; b: number }[] = [];
  add(l: number, r: number, t: number, b: number): void {
    this.boxes.push({ l: l - 4, r: r + 4, t: t - 2, b: b + 2 });
  }
  free(l: number, r: number, t: number, b: number): boolean {
    return !this.boxes.some((o) => !(r < o.l || o.r < l || b < o.t || o.b < t));
  }
}

interface EdgeLine {
  d: string;
  head: string;    // 끝 노드에 닿는 화살표 삼각형. 끝점에서 곡선은 정확히 수평 또는 수직이다
  lx: number;      // 선 이름의 기준 위치
  ly: number;
  midY?: number;  // 가로 선이 두 행 사이를 지나는 높이. 이름을 둘 수 있는 빈 공간이다
}

/** 더블클릭을 기다리는 시간. 이 안에 두 번째 클릭이 오면 선택하지 않는다. */
const CLICK_DELAY_MS = 200;

/** 한 노드의 한 변에 여러 선이 붙으면 서로 겹친다. 선마다 번호를 매겨 세로 위치를 조금씩 다르게 한다. */
const SLOT = 24;
function offset(index: number, count: number): number {
  return (index - (count - 1) / 2) * SLOT;
}

function edgePath(from: PlacedNode, to: PlacedNode, slots: { out: number; outOf: number; in: number; inOf: number }): EdgeLine {
  const vertical = from.x === to.x;
  const down = from.y < to.y;
  if (vertical) {
    const x = from.x + CELL.width / 2 + offset(slots.out, slots.outOf);
    const xt = to.x + CELL.width / 2 + offset(slots.in, slots.inOf);
    const y1 = from.y + (down ? CELL.height : 0);
    const y2 = to.y + (down ? 0 : CELL.height);
    const my = (y1 + y2) / 2;
    const base = down ? y2 - 10 : y2 + 10;
    return { d: `M${x},${y1} C${x},${my} ${xt},${my} ${xt},${y2}`, head: `M${xt - 5},${base} L${xt},${y2} L${xt + 5},${base} z`, lx: (x + xt) / 2 + 14, ly: my };
  }
  const right = from.x < to.x;
  const y1 = from.y + CELL.height / 2 + offset(slots.out, slots.outOf);
  const y2 = to.y + CELL.height / 2 + offset(slots.in, slots.inOf);
  const x1 = from.x + (right ? CELL.width : 0);
  const x2 = to.x + (right ? 0 : CELL.width);
  const mx = (x1 + x2) / 2;
  const base = right ? x2 - 10 : x2 + 10;
  // 선 이름은 두 열 사이 빈 공간의 중간, 곡선이 시작 노드에서 나오는 높이에 둔다.
  // 시작 노드의 나가는 선마다 시작 높이가 다르므로 이름도 서로 다른 높이에 놓인다.
  return { d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`, head: `M${base},${y2 - 5} L${x2},${y2} L${base},${y2 + 5} z`, lx: mx, ly: y1 + 5, midY: y1 === y2 ? undefined : (y1 + y2) / 2 + CELL.height / 2 };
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
  /** 아직 실행되지 않은 클릭 선택 타이머. 지도가 사라질 때 취소한다. */
  private readonly pendingSelections = new Set<ReturnType<typeof setTimeout>>();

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

    // 각 노드에서 나가는 선과 들어오는 선에 번호를 매긴다.
    const outCount = new BuiltInMap<string, number>();
    const inCount = new BuiltInMap<string, number>();
    const outIndex = new BuiltInMap<string, number>();
    const inIndex = new BuiltInMap<string, number>();
    for (const edge of diagram.edges) {
      outCount.set(edge.from, (outCount.get(edge.from) ?? 0) + 1);
      inCount.set(edge.to, (inCount.get(edge.to) ?? 0) + 1);
    }
    // 이름은 노드와 다른 이름을 피해 놓인다. 후보는 기준 위치, 그 위 16px, 그 아래 16px 순서다.
    const occupied = new Occupied();
    for (const node of diagram.nodes) {
      const p = byId.get(node.id)!;
      occupied.add(p.x, p.x + CELL.width, p.y, p.y + CELL.height);
    }
    for (const edge of diagram.edges) {
      const id = edgeId(edge.from, edge.to);
      const info: EdgeInfo = bundle.elements.edges[id]!;
      const kind = kinds[info.kind]!;
      const oi = outIndex.get(edge.from) ?? 0;
      const ii = inIndex.get(edge.to) ?? 0;
      outIndex.set(edge.from, oi + 1);
      inIndex.set(edge.to, ii + 1);
      const { d, head, lx, ly, midY } = edgePath(byId.get(edge.from)!, byId.get(edge.to)!, {
        out: oi, outOf: outCount.get(edge.from)!, in: ii, inOf: inCount.get(edge.to)!,
      });
      // 후보는 기준 위치에서 가까운 순서다: 제자리, 위·아래, 좌우, 그 바깥.
      let textX = lx;
      let textY = ly;
      // 후보는 기준 위치 주변, 다음으로 선이 두 행 사이를 지나는 높이 주변이다.
      const centers: number[] = [ly];
      if (midY !== undefined && midY !== ly) centers.push(midY);
      outer: for (const center of centers) {
        for (const dist of [0, 16, 32, 48]) {
          for (const [dx, dy] of [[0, dist], [0, -dist], [dist, 0], [-dist, 0], [dist, dist], [-dist, -dist], [dist, -dist], [-dist, dist]]) {
            const x = lx + dx;
            const y = center + dy;
            const half = labelWidth(info.label) / 2;
            if (occupied.free(x - half, x + half, y - 12, y + 4)) { textX = x; textY = y; break outer; }
          }
        }
      }
      // 가까이에 빈 곳이 없으면 그대로 선 위에 둔다. 이름에는 배경색 테두리가 있어 선을 가리고 읽힌다.
      // 선에서 멀리 옮기면 어느 선의 이름인지 알 수 없다.
      const half = labelWidth(info.label) / 2;
      occupied.add(textX - half, textX + half, textY - 12, textY + 4);
      const g = svg("g", { class: "edge", "data-id": id, role: "button", tabindex: 0, "aria-label": `${info.label} (${id})` });
      g.append(
        svg("path", { class: "hit", d }),
        svg("path", { class: "line", d, fill: "none", stroke: kind.color, "stroke-width": 2, "stroke-dasharray": DASH[kind.pattern] }),
        svg("path", { class: "head", d: head, fill: kind.color }),
        svg("text", { x: textX, y: textY }, info.label),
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
      // 더블클릭은 클릭 두 번으로 전달된다. 클릭을 조금 기다렸다가 선택하면 더블클릭일 때 선택을 막을 수 있다.
      // 그래야 하위 지도를 연 뒤 뒤로 가기를 눌렀을 때 노드가 선택되지 않은 상위 지도로 돌아온다.
      let pending: ReturnType<typeof setTimeout> | undefined;
      on(g, "click", (e) => {
        e.stopPropagation();
        clearTimeout(pending);
        const timer = setTimeout(() => {
          this.pendingSelections.delete(timer);
          this.onSelect({ type: "node", id: node.id });
        }, CLICK_DELAY_MS);
        pending = timer;
        this.pendingSelections.add(timer);
      });
      on(g, "dblclick", (e) => {
        e.stopPropagation();
        if (pending) this.pendingSelections.delete(pending);
        clearTimeout(pending);
        if (node.drill) this.onOpen(node.id);
      });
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

  /** 지도가 화면에서 사라질 때 부른다. 남은 클릭 선택을 취소한다. 그대로 두면 노드를 누른 직후 다른 지도로 이동했을 때 예약된 선택이 이전 지도로 되돌려 보낸다. */
  destroy(): void {
    for (const timer of this.pendingSelections) clearTimeout(timer);
    this.pendingSelections.clear();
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

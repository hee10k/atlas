import { on, svg } from "./dom.ts";
import { CELL, boundsOf, fixedOf, groupBounds, layoutGraph, type PlacedNode } from "./layout.ts";
import {
  DASH,
  DEFAULT_EDGE_KINDS,
  edgeId,
  type EdgeInfo,
  type EdgeKind,
  type EvidenceCase,
  type Map,
  type Selection,
  type TopicBundle,
} from "./types.ts";

// `Map`은 콘텐츠의 지도 타입이다. 내장 Map은 다른 이름으로 쓴다.
const BuiltInMap = globalThis.Map;

let clipSeq = 0;

export interface Box {
  l: number;
  r: number;
  t: number;
  b: number;
}

const BI_OFFSET = 18;
const PILL_HEIGHT = 22;
const PILL_PAD_X = 18;
const MIN_PILL_WIDTH = 38;
const LABEL_GAP = 2;

export type NodeTone = "sky" | "teal" | "amber" | "violet" | "rose" | "slate";

/** 노드의 역할 분류(kind)를 시각 계층 톤으로 매핑한다. */
export function resolveNodeTone(kind: string): NodeTone {
  const k = kind.trim().toLowerCase();
  if (
    k === "위험" || k === "장애" || k === "예외"
  ) {
    return "rose";
  }
  if (
    k === "외부" || k === "외부 시스템" || k === "client" || k === "앱" ||
    k === "abi" || k === "트랩" || k === "진입점" || k === "호출" ||
    k === "security" || k === "정책" || k === "보안"
  ) {
    return "amber";
  }
  if (
    k === "저장소" || k === "메모리" || k === "ram" || k === "캐시" || k === "fs" ||
    k === "메타" || k === "인덱스" || k === "구조체" || k === "pcb" || k === "rb 트리" ||
    k === "상위표" || k === "하위표" || k === "table" || k === "버퍼" ||
    k === "동기화" || k === "락" || k === "큐" || k === "객체" || k === "자원1" || k === "자원2"
  ) {
    return "violet";
  }
  if (
    k === "hw" || k === "hw캐시" || k === "hw명령" || k === "hw경로" ||
    k === "물리" || k === "장치" || k === "i/o" || k === "host" || k === "l1" || k === "l2"
  ) {
    return "slate";
  }
  if (
    k === "노드" || k === "컴포넌트" || k === "service" || k === "app" ||
    k === "l7" || k === "l4" || k === "프로세스" || k === "스레드" ||
    k === "연산" || k === "해법" || k === "격리" || k === "관측" || k === "프로브" || k === "diag"
  ) {
    return "teal";
  }
  return "sky";
}

const PRIMARY_OFFSETS: readonly [number, number][] = [
  [0, 0],
  [0, -22],
  [0, 22],
  [0, -42],
  [0, 42],
  [-36, -22],
  [36, -22],
  [-36, 22],
  [36, 22],
];

const FALLBACK_OFFSETS: readonly [number, number][] = [
  [0, -64], [0, 64], [-48, 0], [48, 0],
  [-54, -42], [54, -42], [-54, 42], [54, 42],
  [0, -86], [0, 86], [-72, -22], [72, -22], [-72, 22], [72, 22],
  [-72, -56], [72, -56], [-72, 56], [72, 56],
  [0, -108], [0, 108], [-96, 0], [96, 0],
  [-96, -34], [96, -34], [-96, 34], [96, 34],
  [-96, -68], [96, -68], [-96, 68], [96, 68],
];

/** 양방향 선(a->b, b->a)이 모두 있으면 서로 반대 방향 오프셋(-18 / +18)을 돌려준다. */
export function resolveBidirectionalOffset(from: string, to: string, edgeSet: Set<string>): number {
  if (from === to) return 0;
  if (edgeSet.has(edgeId(from, to)) && edgeSet.has(edgeId(to, from))) {
    return from < to ? -BI_OFFSET : BI_OFFSET;
  }
  return 0;
}

function isBoxFree(l: number, r: number, t: number, b: number, occupied: Box[]): boolean {
  return !occupied.some((o) => !(r + LABEL_GAP <= o.l || o.r + LABEL_GAP <= l || b + LABEL_GAP <= o.t || o.b + LABEL_GAP <= t));
}

/** 기준 좌표 주변에서 기존 노드·라벨 사각형과 겹치지 않는 라벨 중심 좌표를 찾아 occupied에 등록한다. */
export function placeLabelBox(cx: number, cy: number, w: number, h: number, occupied: Box[]): { x: number; y: number } {
  const hw = w / 2;
  const hh = h / 2;
  const tryOffset = (dx: number, dy: number): { x: number; y: number } | null => {
    const x = cx + dx;
    const y = cy + dy;
    const l = x - hw;
    const r = x + hw;
    const t = y - hh;
    const b = y + hh;
    if (!isBoxFree(l, r, t, b, occupied)) return null;
    occupied.push({ l, r, t, b });
    return { x, y };
  };

  for (const [dx, dy] of PRIMARY_OFFSETS) {
    const placed = tryOffset(dx, dy);
    if (placed) return placed;
  }
  for (const [dx, dy] of FALLBACK_OFFSETS) {
    const placed = tryOffset(dx, dy);
    if (placed) return placed;
  }
  for (let ring = 1; ring <= 10; ring += 1) {
    const dy = ring * 26;
    const dx = ring * 34;
    for (const [ox, oy] of [
      [0, -dy], [0, dy], [-dx, 0], [dx, 0],
      [-dx, -dy], [dx, -dy], [-dx, dy], [dx, dy],
    ] as const) {
      const placed = tryOffset(ox, oy);
      if (placed) return placed;
    }
  }
  occupied.push({ l: cx - hw, r: cx + hw, t: cy - hh, b: cy + hh });
  return { x: cx, y: cy };
}

function edgeKinds(bundle: TopicBundle): Record<string, EdgeKind> {
  return { ...DEFAULT_EDGE_KINDS, ...bundle.topic.edgeKinds };
}

/** 글자 수로 텍스트 폭을 추정한다. 한글·전각은 넓고 영문 좁은 글자는 좁다. */
function estimateTextWidth(text: string, size = 12): number {
  const ratio = size / 12;
  let w = 0;
  for (const ch of text) {
    if (/[\uac00-\ud7a3\u3000-\u303f\uff00-\uffef]/.test(ch)) w += 12.6;
    else if (/[MWmw@#%&A-Z]/.test(ch)) w += 8;
    else if (/[ilI.,:;!| ]/.test(ch)) w += 4.6;
    else w += 6.8;
  }
  return w * ratio;
}

/** 지정한 최대 폭을 넘지 않도록 문자열 끝을 말줄임표로 줄인다. */
function truncateText(text: string, maxWidth: number, size: number): string {
  if (estimateTextWidth(text, size) <= maxWidth) return text;
  let out = "";
  for (const ch of text) {
    if (estimateTextWidth(`${out}${ch}…`, size) > maxWidth) break;
    out += ch;
  }
  return `${out}…`;
}

function pillWidth(text: string): number {
  return Math.max(MIN_PILL_WIDTH, Math.ceil(estimateTextWidth(text, 11.5)) + PILL_PAD_X);
}

interface EdgeLine {
  d: string;
  head: string;
  lx: number;
  ly: number;
  midY?: number;
}

/** 더블클릭을 기다리는 시간. 이 안에 두 번째 클릭이 오면 선택하지 않는다. */
const CLICK_DELAY_MS = 200;

/** 한 노드의 한 변에 여러 선이 붙으면 서로 겹친다. 선마다 번호를 매겨 위치를 조금씩 다르게 한다. */
const SLOT = 24;
function offset(index: number, count: number): number {
  return (index - (count - 1) / 2) * SLOT;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function edgePath(
  from: PlacedNode,
  to: PlacedNode,
  slots: { out: number; outOf: number; in: number; inOf: number },
  biOffset: number,
): EdgeLine {
  const vertical = from.x === to.x;
  const down = from.y < to.y;
  if (vertical) {
    const padX = 16;
    const x = clamp(from.x + CELL.width / 2 + offset(slots.out, slots.outOf) + biOffset, from.x + padX, from.x + CELL.width - padX);
    const xt = clamp(to.x + CELL.width / 2 + offset(slots.in, slots.inOf) + biOffset, to.x + padX, to.x + CELL.width - padX);
    const y1 = from.y + (down ? CELL.height : 0);
    const y2 = to.y + (down ? 0 : CELL.height);
    const my = (y1 + y2) / 2;
    const base = down ? y2 - 10 : y2 + 10;
    return {
      d: `M${x},${y1} C${x},${my} ${xt},${my} ${xt},${y2}`,
      head: `M${xt - 5},${base} L${xt},${y2} L${xt + 5},${base} z`,
      lx: (x + xt) / 2 + (biOffset !== 0 ? biOffset * 1.4 : 0),
      ly: my,
    };
  }
  const padY = 16;
  const right = from.x < to.x;
  const y1 = clamp(from.y + CELL.height / 2 + offset(slots.out, slots.outOf) + biOffset, from.y + padY, from.y + CELL.height - padY);
  const y2 = clamp(to.y + CELL.height / 2 + offset(slots.in, slots.inOf) + biOffset, to.y + padY, to.y + CELL.height - padY);
  const x1 = from.x + (right ? CELL.width : 0);
  const x2 = to.x + (right ? 0 : CELL.width);
  const mx = (x1 + x2) / 2;
  const base = right ? x2 - 10 : x2 + 10;
  return {
    d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`,
    head: `M${base},${y2 - 5} L${x2},${y2} L${base},${y2 + 5} z`,
    lx: mx,
    ly: biOffset !== 0 ? (y1 + y2) / 2 + biOffset * 0.45 : y1,
    midY: y1 === y2 ? undefined : (y1 + y2) / 2 + CELL.height / 2,
  };
}

export class Graph {
  readonly root: SVGSVGElement;
  readonly placed: PlacedNode[];
  readonly size: { width: number; height: number };
  readonly origin: { x: number; y: number };
  readonly map: Map;
  private readonly bundle: TopicBundle;
  private readonly onSelect: (selection: Selection) => void;
  private readonly onOpen: (nodeId: string) => void;
  private readonly onPortal?: (mapId: string) => void;
  private readonly nodeEls = new BuiltInMap<string, SVGGElement>();
  private readonly portalEls = new BuiltInMap<string, SVGGElement>();
  private readonly edgeEls = new BuiltInMap<string, SVGGElement>();
  private readonly faultEls: SVGGElement[] = [];
  /** 아직 실행되지 않은 클릭 선택 타이머. 지도가 사라질 때 취소한다. */
  private readonly pendingSelections = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    bundle: TopicBundle,
    map: Map,
    onSelect: (selection: Selection) => void,
    onOpen: (nodeId: string) => void,
    onPortal?: (mapId: string) => void,
  ) {
    this.map = map;
    this.bundle = bundle;
    this.onSelect = onSelect;
    this.onOpen = onOpen;
    this.onPortal = onPortal;
    const diagram = map.diagram;
    if (diagram.kind !== "graph") throw new Error(`${map.id}: 지도가 아니다`);
    this.placed = layoutGraph(
      diagram.nodes.map((n) => n.id),
      diagram.edges,
      fixedOf(diagram.nodes),
    );
    const groups = groupBounds(diagram.groups, this.placed, diagram.nodes);
    this.size = boundsOf(this.placed, groups);

    const minX = Math.min(0, ...groups.map((g) => g.x - 12));
    const minY = Math.min(0, ...groups.map((g) => g.y - 12));
    const viewW = this.size.width - minX;
    const viewH = this.size.height - minY;
    this.origin = { x: minX, y: minY };
    this.size = { width: viewW, height: viewH };

    this.root = svg("svg", {
      width: viewW,
      height: viewH,
      viewBox: `${minX} ${minY} ${viewW} ${viewH}`,
      role: "group",
    });

    clipSeq += 1;
    const clipId = `atlas-node-clip-${clipSeq}`;
    const defs = svg(
      "defs",
      {},
      svg(
        "clipPath",
        { id: clipId },
        svg("rect", { x: 10, y: 0, width: CELL.width - 20, height: CELL.height, rx: 8 }),
      ),
    );
    this.root.append(defs);

    const byId = new BuiltInMap(this.placed.map((n) => [n.id, n] as const));
    const kinds = edgeKinds(bundle);

    const occupied: Box[] = diagram.nodes.map((node) => {
      const p = byId.get(node.id)!;
      return { l: p.x - 4, r: p.x + CELL.width + 4, t: p.y - 4, b: p.y + CELL.height + 4 };
    });

    // 그룹 배경은 선과 노드 뒤쪽에 그리고, 그룹 제목 알약 영역은 선 라벨 충돌 회피 목록에 등록한다.
    for (const grp of groups) {
      const labelW = Math.ceil(estimateTextWidth(grp.label, 11.5)) + 18;
      const labelX = grp.x + 12;
      const labelY = grp.y + 9;
      const labelH = 20;
      occupied.push({ l: labelX - 4, r: labelX + labelW + 4, t: labelY - 4, b: labelY + labelH + 4 });
      const g = svg("g", { class: "group-frame", "data-group-id": grp.id, "data-tone": grp.tone });
      g.append(
        svg("rect", { class: "group-rect", x: grp.x, y: grp.y, width: grp.width, height: grp.height, rx: 14 }),
        svg("rect", { class: "group-label-bg", x: labelX, y: labelY, width: labelW, height: labelH, rx: 10 }),
        svg("text", {
          class: "group-label",
          x: labelX + labelW / 2,
          y: labelY + labelH / 2,
          "dominant-baseline": "central",
          "text-anchor": "middle",
        }, grp.label),
      );
      this.root.append(g);
    }

    // 각 노드에서 나가는 선과 들어오는 선에 번호를 매기고 양방향 집합을 만든다.
    const edgeSet = new Set(diagram.edges.map((e) => edgeId(e.from, e.to)));
    const outCount = new BuiltInMap<string, number>();
    const inCount = new BuiltInMap<string, number>();
    const outIndex = new BuiltInMap<string, number>();
    const inIndex = new BuiltInMap<string, number>();
    for (const edge of diagram.edges) {
      outCount.set(edge.from, (outCount.get(edge.from) ?? 0) + 1);
      inCount.set(edge.to, (inCount.get(edge.to) ?? 0) + 1);
    }

    for (const edge of diagram.edges) {
      const id = edgeId(edge.from, edge.to);
      const info: EdgeInfo = bundle.elements.edges[id]!;
      const kind = kinds[info.kind]!;
      const oi = outIndex.get(edge.from) ?? 0;
      const ii = inIndex.get(edge.to) ?? 0;
      outIndex.set(edge.from, oi + 1);
      inIndex.set(edge.to, ii + 1);
      const biOffset = resolveBidirectionalOffset(edge.from, edge.to, edgeSet);
      const { d, head, lx, ly } = edgePath(
        byId.get(edge.from)!,
        byId.get(edge.to)!,
        { out: oi, outOf: outCount.get(edge.from)!, in: ii, inOf: inCount.get(edge.to)! },
        biOffset,
      );
      const pw = pillWidth(info.label);
      const pos = placeLabelBox(lx, ly, pw, PILL_HEIGHT, occupied);

      const g = svg("g", { class: "edge", "data-id": id, role: "button", tabindex: 0, "aria-label": `${info.label} (${id})` });
      g.append(
        svg("path", { class: "hit", d }),
        svg("path", { class: "line edge-path", d, fill: "none", stroke: kind.color, "stroke-width": 2, "stroke-dasharray": DASH[kind.pattern] }),
        svg("path", { class: "head", d: head, fill: kind.color }),
        svg("rect", { class: "edge-pill", x: pos.x - pw / 2, y: pos.y - PILL_HEIGHT / 2, width: pw, height: PILL_HEIGHT, rx: 6 }),
        svg("text", {
          class: "edge-label",
          x: pos.x,
          y: pos.y,
          "dominant-baseline": "central",
          "text-anchor": "middle",
        }, info.label),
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

    const portalLayer = svg("g", { class: "portal-layer" });

    for (const node of diagram.nodes) {
      const { x, y } = byId.get(node.id)!;
      const info = bundle.elements.nodes[node.id]!;
      const hasRightBadges = Boolean(node.drill || node.portal);
      const maxKindW = CELL.width - (node.drill && node.portal ? 78 : hasRightBadges ? 54 : 24);
      const kindLabel = truncateText(info.kind, maxKindW - 14, 10.5);
      const kindPillW = Math.min(maxKindW, Math.max(38, Math.ceil(estimateTextWidth(kindLabel, 10.5)) + 14));
      const nameText = truncateText(info.name, CELL.width - 24, 14);
      const hasRole = Boolean(info.roleLine);

      const tone = resolveNodeTone(info.kind);
      const g = svg("g", {
        class: "node",
        "data-id": node.id,
        "data-tone": tone,
        transform: `translate(${x} ${y})`,
        role: "button",
        tabindex: 0,
        "aria-label": info.name,
      });

      const nameEl = svg(
        "text",
        {
          class: "node-name",
          x: CELL.width / 2,
          y: hasRole ? 50 : 58,
          "dominant-baseline": "central",
          "text-anchor": "middle",
          "clip-path": `url(#${clipId})`,
        },
        nameText,
      );
      if (nameText !== info.name) nameEl.append(svg("title", {}, info.name));

      g.append(
        svg("rect", { class: "node-box", width: CELL.width, height: CELL.height, rx: 10 }),
        svg("rect", { class: "kind-pill", x: 12, y: 11, width: kindPillW, height: 18, rx: 9 }),
        svg("text", {
          class: "kind",
          x: 12 + kindPillW / 2,
          y: 20,
          "dominant-baseline": "central",
          "text-anchor": "middle",
        }, kindLabel),
        nameEl,
      );

      if (info.roleLine) {
        const roleText = truncateText(info.roleLine, CELL.width - 24, 11.5);
        const roleEl = svg(
          "text",
          {
            class: "role-line",
            x: CELL.width / 2,
            y: 74,
            "dominant-baseline": "central",
            "text-anchor": "middle",
            "clip-path": `url(#${clipId})`,
          },
          roleText,
        );
        if (roleText !== info.roleLine) roleEl.append(svg("title", {}, info.roleLine));
        g.append(roleEl);
      }

      if (node.portal) {
        const portalCx = node.drill ? CELL.width - 41 : CELL.width - 17;
        const portalTarget = node.portal;
        // 중첩된 role="button"을 피하기 위해 포털 배지는 g.node 바깥의 형제 레이어에 둔다.
        const portalBadge = svg("g", {
          class: "portal-badge",
          "data-node-id": node.id,
          transform: `translate(${x} ${y})`,
          role: "button",
          tabindex: 0,
          "aria-label": `연결 지도로 이동 (${portalTarget})`,
        });
        portalBadge.append(
          svg("circle", { class: "portal", cx: portalCx, cy: 20, r: 9.5 }),
          svg("text", {
            class: "portal-mark",
            x: portalCx,
            y: 20,
            "dominant-baseline": "central",
            "text-anchor": "middle",
          }, "↗"),
        );
        const openPortal = (e: Event): void => {
          e.stopPropagation();
          this.onPortal?.(portalTarget);
        };
        on(portalBadge, "click", openPortal);
        on(portalBadge, "dblclick", (e) => e.stopPropagation());
        on(portalBadge, "keydown", (e) => {
          if (isActivate(e)) {
            e.preventDefault();
            openPortal(e);
          }
        });
        this.portalEls.set(node.id, portalBadge);
        portalLayer.append(portalBadge);
      }

      if (node.drill) {
        g.append(
          svg("circle", { class: "drill", cx: CELL.width - 17, cy: 20, r: 9.5 }),
          svg("text", {
            class: "drill-mark",
            x: CELL.width - 17,
            y: 20,
            "dominant-baseline": "central",
            "text-anchor": "middle",
          }, "+"),
        );
      }

      // 더블클릭은 클릭 두 번으로 전달된다. 클릭을 조금 기다렸다가 선택하면 더블클릭일 때 선택을 막을 수 있다.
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
        else if (node.portal) this.onPortal?.(node.portal);
      });
      on(g, "keydown", (e) => {
        if (!(e instanceof KeyboardEvent)) return;
        if (e.key === "Enter") this.onSelect({ type: "node", id: node.id });
        if (e.key === " ") {
          e.preventDefault();
          if (node.drill) this.onOpen(node.id);
          else if (node.portal) this.onPortal?.(node.portal);
        }
      });
      this.nodeEls.set(node.id, g);
      this.root.append(g);
    }

    if (portalLayer.childNodes.length) this.root.append(portalLayer);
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
      const lit = selection?.type === "node" ? id === selection.id : ends.has(id);
      const faded = selection !== null && !lit;
      el.classList.toggle("lit", lit);
      el.classList.toggle("faded", faded);
      const portalEl = this.portalEls.get(id);
      if (portalEl) {
        portalEl.classList.toggle("lit", lit);
        portalEl.classList.toggle("faded", faded);
      }
    }
    for (const [id, el] of this.edgeEls) {
      el.classList.toggle("lit", selection?.type === "edge" && id === selection.id);
      el.classList.toggle("faded", selection !== null && !el.classList.contains("lit"));
    }
  }

  /** 진단 사례 강조를 그래프에 반영한다. null이면 강조와 오류 배지를 모두 해제한다. */
  applyEvidence(c: EvidenceCase | null): void {
    for (const badge of this.faultEls) badge.remove();
    this.faultEls.length = 0;
    for (const el of this.nodeEls.values()) el.classList.remove("ev-active", "ev-dim", "ev-fault");
    for (const el of this.portalEls.values()) el.classList.remove("ev-active", "ev-dim", "ev-fault");
    for (const el of this.edgeEls.values()) el.classList.remove("ev-active", "ev-dim");
    if (!c) return;

    const activeNodes = new Set(c.highlightNodes ?? []);
    const faultNodes = new Set(c.faultNodes ?? []);
    const activeEdges = new Set(c.highlightEdges ?? []);
    if (!activeNodes.size && !faultNodes.size && !activeEdges.size) return;

    for (const [id, el] of this.nodeEls) {
      const portalEl = this.portalEls.get(id);
      if (faultNodes.has(id)) {
        el.classList.add("ev-fault", "ev-active");
        portalEl?.classList.add("ev-fault", "ev-active");
        const text = `× ${c.faultBadges?.[id] ?? "오류"}`;
        const w = Math.max(48, Math.ceil(estimateTextWidth(text, 11)) + 16);
        const badge = svg(
          "g",
          { class: "fault-badge", transform: "translate(8, -11)", "pointer-events": "none" },
          svg("rect", { class: "fault-pill", x: 0, y: 0, width: w, height: 20, rx: 10 }),
          svg("text", {
            class: "fault-text",
            x: w / 2,
            y: 10,
            "dominant-baseline": "central",
            "text-anchor": "middle",
          }, text),
        );
        el.append(badge);
        this.faultEls.push(badge);
      } else if (activeNodes.has(id)) {
        el.classList.add("ev-active");
        portalEl?.classList.add("ev-active");
      } else {
        el.classList.add("ev-dim");
        portalEl?.classList.add("ev-dim");
      }
    }

    for (const [id, el] of this.edgeEls) {
      el.classList.add(activeEdges.has(id) ? "ev-active" : "ev-dim");
    }
  }

  /** 지도가 화면에서 사라질 때 부른다. 남은 클릭 선택을 취소한다. */
  destroy(): void {
    for (const timer of this.pendingSelections) clearTimeout(timer);
    this.pendingSelections.clear();
  }

  /** 계층 전환 애니메이션을 위해 노드의 화면 정보를 돌려준다. */
  nodeCenter(id: string): { x: number; y: number } {
    const node = this.placed.find((n) => n.id === id);
    if (!node) throw new Error(`노드가 없다: ${id}`);
    return { x: node.x - this.origin.x + CELL.width / 2, y: node.y - this.origin.y + CELL.height / 2 };
  }

  /** 카메라 초점 이동을 위해 노드의 월드 좌표 사각형을 돌려준다. */
  nodeBox(id: string): { x: number; y: number; w: number; h: number } | null {
    const node = this.placed.find((n) => n.id === id);
    if (!node) return null;
    return { x: node.x - this.origin.x, y: node.y - this.origin.y, w: CELL.width, h: CELL.height };
  }

  drillTarget(id: string): string | undefined {
    const diagram = this.map.diagram;
    return diagram.kind === "graph" ? diagram.nodes.find((n) => n.id === id)?.drill : undefined;
  }
}

function isActivate(e: Event): boolean {
  return e instanceof KeyboardEvent && (e.key === "Enter" || e.key === " ");
}

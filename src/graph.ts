import { on, svg } from "./dom.ts";
import { createNodeGlyphSvg, resolveNodeGlyph } from "./icons.ts";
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

export interface ParentContextInfo {
  parentMapId: string;
  parentMapTitle: string;
  parentNodeName: string;
  levelLabel: string;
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
  if (k === "위험" || k === "장애" || k === "예외") return "rose";
  if (
    k === "외부" || k === "외부 시스템" || k === "client" || k === "앱" ||
    k === "abi" || k === "트랩" || k === "진입점" || k === "호출" ||
    k === "security" || k === "정책" || k === "보안" || k === "보안 정책"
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
    k === "노드" || k === "컴포넌트" || k === "워크로드" || k === "service" || k === "app" ||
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

function estimateTextWidth(text: string, size = 12): number {
  const ratio = size / 12;
  let w = 0;
  for (const ch of text) {
    if (/[\uac00-\ud7a3\u3000-\u303f\uff00-\uffef]/.test(ch)) w += 12.8;
    else if (/[MWmw@#%&A-Z]/.test(ch)) w += 8.6;
    else if (/[ilI.,:;!| ]/.test(ch)) w += 4.6;
    else w += 7.2;
  }
  return w * ratio;
}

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

const CLICK_DELAY_MS = 200;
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
  private readonly onZoomOut?: () => void;
  private readonly nodeEls = new BuiltInMap<string, SVGGElement>();
  private readonly drillEls = new BuiltInMap<string, SVGGElement>();
  private readonly portalEls = new BuiltInMap<string, SVGGElement>();
  private readonly edgeEls = new BuiltInMap<string, SVGGElement>();
  private readonly edgeLabelPos = new BuiltInMap<string, { x: number; y: number; pw: number }>();
  private readonly faultEls: SVGGElement[] = [];
  private readonly stepBadgeEls: SVGGElement[] = [];
  private readonly pendingSelections = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    bundle: TopicBundle,
    map: Map,
    onSelect: (selection: Selection) => void,
    onOpen: (nodeId: string) => void,
    onPortal?: (mapId: string) => void,
    parentContext?: ParentContextInfo | null,
    onZoomOut?: () => void,
  ) {
    this.map = map;
    this.bundle = bundle;
    this.onSelect = onSelect;
    this.onOpen = onOpen;
    this.onPortal = onPortal;
    this.onZoomOut = onZoomOut;
    const diagram = map.diagram;
    if (diagram.kind !== "graph") throw new Error(`${map.id}: 지도가 아니다`);
    this.placed = layoutGraph(
      diagram.nodes.map((n) => n.id),
      diagram.edges,
      fixedOf(diagram.nodes),
    );
    const groups = groupBounds(diagram.groups, this.placed, diagram.nodes);
    const baseSize = boundsOf(this.placed, groups);

    // L2~L4 하위 지도는 상위 노드의 내부 공간임을 보여 주는 아키텍처 경계 프레임 여백을 확보한다.
    const hasParent = Boolean(parentContext);
    const framePadX = hasParent ? 38 : 12;
    const framePadTop = hasParent ? 68 : 12;
    const framePadBottom = hasParent ? 34 : 12;

    const contentMinX = Math.min(0, ...groups.map((g) => g.x), ...this.placed.map((p) => p.x));
    const contentMinY = Math.min(0, ...groups.map((g) => g.y), ...this.placed.map((p) => p.y));
    const minX = contentMinX - framePadX;
    const minY = contentMinY - framePadTop;
    const maxX = Math.max(baseSize.width, ...groups.map((g) => g.x + g.width), ...this.placed.map((p) => p.x + CELL.width)) + framePadX;
    const maxY = Math.max(baseSize.height, ...groups.map((g) => g.y + g.height), ...this.placed.map((p) => p.y + CELL.height)) + framePadBottom;

    const viewW = maxX - minX;
    const viewH = maxY - minY;
    this.origin = { x: minX, y: minY };
    this.size = { width: viewW, height: viewH };

    this.root = svg("svg", {
      width: viewW,
      height: viewH,
      viewBox: `${minX} ${minY} ${viewW} ${viewH}`,
      role: "group",
      "aria-label": map.title,
    });

    clipSeq += 1;
    const clipId = `atlas-node-clip-${clipSeq}`;
    const sheenId = `atlas-card-sheen-${clipSeq}`;
    const defs = svg(
      "defs",
      {},
      svg(
        "clipPath",
        { id: clipId },
        svg("rect", { x: 10, y: 0, width: CELL.width - 20, height: CELL.height, rx: 10 }),
      ),
      svg(
        "linearGradient",
        { id: sheenId, x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
        svg("stop", { offset: "0%", "stop-color": "#ffffff", "stop-opacity": "0.52" }),
        svg("stop", { offset: "45%", "stop-color": "#ffffff", "stop-opacity": "0.06" }),
        svg("stop", { offset: "100%", "stop-color": "#0f172a", "stop-opacity": "0.03" }),
      ),
    );
    this.root.append(defs);

    // L2~L4 상위 컨텍스트 공간 프레임 (상위 노드 내부임을 시각적으로 표현 + 원클릭 ↑ 상위 보기)
    if (parentContext) {
      const fx = minX + 10;
      const fy = minY + 14;
      const fw = viewW - 20;
      const fh = viewH - 24;
      const titleText = `${parentContext.parentNodeName} 내부 · ${parentContext.levelLabel}`;
      const tabW = Math.min(fw - 130, Math.max(150, Math.ceil(estimateTextWidth(titleText, 12)) + 26));
      const upLabel = "↑ 상위로";
      const upW = 76;
      const pf = svg("g", { class: "parent-frame" });
      // 코너 브래킷(설계 청사진 모서리 앵커)
      const c = 16;
      const corners = [
        `M${fx},${fy + c} L${fx},${fy} L${fx + c},${fy}`,
        `M${fx + fw - c},${fy} L${fx + fw},${fy} L${fx + fw},${fy + c}`,
        `M${fx},${fy + fh - c} L${fx},${fy + fh} L${fx + c},${fy + fh}`,
        `M${fx + fw - c},${fy + fh} L${fx + fw},${fy + fh} L${fx + fw},${fy + fh - c}`,
      ];
      pf.append(
        svg("rect", { class: "parent-rect", x: fx, y: fy, width: fw, height: fh, rx: 18 }),
        ...corners.map((d) => svg("path", { class: "parent-corner", d, fill: "none" })),
        svg("rect", { class: "parent-tab-bg", x: fx + 18, y: fy - 12, width: tabW, height: 24, rx: 12 }),
        svg("text", {
          class: "parent-tab-text",
          x: fx + 18 + tabW / 2,
          y: fy,
          "dominant-baseline": "central",
          "text-anchor": "middle",
        }, truncateText(titleText, tabW - 18, 12)),
      );
      if (this.onZoomOut) {
        const upBtn = svg("g", {
          class: "parent-up-btn",
          transform: `translate(${fx + fw - upW - 18} ${fy - 12})`,
          role: "button",
          tabindex: 0,
          "aria-label": `${parentContext.parentMapTitle} 상위 지도로 돌아가기`,
        });
        upBtn.append(
          svg("rect", { class: "parent-up-pill", x: 0, y: 0, width: upW, height: 24, rx: 12 }),
          svg("text", {
            class: "parent-up-text",
            x: upW / 2,
            y: 12,
            "dominant-baseline": "central",
            "text-anchor": "middle",
          }, upLabel),
        );
        const goUp = (e: Event): void => {
          e.stopPropagation();
          this.onZoomOut?.();
        };
        on(upBtn, "click", goUp);
        on(upBtn, "keydown", (e) => {
          if (isActivate(e)) {
            e.preventDefault();
            goUp(e);
          }
        });
        pf.append(upBtn);
      }
      this.root.append(pf);
    }

    const byId = new BuiltInMap(this.placed.map((n) => [n.id, n] as const));
    const kinds = edgeKinds(bundle);

    const occupied: Box[] = diagram.nodes.map((node) => {
      const p = byId.get(node.id)!;
      return { l: p.x - 4, r: p.x + CELL.width + 4, t: p.y - 4, b: p.y + CELL.height + (node.drill ? 10 : 4) };
    });
    if (parentContext) {
      occupied.push({ l: minX, r: maxX, t: minY, b: minY + 34 });
    }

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
      this.edgeLabelPos.set(id, { x: pos.x, y: pos.y, pw });

      const g = svg("g", { class: "edge", "data-id": id, role: "button", tabindex: 0, "aria-label": `${info.label} (${id})` });
      g.append(
        svg("path", { class: "hit", d }),
        svg("path", { class: "edge-glow", d, fill: "none", stroke: kind.color, "stroke-width": 7, "stroke-linecap": "round" }),
        svg("path", { class: "line edge-path", d, fill: "none", stroke: kind.color, "stroke-width": 2, "stroke-dasharray": DASH[kind.pattern] }),
        svg("path", { class: "head", d: head, fill: kind.color }),
        svg("rect", { class: "edge-pill", x: pos.x - pw / 2, y: pos.y - PILL_HEIGHT / 2, width: pw, height: PILL_HEIGHT, rx: 7 }),
        svg("text", {
          class: "edge-label",
          x: pos.x,
          y: pos.y,
          "dominant-baseline": "central",
          "text-anchor": "middle",
        }, info.label),
      );
      on(g, "click", (e) => {
        e.stopPropagation();
        this.onSelect({ type: "edge", id });
      });
      on(g, "keydown", (e) => {
        if (isActivate(e)) {
          e.preventDefault();
          this.onSelect({ type: "edge", id });
        }
      });
      this.edgeEls.set(id, g);
      this.root.append(g);
    }

    const drillLayer = svg("g", { class: "drill-layer" });
    const portalLayer = svg("g", { class: "portal-layer" });

    for (const node of diagram.nodes) {
      const { x, y } = byId.get(node.id)!;
      const info = bundle.elements.nodes[node.id]!;
      const hasRightBadges = Boolean(node.drill || node.portal);
      const rightReserve = node.drill && node.portal ? 76 : hasRightBadges ? 50 : 18;
      const maxKindW = Math.max(44, CELL.width - 38 - rightReserve);
      const kindLabel = truncateText(info.kind, maxKindW - 14, 10);
      const kindPillW = Math.min(maxKindW, Math.max(36, Math.ceil(estimateTextWidth(kindLabel, 10)) + 14));
      const nameText = truncateText(info.name, CELL.width - 24, 14);
      const hasRole = Boolean(info.roleLine);
      const tone = resolveNodeTone(info.kind);
      const glyph = resolveNodeGlyph(info.kind, node.id);

      const g = svg("g", {
        class: node.drill ? "node drillable" : "node",
        "data-id": node.id,
        "data-tone": tone,
        transform: `translate(${x} ${y})`,
        role: "button",
        tabindex: 0,
        "aria-label": node.drill ? `${info.name} (하위 지도 있음)` : info.name,
      });

      // 드릴다운 가능한 노드는 카드 아래로 중첩 레이어 실루엣을 살짝 드러내 깊이감을 시각화한다.
      if (node.drill) {
        g.append(
          svg("rect", { class: "stack-layer stack-2", x: 14, y: 7, width: CELL.width - 28, height: CELL.height, rx: 11 }),
          svg("rect", { class: "stack-layer stack-1", x: 7, y: 3.5, width: CELL.width - 14, height: CELL.height, rx: 11 }),
        );
      }

      const nameEl = svg(
        "text",
        {
          class: "node-name",
          x: CELL.width / 2,
          y: hasRole ? 54 : 60,
          "dominant-baseline": "central",
          "text-anchor": "middle",
          "clip-path": `url(#${clipId})`,
        },
        nameText,
      );
      if (nameText !== info.name) nameEl.append(svg("title", {}, info.name));

      g.append(
        svg("rect", { class: "node-box", width: CELL.width, height: CELL.height, rx: 12 }),
        svg("rect", { class: "node-sheen", width: CELL.width, height: CELL.height, rx: 12, fill: `url(#${sheenId})`, "pointer-events": "none" }),
        svg("rect", { class: "icon-chip", x: 11, y: 10, width: 22, height: 22, rx: 7 }),
        createNodeGlyphSvg(glyph, 14, 13),
        svg("rect", { class: "kind-pill", x: 37, y: 12, width: kindPillW, height: 18, rx: 9 }),
        svg("text", {
          class: "kind",
          x: 37 + kindPillW / 2,
          y: 21,
          "dominant-baseline": "central",
          "text-anchor": "middle",
        }, kindLabel),
        nameEl,
      );

      if (info.roleLine) {
        const roleText = truncateText(info.roleLine, CELL.width - 34, 11.2);
        const roleEl = svg(
          "text",
          {
            class: "role-line",
            x: CELL.width / 2,
            y: 77,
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
        const portalCx = node.drill ? CELL.width - 43 : CELL.width - 18;
        const portalTarget = node.portal;
        const portalBadge = svg("g", {
          class: "portal-badge",
          "data-node-id": node.id,
          transform: `translate(${x} ${y})`,
          role: "button",
          tabindex: 0,
          "aria-label": `연결 지도로 이동 (${portalTarget})`,
        });
        portalBadge.append(
          svg("circle", { class: "portal", cx: portalCx, cy: 21, r: 10 }),
          svg("text", {
            class: "portal-mark",
            x: portalCx,
            y: 21,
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

      // 독립 클릭 가능한 + 줌인 버튼(형제 레이어: 중첩 role="button" 금지, 원클릭 즉시 하위 레이어 줌인)
      if (node.drill) {
        const drillBadge = svg("g", {
          class: "drill-badge",
          "data-node-id": node.id,
          transform: `translate(${x} ${y})`,
          role: "button",
          tabindex: 0,
          "aria-label": `${info.name} 내부 지도로 확대`,
        });
        drillBadge.append(
          svg("title", {}, `${info.name} 내부 지도로 확대`),
          svg("circle", { class: "drill", cx: CELL.width - 18, cy: 21, r: 10.5 }),
          svg("path", {
            class: "drill-plus",
            d: `M${CELL.width - 18},16.8 V25.2 M${CELL.width - 22.2},21 H${CELL.width - 13.8}`,
            fill: "none",
            "stroke-width": 1.8,
            "stroke-linecap": "round",
          }),
        );
        const openChild = (e: Event): void => {
          e.stopPropagation();
          this.onOpen(node.id);
        };
        on(drillBadge, "click", openChild);
        on(drillBadge, "dblclick", (e) => e.stopPropagation());
        on(drillBadge, "mouseenter", () => g.classList.add("drill-hover"));
        on(drillBadge, "mouseleave", () => g.classList.remove("drill-hover"));
        on(drillBadge, "keydown", (e) => {
          if (isActivate(e)) {
            e.preventDefault();
            openChild(e);
          }
        });
        this.drillEls.set(node.id, drillBadge);
        drillLayer.append(drillBadge);
      }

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
    if (drillLayer.childNodes.length) this.root.append(drillLayer);
  }

  /** 하위 레이어에서 상위 지도로 복귀할 때 방금 빠져나온 노드에 짧은 파동 강조를 준다. */
  pulseNode(nodeId: string): void {
    const el = this.nodeEls.get(nodeId);
    if (!el) return;
    el.classList.remove("exit-pulse");
    void el.getBoundingClientRect();
    el.classList.add("exit-pulse");
    const timer = setTimeout(() => {
      this.pendingSelections.delete(timer);
      el.classList.remove("exit-pulse");
    }, 950);
    this.pendingSelections.add(timer);
  }

  select(selection: Selection | null): void {
    const ends = new Set<string>();
    if (selection?.type === "edge") {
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
      const drillEl = this.drillEls.get(id);
      if (drillEl) {
        drillEl.classList.toggle("lit", lit);
        drillEl.classList.toggle("faded", faded);
      }
    }
    for (const [id, el] of this.edgeEls) {
      el.classList.toggle("lit", selection?.type === "edge" && id === selection.id);
      el.classList.toggle("faded", selection !== null && !el.classList.contains("lit"));
    }
  }

  applyEvidence(c: EvidenceCase | null): void {
    for (const badge of this.faultEls) badge.remove();
    this.faultEls.length = 0;
    for (const badge of this.stepBadgeEls) badge.remove();
    this.stepBadgeEls.length = 0;
    for (const el of this.nodeEls.values()) el.classList.remove("ev-active", "ev-dim", "ev-fault");
    for (const el of this.portalEls.values()) el.classList.remove("ev-active", "ev-dim", "ev-fault");
    for (const el of this.drillEls.values()) el.classList.remove("ev-active", "ev-dim", "ev-fault");
    for (const el of this.edgeEls.values()) el.classList.remove("ev-active", "ev-dim");
    if (!c) return;

    const activeNodes = new Set(c.highlightNodes ?? []);
    const faultNodes = new Set(c.faultNodes ?? []);
    const activeEdges = new Set(c.highlightEdges ?? []);
    if (!activeNodes.size && !faultNodes.size && !activeEdges.size) return;

    for (const [id, el] of this.nodeEls) {
      const portalEl = this.portalEls.get(id);
      const drillEl = this.drillEls.get(id);
      if (faultNodes.has(id)) {
        el.classList.add("ev-fault", "ev-active");
        portalEl?.classList.add("ev-fault", "ev-active");
        drillEl?.classList.add("ev-fault", "ev-active");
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
        drillEl?.classList.add("ev-active");
      } else {
        el.classList.add("ev-dim");
        portalEl?.classList.add("ev-dim");
        drillEl?.classList.add("ev-dim");
      }
    }

    for (const [id, el] of this.edgeEls) {
      el.classList.add(activeEdges.has(id) ? "ev-active" : "ev-dim");
    }

    // 관찰 사례가 2개 이상의 경로를 강조하면 화살표 라벨 왼쪽 끝에 순차 번호 배지(1, 2, 3...)를 표시해 그림만으로 인과 순서를 읽히게 한다.
    const orderedEdges = c.highlightEdges ?? [];
    if (orderedEdges.length >= 2) {
      orderedEdges.forEach((eid, idx) => {
        const el = this.edgeEls.get(eid);
        const pos = this.edgeLabelPos.get(eid);
        if (!el || !pos) return;
        const cx = pos.x - pos.pw / 2 - 2;
        const cy = pos.y - PILL_HEIGHT / 2 + 1;
        const numBadge = svg(
          "g",
          { class: "flow-step-badge", "pointer-events": "none" },
          svg("circle", { class: "flow-step-bg", cx, cy, r: 8.5 }),
          svg("text", {
            class: "flow-step-num",
            x: cx,
            y: cy,
            "dominant-baseline": "central",
            "text-anchor": "middle",
          }, String(idx + 1)),
        );
        el.append(numBadge);
        this.stepBadgeEls.push(numBadge);
      });
    }
  }

  destroy(): void {
    for (const timer of this.pendingSelections) clearTimeout(timer);
    this.pendingSelections.clear();
  }

  nodeCenter(id: string): { x: number; y: number } {
    const node = this.placed.find((n) => n.id === id);
    if (!node) throw new Error(`노드가 없다: ${id}`);
    return { x: node.x - this.origin.x + CELL.width / 2, y: node.y - this.origin.y + CELL.height / 2 };
  }

  nodeBox(id: string): { x: number; y: number; w: number; h: number } | null {
    const node = this.placed.find((n) => n.id === id);
    if (!node) return null;
    return { x: node.x - this.origin.x, y: node.y - this.origin.y, w: CELL.width, h: CELL.height };
  }

  /** 미니맵 렌더링용 정규화 노드 사각형 목록을 돌려준다. */
  minimapNodes(): { id: string; x: number; y: number; w: number; h: number; tone: NodeTone }[] {
    return this.placed.map((n) => {
      const info = this.bundle.elements.nodes[n.id];
      return {
        id: n.id,
        x: n.x - this.origin.x,
        y: n.y - this.origin.y,
        w: CELL.width,
        h: CELL.height,
        tone: resolveNodeTone(info?.kind ?? ""),
      };
    });
  }

  drillTarget(id: string): string | undefined {
    const diagram = this.map.diagram;
    return diagram.kind === "graph" ? diagram.nodes.find((n) => n.id === id)?.drill : undefined;
  }
}

function isActivate(e: Event): boolean {
  return e instanceof KeyboardEvent && (e.key === "Enter" || e.key === " ");
}

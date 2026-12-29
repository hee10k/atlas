import { svg } from "./dom.ts";

export type NodeGlyph =
  | "user"
  | "cluster"
  | "container"
  | "control"
  | "network"
  | "shield"
  | "storage"
  | "chip"
  | "activity"
  | "alert";

/** 노드 분류(kind)와 ID를 바탕으로 아키텍처 벡터 심볼을 결정한다. */
export function resolveNodeGlyph(kind: string, nodeId = ""): NodeGlyph {
  const k = kind.trim().toLowerCase();
  const id = nodeId.toLowerCase();
  if (k === "위험" || k === "장애" || k === "예외") return "alert";
  if (k === "외부" || k === "외부 시스템" || k === "client" || k === "앱" || id.includes("user") || id.includes("client") || id.includes("operator")) {
    return "user";
  }
  if (k === "security" || k === "보안" || k === "정책" || k === "보안 정책" || k === "트랩" || k === "abi" || k === "진입점" || id.includes("firewall") || id.includes("rbac") || id.includes("policy")) {
    return "shield";
  }
  if (
    k === "저장소" || k === "fs" || k === "메타" || k === "인덱스" || k === "캐시" || k === "버퍼" ||
    k === "table" || k === "객체" || id.includes("etcd") || id.includes("storage") || id.includes("volume") || id.includes("db") || id.includes("vfs")
  ) {
    return "storage";
  }
  if (
    k === "hw" || k === "hw캐시" || k === "hw명령" || k === "hw경로" || k === "물리" ||
    k === "장치" || k === "메모리" || k === "ram" || k === "상위표" || k === "하위표" ||
    k === "커널" || k === "서브시스템" || id.includes("kernel") || id.includes("cpu") || id.includes("mmu")
  ) {
    return "chip";
  }
  if (
    k === "gateway" || k === "proxy" || k === "service" || k === "l1" || k === "l2" || k === "l3" || k === "l4" || k === "l7" ||
    k === "fabric" || k === "host" || id.includes("ingress") || id.includes("proxy") || id.includes("dns") || id.includes("svc") || id.includes("service") || id.includes("router") || id.includes("switch")
  ) {
    return "network";
  }
  if (
    k === "시스템" || k === "노드" || k === "가상화" || k === "격리" || id.includes("cluster") || id.includes("node")
  ) {
    return "cluster";
  }
  if (
    k === "스케줄러" || k === "스케줄" || k === "컨트롤러" || k === "동기화" || k === "락" || k === "큐" ||
    k === "rb 트리" || k === "구조체" || k === "pcb" || id.includes("controller") || id.includes("scheduler") || id.includes("apiserver")
  ) {
    return "control";
  }
  if (k === "프로세스" || k === "스레드" || k === "연산" || k === "관측" || k === "프로브" || k === "diag" || k === "해법") {
    return "activity";
  }
  return "container";
}

const NODE_GLYPH_PATHS: Record<NodeGlyph, string[]> = {
  user: [
    "M8 7.5a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2Z",
    "M3 13.6c.4-2.3 2.3-3.6 5-3.6s4.6 1.3 5 3.6",
  ],
  cluster: [
    "M8 2.2 13.2 5.1v5.8L8 13.8 2.8 10.9V5.1L8 2.2Z",
    "M8 8v5.8M8 8l5.2-2.9M8 8 2.8 5.1",
  ],
  container: [
    "M2.6 5.4 8 2.5l5.4 2.9L8 8.3 2.6 5.4Z",
    "M2.6 8.6 8 11.5l5.4-2.9",
    "M2.6 11.4 8 14.2l5.4-2.8",
  ],
  control: [
    "M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z",
    "M8 2v1.6M8 12.4V14M2 8h1.6M12.4 8H14M3.8 3.8l1.1 1.1M11.1 11.1l1.1 1.1M12.2 3.8l-1.1 1.1M4.9 11.1l-1.1 1.1",
  ],
  network: [
    "M8 13.8a5.8 5.8 0 1 0 0-11.6 5.8 5.8 0 0 0 0 11.6Z",
    "M2.4 8h11.2M8 2.2c1.7 1.6 2.5 3.6 2.5 5.8S9.7 12.2 8 13.8M8 2.2C6.3 3.8 5.5 5.8 5.5 8s.8 4.2 2.5 5.8",
  ],
  shield: [
    "M8 2.1 13 4.2v3.7c0 3-2.1 5.1-5 6-2.9-.9-5-3-5-6V4.2L8 2.1Z",
    "M6.1 8.1 7.4 9.4 10.2 6.5",
  ],
  storage: [
    "M3.2 4.6c0 1.1 2.1 2 4.8 2s4.8-.9 4.8-2-2.1-2-4.8-2-4.8.9-4.8 2Z",
    "M3.2 4.6v6.8c0 1.1 2.1 2 4.8 2s4.8-.9 4.8-2V4.6",
    "M3.2 8c0 1.1 2.1 2 4.8 2s4.8-.9 4.8-2",
  ],
  chip: [
    "M5 5h6v6H5V5Z",
    "M6.5 2.2V5M9.5 2.2V5M6.5 11v2.8M9.5 11v2.8M2.2 6.5H5M2.2 9.5H5M11 6.5h2.8M11 9.5h2.8",
  ],
  activity: [
    "M2 8.5h2.7l1.8-4.2 2.5 7.4 1.9-4.7 1.2 1.5H14",
  ],
  alert: [
    "M8 2.6 13.6 12.8H2.4L8 2.6Z",
    "M8 6.4v3.1M8 11.2h.01",
  ],
};

/** SVG 노드 카드 내부에 배치할 16x16 벡터 심볼 그룹을 생성한다. */
export function createNodeGlyphSvg(glyph: NodeGlyph, x: number, y: number): SVGGElement {
  const g = svg("g", {
    class: "node-glyph",
    transform: `translate(${x} ${y})`,
    fill: "none",
    "stroke-width": 1.45,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  });
  for (const d of NODE_GLYPH_PATHS[glyph]) {
    g.append(svg("path", { d }));
  }
  return g;
}

export type UiIconName =
  | "tree"
  | "search"
  | "sun"
  | "moon"
  | "pin"
  | "close"
  | "up"
  | "play"
  | "pause"
  | "fit"
  | "plus"
  | "minus"
  | "sliders"
  | "chevron"
  | "panel"
  | "map"
  | "book"
  | "star"
  | "starFill"
  | "present"
  | "pen"
  | "trash"
  | "copy"
  | "check"
  | "info"
  | "undo"
  | "link";

const UI_ICON_PATHS: Record<UiIconName, string> = {
  tree: `<path d="M4 5h4M4 11h4M8 5v6M8 8h4M12 6h4v4h-4zM12 12h4v4h-4zM4 3h4v4H4z"/>`,
  search: `<circle cx="9.2" cy="9.2" r="5.2"/><path d="m13.2 13.2 3.3 3.3"/>`,
  sun: `<circle cx="10" cy="10" r="3.2"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4"/>`,
  moon: `<path d="M15.8 11.9A6.2 6.2 0 0 1 8.1 4.2a6.4 6.4 0 1 0 7.7 7.7Z"/>`,
  pin: `<path d="M7.5 3.5h5l-.8 4.4 2.3 2.1v1.2H6V10l2.3-2.1-.8-4.4ZM10 11.2v5.3"/>`,
  close: `<path d="M5.5 5.5 14.5 14.5M14.5 5.5l-9 9"/>`,
  up: `<path d="M10 15.5V4.5M5.5 9 10 4.5 14.5 9"/>`,
  play: `<polygon points="7,5 15.5,10 7,15" fill="currentColor" stroke="none"/>`,
  pause: `<rect x="6" y="5" width="2.8" height="10" rx="1" fill="currentColor" stroke="none"/><rect x="11.2" y="5" width="2.8" height="10" rx="1" fill="currentColor" stroke="none"/>`,
  fit: `<path d="M3.5 7.5V4.5a1 1 0 0 1 1-1h3M12.5 3.5h3a1 1 0 0 1 1 1v3M16.5 12.5v3a1 1 0 0 1-1 1h-3M7.5 16.5h-3a1 1 0 0 1-1-1v-3"/>`,
  plus: `<path d="M10 4.5v11M4.5 10h11"/>`,
  minus: `<path d="M4.5 10h11"/>`,
  sliders: `<path d="M4 6h12M4 10h12M4 14h12"/><circle cx="7.5" cy="6" r="1.6" fill="currentColor"/><circle cx="13" cy="10" r="1.6" fill="currentColor"/><circle cx="9" cy="14" r="1.6" fill="currentColor"/>`,
  chevron: `<path d="M6.5 8.2 10 11.7l3.5-3.5"/>`,
  panel: `<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M12.2 4v12"/>`,
  map: `<path d="M3.5 5.5 7.8 3.8l4.4 1.7 4.3-1.7v10.7l-4.3 1.7-4.4-1.7-4.3 1.7V5.5ZM7.8 3.8v10.7M12.2 5.5v10.7"/>`,
  book: `<path d="M3.5 4.8A2.2 2.2 0 0 1 5.7 3.5H10v13H5.7a2.2 2.2 0 0 0-2.2 1.3V4.8ZM16.5 4.8A2.2 2.2 0 0 0 14.3 3.5H10v13h4.3a2.2 2.2 0 0 1 2.2 1.3V4.8Z"/>`,
  star: `<path d="m10 3.3 2 4.1 4.5.6-3.3 3.2.8 4.5L10 13.5l-4 2.2.8-4.5L3.5 8l4.5-.6 2-4.1Z"/>`,
  starFill: `<path d="m10 3.3 2 4.1 4.5.6-3.3 3.2.8 4.5L10 13.5l-4 2.2.8-4.5L3.5 8l4.5-.6 2-4.1Z" fill="currentColor"/>`,
  present: `<rect x="3" y="4" width="14" height="9.5" rx="1.8"/><path d="M10 13.5V17M7 17h6"/>`,
  pen: `<path d="M13.8 3.8 16.2 6.2 7.4 15 4 16l1-3.4 8.8-8.8Z"/>`,
  trash: `<path d="M4.5 6h11M8 6V4.2h4V6M6.2 6l.7 10.2h6.2l.7-10.2"/>`,
  copy: `<rect x="7" y="7" width="9" height="9" rx="1.8"/><path d="M13 7V5.2A1.2 1.2 0 0 0 11.8 4H5.2A1.2 1.2 0 0 0 4 5.2v6.6A1.2 1.2 0 0 0 5.2 13H7"/>`,
  check: `<path d="m4.5 10.5 3.5 3.5 7.5-7.5"/>`,
  undo: `<path d="M5 8.5h7a4 4 0 1 1 0 8H8M5 8.5l3-3M5 8.5l3 3"/>`,
  link: `<path d="M8.5 11.5 11.5 8.5M7 13l-1.5 1.5a2.6 2.6 0 1 1-3.7-3.7L3.3 9.3M13 7l1.5-1.5a2.6 2.6 0 1 1 3.7 3.7L16.7 10.7"/>`,
  info: `<circle cx="10" cy="10" r="6.8"/><path d="M10 9.2v4.3M10 6.8h.01"/>`,
};

/** HTML 버튼 내부에 넣을 20x20 벡터 SVG 아이콘 엘리먼트를 만든다. */
export function uiIcon(name: UiIconName, size = 16): SVGSVGElement {
  const el = svg("svg", {
    class: "ui-icon",
    width: size,
    height: size,
    viewBox: "0 0 20 20",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.65,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  });
  el.innerHTML = UI_ICON_PATHS[name];
  return el;
}

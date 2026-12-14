export type Level = "context" | "container" | "component" | "detail";
export const LEVELS: readonly Level[] = ["context", "container", "component", "detail"];

/** 지도 위 노드. drill은 하위 지도 ID다. x, y는 격자 좌표이며 있으면 자동 배치보다 우선한다. */
export interface NodeRef {
  id: string;
  drill?: string;
  x?: number;
  y?: number;
}

export interface EdgeRef {
  from: string;
  to: string;
}

/** 순서 다이어그램의 한 단계. from에서 to로 메시지를 보낸다. */
export interface Step {
  from: string;
  to: string;
  /** 같은 참여자 사이를 여러 번 오갈 때 이 단계만의 이름과 설명. 없으면 선 설명을 쓴다. */
  label?: string;
  explanation?: string;
}

export interface GraphDiagram {
  kind: "graph";
  nodes: NodeRef[];
  edges: EdgeRef[];
}

export interface SequenceDiagram {
  kind: "sequence";
  participants: string[];
  steps: Step[];
}

export interface Quiz {
  question: string;
  choices: string[];
  answer: number;
}

export interface Map {
  id: string;
  level: Level;
  title: string;
  order: number;
  summary: string;
  detail?: string;
  diagram: GraphDiagram | SequenceDiagram;
  /** MVP에서는 쓰지 않는다. 형식만 정해 둔다. */
  quiz?: Quiz;
}

export interface NodeInfo {
  name: string;
  kind: string;
  summary: string;
  detail?: string;
  related: string[];
}

export interface EdgeInfo {
  from: string;
  to: string;
  label: string;
  kind: string;
  explanation: string;
}

export interface Elements {
  nodes: Record<string, NodeInfo>;
  edges: Record<string, EdgeInfo>;
}

export interface LevelName {
  name: string;
  c4: string;
}

/** pattern으로 색과 무관하게 선의 종류를 구분한다. */
export interface EdgeKind {
  name: string;
  color: string;
  pattern: "solid" | "dash" | "dot";
}

export interface Topic {
  id: string;
  title: string;
  root: string;
  levels: Partial<Record<Level, LevelName>>;
  edgeKinds: Record<string, EdgeKind>;
  glossary: Record<string, string>;
}

export interface TopicBundle {
  topic: Topic;
  elements: Elements;
  maps: Map[];
}

export interface AtlasData {
  topics: TopicBundle[];
}

export const DEFAULT_LEVELS: Record<Level, LevelName> = {
  context: { name: "시스템 맥락", c4: "Context" },
  container: { name: "실행 구조", c4: "Container" },
  component: { name: "내부 구성", c4: "Component" },
  detail: { name: "동작 원리", c4: "Detail" },
};

export const DEFAULT_EDGE_KINDS: Record<string, EdgeKind> = {
  request: { name: "요청", color: "#2563eb", pattern: "solid" },
  data: { name: "데이터", color: "#16a34a", pattern: "dash" },
  admin: { name: "관리", color: "#d97706", pattern: "dot" },
};

export const edgeId = (from: string, to: string): string => `${from}--${to}`;
export const stepId = (from: string, to: string): string => `${from}-->${to}`;

/** 지도 위에서 선택한 것. 없으면 지도 자체가 선택된 것이다. */
export type Selection =
  | { type: "node"; id: string }
  | { type: "edge"; id: string }
  | { type: "step"; index: number };

/** 주제 안의 지도를 트리로 본 것. 시작 지도가 뿌리다. */
export interface MapTree {
  map: Map;
  children: { nodeId: string; tree: MapTree }[];
}

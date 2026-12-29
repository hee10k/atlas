export type Level = "context" | "container" | "component" | "detail";

export type ViewMode = "map" | "book";

export type DepthLens = "beginner" | "practitioner" | "expert";

/** 주제별 유연한 추상화 계층 정의 (N-단계 깊이 지원). */
export interface LayerMeta {
  depth: number;
  code: string;
  name: string;
  subtitle?: string;
}

export interface GraphGroup {
  id: string;
  label: string;
  tone?: "blue" | "teal" | "amber" | "rose" | "purple" | "slate";
}

/** 지도 위 노드. drill은 하위 지도 ID다. x, y는 격자 좌표이며 있으면 자동 배치보다 우선한다. */
export interface NodeRef {
  id: string;
  drill?: string;
  portal?: string;
  group?: string;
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
  groups?: GraphGroup[];
  nodes: NodeRef[];
  edges: EdgeRef[];
}

export interface SequenceDiagram {
  kind: "sequence";
  participants: string[];
  steps: Step[];
}

export interface StateNode {
  id: string;
  label: string;
  sublabel?: string;
  tone?: "normal" | "wait" | "fault" | "terminal" | "initial";
  x: number;
  y: number;
  summary: string;
  analogy?: string;
  detail?: string;
  example?: string;
  pitfall?: string;
  deepNote?: string;
}

export interface StateTransition {
  id: string;
  from: string;
  to: string;
  label: string;
  tone?: "normal" | "fault" | "recovery";
  curve?: number;
  explanation: string;
  example?: string;
}

export interface StateDiagram {
  kind: "state";
  states: StateNode[];
  transitions: StateTransition[];
}

export interface AnatomyItem {
  id: string;
  label: string;
  badge?: string;
  sublabel?: string;
  tone?: "sky" | "teal" | "amber" | "violet" | "rose" | "slate";
  span?: number;
  summary: string;
  analogy?: string;
  detail?: string;
  example?: string;
  pitfall?: string;
  deepNote?: string;
}

export interface AnatomyGroup {
  id: string;
  title: string;
  subtitle?: string;
  tone?: "sky" | "teal" | "amber" | "violet" | "rose" | "slate";
  items: AnatomyItem[];
}

export interface AnatomyDiagram {
  kind: "anatomy";
  layout: "packet" | "memory" | "layers";
  groups: AnatomyGroup[];
}

export interface RelatedView {
  mapId: string;
  label: string;
  kind: "graph" | "sequence" | "state" | "anatomy";
}

export interface Quiz {
  question: string;
  choices: string[];
  answer: number;
  /** 각 보기별 교정 해설 (선택). 오답 선택 시 왜 틀렸는지, 정답 선택 시 왜 맞는지 즉시 설명한다. */
  choiceExplanations?: string[];
}

export interface EvidenceDiffRow {
  field: string;
  before: string;
  after: string;
  changed?: boolean;
}

export interface EvidenceCase {
  id: string;
  label: string;
  summary: string;
  statusStrip?: string;
  highlightNodes?: string[];
  highlightEdges?: string[];
  faultNodes?: string[];
  faultBadges?: Record<string, string>;
  terminal: string;
  diff?: EvidenceDiffRow[];
  nextCheck: string;
}

export interface BookNewTerm {
  term: string;
  plain: string;
}

export interface BookSection {
  id: string;
  title: string;
  body: string;
  mapId: string;
  focusNode?: string;
  caseId?: string;
  callout?: string;
  /** 먼저 생각해 보기 질문 (선택). */
  predictQuestion?: string;
  predictHint?: string;
  /** 접어서 읽는 심화 설명: 근거, 비교, 반례 (선택). */
  deepDive?: { title: string; paragraphs: string[] };
  /** 점진적 서사 필드 (선택, 기존 book.json과 하위 호환). */
  problem?: string;
  newTerms?: BookNewTerm[];
  paragraphs?: string[];
  limit?: string;
  spotlightNodes?: string[];
  spotlightEdges?: string[];
  introduceNodes?: string[];
  showEvidence?: boolean;
  quiz?: Quiz;
}

export interface BookChapter {
  id: string;
  part: string;
  title: string;
  question: string;
  /** 선행 조직자: 학습 목표, 선수 개념, 예상 강의 시간(분). */
  learningObjectives?: string[];
  prerequisites?: string[];
  durationMin?: number;
  sections: BookSection[];
}

export interface Map {
  id: string;
  level: Level;
  /** 추상화 깊이 (0부터 시작, 미지정 시 level 기본 깊이 사용). */
  depth?: number;
  /** 이 지도만의 계층 표시 이름 (예: "L3 · Net ↔ K8s 경계"). */
  layerLabel?: string;
  title: string;
  order: number;
  question?: string;
  summary: string;
  analogy?: string;
  detail?: string;
  deepNote?: string;
  diagram: GraphDiagram | SequenceDiagram | StateDiagram | AnatomyDiagram;
  relatedViews?: RelatedView[];
  evidence?: EvidenceCase[];
  quiz?: Quiz;
}

export interface NodeInfo {
  name: string;
  kind: string;
  roleLine?: string;
  summary: string;
  analogy?: string;
  detail?: string;
  example?: string;
  pitfall?: string;
  deepNote?: string;
  related: string[];
}

export interface EdgeInfo {
  from: string;
  to: string;
  label: string;
  kind: string;
  /** 원본과 시퀀스에는 필수이며, 배포한 그래프에서는 지도별 해설로 읽는다. */
  explanation?: string;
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
  /** N-단계 추상화 계층 정의 (선택). */
  layers?: LayerMeta[];
  edgeKinds: Record<string, EdgeKind>;
  glossary: Record<string, string>;
}

/** 문서 절·제품 버전까지 특정해 등록한 공식 출처 한 건. */
export interface Source {
  id: string;
  title: string;
  /** 공식 문서의 https URL. */
  url: string;
  /** 문서 내 절(앵커·제목). */
  section?: string;
  /** 출처가 적용되는 제품 버전. */
  productVersion?: string;
  /** 사람이 마지막으로 확인한 날(YYYY-MM-DD). */
  checkedAt: string;
}

export interface TopicBundle {
  topic: Topic;
  elements: Elements;
  maps: Map[];
  chapters?: BookChapter[];
  sources?: Source[];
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

/** 선 종류의 무늬를 SVG 대시 값으로 옮긴 표. 색과 무관하게 종류를 구분한다. */
export const DASH: Record<EdgeKind["pattern"], string | undefined> = { solid: undefined, dash: "8 6", dot: "2 6" };

export const edgeId = (from: string, to: string): string => `${from}--${to}`;
export const stepId = (from: string, to: string): string => `${from}-->${to}`;

/** 지도 위에서 선택한 것. 없으면 지도 자체가 선택된 것이다. */
export type Selection =
  | { type: "node"; id: string }
  | { type: "edge"; id: string }
  | { type: "step"; index: number }
  | { type: "state"; id: string }
  | { type: "transition"; id: string }
  | { type: "anatomy"; id: string };

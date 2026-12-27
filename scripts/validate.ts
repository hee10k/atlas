import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_EDGE_KINDS, edgeId, stepId,
  type BookChapter, type Elements, type EvidenceCase, type Level, type Map, type NodeInfo, type Source, type Topic, type TopicBundle,
} from "../src/types.ts";
import { MAP_ID_RE, parsePortalTarget } from "../src/route.ts";

// `Map`은 콘텐츠의 지도 타입이다. 내장 Map은 다른 이름으로 쓴다.
const BuiltInMap = globalThis.Map;
const BuiltInSet = globalThis.Set;

const NODE_ID = /^[a-z0-9_-]+$/;
const LEVEL_PREFIXES: Record<Level, readonly string[]> = {
  context: ["C1"],
  container: ["C2"],
  component: ["C3"],
  detail: ["DYN", "ST", "ANAT", "C4"],
};
const COLOR = /^#[0-9a-fA-F]{6}$/;

export interface TopicInput {
  topic: Topic;
  elements: Elements;
  maps: Map[];
  chapters?: BookChapter[];
  sources?: Source[];
}

const SOURCE_ID_RE = /^[a-z0-9._-]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// YYYY-MM-DD 이면서 실제 달력에 있는 날짜인지 검사한다. `Date.parse`는 2월 30일을 3월 2일로 굴려 유효하다고 본다.
function isCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const date = new Date(value);
  return date.getUTCFullYear() === Number(value.slice(0, 4))
    && date.getUTCMonth() === Number(value.slice(5, 7)) - 1
    && date.getUTCDate() === Number(value.slice(8, 10));
}

function validateSources(sources: Source[], errors: string[]): void {
  const seen = new BuiltInSet<string>();
  sources.forEach((source, i) => {
    const at = `sources[${i}]`;
    if (!SOURCE_ID_RE.test(source.id)) {
      errors.push(`${at}: id 형식이 잘못되었다: ${source.id}`);
    } else if (seen.has(source.id)) {
      errors.push(`${at}: 중복 id다: ${source.id}`);
    }
    seen.add(source.id);
    if (!source.url.startsWith("https://")) {
      errors.push(`${at}: url은 https로 시작해야 한다: ${source.url}`);
    }
    if (!isCalendarDate(source.checkedAt)) {
      errors.push(`${at}: checkedAt은 YYYY-MM-DD 형식이어야 한다: ${source.checkedAt}`);
    }
    if (!source.title) {
      errors.push(`${at}: title이 비어 있다`);
    }
  });
}

function reachable(topic: Topic, maps: Map[]): Set<string> {
  const byId = new BuiltInMap(maps.map((m) => [m.id, m] as const));
  const seen = new Set<string>();
  const stack = [topic.root];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const map = byId.get(id);
    if (map?.diagram.kind === "graph") {
      for (const node of map.diagram.nodes) if (node.drill) stack.push(node.drill);
    }
    for (const rv of map?.relatedViews ?? []) {
      stack.push(rv.mapId);
    }
  }
  return seen;
}

const bothExist = (edge: { from: string; to: string }, nodes: Record<string, NodeInfo>): boolean =>
  Object.hasOwn(nodes, edge.from) && Object.hasOwn(nodes, edge.to);

const BANNED_STALE_PHRASES = [
  "시뮬레이터",
  ".pcap 다운로드",
  "인지 부하",
  "참조 칩",
  "완주 해설서",
  "10초 예측",
  "인출 연습",
  "선행 조직자",
  "추상화 계층",
  "포털(",
  "더블클릭",
] as const;

const INTERNAL_MAP_ID_RE = /\b(C[1-4]-\d{2}|DYN-\d{2}|ST-\d{2}|ANAT-\d{2})\b/;
const QUIZ_REDUNDANT_PREFIX_RE = /^(정답|오답)(이다|입니다)?\s*[:.!,\-·]/;
const PLAIN_ENDING_RE = /(한다|된다|이다|아니다|있다|없다|않는다|나타난다|발생한다|동작한다|전달한다|처리한다|관리한다|유지한다|결정한다|기록한다|수행한다|보장한다|확인한다|살펴본다|보여준다|다룬다|줄어든다|커진다|막는다|거친다|보낸다|받는다|읽는다|쓴다|찾는다|열린다|닫힌다|바뀐다|남는다|끝난다|시작한다|걸린다|생긴다|인가|는가)[.?](\s|$)/;

function checkPoliteAndMeta(text: string | undefined, path: string, errors: string[], checkMapId = false): void {
  if (!text) return;
  if (checkMapId && INTERNAL_MAP_ID_RE.test(text)) {
    errors.push(`${path}: 본문에 내부 지도 ID(${text.match(INTERNAL_MAP_ID_RE)![0]})가 노출되어 있다`);
  }
  if (PLAIN_ENDING_RE.test(text)) {
    errors.push(`${path}: 평서체(해라체) 어미가 남아 있다 ("${text.match(PLAIN_ENDING_RE)![0].trim()}")`);
  }
}

function scanProhibited(value: unknown, path: string, errors: string[]): void {
  if (typeof value === "string") {
    if (value.includes("—")) errors.push(`${path}: 엠대시(—)는 사용할 수 없다`);
    for (const phrase of BANNED_STALE_PHRASES) {
      if (value.includes(phrase)) errors.push(`${path}: 삭제된 기능 문구("${phrase}")가 남아 있다`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) scanProhibited(value[i], `${path}[${i}]`, errors);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, val] of Object.entries(value)) {
      if (key.includes("—")) errors.push(`${path}.${key}: 엠대시(—)는 사용할 수 없다`);
      scanProhibited(val, `${path}.${key}`, errors);
    }
  }
}

function validateEvidence(
  mapId: string,
  evidence: EvidenceCase[],
  presentNodes: Set<string>,
  presentEdges: globalThis.Map<string, { from: string; to: string }> | undefined,
  errors: string[],
): void {
  const seenIds = new Set<string>();
  for (const ev of evidence) {
    if (!ev.id) {
      errors.push(`${mapId}: evidence 항목에 id가 없다`);
    } else if (seenIds.has(ev.id)) {
      errors.push(`${mapId}: evidence ID가 중복된다: ${ev.id}`);
    } else {
      seenIds.add(ev.id);
    }
    const label = ev.id || "(no-id)";
    for (const field of ["label", "summary", "terminal", "nextCheck"] as const) {
      if (!ev[field]?.trim()) errors.push(`${mapId}: evidence ${label}에 ${field}이(가) 비어 있다`);
    }
    checkPoliteAndMeta(ev.summary, `${mapId}.evidence.${label}.summary`, errors, false);
    checkPoliteAndMeta(ev.nextCheck, `${mapId}.evidence.${label}.nextCheck`, errors, true);
    const hlSet = new Set(ev.highlightNodes ?? []);
    const faultSet = new Set(ev.faultNodes ?? []);
    for (const nodeId of hlSet) {
      if (!presentNodes.has(nodeId)) {
        errors.push(`${mapId}: evidence ${label}가 지도에 없는 노드를 가리킨다: ${nodeId}`);
      }
      if (faultSet.has(nodeId)) {
        errors.push(`${mapId}: evidence ${label}에서 노드 ${nodeId}가 highlightNodes와 faultNodes에 동시에 들어 있다`);
      }
    }
    for (const nodeId of faultSet) {
      if (!presentNodes.has(nodeId)) {
        errors.push(`${mapId}: evidence ${label}의 faultNodes가 지도에 없는 노드를 가리킨다: ${nodeId}`);
      }
    }
    for (const nodeId of Object.keys(ev.faultBadges ?? {})) {
      if (!presentNodes.has(nodeId)) {
        errors.push(`${mapId}: evidence ${label}의 faultBadges가 지도에 없는 노드를 가리킨다: ${nodeId}`);
      }
    }
    if (presentEdges) {
      const litNodes = new Set([...hlSet, ...faultSet]);
      for (const eid of ev.highlightEdges ?? []) {
        const endpoints = presentEdges.get(eid);
        if (!endpoints) {
          errors.push(`${mapId}: evidence ${label}가 지도에 없는 선을 가리킨다: ${eid}`);
        } else if (!litNodes.has(endpoints.from) || !litNodes.has(endpoints.to)) {
          errors.push(`${mapId}: evidence ${label}의 highlightEdge ${eid} 끝점이 highlightNodes/faultNodes에 없다`);
        }
      }
    }
  }
}

function validateQuiz(id: string, q: { question: string; choices: string[]; answer: number; choiceExplanations?: string[] }, errors: string[]): void {
  if (!Array.isArray(q.choices) || q.choices.length < 2) {
    errors.push(`${id}: quiz.choices는 2개 이상이어야 한다`);
  } else if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.choices.length) {
    errors.push(`${id}: quiz.answer(${q.answer})가 선택지 범위를 벗어났다`);
  }
  checkPoliteAndMeta(q.question, `${id}.quiz.question`, errors, true);
  for (let i = 0; i < (q.choices?.length ?? 0); i++) {
    if (INTERNAL_MAP_ID_RE.test(q.choices[i]!)) {
      errors.push(`${id}.quiz.choices[${i}]: 내부 지도 ID(${q.choices[i]!.match(INTERNAL_MAP_ID_RE)![0]})가 노출되어 있다`);
    }
  }
  if (q.choiceExplanations) {
    if (q.choiceExplanations.length !== q.choices.length) {
      errors.push(`${id}: quiz.choiceExplanations 길이(${q.choiceExplanations.length})가 choices 길이(${q.choices.length})와 다르다`);
    }
    for (let i = 0; i < q.choiceExplanations.length; i++) {
      const ce = q.choiceExplanations[i]!;
      if (QUIZ_REDUNDANT_PREFIX_RE.test(ce)) {
        errors.push(`${id}.quiz.choiceExplanations[${i}]: 중복 접두어(정답이다/오답이다 등)가 남아 있다`);
      }
      checkPoliteAndMeta(ce, `${id}.quiz.choiceExplanations[${i}]`, errors, true);
    }
  }
}

function validateChapters(
  chapters: BookChapter[],
  mapNodes: globalThis.Map<string, Set<string>>,
  mapEdges: globalThis.Map<string, globalThis.Map<string, { from: string; to: string }>>,
  mapEvidenceIds: globalThis.Map<string, Set<string>>,
  errors: string[],
): void {
  if (!Array.isArray(chapters)) {
    errors.push("book.json: 배열 형식이어야 한다");
    return;
  }
  const chapterIds = new Set<string>();
  for (const chapter of chapters) {
    if (chapterIds.has(chapter.id)) errors.push(`book: 장 ID가 중복된다: ${chapter.id}`);
    chapterIds.add(chapter.id);
    const sectionIds = new Set<string>();
    for (const section of chapter.sections) {
      if (sectionIds.has(section.id)) errors.push(`book(${chapter.id}): 절 ID가 중복된다: ${section.id}`);
      sectionIds.add(section.id);
      const nodesOnMap = mapNodes.get(section.mapId);
      const edgesOnMap = mapEdges.get(section.mapId);
      if (!nodesOnMap) {
        errors.push(`book(${chapter.id}/${section.id}): 없는 지도를 참조한다: ${section.mapId}`);
        continue;
      }
      if (section.focusNode && !nodesOnMap.has(section.focusNode)) {
        errors.push(`book(${chapter.id}/${section.id}): 지도 ${section.mapId}에 없는 focusNode다: ${section.focusNode}`);
      }
      if (section.caseId && !mapEvidenceIds.get(section.mapId)?.has(section.caseId)) {
        errors.push(`book(${chapter.id}/${section.id}): 지도 ${section.mapId}에 없는 caseId다: ${section.caseId}`);
      }
      const spotSet = new Set(section.spotlightNodes ?? []);
      for (const nid of spotSet) {
        if (!nodesOnMap.has(nid)) {
          errors.push(`book(${chapter.id}/${section.id}): 지도 ${section.mapId}에 없는 spotlightNode다: ${nid}`);
        }
      }
      for (const nid of section.introduceNodes ?? []) {
        if (!nodesOnMap.has(nid)) {
          errors.push(`book(${chapter.id}/${section.id}): 지도 ${section.mapId}에 없는 introduceNode다: ${nid}`);
        }
      }
      for (const eid of section.spotlightEdges ?? []) {
        const ends = edgesOnMap?.get(eid);
        if (!ends) {
          errors.push(`book(${chapter.id}/${section.id}): 지도 ${section.mapId}에 없는 spotlightEdge다: ${eid}`);
        } else if (!spotSet.has(ends.from) || !spotSet.has(ends.to)) {
          errors.push(`book(${chapter.id}/${section.id}): spotlightEdge ${eid}의 끝점이 spotlightNodes에 없다`);
        }
      }
      checkPoliteAndMeta(section.body, `book(${chapter.id}/${section.id}).body`, errors, true);
      checkPoliteAndMeta(section.problem, `book(${chapter.id}/${section.id}).problem`, errors, true);
      checkPoliteAndMeta(section.limit, `book(${chapter.id}/${section.id}).limit`, errors, true);
      checkPoliteAndMeta(section.callout, `book(${chapter.id}/${section.id}).callout`, errors, true);
      checkPoliteAndMeta(section.predictQuestion, `book(${chapter.id}/${section.id}).predictQuestion`, errors, true);
      checkPoliteAndMeta(section.predictHint, `book(${chapter.id}/${section.id}).predictHint`, errors, true);
      for (let i = 0; i < (section.paragraphs?.length ?? 0); i++) {
        checkPoliteAndMeta(section.paragraphs![i], `book(${chapter.id}/${section.id}).paragraphs[${i}]`, errors, true);
      }
      for (let i = 0; i < (section.newTerms?.length ?? 0); i++) {
        checkPoliteAndMeta(section.newTerms![i]!.plain, `book(${chapter.id}/${section.id}).newTerms[${i}].plain`, errors, true);
      }
      if (section.quiz) {
        validateQuiz(`book(${chapter.id}/${section.id})`, section.quiz, errors);
      }
    }
    checkPoliteAndMeta(chapter.question, `book(${chapter.id}).question`, errors, true);
    for (let i = 0; i < (chapter.learningObjectives?.length ?? 0); i++) {
      checkPoliteAndMeta(chapter.learningObjectives![i], `book(${chapter.id}).learningObjectives[${i}]`, errors, true);
    }
  }
}

export function validate(input: TopicInput): string[] {
  const { topic, elements, maps, chapters, sources } = input;
  const errors: string[] = [];
  const kinds: Record<string, unknown> = { ...DEFAULT_EDGE_KINDS, ...topic.edgeKinds };
  const byId = new Set(maps.map((m) => m.id));
  const depthOfMap = (m: Map): number => m.depth ?? ({ context: 0, container: 1, component: 2, detail: 3 }[m.level]);
  const mapById = new BuiltInMap(maps.map((m) => [m.id, m] as const));
  const drillParentByTarget = new BuiltInMap<string, string>();
  const orders = new Set<number>();
  const mapNodes = new BuiltInMap<string, Set<string>>();
  const mapEdges = new BuiltInMap<string, globalThis.Map<string, { from: string; to: string }>>();
  const mapEvidenceIds = new BuiltInMap<string, Set<string>>();

  for (const [term, def] of Object.entries(topic.glossary)) {
    checkPoliteAndMeta(def, `topic.glossary.${term}`, errors, false);
  }
  const nodeNameOwner = new BuiltInMap<string, string>();
  for (const [id, node] of Object.entries(elements.nodes)) {
    if (!NODE_ID.test(id)) errors.push(`elements: 노드 ID 형식이 잘못되었다: ${id}`);
    if (!node.name || !node.summary) errors.push(`elements: 노드 ${id}에 name 또는 summary가 없다`);
    checkPoliteAndMeta(node.summary, `elements.nodes.${id}.summary`, errors, false);
    checkPoliteAndMeta(node.analogy, `elements.nodes.${id}.analogy`, errors, false);
    checkPoliteAndMeta(node.detail, `elements.nodes.${id}.detail`, errors, false);
    checkPoliteAndMeta(node.pitfall, `elements.nodes.${id}.pitfall`, errors, false);
    checkPoliteAndMeta(node.deepNote, `elements.nodes.${id}.deepNote`, errors, false);
    if (node.name) {
      const normalized = node.name.trim().toLowerCase();
      const prevOwner = nodeNameOwner.get(normalized);
      if (prevOwner && prevOwner !== id) {
        errors.push(`elements: 노드 이름이 중복된다: "${node.name}" (${prevOwner}, ${id})`);
      } else {
        nodeNameOwner.set(normalized, id);
      }
    }
    for (const r of node.related) {
      if (!Object.hasOwn(elements.nodes, r)) errors.push(`elements: 노드 ${id}의 관련 노드가 없다: ${r}`);
    }
  }
  for (const [id, edge] of Object.entries(elements.edges)) {
    // 노드 ID에는 "--"가 들어올 수 있으므로 문자열을 나누지 않고 만들어서 비교한다.
    const expected = id.includes("-->") ? stepId(edge.from, edge.to) : edgeId(edge.from, edge.to);
    if (id !== expected) errors.push(`elements: 선 ID가 보내는 쪽과 받는 쪽과 다르다: ${id}`);
    if (!Object.hasOwn(kinds, edge.kind)) errors.push(`elements: 알 수 없는 선 종류다: ${edge.kind} (${id})`);
    for (const end of [edge.from, edge.to]) {
      if (!Object.hasOwn(elements.nodes, end)) errors.push(`elements: 선 ${id}의 끝 노드가 없다: ${end}`);
    }
    if (!edge.explanation) errors.push(`elements: 선 ${id}에 explanation이 없다`);
    checkPoliteAndMeta(edge.explanation, `elements.edges.${id}.explanation`, errors, false);
  }
  for (const [key, kind] of Object.entries(topic.edgeKinds)) {
    if (!COLOR.test(kind.color)) errors.push(`topic.edgeKinds: 색은 #rrggbb 형식이어야 한다: ${key}`);
  }

  for (const map of maps) {
    const { id, diagram } = map;
    if (byId.has(id) && maps.filter((m) => m.id === id).length > 1) errors.push(`${id}: 지도 ID가 중복된다`);
    if (!MAP_ID_RE.test(id)) errors.push(`${id}: 지도 ID 형식이 잘못되었다`);
    if (map.depth !== undefined) {
      if (!Number.isInteger(map.depth) || map.depth < 0) errors.push(`${id}: depth는 0 이상의 정수여야 한다`);
    } else if (!LEVEL_PREFIXES[map.level].some((p) => id.startsWith(`${p}-`))) {
      errors.push(`${id}: 계층 ${map.level}과 ID 접두사가 맞지 않는다`);
    }
    if (orders.has(map.order)) errors.push(`${id}: 학습 순번 ${map.order}이 중복된다`);
    orders.add(map.order);
    if (!map.title || !map.summary) errors.push(`${id}: title 또는 summary가 없다`);
    checkPoliteAndMeta(map.summary, `${id}.summary`, errors, false);
    checkPoliteAndMeta(map.question, `${id}.question`, errors, false);
    checkPoliteAndMeta(map.analogy, `${id}.analogy`, errors, false);
    checkPoliteAndMeta(map.detail, `${id}.detail`, errors, false);
    checkPoliteAndMeta(map.deepNote, `${id}.deepNote`, errors, false);
    for (const rv of map.relatedViews ?? []) {
      if (!byId.has(rv.mapId)) {
        errors.push(`${id}: relatedViews가 없는 지도를 가리킨다: ${rv.mapId}`);
      } else if (rv.mapId !== id) {
        const peer = mapById.get(rv.mapId);
        if (peer && !(peer.relatedViews ?? []).some((p) => p.mapId === id)) {
          errors.push(`${id}: relatedViews가 단방향이다 (${id} -> ${rv.mapId}, 역방향 링크 없음)`);
        }
      }
    }
    if (map.quiz) {
      validateQuiz(id, map.quiz, errors);
    }

    let present: Set<string>;
    let presentEdges: globalThis.Map<string, { from: string; to: string }> | undefined;

    if (diagram.kind === "sequence") {
      if (map.depth === undefined && map.level !== "detail") errors.push(`${id}: 순서 다이어그램은 detail 계층에만 쓸 수 있다`);
      const actors = new Set(diagram.participants);
      for (const p of diagram.participants) {
        if (!Object.hasOwn(elements.nodes, p)) errors.push(`${id}: 없는 노드를 참조한다: ${p}`);
      }
      for (const step of diagram.steps) {
        const outsider = [step.from, step.to].find((end) => !actors.has(end));
        if (outsider !== undefined) {
          errors.push(`${id}: 참여자가 아닌 단계가 있다: ${outsider}`);
          continue;
        }
        const sid = stepId(step.from, step.to);
        if (!Object.hasOwn(elements.edges, sid)) errors.push(`${id}: 단계의 설명이 없다: ${sid}`);
      }
      present = actors;
    } else if (diagram.kind === "state") {
      if (map.depth === undefined && map.level !== "detail") errors.push(`${id}: 상태 머신 다이어그램은 detail 계층에만 쓸 수 있다`);
      present = new Set<string>();
      for (const st of diagram.states) {
        if (!st.id || !st.label || !st.summary) errors.push(`${id}: 상태 항목의 필수 필드(id, label, summary)가 비어 있다`);
        if (present.has(st.id)) errors.push(`${id}: 상태 ID가 중복된다: ${st.id}`);
        present.add(st.id);
        checkPoliteAndMeta(st.summary, `${id}.states.${st.id}.summary`, errors, false);
        checkPoliteAndMeta(st.analogy, `${id}.states.${st.id}.analogy`, errors, false);
        checkPoliteAndMeta(st.detail, `${id}.states.${st.id}.detail`, errors, false);
        checkPoliteAndMeta(st.pitfall, `${id}.states.${st.id}.pitfall`, errors, false);
        checkPoliteAndMeta(st.deepNote, `${id}.states.${st.id}.deepNote`, errors, false);
      }
      const trIds = new Set<string>();
      for (const tr of diagram.transitions) {
        if (!tr.id || !tr.label || !tr.explanation) errors.push(`${id}: 전이 항목의 필수 필드가 비어 있다: ${tr.id}`);
        if (trIds.has(tr.id)) errors.push(`${id}: 전이 ID가 중복된다: ${tr.id}`);
        trIds.add(tr.id);
        checkPoliteAndMeta(tr.explanation, `${id}.transitions.${tr.id}.explanation`, errors, false);
        if (!present.has(tr.from) || !present.has(tr.to)) {
          errors.push(`${id}: 전이가 없는 상태를 참조한다: ${tr.id} (${tr.from} -> ${tr.to})`);
        }
      }
    } else if (diagram.kind === "anatomy") {
      if (map.depth === undefined && map.level !== "detail") errors.push(`${id}: 해부도 다이어그램은 detail 계층에만 쓸 수 있다`);
      present = new Set<string>();
      for (const grp of diagram.groups) {
        if (!grp.id || !grp.title) errors.push(`${id}: 해부도 그룹의 id 또는 title이 없다`);
        for (const item of grp.items) {
          if (!item.id || !item.label || !item.summary) errors.push(`${id}: 해부도 항목의 필수 필드가 비어 있다: ${item.id}`);
          if (present.has(item.id)) errors.push(`${id}: 해부도 항목 ID가 중복된다: ${item.id}`);
          present.add(item.id);
          checkPoliteAndMeta(item.summary, `${id}.anatomy.${item.id}.summary`, errors, false);
          checkPoliteAndMeta(item.analogy, `${id}.anatomy.${item.id}.analogy`, errors, false);
          checkPoliteAndMeta(item.detail, `${id}.anatomy.${item.id}.detail`, errors, false);
          checkPoliteAndMeta(item.pitfall, `${id}.anatomy.${item.id}.pitfall`, errors, false);
          checkPoliteAndMeta(item.deepNote, `${id}.anatomy.${item.id}.deepNote`, errors, false);
        }
      }
    } else {
      const groupIds = new Set<string>();
      for (const g of diagram.groups ?? []) {
        if (groupIds.has(g.id)) errors.push(`${id}: 그룹 ID가 중복된다: ${g.id}`);
        groupIds.add(g.id);
      }

      present = new Set<string>();
      for (const node of diagram.nodes) {
        if (!Object.hasOwn(elements.nodes, node.id)) errors.push(`${id}: 없는 노드를 참조한다: ${node.id}`);
        if (present.has(node.id)) errors.push(`${id}: 노드가 중복된다: ${node.id}`);
        present.add(node.id);
        if (node.drill && !byId.has(node.drill)) {
          errors.push(`${id}: 노드 ${node.id}의 drill 대상 지도가 없다: ${node.drill}`);
        } else if (node.drill && map.depth !== undefined) {
          const targetMap = mapById.get(node.drill);
          if (targetMap) {
            if (depthOfMap(targetMap) <= depthOfMap(map)) {
              errors.push(`${id}: 노드 ${node.id}의 drill(${node.drill})은 더 깊은 계층이어야 한다 (수평·상위 이동은 portal 사용)`);
            }
            const existingParent = drillParentByTarget.get(node.drill);
            if (existingParent && existingParent !== id) {
              errors.push(`${id}: 지도 ${node.drill}에 여러 상위 지도(${existingParent}, ${id})가 drill하고 있다 (정식 부모 1곳만 drill, 나머지는 portal 사용)`);
            } else {
              drillParentByTarget.set(node.drill, id);
            }
          }
        }
        if (node.portal) {
          const parsedPortal = parsePortalTarget(node.portal);
          if (!parsedPortal) {
            errors.push(`${id}: 노드 ${node.id}의 portal 대상 형식이 잘못되었다: ${node.portal}`);
          } else if (!parsedPortal.topic && !byId.has(parsedPortal.mapId)) {
            errors.push(`${id}: 노드 ${node.id}의 portal 대상 지도가 없다: ${node.portal}`);
          }
        }
        if (node.group && !groupIds.has(node.group)) {
          errors.push(`${id}: 노드 ${node.id}의 group이 정의되지 않았다: ${node.group}`);
        }
      }
      presentEdges = new BuiltInMap<string, { from: string; to: string }>();
      for (const edge of diagram.edges) {
        const eid = edgeId(edge.from, edge.to);
        if (![edge.from, edge.to].every((end) => present.has(end))) {
          errors.push(`${id}: 선의 끝 노드가 지도에 없다: ${eid}`);
          continue;
        }
        presentEdges.set(eid, { from: edge.from, to: edge.to });
        // 끝 노드가 요소로 존재하지 않으면 "없는 노드" 오류가 이미 나왔으므로 설명은 검사하지 않는다.
        if (bothExist(edge, elements.nodes) && !Object.hasOwn(elements.edges, eid)) {
          errors.push(`${id}: 선의 설명이 없다: ${eid}`);
        }
      }
    }

    mapNodes.set(id, present);
    if (presentEdges) mapEdges.set(id, presentEdges);
    mapEvidenceIds.set(id, new Set((map.evidence ?? []).map((e) => e.id)));
    if (map.evidence) {
      validateEvidence(id, map.evidence, present, presentEdges, errors);
    }
  }

  if (chapters !== undefined) {
    validateChapters(chapters, mapNodes, mapEdges, mapEvidenceIds, errors);
  }

  if (sources !== undefined) validateSources(sources, errors);

  if (!byId.has(topic.root)) {
    errors.push(`topic.root: 지도가 없다: ${topic.root}`);
  } else {
    const seen = reachable(topic, maps);
    for (const map of maps) {
      if (!seen.has(map.id)) errors.push(`${map.id}: 시작 지도에서 drill로 도달할 수 없다`);
    }
  }

  scanProhibited(topic, "topic", errors);
  scanProhibited(elements, "elements", errors);
  scanProhibited(maps, "maps", errors);
  if (chapters) scanProhibited(chapters, "chapters", errors);

  // 같은 결함이 두 번 보고되지 않도록 중복을 없앤다. 순서는 첫 등장 순서다.
  return [...new Set(errors)];
}

export function readTopic(dir: string): TopicBundle {
  const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), "utf8")) as T;
  const topic = read<Topic>("topic.json");
  const elements = read<Elements>("elements.json");
  const maps = readdirSync(join(dir, "maps"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => read<Map>(join("maps", f)));
  const chapters = existsSync(join(dir, "book.json")) ? read<BookChapter[]>("book.json") : undefined;
  const sources = existsSync(join(dir, "sources.json")) ? read<Source[]>("sources.json") : undefined;
  const bundle: TopicBundle =
    chapters !== undefined ? { topic, elements, maps, chapters } : { topic, elements, maps };
  if (sources !== undefined) bundle.sources = sources;
  const errors = validate(bundle);
  if (errors.length) throw new Error(`콘텐츠 오류 ${errors.length}건:\n  - ${errors.join("\n  - ")}`);
  return bundle;
}

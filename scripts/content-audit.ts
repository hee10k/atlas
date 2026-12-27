// 계획서 §2.1 기준선을 같은 대상·같은 방식으로 센다. 콘텐츠는 수정하지 않고 측정만 한다.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readTopic } from "./validate.ts";
import type { BookSection, Map, TopicBundle } from "../src/types.ts";

/** 편집 목표: 전체 서사(본문+problem+callout+limit) 90,000자 이상. */
const NARRATIVE_TARGET = 90_000;
const BODY_SHORT = 200;
const BODY_FULL = 300;

export interface SectionAudit {
  id: string;
  /** 코드 포인트 수. paragraphs가 있으면 공백 하나로 합친 값, 없으면 body. */
  bodyLength: number;
}

export interface RatioMetric {
  key: string;
  label: string;
  numerator: number;
  denominator: number;
  /** 반올림 전 원값. 분모가 0이면 NaN이다. */
  value: number;
  /** 목표가 없는 정보 항목은 null이다. */
  target: number | null;
  pass: boolean | null;
}

export interface TopicAudit {
  topicId: string;
  mapCount: number;
  mapUniqueCount: number;
  chapterCount: number;
  sectionCount: number;
  sections: SectionAudit[];
  shortSections: SectionAudit[];
  midSections: SectionAudit[];
  /** 300자 이상 절 수. */
  longSectionCount: number;
  bodyBothFields: SectionAudit[];
  /** paragraphs가 빈 배열이거나 공백뿐인 단락을 가진 절. */
  emptyParagraphSections: string[];
  blankParagraphSections: string[];
  duplicateIds: string[];
  bodyTotal: number;
  narrativeTotal: number;
  nodeCount: number;
  nodeMissingDeepNote: string[];
  mapMissingDeepNote: string[];
  sectionMissingPredict: string[];
  sectionMissingCase: string[];
  spotlightSectionCount: number;
  metrics: RatioMetric[];
}

const codePoints = (s: string): number => [...s].length;
const blank = (s: string | undefined): boolean => s === undefined || s.trim().length === 0;

/** 본문. paragraphs가 비어 있지 않으면 단락 사이에 공백 하나를 넣어 합치고, 아니면 body를 쓴다. 둘을 더하지 않는다. */
export function sectionBody(section: BookSection): string {
  if (section.paragraphs !== undefined && section.paragraphs.length > 0) {
    return section.paragraphs.filter((p) => !blank(p)).join(" ");
  }
  return section.body ?? "";
}

function auditSections(sections: BookSection[], seenText: Set<string>): Pick<TopicAudit, "sections" | "shortSections" | "midSections" | "longSectionCount" | "bodyBothFields" | "emptyParagraphSections" | "blankParagraphSections" | "bodyTotal" | "narrativeTotal"> {
  const result = {
    sections: [] as SectionAudit[],
    shortSections: [] as SectionAudit[],
    midSections: [] as SectionAudit[],
    longSectionCount: 0,
    bodyBothFields: [] as SectionAudit[],
    emptyParagraphSections: [] as string[],
    blankParagraphSections: [] as string[],
    bodyTotal: 0,
    narrativeTotal: 0,
  };
  const narrative = (text: string | undefined): void => {
    if (blank(text) || seenText.has(text!)) return;
    seenText.add(text!);
    result.narrativeTotal += codePoints(text!);
  };
  for (const section of sections) {
    const body = sectionBody(section);
    const entry = { id: section.id, bodyLength: codePoints(body) };
    result.sections.push(entry);
    if (entry.bodyLength < BODY_SHORT) result.shortSections.push(entry);
    else if (entry.bodyLength < BODY_FULL) result.midSections.push(entry);
    else result.longSectionCount += 1;
    if (section.paragraphs !== undefined && section.paragraphs.length === 0) result.emptyParagraphSections.push(section.id);
    if (section.paragraphs?.some((p) => blank(p))) result.blankParagraphSections.push(section.id);
    if (section.paragraphs !== undefined && section.paragraphs.length > 0 && !blank(section.body)) result.bodyBothFields.push(entry);
    narrative(body);
    narrative(section.problem);
    narrative(section.callout);
    narrative(section.limit);
  }
  result.bodyTotal = result.sections.reduce((sum, s) => sum + s.bodyLength, 0);
  return result;
}

export function ratio(key: string, label: string, numerator: number, denominator: number, target: number | null): RatioMetric {
  const value = denominator === 0 ? Number.NaN : numerator / denominator;
  return { key, label, numerator, denominator, value, target, pass: target !== null && denominator > 0 ? value <= target : null };
}

export function auditTopic(bundle: TopicBundle): TopicAudit {
  const sections = bundle.chapters?.flatMap((c) => c.sections) ?? [];
  const maps: Map[] = bundle.maps;
  const nodeIds = Object.keys(bundle.elements.nodes);
  const seenText = new Set<string>();
  const counted = auditSections(sections, seenText);
  const ids = new Set<string>();
  const duplicateIds: string[] = [];
  for (const section of sections) {
    if (ids.has(section.id) && !duplicateIds.includes(section.id)) duplicateIds.push(section.id);
    ids.add(section.id);
  }
  const spotlit = sections.filter((s) => (s.spotlightNodes?.length ?? 0) > 0).length;
  const nodeMissingDeepNote = nodeIds.filter((id) => blank(bundle.elements.nodes[id].deepNote));
  const sectionMissingPredict = sections.filter((s) => blank(s.predictQuestion)).map((s) => s.id);
  const sectionMissingCase = sections.filter((s) => blank(s.caseId)).map((s) => s.id);
  return {
    topicId: bundle.topic.id,
    mapCount: maps.length,
    mapUniqueCount: new Set(maps.map((m) => m.id)).size,
    chapterCount: bundle.chapters?.length ?? 0,
    sectionCount: sections.length,
    ...counted,
    duplicateIds,
    nodeCount: nodeIds.length,
    nodeMissingDeepNote,
    mapMissingDeepNote: maps.filter((m) => blank(m.deepNote)).map((m) => m.id),
    sectionMissingPredict,
    sectionMissingCase,
    spotlightSectionCount: spotlit,
    metrics: [
      { key: "narrativeTotal", label: "전체 서사(자)", numerator: counted.narrativeTotal, denominator: NARRATIVE_TARGET, value: counted.narrativeTotal / NARRATIVE_TARGET, target: 1, pass: counted.narrativeTotal >= NARRATIVE_TARGET },
      // 계획서가 수치 목표를 정하지 않은 항목은 판정 없이 분자·분모만 싣는다.
      ratio("shortBodyRatio", "본문 200자 미만 절 비중", counted.shortSections.length, sections.length, null),
      ratio("midBodyRatio", "본문 200~299자 절 비중", counted.midSections.length, sections.length, null),
      ratio("nodeDeepNoteRatio", "노드 deepNote 누락 비중", nodeMissingDeepNote.length, nodeIds.length, null),
      ratio("predictQuestionRatio", "predictQuestion 누락 비중", sectionMissingPredict.length, sections.length, null),
      ratio("caseIdRatio", "caseId 누락 비중", sectionMissingCase.length, sections.length, null),
      ratio("spotlightRatio", "점진적 조명 적용 절 비중", spotlit, sections.length, null),
    ],
  };
}

const pct = (value: number): string => (Number.isNaN(value) ? "n/a" : `${(value * 100).toFixed(1)}%`);
const num = (value: number): string => value.toLocaleString("en-US");
const list = (ids: readonly string[]): string => (ids.length ? ids.join(", ") : "없음");
const verdict = (pass: boolean | null): string => (pass === null ? "정보" : pass ? "충족" : "미달");

export function formatReport(audit: TopicAudit): string {
  const lines = [
    `# ${audit.topicId}`,
    `지도 ${audit.mapCount}(고유 ${audit.mapUniqueCount}) · 장 ${audit.chapterCount} · 절 ${audit.sectionCount}`,
    `본문 200자 미만 ${audit.shortSections.length} · 200~299자 ${audit.midSections.length} · 300자 이상 ${audit.longSectionCount} · 본문 합계 ${num(audit.bodyTotal)}자`,
    `전체 서사(본문+problem+callout+limit, 중복 제거) ${num(audit.narrativeTotal)}자 (목표 ${num(NARRATIVE_TARGET)})`,
    `노드 ${audit.nodeCount} · deepNote 누락 ${audit.nodeMissingDeepNote.length}`,
    `predictQuestion 누락 ${audit.sectionMissingPredict.length} · caseId 누락 ${audit.sectionMissingCase.length} · 점진적 조명 적용 절 ${audit.spotlightSectionCount}`,
    "",
    "## 비율(반올림 전 원값으로 판정)",
    ...audit.metrics.map((m) => `- ${m.label}: ${m.numerator}/${m.denominator} = ${pct(m.value)} [${verdict(m.pass)}]`),
    "",
    "## 미달 항목",
    `본문 200자 미만(${audit.shortSections.length}): ${list(audit.shortSections.map((s) => s.id))}`,
    `노드 deepNote 누락(${audit.nodeMissingDeepNote.length}): ${list(audit.nodeMissingDeepNote)}`,
    `predictQuestion 누락(${audit.sectionMissingPredict.length}): ${list(audit.sectionMissingPredict)}`,
    `caseId 누락(${audit.sectionMissingCase.length}): ${list(audit.sectionMissingCase)}`,
    "",
    "## 경고",
    `중복 절 ID: ${list(audit.duplicateIds)}`,
    `본문·단락 두 필드 공존: ${list(audit.bodyBothFields.map((s) => s.id))}`,
    `paragraphs 빈 배열(body 사용): ${list(audit.emptyParagraphSections)}`,
    `공백뿐인 단락: ${list(audit.blankParagraphSections)}`,
    `지도 deepNote 누락(v4.0 감사): ${list(audit.mapMissingDeepNote)}`,
  ];
  return lines.join("\n");
}

const TOPIC_DIRS = ["k8s", "network", "os"];

function main(): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "content", "topics");
  const reports = TOPIC_DIRS.map((dir) => {
    const bundle = readTopic(join(root, dir));
    return formatReport(auditTopic(bundle));
  });
  console.log(reports.join("\n\n"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();

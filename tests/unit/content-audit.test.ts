import test from "node:test";
import assert from "node:assert/strict";
import { auditTopic, ratio } from "../../scripts/content-audit.ts";
import type { BookChapter, BookSection, TopicBundle } from "../../src/types.ts";

const repeat = (ch: string, n: number): string => ch.repeat(n);
const codePoints = (s: string): number => [...s].length;

function section(id: string, body: string, extra: Partial<BookSection> = {}): BookSection {
  return { id, title: id, body, mapId: "C1-01", ...extra };
}

function bundle(sections: BookSection[]): TopicBundle {
  const chapters: BookChapter[] = [{ id: "ch1", part: "1부", title: "장", question: "왜?", sections }];
  return {
    topic: { id: "t", title: "T", root: "C1-01", levels: {}, edgeKinds: {}, glossary: {} },
    elements: { nodes: {}, edges: {} },
    maps: [],
    chapters,
  };
}

test("본문 길이는 코드 포인트 수로 199/200, 279/280, 299/300을 구분한다", () => {
  const lengths = [199, 200, 279, 280, 299, 300];
  const audit = auditTopic(bundle(lengths.map((n) => section(`s${n}`, repeat("가", n)))));
  assert.deepEqual(
    audit.shortSections.map((s) => s.id),
    ["s199"],
  );
  assert.deepEqual(
    audit.midSections.map((s) => s.id),
    ["s200", "s279", "s280", "s299"],
  );
  assert.equal(audit.bodyTotal, lengths.reduce((a, b) => a + b, 0));
});

test("paragraphs가 있으면 단락을 공백 하나로 합치고 body는 중복 합산하지 않는다", () => {
  const audit = auditTopic(
    bundle([
      section("s1", "짧다", { paragraphs: [repeat("나", 100), repeat("다", 99)] }),
      section("s2", "본문만", { paragraphs: [] }),
      section("s3", "본문만"),
    ]),
  );
  assert.equal(audit.sections.find((s) => s.id === "s1")!.bodyLength, 200);
  assert.equal(audit.sections.find((s) => s.id === "s2")!.bodyLength, 3);
  assert.equal(audit.bodyTotal, 206);
  assert.deepEqual(audit.bodyBothFields.map((s) => s.id), ["s1"]);
  assert.deepEqual(audit.emptyParagraphSections, ["s2"]);
});

test("한글·기호·이모지는 코드 포인트로 센다", () => {
  const text = "각, 기호·!? 🚀";
  const audit = auditTopic(bundle([section("s", text)]));
  assert.equal(audit.sections[0].bodyLength, codePoints(text));
});

test("공백뿐인 단락은 불합격으로 보고한다", () => {
  const audit = auditTopic(bundle([section("s", "x", { paragraphs: ["  ", "\t"] })]));
  assert.equal(audit.bodyTotal, 0);
  assert.deepEqual(audit.blankParagraphSections, ["s"]);
});

test("중복 절 ID를 보고한다", () => {
  const audit = auditTopic(bundle([section("s", "x"), section("s", "y"), section("t", "z")]));
  assert.deepEqual(audit.duplicateIds, ["s"]);
  assert.equal(audit.sectionCount, 3);
});

test("같은 글을 여러 절이 재사용하면 전체 서사는 한 번만 센다", () => {
  const extra = { problem: repeat("나", 10), callout: repeat("다", 5), limit: repeat("라", 2) };
  const audit = auditTopic(bundle([section("s1", repeat("가", 100), extra), section("s2", repeat("가", 100), extra)]));
  // 본문 합계는 절마다 센다. 전체 서사는 같은 글을 한 번만 센다.
  assert.equal(audit.bodyTotal, 200);
  assert.equal(audit.narrativeTotal, 100 + 10 + 5 + 2);
});

test("비율 판정은 반올림 전 원값으로 한다", () => {
  const audit = auditTopic(bundle([section("s", repeat("가", 200), { spotlightNodes: [] }), section("t", repeat("가", 199))]));
  const metric = audit.metrics.find((m) => m.key === "spotlightRatio")!;
  assert.equal(metric.numerator, 0);
  assert.equal(metric.denominator, 2);
  assert.equal(metric.value, 0);
  assert.equal(metric.pass, null);
});

test("비율 판정은 반올림하면 같아지는 값이라도 원값으로 구분한다", () => {
  // 2/3 = 0.6666… 과 0.667 은 소수 셋째 자리까지 반올림하면 같지만 원값은 다르다.
  assert.equal((2 / 3).toFixed(3), (0.667).toFixed(3));
  const target = 2 / 3;
  assert.equal(ratio("k", "l", 2, 3, target).pass, true);
  assert.equal(ratio("k", "l", 667, 1000, target).pass, false);
  assert.equal(ratio("k", "l", 0, 0, target).pass, null);
  assert.equal(ratio("k", "l", 2, 3, null).pass, null);
});

test("노드·절 누락과 조명 적용 절을 집계한다", () => {
  const b = bundle([
    section("s", repeat("가", 300), { predictQuestion: "왜?", caseId: "c1", spotlightNodes: ["n"] }),
    section("t", repeat("가", 300)),
  ]);
  b.elements.nodes = { n: { name: "n", kind: "k", summary: "요약", deepNote: "깊이", related: [] }, m: { name: "m", kind: "k", summary: "요약", related: [] } };
  const audit = auditTopic(b);
  assert.equal(audit.nodeCount, 2);
  assert.deepEqual(audit.nodeMissingDeepNote, ["m"]);
  assert.deepEqual(audit.sectionMissingPredict, ["t"]);
  assert.deepEqual(audit.sectionMissingCase, ["t"]);
  assert.equal(audit.spotlightSectionCount, 1);
});

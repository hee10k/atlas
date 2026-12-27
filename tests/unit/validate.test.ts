import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTopic, validate, type TopicInput } from "../../scripts/validate.ts";
import type { GraphDiagram, SequenceDiagram } from "../../src/types.ts";

function input(): TopicInput {
  return {
    topic: { id: "t", title: "T", root: "C1-01", levels: {}, edgeKinds: {}, glossary: {} },
    elements: {
      nodes: {
        a: { name: "A", kind: "k", summary: "설명 a", related: ["b"] },
        b: { name: "B", kind: "k", summary: "설명 b", related: [] },
        c: { name: "C", kind: "k", summary: "설명 c", related: [] },
      },
      edges: {
        "a--b": { from: "a", to: "b", label: "라벨", kind: "request", explanation: "a가 b에 요청합니다." },
        "b--c": { from: "b", to: "c", label: "라벨", kind: "data", explanation: "b가 c의 데이터를 읽습니다." },
        "a-->b": { from: "a", to: "b", label: "요청", kind: "request", explanation: "a가 b에 메시지를 보냅니다." },
        "b-->a": { from: "b", to: "a", label: "응답", kind: "data", explanation: "b가 a에 응답합니다." },
      },
    },
    maps: [
      {
        id: "C1-01", level: "context", title: "전체", order: 1, summary: "요약",
        diagram: {
          kind: "graph",
          nodes: [{ id: "a", drill: "C2-01" }, { id: "b" }, { id: "c" }],
          edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }],
        },
      },
      {
        id: "C2-01", level: "container", title: "A 내부", order: 2, summary: "요약",
        diagram: { kind: "graph", nodes: [{ id: "b", drill: "DYN-01" }, { id: "c" }], edges: [{ from: "b", to: "c" }] },
      },
      {
        id: "DYN-01", level: "detail", title: "동작", order: 3, summary: "요약",
        diagram: {
          kind: "sequence",
          participants: ["a", "b"],
          steps: [{ from: "a", to: "b" }, { from: "b", to: "a" }],
        },
      },
    ],
  };
}

const graph = (m: { diagram: unknown }): GraphDiagram => m.diagram as GraphDiagram;

test("올바른 주제는 오류가 없다", () => {
  assert.deepEqual(validate(input()), []);
});

test("없는 노드를 참조하는 선은 오류다", () => {
  const i = input();
  graph(i.maps[0]!).edges.push({ from: "a", to: "missing" });
  assert.deepEqual(validate(i), ["C1-01: 선의 끝 노드가 지도에 없다: a--missing"]);
});

test("drill 대상 지도가 없으면 오류다", () => {
  const i = input();
  graph(i.maps[0]!).nodes[1]!.drill = "C2-99";
  assert.deepEqual(validate(i), ["C1-01: 노드 b의 drill 대상 지도가 없다: C2-99"]);
});

test("선의 설명이 없으면 오류다", () => {
  const i = input();
  graph(i.maps[0]!).edges.push({ from: "a", to: "c" });
  assert.deepEqual(validate(i), ["C1-01: 선의 설명이 없다: a--c"]);
});

test("선 종류가 정의되지 않으면 오류다", () => {
  const i = input();
  i.elements.edges["a--b"]!.kind = "unknown";
  assert.deepEqual(validate(i), ["elements: 알 수 없는 선 종류다: unknown (a--b)"]);
});

test("순서 다이어그램이 detail 계층이 아니면 오류다", () => {
  const i = input();
  i.maps[2]!.level = "component";
  assert.deepEqual(validate(i), [
    "DYN-01: 계층 component과 ID 접두사가 맞지 않는다",
    "DYN-01: 순서 다이어그램은 detail 계층에만 쓸 수 있다",
  ]);
});

test("순서 단계의 보내는 쪽이 참여자가 아니면 오류다", () => {
  const i = input();
  (i.maps[2]!.diagram as SequenceDiagram).steps.push({ from: "c", to: "a" });
  assert.deepEqual(validate(i), ["DYN-01: 참여자가 아닌 단계가 있다: c"]);
});

test("순서 단계의 설명이 없으면 오류다", () => {
  const i = input();
  (i.maps[2]!.diagram as SequenceDiagram).steps.push({ from: "a", to: "b" });
  delete i.elements.edges["a-->b"];
  assert.deepEqual(validate(i), ["DYN-01: 단계의 설명이 없다: a-->b"]);
});

test("학습 순번이 중복되면 오류다", () => {
  const i = input();
  i.maps[1]!.order = 1;
  assert.deepEqual(validate(i), ["C2-01: 학습 순번 1이 중복된다"]);
});

test("시작 지도가 없으면 오류다", () => {
  const i = input();
  i.topic.root = "C9-99";
  assert.deepEqual(validate(i), ["topic.root: 지도가 없다: C9-99"]);
});

test("관련 노드가 없으면 오류다", () => {
  const i = input();
  i.elements.nodes.a!.related.push("nobody");
  assert.deepEqual(validate(i), ["elements: 노드 a의 관련 노드가 없다: nobody"]);
});

test("drill로 도달할 수 없는 지도는 오류다", () => {
  const i = input();
  delete graph(i.maps[0]!).nodes[0]!.drill;
  delete graph(i.maps[1]!).nodes[0]!.drill;
  assert.deepEqual(validate(i), [
    "C2-01: 시작 지도에서 drill로 도달할 수 없다",
    "DYN-01: 시작 지도에서 drill로 도달할 수 없다",
  ]);
});

test("받는 쪽이 참여자가 아니면 그 받는 쪽을 지적한다", () => {
  const i = input();
  (i.maps[2]!.diagram as SequenceDiagram).steps.push({ from: "a", to: "zzz" });
  assert.deepEqual(validate(i), ["DYN-01: 참여자가 아닌 단계가 있다: zzz"]);
});

test("Object.prototype의 이름을 가진 참조는 없는 것으로 본다", () => {
  const i = input();
  i.elements.nodes.a!.related.push("valueOf");
  i.elements.nodes.b!.related.push("hasOwnProperty");
  assert.deepEqual(validate(i), [
    "elements: 노드 a의 관련 노드가 없다: valueOf",
    "elements: 노드 b의 관련 노드가 없다: hasOwnProperty",
  ]);
});

test("알 수 없는 선 종류로 toString을 쓰면 오류다", () => {
  const i = input();
  i.elements.edges["a--b"]!.kind = "toString";
  assert.deepEqual(validate(i), ["elements: 알 수 없는 선 종류다: toString (a--b)"]);
});

test("노드 ID에 --가 들어간 선 ID도 올바른 것으로 본다", () => {
  const i = input();
  i.elements.nodes["x--y"] = { name: "X", kind: "k", summary: "s", related: [] };
  i.elements.edges["a--x--y"] = { from: "a", to: "x--y", label: "l", kind: "request", explanation: "e" };
  graph(i.maps[0]!).nodes.push({ id: "x--y" });
  graph(i.maps[0]!).edges.push({ from: "a", to: "x--y" });
  assert.deepEqual(validate(i), []);
});

test("요소에 없는 노드로 가는 선은 설명 오류를 덧붙이지 않는다", () => {
  const i = input();
  graph(i.maps[0]!).nodes.push({ id: "ghost" });
  graph(i.maps[0]!).edges.push({ from: "a", to: "ghost" });
  assert.deepEqual(validate(i), ["C1-01: 없는 노드를 참조한다: ghost"]);
});

test("보내는 쪽이 빈 문자열인 단계는 참여자 오류로 본다", () => {
  const i = input();
  (i.maps[2]!.diagram as SequenceDiagram).steps.push({ from: "", to: "a" });
  assert.deepEqual(validate(i), ["DYN-01: 참여자가 아닌 단계가 있다: "]);
});

test("요소의 선이 없는 노드를 가리키면 오류다", () => {
  const i = input();
  i.elements.edges["a--nope"] = { from: "a", to: "nope", label: "l", kind: "request", explanation: "e" };
  assert.deepEqual(validate(i), ["elements: 선 a--nope의 끝 노드가 없다: nope"]);
});

test("상위 drill이 끊기면 그 아래 지도도 도달할 수 없다", () => {
  const i = input();
  delete graph(i.maps[0]!).nodes[0]!.drill;
  assert.deepEqual(validate(i), [
    "C2-01: 시작 지도에서 drill로 도달할 수 없다",
    "DYN-01: 시작 지도에서 drill로 도달할 수 없다",
  ]);
});

const validInput = input;

test("evidence case가 지도에 없는 노드나 선을 가리키면 오류를 보고한다", () => {
  const input = validInput();
  input.maps[0]!.evidence = [{
    id: "bad-case",
    label: "라벨 불일치",
    summary: "선택된 대상이 0개다.",
    highlightNodes: ["missing_node"],
    highlightEdges: ["user--missing_node"],
    faultNodes: ["missing_node"],
    terminal: "Endpoints: 0",
    nextCheck: "라벨 확인",
  }];
  const errors = validate(input);
  assert.ok(errors.some((e) => e.includes("missing_node")));
});

test("node.portal이 존재하지 않는 지도를 가리키면 오류를 보고한다", () => {
  const input = validInput();
  if (input.maps[0]!.diagram.kind === "graph") {
    input.maps[0]!.diagram.nodes[0]!.portal = "C2-99";
  }
  const errors = validate(input);
  assert.ok(errors.some((e) => e.includes("portal")));
});

test("콘텐츠 문자열에 엠대시(—)가 포함되면 검증 오류를 보고한다", () => {
  const input = validInput();
  input.maps[0]!.summary = "테스트 — 금지 문구";
  const errors = validate(input);
  assert.ok(errors.some((e) => e.includes("엠대시")));
});

test("diagram.groups ID 중복과 존재하지 않는 node.group을 보고한다", () => {
  const i = validInput();
  graph(i.maps[0]!).groups = [
    { id: "g1", label: "그룹 1", tone: "blue" },
    { id: "g1", label: "그룹 1 중복" },
  ];
  graph(i.maps[0]!).nodes[0]!.group = "missing-group";
  const errors = validate(i);
  assert.ok(errors.some((e) => e.includes("g1")));
  assert.ok(errors.some((e) => e.includes("missing-group")));
});

test("evidence case의 중복 id와 빈 필수 필드를 보고한다", () => {
  const i = validInput();
  i.maps[0]!.evidence = [
    {
      id: "dup",
      label: "",
      summary: "",
      terminal: "",
      nextCheck: "",
    },
    {
      id: "dup",
      label: "정상",
      summary: "요약",
      terminal: "ok",
      nextCheck: "확인",
    },
  ];
  const errors = validate(i);
  assert.ok(errors.some((e) => e.includes("dup")));
  assert.ok(errors.some((e) => e.includes("label")));
});

test("book chapters의 잘못된 mapId, focusNode, caseId를 보고한다", () => {
  const i = validInput();
  i.maps[0]!.evidence = [{
    id: "case-1",
    label: "정상",
    summary: "요약",
    terminal: "ok",
    nextCheck: "확인",
  }];
  i.chapters = [{
    id: "ch-1",
    part: "Part 1",
    title: "1장",
    question: "질문",
    sections: [
      { id: "s1", title: "절 1", body: "본문", mapId: "C9-99" },
      { id: "s2", title: "절 2", body: "본문", mapId: "C1-01", focusNode: "nope", caseId: "nope-case" },
    ],
  }];
  const errors = validate(i);
  assert.ok(errors.some((e) => e.includes("C9-99")));
  assert.ok(errors.some((e) => e.includes("nope")));
  assert.ok(errors.some((e) => e.includes("nope-case")));
});

test("올바른 groups, portals, evidence, chapters는 오류가 없다", () => {
  const i = validInput();
  graph(i.maps[0]!).groups = [{ id: "g1", label: "그룹 1", tone: "teal" }];
  graph(i.maps[0]!).nodes[0]!.group = "g1";
  graph(i.maps[0]!).nodes[1]!.portal = "C2-01";
  i.maps[0]!.question = "핵심 질문";
  i.maps[0]!.evidence = [{
    id: "case-1",
    label: "정상",
    summary: "요약",
    statusStrip: "정상",
    highlightNodes: ["a"],
    highlightEdges: ["a--b"],
    faultNodes: ["b"],
    faultBadges: { b: "WARN" },
    terminal: "ok",
    diff: [{ field: "replicas", before: "1", after: "2", changed: true }],
    nextCheck: "확인",
  }];
  i.chapters = [{
    id: "ch-1",
    part: "Part 1",
    title: "1장",
    question: "질문",
    sections: [
      { id: "s1", title: "절 1", body: "본문", mapId: "C1-01", focusNode: "a", caseId: "case-1", callout: "참고" },
    ],
  }];
  assert.deepEqual(validate(i), []);
});

test("readTopic은 book.json이 있으면 chapters를 읽어 검증하고 반환한다", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-topic-"));
  try {
    const i = validInput();
    mkdirSync(join(dir, "maps"));
    writeFileSync(join(dir, "topic.json"), JSON.stringify(i.topic));
    writeFileSync(join(dir, "elements.json"), JSON.stringify(i.elements));
    for (const m of i.maps) {
      writeFileSync(join(dir, "maps", `${m.id}.json`), JSON.stringify(m));
    }
    const withoutBook = readTopic(dir);
    assert.equal(withoutBook.chapters, undefined);

    const chapters = [{
      id: "ch-1",
      part: "Part 1",
      title: "1장",
      question: "질문",
      sections: [{ id: "s1", title: "절 1", body: "본문", mapId: "C1-01", focusNode: "a" }],
    }];
    writeFileSync(join(dir, "book.json"), JSON.stringify(chapters));
    const withBook = readTopic(dir);
    assert.deepEqual(withBook.chapters, chapters);

    writeFileSync(join(dir, "book.json"), JSON.stringify({ notAnArray: true }));
    assert.throws(() => readTopic(dir), /book\.json: 배열 형식이어야 한다/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("M1 품질 게이트: 중복 노드 이름, 삭제된 문구, highlight/fault 충돌, 고아 highlightEdge, choiceExplanations 불일치를 잡는다", () => {
  const i = validInput();
  i.elements.nodes.c!.name = "A";
  i.maps[0]!.evidence = [{
    id: "bad-gate",
    label: "충돌 사례",
    summary: "요약",
    highlightNodes: ["a", "b"],
    highlightEdges: ["b--c"],
    faultNodes: ["b"],
    terminal: "ok",
    nextCheck: "시뮬레이터에서 확인",
  }];
  i.maps[0]!.quiz = {
    question: "질문",
    choices: ["1", "2", "3", "4"],
    answer: 0,
    choiceExplanations: ["하나만"],
  };
  const errors = validate(i);
  assert.ok(errors.some((e) => e.includes("노드 이름이 중복")));
  assert.ok(errors.some((e) => e.includes("시뮬레이터")));
  assert.ok(errors.some((e) => e.includes("highlightNodes와 faultNodes에 동시에")));
  assert.ok(errors.some((e) => e.includes("highlightEdge b--c 끝점이")));
  assert.ok(errors.some((e) => e.includes("choiceExplanations 길이")));
});

test("문체·메타 용어 게이트: 금지 메타 표현, 중복 퀴즈 접두어, 내부 지도 ID 노출, 평서체 어미를 잡는다", () => {
  const i = validInput();
  i.elements.nodes.a!.summary = "요청을 처리한다.";
  i.maps[0]!.evidence = [{
    id: "meta-ev",
    label: "사례",
    summary: "정상입니다.",
    terminal: "ok",
    nextCheck: "C2-01 지도를 더블클릭해 확인합니다.",
  }];
  i.maps[0]!.quiz = {
    question: "C1-01 경계에서 확인해야 할 경로는 무엇인가?",
    choices: ["1", "2", "3", "4"],
    answer: 0,
    choiceExplanations: ["정답이다. 맞습니다.", "오답입니다. 틀립니다.", "관계없습니다.", "관계없습니다."],
  };
  i.chapters = [{
    id: "ch-1",
    part: "1장",
    title: "장",
    question: "어떻게 동작하는가?",
    sections: [{ id: "s1", title: "절", body: "인지 부하를 줄입니다.", mapId: "C1-01" }],
  }];
  const errors = validate(i);
  assert.ok(errors.some((e) => e.includes("평서체")));
  assert.ok(errors.some((e) => e.includes("더블클릭")));
  assert.ok(errors.some((e) => e.includes("내부 지도 ID")));
  assert.ok(errors.some((e) => e.includes("중복 접두어")));
  assert.ok(errors.some((e) => e.includes("인지 부하")));
});

test("서사형 책 필드(spotlightNodes/Edges, introduceNodes, newTerms, section.quiz)를 검증한다", () => {
  const ok = validInput();
  ok.chapters = [{
    id: "ch-1",
    part: "1장",
    title: "처음 시작",
    question: "두 대상은 어떻게 통신하나요?",
    sections: [{
      id: "s1",
      title: "첫 만남",
      problem: "컴퓨터가 서로 대화할 수 없습니다.",
      newTerms: [{ term: "주소", plain: "대상을 구분하는 고유 번호입니다." }],
      body: "요약입니다.",
      paragraphs: ["먼저 주소를 정합니다."],
      limit: "대상이 많아지면 선이 복잡해집니다.",
      mapId: "C1-01",
      spotlightNodes: ["a", "b"],
      spotlightEdges: ["a--b"],
      introduceNodes: ["a"],
      showEvidence: false,
      quiz: {
        question: "주소가 필요한 이유는 무엇인가요?",
        choices: ["상대를 구분하기 위해", "속도를 줄이기 위해", "전원을 끄기 위해", "화면을 밝히기 위해"],
        answer: 0,
        choiceExplanations: [
          "통신할 정확한 상대를 식별해야 합니다.",
          "주소는 속도 제한과 무관합니다.",
          "전원 제어 기능은 없습니다.",
          "화면 밝기와는 관계없습니다.",
        ],
      },
    }],
  }];
  assert.deepEqual(validate(ok), []);

  const bad = validInput();
  bad.chapters = [{
    id: "ch-1",
    part: "1장",
    title: "오류 사례",
    question: "어떻게 검증하나요?",
    sections: [{
      id: "s1",
      title: "오류 절",
      body: "요약입니다.",
      mapId: "C1-01",
      spotlightNodes: ["a"],
      spotlightEdges: ["a--b"],
      introduceNodes: ["ghost"],
      quiz: {
        question: "C1-01에서 무엇을 확인하나요?",
        choices: ["보기1", "보기2"],
        answer: 0,
        choiceExplanations: ["정답입니다. 맞습니다.", "틀립니다."],
      },
    }],
  }];
  const errs = validate(bad);
  assert.ok(errs.some((e) => e.includes("introduceNode")));
  assert.ok(errs.some((e) => e.includes("spotlightEdge")));
  assert.ok(errs.some((e) => e.includes("내부 지도 ID")));
  assert.ok(errs.some((e) => e.includes("중복 접두어")));
});

function source(id: string, url = "https://kubernetes.io/docs/concepts/", checkedAt = "2026-12-01") {
  return { id, title: id, url, checkedAt };
}

test("올바른 sources는 통과한다", () => {
  const errs = validate({ ...input(), sources: [source("k8s.concepts"), source("nginx.ingress", undefined, "2025-01-31")] });
  assert.deepEqual(errs, []);
});

test("sources의 id가 중복되면 오류다", () => {
  const errs = validate({ ...input(), sources: [source("a"), source("a")] });
  assert.ok(errs.some((e) => e.includes("sources")));
  assert.ok(errs.some((e) => e.includes("중복")));
});

test("sources의 url이 https가 아니면 오류다", () => {
  const errs = validate({ ...input(), sources: [source("a", "http://kubernetes.io/docs/")] });
  assert.ok(errs.some((e) => e.includes("sources[0]") && e.includes("https")));
});

test("sources의 checkedAt이 YYYY-MM-DD가 아니면 오류다", () => {
  for (const checkedAt of ["2026-12-1", "2026/12/01", "20261201", "2026-13-01", "2026-02-30"]) {
    const errs = validate({ ...input(), sources: [source("a", undefined, checkedAt)] });
    assert.ok(errs.some((e) => e.includes("sources[0]") && e.includes("checkedAt")), checkedAt);
  }
});

test("readTopic은 sources.json이 있으면 읽어 검증하고 반환한다", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-topic-"));
  try {
    const i = validInput();
    mkdirSync(join(dir, "maps"));
    writeFileSync(join(dir, "topic.json"), JSON.stringify(i.topic));
    writeFileSync(join(dir, "elements.json"), JSON.stringify(i.elements));
    for (const m of i.maps) {
      writeFileSync(join(dir, "maps", `${m.id}.json`), JSON.stringify(m));
    }
    assert.equal(readTopic(dir).sources, undefined);

    const sources = [
      { id: "k8s.concepts", title: "개념", url: "https://kubernetes.io/docs/concepts/", section: "Overview", productVersion: "v1.31", checkedAt: "2026-12-01" },
      { id: "rfc.9110", title: "HTTP Semantics", url: "https://www.rfc-editor.org/rfc/rfc9110", checkedAt: "2025-06-15" },
    ];
    writeFileSync(join(dir, "sources.json"), JSON.stringify(sources));
    assert.deepEqual(readTopic(dir).sources, sources);

    writeFileSync(join(dir, "sources.json"), JSON.stringify([sources[0], sources[0]]));
    assert.throws(() => readTopic(dir), /sources\[1\]: 중복 id다/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

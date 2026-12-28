import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSite } from "../../scripts/build.ts";
import { BUNDLE_BUDGET_BYTES, verifyShell, verifyTopicJson } from "../../scripts/check-bundle.ts";
import type { TopicBundle } from "../../src/types.ts";

test("웹 출력은 셸 2MB 예산 이내이며 외부 CDN 없이 3개 주제를 결정적으로 재현하고 전 지도 100% 책 커버리지와 퀴즈 품질 게이트를 보장한다", async () => {
  const a = await buildSite(process.cwd());
  const b = await buildSite(process.cwd());
  assert.equal(a.indexHtml, b.indexHtml);
  assert.equal(JSON.stringify(a.manifest), JSON.stringify(b.manifest));
  assert.ok(
    Buffer.byteLength(a.indexHtml, "utf8") <= BUNDLE_BUDGET_BYTES,
    `번들 크기 초과: ${Buffer.byteLength(a.indexHtml, "utf8")} bytes`,
  );
  assert.doesNotMatch(a.indexHtml, /<script\b[^>]*\bsrc\s*=\s*["']?https?:\/\//i);
  assert.doesNotMatch(a.indexHtml, /<link\b[^>]*\bhref\s*=\s*["']?https?:\/\//i);

  const shell = verifyShell(a.indexHtml);
  assert.equal(shell.externalRefs, 0);

  const topics = a.topicFiles.map((t) => JSON.parse(t.json) as TopicBundle);
  assert.deepEqual(
    topics.map((t) => t.topic.id),
    ["k8s", "network", "os"],
  );
  for (const t of a.topicFiles) assert.equal(verifyTopicJson(t.json).emDashes, 0);

  const mapCounts = Object.fromEntries(topics.map((t) => [t.topic.id, t.maps.length]));
  assert.deepEqual(mapCounts, { k8s: 41, network: 29, os: 29 });

  for (const t of topics) {
    const covered = new Set((t.chapters ?? []).flatMap((c) => c.sections.map((s) => s.mapId)));
    const missing = t.maps.map((m) => m.id).filter((id) => !covered.has(id));
    assert.deepEqual(missing, [], `${t.topic.id}: book.json 누락 지도 존재`);

    const noQuiz = t.maps.filter((m) => !m.quiz).map((m) => m.id);
    assert.deepEqual(noQuiz, [], `${t.topic.id}: 퀴즈 누락 지도 존재`);

    const noCE = t.maps
      .filter((m) => !m.quiz?.choiceExplanations || m.quiz.choiceExplanations.length !== m.quiz.choices.length)
      .map((m) => m.id);
    assert.deepEqual(noCE, [], `${t.topic.id}: choiceExplanations 누락/길이 불일치 지도 존재`);

    const dist = [0, 0, 0, 0];
    let longestIsAns = 0;
    for (const m of t.maps) {
      const q = m.quiz!;
      dist[q.answer] = (dist[q.answer] ?? 0) + 1;
      const maxLen = Math.max(...q.choices.map((c) => c.length));
      if (q.choices[q.answer]!.length === maxLen) longestIsAns++;
    }
    const maxShare = Math.max(...dist) / t.maps.length;
    assert.ok(maxShare <= 0.35, `${t.topic.id}: 퀴즈 정답 분포 편향 (${dist.join(",")})`);
    assert.ok(
      longestIsAns / t.maps.length <= 0.35,
      `${t.topic.id}: 가장 긴 보기가 정답인 비율 초과 (${longestIsAns}/${t.maps.length})`,
    );

    for (const ch of t.chapters ?? []) {
      assert.ok(
        Array.isArray(ch.learningObjectives) && ch.learningObjectives.length >= 2,
        `${t.topic.id}/${ch.id}: learningObjectives가 2개 미만`,
      );
    }
  }
});

test("verifyShell은 외부 참조, @font-face CDN, 매니페스트 누락, 크기 초과 번들을 거부한다", () => {
  const validHtml =
    '<!doctype html><html><head><style>body{color:#000}</style></head><body><script type="application/json" id="atlas-manifest">{"topics":{}}</script></body></html>';

  assert.throws(
    () => verifyShell(validHtml.replace("</body>", '<script src="https://cdn.example.com/a.js"></script></body>')),
    /외부 리소스/,
  );
  assert.throws(
    () => verifyShell(validHtml.replace("</head>", '<link rel="stylesheet" href="https://fonts.example.com/a.css"></head>')),
    /외부 리소스/,
  );
  assert.throws(
    () => verifyShell(validHtml.replace("body{color:#000}", '@font-face{src:url("https://fonts.example.com/a.woff2")}')),
    /외부 리소스/,
  );
  assert.throws(
    () => verifyShell(validHtml.replace("body{color:#000}", '@import "https://fonts.example.com/a.css";')),
    /외부 리소스/,
  );
  assert.throws(() => verifyShell('<!doctype html><html><body></body></html>'), /atlas-manifest/);
  assert.throws(() => verifyShell(validHtml, 32), /번들 크기 초과/);
});

test("verifyTopicJson은 엠대시가 든 주제 JSON을 거부하고 JSON이 아닌 문자열은 파싱에 실패한다", () => {
  assert.equal(verifyTopicJson('{"title":"A-B"}').emDashes, 0);
  assert.equal(verifyTopicJson('{"title":"A—B"}').emDashes, 1);
  assert.throws(() => verifyTopicJson("{"), SyntaxError);
});

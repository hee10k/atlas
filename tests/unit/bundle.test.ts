import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSite } from "../../scripts/build.ts";
import { BUNDLE_BUDGET_BYTES, verifyBundle } from "../../scripts/check-bundle.ts";

test("통합 단일 번들은 2MB 예산 이내이며 외부 CDN 없이 3개 주제를 결정적으로 재현하고 전 지도 100% 책 커버리지와 퀴즈 품질 게이트를 보장한다", async () => {
  const a = await buildSite(process.cwd());
  const b = await buildSite(process.cwd());
  assert.equal(a, b);
  assert.ok(
    Buffer.byteLength(a, "utf8") <= BUNDLE_BUDGET_BYTES,
    `번들 크기 초과: ${Buffer.byteLength(a, "utf8")} bytes`,
  );
  assert.doesNotMatch(a, /<script\b[^>]*\bsrc\s*=\s*["']?https?:\/\//i);
  assert.doesNotMatch(a, /<link\b[^>]*\bhref\s*=\s*["']?https?:\/\//i);

  const stats = verifyBundle(a);
  assert.equal(stats.externalRefs, 0);
  assert.equal(stats.emDashes, 0);
  assert.deepEqual(stats.topicIds, ["k8s", "network", "os"]);

  const dataMatch = a.match(/<script\s+type="application\/json"\s+id="atlas-data">([\s\S]*?)<\/script>/);
  assert.ok(dataMatch && dataMatch[1] !== undefined);
  assert.doesNotMatch(dataMatch[1], /—/);
  const parsed = JSON.parse(dataMatch[1]) as {
    topics: Array<{
      topic: { id: string };
      maps: Array<{
        id: string;
        quiz?: { choices: string[]; answer: number; choiceExplanations?: string[] };
      }>;
      chapters?: Array<{
        id: string;
        learningObjectives?: string[];
        sections: Array<{ mapId: string }>;
      }>;
    }>;
  };
  const mapCounts = Object.fromEntries(parsed.topics.map((t) => [t.topic.id, t.maps.length]));
  assert.deepEqual(mapCounts, { k8s: 41, network: 25, os: 25 });

  for (const t of parsed.topics) {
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

test("verifyBundle은 외부 참조, @font-face CDN, 엠대시, 크기 초과 번들을 거부한다", () => {
  const validHtml =
    '<!doctype html><html><head><style>body{color:#000}</style></head><body><script type="application/json" id="atlas-data">{"topics":[{"topic":{"id":"k8s"}}]}</script></body></html>';

  assert.throws(
    () => verifyBundle(validHtml.replace("</body>", '<script src="https://cdn.example.com/a.js"></script></body>')),
    /외부 리소스/,
  );
  assert.throws(
    () => verifyBundle(validHtml.replace("</head>", '<link rel="stylesheet" href="https://fonts.example.com/a.css"></head>')),
    /외부 리소스/,
  );
  assert.throws(
    () => verifyBundle(validHtml.replace("body{color:#000}", '@font-face{src:url("https://fonts.example.com/a.woff2")}')),
    /외부 리소스/,
  );
  assert.throws(
    () => verifyBundle(validHtml.replace("body{color:#000}", '@import "https://fonts.example.com/a.css";')),
    /외부 리소스/,
  );
  assert.throws(
    () => verifyBundle(validHtml.replace('{"id":"k8s"}', '{"id":"k8s","title":"A—B"}')),
    /엠대시/,
  );
  assert.throws(() => verifyBundle(validHtml, 32), /번들 크기 초과/);
});

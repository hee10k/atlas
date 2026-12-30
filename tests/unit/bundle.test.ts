import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { buildSite, readTopics, writeSite } from "../../scripts/build.ts";
import { verifyDisk, verifyShell, verifySite, verifyTopicJson } from "../../scripts/check-bundle.ts";
import { buildManifest, verifyManifest } from "../../scripts/manifest.ts";
import { auditTopic } from "../../scripts/content-audit.ts";
import { edgeId, stepId, type TopicBundle } from "../../src/types.ts";

test("웹과 오프라인 출력은 같은 원본을 재현하며 각 주제의 최초 gzip 전송량은 250,000바이트 이하다", async () => {
  const root = process.cwd();
  const site = await buildSite(root);
  assert.deepEqual(site, await buildSite(root));
  const originals = readTopics(root);
  const stats = verifySite(site, originals);
  assert.equal(stats.standaloneBytes, Buffer.byteLength(site.standaloneHtml));
  assert.equal(stats.standaloneDelta, stats.standaloneBytes - 2_046_781);
  assert.doesNotMatch(site.indexHtml, /id="atlas-embedded"/);
  const shellBytes = gzipSync(site.indexHtml).length;
  for (const { id, json } of site.topicFiles) {
    assert.equal(stats.coldBytes[id], shellBytes + gzipSync(json).length);
    assert.ok(stats.coldBytes[id] <= 250_000, `${id}: ${stats.coldBytes[id]} bytes`);
  }

  const { search, topics } = site.manifest;
  assert.equal(search.file, "search-index.json");
  assert.ok(verifyManifest(site.manifest, { ...site.assets, [search.file]: "[]" }).length);
  const guide = Object.values(topics.k8s.guides)[0];
  const corrupt = { ...site.assets, [guide.file]: site.assets[guide.file] + " " };
  assert.ok(verifyManifest(site.manifest, corrupt).some((error) => error.includes(guide.file)));
  assert.throws(() => verifySite({ ...site, standaloneHtml: site.indexHtml }, originals), /atlas-embedded/);

  const dir = mkdtempSync(join(tmpdir(), "atlas-bundle-"));
  try {
    writeSite(dir, site, false);
    writeSite(dir, site, true);
    verifyDisk(dir, site);
    // 다른 주제의 해설이 남아 있어도 사라진 주제의 파일과 빈 디렉터리를 함께 정리한다.
    const reduced = { ...site, ...buildManifest("shell", originals.slice(1)) };
    writeSite(dir, reduced, false);
    verifyDisk(dir, reduced);
    writeSite(dir, site, false);
    const extra = join(dir, "dist", "guides", "stale.json");
    writeFileSync(extra, "{}");
    assert.throws(() => verifyDisk(dir, site), /stale.json/);
    rmSync(extra);
    writeFileSync(join(dir, "dist", guide.file), corrupt[guide.file]);
    assert.throws(() => verifyDisk(dir, site), /guides/);
    writeFileSync(join(dir, "dist", guide.file), site.assets[guide.file]);
    writeFileSync(join(dir, "artifacts", "atlas.html"), site.indexHtml);
    assert.throws(() => verifyDisk(dir, site), /atlas.html/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("같은 ID의 노드와 선은 지도마다 해설을 따로 두고 시퀀스 설명은 본문에 남긴다", () => {
  const source = readTopics(process.cwd())[0];
  const node = { name: "노드", kind: "system", summary: "요약", related: [] };
  const detail = { detail: "상세", deepNote: "심화" };
  const ref = { from: "a", to: "b" };
  const key = edgeId(ref.from, ref.to);
  const edge = { ...ref, label: "요청", kind: "call" };
  const graph = { kind: "graph" as const, nodes: [{ id: "a" }, { id: "b" }], edges: [ref] };
  const sequence = {
    kind: "sequence" as const, participants: ["a", "b", key], steps: [ref, { ...ref, explanation: "단계별 설명" }],
  };
  const topic: TopicBundle = {
    topic: source.topic,
    elements: {
      nodes: { a: node, b: node, [key]: { ...node, ...detail }, unused: { ...node, ...detail } },
      edges: {
        [key]: { ...edge, explanation: "공유 선 설명" },
        [stepId("a", "b")]: { ...edge, explanation: "단계 기본 설명" },
        [edgeId("b", "a")]: { ...edge, from: "b", to: "a", explanation: "지도 밖 선 설명" },
      },
    },
    maps: [
      { ...source.maps[0], id: "C1-01", diagram: { ...graph, nodes: [...graph.nodes, { id: key }] } },
      { ...source.maps[1], id: "DYN-01", diagram: sequence },
      { ...source.maps[2], id: "C2-01", diagram: graph },
      { ...source.maps[3], id: "C2-02", diagram: { kind: "graph", nodes: [], edges: [] } },
    ],
  };
  const original = structuredClone(topic);
  const { manifest, assets } = buildManifest("shell", [topic]);
  assert.deepEqual(topic, original);
  const entry = manifest.topics[topic.topic.id];
  const core = JSON.parse(assets[entry.file]) as TopicBundle;
  assert.deepEqual(core.elements.nodes, { ...topic.elements.nodes, [key]: node });
  assert.deepEqual(core.elements.edges, { ...topic.elements.edges, [key]: edge });
  assert.deepEqual(core.maps[1].diagram, sequence);
  const guide = (id: string) => JSON.parse(assets[entry.guides[id].file]);
  const nodes = { [key]: detail };
  const edges = { [key]: "공유 선 설명" };
  assert.deepEqual(guide("C1-01"), { nodes, edges });
  assert.deepEqual(guide("C2-01"), { nodes: {}, edges });
  assert.deepEqual(guide("DYN-01"), { nodes, edges: {} });
  assert.equal(entry.guides["C2-02"], undefined);

  topic.elements.edges[key] = edge;
  assert.throws(() => buildManifest("shell", [topic]), /a--b/);
});

test("3개 주제의 모든 지도에 책 본문과 해설이 있는 퀴즈가 있고 정답 분포가 고르다", async () => {
  const a = await buildSite(process.cwd());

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

test("verifyShell은 외부 참조, @font-face CDN, 매니페스트 누락과 엠대시를 거부한다", () => {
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
  assert.throws(() => verifyShell(validHtml.replace("</body>", '<img src="//cdn.example.com/a.png"></body>')), /외부 리소스/);
  assert.throws(() => verifyShell(validHtml.replace("</body>", "A—B</body>")), /엠대시/);
});

test("verifyTopicJson은 엠대시가 든 주제 JSON을 거부하고 JSON이 아닌 문자열은 파싱에 실패한다", () => {
  assert.equal(verifyTopicJson('{"title":"A-B"}').emDashes, 0);
  assert.equal(verifyTopicJson('{"title":"A—B"}').emDashes, 1);
  assert.throws(() => verifyTopicJson("{"), SyntaxError);
});

test("Priority 5 콘텐츠 품질 회귀 게이트: 0개 누락 deepNote·단문 절, 교차 주제 포털 24+, 네트워크 시퀀스 다중 사례", () => {
  const topics = readTopics(process.cwd());
  let crossPortals = 0;

  for (const t of topics) {
    const audit = auditTopic(t);
    assert.deepEqual(audit.shortSections, [], `${t.topic.id}: 200자 미만 절 남음`);
    assert.deepEqual(audit.mapMissingDeepNote, [], `${t.topic.id}: map deepNote 누락`);
    assert.deepEqual(audit.nodeMissingDeepNote, [], `${t.topic.id}: node deepNote 누락`);

    for (const m of t.maps) {
      if (m.diagram.kind === "graph") {
        for (const n of m.diagram.nodes) {
          if (n.portal && n.portal.includes(":")) crossPortals += 1;
        }
      }
      if (t.topic.id === "network" && m.diagram.kind === "sequence") {
        assert.ok((m.evidence?.length ?? 0) >= 2, `network/${m.id}: evidence 사례 2건 미만`);
      }
    }
  }

  assert.ok(crossPortals >= 24, `교차 주제 포털 부족: ${crossPortals} < 24`);
});

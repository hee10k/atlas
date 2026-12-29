import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { gzipSync } from "node:zlib";
import type { Guide, Manifest } from "../src/loader.ts";
import { buildSearchIndex } from "../src/search-index.ts";
import { edgeId, type TopicBundle } from "../src/types.ts";
import { buildSite, readTopics, webFiles, type SiteOutput } from "./build.ts";
import { escapeForScript } from "./embed.ts";
import { GUIDE_FIELDS, manifestVersion, verifyManifest } from "./manifest.ts";

const COLD_BUDGET_BYTES = 250_000;
const PREVIOUS_STANDALONE_BYTES = 2_046_781;
const STYLE_BLOCK_RE = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const EXTERNAL_RESOURCE_RE = /<(?:script|link|img|image|source|audio|video|iframe|object|embed|use)\b[^>]*\b(?:src|srcset|href|poster|data)\s*=\s*["']?\s*(?:https?:)?\/\//gi;
const EXTERNAL_CSS_RE = /(?:url\(\s*|@import\s+(?:url\(\s*)?)["']?\s*(?:https?:)?\/\//gi;

export interface BundleStats {
  bytes: number;
  coldBytes: Record<string, number>;
  standaloneBytes: number;
  standaloneDelta: number;
  externalRefs: number;
  emDashes: number;
  topicIds: string[];
}

export function findExternalRefs(html: string): string[] {
  const refs: string[] = [];
  for (const m of html.matchAll(EXTERNAL_RESOURCE_RE)) refs.push(m[0]);
  for (const style of html.matchAll(STYLE_BLOCK_RE)) {
    for (const m of style[1].matchAll(EXTERNAL_CSS_RE)) refs.push(m[0]);
  }
  return refs;
}

function scriptBody(html: string, id: string): string {
  const tag = `<script type="application/json" id="${id}">`;
  const start = html.indexOf(tag);
  if (start < 0 || html.lastIndexOf(tag) !== start) throw new Error(`${id} 블록이 하나여야 한다`);
  const from = start + tag.length;
  const end = html.indexOf("</script>", from);
  if (end < 0) throw new Error(`${id} 블록의 닫는 태그가 없다`);
  return html.slice(from, end);
}

export function verifyShell(html: string) {
  const externalRefs = findExternalRefs(html);
  if (externalRefs.length > 0) {
    throw new Error(`외부 리소스 참조가 남아 있다 (${externalRefs.length}건): ${externalRefs.join(", ")}`);
  }
  if (html.includes("—")) throw new Error("번들에 엠대시(—)가 남아 있다");
  const manifestJson = scriptBody(html, "atlas-manifest");
  return { bytes: Buffer.byteLength(html), externalRefs: 0, manifestJson };
}

export function verifyTopicJson(json: string) {
  const topic = JSON.parse(json) as TopicBundle;
  return { topic, emDashes: (json.match(/—/g) ?? []).length };
}

function verifyTopic(source: TopicBundle, entry: Manifest["topics"][string], assets: Record<string, string>): void {
  const { id, title, root } = source.topic;
  if (entry.title !== title || entry.root !== root || entry.mapCount !== source.maps.length) {
    throw new Error(`${id}: 매니페스트의 주제 정보가 원본과 다르다`);
  }
  const { topic: restored, emDashes } = verifyTopicJson(assets[entry.file]);
  if (emDashes) throw new Error(`${id}: 주제 JSON에 엠대시가 남아 있다`);
  const core = restored.elements;
  const nodes = { ...core.nodes };
  const edges = { ...core.edges };
  const remaining = new Set(Object.keys(entry.guides));
  for (const { id: mapId, diagram } of source.maps) {
    const asset = entry.guides[mapId];
    const guide: Guide = asset ? JSON.parse(assets[asset.file]) : { nodes: {}, edges: {} };
    if (asset && Object.keys(guide).some((key) => key !== "nodes" && key !== "edges")) {
      throw new Error(`알 수 없는 해설 항목: ${asset.file}`);
    }
    if (asset && !Object.keys(guide.nodes).length && !Object.keys(guide.edges).length) {
      throw new Error(`빈 해설: ${asset.file}`);
    }
    remaining.delete(mapId);
    const refs = diagram.kind === "graph" ? diagram.nodes : diagram.kind === "sequence" ? diagram.participants : [];
    for (const ref of refs) {
      const key = typeof ref === "string" ? ref : ref.id;
      // 다른 지도의 해설을 먼저 읽지 않아도 이 지도만으로 원본을 복원할 수 있어야 한다.
      if (GUIDE_FIELDS.some((field) => Object.hasOwn(core.nodes[key], field))) {
        throw new Error(`${id}/${mapId}/${key}: 본문에 해설이 남아 있다`);
      }
      const extra = guide.nodes[key];
      const node = extra ? { ...core.nodes[key], ...extra } : core.nodes[key];
      if (!isDeepStrictEqual(node, source.elements.nodes[key])) {
        throw new Error(`${id}/${mapId}/${key}: 지도 해설로 원본을 복원할 수 없다`);
      }
      nodes[key] = node;
      delete guide.nodes[key];
    }
    if (Object.keys(guide.nodes).length) throw new Error(`${id}/${mapId}: 지도에 없는 노드의 해설이 있다`);
    if (diagram.kind === "graph") {
      for (const { from, to } of diagram.edges) {
        const key = edgeId(from, to);
        if (Object.hasOwn(core.edges[key], "explanation")) {
          throw new Error(`${id}/${mapId}/${key}: 본문에 선 설명이 남아 있다`);
        }
        const explanation = guide.edges[key];
        if (!explanation || explanation !== source.elements.edges[key].explanation) {
          throw new Error(`${id}/${mapId}/${key}: 지도 해설로 선 설명을 복원할 수 없다`);
        }
        edges[key] = { ...core.edges[key], explanation };
        delete guide.edges[key];
      }
    }
    if (Object.keys(guide.edges).length) throw new Error(`${id}/${mapId}: 지도에 없는 선의 해설이 있다`);
  }
  if (remaining.size) throw new Error(`${id}: 없는 지도에 해설이 있다: ${[...remaining].join(", ")}`);
  if (Object.hasOwn(restored, "sources")) throw new Error(`${id}: 런타임 주제 JSON에 sources가 남아 있다`);
  restored.elements.nodes = nodes;
  restored.elements.edges = edges;
  const { sources: _sources, ...expected } = source;
  if (!isDeepStrictEqual(restored, expected)) throw new Error(`${id}: 오프라인 주제가 원본과 다르다`);
}

export function verifySite(site: SiteOutput, originals: TopicBundle[]): BundleStats {
  const { indexHtml, standaloneHtml, manifest, assets } = site;
  const shell = verifyShell(indexHtml);
  const offline = verifyShell(standaloneHtml);
  if (indexHtml.includes('id="atlas-embedded"')) throw new Error("웹 출력에 오프라인 자료가 들어 있다");
  const embedded = JSON.parse(scriptBody(standaloneHtml, "atlas-embedded")) as Record<string, string>;
  if (!isDeepStrictEqual(embedded, assets)) throw new Error("오프라인 자료가 웹 파일과 바이트 단위로 다르다");
  if (shell.manifestJson !== offline.manifestJson || !isDeepStrictEqual(JSON.parse(shell.manifestJson), manifest)) {
    throw new Error("웹과 오프라인 출력의 매니페스트가 빌드 결과와 다르다");
  }
  const errors = verifyManifest(manifest, assets);
  if (errors.length) throw new Error(`매니페스트 오류: ${errors.join(", ")}`);
  if (manifest.version !== manifestVersion(indexHtml.replace(shell.manifestJson, () => "/*MANIFEST*/"), manifest)) {
    throw new Error("매니페스트 버전이 출력 내용과 다르다");
  }
  if (embedded[manifest.search.file] !== escapeForScript(buildSearchIndex(originals))) {
    throw new Error("오프라인 검색 색인이 원본과 다르다");
  }
  const topicIds = Object.keys(manifest.topics);
  if (!isDeepStrictEqual(topicIds, originals.map((t) => t.topic.id))) throw new Error("주제 목록이 원본과 다르다");
  const shellGzip = gzipSync(indexHtml).length;
  const coldBytes: Record<string, number> = {};
  for (const source of originals) {
    const id = source.topic.id;
    const entry = manifest.topics[id];
    verifyTopic(source, entry, embedded);
    const bytes = shellGzip + gzipSync(assets[entry.file]).length;
    if (bytes > COLD_BUDGET_BYTES) throw new Error(`${id}: 최초 gzip 전송량 초과 (${bytes} > ${COLD_BUDGET_BYTES} bytes)`);
    coldBytes[id] = bytes;
  }
  return {
    bytes: shell.bytes, coldBytes, standaloneBytes: offline.bytes, standaloneDelta: offline.bytes - PREVIOUS_STANDALONE_BYTES,
    externalRefs: shell.externalRefs + offline.externalRefs, emDashes: 0, topicIds,
  };
}

function verifyFile(path: string, text: string): void {
  if (!readFileSync(path).equals(Buffer.from(text))) throw new Error(`${path} 파일이 최신 빌드 결과와 다르다`);
}

export function verifyDisk(root: string, site: SiteOutput): void {
  const dist = join(root, "dist");
  const files = webFiles(site);
  const expected = new Set(Object.keys(files));
  const dirs = new Set<string>();
  for (const file of expected) {
    for (let dir = posix.dirname(file); dir !== "."; dir = posix.dirname(dir)) dirs.add(dir);
  }
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    const name = relative(dist, path).split(sep).join("/");
    if (entry.isDirectory() && dirs.has(name)) continue;
    if (!entry.isFile() || !expected.delete(name)) throw new Error(`예상하지 않은 출력: ${path}`);
    verifyFile(path, files[name]);
  }
  if (expected.size) throw new Error(`dist 파일 누락: ${[...expected].join(", ")}`);
  verifyFile(join(root, "artifacts", "atlas.html"), site.standaloneHtml);
}

export async function checkBundle(root: string, options: { checkDisk?: boolean } = {}): Promise<BundleStats> {
  const a = await buildSite(root);
  const b = await buildSite(root);
  if (!isDeepStrictEqual(a, b)) throw new Error("빌드 재현성 실패: 두 빌드 결과가 바이트 단위로 다르다");
  const stats = verifySite(a, readTopics(root));
  if (options.checkDisk) verifyDisk(root, a);
  return stats;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const stats = await checkBundle(process.cwd(), { checkDisk: !process.argv.includes("--no-disk") });
  for (const [id, bytes] of Object.entries(stats.coldBytes)) {
    console.log(`${id} 최초 전송량 (HTML + 주제, gzip): ${bytes} / ${COLD_BUDGET_BYTES} bytes`);
  }
  const delta = stats.standaloneDelta;
  console.log(`artifacts/atlas.html: ${stats.standaloneBytes} bytes (이전 ${PREVIOUS_STANDALONE_BYTES} 대비 ${delta >= 0 ? "+" : ""}${delta} bytes)`);
  console.log(`빌드 재현 및 원본 복원 성공, 외부 참조 ${stats.externalRefs}건, 엠대시 ${stats.emDashes}건`);
}

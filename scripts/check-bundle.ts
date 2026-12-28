import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "./build.ts";
import { verifyManifest } from "./manifest.ts";

export const BUNDLE_BUDGET_BYTES = 2048 * 1024;

const STYLE_BLOCK_RE = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const EXTERNAL_SCRIPT_RE = /<script\b[^>]*\bsrc\s*=\s*["']?https?:\/\//gi;
const EXTERNAL_LINK_RE = /<link\b[^>]*\bhref\s*=\s*["']?https?:\/\//gi;
const EXTERNAL_CSS_URL_RE = /url\(\s*["']?https?:\/\//gi;
const EXTERNAL_CSS_IMPORT_RE = /@import\s+(?:url\(\s*)?["']?https?:\/\//gi;

export interface BundleStats {
  bytes: number;
  externalRefs: number;
  emDashes: number;
  topicIds: string[];
}

export function findExternalRefs(html: string): string[] {
  const refs: string[] = [];
  for (const m of html.matchAll(EXTERNAL_SCRIPT_RE)) refs.push(m[0]);
  for (const m of html.matchAll(EXTERNAL_LINK_RE)) refs.push(m[0]);
  for (const styleMatch of html.matchAll(STYLE_BLOCK_RE)) {
    const css = styleMatch[1] ?? "";
    for (const m of css.matchAll(EXTERNAL_CSS_URL_RE)) refs.push(m[0]);
    for (const m of css.matchAll(EXTERNAL_CSS_IMPORT_RE)) refs.push(m[0]);
  }
  return refs;
}

export function verifyShell(html: string, budgetBytes = BUNDLE_BUDGET_BYTES): { bytes: number; externalRefs: number } {
  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes > budgetBytes) {
    throw new Error(
      `번들 크기 초과: ${bytes} bytes (${(bytes / 1024).toFixed(1)}KB > ${(budgetBytes / 1024).toFixed(0)}KB)`,
    );
  }
  const externalRefs = findExternalRefs(html);
  if (externalRefs.length > 0) {
    throw new Error(`외부 리소스 참조가 남아 있다 (${externalRefs.length}건): ${externalRefs.join(", ")}`);
  }
  if (!html.includes('id="atlas-manifest"')) throw new Error("번들에 atlas-manifest 블록이 없다");
  return { bytes, externalRefs: 0 };
}

export function verifyTopicJson(json: string): { emDashes: number } {
  JSON.parse(json);
  return { emDashes: (json.match(/—/g) ?? []).length };
}

export async function checkBundle(root: string, options: { checkDisk?: boolean } = {}): Promise<BundleStats> {
  const a = await buildSite(root);
  const b = await buildSite(root);
  if (a.indexHtml !== b.indexHtml || JSON.stringify(a.manifest) !== JSON.stringify(b.manifest)) {
    throw new Error("빌드 재현성 실패: 연속 두 번의 buildSite() 결과가 바이트 단위로 다르다");
  }
  const manifestErrors = verifyManifest(a.manifest);
  if (manifestErrors.length > 0) throw new Error(`manifest 형식 오류: ${manifestErrors.join(", ")}`);

  const shell = verifyShell(a.indexHtml);
  const emDashes = a.topicFiles.reduce((n, t) => n + verifyTopicJson(t.json).emDashes, 0);
  if (emDashes > 0) throw new Error(`주제 JSON에 엠대시(—)가 ${emDashes}건 남아 있다`);

  if (options.checkDisk) {
    const distPath = join(root, "dist", "index.html");
    if (!existsSync(distPath)) throw new Error(`dist/index.html 파일이 없다: ${distPath}`);
    if (!readFileSync(distPath).equals(Buffer.from(a.indexHtml, "utf8"))) {
      throw new Error("dist/index.html이 최신 buildSite() 결과와 바이트 단위로 일치하지 않는다");
    }
    for (const t of a.topicFiles) {
      const topicPath = join(root, "dist", "topics", `${t.id}.json`);
      if (!existsSync(topicPath)) throw new Error(`dist/topics/${t.id}.json 파일이 없다`);
      if (readFileSync(topicPath, "utf8") !== t.json) throw new Error(`dist/topics/${t.id}.json이 최신 빌드 결과와 다르다`);
    }
    const manifestPath = join(root, "dist", "manifest.json");
    if (readFileSync(manifestPath, "utf8") !== JSON.stringify(a.manifest, null, 2) + "\n") {
      throw new Error("dist/manifest.json이 최신 빌드 결과와 다르다");
    }
  }

  return { bytes: shell.bytes, externalRefs: 0, emDashes, topicIds: Object.keys(a.manifest.topics) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkDisk = !process.argv.includes("--no-disk");
  const stats = await checkBundle(process.cwd(), { checkDisk });
  const kb = Math.round(stats.bytes / 1024);
  const budgetKb = Math.round(BUNDLE_BUDGET_BYTES / 1024);
  console.log(
    `Bundle OK: ${kb}KB / ${budgetKb}KB budget, deterministic, ${stats.externalRefs} external refs, ${stats.emDashes} em-dashes`,
  );
}

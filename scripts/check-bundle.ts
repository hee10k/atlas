import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "./build.ts";

export const BUNDLE_BUDGET_BYTES = 2048 * 1024;

const ATLAS_DATA_RE = /<script\s+type="application\/json"\s+id="atlas-data">([\s\S]*?)<\/script>/;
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

export function extractAtlasDataJson(html: string): string {
  const match = html.match(ATLAS_DATA_RE);
  if (!match || match[1] === undefined) {
    throw new Error('번들에서 <script type="application/json" id="atlas-data"> 블록을 찾을 수 없다');
  }
  return match[1];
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

export function verifyBundle(html: string, budgetBytes = BUNDLE_BUDGET_BYTES): BundleStats {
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

  const rawData = extractAtlasDataJson(html);
  const emDashes = (rawData.match(/—/g) ?? []).length;
  if (emDashes > 0) {
    throw new Error(`atlas-data JSON에 엠대시(—)가 ${emDashes}건 남아 있다`);
  }

  const parsed = JSON.parse(rawData) as { topics: Array<{ topic: { id: string } }> };
  const topicIds = parsed.topics.map((t) => t.topic.id);

  return { bytes, externalRefs: 0, emDashes: 0, topicIds };
}

export async function checkBundle(root: string, options: { checkDisk?: boolean } = {}): Promise<BundleStats> {
  const a = await buildSite(root);
  const b = await buildSite(root);
  if (a !== b) {
    throw new Error("빌드 재현성 실패: 연속 두 번의 buildSite() 결과가 바이트 단위로 다르다");
  }

  const stats = verifyBundle(a);

  if (options.checkDisk) {
    const distPath = join(root, "dist", "index.html");
    if (!existsSync(distPath)) {
      throw new Error(`dist/index.html 파일이 없다: ${distPath}`);
    }
    const diskBytes = readFileSync(distPath);
    if (!diskBytes.equals(Buffer.from(a, "utf8"))) {
      throw new Error("dist/index.html이 최신 buildSite() 결과와 바이트 단위로 일치하지 않는다");
    }
  }

  return stats;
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

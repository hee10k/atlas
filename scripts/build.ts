import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";
import { embedAssets, escapeForScript } from "./embed.ts";
import { buildManifest, type TopicFile } from "./manifest.ts";
import type { Manifest } from "../src/loader.ts";
import { readTopic } from "./validate.ts";
import { parsePortalTarget } from "../src/route.ts";
import type { TopicBundle } from "../src/types.ts";

const PREFERRED_TOPIC_ORDER = ["k8s", "network", "os"] as const;

function sortTopics(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const ia = PREFERRED_TOPIC_ORDER.indexOf(a as (typeof PREFERRED_TOPIC_ORDER)[number]);
    const ib = PREFERRED_TOPIC_ORDER.indexOf(b as (typeof PREFERRED_TOPIC_ORDER)[number]);
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function validateCrossTopicPortals(topics: TopicBundle[]): void {
  const mapIdsByTopic = new Map(topics.map((t) => [t.topic.id, new Set(t.maps.map((m) => m.id))] as const));
  const errors: string[] = [];
  for (const bundle of topics) {
    for (const map of bundle.maps) {
      if (map.diagram.kind !== "graph") continue;
      for (const node of map.diagram.nodes) {
        if (!node.portal) continue;
        const target = parsePortalTarget(node.portal);
        if (!target?.topic) continue;
        const targetMaps = mapIdsByTopic.get(target.topic);
        if (!targetMaps) {
          errors.push(`${bundle.topic.id}/${map.id}: 노드 ${node.id}의 크로스-토픽 portal 주제가 없다: ${node.portal}`);
        } else if (!targetMaps.has(target.mapId)) {
          errors.push(`${bundle.topic.id}/${map.id}: 노드 ${node.id}의 크로스-토픽 portal 지도가 없다: ${node.portal}`);
        }
      }
    }
  }
  if (errors.length) {
    throw new Error(`크로스-토픽 포털 오류 ${errors.length}건:\n  - ${errors.join("\n  - ")}`);
  }
}

async function bundleApp(root: string): Promise<string> {
  const result = await build({
    entryPoints: [join(root, "src", "app.ts")],
    bundle: true,
    minify: true,
    format: "iife",
    write: false,
    charset: "utf8",
    legalComments: "none",
  });
  if (result.outputFiles.length !== 1) throw new Error("번들 결과가 한 파일이어야 한다");
  return result.outputFiles[0]!.text;
}

export interface SiteOutput {
  indexHtml: string;
  standaloneHtml: string;
  assets: Record<string, string>;
  topicFiles: TopicFile[];
  manifest: Manifest;
}

export function readTopics(root: string): TopicBundle[] {
  const topicsDir = join(root, "content", "topics");
  const rawNames = readdirSync(topicsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const names = sortTopics(rawNames);
  if (names.length === 0) throw new Error("주제가 없다: content/topics/ 아래에 주제 폴더가 있어야 한다");

  const topics = names.map((name) => readTopic(resolve(topicsDir, name)));
  validateCrossTopicPortals(topics);
  return topics;
}

export async function buildSite(root: string): Promise<SiteOutput> {
  const topics = readTopics(root);
  const template = readFileSync(join(root, "template.html"), "utf8").replace(/>\s+</g, "><").trim();
  const css = readFileSync(join(root, "src", "style.css"), "utf8");
  const [bundle, style] = await Promise.all([
    bundleApp(root),
    transform(css, { loader: "css", minify: true, charset: "utf8" }),
  ]);
  const fill = (s: string): (() => string) => () => s;
  const shell = template.replace("/*STYLE*/", fill(style.code)).replace("/*APP*/", fill(bundle));
  const { manifest, assets, topicFiles } = buildManifest(shell, topics);
  const indexHtml = shell.replace("/*MANIFEST*/", fill(escapeForScript(manifest)));
  const standaloneHtml = embedAssets(indexHtml, assets);
  return { indexHtml, standaloneHtml, assets, topicFiles, manifest };
}

export function webFiles(site: SiteOutput): Record<string, string> {
  return {
    "index.html": site.indexHtml,
    "manifest.json": JSON.stringify(site.manifest, null, 2) + "\n",
    ...site.assets,
  };
}

function removeEmptyDirectory(path: string): void {
  if (existsSync(path) && readdirSync(path).length === 0) rmdirSync(path);
}

export function writeSite(root: string, site: SiteOutput, standalone: boolean): void {
  if (standalone) {
    mkdirSync(join(root, "artifacts"), { recursive: true });
    writeFileSync(join(root, "artifacts", "atlas.html"), site.standaloneHtml);
    return;
  }
  const dist = join(root, "dist");
  const files = webFiles(site);
  const previous = join(dist, "manifest.json");
  if (existsSync(previous)) {
    const { topics } = JSON.parse(readFileSync(previous, "utf8")) as Manifest;
    for (const [id, topic] of Object.entries(topics)) {
      if (!/^[a-z0-9_-]+$/.test(id)) continue;
      const paths = [`topics/${id}.json`];
      for (const mapId of Object.keys(topic.guides ?? {})) {
        if (parsePortalTarget(mapId)?.mapId === mapId) paths.push(`guides/${id}/${mapId}.json`);
      }
      for (const file of paths) {
        if (!Object.hasOwn(files, file)) rmSync(join(dist, file), { force: true });
      }
      if (!Object.keys(site.manifest.topics[id]?.guides ?? {}).length) {
        removeEmptyDirectory(join(dist, "guides", id));
      }
    }
    removeEmptyDirectory(join(dist, "guides"));
  }
  for (const [file, text] of Object.entries(files)) {
    const path = join(dist, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const site = await buildSite(root);
  const standalone = process.argv.includes("--standalone");
  writeSite(root, site, standalone);
  if (standalone) console.log(`artifacts/atlas.html ${Buffer.byteLength(site.standaloneHtml)} bytes`);
  else console.log(`dist/index.html ${Buffer.byteLength(site.indexHtml)} bytes, JSON 자료 ${Object.keys(site.assets).length}개`);
}


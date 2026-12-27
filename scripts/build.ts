import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { escapeForScript } from "./embed.ts";
import { readTopic } from "./validate.ts";
import { parsePortalTarget } from "../src/route.ts";
import type { AtlasData, TopicBundle } from "../src/types.ts";

const PREFERRED_TOPIC_ORDER = ["integrated", "k8s", "network", "os"] as const;

function sortTopics(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const ia = PREFERRED_TOPIC_ORDER.indexOf(a as (typeof PREFERRED_TOPIC_ORDER)[number]);
    const ib = PREFERRED_TOPIC_ORDER.indexOf(b as (typeof PREFERRED_TOPIC_ORDER)[number]);
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    return a.localeCompare(b);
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

export async function buildSite(root: string): Promise<string> {
  const topicsDir = join(root, "content", "topics");
  const rawNames = (await readdir(topicsDir, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const names = sortTopics(rawNames);
  if (names.length === 0) throw new Error("주제가 없다: content/topics/ 아래에 주제 폴더가 있어야 한다");

  const topics = names.map((name) => readTopic(resolve(topicsDir, name)));
  validateCrossTopicPortals(topics);
  const data: AtlasData = { topics };
  const bundle = await bundleApp(root);

  const template = readFileSync(join(root, "template.html"), "utf8");
  const css = readFileSync(join(root, "src", "style.css"), "utf8");
  const fill = (s: string): (() => string) => () => s;
  return template
    .replace("/*STYLE*/", fill(css))
    .replace("/*DATA*/", fill(escapeForScript(data)))
    .replace("/*APP*/", fill(bundle));
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const html = await buildSite(process.cwd());
  mkdirSync("dist", { recursive: true });
  writeFileSync(join("dist", "index.html"), html);
  console.log(`dist/index.html ${(html.length / 1024).toFixed(0)}KB`);
}

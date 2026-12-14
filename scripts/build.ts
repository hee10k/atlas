import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { readTopic } from "./validate.ts";
import type { AtlasData } from "../src/types.ts";

const escapeForScript = (json: string): string => json.replace(/</g, "\\u003c");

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
  return result.outputFiles[0]!.text;
}

export async function buildSite(root: string): Promise<string> {
  const topicsDir = join(root, "content", "topics");
  const names = (await readdir(topicsDir, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  if (names.length === 0) throw new Error("주제가 없다: content/topics/ 아래에 주제 폴더가 있어야 한다");

  const data: AtlasData = { topics: names.map((name) => readTopic(resolve(topicsDir, name))) };
  const bundle = await bundleApp(root);

  const template = readFileSync(join(root, "template.html"), "utf8");
  const css = readFileSync(join(root, "src", "style.css"), "utf8");
  const fill = (s: string): (() => string) => () => s;
  return template
    .replace("/*STYLE*/", fill(css))
    .replace("/*DATA*/", fill(escapeForScript(JSON.stringify(data))))
    .replace("/*APP*/", fill(bundle));
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const html = await buildSite(process.cwd());
  mkdirSync("dist", { recursive: true });
  writeFileSync(join("dist", "index.html"), html);
  console.log(`dist/index.html ${(html.length / 1024).toFixed(0)}KB`);
}

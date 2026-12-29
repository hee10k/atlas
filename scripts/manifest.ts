import { createHash } from "node:crypto";
import type { Asset, Guide, Manifest } from "../src/loader.ts";
import { parsePortalTarget } from "../src/route.ts";
import { buildSearchIndex } from "../src/search-index.ts";
import { edgeId, type NodeInfo, type TopicBundle } from "../src/types.ts";
import { escapeForScript } from "./embed.ts";

/** 내용 해시. 처음 16자만 쓴다. */
export function contentHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

export interface TopicFile {
  id: string;
  json: string;
}

export const GUIDE_FIELDS = ["analogy", "detail", "example", "pitfall", "deepNote"] as const;

function splitTopic(bundle: TopicBundle, emit: (file: string, data: unknown) => Asset): Manifest["topics"][string] {
  const { id, title, root } = bundle.topic;
  const nodes = { ...bundle.elements.nodes };
  const edges = { ...bundle.elements.edges };
  const guides: Record<string, Asset> = {};
  const details = new Map<string, Partial<NodeInfo>>();
  for (const { id: mapId, diagram } of bundle.maps) {
    if (diagram.kind !== "graph" && diagram.kind !== "sequence") continue;
    const refs = diagram.kind === "graph" ? diagram.nodes : diagram.participants;
    const guide: Guide = { nodes: Object.create(null), edges: Object.create(null) };
    for (const ref of refs) {
      const nodeId = typeof ref === "string" ? ref : ref.id;
      // 여러 지도에서 쓰는 노드는 각 지도에 해설을 넣고, 지도 밖 노드는 본문에 그대로 둔다.
      let extra = details.get(nodeId);
      if (!extra) {
        const { analogy, detail, example, pitfall, deepNote, ...core } = nodes[nodeId];
        nodes[nodeId] = core;
        extra = { analogy, detail, example, pitfall, deepNote };
        details.set(nodeId, extra);
      }
      if (Object.values(extra).some((value) => value !== undefined)) guide.nodes[nodeId] = extra;
    }
    if (diagram.kind === "graph") {
      for (const { from, to } of diagram.edges) {
        const key = edgeId(from, to);
        const edge = bundle.elements.edges[key];
        if (!edge?.explanation) throw new Error(`${id}/${mapId}/${key}: 원본에 선 설명이 없다`);
        guide.edges[key] = edge.explanation;
        if (edges[key] === edge) {
          edges[key] = { ...edge };
          delete edges[key].explanation;
        }
      }
    }
    if (Object.keys(guide.nodes).length || Object.keys(guide.edges).length) {
      guides[mapId] = emit(`guides/${id}/${mapId}.json`, guide);
    }
  }

  const { sources: _sources, ...runtimeBundle } = bundle;
  const asset = emit(`topics/${id}.json`, { ...runtimeBundle, elements: { ...bundle.elements, nodes, edges } });
  return { ...asset, title, root, mapCount: bundle.maps.length, guides };
}

export function manifestVersion(shell: string, { topics, search }: Omit<Manifest, "version">): string {
  return contentHash(shell + "\n" + JSON.stringify({ topics, search }));
}

export function buildManifest(shell: string, bundles: TopicBundle[]) {
  const assets: Record<string, string> = {};
  function emit(file: string, data: unknown): Asset {
    if (Object.hasOwn(assets, file)) throw new Error(`출력 경로가 중복된다: ${file}`);
    const json = escapeForScript(data);
    assets[file] = json;
    return { file, hash: contentHash(json), bytes: Buffer.byteLength(json) };
  }

  const topics: Manifest["topics"] = Object.fromEntries(bundles.map((bundle) => {
    const { id, root } = bundle.topic;
    if (parsePortalTarget(`${id}:${root}`)?.topic !== id) throw new Error(`주제 경로가 잘못되었다: ${id}`);
    return [id, splitTopic(bundle, emit)];
  }));
  const search = emit("search-index.json", buildSearchIndex(bundles));
  const manifest: Manifest = { version: manifestVersion(shell, { topics, search }), topics, search };
  const topicFiles: TopicFile[] = Object.entries(topics).map(([id, { file }]) => ({ id, json: assets[file] }));
  return { manifest, assets, topicFiles };
}

export function verifyManifest(manifest: unknown, assets: Record<string, string>): string[] {
  const errors: string[] = [];
  const hashPattern = /^[0-9a-f]{16}$/;
  const files = new Set(Object.keys(assets));
  function checkAsset(asset: Asset | undefined, file: string): void {
    const text = assets[file];
    if (!files.delete(file)) errors.push(`누락: ${file}`);
    if (asset?.file !== file) errors.push(`경로: ${file}`);
    if (!asset || !hashPattern.test(asset.hash) || (text !== undefined && asset.hash !== contentHash(text))) {
      errors.push(`해시: ${file}`);
    }
    if (!asset || !Number.isSafeInteger(asset.bytes) || (text !== undefined && asset.bytes !== Buffer.byteLength(text))) {
      errors.push(`크기: ${file}`);
    }
  }

  const m = manifest as Partial<Manifest> | null;
  if (!hashPattern.test(m?.version ?? "")) errors.push("version");
  if (!m?.topics || !Object.keys(m.topics).length || Array.isArray(m.topics)) errors.push("topics");
  checkAsset(m?.search, "search-index.json");
  for (const [id, t] of Object.entries(m?.topics ?? {})) {
    checkAsset(t, `topics/${id}.json`);
    if (!t || parsePortalTarget(`${id}:${t.root}`)?.topic !== id || typeof t.title !== "string" ||
        !Number.isSafeInteger(t.mapCount) || t.mapCount < 1) errors.push(`주제: ${id}`);
    if (!t?.guides || typeof t.guides !== "object" || Array.isArray(t.guides)) errors.push(`해설 목록: ${id}`);
    for (const [mapId, guide] of Object.entries(t?.guides ?? {})) {
      if (parsePortalTarget(mapId)?.mapId !== mapId) errors.push(`지도: ${mapId}`);
      checkAsset(guide, `guides/${id}/${mapId}.json`);
    }
  }
  for (const file of files) errors.push(`목록에 없는 파일: ${file}`);
  return errors;
}

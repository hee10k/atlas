import type { SearchIndex } from "./search-index.ts";
import type { NodeInfo, TopicBundle } from "./types.ts";

export interface Asset {
  file: string;
  hash: string;
  bytes: number;
}

export interface Manifest {
  version: string;
  topics: Record<string, Asset & { title: string; root: string; mapCount: number; guides: Record<string, Asset> }>;
  search: Asset;
}

export type LoadErrorKind = "aborted" | "network" | "http" | "parse" | "version" | "unknown";

export class LoadError extends Error {
  readonly kind: LoadErrorKind;
  constructor(message: string, kind: LoadErrorKind) {
    super(message);
    this.name = "LoadError";
    this.kind = kind;
  }
}

export interface LoaderOptions {
  manifest: Manifest;
  base: string;
  embedded?: Record<string, string>;
  fetchImpl?: typeof fetch;
}

export interface Guide {
  nodes: Record<string, Partial<NodeInfo>>;
  edges: Record<string, string>;
}

export interface TopicLoader {
  loaded(id: string): boolean;
  load(id: string, signal?: AbortSignal): Promise<TopicBundle>;
  loadSearch(): Promise<SearchIndex>;
  loadGuide(topicId: string, mapId: string): Promise<Guide>;
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new LoadError("취소됨", "aborted");
}

async function readAsset<T>(options: LoaderOptions, asset: Asset, signal?: AbortSignal): Promise<T> {
  let bytes: ArrayBuffer;
  if (options.embedded) {
    const text = options.embedded[asset.file];
    if (text === undefined) throw new LoadError(`내장 파일 누락: ${asset.file}`, "version");
    bytes = new TextEncoder().encode(text).buffer;
  } else {
    const request = options.fetchImpl ?? fetch;
    try {
      const response = await request(new URL(asset.file, options.base).href, { signal, cache: "no-cache" });
      if (!response.ok) throw new LoadError(`HTTP ${response.status}`, "http");
      bytes = await response.arrayBuffer();
    } catch (e) {
      checkAbort(signal);
      if (e instanceof LoadError) throw e;
      throw new LoadError(String(e), "network");
    }
  }
  checkAbort(signal);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  checkAbort(signal);
  const hash = Array.from(new Uint8Array(digest, 0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (bytes.byteLength !== asset.bytes || hash !== asset.hash) {
    throw new LoadError(`목록과 파일 버전이 다릅니다: ${asset.file}`, "version");
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    throw new LoadError(String(e), "parse");
  }
}

/** 같은 지도의 여러 카드를 동시에 열어도 한 번만 읽는다. 실패는 캐시하지 않는다. */
export function createTopicLoader(options: LoaderOptions): TopicLoader {
  const topics = new Map<string, TopicBundle>();
  const guides = new Map<string, Promise<Guide>>();
  let search: Promise<SearchIndex> | undefined;
  const { manifest } = options;
  function topicEntry(id: string) {
    if (!Object.hasOwn(manifest.topics, id)) throw new LoadError(`목록에 없는 주제: ${id}`, "unknown");
    return manifest.topics[id];
  }
  return {
    loaded: (id) => topics.has(id),
    async load(id, signal) {
      checkAbort(signal);
      const cached = topics.get(id);
      if (cached) return cached;
      const topic = await readAsset<TopicBundle>(options, topicEntry(id), signal);
      checkAbort(signal);
      if (topic.topic?.id !== id) throw new LoadError(`주제 불일치: ${id}`, "version");
      topics.set(id, topic);
      return topic;
    },
    loadSearch() {
      return search ??= readAsset<SearchIndex>(options, manifest.search).catch((error) => {
        search = undefined;
        throw error;
      });
    },
    async loadGuide(topicId, mapId) {
      const entry = topicEntry(topicId).guides[mapId];
      if (!entry) return { nodes: {}, edges: {} };
      const cached = guides.get(entry.file);
      if (cached) return cached;
      const pending = readAsset<Guide>(options, entry).catch((error) => {
        guides.delete(entry.file);
        throw error;
      });
      guides.set(entry.file, pending);
      return pending;
    },
  };
}

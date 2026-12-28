export interface Manifest {
  version: string;
  topics: Record<string, { file: string; hash: string; bytes: number }>;
}

export type LoadErrorKind = "aborted" | "network" | "http" | "parse" | "unknown";

export class LoadError extends Error {
  kind: LoadErrorKind;
  constructor(message: string, kind: LoadErrorKind) {
    super(message);
    this.name = "LoadError";
    this.kind = kind;
  }
}

export interface LoaderOptions {
  manifest: Manifest;
  base: string;
  fetchImpl?: typeof fetch;
}

export interface TopicLoader {
  loaded(id: string): boolean;
  load(id: string, signal?: AbortSignal): Promise<unknown>;
}

/** 주제별 JSON을 읽는다. 한 번 읽은 주제는 다시 요청하지 않는다. */
export function createTopicLoader(options: LoaderOptions): TopicLoader {
  const fetchImpl = options.fetchImpl ?? fetch;
  const cache = new globalThis.Map<string, unknown>();
  return {
    loaded(id) {
      return cache.has(id);
    },
    async load(id, signal) {
      const cached = cache.get(id);
      if (cached !== undefined) return cached;
      const entry = options.manifest.topics[id];
      if (!entry) throw new LoadError(`목록에 없는 주제: ${id}`, "unknown");
      const url = new URL(entry.file, options.base).href;
      let res: Response;
      try {
        res = await fetchImpl(url, { signal, cache: "no-cache" });
      } catch (e) {
        if (signal?.aborted) throw new LoadError("취소됨", "aborted");
        throw new LoadError(String(e instanceof Error ? e.message : e), "network");
      }
      if (!res.ok) throw new LoadError(`HTTP ${res.status}`, "http");
      try {
        const json = await res.json();
        cache.set(id, json);
        return json;
      } catch (e) {
        if (signal?.aborted) throw new LoadError("취소됨", "aborted");
        throw new LoadError(String(e instanceof Error ? e.message : e), "parse");
      }
    },
  };
}

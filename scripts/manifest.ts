import { createHash } from "node:crypto";

/** 내용 해시. 처음 16자만 쓴다. */
export function contentHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

export interface TopicFile {
  id: string;
  json: string;
}

export interface Manifest {
  version: string;
  topics: Record<string, { file: string; hash: string; bytes: number }>;
}

/** 주제 파일 목록을 만든다. */
export function buildManifest(indexHtml: string, topics: TopicFile[]): Manifest {
  const parts = [indexHtml, ...topics.map((t) => t.json)];
  return {
    version: contentHash(parts.join("\n")),
    topics: Object.fromEntries(
      topics.map((t) => [
        t.id,
        { file: `topics/${t.id}.json`, hash: contentHash(t.json), bytes: Buffer.byteLength(t.json, "utf8") },
      ]),
    ),
  };
}

/** 목록 형식을 검사한다. 비어 있으면 유효하다. */
export function verifyManifest(manifest: unknown): string[] {
  const errors: string[] = [];
  const m = manifest as Partial<Manifest> | null;
  if (!m || !/^[0-9a-f]{16}$/.test(m.version ?? "")) errors.push("version");
  for (const [id, t] of Object.entries(m?.topics ?? {})) {
    if (!/^[a-z0-9_-]+$/.test(id)) errors.push(`id ${id}`);
    if (t.file !== `topics/${id}.json`) errors.push(`file ${id}`);
    if (!/^[0-9a-f]{16}$/.test(t.hash ?? "")) errors.push(`hash ${id}`);
  }
  return errors;
}

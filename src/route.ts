import type { Selection } from "./types.ts";

export interface Route {
  topic: string;
  mapId: string;
  selection: Selection | null;
}

export interface BookRoute {
  topic: string;
  chapterId: string;
  sectionId?: string;
}

export interface PortalTarget {
  topic?: string;
  mapId: string;
}

export const TOPIC_ID_RE = /^[a-z0-9_-]+$/;
export const MAP_ID_RE = /^(SYS|L\d+|C\d+|DYN|ST|ANAT)-\d{2}$/;

/** 포털 대상을 파싱한다. "C2-04"(같은 주제) 또는 "k8s:C3-01"(다른 주제) 형식을 지원한다. */
export function parsePortalTarget(raw: string): PortalTarget | null {
  const idx = raw.indexOf(":");
  if (idx === -1) {
    return MAP_ID_RE.test(raw) ? { mapId: raw } : null;
  }
  const topic = raw.slice(0, idx);
  const mapId = raw.slice(idx + 1);
  if (!TOPIC_ID_RE.test(topic) || !MAP_ID_RE.test(mapId)) return null;
  return { topic, mapId };
}

/** 해시 주소를 상태로 바꾼다. 형식은 #/<주제>/<지도>[/<종류>/<키>]이다. */
export function parseHash(hash: string): Route | null {
  const parts = hash.replace(/^#\/?/, "").split("/");
  const [topic, mapId, type, key] = parts;
  if (!topic || !TOPIC_ID_RE.test(topic) || !mapId || !MAP_ID_RE.test(mapId)) return null;
  let selection: Selection | null = null;
  if ((type === "node" || type === "edge" || type === "state" || type === "transition" || type === "anatomy") && key) {
    selection = { type, id: key };
  }
  if (type === "step" && key && /^\d+$/.test(key) && Number(key) >= 1) selection = { type, index: Number(key) - 1 };
  return { topic, mapId, selection };
}

/** 책 읽기 해시 주소를 읽는다. 형식은 #/<주제>/book/<장>[/<절>]이다. */
export function parseBookHash(hash: string): BookRoute | null {
  const parts = hash.replace(/^#\/?/, "").split("/");
  const [topic, kind, chapterId, sectionId] = parts;
  if (!topic || !TOPIC_ID_RE.test(topic) || kind !== "book" || !chapterId) return null;
  return sectionId ? { topic, chapterId, sectionId } : { topic, chapterId };
}

export function formatHash(route: Route): string {
  const base = `#/${route.topic}/${route.mapId}`;
  const { selection } = route;
  if (!selection) return base;
  if (selection.type === "step") return `${base}/step/${selection.index + 1}`;
  return `${base}/${selection.type}/${selection.id}`;
}

export function formatBookHash(topic: string, chapterId: string, sectionId?: string): string {
  return sectionId ? `#/${topic}/book/${chapterId}/${sectionId}` : `#/${topic}/book/${chapterId}`;
}

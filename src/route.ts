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

export interface SimRoute {
  topic: string;
  simId: string;
}

const TOPIC_ID = /^[a-z0-9_-]+$/;
const MAP_ID = /^(C1|C2|C3|C4|DYN|ST|ANAT)-\d{2}$/;

/** 해시 주소를 상태로 바꾼다. 형식은 #/<주제>/<지도>[/<종류>/<키>]이다. */
export function parseHash(hash: string): Route | null {
  const parts = hash.replace(/^#\/?/, "").split("/");
  const [topic, mapId, type, key] = parts;
  if (!topic || !TOPIC_ID.test(topic) || !mapId || !MAP_ID.test(mapId)) return null;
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
  if (!topic || !TOPIC_ID.test(topic) || kind !== "book" || !chapterId) return null;
  return sectionId ? { topic, chapterId, sectionId } : { topic, chapterId };
}

/** 시뮬레이터 해시 주소를 읽는다. 형식은 #/<주제>/sim/<시뮬레이터>이다. */
export function parseSimHash(hash: string): SimRoute | null {
  const parts = hash.replace(/^#\/?/, "").split("/");
  const [topic, kind, simId] = parts;
  if (!topic || !TOPIC_ID.test(topic) || kind !== "sim" || !simId) return null;
  return { topic, simId };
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

export function formatSimHash(topic: string, simId: string): string {
  return `#/${topic}/sim/${simId}`;
}

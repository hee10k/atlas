import type { Selection } from "./types.ts";

export interface Route {
  topic: string;
  mapId: string;
  selection: Selection | null;
}

const MAP_ID = /^(C1|C2|C3|DYN)-\d{2}$/;

/** 해시 주소를 상태로 바꾼다. 형식은 #/<주제>/<지도>[/<종류>/<키>]이다. */
export function parseHash(hash: string): Route | null {
  const parts = hash.replace(/^#\/?/, "").split("/");
  const [topic, mapId, type, key] = parts;
  if (!topic || !mapId || !MAP_ID.test(mapId)) return null;
  let selection: Selection | null = null;
  if (type === "node" && key) selection = { type, id: key };
  if (type === "edge" && key) selection = { type, id: key };
  if (type === "step" && key && /^\d+$/.test(key) && Number(key) >= 1) selection = { type, index: Number(key) - 1 };
  return { topic, mapId, selection };
}

export function formatHash(route: Route): string {
  const base = `#/${route.topic}/${route.mapId}`;
  const { selection } = route;
  if (!selection) return base;
  if (selection.type === "step") return `${base}/step/${selection.index + 1}`;
  return `${base}/${selection.type}/${selection.id}`;
}

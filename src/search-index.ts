import { Model } from "./model.ts";
import type { TopicBundle } from "./types.ts";

interface Entry {
  mapId: string;
  fields: string[];
}

interface TopicIndex {
  nodes: (Entry & { id: string })[];
  details: (Entry & { kind: "state" | "anatomy"; id: string; title: string; subtitle: string })[];
  maps: Entry[];
  glossary: (Entry & { term: string })[];
}

export type SearchIndex = Record<string, TopicIndex>;

// 첫 필드는 제목이다. 서로 다른 필드에 걸친 문자열은 일치로 보지 않는다.
function fields(title: string, summary: string, extra?: string): string[] {
  const values = [title.toLowerCase(), summary.toLowerCase()];
  if (extra) values.push(extra.toLowerCase());
  return values;
}

function indexTopic(bundle: TopicBundle): TopicIndex {
  const model = new Model(bundle);
  const maps = model.ordered();
  const index: TopicIndex = { nodes: [], details: [], maps: [], glossary: [] };
  const firstMap = new Map<string, string>();

  for (const map of maps) {
    const { id: mapId, diagram } = map;
    index.maps.push({ mapId, fields: fields(map.title, map.summary, mapId) });
    if (diagram.kind === "graph") {
      for (const node of diagram.nodes) {
        if (!firstMap.has(node.id)) firstMap.set(node.id, mapId);
      }
    } else if (diagram.kind === "state") {
      for (const state of diagram.states) {
        index.details.push({
          kind: "state", mapId, id: state.id,
          title: state.label,
          subtitle: `${map.title} · ${state.summary}`,
          fields: fields(state.label, state.summary, state.sublabel),
        });
      }
    } else if (diagram.kind === "anatomy") {
      for (const group of diagram.groups) {
        for (const item of group.items) {
          index.details.push({
            kind: "anatomy", mapId, id: item.id,
            title: item.label,
            subtitle: `${map.title} (${group.title}) · ${item.summary}`,
            fields: fields(item.label, item.summary, item.badge),
          });
        }
      }
    }
  }

  for (const [id, node] of Object.entries(bundle.elements.nodes)) {
    const mapId = firstMap.get(id);
    if (mapId !== undefined) index.nodes.push({ id, mapId, fields: fields(node.name, node.summary, node.roleLine) });
  }
  for (const [term, definition] of Object.entries(bundle.topic.glossary)) {
    const match = maps.find((map) => map.summary.includes(term) || map.detail?.includes(term) || map.title.includes(term));
    index.glossary.push({ term, mapId: match?.id ?? bundle.topic.root, fields: fields(term, definition) });
  }
  return index;
}

export function buildSearchIndex(topics: TopicBundle[]): SearchIndex {
  return Object.fromEntries(topics.map((bundle) => [bundle.topic.id, indexTopic(bundle)]));
}

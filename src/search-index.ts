import { Model } from "./model.ts";
import type { TopicBundle } from "./types.ts";

interface Entry {
  mapId: string;
  fields: string[];
}

interface TopicIndex {
  topicTitle: string;
  nodes: (Entry & { id: string; title: string; subtitle: string; badge: string })[];
  details: (Entry & { kind: "state" | "anatomy"; id: string; title: string; subtitle: string })[];
  maps: (Entry & { title: string; subtitle: string; badge: string })[];
  sections: (Entry & { chapterId: string; sectionId: string; title: string; subtitle: string })[];
  glossary: (Entry & { term: string; subtitle: string })[];
}

export type SearchIndex = Record<string, TopicIndex>;

const ALIAS_GROUPS = "인그레스|ingress,로드밸런서|부하분산|loadbalancer,에티시디|etcd,뮤텍스|mutex,퓨텍스|futex,스케줄러|scheduler,컨트롤러|controller,쿠버네티스|k8s|kubernetes,네임스페이스|namespace,컨테이너|container,방화벽|firewall|networkpolicy|netpol,서브넷|subnet|cidr,라우팅|routing,패킷|packet,스레드|thread,프로세스|process,가상메모리|virtualmemory,페이지폴트|pagefault,시스템콜|syscall,소켓|socket,큐브프록시|kubeproxy,코어디엔에스|coredns,시크릿|secret,컨피그맵|configmap,스테이트풀셋|statefulset,디플로이먼트|deployment,레플리카셋|replicaset,오퍼레이터|operator,게이트웨이|gateway,에폴|이폴|epoll,아이오유링|iouring,퀵|quic,티엘에스|tls,티시피|tcp,유디피|udp,디엔에스|dns,에이알피|arp,비지피|bgp,나트|nat"
  .split(",")
  .map((g) => g.split("|"));

const compact = (s: string): string => s.toLowerCase().replace(/[\s\-_./·()]+/g, "");

// 첫 필드는 제목이다. 서로 다른 필드에 걸친 문자열은 일치로 보지 않는다.
function fields(title: string, summary: string, extra?: string): string[] {
  const values = [title.toLowerCase(), summary.toLowerCase()];
  if (extra) values.push(extra.toLowerCase());
  const hay = values.map(compact).join(" ");
  const aliases = new Set<string>();
  for (const grp of ALIAS_GROUPS) {
    if (grp.some((g) => hay.includes(compact(g)))) {
      for (const g of grp) {
        const cg = compact(g);
        if (!hay.includes(cg)) aliases.add(cg);
      }
    }
  }
  if (aliases.size) values.push([...aliases].join(" "));
  return values;
}

function indexTopic(bundle: TopicBundle): TopicIndex {
  const model = new Model(bundle);
  const maps = model.ordered();
  const index: TopicIndex = {
    topicTitle: bundle.topic.title,
    nodes: [],
    details: [],
    maps: [],
    sections: [],
    glossary: [],
  };
  const firstMap = new Map<string, string>();

  for (const map of maps) {
    const { id: mapId, diagram } = map;
    index.maps.push({
      mapId,
      title: map.title,
      subtitle: `${model.layerName(map)} · ${map.summary}`,
      badge: model.layerCode(map),
      fields: fields(map.title, map.summary, mapId),
    });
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
    if (mapId !== undefined) {
      index.nodes.push({
        id,
        mapId,
        title: node.name,
        subtitle: `${model.map(mapId).title} · ${node.summary}`,
        badge: node.kind,
        fields: fields(node.name, node.summary, node.roleLine),
      });
    }
  }
  for (const ch of bundle.chapters ?? []) {
    for (const sec of ch.sections) {
      const desc = sec.problem || sec.body;
      const terms = (sec.newTerms ?? []).map((t) => t.term).join(" ");
      index.sections.push({
        mapId: sec.mapId,
        chapterId: ch.id,
        sectionId: sec.id,
        title: sec.title,
        subtitle: `${ch.part} ${ch.title} · ${desc}`,
        fields: fields(sec.title, desc, `${ch.title} ${terms}`),
      });
    }
  }
  for (const [term, definition] of Object.entries(bundle.topic.glossary)) {
    const match = maps.find((map) => map.summary.includes(term) || map.detail?.includes(term) || map.title.includes(term));
    const mapId = match?.id ?? bundle.topic.root;
    index.glossary.push({
      term,
      mapId,
      subtitle: `${definition} (${model.map(mapId).title})`,
      fields: fields(term, definition),
    });
  }
  return index;
}

export function buildSearchIndex(topics: TopicBundle[]): SearchIndex {
  return Object.fromEntries(topics.map((bundle) => [bundle.topic.id, indexTopic(bundle)]));
}

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_EDGE_KINDS, edgeId, stepId,
  type Elements, type Level, type Map, type NodeInfo, type Topic, type TopicBundle,
} from "../src/types.ts";

// `Map`은 콘텐츠의 지도 타입이다. 내장 Map은 다른 이름으로 쓴다.
const BuiltInMap = globalThis.Map;

const MAP_ID = /^(C1|C2|C3|DYN)-\d{2}$/;
const NODE_ID = /^[a-z0-9_-]+$/;
const PREFIX: Record<Level, string> = { context: "C1", container: "C2", component: "C3", detail: "DYN" };
const COLOR = /^#[0-9a-fA-F]{6}$/;

export interface TopicInput {
  topic: Topic;
  elements: Elements;
  maps: Map[];
}

function reachable(topic: Topic, maps: Map[]): Set<string> {
  const byId = new BuiltInMap(maps.map((m) => [m.id, m] as const));
  const seen = new Set<string>();
  const stack = [topic.root];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const map = byId.get(id);
    if (map?.diagram.kind === "graph") {
      for (const node of map.diagram.nodes) if (node.drill) stack.push(node.drill);
    }
  }
  return seen;
}

const bothExist = (edge: { from: string; to: string }, nodes: Record<string, NodeInfo>): boolean =>
  Object.hasOwn(nodes, edge.from) && Object.hasOwn(nodes, edge.to);

export function validate(input: TopicInput): string[] {
  const { topic, elements, maps } = input;
  const errors: string[] = [];
  const kinds: Record<string, unknown> = { ...DEFAULT_EDGE_KINDS, ...topic.edgeKinds };
  const byId = new Set(maps.map((m) => m.id));
  const orders = new Set<number>();

  for (const [id, node] of Object.entries(elements.nodes)) {
    if (!NODE_ID.test(id)) errors.push(`elements: 노드 ID 형식이 잘못되었다: ${id}`);
    if (!node.name || !node.summary) errors.push(`elements: 노드 ${id}에 name 또는 summary가 없다`);
    for (const r of node.related) {
      if (!Object.hasOwn(elements.nodes, r)) errors.push(`elements: 노드 ${id}의 관련 노드가 없다: ${r}`);
    }
  }
  for (const [id, edge] of Object.entries(elements.edges)) {
    // 노드 ID에는 "--"가 들어올 수 있으므로 문자열을 나누지 않고 만들어서 비교한다.
    const expected = id.includes("-->") ? stepId(edge.from, edge.to) : edgeId(edge.from, edge.to);
    if (id !== expected) errors.push(`elements: 선 ID가 보내는 쪽과 받는 쪽과 다르다: ${id}`);
    if (!Object.hasOwn(kinds, edge.kind)) errors.push(`elements: 알 수 없는 선 종류다: ${edge.kind} (${id})`);
    for (const end of [edge.from, edge.to]) {
      if (!Object.hasOwn(elements.nodes, end)) errors.push(`elements: 선 ${id}의 끝 노드가 없다: ${end}`);
    }
    if (!edge.explanation) errors.push(`elements: 선 ${id}에 explanation이 없다`);
  }
  for (const [key, kind] of Object.entries(topic.edgeKinds)) {
    if (!COLOR.test(kind.color)) errors.push(`topic.edgeKinds: 색은 #rrggbb 형식이어야 한다: ${key}`);
  }

  for (const map of maps) {
    const { id, diagram } = map;
    if (byId.has(id) && maps.filter((m) => m.id === id).length > 1) errors.push(`${id}: 지도 ID가 중복된다`);
    if (!MAP_ID.test(id)) errors.push(`${id}: 지도 ID 형식이 잘못되었다`);
    if (!id.startsWith(PREFIX[map.level])) errors.push(`${id}: 계층 ${map.level}과 ID 접두사가 맞지 않는다`);
    if (orders.has(map.order)) errors.push(`${id}: 학습 순번 ${map.order}이 중복된다`);
    orders.add(map.order);
    if (!map.title || !map.summary) errors.push(`${id}: title 또는 summary가 없다`);

    if (diagram.kind === "sequence") {
      if (map.level !== "detail") errors.push(`${id}: 순서 다이어그램은 detail 계층에만 쓸 수 있다`);
      const actors = new Set(diagram.participants);
      for (const p of diagram.participants) {
        if (!Object.hasOwn(elements.nodes, p)) errors.push(`${id}: 없는 노드를 참조한다: ${p}`);
      }
      for (const step of diagram.steps) {
        const outsider = [step.from, step.to].find((end) => !actors.has(end));
        if (outsider !== undefined) {
          errors.push(`${id}: 참여자가 아닌 단계가 있다: ${outsider}`);
          continue;
        }
        const sid = stepId(step.from, step.to);
        if (!Object.hasOwn(elements.edges, sid)) errors.push(`${id}: 단계의 설명이 없다: ${sid}`);
      }
      continue;
    }

    const present = new Set<string>();
    for (const node of diagram.nodes) {
      if (!Object.hasOwn(elements.nodes, node.id)) errors.push(`${id}: 없는 노드를 참조한다: ${node.id}`);
      if (present.has(node.id)) errors.push(`${id}: 노드가 중복된다: ${node.id}`);
      present.add(node.id);
      if (node.drill && !byId.has(node.drill)) {
        errors.push(`${id}: 노드 ${node.id}의 drill 대상 지도가 없다: ${node.drill}`);
      }

    }
    for (const edge of diagram.edges) {
      if (![edge.from, edge.to].every((end) => present.has(end))) {
        errors.push(`${id}: 선의 끝 노드가 지도에 없다: ${edgeId(edge.from, edge.to)}`);
        continue;
      }
      // 끝 노드가 요소로 존재하지 않으면 "없는 노드" 오류가 이미 나왔으므로 설명은 검사하지 않는다.
      if (bothExist(edge, elements.nodes) && !Object.hasOwn(elements.edges, edgeId(edge.from, edge.to))) {
        errors.push(`${id}: 선의 설명이 없다: ${edgeId(edge.from, edge.to)}`);
      }
    }
  }

  if (!byId.has(topic.root)) {
    errors.push(`topic.root: 지도가 없다: ${topic.root}`);
  } else {
    const seen = reachable(topic, maps);
    for (const map of maps) {
      if (!seen.has(map.id)) errors.push(`${map.id}: 시작 지도에서 drill로 도달할 수 없다`);
    }
  }

  // 같은 결함이 두 번 보고되지 않도록 중복을 없앤다. 순서는 첫 등장 순서다.
  return [...new Set(errors)];
}

export function readTopic(dir: string): TopicBundle {
  const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), "utf8")) as T;
  const topic = read<Topic>("topic.json");
  const elements = read<Elements>("elements.json");
  const maps = readdirSync(join(dir, "maps"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => read<Map>(join("maps", f)));
  const errors = validate({ topic, elements, maps });
  if (errors.length) throw new Error(`콘텐츠 오류 ${errors.length}건:\n  - ${errors.join("\n  - ")}`);
  return { topic, elements, maps };
}

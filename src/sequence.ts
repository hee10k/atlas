import { svg } from "./dom.ts";
import { DEFAULT_EDGE_KINDS, stepId, type EdgeKind, type Map, type TopicBundle } from "./types.ts";

const HEAD = 40;        // 참여자 이름칸의 높이
const ROW = 56;         // 단계 하나의 높이
const LANE = 240;       // 참여자 사이의 간격
const SIDE = 60;

export class Sequence {
  readonly root: SVGSVGElement;
  readonly size: { width: number; height: number };
  readonly steps: number;
  readonly map: Map;
  /** 현재 보이는 단계. -1이면 어떤 단계도 진하지 않다. */
  current = -1;
  private readonly stepEls: SVGGElement[] = [];

  constructor(bundle: TopicBundle, map: Map) {
    this.map = map;
    const diagram = map.diagram;
    if (diagram.kind !== "sequence") throw new Error(`${map.id}: 순서 다이어그램이 아니다`);
    const kinds: Record<string, EdgeKind> = { ...DEFAULT_EDGE_KINDS, ...bundle.topic.edgeKinds };
    const actors = diagram.participants;
    this.steps = diagram.steps.length;
    this.size = { width: SIDE * 2 + LANE * (actors.length - 1), height: HEAD + ROW * this.steps + 20 };
    this.root = svg("svg", { width: this.size.width, height: this.size.height, role: "group" });
    const lane = (i: number): number => SIDE + i * LANE;

    actors.forEach((id, i) => {
      const name = bundle.elements.nodes[id]!.name;
      const g = svg("g", { class: "actor", transform: `translate(${lane(i)} 0)` });
      g.append(
        svg("rect", { x: -70, y: 8, width: 140, height: 28, rx: 6 }),
        svg("text", { y: 27 }, name),
        svg("line", { class: "lifeline", x1: 0, y1: HEAD, x2: 0, y2: this.size.height - 10 }),
      );
      this.root.append(g);
    });

    diagram.steps.forEach((step, index) => {
      const info = bundle.elements.edges[stepId(step.from, step.to)]!;
      const kind = kinds[info.kind]!;
      const from = actors.indexOf(step.from);
      const to = actors.indexOf(step.to);
      const x1 = lane(from);
      const x2 = lane(to);
      const y = HEAD + ROW * index + ROW / 2;
      const g = svg("g", { class: "msg future", "data-index": index });
      g.append(
        svg("path", { d: `M${x1},${y} L${x2},${y}`, stroke: kind.color, "stroke-dasharray": kind.pattern === "solid" ? undefined : kind.pattern === "dash" ? "8 6" : "2 6" }),
        svg("path", { d: `M${x2},${y} l${x2 > x1 ? -10 : 10},-5 l0,10 z`, fill: kind.color }),
        svg("text", { x: (x1 + x2) / 2, y: y - 8 }, info.label),
      );
      this.stepEls.push(g);
      this.root.append(g);
    });
  }

  /** current까지의 단계를 보이게 한다. 음수이면 어떤 단계도 보이지 않는다. */
  show(current: number): void {
    this.current = current;
    this.stepEls.forEach((el, i) => {
      el.setAttribute("class", `msg ${i < current ? "past" : i === current ? "current" : "future"}`);
    });
  }
}

export interface PlayerOptions {
  sequence: Sequence;
  speedSelect: HTMLSelectElement;
  onStep: (index: number) => void;
}

/** 재생 상태를 갖고 있지 않다. 호출할 때마다 타이머를 새로 시작한다. */
export function startPlayback(options: PlayerOptions): () => void {
  const { sequence, speedSelect, onStep } = options;
  let index = sequence.current;
  let timer: ReturnType<typeof setInterval> | null = null;
  timer = setInterval(() => {
    index += 1;
    if (index >= sequence.steps) {
      stop();
      return;
    }
    onStep(index);
  }, 1200 / Number(speedSelect.value));
  function stop(): void {
    if (timer) clearInterval(timer);
    timer = null;
  }
  return stop;
}

import { svg } from "./dom.ts";
import { createNodeGlyphSvg, resolveNodeGlyph } from "./icons.ts";
import { resolveNodeTone } from "./graph.ts";
import { DASH, DEFAULT_EDGE_KINDS, stepId, type EdgeKind, type Map, type TopicBundle } from "./types.ts";

const HEAD = 54;        // 참여자 카드 높이
const ROW = 60;         // 단계 하나의 높이
const LANE = 248;       // 참여자 사이의 간격
const SIDE = 96;        // 가장자리 여백

export class Sequence {
  readonly root: SVGSVGElement;
  readonly size: { width: number; height: number };
  readonly steps: number;
  current = -1;
  private readonly stepEls: SVGGElement[] = [];

  readonly map: Map;

  constructor(bundle: TopicBundle, map: Map) {
    this.map = map;
    const diagram = map.diagram;
    if (diagram.kind !== "sequence") throw new Error(`${map.id}: 순서 다이어그램이 아니다`);
    const kinds: Record<string, EdgeKind> = { ...DEFAULT_EDGE_KINDS, ...bundle.topic.edgeKinds };
    const actors = diagram.participants;
    this.steps = diagram.steps.length;
    this.size = { width: SIDE * 2 + LANE * (actors.length - 1), height: HEAD + ROW * this.steps + 30 };
    this.root = svg("svg", { class: "seq", width: this.size.width, height: this.size.height, role: "group", "aria-label": map.title });
    const lane = (i: number): number => SIDE + i * LANE;

    actors.forEach((id, i) => {
      const info = bundle.elements.nodes[id]!;
      const tone = resolveNodeTone(info.kind);
      const glyph = resolveNodeGlyph(info.kind, id);
      const g = svg("g", { class: "actor", "data-tone": tone, transform: `translate(${lane(i)} 0)` });
      g.append(
        svg("line", { class: "lifeline", x1: 0, y1: HEAD - 4, x2: 0, y2: this.size.height - 14 }),
        svg("rect", { class: "actor-box", x: -82, y: 6, width: 164, height: 40, rx: 11 }),
        svg("rect", { class: "actor-icon-chip", x: -73, y: 15, width: 22, height: 22, rx: 7 }),
        createNodeGlyphSvg(glyph, -70, 18),
        svg("text", { x: 10, y: 26, "dominant-baseline": "central" }, info.name),
      );
      this.root.append(g);
    });

    diagram.steps.forEach((step, index) => {
      const info = bundle.elements.edges[stepId(step.from, step.to)]!;
      const kind = kinds[info.kind]!;
      const label = step.label ?? info.label;
      const from = actors.indexOf(step.from);
      const to = actors.indexOf(step.to);
      const x1 = lane(from);
      const x2 = lane(to);
      const y = HEAD + ROW * index + ROW / 2;
      const g = svg("g", { class: "msg future", "data-index": index, role: "button", tabindex: 0, "aria-label": `단계 ${index + 1}: ${label}` });
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "ArrowDown" || ev.key === "ArrowRight") {
          ev.preventDefault();
          const next = this.stepEls[index + 1];
          next?.focus();
          next?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        } else if (ev.key === "ArrowUp" || ev.key === "ArrowLeft") {
          ev.preventDefault();
          const prev = this.stepEls[index - 1];
          prev?.focus();
          prev?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        }
      });
      g.append(
        svg("path", { class: "line-glow", d: `M${x1},${y} L${x2},${y}`, fill: "none", stroke: kind.color, "stroke-width": 7, "stroke-linecap": "round" }),
        svg("path", { class: "line", d: `M${x1},${y} L${x2},${y}`, fill: "none", stroke: kind.color, "stroke-width": 2.2, "stroke-dasharray": DASH[kind.pattern] }),
        svg("path", { class: "head", d: `M${x2},${y} l${x2 > x1 ? -10 : 10},-5 l0,10 z`, fill: kind.color }),
        svg("circle", { class: "step-num-bg", cx: x1, cy: y, r: 9, fill: kind.color }),
        svg("text", { class: "step-num", x: x1, y, "dominant-baseline": "central" }, String(index + 1)),
        svg("text", { class: "msg-label", x: (x1 + x2) / 2, y: y - 10 }, label),
      );
      this.stepEls.push(g);
      this.root.append(g);
    });
  }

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
  from?: number;
}

export function startPlayback(options: PlayerOptions): () => void {
  const { sequence, speedSelect, onStep, from } = options;
  let index = from ?? sequence.current;
  let timer: ReturnType<typeof setInterval> | null = null;
  timer = setInterval(() => {
    index += 1;
    if (index >= sequence.steps) {
      stop();
      return;
    }
    onStep(index);
  }, Math.max(1, 1200 / (Number(speedSelect.value) || 1)));
  function stop(): void {
    if (timer) clearInterval(timer);
    timer = null;
  }
  return stop;
}

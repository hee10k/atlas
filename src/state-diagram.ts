import { on, svg } from "./dom.ts";
import { placeLabelBox, type Box } from "./graph.ts";
import type { EvidenceCase, Map, Selection, StateDiagram, StateNode } from "./types.ts";

const STATE_W = 196;
const STATE_H = 74;
const GAP_X = 114;
const GAP_Y = 92;
const PAD = 58;
const PILL_H = 22;

function estimateW(text: string, size = 11.5): number {
  let w = 0;
  for (const ch of text) {
    if (/[\uac00-\ud7a3\u3000-\u303f\uff00-\uffef]/.test(ch)) w += 12.4;
    else if (/[MWmw@#%&A-Z]/.test(ch)) w += 7.8;
    else if (/[ilI.,:;!| ]/.test(ch)) w += 4.5;
    else w += 6.6;
  }
  return w * (size / 12);
}

function isActivate(e: Event): boolean {
  return e instanceof KeyboardEvent && (e.key === "Enter" || e.key === " ");
}

export class StateDiagramView {
  readonly root: SVGSVGElement;
  readonly size: { width: number; height: number };
  readonly map: Map;
  private readonly diagram: StateDiagram;
  private readonly stateEls = new globalThis.Map<string, SVGGElement>();
  private readonly trEls = new globalThis.Map<string, SVGGElement>();
  private readonly faultEls: SVGGElement[] = [];

  constructor(map: Map, onSelect: (selection: Selection) => void) {
    this.map = map;
    if (map.diagram.kind !== "state") throw new Error(`${map.id}: 상태 머신 다이어그램이 아니다`);
    this.diagram = map.diagram;

    const coords = new globalThis.Map<string, { x: number; y: number; cx: number; cy: number; node: StateNode }>();
    let maxX = 0;
    let maxY = 0;
    for (const st of this.diagram.states) {
      const x = PAD + st.x * (STATE_W + GAP_X);
      const y = PAD + st.y * (STATE_H + GAP_Y);
      coords.set(st.id, { x, y, cx: x + STATE_W / 2, cy: y + STATE_H / 2, node: st });
      maxX = Math.max(maxX, x + STATE_W);
      maxY = Math.max(maxY, y + STATE_H);
    }

    const width = Math.max(520, maxX + PAD);
    const height = Math.max(320, maxY + PAD + 16);
    this.size = { width, height };

    this.root = svg("svg", {
      class: "state-svg",
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      role: "group",
      "aria-label": `${map.title} 상태 머신`,
    });

    const occupied: Box[] = [];
    for (const c of coords.values()) {
      occupied.push({ l: c.x - 6, r: c.x + STATE_W + 6, t: c.y - 6, b: c.y + STATE_H + 6 });
    }

    // 전이 화살표를 먼저 그려 상태 캡슐 뒤에서 자연스럽게 연결되도록 한다.
    const pairCount = new globalThis.Map<string, number>();
    for (const tr of this.diagram.transitions) {
      const key = tr.from < tr.to ? `${tr.from}::${tr.to}` : `${tr.to}::${tr.from}`;
      pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
    }

    for (const tr of this.diagram.transitions) {
      const from = coords.get(tr.from);
      const to = coords.get(tr.to);
      if (!from || !to) continue;

      let d: string;
      let head: string;
      let lx: number;
      let ly: number;

      if (tr.from === tr.to) {
        // 자기 루프
        const x1 = from.cx - 26;
        const x2 = from.cx + 26;
        const y1 = from.y;
        const topY = from.y - 44;
        d = `M${x1},${y1} C${x1 - 12},${topY} ${x2 + 12},${topY} ${x2},${y1}`;
        head = `M${x2 - 5},${y1 - 9} L${x2},${y1} L${x2 + 5},${y1 - 9} z`;
        lx = from.cx;
        ly = topY + 6;
      } else {
        const dx = to.cx - from.cx;
        const dy = to.cy - from.cy;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / dist;
        const uy = dy / dist;

        // 사각형 경계 교차점 근사
        const edgeDist = (ax: number, ay: number): number => {
          const tx = ax !== 0 ? (STATE_W / 2 + 2) / Math.abs(ax) : Infinity;
          const ty = ay !== 0 ? (STATE_H / 2 + 2) / Math.abs(ay) : Infinity;
          return Math.min(tx, ty);
        };
        const dFrom = edgeDist(ux, uy);
        const dTo = edgeDist(-ux, -uy);
        const x1 = from.cx + ux * dFrom;
        const y1 = from.cy + uy * dFrom;
        const x2 = to.cx - ux * dTo;
        const y2 = to.cy - uy * dTo;

        const key = tr.from < tr.to ? `${tr.from}::${tr.to}` : `${tr.to}::${tr.from}`;
        const bi = (pairCount.get(key) ?? 0) > 1;
        const curve = tr.curve ?? (bi ? (tr.from < tr.to ? -36 : 36) : 0);
        // 법선 벡터
        const nx = -uy;
        const ny = ux;
        const mx = (x1 + x2) / 2 + nx * curve;
        const my = (y1 + y2) / 2 + ny * curve;

        d = `M${x1.toFixed(1)},${y1.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
        // 끝점 접선 방향(제어점 -> 끝점)
        const tx = x2 - mx;
        const ty = y2 - my;
        const tLen = Math.max(1, Math.hypot(tx, ty));
        const tux = tx / tLen;
        const tuy = ty / tLen;
        const bx = x2 - tux * 10;
        const by = y2 - tuy * 10;
        head = `M${(bx - tuy * 5).toFixed(1)},${(by + tux * 5).toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} L${(bx + tuy * 5).toFixed(1)},${(by - tux * 5).toFixed(1)} z`;
        lx = 0.25 * x1 + 0.5 * mx + 0.25 * x2;
        ly = 0.25 * y1 + 0.5 * my + 0.25 * y2;
      }

      const pw = Math.max(46, Math.ceil(estimateW(tr.label, 11.2)) + 18);
      const pos = placeLabelBox(lx, ly, pw, PILL_H, occupied);
      const tone = tr.tone ?? "normal";

      const g = svg("g", {
        class: "state-tr",
        "data-id": tr.id,
        "data-tone": tone,
        role: "button",
        tabindex: 0,
        "aria-label": `전이: ${tr.label}`,
      });
      g.append(
        svg("path", { class: "hit", d }),
        svg("path", { class: "tr-glow", d, fill: "none" }),
        svg("path", { class: "tr-path", d, fill: "none" }),
        svg("path", { class: "tr-head", d: head }),
        svg("rect", { class: "tr-pill", x: pos.x - pw / 2, y: pos.y - PILL_H / 2, width: pw, height: PILL_H, rx: 7 }),
        svg("text", {
          class: "tr-label",
          x: pos.x,
          y: pos.y,
          "dominant-baseline": "central",
          "text-anchor": "middle",
        }, tr.label),
      );
      on(g, "click", (e) => {
        e.stopPropagation();
        onSelect({ type: "transition", id: tr.id });
      });
      on(g, "keydown", (e) => {
        if (isActivate(e)) {
          e.preventDefault();
          onSelect({ type: "transition", id: tr.id });
        }
      });
      this.trEls.set(tr.id, g);
      this.root.append(g);
    }

    for (const st of this.diagram.states) {
      const c = coords.get(st.id)!;
      const tone = st.tone ?? "normal";
      const g = svg("g", {
        class: "state-node",
        "data-id": st.id,
        "data-tone": tone,
        transform: `translate(${c.x} ${c.y})`,
        role: "button",
        tabindex: 0,
        "aria-label": `상태: ${st.label}`,
      });

      g.append(
        svg("rect", { class: "state-box", width: STATE_W, height: STATE_H, rx: 20 }),
        svg("circle", { class: "state-dot", cx: 22, cy: st.sublabel ? 28 : 37, r: 5 }),
      );
      if (tone === "initial" || tone === "terminal") {
        g.append(svg("circle", { class: "state-dot-ring", cx: 22, cy: st.sublabel ? 28 : 37, r: 9, fill: "none" }));
      }
      g.append(
        svg("text", {
          class: "state-title",
          x: STATE_W / 2 + 6,
          y: st.sublabel ? 28 : 37,
          "dominant-baseline": "central",
          "text-anchor": "middle",
        }, st.label),
      );
      if (st.sublabel) {
        g.append(
          svg("text", {
            class: "state-sub",
            x: STATE_W / 2,
            y: 52,
            "dominant-baseline": "central",
            "text-anchor": "middle",
          }, st.sublabel),
        );
      }
      on(g, "click", (e) => {
        e.stopPropagation();
        onSelect({ type: "state", id: st.id });
      });
      on(g, "keydown", (e) => {
        if (isActivate(e)) {
          e.preventDefault();
          onSelect({ type: "state", id: st.id });
        }
      });
      this.stateEls.set(st.id, g);
      this.root.append(g);
    }
  }

  select(selection: Selection | null): void {
    const activeStates = new Set<string>();
    const activeTrs = new Set<string>();
    if (selection?.type === "state") {
      activeStates.add(selection.id);
      for (const tr of this.diagram.transitions) {
        if (tr.from === selection.id || tr.to === selection.id) {
          activeTrs.add(tr.id);
          activeStates.add(tr.from);
          activeStates.add(tr.to);
        }
      }
    } else if (selection?.type === "transition") {
      activeTrs.add(selection.id);
      const tr = this.diagram.transitions.find((t) => t.id === selection.id);
      if (tr) {
        activeStates.add(tr.from);
        activeStates.add(tr.to);
      }
    }

    const hasSel = selection !== null && (selection.type === "state" || selection.type === "transition");
    for (const [id, el] of this.stateEls) {
      el.classList.toggle("lit", selection?.type === "state" && id === selection.id);
      el.classList.toggle("faded", hasSel && !activeStates.has(id));
    }
    for (const [id, el] of this.trEls) {
      el.classList.toggle("lit", selection?.type === "transition" && id === selection.id);
      el.classList.toggle("faded", hasSel && !activeTrs.has(id));
    }
  }

  applyEvidence(ev: EvidenceCase | null): void {
    for (const badge of this.faultEls) badge.remove();
    this.faultEls.length = 0;
    for (const el of this.stateEls.values()) el.classList.remove("ev-active", "ev-fault", "ev-dim");
    for (const el of this.trEls.values()) el.classList.remove("ev-active", "ev-dim");
    if (!ev) return;

    const active = new Set(ev.highlightNodes ?? []);
    const fault = new Set(ev.faultNodes ?? []);
    if (!active.size && !fault.size) return;

    for (const [id, el] of this.stateEls) {
      if (fault.has(id)) {
        el.classList.add("ev-fault", "ev-active");
        const label = ev.faultBadges?.[id];
        if (label) {
          const bw = Math.max(46, Math.ceil(estimateW(label, 9.8)) + 14);
          const bg = svg("g", { class: "fault-badge", transform: `translate(${STATE_W - bw + 6} -11)` });
          bg.append(
            svg("rect", { class: "fault-pill", width: bw, height: 18, rx: 9 }),
            svg("text", { class: "fault-text", x: bw / 2, y: 9, "dominant-baseline": "central", "text-anchor": "middle" }, label),
          );
          el.append(bg);
          this.faultEls.push(bg);
        }
      } else if (active.has(id)) {
        el.classList.add("ev-active");
      } else {
        el.classList.add("ev-dim");
      }
    }
    for (const tr of this.diagram.transitions) {
      const el = this.trEls.get(tr.id);
      if (!el) continue;
      const onPath = (active.has(tr.from) || fault.has(tr.from)) && (active.has(tr.to) || fault.has(tr.to));
      el.classList.add(onPath ? "ev-active" : "ev-dim");
    }
  }
}

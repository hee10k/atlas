import { svg } from "./dom.ts";

/** 강의 모드 전용 경량 SVG 화이트보드 주석 레이어. 지도 전환 시 자동 초기화된다. */
export class WhiteboardOverlay {
  readonly root: SVGSVGElement;
  private enabled = false;
  private drawing = false;
  private color = "#ef4444";
  private activePath: SVGPathElement | null = null;
  private strokes: SVGPathElement[] = [];
  private points: string[] = [];

  constructor(host: HTMLElement) {
    this.root = svg("svg", {
      id: "draw-layer",
      class: "draw-layer",
      "aria-hidden": "true",
    });
    host.append(this.root);

    this.root.addEventListener("pointerdown", (e) => {
      if (!this.enabled || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.drawing = true;
      this.root.setPointerCapture(e.pointerId);
      const { x, y } = this.point(e);
      this.points = [`M${x.toFixed(1)},${y.toFixed(1)}`];
      this.activePath = svg("path", {
        class: "draw-stroke",
        d: this.points[0]!,
        stroke: this.color,
        fill: "none",
        "stroke-width": 3.2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
      this.root.append(this.activePath);
      this.strokes.push(this.activePath);
    });

    this.root.addEventListener("pointermove", (e) => {
      if (!this.drawing || !this.activePath) return;
      const { x, y } = this.point(e);
      this.points.push(`L${x.toFixed(1)},${y.toFixed(1)}`);
      this.activePath.setAttribute("d", this.points.join(" "));
    });

    const finish = (e: PointerEvent): void => {
      if (!this.drawing) return;
      this.drawing = false;
      this.activePath = null;
      this.points = [];
      try {
        this.root.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    this.root.addEventListener("pointerup", finish);
    this.root.addEventListener("pointercancel", finish);
  }

  private point(e: PointerEvent): { x: number; y: number } {
    const r = this.root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.root.classList.toggle("active", on);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setColor(hex: string): void {
    this.color = hex;
  }

  getColor(): string {
    return this.color;
  }

  undo(): boolean {
    const last = this.strokes.pop();
    if (!last) return false;
    last.remove();
    return true;
  }

  clear(): void {
    this.root.replaceChildren();
    this.strokes.length = 0;
    this.drawing = false;
    this.activePath = null;
    this.points = [];
  }
}

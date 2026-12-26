/** SVG 선 경로를 따라 흐르는 라이브 모션 토큰 레이어. */
export class AtlasMotion {
  private svg: SVGSVGElement | null = null;
  private layer: SVGGElement | null = null;
  private enabled = true;
  private lastFocus: Set<string> | null = null;
  private populated = false;

  mount(svg: SVGSVGElement, enabled: boolean): void {
    this.destroy();
    this.svg = svg;
    this.enabled = enabled;
    const layer = document.createElementNS("http://www.w3.org/2000/svg", "g");
    layer.setAttribute("class", "motion-layer");
    layer.setAttribute("pointer-events", "none");
    // 선 라벨과 노드 카드 뒤쪽으로 흐르게 하여 모션 점이 글자를 가리지 않도록 한다.
    const firstEdge = svg.querySelector("g.edge");
    if (firstEdge) svg.insertBefore(layer, firstEdge);
    else svg.append(layer);
    this.layer = layer;
    this.layer.style.display = enabled ? "" : "none";
    this.rebuild(null);
  }

  focus(edgeIds: Set<string> | null): void {
    this.lastFocus = edgeIds ? new Set(edgeIds) : null;
    this.rebuild(this.lastFocus);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!this.layer) return;
    this.layer.style.display = on ? "" : "none";
    if (on && !this.populated) this.rebuild(this.lastFocus);
  }

  private rebuild(edgeIds: Set<string> | null): void {
    if (!this.svg || !this.layer) return;
    this.layer.replaceChildren();
    this.populated = false;
    if (!this.enabled) return;
    const edges = Array.from(this.svg.querySelectorAll<SVGGElement>("g.edge[data-id]"));
    const active = edgeIds
      ? edges.filter((g) => edgeIds.has(g.dataset.id!))
      : edges.slice(0, 8);
    for (const g of active) {
      const path = g.querySelector<SVGPathElement>("path.edge-path");
      if (!path) continue;
      const d = path.getAttribute("d");
      if (!d) continue;
      const color = path.getAttribute("stroke") ?? "#2563eb";
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("r", edgeIds ? "4.2" : "3.2");
      dot.setAttribute("fill", color);
      dot.setAttribute("class", "motion-token");
      const anim = document.createElementNS("http://www.w3.org/2000/svg", "animateMotion");
      anim.setAttribute("dur", edgeIds ? "1.8s" : "3.8s");
      anim.setAttribute("repeatCount", "indefinite");
      anim.setAttribute("path", d);
      dot.append(anim);
      this.layer.append(dot);
    }
    this.populated = true;
  }

  destroy(): void {
    this.layer?.remove();
    this.layer = null;
    this.svg = null;
    this.lastFocus = null;
    this.populated = false;
  }
}

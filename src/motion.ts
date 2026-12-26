/** SVG 선 경로를 따라 흐르는 발광 듀얼 레이어 라이브 모션 패킷. */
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
    // 선 라벨과 노드 카드 뒤쪽에 마운트하여 글자를 가리지 않고 선로를 따라 흐르게 한다.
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
    active.forEach((g, idx) => {
      const path = g.querySelector<SVGPathElement>("path.edge-path");
      if (!path) return;
      const d = path.getAttribute("d");
      if (!d) return;
      const color = path.getAttribute("stroke") ?? "#0f766e";
      const dur = edgeIds ? "1.9s" : "3.8s";
      // 음수 begin으로 t=0부터 경로 위를 바로 흐르게 해 (0, 0)에 대기 점이 남지 않게 한다.
      const begin = `${-((idx * 0.45) % 2.2).toFixed(2)}s`;

      // 은은한 외곽 글로우 링 + 선명한 코어 패킷(듀얼 레이어)
      const packet = document.createElementNS("http://www.w3.org/2000/svg", "g");
      packet.setAttribute("class", "motion-token");

      const halo = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      halo.setAttribute("r", edgeIds ? "7.8" : "6");
      halo.setAttribute("fill", color);
      halo.setAttribute("fill-opacity", edgeIds ? "0.26" : "0.18");

      const core = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      core.setAttribute("r", edgeIds ? "4.1" : "3.1");
      core.setAttribute("fill", color);
      core.setAttribute("class", "motion-core");

      const anim = document.createElementNS("http://www.w3.org/2000/svg", "animateMotion");
      anim.setAttribute("dur", dur);
      anim.setAttribute("begin", begin);
      anim.setAttribute("repeatCount", "indefinite");
      anim.setAttribute("path", d);

      packet.append(halo, core, anim);
      this.layer!.append(packet);
    });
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

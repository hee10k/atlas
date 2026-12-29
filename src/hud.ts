import { html, svg } from "./dom.ts";
import { uiIcon } from "./icons.ts";
import type { Model } from "./model.ts";
import type { Graph } from "./graph.ts";
import type { Camera } from "./camera.ts";
import { DASH, DEFAULT_EDGE_KINDS, type DepthLens, type Map, type ViewMode } from "./types.ts";

export interface TopicMenuItem {
  id: string;
  title: string;
  mapCount: number;
}

export class Hud {
  private readonly crumb = document.getElementById("crumb")!;
  private readonly scope = document.getElementById("scope")!;
  private readonly levelPills = document.getElementById("level-pills")!;
  private readonly upBtn = document.getElementById("zoom-out-parent") as HTMLButtonElement;
  private readonly topicBtn = document.getElementById("topic-btn") as HTMLButtonElement;
  private readonly topicMenu = document.getElementById("topic-menu")!;
  private readonly modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("#mode-switch button[data-mode]"));
  private readonly depthButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("#depth-switch button[data-depth]"));
  private readonly lectureBtn = document.getElementById("lecture-toggle") as HTMLButtonElement;
  private readonly lectureBar = document.getElementById("lecture-bar")!;
  private readonly wbPenBtn = document.getElementById("wb-pen") as HTMLButtonElement;
  private readonly wbClearBtn = document.getElementById("wb-clear") as HTMLButtonElement;
  private readonly wbSwatches = Array.from(document.querySelectorAll<HTMLButtonElement>(".wb-swatch"));
  private readonly legendBtn = document.getElementById("legend-open") as HTMLButtonElement;
  private readonly legendPopover = document.getElementById("legend-popover")!;
  private readonly casebar = document.getElementById("casebar")!;
  private readonly viewSwitch = document.getElementById("view-switch")!;
  private readonly zoomFitBtn = document.getElementById("zoom-fit") as HTMLButtonElement;
  private readonly minimapEl = document.getElementById("minimap")!;
  private readonly zoomHintEl = document.getElementById("zoom-hint")!;

  private model: Model;
  private readonly go: (mapId: string) => void;
  private readonly onZoomOut: () => void;
  private renderedCaseKey: string | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private minimapVpRect: SVGRectElement | null = null;
  private minimapScale = 1;
  private minimapOffsetX = 0;
  private minimapOffsetY = 0;

  constructor(model: Model, go: (mapId: string) => void, onZoomOut: () => void) {
    this.model = model;
    this.go = go;
    this.onZoomOut = onZoomOut;
    this.initStaticIcons();
    this.upBtn.addEventListener("click", () => this.onZoomOut());
  }

  private initStaticIcons(): void {
    const treeOpen = document.getElementById("tree-open")!;
    treeOpen.replaceChildren(uiIcon("tree", 16));

    const searchOpen = document.getElementById("search-open")!;
    searchOpen.replaceChildren(uiIcon("search", 15), html("kbd", { class: "kbd-mini" }, "/"));

    const shareLink = document.getElementById("share-link");
    if (shareLink) shareLink.replaceChildren(uiIcon("link", 15));

    const settingsOpen = document.getElementById("settings-open")!;
    settingsOpen.replaceChildren(uiIcon("sliders", 15));

    this.lectureBtn.replaceChildren(uiIcon("present", 15));
    this.wbPenBtn.replaceChildren(uiIcon("pen", 13), html("span", {}, "펜 (D)"));
    const wbUndo = document.getElementById("wb-undo");
    if (wbUndo) wbUndo.replaceChildren(uiIcon("undo", 14));
    this.wbClearBtn.replaceChildren(uiIcon("trash", 14));
    this.legendBtn.replaceChildren(uiIcon("info", 14));

    const zoomOut = document.getElementById("zoom-out")!;
    zoomOut.replaceChildren(uiIcon("minus", 14));

    const zoomIn = document.getElementById("zoom-in")!;
    zoomIn.replaceChildren(uiIcon("plus", 14));

    const pinBtn = document.getElementById("sidebar-pin")!;
    pinBtn.replaceChildren(uiIcon("pin", 15));

    const closeBtn = document.getElementById("sidebar-close")!;
    closeBtn.replaceChildren(uiIcon("close", 15));

    const searchSlot = document.querySelector(".search-icon-slot");
    if (searchSlot) searchSlot.replaceChildren(uiIcon("search", 16));

    const modeMeta: Record<ViewMode, { icon: "map" | "book"; label: string }> = {
      map: { icon: "map", label: "지도" },
      book: { icon: "book", label: "책 읽기" },
    };
    for (const btn of this.modeButtons) {
      const m = btn.dataset.mode as ViewMode;
      const meta = modeMeta[m];
      if (meta) btn.replaceChildren(uiIcon(meta.icon, 14), html("span", {}, meta.label));
    }
  }

  setModel(model: Model): void {
    this.model = model;
    this.renderedCaseKey = null;
  }

  renderTopics(topics: TopicMenuItem[], activeTopicId: string, onSelect: (topicId: string) => void): void {
    const active = topics.find((t) => t.id === activeTopicId) ?? topics[0];
    this.updateTopicButton(active?.title ?? "Atlas");
    this.topicMenu.replaceChildren(
      html("p", { class: "popover-title" }, "아틀라스 주제 전환"),
      ...topics.map((t) =>
        html(
          "button",
          {
            type: "button",
            role: "menuitemradio",
            class: "topic-option",
            "data-topic-id": t.id,
            "aria-checked": String(t.id === activeTopicId),
            onclick: () => {
              this.closeTopicMenu();
              onSelect(t.id);
            },
          },
          html("span", { class: "topic-opt-title" }, t.title),
          html("span", { class: "topic-opt-count" }, `${t.mapCount}장`),
        ),
      ),
    );
  }

  private updateTopicButton(title: string): void {
    this.topicBtn.replaceChildren(
      html("span", { class: "topic-label" }, title),
      uiIcon("chevron", 13),
    );
  }

  syncTopic(topics: TopicMenuItem[], activeTopicId: string): void {
    const active = topics.find((t) => t.id === activeTopicId);
    if (active) this.updateTopicButton(active.title);
    this.topicMenu.querySelectorAll<HTMLButtonElement>(".topic-option").forEach((btn) => {
      btn.setAttribute("aria-checked", String(btn.dataset.topicId === activeTopicId));
    });
  }

  openTopicMenu(): void {
    this.topicMenu.hidden = false;
    this.topicBtn.setAttribute("aria-expanded", "true");
    const active = this.topicMenu.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? this.topicMenu.querySelector<HTMLButtonElement>("button");
    active?.focus();
  }

  closeTopicMenu(): void {
    this.topicMenu.hidden = true;
    this.topicBtn.setAttribute("aria-expanded", "false");
  }

  isTopicMenuOpen(): boolean {
    return !this.topicMenu.hidden;
  }

  syncMode(mode: ViewMode): void {
    for (const btn of this.modeButtons) {
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode));
    }
  }

  syncDepthLens(lens: DepthLens): void {
    for (const btn of this.depthButtons) {
      btn.setAttribute("aria-pressed", String(btn.dataset.depth === lens));
    }
  }

  syncLectureMode(active: boolean, penOn: boolean, penColor: string): void {
    document.documentElement.dataset.lecture = active ? "on" : "off";
    this.lectureBtn.setAttribute("aria-pressed", String(active));
    this.lectureBar.hidden = !active;
    this.wbPenBtn.setAttribute("aria-pressed", String(penOn));
    for (const sw of this.wbSwatches) {
      sw.setAttribute("aria-pressed", String(sw.dataset.color === penColor));
    }
  }

  renderLegend(map: Map): void {
    const kinds = { ...DEFAULT_EDGE_KINDS, ...this.model.bundle.topic.edgeKinds };
    const usedKinds = new Set<string>();
    if (map.diagram.kind === "graph") {
      for (const e of map.diagram.edges) {
        const info = this.model.bundle.elements.edges[`${e.from}--${e.to}`];
        if (info) usedKinds.add(info.kind);
      }
    } else if (map.diagram.kind === "sequence") {
      for (const st of map.diagram.steps) {
        const info = this.model.bundle.elements.edges[`${st.from}-->${st.to}`];
        if (info) usedKinds.add(info.kind);
      }
    }
    const items = [...usedKinds].map((k) => {
      const meta = kinds[k];
      if (!meta) return null;
      const lineSvg = svg(
        "svg",
        { width: 28, height: 10, viewBox: "0 0 28 10", "aria-hidden": "true" },
        svg("line", {
          x1: 1, y1: 5, x2: 27, y2: 5,
          stroke: meta.color,
          "stroke-width": 2.2,
          "stroke-dasharray": DASH[meta.pattern],
          "stroke-linecap": "round",
        }),
      );
      return html("div", { class: "legend-row" }, lineSvg, html("span", {}, meta.name));
    }).filter((el): el is HTMLDivElement => el !== null);

    this.legendPopover.replaceChildren(
      html("p", { class: "popover-title" }, "지도 기호 범례"),
      html("div", { class: "legend-row" }, html("span", { class: "legend-chip drill" }, "+"), html("span", {}, "세부 구조로 이동")),
      html("div", { class: "legend-row" }, html("span", { class: "legend-chip portal" }, "↗"), html("span", {}, "관련 주제로 이동")),
      html("div", { class: "legend-row" }, html("span", { class: "legend-chip step" }, "1"), html("span", {}, "사례의 처리 순서")),
      ...(items.length ? [html("p", { class: "legend-sub" }, "연결선 종류"), ...items] : []),
    );
  }

  openLegend(): void {
    this.legendPopover.hidden = false;
    this.legendBtn.setAttribute("aria-expanded", "true");
  }

  closeLegend(): void {
    this.legendPopover.hidden = true;
    this.legendBtn.setAttribute("aria-expanded", "false");
  }

  isLegendOpen(): boolean {
    return !this.legendPopover.hidden;
  }

  syncThemeIcon(dark: boolean): void {
    const btn = document.getElementById("theme-toggle")!;
    btn.setAttribute("aria-pressed", String(dark));
    btn.setAttribute("aria-label", dark ? "라이트 모드로 전환" : "다크 모드로 전환");
    btn.title = dark ? "라이트 모드" : "다크 모드";
    btn.replaceChildren(uiIcon(dark ? "sun" : "moon", 15));
  }

  syncMotionButton(enabled: boolean): void {
    const btn = document.getElementById("motion-toggle")!;
    btn.setAttribute("aria-pressed", String(enabled));
    btn.title = enabled ? "모션 일시정지" : "모션 재생";
    btn.setAttribute("aria-label", enabled ? "모션 일시정지" : "모션 재생");
    btn.replaceChildren(uiIcon(enabled ? "pause" : "play", 13));
  }

  syncDetailButton(open: boolean): void {
    const btn = document.getElementById("detail-open")!;
    btn.setAttribute("aria-expanded", String(open));
    btn.replaceChildren(uiIcon("panel", 14), html("span", { class: "detail-btn-text" }, "해설"));
  }

  syncZoomPercent(scale: number, fitScale: number): void {
    const pct = Math.max(25, Math.min(800, Math.round((scale / Math.max(0.01, fitScale)) * 100)));
    this.zoomFitBtn.textContent = `${pct}%`;
  }

  showZoomHint(message: string | null): void {
    if (this.hintTimer) {
      clearTimeout(this.hintTimer);
      this.hintTimer = null;
    }
    if (!message) {
      this.zoomHintEl.hidden = true;
      this.zoomHintEl.textContent = "";
      return;
    }
    this.zoomHintEl.textContent = message;
    this.zoomHintEl.hidden = false;
    this.hintTimer = setTimeout(() => {
      this.zoomHintEl.hidden = true;
    }, 1500);
  }

  render(
    map: Map,
    options?: {
      crumbs?: Map[];
      parent?: { map: Map; nodeName?: string } | null;
      onCrumbClick?: (mapId: string) => void;
      onViewSwitch?: (mapId: string) => void;
    },
  ): void {
    const topicId = this.model.bundle.topic.id;
    const crumbs = options?.crumbs ?? this.model.crumbs(map.id);
    const parts: (HTMLAnchorElement | HTMLSpanElement)[] = [];
    crumbs.forEach((m, i) => {
      if (i > 0) parts.push(html("span", { class: "sep", "aria-hidden": "true" }, "›"));
      const current = i === crumbs.length - 1;
      const isMiddle = crumbs.length >= 4 && i > 0 && i < crumbs.length - 1;
      if (current) {
        parts.push(html("span", { class: "crumb-current", "aria-current": "page", title: m.title }, m.title));
      } else {
        const a = html(
          "a",
          {
            class: isMiddle ? "crumb-mid" : "crumb-link",
            href: `#/${topicId}/${m.id}`,
            title: m.title,
            onclick: options?.onCrumbClick
              ? (e: Event) => {
                  e.preventDefault();
                  options.onCrumbClick!(m.id);
                }
              : undefined,
          },
          m.title,
        );
        parts.push(a);
      }
    });
    this.crumb.replaceChildren(...parts);
    this.scope.textContent = this.model.layerName(map);

    const parent = options?.parent !== undefined ? options.parent : this.model.parentOf(map.id);
    if (parent) {
      this.upBtn.hidden = false;
      this.upBtn.replaceChildren(uiIcon("up", 13), html("span", {}, "상위"));
      this.upBtn.title = `${parent.map.title}로 돌아가기 (Backspace)`;
      this.upBtn.setAttribute("aria-label", `상위 지도(${parent.map.title})로 돌아가기`);
    } else {
      this.upBtn.hidden = true;
    }

    const pills = this.model.ladder(map.id).map((entry) => {
      const target = entry.map;
      return html(
        "button",
        {
          type: "button",
          class: "level-pill",
          "data-level": entry.level,
          "data-depth": String(entry.depth),
          "aria-current": entry.current ? "step" : undefined,
          disabled: !target,
          title: target ? `${entry.label} · ${target.title}` : `${entry.label} · 연결 지도 없음`,
          "aria-label": target ? `${entry.label} ${entry.name}: ${target.title}` : `${entry.label} ${entry.name} (연결 지도 없음)`,
          onclick: target && !entry.current ? () => this.go(target.id) : undefined,
        },
        entry.label,
      );
    });
    this.levelPills.replaceChildren(...pills);

    const views = map.relatedViews ?? [];
    if (views.length > 1) {
      const kindBadge: Record<string, string> = { graph: "구조", sequence: "시퀀스", state: "상태", anatomy: "해부도" };
      this.viewSwitch.replaceChildren(
        ...views.map((v) =>
          html(
            "button",
            {
              type: "button",
              class: "view-pill",
              "aria-current": v.mapId === map.id ? "page" : undefined,
              onclick: v.mapId === map.id ? undefined : () => (options?.onViewSwitch ? options.onViewSwitch(v.mapId) : this.go(v.mapId)),
            },
            html("span", { class: "view-pill-kind" }, kindBadge[v.kind] ?? v.kind),
            html("span", {}, v.label),
          ),
        ),
      );
      this.viewSwitch.hidden = false;
    } else {
      this.viewSwitch.hidden = true;
      this.viewSwitch.replaceChildren();
    }
  }

  renderMinimap(graph: Graph | null, camera: Camera | null): void {
    if (!graph || !camera) {
      this.minimapEl.hidden = true;
      this.minimapEl.replaceChildren();
      this.minimapVpRect = null;
      return;
    }
    const W = 148;
    const H = 92;
    const pad = 8;
    const scale = Math.min((W - pad * 2) / Math.max(1, graph.size.width), (H - pad * 2) / Math.max(1, graph.size.height));
    const ox = (W - graph.size.width * scale) / 2;
    const oy = (H - graph.size.height * scale) / 2;
    this.minimapScale = scale;
    this.minimapOffsetX = ox;
    this.minimapOffsetY = oy;

    const miniSvg = svg("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: "minimap-svg" });
    for (const n of graph.minimapNodes()) {
      miniSvg.append(
        svg("rect", {
          class: `mm-node mm-tone-${n.tone}`,
          x: ox + n.x * scale,
          y: oy + n.y * scale,
          width: Math.max(4, n.w * scale),
          height: Math.max(3, n.h * scale),
          rx: 2,
        }),
      );
    }
    const vp = svg("rect", { class: "mm-viewport", x: 0, y: 0, width: 10, height: 10, rx: 3 });
    miniSvg.append(vp);
    this.minimapVpRect = vp;

    miniSvg.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      const rect = miniSvg.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const wx = (mx - this.minimapOffsetX) / this.minimapScale;
      const wy = (my - this.minimapOffsetY) / this.minimapScale;
      camera.panToWorld(wx, wy);
    });

    this.minimapEl.replaceChildren(miniSvg);
    this.minimapEl.hidden = false;
    this.updateMinimapViewport(camera);
  }

  updateMinimapViewport(camera: Camera | null): void {
    if (!camera || !this.minimapVpRect) return;
    const r = camera.visibleWorldRect();
    const x = this.minimapOffsetX + r.x * this.minimapScale;
    const y = this.minimapOffsetY + r.y * this.minimapScale;
    const w = Math.max(10, r.w * this.minimapScale);
    const h = Math.max(8, r.h * this.minimapScale);
    this.minimapVpRect.setAttribute("x", String(Math.max(1, Math.min(147 - w, x))));
    this.minimapVpRect.setAttribute("y", String(Math.max(1, Math.min(91 - h, y))));
    this.minimapVpRect.setAttribute("width", String(Math.min(146, w)));
    this.minimapVpRect.setAttribute("height", String(Math.min(90, h)));
  }

  renderCasebar(map: Map, activeCaseId: string | null, onSelectCase: (caseId: string) => void): void {
    const cases = map.evidence;
    if (!cases?.length) {
      this.casebar.hidden = true;
      this.casebar.replaceChildren();
      this.renderedCaseKey = null;
      return;
    }
    const active = cases.find((c) => c.id === activeCaseId) ?? cases[0]!;
    const caseKey = `${this.model.bundle.topic.id}:${map.id}:${cases.map((c) => c.id).join(",")}`;
    if (this.renderedCaseKey === caseKey) {
      this.casebar.querySelectorAll<HTMLButtonElement>(".case-btn").forEach((btn) => {
        btn.setAttribute("aria-pressed", String(btn.dataset.caseId === active.id));
      });
      const existingStatus = this.casebar.querySelector<HTMLElement>(".status-strip");
      if (active.statusStrip) {
        if (existingStatus) {
          existingStatus.textContent = active.statusStrip;
        } else {
          this.casebar.append(html("span", { class: "status-strip", role: "status", "aria-live": "polite" }, active.statusStrip));
        }
      } else {
        existingStatus?.remove();
      }
      this.casebar.hidden = false;
      return;
    }

    this.renderedCaseKey = caseKey;
    const buttons = cases.map((c, i) =>
      html(
        "button",
        {
          type: "button",
          class: "case-btn",
          "data-case-id": c.id,
          "aria-pressed": String(c.id === active.id),
          onclick: () => onSelectCase(c.id),
        },
        `${String(i + 1).padStart(2, "0")} ${c.label.replace(/^\d{2}\s+/, "")}`,
      ),
    );
    const items: HTMLElement[] = [...buttons];
    if (active.statusStrip) {
      items.push(html("span", { class: "status-strip", role: "status", "aria-live": "polite" }, active.statusStrip));
    }
    this.casebar.replaceChildren(...items);
    this.casebar.hidden = false;
  }
}

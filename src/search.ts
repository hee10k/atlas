import { html } from "./dom.ts";
import type { Model } from "./model.ts";

export class Search {
  readonly root: HTMLElement;
  private model: Model;
  private readonly onPick: (mapId: string, nodeId?: string) => void;
  private readonly onClose?: () => void;
  private readonly input: HTMLInputElement;
  private readonly results: HTMLElement;

  constructor(model: Model, onPick: (mapId: string, nodeId?: string) => void, onClose?: () => void) {
    this.model = model;
    this.onPick = onPick;
    this.onClose = onClose;
    this.root = document.getElementById("search")!;
    this.input = document.getElementById("search-input") as HTMLInputElement;
    this.results = document.getElementById("search-results")!;
    this.root.addEventListener("click", (e) => {
      if (e.target === this.root) this.close();
    });
    this.input.addEventListener("input", () => this.run());
    this.input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        this.close();
        this.onClose?.();
      }
      if (e.key === "Enter") {
        const first = this.results.querySelector<HTMLButtonElement>("button");
        if (first) first.click();
      }
    });
  }

  setModel(model: Model): void {
    this.model = model;
    this.input.value = "";
    this.results.replaceChildren();
    this.close();
  }

  isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.root.hidden = false;
    this.input.value = "";
    this.run();
    this.input.focus();
  }

  close(): void {
    this.root.hidden = true;
  }

  private run(): void {
    const q = this.input.value.trim().toLowerCase();
    this.results.replaceChildren();
    if (!q) {
      // 빈 검색어일 때 주요 진입 지도를 바로 제안해 탐색 마찰을 없앤다.
      const quickMaps = this.model.ordered().slice(0, 6);
      this.results.append(
        html("p", { class: "search-section-label" }, "빠른 이동 · 대표 지도"),
        ...quickMaps.map((m) =>
          html(
            "button",
            {
              type: "button",
              onclick: () => {
                this.close();
                this.onPick(m.id);
              },
            },
            html("span", { class: "search-hit-title" }, m.title),
            html("small", {}, `${m.id} · ${this.model.levelName(m.level)}`),
          ),
        ),
      );
      return;
    }

    const { nodes } = this.model.bundle.elements;
    const nodeHits = Object.entries(nodes)
      .filter(([, info]) => info.name.toLowerCase().includes(q) || info.summary.toLowerCase().includes(q))
      .filter(([id]) => this.model.findNode(id) !== null)
      .sort(([, a], [, b]) => {
        const aExact = a.name.toLowerCase() === q ? 0 : a.name.toLowerCase().startsWith(q) ? 1 : 2;
        const bExact = b.name.toLowerCase() === q ? 0 : b.name.toLowerCase().startsWith(q) ? 1 : 2;
        return aExact - bExact;
      })
      .slice(0, 10);

    const mapHits = this.model
      .ordered()
      .filter((m) => m.title.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) || m.summary.toLowerCase().includes(q))
      .slice(0, 5);

    if (mapHits.length === 0 && nodeHits.length === 0) {
      this.results.append(html("p", { class: "meta" }, "일치하는 지도나 개념이 없습니다."));
      return;
    }

    if (nodeHits.length > 0) {
      this.results.append(
        html("p", { class: "search-section-label" }, "아키텍처 개념"),
        ...nodeHits.map(([id, info]) => {
          const mapId = this.model.findNode(id)!;
          return html(
            "button",
            {
              type: "button",
              "data-hit-kind": "node",
              onclick: () => {
                this.close();
                this.onPick(mapId, id);
              },
            },
            html("span", { class: "search-hit-title" }, info.name),
            html("small", {}, `${this.model.map(mapId).title} · ${info.summary}`),
          );
        }),
      );
    }

    if (mapHits.length > 0) {
      this.results.append(
        html("p", { class: "search-section-label" }, "C4 지도"),
        ...mapHits.map((m) =>
          html(
            "button",
            {
              type: "button",
              "data-hit-kind": "map",
              onclick: () => {
                this.close();
                this.onPick(m.id);
              },
            },
            html("span", { class: "search-hit-title" }, m.title),
            html("small", {}, `${m.id} · ${m.summary}`),
          ),
        ),
      );
    }
  }
}

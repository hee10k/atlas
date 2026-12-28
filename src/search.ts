import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import type { SearchIndex } from "./search-index.ts";
import type { Selection } from "./types.ts";

interface SearchHit {
  kind: "node" | "state" | "anatomy" | "map" | "glossary";
  badge: string;
  title: string;
  subtitle: string;
  mapId: string;
  selection: Selection | null;
}

function firstMatches<T extends { fields: string[] }>(entries: T[], query: string, limit: number): T[] {
  const hits: T[] = [];
  for (const entry of entries) {
    if (entry.fields.some((field) => field.includes(query))) hits.push(entry);
    if (hits.length === limit) break;
  }
  return hits;
}

export class Search {
  readonly root: HTMLElement;
  private model: Model;
  private readonly onPick: (mapId: string, selection?: Selection | null) => void;
  private readonly onClose?: () => void;
  private readonly loadSearch: () => Promise<SearchIndex>;
  private index?: SearchIndex;
  private loading = false;
  private readonly input: HTMLInputElement;
  private readonly results: HTMLElement;
  private activeIdx = -1;

  constructor(
    model: Model,
    onPick: (mapId: string, selection?: Selection | null) => void,
    onClose: (() => void) | undefined,
    loadSearch: () => Promise<SearchIndex>,
  ) {
    this.model = model;
    this.onPick = onPick;
    this.onClose = onClose;
    this.loadSearch = loadSearch;
    this.root = document.getElementById("search")!;
    this.input = document.getElementById("search-input") as HTMLInputElement;
    this.results = document.getElementById("search-results")!;
    this.root.addEventListener("click", (e) => {
      if (e.target === this.root) this.close();
    });
    this.input.addEventListener("input", () => this.run());
    this.input.addEventListener("keydown", (e) => {
      if (e.isComposing || !this.isOpen()) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        this.close();
        this.onClose?.();
        return;
      }
      const buttons = Array.from(this.results.querySelectorAll<HTMLButtonElement>("button"));
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!buttons.length) return;
        this.setActive(buttons, (this.activeIdx + 1) % buttons.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!buttons.length) return;
        this.setActive(buttons, this.activeIdx <= 0 ? buttons.length - 1 : this.activeIdx - 1);
      } else if (e.key === "Enter") {
        const target = buttons[this.activeIdx] ?? buttons[0];
        if (target) {
          e.preventDefault();
          target.click();
        }
      }
    });
  }

  private setActive(buttons: HTMLButtonElement[], idx: number): void {
    this.activeIdx = idx;
    buttons.forEach((btn, i) => {
      const on = i === idx;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
      if (on) btn.scrollIntoView({ block: "nearest" });
    });
  }

  setModel(model: Model): void {
    this.model = model;
    this.input.value = "";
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
    this.results.replaceChildren();
    this.activeIdx = -1;
  }

  private renderGroup(label: string, hits: SearchHit[]): void {
    if (!hits.length) return;
    this.results.append(
      html("p", { class: "search-section-label" }, label),
      ...hits.map((h) =>
        html(
          "button",
          {
            type: "button",
            class: "search-hit",
            "data-hit-kind": h.kind,
            "aria-selected": "false",
            onclick: (event) => {
              if (!this.isOpen() || !this.results.contains(event.currentTarget as Node)) return;
              this.close();
              this.onPick(h.mapId, h.selection);
            },
          },
          html(
            "span",
            { class: "search-hit-row" },
            html("span", { class: `search-hit-badge kind-${h.kind}` }, h.badge),
            html("span", { class: "search-hit-title" }, h.title),
          ),
          html("small", {}, h.subtitle),
        ),
      ),
    );
  }

  private async fetchIndex(): Promise<void> {
    this.loading = true;
    try {
      this.index = await this.loadSearch();
    } catch {
      if (!this.isOpen() || !this.input.value.trim()) return;
      this.results.replaceChildren(
        html("p", { class: "meta", role: "alert" }, "검색 데이터를 불러오지 못했습니다."),
        html("button", {
          type: "button",
          onclick: () => {
            this.input.focus();
            this.run();
          },
        }, "다시 시도"),
      );
      return;
    } finally {
      this.loading = false;
    }
    // 기다리는 동안 검색어나 주제가 바뀌었을 수 있으므로 현재 입력을 다시 읽는다.
    if (this.isOpen() && this.input.value.trim()) this.run();
  }

  private run(): void {
    if (!this.isOpen()) return;
    const q = this.input.value.trim().toLowerCase();
    this.results.replaceChildren();
    this.activeIdx = -1;

    if (!q) {
      const quickMaps: SearchHit[] = this.model.ordered().slice(0, 6).map((m) => ({
        kind: "map",
        badge: this.model.layerCode(m),
        title: m.title,
        subtitle: `${m.id} · ${this.model.layerName(m)}`,
        mapId: m.id,
        selection: null,
      }));
      this.renderGroup("빠른 이동 · 대표 지도", quickMaps);
      return;
    }

    if (!this.index) {
      this.results.append(html("p", { class: "meta", role: "status" }, "검색 데이터를 불러오는 중입니다."));
      if (!this.loading) void this.fetchIndex();
      return;
    }

    const { topic, elements } = this.model.bundle;
    const index = this.index[topic.id];
    const rank = (name: string) => name === q ? 0 : name.startsWith(q) ? 1 : 2;
    const nodeHits: SearchHit[] = index.nodes
      .filter(({ fields }) => fields.some((field) => field.includes(q)))
      .sort((a, b) => rank(a.fields[0]) - rank(b.fields[0]))
      .slice(0, 8)
      .map(({ id, mapId }) => {
        const info = elements.nodes[id];
        return {
          kind: "node",
          badge: info.kind,
          title: info.name,
          subtitle: `${this.model.map(mapId).title} · ${info.summary}`,
          mapId,
          selection: { type: "node", id },
        };
      });

    const detailHits: SearchHit[] = firstMatches(index.details, q, 6).map(({ kind, id, title, subtitle, mapId }) => ({
      kind,
      badge: kind === "state" ? "상태" : "해부",
      title,
      subtitle,
      mapId,
      selection: { type: kind, id },
    }));

    const mapHits: SearchHit[] = firstMatches(index.maps, q, 5).map(({ mapId }) => {
      const map = this.model.map(mapId);
      return {
        kind: "map",
        badge: this.model.layerCode(map),
        title: map.title,
        subtitle: `${mapId} · ${map.summary}`,
        mapId,
        selection: null,
      };
    });

    const glossaryHits: SearchHit[] = firstMatches(index.glossary, q, 4).map(({ term, mapId }) => ({
      kind: "glossary",
      badge: "용어",
      title: term,
      subtitle: `${topic.glossary[term]} (${this.model.map(mapId).title})`,
      mapId,
      selection: null,
    }));

    if (!nodeHits.length && !detailHits.length && !mapHits.length && !glossaryHits.length) {
      this.results.append(html("p", { class: "meta" }, "일치하는 지도, 개념, 상태, 용어가 없습니다."));
      return;
    }

    this.renderGroup("아키텍처 개념", nodeHits);
    this.renderGroup("상태 · 구조 해부 항목", detailHits);
    this.renderGroup("아키텍처 지도", mapHits);
    this.renderGroup("용어 사전", glossaryHits);

    const buttons = Array.from(this.results.querySelectorAll<HTMLButtonElement>("button.search-hit"));
    if (buttons.length) this.setActive(buttons, 0);
  }
}

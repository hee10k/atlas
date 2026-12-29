import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import type { SearchIndex } from "./search-index.ts";
import type { Selection } from "./types.ts";

export interface SearchTarget {
  topicId?: string;
  mapId: string;
  selection?: Selection | null;
  book?: { chapterId: string; sectionId: string };
}

interface SearchHit {
  kind: "node" | "state" | "anatomy" | "map" | "section" | "glossary" | "topic";
  badge: string;
  title: string;
  subtitle: string;
  target: SearchTarget;
}

export function normSearch(s: string): string {
  return s.toLowerCase().replace(/[\s\-_./·()]+/g, "");
}

function matchesAny(fields: string[], raw: string, norm: string): boolean {
  return fields.some((f) => f.includes(raw) || normSearch(f).includes(norm));
}

function firstMatches<T extends { fields: string[] }>(entries: T[], raw: string, norm: string, limit: number): T[] {
  const hits: T[] = [];
  for (const entry of entries) {
    if (matchesAny(entry.fields, raw, norm)) hits.push(entry);
    if (hits.length === limit) break;
  }
  return hits;
}

export class Search {
  readonly root: HTMLElement;
  private model: Model;
  private readonly onPick: (target: SearchTarget) => void;
  private readonly onClose?: () => void;
  private readonly loadSearch: () => Promise<SearchIndex>;
  private index?: SearchIndex;
  private loading = false;
  private readonly input: HTMLInputElement;
  private readonly results: HTMLElement;
  private activeIdx = -1;

  constructor(
    model: Model,
    onPick: (target: SearchTarget) => void,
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
              this.onPick(h.target);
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
        subtitle: this.model.layerName(m),
        target: { mapId: m.id, selection: null },
      }));
      this.renderGroup("빠른 이동 · 대표 지도", quickMaps);
      return;
    }

    if (!this.index) {
      this.results.append(html("p", { class: "meta", role: "status" }, "검색 데이터를 불러오는 중입니다."));
      if (!this.loading) void this.fetchIndex();
      return;
    }

    const norm = normSearch(q);
    const { topic } = this.model.bundle;
    const index = this.index[topic.id];
    const rank = (name: string) => {
      const nn = normSearch(name);
      return nn === norm ? 0 : nn.startsWith(norm) ? 1 : 2;
    };

    const nodeHits: SearchHit[] = index.nodes
      .filter(({ fields }) => matchesAny(fields, q, norm))
      .sort((a, b) => rank(a.fields[0]) - rank(b.fields[0]))
      .slice(0, 7)
      .map((n) => ({
        kind: "node",
        badge: n.badge,
        title: n.title,
        subtitle: n.subtitle,
        target: { mapId: n.mapId, selection: { type: "node", id: n.id } },
      }));

    const detailHits: SearchHit[] = firstMatches(index.details, q, norm, 5).map(({ kind, id, title, subtitle, mapId }) => ({
      kind,
      badge: kind === "state" ? "상태" : "해부",
      title,
      subtitle,
      target: { mapId, selection: { type: kind, id } },
    }));

    const mapHits: SearchHit[] = firstMatches(index.maps, q, norm, 5).map((m) => ({
      kind: "map",
      badge: m.badge,
      title: m.title,
      subtitle: m.subtitle,
      target: { mapId: m.mapId, selection: null },
    }));

    const sectionHits: SearchHit[] = firstMatches(index.sections ?? [], q, norm, 5).map((s) => ({
      kind: "section",
      badge: "책 읽기",
      title: s.title,
      subtitle: s.subtitle,
      target: { mapId: s.mapId, book: { chapterId: s.chapterId, sectionId: s.sectionId } },
    }));

    const glossaryHits: SearchHit[] = firstMatches(index.glossary, q, norm, 4).map(({ term, mapId, subtitle }) => ({
      kind: "glossary",
      badge: "용어",
      title: term,
      subtitle,
      target: { mapId, selection: null },
    }));

    const otherHits: SearchHit[] = [];
    for (const [tid, tIdx] of Object.entries(this.index)) {
      if (tid === topic.id || otherHits.length >= 6) continue;
      const badge = tIdx.topicTitle.split("·")[0]!.trim();
      const pushHits = (list: { mapId: string; title: string; subtitle: string; fields: string[] }[], makeTarget: (item: any) => SearchTarget) => {
        for (const it of list) {
          if (otherHits.length >= 6) break;
          if (matchesAny(it.fields, q, norm)) {
            otherHits.push({ kind: "topic", badge, title: it.title, subtitle: it.subtitle, target: makeTarget(it) });
          }
        }
      };
      pushHits(tIdx.nodes, (n) => ({ topicId: tid, mapId: n.mapId, selection: { type: "node", id: n.id } }));
      pushHits(tIdx.maps, (m) => ({ topicId: tid, mapId: m.mapId, selection: null }));
      pushHits(tIdx.sections ?? [], (s) => ({ topicId: tid, mapId: s.mapId, book: { chapterId: s.chapterId, sectionId: s.sectionId } }));
    }

    if (!nodeHits.length && !detailHits.length && !mapHits.length && !sectionHits.length && !glossaryHits.length && !otherHits.length) {
      this.results.append(html("p", { class: "meta" }, "일치하는 지도, 개념, 상태, 책 읽기 절, 용어가 없습니다."));
      return;
    }

    this.renderGroup("아키텍처 개념", nodeHits);
    this.renderGroup("상태 · 구조 해부 항목", detailHits);
    this.renderGroup("아키텍처 지도", mapHits);
    this.renderGroup("책 읽기 절", sectionHits);
    this.renderGroup("용어 사전", glossaryHits);
    this.renderGroup("다른 주제에서 찾기", otherHits);

    const buttons = Array.from(this.results.querySelectorAll<HTMLButtonElement>("button.search-hit"));
    if (buttons.length) this.setActive(buttons, 0);
  }
}

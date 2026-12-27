import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import type { Selection } from "./types.ts";

interface SearchHit {
  kind: "node" | "state" | "anatomy" | "map" | "glossary";
  badge: string;
  title: string;
  subtitle: string;
  mapId: string;
  selection: Selection | null;
}

export class Search {
  readonly root: HTMLElement;
  private model: Model;
  private readonly onPick: (mapId: string, selection?: Selection | null) => void;
  private readonly onClose?: () => void;
  private readonly input: HTMLInputElement;
  private readonly results: HTMLElement;
  private activeIdx = -1;

  constructor(model: Model, onPick: (mapId: string, selection?: Selection | null) => void, onClose?: () => void) {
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
        return;
      }
      const buttons = Array.from(this.results.querySelectorAll<HTMLButtonElement>("button.search-hit"));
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
    this.results.replaceChildren();
    this.activeIdx = -1;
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
            onclick: () => {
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

  private run(): void {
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

    const { nodes } = this.model.bundle.elements;
    const nodeHits: SearchHit[] = Object.entries(nodes)
      .filter(([, info]) =>
        info.name.toLowerCase().includes(q) ||
        info.summary.toLowerCase().includes(q) ||
        (info.roleLine?.toLowerCase().includes(q) ?? false),
      )
      .filter(([id]) => this.model.findNode(id) !== null)
      .sort(([, a], [, b]) => {
        const aExact = a.name.toLowerCase() === q ? 0 : a.name.toLowerCase().startsWith(q) ? 1 : 2;
        const bExact = b.name.toLowerCase() === q ? 0 : b.name.toLowerCase().startsWith(q) ? 1 : 2;
        return aExact - bExact;
      })
      .slice(0, 8)
      .map(([id, info]) => {
        const mapId = this.model.findNode(id)!;
        return {
          kind: "node",
          badge: info.kind,
          title: info.name,
          subtitle: `${this.model.map(mapId).title} · ${info.summary}`,
          mapId,
          selection: { type: "node", id },
        };
      });

    const detailHits: SearchHit[] = [];
    for (const m of this.model.ordered()) {
      if (m.diagram.kind === "state") {
        for (const st of m.diagram.states) {
          if (
            st.label.toLowerCase().includes(q) ||
            (st.sublabel?.toLowerCase().includes(q) ?? false) ||
            st.summary.toLowerCase().includes(q)
          ) {
            detailHits.push({
              kind: "state",
              badge: "상태",
              title: st.label,
              subtitle: `${m.title} · ${st.summary}`,
              mapId: m.id,
              selection: { type: "state", id: st.id },
            });
          }
        }
      } else if (m.diagram.kind === "anatomy") {
        for (const grp of m.diagram.groups) {
          for (const item of grp.items) {
            if (
              item.label.toLowerCase().includes(q) ||
              (item.badge?.toLowerCase().includes(q) ?? false) ||
              item.summary.toLowerCase().includes(q)
            ) {
              detailHits.push({
                kind: "anatomy",
                badge: "해부",
                title: item.label,
                subtitle: `${m.title} (${grp.title}) · ${item.summary}`,
                mapId: m.id,
                selection: { type: "anatomy", id: item.id },
              });
            }
          }
        }
      }
    }

    const mapHits: SearchHit[] = this.model
      .ordered()
      .filter((m) =>
        m.title.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.summary.toLowerCase().includes(q),
      )
      .slice(0, 5)
      .map((m) => ({
        kind: "map",
        badge: this.model.layerCode(m),
        title: m.title,
        subtitle: `${m.id} · ${m.summary}`,
        mapId: m.id,
        selection: null,
      }));

    const glossaryHits: SearchHit[] = Object.entries(this.model.bundle.topic.glossary)
      .filter(([term, def]) => term.toLowerCase().includes(q) || def.toLowerCase().includes(q))
      .slice(0, 4)
      .map(([term, def]) => {
        const matchedMap =
          this.model.ordered().find((m) => m.summary.includes(term) || (m.detail ?? "").includes(term) || m.title.includes(term)) ??
          this.model.map(this.model.bundle.topic.root);
        return {
          kind: "glossary",
          badge: "용어",
          title: term,
          subtitle: `${def} (${matchedMap.title})`,
          mapId: matchedMap.id,
          selection: null,
        };
      });

    if (!nodeHits.length && !detailHits.length && !mapHits.length && !glossaryHits.length) {
      this.results.append(html("p", { class: "meta" }, "일치하는 지도, 개념, 상태, 용어가 없습니다."));
      return;
    }

    this.renderGroup("아키텍처 개념", nodeHits);
    this.renderGroup("상태 · 구조 해부 항목", detailHits.slice(0, 6));
    this.renderGroup("아키텍처 지도", mapHits);
    this.renderGroup("용어 사전", glossaryHits);

    const buttons = Array.from(this.results.querySelectorAll<HTMLButtonElement>("button.search-hit"));
    if (buttons.length) this.setActive(buttons, 0);
  }
}

import { html } from "./dom.ts";
import type { Model } from "./model.ts";

export class Search {
  readonly root: HTMLElement;
  private model: Model;
  private readonly onPick: (mapId: string, nodeId: string) => void;
  private readonly input: HTMLInputElement;
  private readonly results: HTMLElement;

  constructor(model: Model, onPick: (mapId: string, nodeId: string) => void) {
    this.model = model;
    this.onPick = onPick;
    this.root = document.getElementById("search")!;
    this.input = document.getElementById("search-input") as HTMLInputElement;
    this.results = document.getElementById("search-results")!;
    this.root.addEventListener("click", (e) => {
      if (e.target === this.root) this.close();
    });
    this.input.addEventListener("input", () => this.run());
    this.input.addEventListener("keydown", (e) => {
      // 한글 등의 조합 입력 중에 눌린 Enter는 글자를 확정하는 것이므로 검색으로 취급하지 않는다.
      if (e.isComposing) return;
      if (e.key === "Escape") this.close();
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

  open(): void {
    this.root.hidden = false;
    this.input.value = "";
    this.results.replaceChildren();
    this.input.focus();
  }

  close(): void {
    this.root.hidden = true;
  }

  private run(): void {
    const q = this.input.value.trim().toLowerCase();
    this.results.replaceChildren();
    if (!q) return;
    const { nodes } = this.model.bundle.elements;
    const hits = Object.entries(nodes)
      .filter(([, info]) => info.name.toLowerCase().includes(q) || info.summary.toLowerCase().includes(q))
      .filter(([id]) => this.model.findNode(id) !== null)
      .slice(0, 12);
    if (hits.length === 0) {
      this.results.append(html("p", { class: "meta" }, "결과가 없다"));
      return;
    }
    for (const [id, info] of hits) {
      const mapId = this.model.findNode(id)!;
      this.results.append(
        html("button", { onclick: () => { this.close(); this.onPick(mapId, id); } },
          info.name,
                          html("small", {}, ` ${this.model.map(mapId).title} · ${info.summary}`),
        ),
      );
    }
  }
}

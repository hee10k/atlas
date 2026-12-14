import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import { mapKey, store } from "./store.ts";
import type { Map } from "./types.ts";

export class Toc {
  readonly el: HTMLElement;

  private readonly model: Model;
  private readonly onMark: (mapId: string) => void;

  constructor(model: Model, onMark: (mapId: string) => void) {
    this.model = model;
    this.onMark = onMark;
    this.el = document.getElementById("toc")!;
  }

  render(currentMapId: string): void {
    const topicId = this.model.bundle.topic.id;
    this.el.replaceChildren(
      html("h2", {}, "학습 순서"),
      html("ul", {}, ...this.model.ordered().map((m) => this.item(m, topicId, currentMapId))),
    );
  }

  open(): void {
    this.el.hidden = false;
    document.getElementById("menu")!.setAttribute("aria-expanded", "true");
  }

  close(): void {
    this.el.hidden = true;
    document.getElementById("menu")!.setAttribute("aria-expanded", "false");
  }

  toggle(): void {
    if (this.el.hidden) this.open();
    else this.close();
  }

  private item(map: Map, topicId: string, currentMapId: string): HTMLLIElement {
    const key = mapKey(topicId, map.id);
    const current = map.id === currentMapId;
    const a = html("a", { href: `#/${topicId}/${map.id}` }, map.title);
    if (current) a.setAttribute("aria-current", "page");
    return html("li", {},
      html("span", { class: current ? "state" : undefined, "aria-label": "현재 지도" }, current ? "●" : store.isRead(key) ? "✓" : ""),
      a,
      html("button", { class: "toggle", "aria-label": "북마크", onclick: () => this.onMark(map.id) }, store.isMarked(key) ? "★" : "☆"),
    );
  }
}

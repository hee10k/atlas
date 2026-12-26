import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import { mapKey, store } from "./store.ts";
import type { Map } from "./types.ts";

export class Toc {
  readonly el: HTMLElement;

  private model: Model;
  private readonly onMark: (mapId: string) => void;

  constructor(model: Model, onMark: (mapId: string) => void) {
    this.model = model;
    this.onMark = onMark;
    this.el = document.getElementById("toc")!;
  }

  setModel(model: Model): void {
    this.model = model;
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
    const read = store.isRead(key);
    const marked = store.isMarked(key);
    // 현재 지도는 링크가 아니다. 읽음 표시는 상태를 글로 알려 준다.
    const state = current
      ? html("span", { class: "state", "aria-label": "현재 지도" }, "●")
      : read
        ? html("span", { class: "state", "aria-label": "읽음" }, "✓")
        : html("span", { class: "state", "aria-hidden": "true" }, "");
    const label = current
      ? html("span", { "aria-current": "page" }, map.title)
      : html("a", { href: `#/${topicId}/${map.id}` }, map.title);
    return html("li", {},
      state,
      label,
      html("button", { class: "toggle", "aria-label": "북마크", "aria-pressed": marked, onclick: () => this.onMark(map.id) }, marked ? "★" : "☆"),
    );
  }
}

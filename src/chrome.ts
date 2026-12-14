import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import type { Map } from "./types.ts";

export class Chrome {
  private readonly crumb = document.getElementById("crumb")!;
  private readonly scope = document.getElementById("scope")!;
  private readonly order = document.getElementById("order")!;
  private readonly prev = document.getElementById("prev") as HTMLButtonElement;
  private readonly next = document.getElementById("next") as HTMLButtonElement;

  private readonly model: Model;
  private readonly go: (mapId: string) => void;

  constructor(model: Model, go: (mapId: string) => void) {
    this.model = model;
    this.go = go;
  }

  render(map: Map): void {
    const topicId = this.model.bundle.topic.id;
    const crumbs = this.model.crumbs(map.id);
    // 현재 지도는 링크가 아니다. 그 앞 단계만 눌러서 이동할 수 있다.
    const step = (m: Map, current: boolean): HTMLAnchorElement | HTMLSpanElement =>
      current ? html("span", { "aria-current": "page" }, m.title) : html("a", { href: `#/${topicId}/${m.id}` }, m.title);
    const parts: (HTMLAnchorElement | HTMLSpanElement)[] = [];
    crumbs.forEach((m, i) => {
      if (i > 0) parts.push(html("span", { class: "sep" }, "›"));
      parts.push(step(m, i === crumbs.length - 1));
    });
    this.crumb.replaceChildren(...parts);
    this.scope.textContent = this.model.levelName(map.level);

    const list = this.model.ordered();
    const index = list.findIndex((m) => m.id === map.id);
    this.order.textContent = `${index + 1} / ${list.length}`;
    this.prev.disabled = index <= 0;
    this.next.disabled = index >= list.length - 1;
    this.prev.onclick = () => this.go(list[index - 1]!.id);
    this.next.onclick = () => this.go(list[index + 1]!.id);
  }
}

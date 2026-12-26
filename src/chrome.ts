import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import type { Map, TopicBundle, ViewMode } from "./types.ts";

export class Chrome {
  private readonly crumb = document.getElementById("crumb")!;
  private readonly scope = document.getElementById("scope")!;
  private readonly levelPills = document.getElementById("level-pills")!;
  private readonly mapQuestion = document.getElementById("map-question")!;
  private readonly topicSelect = document.getElementById("topic-select") as HTMLSelectElement;
  private readonly modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("#mode-switch button[data-mode]"));
  private readonly casebar = document.getElementById("casebar")!;
  private readonly order = document.getElementById("order")!;
  private readonly prev = document.getElementById("prev") as HTMLButtonElement;
  private readonly next = document.getElementById("next") as HTMLButtonElement;

  private model: Model;
  private readonly go: (mapId: string) => void;
  private renderedCaseKey: string | null = null;

  constructor(model: Model, go: (mapId: string) => void) {
    this.model = model;
    this.go = go;
  }

  setModel(model: Model): void {
    this.model = model;
    this.renderedCaseKey = null;
  }

  renderTopics(topics: TopicBundle[], activeTopicId: string, onSelect: (topicId: string) => void): void {
    if (topics.length <= 1) {
      this.topicSelect.hidden = true;
      this.topicSelect.replaceChildren();
      this.topicSelect.onchange = null;
      return;
    }
    this.topicSelect.replaceChildren(
      ...topics.map((t) => html("option", { value: t.topic.id, selected: t.topic.id === activeTopicId }, t.topic.title)),
    );
    this.topicSelect.value = activeTopicId;
    this.topicSelect.hidden = false;
    this.topicSelect.onchange = () => onSelect(this.topicSelect.value);
  }

  syncTopic(activeTopicId: string): void {
    if (!this.topicSelect.hidden && this.topicSelect.value !== activeTopicId) {
      this.topicSelect.value = activeTopicId;
    }
  }

  syncMode(mode: ViewMode): void {
    for (const btn of this.modeButtons) {
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode));
    }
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

    const pills = this.model.ladder(map.id).map((entry) => {
      const target = entry.map;
      const levelText = this.model.levelName(entry.level);
      const attrs = {
        type: "button" as const,
        class: "level-pill",
        "data-level": entry.level,
        "aria-current": entry.current ? "step" : undefined,
        disabled: !target,
        title: target ? `${entry.label} · ${target.title}` : `${entry.label} · 연결 지도 없음`,
        "aria-label": target ? `${entry.label} ${levelText}: ${target.title}` : `${entry.label} ${levelText} (연결 지도 없음)`,
        onclick: target && !entry.current ? () => this.go(target.id) : undefined,
      };
      return html("button", attrs, entry.label);
    });
    this.levelPills.replaceChildren(...pills);

    if (map.question) {
      this.mapQuestion.textContent = map.question;
      this.mapQuestion.title = map.question;
      this.mapQuestion.hidden = false;
    } else {
      this.mapQuestion.textContent = "";
      this.mapQuestion.removeAttribute("title");
      this.mapQuestion.hidden = true;
    }

    const list = this.model.ordered();
    const index = list.findIndex((m) => m.id === map.id);
    this.order.textContent = `${index + 1} / ${list.length}`;
    this.prev.disabled = index <= 0;
    this.next.disabled = index >= list.length - 1;
    this.prev.onclick = () => this.go(list[index - 1]!.id);
    this.next.onclick = () => this.go(list[index + 1]!.id);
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
    // 같은 지도의 사례 목록이면 기존 버튼을 유지해 키보드 포커스와 스크롤 위치를 보존한다.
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
        `${String(i + 1).padStart(2, "0")} ${c.label}`,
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

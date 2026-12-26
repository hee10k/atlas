import { html } from "./dom.ts";
import type { BookChapter, BookSection } from "./types.ts";

export interface BookReaderOptions {
  sidebarEl: HTMLElement;
  rowEl: HTMLElement;
  returnBtn: HTMLButtonElement;
  topicTitle: string;
  onSectionChange: (section: BookSection, chapter: BookChapter, reason: "scroll" | "click" | "return") => void;
  onBackToMap: () => void;
}

export interface ActiveBookEntry {
  chapter: BookChapter;
  section: BookSection;
}

/** 책 읽기 모드를 관리한다. 스크롤 중인 절에 맞춰 좌측 지도를 동기화하고 자유 탐색 뒤 본문 복귀를 제공한다. */
export class BookReader {
  private readonly sidebarEl: HTMLElement;
  private readonly rowEl: HTMLElement;
  private readonly returnBtn: HTMLButtonElement;
  private topicTitle: string;
  private readonly onSectionChange: BookReaderOptions["onSectionChange"];
  private readonly onBackToMap: () => void;

  private active = false;
  private exploring = false;
  private pane: HTMLElement | null = null;
  private observer: IntersectionObserver | null = null;
  private onScrollHandler: (() => void) | null = null;
  private saved: ActiveBookEntry | null = null;
  private suppressObserverUntil = 0;

  constructor(options: BookReaderOptions) {
    this.sidebarEl = options.sidebarEl;
    this.rowEl = options.rowEl;
    this.returnBtn = options.returnBtn;
    this.topicTitle = options.topicTitle;
    this.onSectionChange = options.onSectionChange;
    this.onBackToMap = options.onBackToMap;
    this.returnBtn.addEventListener("click", () => this.returnToBook());
  }

  setTopic(topicTitle: string): void {
    this.deactivate();
    this.topicTitle = topicTitle;
    this.saved = null;
  }

  isActive(): boolean {
    return this.active;
  }

  isExploring(): boolean {
    return this.exploring;
  }

  currentEntry(): ActiveBookEntry | null {
    return this.saved;
  }

  activate(
    chapters: BookChapter[],
    initial?: { mapId?: string; chapterId?: string; sectionId?: string },
  ): ActiveBookEntry | null {
    this.teardownListeners();
    this.active = true;
    this.exploring = false;
    this.returnBtn.hidden = true;
    this.rowEl.classList.add("mode-book");
    this.sidebarEl.classList.add("book-active");

    if (!chapters.length) {
      this.saved = null;
      this.pane = html(
        "div",
        { id: "book-pane", class: "book-empty" },
        html("p", { class: "meta" }, "책 읽기 모드"),
        html("h1", {}, "등록된 본문이 없습니다"),
        html("p", {}, "이 주제에는 아직 책 읽기 챕터가 준비되지 않았습니다."),
        html("p", {}, html("button", { type: "button", class: "primary", onclick: () => this.onBackToMap() }, "지도로 돌아가기")),
      );
      this.sidebarEl.replaceChildren(this.pane);
      return null;
    }

    const entries = this.flattenEntries(chapters);
    const chosen = this.resolveInitial(entries, initial);
    this.saved = chosen;

    const nav = html(
      "nav",
      { class: "book-chapters", "aria-label": "장 이동" },
      ...chapters.map((ch) =>
        html(
          "button",
          {
            type: "button",
            class: "case-btn",
            "data-jump-chapter": ch.id,
            onclick: () => {
              const first = ch.sections[0];
              if (!first) return;
              this.jumpToSection(ch, first);
            },
          },
          ch.part,
        ),
      ),
    );

    const header = html(
      "div",
      { class: "book-header" },
      html(
        "div",
        { class: "book-header-top" },
        html("span", { class: "meta" }, "책 읽기 모드"),
        html("button", { type: "button", class: "book-back", onclick: () => this.onBackToMap() }, "지도 보기"),
      ),
      html("h1", {}, `${this.topicTitle} 아틀라스 해설서`),
      html("p", { class: "book-intro" }, "절을 스크롤하거나 누르면 왼쪽 지도와 관찰 사례가 따라 움직입니다."),
      nav,
    );

    const chapterEls = chapters.map((chapter) =>
      html(
        "article",
        { class: "book-chapter", "data-chapter": chapter.id },
        html("p", { class: "book-part" }, chapter.part),
        html("h2", {}, chapter.title),
        html("p", { class: "book-question" }, chapter.question),
        ...chapter.sections.map((section) => {
          const secEl = html(
            "section",
            {
              class: "book-sec",
              "data-chapter": chapter.id,
              "data-section": section.id,
              "data-map": section.mapId,
              "data-focus": section.focusNode ?? "",
              "data-case": section.caseId ?? "",
            },
            html(
              "button",
              {
                type: "button",
                class: "book-sec-btn",
                "aria-current": "false",
                onclick: () => this.jumpToSection(chapter, section),
              },
              html("span", { class: "book-sec-meta" }, section.caseId ? `${section.mapId} · 사례` : section.mapId),
              html("span", { class: "book-sec-title" }, section.title),
            ),
            html("p", { class: "book-sec-body" }, section.body),
          );
          if (section.callout) {
            secEl.append(
              html(
                "div",
                { class: "callout-next" },
                html("strong", {}, "핵심 정리"),
                html("p", {}, section.callout),
              ),
            );
          }
          return secEl;
        }),
      ),
    );

    this.pane = html("div", { id: "book-pane", tabindex: "0", "aria-label": "책 읽기 본문" }, header, ...chapterEls);
    this.sidebarEl.replaceChildren(this.pane);
    this.syncHighlight();

    const shouldScroll = Boolean(
      chosen && (initial?.sectionId || initial?.chapterId || (initial?.mapId && entries.indexOf(chosen) > 0)),
    );
    if (shouldScroll && chosen) {
      this.suppressObserverUntil = performance.now() + 450;
      this.scrollSectionIntoPane(chosen.chapter.id, chosen.section.id, "instant");
    }

    this.bindObserver(entries);
    return chosen;
  }

  markExploring(): void {
    if (!this.active || this.exploring || !this.saved) return;
    this.exploring = true;
    this.returnBtn.hidden = false;
  }

  returnToBook(): void {
    if (!this.active || !this.saved) {
      this.returnBtn.hidden = true;
      return;
    }
    this.exploring = false;
    this.returnBtn.hidden = true;
    this.suppressObserverUntil = performance.now() + 500;
    this.scrollSectionIntoPane(this.saved.chapter.id, this.saved.section.id, "smooth");
    this.syncHighlight();
    this.onSectionChange(this.saved.section, this.saved.chapter, "return");
  }

  syncHighlight(): void {
    if (!this.pane || !this.saved) return;
    const activeChapter = this.saved.chapter.id;
    const activeSection = this.saved.section.id;
    this.pane.querySelectorAll<HTMLElement>("section.book-sec").forEach((el) => {
      const isCurrent = el.dataset.chapter === activeChapter && el.dataset.section === activeSection;
      el.dataset.active = isCurrent ? "true" : "false";
      const btn = el.querySelector<HTMLButtonElement>(".book-sec-btn");
      if (btn) btn.setAttribute("aria-current", isCurrent ? "true" : "false");
    });
    this.pane.querySelectorAll<HTMLButtonElement>("button[data-jump-chapter]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.jumpChapter === activeChapter));
    });
  }

  deactivate(): void {
    this.teardownListeners();
    this.active = false;
    this.exploring = false;
    this.pane = null;
    this.returnBtn.hidden = true;
    this.rowEl.classList.remove("mode-book");
    this.sidebarEl.classList.remove("book-active");
  }

  private jumpToSection(chapter: BookChapter, section: BookSection): void {
    this.saved = { chapter, section };
    this.exploring = false;
    this.returnBtn.hidden = true;
    this.suppressObserverUntil = performance.now() + 500;
    this.scrollSectionIntoPane(chapter.id, section.id, "smooth");
    this.syncHighlight();
    this.onSectionChange(section, chapter, "click");
  }

  private scrollSectionIntoPane(chapterId: string, sectionId: string, behavior: ScrollBehavior): void {
    if (!this.pane) return;
    const selector = `section.book-sec[data-chapter="${CSS.escape(chapterId)}"][data-section="${CSS.escape(sectionId)}"]`;
    const target = this.pane.querySelector<HTMLElement>(selector);
    if (!target) return;
    const reduced =
      document.documentElement.dataset.motion === "off" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.suppressObserverUntil = Math.max(this.suppressObserverUntil, performance.now() + 450);
    target.scrollIntoView({ behavior: reduced ? "instant" : behavior, block: "start" });
  }

  private bindObserver(entries: ActiveBookEntry[]): void {
    const pane = this.pane;
    if (!pane) return;
    const byKey = new Map<string, ActiveBookEntry>(entries.map((e) => [`${e.chapter.id}/${e.section.id}`, e]));
    const sectionEls = Array.from(pane.querySelectorAll<HTMLElement>("section.book-sec"));
    const ratios = new Map<HTMLElement, number>();

    const pickActive = (): void => {
      if (!this.active || performance.now() < this.suppressObserverUntil) return;
      const paneRect = pane.getBoundingClientRect();
      const anchorY = paneRect.top + paneRect.height * 0.42;
      let bestEl: HTMLElement | null = null;
      let bestRatio = 0;
      let bestDist = Infinity;
      for (const el of sectionEls) {
        const r = ratios.get(el) ?? 0;
        if (r < 0.25) continue;
        const rect = el.getBoundingClientRect();
        const dist = Math.abs((rect.top + rect.bottom) / 2 - anchorY);
        if (r > bestRatio || (r === bestRatio && dist < bestDist)) {
          bestRatio = r;
          bestDist = dist;
          bestEl = el;
        }
      }
      if (!bestEl) {
        // 모바일(45vh)처럼 절 높이가 패널보다 큰 경우에는 중앙에 가장 가까운 절을 고른다.
        for (const el of sectionEls) {
          const rect = el.getBoundingClientRect();
          if (rect.bottom <= paneRect.top || rect.top >= paneRect.bottom) continue;
          const dist = Math.abs((rect.top + rect.bottom) / 2 - anchorY);
          if (dist < bestDist) {
            bestDist = dist;
            bestEl = el;
          }
        }
      }
      if (!bestEl) return;
      const key = `${bestEl.dataset.chapter}/${bestEl.dataset.section}`;
      const entry = byKey.get(key);
      if (!entry) return;
      if (this.saved && this.saved.chapter.id === entry.chapter.id && this.saved.section.id === entry.section.id && !this.exploring) {
        return;
      }
      this.saved = entry;
      this.exploring = false;
      this.returnBtn.hidden = true;
      this.syncHighlight();
      this.onSectionChange(entry.section, entry.chapter, "scroll");
    };

    if (typeof IntersectionObserver !== "undefined") {
      this.observer = new IntersectionObserver(
        (observed) => {
          for (const item of observed) {
            ratios.set(item.target as HTMLElement, item.intersectionRatio);
          }
          pickActive();
        },
        { root: pane, threshold: [0.2, 0.55] },
      );
      for (const el of sectionEls) this.observer.observe(el);
    }

    this.onScrollHandler = () => pickActive();
    pane.addEventListener("scroll", this.onScrollHandler, { passive: true });
  }

  private teardownListeners(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.pane && this.onScrollHandler) {
      this.pane.removeEventListener("scroll", this.onScrollHandler);
    }
    this.onScrollHandler = null;
  }

  private flattenEntries(chapters: BookChapter[]): ActiveBookEntry[] {
    const out: ActiveBookEntry[] = [];
    for (const chapter of chapters) {
      for (const section of chapter.sections) {
        out.push({ chapter, section });
      }
    }
    return out;
  }

  private resolveInitial(
    entries: ActiveBookEntry[],
    initial?: { mapId?: string; chapterId?: string; sectionId?: string },
  ): ActiveBookEntry | null {
    if (!entries.length) return null;
    if (initial?.chapterId && initial?.sectionId) {
      const exact = entries.find((e) => e.chapter.id === initial.chapterId && e.section.id === initial.sectionId);
      if (exact) return exact;
    }
    if (initial?.chapterId) {
      const byChapter = entries.find((e) => e.chapter.id === initial.chapterId);
      if (byChapter) return byChapter;
    }
    if (initial?.mapId) {
      const byMap = entries.find((e) => e.section.mapId === initial.mapId);
      if (byMap) return byMap;
    }
    return entries[0] ?? null;
  }
}

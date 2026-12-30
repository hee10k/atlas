import { html } from "./dom.ts";
import { uiIcon } from "./icons.ts";
import type { TopicLoader } from "./loader.ts";
import type { Model } from "./model.ts";
import { renderNodeGuide, type RichGuide } from "./sidebar.ts";
import { mapKey, store } from "./store.ts";
import { stepId, type BookChapter, type BookSection, type DepthLens, type EvidenceCase, type Map as AtlasMap, type Quiz, type Selection } from "./types.ts";

export interface BookReaderOptions {
  sidebarEl: HTMLElement;
  rowEl: HTMLElement;
  returnBtn: HTMLButtonElement;
  model: Model;
  depthLens: DepthLens;
  loadGuide: TopicLoader["loadGuide"];
  onSectionChange: (section: BookSection, chapter: BookChapter, reason: "scroll" | "click" | "return") => void;
  onFocusItem: (mapId: string, selection: Selection) => void;
  onSelectCase: (mapId: string, caseId: string) => void;
  onBackToMap: () => void;
}

export interface ActiveBookEntry {
  chapter: BookChapter;
  section: BookSection;
}

const BuiltInMap = globalThis.Map;

/** 교육학·뇌과학 기반 책 읽기 모드. 반복 노드 자동 참조 칩화, 장 선행 조직자, 10초 예측 질문, 3단 학습 깊이 렌즈, 숙달도·복습 필터를 제공한다. */
export class BookReader {
  private readonly sidebarEl: HTMLElement;
  private readonly rowEl: HTMLElement;
  private readonly returnBtn: HTMLButtonElement;
  private model: Model;
  private depthLens: DepthLens;
  private readonly loadGuide: TopicLoader["loadGuide"];
  private readonly onSectionChange: BookReaderOptions["onSectionChange"];
  private readonly onFocusItem: BookReaderOptions["onFocusItem"];
  private readonly onSelectCase: BookReaderOptions["onSelectCase"];
  private readonly onBackToMap: () => void;

  private active = false;
  private exploring = false;
  private expandAll = false;
  private reviewOnly = false;
  private chapterOnly = false;
  private chaptersCache: BookChapter[] = [];
  private pane: HTMLElement | null = null;
  private progressTextEl: HTMLElement | null = null;
  private progressFillEl: HTMLElement | null = null;
  private masteryTextEl: HTMLElement | null = null;
  private entries: ActiveBookEntry[] = [];
  private observer: IntersectionObserver | null = null;
  private onScrollHandler: (() => void) | null = null;
  private saved: ActiveBookEntry | null = null;
  private suppressObserverUntil = 0;

  constructor(options: BookReaderOptions) {
    this.sidebarEl = options.sidebarEl;
    this.rowEl = options.rowEl;
    this.returnBtn = options.returnBtn;
    this.model = options.model;
    this.depthLens = options.depthLens;
    this.loadGuide = options.loadGuide;
    this.onSectionChange = options.onSectionChange;
    this.onFocusItem = options.onFocusItem;
    this.onSelectCase = options.onSelectCase;
    this.onBackToMap = options.onBackToMap;
    this.returnBtn.addEventListener("click", () => this.returnToBook());
  }

  setModel(model: Model): void {
    this.deactivate();
    this.model = model;
    this.saved = null;
    this.expandAll = false;
    this.reviewOnly = false;
    this.chapterOnly = false;
  }

  setDepthLens(lens: DepthLens): void {
    this.depthLens = lens;
    if (this.active && this.chaptersCache.length) {
      const cur = this.saved;
      this.activate(this.chaptersCache, cur ? { chapterId: cur.chapter.id, sectionId: cur.section.id } : undefined);
    }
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
    this.chaptersCache = chapters;
    this.returnBtn.hidden = true;
    this.rowEl.classList.add("mode-book");
    this.sidebarEl.classList.add("book-active");

    if (!chapters.length) {
      this.saved = null;
      this.entries = [];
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
    this.entries = entries;
    const chosen = this.resolveInitial(entries, initial);
    this.saved = chosen;

    const bundle = this.model.bundle;
    const totalMaps = bundle.maps.length;
    const lensLabel: Record<DepthLens, string> = { beginner: "입문", practitioner: "실무", expert: "심화" };

    const expandAllBtn = html(
      "button",
      {
        type: "button",
        class: "book-expand-btn",
        "data-book-expand-all": "true",
        "aria-pressed": String(this.expandAll),
        onclick: () => {
          this.expandAll = !this.expandAll;
          this.suppressObserverUntil = performance.now() + 350;
          expandAllBtn.setAttribute("aria-pressed", String(this.expandAll));
          expandAllBtn.textContent = this.expandAll ? "요약 카드로 접기" : "전체 상세 펼치기";
          this.pane?.querySelectorAll<HTMLDetailsElement>("details.book-item-card").forEach((d) => {
            d.open = this.expandAll;
          });
        },
      },
      this.expandAll ? "요약 카드로 접기" : "전체 상세 펼치기",
    );

    const chapterOnlyBtn = html(
      "button",
      {
        type: "button",
        class: "book-expand-btn",
        "data-book-chapter-only": "true",
        "aria-pressed": String(this.chapterOnly),
        onclick: () => {
          this.chapterOnly = !this.chapterOnly;
          if (this.chapterOnly && this.reviewOnly) {
            this.reviewOnly = false;
            reviewFilterBtn.setAttribute("aria-pressed", "false");
            reviewFilterBtn.textContent = "복습·오답만";
          }
          chapterOnlyBtn.setAttribute("aria-pressed", String(this.chapterOnly));
          chapterOnlyBtn.textContent = this.chapterOnly ? "전체 장 보기" : "현재 장만";
          this.applyReviewFilter();
        },
      },
      this.chapterOnly ? "전체 장 보기" : "현재 장만",
    );

    const reviewFilterBtn = html(
      "button",
      {
        type: "button",
        class: "book-expand-btn",
        "data-book-review-filter": "true",
        "aria-pressed": String(this.reviewOnly),
        onclick: () => {
          this.reviewOnly = !this.reviewOnly;
          if (this.reviewOnly && this.chapterOnly) {
            this.chapterOnly = false;
            chapterOnlyBtn.setAttribute("aria-pressed", "false");
            chapterOnlyBtn.textContent = "현재 장만";
          }
          reviewFilterBtn.setAttribute("aria-pressed", String(this.reviewOnly));
          reviewFilterBtn.textContent = this.reviewOnly ? "전체 절 보기" : "복습·오답만";
          this.applyReviewFilter();
        },
      },
      this.reviewOnly ? "전체 절 보기" : "복습·오답만",
    );

    const progressText = html("span", { class: "book-progress-text" }, "");
    const progressFill = html("span", { class: "book-progress-fill" });
    const masteryText = html("span", { class: "book-mastery-text" }, "");
    this.progressTextEl = progressText;
    this.progressFillEl = progressFill;
    this.masteryTextEl = masteryText;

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

    const tocList = html(
      "ul",
      { class: "book-toc-list" },
      ...chapters.flatMap((ch) => [
        html("li", { class: "book-toc-ch" }, ch.durationMin ? `${ch.part} · ${ch.title} (약 ${ch.durationMin}분)` : `${ch.part} · ${ch.title}`),
        ...ch.sections.map((sec) => {
          const map = this.tryMap(sec.mapId);
          const code = map ? this.model.layerCode(map) : "";
          const depth = map ? this.model.depthOf(map) : 0;
          return html(
            "li",
            { class: "book-toc-item", "data-depth": String(Math.min(depth, 5)) },
            html(
              "button",
              {
                type: "button",
                class: "book-toc-btn",
                "data-toc-sec": `${ch.id}/${sec.id}`,
                onclick: () => this.jumpToSection(ch, sec),
              },
              html("span", { class: `tree-lvl lvl-d${Math.min(depth, 5)}` }, code || sec.mapId),
              html("span", { class: "book-toc-title" }, sec.title),
            ),
          );
        }),
      ]),
    );

    const tocDetails = html(
      "details",
      { class: "book-toc" },
      html("summary", { class: "book-toc-summary" }, `전체 목차 펼치기 (${entries.length}절 · ${totalMaps}장 지도)`),
      tocList,
    );

    const header = html(
      "div",
      { class: "book-header" },
      html(
        "div",
        { class: "book-header-top" },
        html("span", { class: "meta" }, `전체 해설서 · ${lensLabel[this.depthLens]} 보기 · 지도 ${totalMaps}장`),
        html("button", { type: "button", class: "book-back", onclick: () => this.onBackToMap() }, "지도 보기"),
      ),
      html("h1", {}, `${bundle.topic.title} 아틀라스 해설서`),
      html(
        "p",
        { class: "book-intro" },
        "상위 개념부터 내부 원리까지 순서대로 설명합니다. 이미 학습한 항목은 1줄로 접어 두고, 요소나 사례를 클릭하면 설명과 왼쪽 지도가 바로 연동됩니다.",
      ),
      html(
        "div",
        { class: "book-toolbar" },
        html(
          "div",
          { class: "book-progress-wrap" },
          html("div", { class: "book-progress-meta" }, progressText, masteryText),
          html("div", { class: "book-progress-track" }, progressFill),
        ),
        html("div", { class: "book-toolbar-btns" }, chapterOnlyBtn, reviewFilterBtn, expandAllBtn),
      ),
      nav,
      tocDetails,
    );

    const renderedMaps = new Set<string>();
    const lastSectionForMap = new BuiltInMap<string, string>();
    for (const ch of chapters) {
      for (const sec of ch.sections) lastSectionForMap.set(sec.mapId, sec.id);
    }
    const introducedNodes = new BuiltInMap<string, { part: string; chapterId: string; sectionId: string }>();

    const chapterEls = chapters.map((chapter) => {
      const organizer = this.renderChapterOrganizer(chapter);
      return html(
        "article",
        { class: "book-chapter", "data-chapter": chapter.id },
        html(
          "div",
          { class: "book-chapter-head" },
          html("p", { class: "book-part" }, chapter.durationMin ? `${chapter.part} · 예상 학습 약 ${chapter.durationMin}분` : chapter.part),
          html("h2", {}, chapter.title),
          html("p", { class: "book-question" }, chapter.question),
        ),
        ...(organizer ? [organizer] : []),
        ...chapter.sections.map((section) => {
          const isPrimaryForMap = !renderedMaps.has(section.mapId);
          renderedMaps.add(section.mapId);
          const isLastForMap = lastSectionForMap.get(section.mapId) === section.id;
          const flatIdx = entries.findIndex((e) => e.chapter.id === chapter.id && e.section.id === section.id);
          return this.renderSection(
            chapter,
            section,
            isPrimaryForMap,
            isLastForMap,
            introducedNodes,
            entries[flatIdx - 1] ?? null,
            entries[flatIdx + 1] ?? null,
          );
        }),
      );
    });

    this.pane = html("div", { id: "book-pane", tabindex: "0", "aria-label": "책 읽기 본문" }, header, ...chapterEls);
    this.sidebarEl.replaceChildren(this.pane);
    this.syncHighlight();
    this.updateMasteryCount();
    this.applyReviewFilter();

    const shouldScroll = Boolean(
      chosen && entries.indexOf(chosen) > 0 && (initial?.sectionId || initial?.chapterId || initial?.mapId),
    );
    if (shouldScroll && chosen) {
      this.suppressObserverUntil = performance.now() + 450;
      this.scrollSectionIntoPane(chosen.chapter.id, chosen.section.id, "instant");
    }

    this.bindObserver(entries);
    return chosen;
  }

  private renderChapterOrganizer(chapter: BookChapter): HTMLElement | null {
    const hasObj = Boolean(chapter.learningObjectives?.length);
    const hasPre = Boolean(chapter.prerequisites?.length);
    if (!hasObj && !hasPre) return null;
    const box = html("div", { class: "book-organizer" });
    if (hasObj) {
      box.append(
        html("strong", { class: "book-org-title" }, "이 장의 학습 목표"),
        html("ul", { class: "book-org-list" }, ...chapter.learningObjectives!.map((o) => html("li", {}, o))),
      );
    }
    if (hasPre) {
      box.append(
        html(
          "div",
          { class: "book-org-pre" },
          html("span", { class: "book-org-label" }, "미리 알면 좋은 개념"),
          ...chapter.prerequisites!.map((p) => html("span", { class: "book-pre-chip" }, p)),
        ),
      );
    }
    return box;
  }

  private sectionKey(chapterId: string, sectionId: string): string {
    return `${this.model.bundle.topic.id}/book/${chapterId}/${sectionId}`;
  }

  private updateMasteryCount(): void {
    if (!this.masteryTextEl) return;
    let done = 0;
    let review = 0;
    for (const e of this.entries) {
      const m = store.mastery(this.sectionKey(e.chapter.id, e.section.id));
      if (m === "done") done += 1;
      else if (m === "review") review += 1;
    }
    this.masteryTextEl.textContent = review > 0 ? `완료 ${done} · 복습 ${review}` : `완료 ${done}/${this.entries.length}`;
  }

  private applyReviewFilter(): void {
    if (!this.pane) return;
    const topicId = this.model.bundle.topic.id;
    const activeChapter = this.saved?.chapter.id ?? "";
    this.pane.querySelectorAll<HTMLElement>("article.book-chapter").forEach((chEl) => {
      chEl.hidden = this.chapterOnly && chEl.dataset.chapter !== activeChapter;
    });
    this.pane.querySelectorAll<HTMLElement>("section.book-sec").forEach((el) => {
      if (!this.reviewOnly) {
        el.hidden = false;
        return;
      }
      const ch = el.dataset.chapter ?? "";
      const sec = el.dataset.section ?? "";
      const mapId = el.dataset.map ?? "";
      const isMarkedReview = store.mastery(this.sectionKey(ch, sec)) === "review";
      const isWrong = store.isWrongQuiz(mapKey(topicId, mapId));
      el.hidden = !(isMarkedReview || isWrong);
    });
  }

  stepSection(delta: -1 | 1): boolean {
    if (!this.active || !this.saved || !this.entries.length) return false;
    const idx = this.entries.findIndex((e) => e.chapter.id === this.saved!.chapter.id && e.section.id === this.saved!.section.id);
    const next = this.entries[idx + delta];
    if (!next) return false;
    this.jumpToSection(next.chapter, next.section);
    return true;
  }

  private renderCodeBlock(codeText: string): HTMLElement {
    const copyBtn = html(
      "button",
      {
        type: "button",
        class: "copy-code-btn",
        "aria-label": "명령 복사",
        onclick: () => {
          navigator.clipboard?.writeText(codeText).catch(() => {});
          copyBtn.replaceChildren(uiIcon("check", 12), html("span", {}, "복사됨"));
          copyBtn.classList.add("copied");
          setTimeout(() => {
            copyBtn.replaceChildren(uiIcon("copy", 12), html("span", {}, "복사"));
            copyBtn.classList.remove("copied");
          }, 1500);
        },
      },
      uiIcon("copy", 12),
      html("span", {}, "복사"),
    );
    return html(
      "div",
      { class: "code-block-wrap" },
      copyBtn,
      html("pre", { class: "evidence-term compact" }, html("code", {}, codeText)),
    );
  }

  private renderSection(
    chapter: BookChapter,
    section: BookSection,
    isPrimaryForMap: boolean,
    isLastForMap: boolean,
    introducedNodes: globalThis.Map<string, { part: string; chapterId: string; sectionId: string }>,
    prevEntry: ActiveBookEntry | null,
    nextEntry: ActiveBookEntry | null,
  ): HTMLElement {
    const map = this.tryMap(section.mapId);
    const depth = map ? this.model.depthOf(map) : 0;
    const layerCode = map ? this.model.layerCode(map) : "";
    const layerName = map ? this.model.layerName(map) : "";
    const crumbs = map ? this.model.crumbs(map.id) : [];
    const trail = crumbs.length > 1 ? crumbs.slice(0, -1).map((m) => m.title).join(" › ") : "";
    const secKey = this.sectionKey(chapter.id, section.id);
    const isNarrative = Boolean(
      section.paragraphs?.length ||
      section.problem ||
      section.newTerms?.length ||
      section.spotlightNodes?.length ||
      section.introduceNodes !== undefined,
    );

    const metaRow = html(
      "span",
      { class: "book-sec-meta-row" },
      ...(layerCode ? [html("span", { class: `tree-lvl lvl-d${Math.min(depth, 5)}` }, layerCode)] : []),
      html("span", { class: "book-sec-meta" }, section.caseId ? `${layerName} · 사례` : layerName),
    );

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
        metaRow,
        trail ? html("span", { class: "book-sec-trail" }, `${trail} ›`) : html("span", { class: "book-sec-trail-empty" }),
        html("span", { class: "book-sec-title" }, section.title),
      ),
    );

    if (section.problem) {
      secEl.append(
        html(
          "div",
          { class: "book-problem" },
          html("strong", { class: "book-problem-label" }, "왜 필요할까요?"),
          html("p", {}, section.problem),
        ),
      );
    }

    if (section.predictQuestion) {
      secEl.append(
        html(
          "details",
          { class: "book-predict" },
          html("summary", {}, `먼저 생각해 보기: ${section.predictQuestion}`),
          html("p", {}, section.predictHint ?? "아래 설명과 왼쪽 지도에서 답을 확인해 보세요."),
        ),
      );
    } else if (map?.question && isPrimaryForMap && !isNarrative) {
      secEl.append(html("p", { class: "book-map-question" }, `Q. ${map.question}`));
    }

    if (section.newTerms?.length) {
      secEl.append(
        html(
          "div",
          { class: "book-terms" },
          html("strong", { class: "book-terms-label" }, "이 절에서 처음 나오는 말"),
          html(
            "dl",
            { class: "book-terms-list" },
            ...section.newTerms.flatMap((t) => [
              html("dt", { class: "book-term-key" }, t.term),
              html("dd", { class: "book-term-val" }, t.plain),
            ]),
          ),
        ),
      );
    }

    if (this.depthLens === "beginner" && map?.analogy && isPrimaryForMap) {
      secEl.append(
        html("div", { class: "explain-card analogy book-inline-card" }, html("strong", {}, "쉬운 비유"), html("p", {}, map.analogy)),
      );
    }

    if (section.paragraphs?.length) {
      for (const p of section.paragraphs) {
        secEl.append(html("p", { class: "book-sec-body" }, p));
      }
    } else {
      secEl.append(html("p", { class: "book-sec-body" }, section.body));
    }

    if (!isNarrative && this.depthLens === "practitioner" && map?.analogy && isPrimaryForMap) {
      secEl.append(
        html("div", { class: "explain-card analogy book-inline-card" }, html("strong", {}, "쉬운 비유"), html("p", {}, map.analogy)),
      );
    }

    if (!isNarrative && map?.detail && isPrimaryForMap && map.detail.trim() !== section.body.trim() && this.depthLens !== "beginner") {
      secEl.append(html("p", { class: "book-sec-detail" }, map.detail));
    }

    if (section.deepDive?.paragraphs.length) {
      secEl.append(
        html(
          "details",
          { class: "book-predict book-deepdive", ...(this.depthLens === "expert" ? { open: "open" } : {}) },
          html("summary", {}, section.deepDive.title),
          ...section.deepDive.paragraphs.map((p) => html("p", {}, p)),
        ),
      );
    }

    if (map?.deepNote && this.depthLens === "expert" && (isNarrative ? isLastForMap : isPrimaryForMap)) {
      secEl.append(
        html("div", { class: "explain-card deep book-inline-card" }, html("strong", {}, "심화 원리와 설계 배경"), html("p", {}, map.deepNote)),
      );
    }

    if (section.introduceNodes !== undefined) {
      if (section.introduceNodes.length > 0 && map?.diagram.kind === "graph") {
        const subsetBlock = this.renderNodeSubset(map, chapter, section, section.introduceNodes, introducedNodes);
        if (subsetBlock) secEl.append(subsetBlock);
      }
    } else if (map && isPrimaryForMap) {
      const atlasBlock = this.renderMapElements(map, chapter, section, introducedNodes);
      if (atlasBlock) secEl.append(atlasBlock);
    } else if (map && section.focusNode && map.diagram.kind === "graph") {
      const info = this.model.bundle.elements.nodes[section.focusNode];
      if (info) {
        secEl.append(this.renderGuideCard(map.id, info.kind, info.name, info, { type: "node", id: section.focusNode }, info.roleLine));
      }
    }

    const showEv =
      section.showEvidence === false
        ? false
        : Boolean(
            map?.evidence?.length &&
            (section.showEvidence === true || section.caseId || (isPrimaryForMap && !isNarrative)) &&
            (this.depthLens !== "beginner" || section.showEvidence === true),
          );
    if (showEv && map) {
      secEl.append(this.renderEvidenceBlock(map, section.caseId));
    }

    if (section.limit) {
      secEl.append(
        html(
          "div",
          { class: "book-limit" },
          html("strong", { class: "book-limit-label" }, "여기서 생기는 다음 한계"),
          html("p", {}, section.limit),
        ),
      );
    }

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

    if (section.quiz) {
      secEl.append(this.renderInlineQuiz(`${section.mapId}:${section.id}`, section.quiz));
    } else if (map?.quiz && (isNarrative ? isLastForMap : isPrimaryForMap)) {
      secEl.append(this.renderInlineQuiz(map.id, map.quiz));
    }

    // 숙달도 체크(이해 완료 / 다시 보기) + 이전/다음 절 내비게이션
    const doneBtn = html("button", { type: "button", class: "book-mastery-btn", "data-state": "done" }, "✓ 이해 완료");
    const revBtn = html("button", { type: "button", class: "book-mastery-btn review", "data-state": "review" }, "★ 다시 보기");
    const syncMasteryBtns = (): void => {
      const cur = store.mastery(secKey);
      doneBtn.setAttribute("aria-pressed", String(cur === "done"));
      revBtn.setAttribute("aria-pressed", String(cur === "review"));
    };
    doneBtn.addEventListener("click", () => {
      store.setMastery(secKey, store.mastery(secKey) === "done" ? null : "done");
      syncMasteryBtns();
      this.updateMasteryCount();
      this.applyReviewFilter();
    });
    revBtn.addEventListener("click", () => {
      store.setMastery(secKey, store.mastery(secKey) === "review" ? null : "review");
      syncMasteryBtns();
      this.updateMasteryCount();
      this.applyReviewFilter();
    });
    syncMasteryBtns();

    secEl.append(html("div", { class: "book-sec-mastery" }, doneBtn, revBtn));

    if (prevEntry || nextEntry) {
      const navRow = html("div", { class: "book-sec-nav" });
      if (prevEntry) {
        navRow.append(
          html(
            "button",
            { type: "button", class: "book-nav-btn", onclick: () => this.jumpToSection(prevEntry.chapter, prevEntry.section) },
            `← 이전: ${prevEntry.section.title}`,
          ),
        );
      }
      if (nextEntry) {
        navRow.append(
          html(
            "button",
            { type: "button", class: "book-nav-btn next", onclick: () => this.jumpToSection(nextEntry.chapter, nextEntry.section) },
            `다음: ${nextEntry.section.title} →`,
          ),
        );
      }
      secEl.append(navRow);
    }

    return secEl;
  }

  private renderNodeSubset(
    map: AtlasMap,
    chapter: BookChapter,
    section: BookSection,
    nodeIds: string[],
    introducedNodes: globalThis.Map<string, { part: string; chapterId: string; sectionId: string }>,
  ): HTMLElement | null {
    const bundle = this.model.bundle;
    const freshCards: HTMLElement[] = [];
    const refChips: HTMLElement[] = [];
    for (const id of nodeIds) {
      const info = bundle.elements.nodes[id];
      if (!info) continue;
      const firstSeen = introducedNodes.get(id);
      if (firstSeen) {
        refChips.push(
          html(
            "button",
            {
              type: "button",
              class: "book-ref-chip",
              "data-book-ref-id": id,
              title: `${info.name} (${firstSeen.part}에서 설명) · 클릭하면 지도에서 강조합니다`,
              onclick: () => {
                this.suppressObserverUntil = performance.now() + 300;
                this.onFocusItem(map.id, { type: "node", id });
              },
            },
            html("span", { class: "book-ref-name" }, info.name),
            html("span", { class: "book-ref-src" }, `${firstSeen.part} 참고`),
          ),
        );
      } else {
        introducedNodes.set(id, { part: chapter.part, chapterId: chapter.id, sectionId: section.id });
        freshCards.push(this.renderGuideCard(map.id, info.kind, info.name, info, { type: "node", id }, info.roleLine));
      }
    }
    if (!freshCards.length && !refChips.length) return null;
    const wrap = html("div", { class: "book-elements", "data-book-elements": map.id });
    if (freshCards.length) {
      wrap.append(html("p", { class: "book-subhead" }, `이 절의 핵심 구성 요소 (${freshCards.length}개)`), ...freshCards);
    }
    if (refChips.length) {
      wrap.append(
        html("p", { class: "book-subhead subtle" }, `앞서 살펴본 구성 요소 (${refChips.length}개 · 클릭하면 지도에서 강조)`),
        html("div", { class: "book-ref-list" }, ...refChips),
      );
    }
    return wrap;
  }

  /** 지도에 등장하는 구성 요소를 도감 카드로 렌더링한다. 이미 앞 장에서 학습한 노드는 1줄 접힘 항목으로 표시한다. */
  private renderMapElements(
    map: AtlasMap,
    chapter: BookChapter,
    section: BookSection,
    introducedNodes: globalThis.Map<string, { part: string; chapterId: string; sectionId: string }>,
  ): HTMLElement | null {
    const bundle = this.model.bundle;
    const diagram = map.diagram;

    if (diagram.kind === "graph") {
      if (!diagram.nodes.length) return null;
      const freshCards: HTMLElement[] = [];
      const refChips: HTMLElement[] = [];

      for (const ref of diagram.nodes) {
        const info = bundle.elements.nodes[ref.id];
        if (!info) continue;
        const firstSeen = introducedNodes.get(ref.id);
        if (firstSeen) {
          refChips.push(
            html(
              "button",
              {
                type: "button",
                class: "book-ref-chip",
                "data-book-ref-id": ref.id,
                title: `${info.name} (${firstSeen.part}에서 설명) · 클릭하면 지도에서 강조합니다`,
                onclick: () => {
                  this.suppressObserverUntil = performance.now() + 300;
                  this.onFocusItem(map.id, { type: "node", id: ref.id });
                },
              },
              html("span", { class: "book-ref-name" }, info.name),
              html("span", { class: "book-ref-src" }, `${firstSeen.part} 참고`),
            ),
          );
        } else {
          introducedNodes.set(ref.id, { part: chapter.part, chapterId: chapter.id, sectionId: section.id });
          freshCards.push(this.renderGuideCard(map.id, info.kind, info.name, info, { type: "node", id: ref.id }, info.roleLine));
        }
      }

      const wrap = html("div", { class: "book-elements", "data-book-elements": map.id });
      if (freshCards.length) {
        wrap.append(html("p", { class: "book-subhead" }, `이 절의 핵심 구성 요소 (${freshCards.length}개)`), ...freshCards);
      }
      if (refChips.length) {
        wrap.append(
          html("p", { class: "book-subhead subtle" }, `앞서 살펴본 구성 요소 (${refChips.length}개 · 클릭하면 지도에서 강조)`),
          html("div", { class: "book-ref-list" }, ...refChips),
        );
      }
      return wrap;
    }

    if (diagram.kind === "sequence") {
      if (!diagram.steps.length) return null;
      const steps = diagram.steps.map((step, idx) => {
        const fromName = bundle.elements.nodes[step.from]?.name ?? step.from;
        const toName = bundle.elements.nodes[step.to]?.name ?? step.to;
        const edge = bundle.elements.edges[stepId(step.from, step.to)];
        const label = step.label ?? edge?.label ?? "";
        const desc = step.explanation ?? edge?.explanation ?? "";
        return html(
          "button",
          {
            type: "button",
            class: "book-step-card",
            onclick: () => {
              this.suppressObserverUntil = performance.now() + 300;
              this.onFocusItem(map.id, { type: "step", index: idx });
            },
          },
          html("span", { class: "book-step-num" }, String(idx + 1).padStart(2, "0")),
          html(
            "span",
            { class: "book-step-content" },
            html("strong", {}, `${fromName} → ${toName} · ${label}`),
            html("span", { class: "book-step-desc" }, desc),
          ),
        );
      });
      return html(
        "div",
        { class: "book-elements", "data-book-elements": map.id },
        html("p", { class: "book-subhead" }, `시간순 동작 단계 (${steps.length}단계)`),
        ...steps,
      );
    }

    if (diagram.kind === "state") {
      if (!diagram.states.length) return null;
      const cards = diagram.states.map((st) =>
        this.renderGuideCard(map.id, st.sublabel ?? "상태", st.label, st, { type: "state", id: st.id }),
      );
      return html(
        "div",
        { class: "book-elements", "data-book-elements": map.id },
        html("p", { class: "book-subhead" }, `상태 전이 구성 (${cards.length}개 상태 · ${diagram.transitions.length}개 전이)`),
        ...cards,
      );
    }

    if (diagram.kind === "anatomy") {
      const total = diagram.groups.reduce((acc, g) => acc + g.items.length, 0);
      if (!total) return null;
      const groups = diagram.groups.map((grp) =>
        html(
          "div",
          { class: "book-anat-group" },
          html("p", { class: "book-anat-title" }, grp.subtitle ? `${grp.title} · ${grp.subtitle}` : grp.title),
          ...grp.items.map((item) =>
            this.renderGuideCard(
              map.id,
              item.badge ?? grp.title,
              item.label,
              item,
              { type: "anatomy", id: item.id },
              item.sublabel,
            ),
          ),
        ),
      );
      return html(
        "div",
        { class: "book-elements", "data-book-elements": map.id },
        html("p", { class: "book-subhead" }, `상세 구조 (${total}개 항목)`),
        ...groups,
      );
    }

    return null;
  }

  private appendGuideBody(body: HTMLElement, info: RichGuide): void {
    if (this.depthLens === "beginner") {
      if (info.analogy) {
        body.append(html("div", { class: "explain-card analogy book-inline-card" }, html("strong", {}, "쉬운 비유"), html("p", {}, info.analogy)));
      }
      body.append(html("p", { class: "book-item-summary-full" }, info.summary));
      if (info.detail) {
        body.append(
          html(
            "details",
            { class: "depth-more" },
            html("summary", {}, "동작 원리 더 보기"),
            html("div", { class: "depth-more-body" }, html("p", { class: "book-item-detail" }, info.detail)),
          ),
        );
      }
    } else {
      body.append(html("p", { class: "book-item-summary-full" }, info.summary));
      if (info.analogy && this.depthLens !== "expert") {
        body.append(html("div", { class: "explain-card analogy book-inline-card" }, html("strong", {}, "쉬운 비유"), html("p", {}, info.analogy)));
      }
      if (info.detail) body.append(html("p", { class: "book-item-detail" }, info.detail));
      if (info.deepNote && this.depthLens === "expert") {
        body.append(html("div", { class: "explain-card deep book-inline-card" }, html("strong", {}, "심화 원리와 설계 배경"), html("p", {}, info.deepNote)));
      }
      if (info.example) {
        const isCode = info.example.includes("$ ") || info.example.includes("\n") || /^(kubectl|ip |ss |tcpdump|curl|dig |ps |vmstat|cat |ls |strace|perf|kind:|apiVersion:|readlink|ethtool|iostat)/.test(info.example.trim());
        if (isCode) {
          body.append(this.renderCodeBlock(info.example));
        } else {
          body.append(html("div", { class: "explain-card example book-inline-card" }, html("strong", {}, "실무 예시"), html("p", {}, info.example)));
        }
      }
      if (info.pitfall) {
        body.append(html("div", { class: "explain-card pitfall book-inline-card" }, html("strong", {}, "자주 헷갈리는 점"), html("p", {}, info.pitfall)));
      }
    }
  }

  private renderGuideCard(
    mapId: string,
    badge: string,
    title: string,
    info: RichGuide,
    selection: Selection,
    subtitle?: string,
  ): HTMLElement {
    const body = html("div", { class: "book-item-body" });
    const summaryEl = html(
      "summary",
      {
        class: "book-item-summary",
        onclick: () => {
          this.suppressObserverUntil = performance.now() + 300;
          this.onFocusItem(mapId, selection);
        },
      },
      html(
        "span",
        { class: "book-item-head" },
        html("span", { class: "book-item-badge" }, badge),
        html("strong", { class: "book-item-name" }, title),
        subtitle ? html("span", { class: "book-item-role" }, subtitle) : html("span", { class: "book-item-role-empty" }),
      ),
      html("span", { class: "book-item-snippet" }, info.summary),
    );

    const card = html(
      "details",
      {
        class: "book-item-card",
        "data-book-item-id": selection.type === "step" ? String(selection.index) : selection.id,
      },
      summaryEl,
      body,
    );
    if (selection.type === "node") {
      // 개별 카드와 전체 펼치기 모두 실제로 열린 뒤에만 해설을 요청한다.
      const onToggle = (): void => {
        if (!card.open) {
          body.replaceChildren();
          return;
        }
        if (body.hasChildNodes() || !this.pane?.contains(card)) return;
        body.append(html("p", { class: "book-item-summary-full" }, info.summary));
        renderNodeGuide(
          body,
          this.loadGuide,
          { topicId: this.model.bundle.topic.id, mapId, nodeId: selection.id, summary: info.summary },
          (loaded) => {
            card.removeEventListener("toggle", onToggle);
            this.appendGuideBody(body, loaded);
          },
        );
      };
      card.addEventListener("toggle", onToggle);
    } else {
      this.appendGuideBody(body, info);
    }
    card.open = this.expandAll;
    return card;
  }

  private renderEvidenceBlock(map: AtlasMap, preferredCaseId?: string): HTMLElement {
    const cases: EvidenceCase[] = map.evidence ?? [];
    let current = cases.find((c) => c.id === preferredCaseId) ?? cases[0]!;
    const box = html("div", { class: "book-evidence" });

    const renderBody = (): void => {
      const pills = html(
        "div",
        { class: "book-evidence-pills", role: "group", "aria-label": "관찰 사례 전환" },
        ...cases.map((c, idx) =>
          html(
            "button",
            {
              type: "button",
              class: "case-btn",
              "aria-pressed": String(c.id === current.id),
              onclick: () => {
                current = c;
                this.suppressObserverUntil = performance.now() + 300;
                this.onSelectCase(map.id, c.id);
                renderBody();
              },
            },
            `${String(idx + 1).padStart(2, "0")} ${c.label.replace(/^\d{2}\s+/, "")}`,
          ),
        ),
      );
      box.replaceChildren(
        html("p", { class: "book-subhead" }, "실무 사례"),
        pills,
        html("p", { class: "book-evidence-summary" }, current.summary),
        html(
          "details",
          { class: "book-evidence-details" },
          html("summary", { class: "book-evidence-toggle" }, "명령어와 출력 보기"),
          this.renderCodeBlock(current.terminal),
        ),
      );
    };

    renderBody();
    return box;
  }

  private renderInlineQuiz(mapId: string, quiz: Quiz): HTMLElement {
    let picked: number | null = null;
    const box = html("div", { class: "book-quiz" });
    const qKey = mapKey(this.model.bundle.topic.id, mapId);

    const renderQuizBody = (): void => {
      const choices = html(
        "div",
        { class: "quiz-choices", role: "group", "aria-label": "확인 퀴즈" },
        ...quiz.choices.map((ch, idx) => {
          const isPicked = picked === idx;
          const cls = isPicked ? (idx === quiz.answer ? "quiz-choice correct" : "quiz-choice wrong") : "quiz-choice";
          return html(
            "button",
            {
              type: "button",
              class: cls,
              "aria-pressed": String(isPicked),
              onclick: () => {
                picked = idx;
                store.recordQuizResult(qKey, idx === quiz.answer);
                this.suppressObserverUntil = performance.now() + 200;
                renderQuizBody();
              },
            },
            `${idx + 1}. ${ch}`,
          );
        }),
      );
      const nodes: HTMLElement[] = [
        html("p", { class: "book-subhead" }, "개념 확인"),
        html("p", { class: "book-quiz-q" }, quiz.question),
        choices,
      ];
      if (picked !== null) {
        const ok = picked === quiz.answer;
        const pickedExp = quiz.choiceExplanations?.[picked];
        const rightExp = quiz.choiceExplanations?.[quiz.answer];
        const text = ok
          ? (pickedExp ? `정답입니다. ${pickedExp}` : "정답입니다.")
          : (pickedExp
              ? `오답입니다. ${pickedExp} (정답: ${quiz.answer + 1}번${rightExp ? ` · ${rightExp}` : ""})`
              : `정답은 ${quiz.answer + 1}번("${quiz.choices[quiz.answer]}")입니다.`);
        nodes.push(
          html(
            "p",
            { class: ok ? "quiz-feedback ok" : "quiz-feedback err", role: "status", "aria-live": "polite" },
            text,
          ),
        );
      }
      box.replaceChildren(...nodes);
    };

    renderQuizBody();
    return box;
  }

  private tryMap(mapId: string): AtlasMap | null {
    try {
      return this.model.map(mapId);
    } catch {
      return null;
    }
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
    const activeKey = `${activeChapter}/${activeSection}`;
    this.pane.querySelectorAll<HTMLButtonElement>("button[data-toc-sec]").forEach((btn) => {
      btn.setAttribute("aria-current", btn.dataset.tocSec === activeKey ? "true" : "false");
    });

    const idx = this.entries.findIndex((e) => e.chapter.id === activeChapter && e.section.id === activeSection);
    if (idx >= 0 && this.entries.length > 0) {
      const pct = Math.round(((idx + 1) / this.entries.length) * 100);
      if (this.progressTextEl) this.progressTextEl.textContent = `읽기 진행 ${idx + 1} / ${this.entries.length}절 (${pct}%)`;
      if (this.progressFillEl) this.progressFillEl.style.width = `${pct}%`;
    }
  }

  deactivate(): void {
    this.teardownListeners();
    this.active = false;
    this.exploring = false;
    this.pane = null;
    this.progressTextEl = null;
    this.progressFillEl = null;
    this.masteryTextEl = null;
    this.returnBtn.hidden = true;
    this.rowEl.classList.remove("mode-book");
    this.sidebarEl.classList.remove("book-active");
  }

  private jumpToSection(chapter: BookChapter, section: BookSection): void {
    this.saved = { chapter, section };
    this.exploring = false;
    this.returnBtn.hidden = true;
    this.suppressObserverUntil = performance.now() + 500;
    this.applyReviewFilter();
    this.scrollSectionIntoPane(chapter.id, section.id, "smooth");
    this.syncHighlight();
    this.onSectionChange(section, chapter, "click");
  }

  private scrollSectionIntoPane(chapterId: string, sectionId: string, behavior: ScrollBehavior): void {
    if (!this.pane) return;
    const pane = this.pane;
    const selector = `section.book-sec[data-chapter="${CSS.escape(chapterId)}"][data-section="${CSS.escape(sectionId)}"]`;
    const target = pane.querySelector<HTMLElement>(selector);
    if (!target) return;
    const reduced =
      document.documentElement.dataset.motion === "off" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.suppressObserverUntil = Math.max(this.suppressObserverUntil, performance.now() + 450);
    target.scrollIntoView({ behavior: reduced ? "instant" : behavior, block: "start" });
    if (behavior === "instant") {
      // content-visibility: auto 추정 높이 보정으로 깊은 절이 뷰포트 밖에 남지 않도록 레이아웃 안정 후 재정렬한다.
      const resnap = (left: number): void => {
        if (!this.active || this.pane !== pane || left <= 0) return;
        const drift = target.getBoundingClientRect().top - pane.getBoundingClientRect().top;
        if (drift < -40 || drift > pane.clientHeight * 0.6) {
          target.scrollIntoView({ behavior: "instant", block: "start" });
        }
        requestAnimationFrame(() => resnap(left - 1));
      };
      requestAnimationFrame(() => resnap(2));
    }
  }

  private bindObserver(entries: ActiveBookEntry[]): void {
    const pane = this.pane;
    if (!pane) return;
    const byKey = new BuiltInMap<string, ActiveBookEntry>(entries.map((e) => [`${e.chapter.id}/${e.section.id}`, e]));
    const sectionEls = Array.from(pane.querySelectorAll<HTMLElement>("section.book-sec"));
    const ratios = new BuiltInMap<HTMLElement, number>();

    const pickActive = (): void => {
      if (!this.active || performance.now() < this.suppressObserverUntil) return;
      const paneRect = pane.getBoundingClientRect();
      const anchorY = paneRect.top + paneRect.height * 0.35;
      let bestEl: HTMLElement | null = null;
      let bestDist = Infinity;

      for (const el of sectionEls) {
        if (el.hidden) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY && rect.bottom >= anchorY) {
          bestEl = el;
          break;
        }
      }
      if (!bestEl) {
        let bestRatio = 0;
        for (const el of sectionEls) {
          if (el.hidden) continue;
          const r = ratios.get(el) ?? 0;
          if (r < 0.2) continue;
          const rect = el.getBoundingClientRect();
          const dist = Math.abs((rect.top + rect.bottom) / 2 - anchorY);
          if (r > bestRatio || (r === bestRatio && dist < bestDist)) {
            bestRatio = r;
            bestDist = dist;
            bestEl = el;
          }
        }
      }
      if (!bestEl) {
        for (const el of sectionEls) {
          if (el.hidden) continue;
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
        { root: pane, threshold: [0.05, 0.2, 0.55] },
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

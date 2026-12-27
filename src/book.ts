import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import { stepId, type BookChapter, type BookSection, type EvidenceCase, type Map as AtlasMap, type Quiz, type Selection } from "./types.ts";

export interface BookReaderOptions {
  sidebarEl: HTMLElement;
  rowEl: HTMLElement;
  returnBtn: HTMLButtonElement;
  model: Model;
  onSectionChange: (section: BookSection, chapter: BookChapter, reason: "scroll" | "click" | "return") => void;
  onFocusItem: (mapId: string, selection: Selection) => void;
  onSelectCase: (mapId: string, caseId: string) => void;
  onBackToMap: () => void;
}

export interface ActiveBookEntry {
  chapter: BookChapter;
  section: BookSection;
}

interface RichGuide {
  summary: string;
  analogy?: string;
  detail?: string;
  example?: string;
  pitfall?: string;
}

/** 데이터 연동형 완주 책 읽기 모드. 모든 계층 지도와 구성 요소의 5단 해설·사례·퀴즈를 본문과 왼쪽 지도로 연동한다. */
export class BookReader {
  private readonly sidebarEl: HTMLElement;
  private readonly rowEl: HTMLElement;
  private readonly returnBtn: HTMLButtonElement;
  private model: Model;
  private readonly onSectionChange: BookReaderOptions["onSectionChange"];
  private readonly onFocusItem: BookReaderOptions["onFocusItem"];
  private readonly onSelectCase: BookReaderOptions["onSelectCase"];
  private readonly onBackToMap: () => void;

  private active = false;
  private exploring = false;
  private expandAll = false;
  private pane: HTMLElement | null = null;
  private progressTextEl: HTMLElement | null = null;
  private progressFillEl: HTMLElement | null = null;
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
    const totalNodes = Object.keys(bundle.elements.nodes).length;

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

    const progressText = html("span", { class: "book-progress-text" }, "");
    const progressFill = html("span", { class: "book-progress-fill" });
    this.progressTextEl = progressText;
    this.progressFillEl = progressFill;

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
        html("li", { class: "book-toc-ch" }, `${ch.part} · ${ch.title}`),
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
        html("span", { class: "meta" }, `완주 해설서 · ${totalMaps}개 지도 · ${totalNodes}개 핵심 요소`),
        html("button", { type: "button", class: "book-back", onclick: () => this.onBackToMap() }, "지도 보기"),
      ),
      html("h1", {}, `${bundle.topic.title} 아틀라스 해설서`),
      html(
        "p",
        { class: "book-intro" },
        "상위 추상화부터 내부 원리까지 모든 계층과 구성 요소를 차례로 훑습니다. 절이나 요소 카드를 누르면 왼쪽 지도가 즉시 연동됩니다.",
      ),
      html(
        "div",
        { class: "book-toolbar" },
        html("div", { class: "book-progress-wrap" }, progressText, html("div", { class: "book-progress-track" }, progressFill)),
        expandAllBtn,
      ),
      nav,
      tocDetails,
    );

    const renderedMaps = new Set<string>();
    const chapterEls = chapters.map((chapter) =>
      html(
        "article",
        { class: "book-chapter", "data-chapter": chapter.id },
        html("p", { class: "book-part" }, chapter.part),
        html("h2", {}, chapter.title),
        html("p", { class: "book-question" }, chapter.question),
        ...chapter.sections.map((section) => {
          const isPrimaryForMap = !renderedMaps.has(section.mapId);
          renderedMaps.add(section.mapId);
          const flatIdx = entries.findIndex((e) => e.chapter.id === chapter.id && e.section.id === section.id);
          return this.renderSection(chapter, section, isPrimaryForMap, entries[flatIdx - 1] ?? null, entries[flatIdx + 1] ?? null);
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

  private renderSection(
    chapter: BookChapter,
    section: BookSection,
    isPrimaryForMap: boolean,
    prevEntry: ActiveBookEntry | null,
    nextEntry: ActiveBookEntry | null,
  ): HTMLElement {
    const map = this.tryMap(section.mapId);
    const depth = map ? this.model.depthOf(map) : 0;
    const layerCode = map ? this.model.layerCode(map) : section.mapId;
    const layerName = map ? this.model.layerName(map) : "";
    const crumbs = map ? this.model.crumbs(map.id) : [];
    const trail = crumbs.length > 1 ? crumbs.slice(0, -1).map((m) => m.title).join(" › ") : "";

    const metaRow = html(
      "span",
      { class: "book-sec-meta-row" },
      html("span", { class: `tree-lvl lvl-d${Math.min(depth, 5)}` }, layerCode),
      html("span", { class: "book-sec-meta" }, section.caseId ? `${section.mapId} · ${layerName} · 사례` : `${section.mapId} · ${layerName}`),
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

    if (map?.question && isPrimaryForMap) {
      secEl.append(html("p", { class: "book-map-question" }, `Q. ${map.question}`));
    }

    secEl.append(html("p", { class: "book-sec-body" }, section.body));

    if (map?.analogy && isPrimaryForMap) {
      secEl.append(
        html(
          "div",
          { class: "explain-card analogy book-inline-card" },
          html("strong", {}, "비유로 감 잡기"),
          html("p", {}, map.analogy),
        ),
      );
    }

    if (map?.detail && isPrimaryForMap && map.detail.trim() !== section.body.trim()) {
      secEl.append(html("p", { class: "book-sec-detail" }, map.detail));
    }

    if (map && isPrimaryForMap) {
      const atlasBlock = this.renderMapElements(map);
      if (atlasBlock) secEl.append(atlasBlock);
    } else if (map && section.focusNode && map.diagram.kind === "graph") {
      const info = this.model.bundle.elements.nodes[section.focusNode];
      if (info) {
        secEl.append(this.renderGuideCard(map.id, info.kind, info.name, info, { type: "node", id: section.focusNode }));
      }
    }

    if (map?.evidence?.length && (isPrimaryForMap || section.caseId)) {
      secEl.append(this.renderEvidenceBlock(map, section.caseId));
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

    if (map?.quiz && isPrimaryForMap) {
      secEl.append(this.renderInlineQuiz(map.quiz));
    }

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

  /** 지도에 등장하는 모든 구성 요소(노드 · 단계 · 상태 · 해부 항목)를 100% 도감 카드로 렌더링한다. */
  private renderMapElements(map: AtlasMap): HTMLElement | null {
    const bundle = this.model.bundle;
    const diagram = map.diagram;

    if (diagram.kind === "graph") {
      if (!diagram.nodes.length) return null;
      const cards = diagram.nodes.map((ref) => {
        const info = bundle.elements.nodes[ref.id];
        if (!info) return null;
        return this.renderGuideCard(map.id, info.kind, info.name, info, { type: "node", id: ref.id }, info.roleLine);
      }).filter((el): el is HTMLElement => el !== null);
      return html(
        "div",
        { class: "book-elements", "data-book-elements": map.id },
        html("p", { class: "book-subhead" }, `이 지도의 구성 요소 (${cards.length}개)`),
        ...cards,
      );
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
        html("p", { class: "book-subhead" }, `계층 · 필드 해부 (${total}개 항목)`),
        ...groups,
      );
    }

    return null;
  }

  private renderGuideCard(
    mapId: string,
    badge: string,
    title: string,
    info: RichGuide,
    selection: Selection,
    subtitle?: string,
  ): HTMLElement {
    const body = html("div", { class: "book-item-body" }, html("p", { class: "book-item-summary-full" }, info.summary));
    if (info.analogy) {
      body.append(
        html(
          "div",
          { class: "explain-card analogy book-inline-card" },
          html("strong", {}, "비유"),
          html("p", {}, info.analogy),
        ),
      );
    }
    if (info.detail) {
      body.append(html("p", { class: "book-item-detail" }, info.detail));
    }
    if (info.example) {
      const isCode = info.example.includes("$ ") || info.example.includes("\n") || /^(kubectl|ip |ss |tcpdump|curl|dig |ps |vmstat|cat |ls |strace|perf|kind:|apiVersion:)/.test(info.example.trim());
      if (isCode) {
        body.append(html("pre", { class: "evidence-term compact" }, html("code", {}, info.example)));
      } else {
        body.append(
          html(
            "div",
            { class: "explain-card example book-inline-card" },
            html("strong", {}, "실무 관찰 · 예시"),
            html("p", {}, info.example),
          ),
        );
      }
    }
    if (info.pitfall) {
      body.append(
        html(
          "div",
          { class: "explain-card pitfall book-inline-card" },
          html("strong", {}, "자주 겪는 오해 · 장애"),
          html("p", {}, info.pitfall),
        ),
      );
    }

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
        html("p", { class: "book-subhead" }, "현장 관찰 사례"),
        pills,
        html("p", { class: "book-evidence-summary" }, current.summary),
        html(
          "details",
          { class: "book-evidence-details" },
          html("summary", { class: "book-evidence-toggle" }, "터미널 관찰 명령 · 출력 펼치기"),
          html("pre", { class: "evidence-term compact" }, html("code", {}, current.terminal)),
        ),
      );
    };

    renderBody();
    return box;
  }

  private renderInlineQuiz(quiz: Quiz): HTMLElement {
    let picked: number | null = null;
    const box = html("div", { class: "book-quiz" });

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
                this.suppressObserverUntil = performance.now() + 200;
                renderQuizBody();
              },
            },
            `${idx + 1}. ${ch}`,
          );
        }),
      );
      const nodes: HTMLElement[] = [
        html("p", { class: "book-subhead" }, "이 절 확인 퀴즈"),
        html("p", { class: "book-quiz-q" }, quiz.question),
        choices,
      ];
      if (picked !== null) {
        const ok = picked === quiz.answer;
        nodes.push(
          html(
            "p",
            { class: ok ? "quiz-feedback ok" : "quiz-feedback err", role: "status", "aria-live": "polite" },
            ok ? "정답입니다." : `정답은 ${quiz.answer + 1}번("${quiz.choices[quiz.answer]}")입니다.`,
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
      const anchorY = paneRect.top + paneRect.height * 0.35;
      let bestEl: HTMLElement | null = null;
      let bestDist = Infinity;

      // 긴 절(노드 도감 포함)에서도 뷰포트 상단 35% 기준선을 덮고 있는 절을 우선 선택한다.
      for (const el of sectionEls) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY && rect.bottom >= anchorY) {
          bestEl = el;
          break;
        }
      }
      if (!bestEl) {
        let bestRatio = 0;
        for (const el of sectionEls) {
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

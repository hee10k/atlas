import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import { formatHash } from "./route.ts";
import { mapKey } from "./store.ts";
import { stepId, type EvidenceCase, type Map, type NodeInfo, type Quiz, type Selection, type TopicBundle, type ViewMode } from "./types.ts";

type SidebarTab = "guide" | "evidence" | "quiz";

const BuiltInMap = globalThis.Map;

export class Sidebar {
  readonly el: HTMLElement;
  private model: Model;
  private readonly navigate: (route: { mapId: string; selection: Selection | null }) => void;
  private readonly toggleMark: (key: string) => void;
  private readonly onPortal?: (portalTarget: string) => void;
  private lastMapId: string | null = null;
  private lastSelectionKey = "";
  private activeTab: SidebarTab = "guide";
  private readonly quizAnswers = new BuiltInMap<string, number>();

  constructor(
    model: Model,
    navigate: (route: { mapId: string; selection: Selection | null }) => void,
    toggleMark: (key: string) => void,
    onPortal?: (portalTarget: string) => void,
  ) {
    this.model = model;
    this.navigate = navigate;
    this.toggleMark = toggleMark;
    this.onPortal = onPortal;
    this.el = document.getElementById("sidebar-body")!;
  }

  setModel(model: Model): void {
    this.model = model;
    this.lastMapId = null;
    this.lastSelectionKey = "";
    this.activeTab = "guide";
  }

  showTab(tab: SidebarTab): void {
    this.activeTab = tab;
  }

  renderModeNotice(_mode: Exclude<ViewMode, "map">, onBackToMap: () => void): void {
    this.el.replaceChildren(
      html("h1", {}, "책 읽기 모드"),
      html("p", { class: "meta" }, "준비 중"),
      html("p", {}, "지도와 연결된 본문 챕터 보기가 비어 있습니다. 상단 보기 모드에서 지도로 돌아갈 수 있습니다."),
      html("p", {}, html("button", { type: "button", class: "primary", onclick: onBackToMap }, "지도로 돌아가기")),
    );
  }

  render(
    mapId: string,
    selection: Selection | null,
    marked: boolean,
    activeCaseId?: string | null,
    onSelectCase?: (caseId: string) => void,
  ): void {
    const { el, model } = this;
    const bundle: TopicBundle = model.bundle;
    const map = model.map(mapId);
    const selKey = selectionKey(selection);
    if (this.lastMapId !== mapId) {
      this.lastMapId = mapId;
      this.lastSelectionKey = selKey;
      this.activeTab = "guide";
    } else if (selKey !== this.lastSelectionKey) {
      this.lastSelectionKey = selKey;
      if (selection !== null) this.activeTab = "guide";
    }

    // 다시 그리기 전에 사이드바 내부 버튼의 포커스 대상을 기억해 둔다.
    const focused = document.activeElement;
    let focusSelector: string | null = null;
    if (focused instanceof HTMLElement && el.contains(focused)) {
      if (focused.dataset.caseId) focusSelector = `.evidence-cases .case-btn[data-case-id="${CSS.escape(focused.dataset.caseId)}"]`;
      else if (focused.dataset.choiceIdx !== undefined) focusSelector = `.quiz-choice[data-choice-idx="${CSS.escape(focused.dataset.choiceIdx)}"]`;
    }
    el.replaceChildren();

    const evidence = map.evidence ?? [];
    const quiz = map.quiz;
    const tabs: { id: SidebarTab; label: string }[] = [];
    if (evidence.length || quiz) {
      tabs.push({ id: "guide", label: "해설" });
      if (evidence.length) tabs.push({ id: "evidence", label: "관찰 증거" });
      if (quiz) tabs.push({ id: "quiz", label: "확인·실습" });
    }
    if (!tabs.some((t) => t.id === this.activeTab)) this.activeTab = "guide";

    const rerender = (): void => this.render(mapId, selection, marked, activeCaseId, onSelectCase);

    if (tabs.length) {
      const tablist = html("div", { class: "side-tabs", role: "tablist", "aria-label": "설명 패널 탭" });
      tabs.forEach((tab, idx) => {
        const selected = tab.id === this.activeTab;
        const btn = html("button", {
          type: "button",
          role: "tab",
          class: "side-tab",
          id: `side-tab-${tab.id}`,
          "aria-controls": `side-panel-${tab.id}`,
          "aria-selected": String(selected),
          tabindex: selected ? 0 : -1,
          onclick: () => {
            this.activeTab = tab.id;
            rerender();
          },
          onkeydown: (ev) => {
            if (!(ev instanceof KeyboardEvent)) return;
            let nextIdx = -1;
            if (ev.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
            else if (ev.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
            else if (ev.key === "Home") nextIdx = 0;
            else if (ev.key === "End") nextIdx = tabs.length - 1;
            if (nextIdx === -1) return;
            ev.preventDefault();
            const next = tabs[nextIdx]!;
            this.activeTab = next.id;
            rerender();
            document.getElementById(`side-tab-${next.id}`)?.focus();
          },
        }, tab.label);
        tablist.append(btn);
      });
      el.append(tablist);

      const panel = html("div", {
        role: "tabpanel",
        class: "side-panel",
        id: `side-panel-${this.activeTab}`,
        "aria-labelledby": `side-tab-${this.activeTab}`,
      });
      if (this.activeTab === "evidence") {
        this.renderEvidence(panel, evidence, activeCaseId ?? null, onSelectCase);
      } else if (this.activeTab === "quiz" && quiz) {
        this.renderQuiz(panel, mapId, quiz, rerender);
      } else {
        this.renderGuide(panel, bundle, map, mapId, selection, marked);
      }
      el.append(panel);
      if (focusSelector) el.querySelector<HTMLElement>(focusSelector)?.focus();
      return;
    }

    this.renderGuide(el, bundle, map, mapId, selection, marked);
  }

  /** 5단 직관 해설 카드(비유 · 동작 원리 · 실무 관찰 예시 · 자주 겪는 오해/장애)를 렌더링한다. */
  private appendRichGuide(
    targetEl: HTMLElement,
    info: { summary: string; analogy?: string; detail?: string; example?: string; pitfall?: string },
  ): void {
    targetEl.append(html("p", { class: "guide-summary" }, info.summary));
    if (info.analogy) {
      targetEl.append(
        html(
          "div",
          { class: "explain-card analogy" },
          html("strong", {}, "비유로 감 잡기"),
          html("p", {}, info.analogy),
        ),
      );
    }
    if (info.detail) {
      targetEl.append(
        html("h2", { class: "guide-subhead" }, "어떻게 동작하나"),
        html("p", { class: "guide-detail" }, info.detail),
      );
    }
    if (info.example) {
      const looksLikeCode = info.example.includes("$ ") || info.example.includes("\n") || /^(kubectl|ip |ss |tcpdump|curl|dig |ps |vmstat|cat |ls |strace|perf|kind:|apiVersion:)/.test(info.example.trim());
      if (looksLikeCode) {
        targetEl.append(
          html("h2", { class: "guide-subhead" }, "실무 관찰 · 예시"),
          html("pre", { class: "evidence-term compact", tabindex: 0 }, html("code", {}, info.example)),
        );
      } else {
        targetEl.append(
          html(
            "div",
            { class: "explain-card example" },
            html("strong", {}, "실무 장면 · 예시"),
            html("p", {}, info.example),
          ),
        );
      }
    }
    if (info.pitfall) {
      targetEl.append(
        html(
          "div",
          { class: "explain-card pitfall" },
          html("strong", {}, "자주 겪는 오해 · 장애"),
          html("p", {}, info.pitfall),
        ),
      );
    }
  }

  private renderGuide(
    targetEl: HTMLElement,
    bundle: TopicBundle,
    map: Map,
    mapId: string,
    selection: Selection | null,
    marked: boolean,
  ): void {
    const { model } = this;
    const heading = (text: string, tag: "h1" | "h2" = "h1"): HTMLHeadingElement => html(tag, {}, text);
    const para = (text: string): HTMLParagraphElement => html("p", {}, text);

    if (selection?.type === "edge") {
      const info = bundle.elements.edges[selection.id]!;
      const fromNode = bundle.elements.nodes[info.from]!;
      const toNode = bundle.elements.nodes[info.to]!;
      const kindMeta = { ...bundle.topic.edgeKinds }[info.kind];
      targetEl.append(
        heading(info.label),
        html("p", {}, html("span", { class: "tag" }, kindMeta?.name ?? info.kind)),
        html("p", { class: "meta" }, `연결 관계 · ${map.title}`),
        html(
          "div",
          { class: "edge-endpoints" },
          html(
            "button",
            { type: "button", class: "primary", onclick: () => this.navigate({ mapId, selection: { type: "node", id: info.from } }) },
            `출발: ${fromNode.name}`,
          ),
          html("span", { class: "edge-arrow", "aria-hidden": "true" }, "→"),
          html(
            "button",
            { type: "button", class: "primary", onclick: () => this.navigate({ mapId, selection: { type: "node", id: info.to } }) },
            `도착: ${toNode.name}`,
          ),
        ),
        html("h2", { class: "guide-subhead" }, "연결 동작 설명"),
        html("p", { class: "guide-detail" }, info.explanation),
      );
      return;
    }

    if (selection?.type === "step") {
      const diagram = map.diagram;
      if (diagram.kind === "sequence") {
        const step = diagram.steps[selection.index];
        if (step) {
          const info = bundle.elements.edges[stepId(step.from, step.to)]!;
          targetEl.append(
            heading(`단계 ${selection.index + 1}`),
            para(`${bundle.elements.nodes[step.from]!.name} → ${bundle.elements.nodes[step.to]!.name} · ${step.label ?? info.label}`),
            para(step.explanation ?? info.explanation),
          );
          return;
        }
      }
    }

    if (selection?.type === "state" && map.diagram.kind === "state") {
      const st = map.diagram.states.find((s) => s.id === selection.id);
      if (st) {
        targetEl.append(
          heading(st.label),
          html("p", {}, html("span", { class: "tag" }, st.sublabel ?? "상태")),
        );
        this.appendRichGuide(targetEl, st);
        const outgoing = map.diagram.transitions.filter((t) => t.from === st.id);
        if (outgoing.length) {
          const list = html("ul");
          for (const tr of outgoing) {
            const dst = map.diagram.states.find((s) => s.id === tr.to)?.label ?? tr.to;
            list.append(
              html(
                "li",
                {},
                html(
                  "button",
                  { class: "primary", onclick: () => this.navigate({ mapId, selection: { type: "transition", id: tr.id } }) },
                  `→ ${dst} · ${tr.label}`,
                ),
              ),
            );
          }
          targetEl.append(heading("이 상태에서 일어나는 전이", "h2"), list);
        }
        return;
      }
    }

    if (selection?.type === "transition" && map.diagram.kind === "state") {
      const tr = map.diagram.transitions.find((t) => t.id === selection.id);
      if (tr) {
        const src = map.diagram.states.find((s) => s.id === tr.from)?.label ?? tr.from;
        const dst = map.diagram.states.find((s) => s.id === tr.to)?.label ?? tr.to;
        targetEl.append(
          heading(tr.label),
          para(`${src} → ${dst}`),
          html("p", { class: "meta" }, `상태 전이 · ${map.title}`),
        );
        this.appendRichGuide(targetEl, { summary: tr.explanation, example: tr.example });
        return;
      }
    }

    if (selection?.type === "anatomy" && map.diagram.kind === "anatomy") {
      const found = map.diagram.groups.flatMap((g) => g.items.map((item) => ({ group: g, item }))).find((x) => x.item.id === selection.id);
      if (found) {
        targetEl.append(
          heading(found.item.label),
          html("p", {}, html("span", { class: "tag" }, found.item.badge ?? found.group.title)),
        );
        if (found.item.sublabel) targetEl.append(html("p", { class: "meta" }, found.item.sublabel));
        this.appendRichGuide(targetEl, found.item);
        return;
      }
    }

    if (selection?.type === "node") {
      const info: NodeInfo = bundle.elements.nodes[selection.id]!;
      const drill = model.parentOf(mapId);
      const target = graphDrillTarget(model.map(mapId), selection.id);
      targetEl.append(
        heading(info.name),
        html("p", {}, html("span", { class: "tag" }, info.kind)),
      );
      if (info.roleLine) targetEl.append(html("p", { class: "meta" }, info.roleLine));
      this.appendRichGuide(targetEl, info);
      if (drill) {
        targetEl.append(html("p", { class: "meta" }, `상위 지도: ${drill.map.title}`));
      }

      const edges = model.touchingEdges(mapId, selection.id);
      if (edges.length) {
        const list = html("ul");
        for (const e of edges) {
          const other = e.direction === "out" ? e.info.to : e.info.from;
          const arrow = e.direction === "out" ? "→" : "←";
          list.append(html("li", {},
            html("button", { class: "primary", onclick: () => this.navigate({ mapId, selection: { type: "edge", id: e.id } }) }, `${arrow} ${bundle.elements.nodes[other]!.name} · ${e.info.label}`),
          ));
        }
        targetEl.append(heading("연결된 개념", "h2"), list);
      }

      const portal = graphPortalTarget(model.map(mapId), selection.id);
      if (target) {
        targetEl.append(
          heading("하위 지도", "h2"),
          html("p", {}, html("button", { class: "primary", onclick: () => this.navigate({ mapId: target, selection: null }) }, "하위 지도 열기")),
        );
      }
      if (portal && this.onPortal) {
        const isCross = portal.includes(":");
        targetEl.append(
          heading(isCross ? "전문 아틀라스 심화 연결" : "연결 지도", "h2"),
          html(
            "p",
            {},
            html(
              "button",
              { class: "primary", onclick: () => this.onPortal?.(portal) },
              isCross ? `전문 지도로 이동 (${portal})` : `연결 지도 열기 (${portal})`,
            ),
          ),
        );
      }

      const others = model.otherMaps(mapId, selection.id);
      if (others.length) {
        const list = html("ul");
        for (const m of others) list.append(html("li", {}, this.link(m.id, null, m.title)));
        targetEl.append(heading("이 개념이 나오는 다른 지도", "h2"), list);
      }

      if (info.related.length) {
        const list = html("ul");
        for (const id of info.related) {
          const where = model.findNode(id);
          if (where) list.append(html("li", {}, this.link(where, { type: "node", id }, `${bundle.elements.nodes[id]!.name} · ${model.map(where).title}`)));
        }
        targetEl.append(heading("관련 개념", "h2"), list);
      }
      return;
    }

    // 지도 설명
    // 북마크 키는 주제와 지도를 함께 구분한다. 목차와 같은 키를 써야 양쪽 표시가 일치한다.
    const readKey = mapKey(bundle.topic.id, mapId);
    targetEl.append(
      heading(map.title),
      html("p", { class: "meta" }, `${model.layerCode(map)} · ${model.layerName(map)} · ${map.order} / ${model.ordered().length}`),
      html("button", { type: "button", onclick: () => this.toggleMark(readKey) }, marked ? "★ 북마크됨" : "☆ 북마크"),
    );
    this.appendRichGuide(targetEl, map);
    if (map.relatedViews?.length) {
      const list = html("ul");
      for (const rv of map.relatedViews) {
        if (rv.mapId === map.id) continue;
        list.append(html("li", {}, this.link(rv.mapId, null, `${rv.label} · ${model.map(rv.mapId).title}`)));
      }
      if (list.childNodes.length) targetEl.append(heading("연관 시각화 보기", "h2"), list);
    }
    const parent = model.parentOf(mapId);
    if (parent) {
      targetEl.append(
        html("p", { class: "meta" }, "이 지도는 다음 개념을 확대한 것이다"),
        this.link(
          parent.map.id,
          parent.node ? { type: "node", id: parent.node.id } : null,
          parent.node ? `${parent.map.title} · ${bundle.elements.nodes[parent.node.id]!.name}` : parent.map.title,
        ),
      );
    }
    const children = graphChildren(model.map(mapId));
    if (children.length) {
      const list = html("ul");
      for (const c of children) {
        list.append(html("li", {}, this.link(c.mapId, null, `${bundle.elements.nodes[c.nodeId]!.name} → ${model.map(c.mapId).title}`)));
      }
      targetEl.append(heading("이 지도에서 확대할 수 있는 개념", "h2"), list);
    }
    const glossary = bundle.topic.glossary;
    const terms = Object.keys(glossary).filter((k) => map.summary.includes(k) || (map.detail ?? "").includes(k));
    if (terms.length) {
      const dl = html("dl");
      for (const t of terms) dl.append(html("dt", {}, t), html("dd", {}, glossary[t]!));
      targetEl.append(heading("용어", "h2"), dl);
    }
  }

  private renderEvidence(
    targetEl: HTMLElement,
    evidence: EvidenceCase[],
    activeCaseId: string | null,
    onSelectCase?: (caseId: string) => void,
  ): void {
    const active = evidence.find((c) => c.id === activeCaseId) ?? evidence[0]!;
    const activeIndex = evidence.indexOf(active);

    if (onSelectCase && evidence.length > 1) {
      const pills = html(
        "div",
        { class: "evidence-cases", role: "group", "aria-label": "사례 선택" },
        ...evidence.map((c, i) =>
          html(
            "button",
            {
              type: "button",
              class: "case-btn",
              "data-case-id": c.id,
              "aria-pressed": String(c.id === active.id),
              onclick: () => onSelectCase(c.id),
            },
            `${String(i + 1).padStart(2, "0")} ${c.label.replace(/^\d{2}\s+/, "")}`,
          ),
        ),
      );
      targetEl.append(pills);
    }

    targetEl.append(
      html("h2", { class: "evidence-title" }, `${String(activeIndex + 1).padStart(2, "0")} · ${active.label.replace(/^\d{2}\s+/, "")}`),
      html("p", {}, active.summary),
      html(
        "pre",
        { class: "evidence-term", tabindex: 0, "aria-label": "터미널 관찰 결과" },
        html("code", {}, active.terminal),
      ),
    );

    if (active.diff?.length) {
      targetEl.append(
        html(
          "table",
          { class: "diff-table" },
          html(
            "thead",
            {},
            html("tr", {},
              html("th", { scope: "col" }, "항목"),
              html("th", { scope: "col" }, "변경 전"),
              html("th", { scope: "col" }, "변경 후"),
            ),
          ),
          html(
            "tbody",
            {},
            ...active.diff.map((row) =>
              html(
                "tr",
                { class: row.changed ? "changed" : undefined },
                html("th", { scope: "row" }, row.changed ? `${row.field} (변경)` : row.field),
                html("td", {}, row.before),
                html("td", {}, row.after),
              ),
            ),
          ),
        ),
      );
    }

    targetEl.append(
      html(
        "div",
        { class: "callout-next" },
        html("strong", {}, "다음 확인"),
        html("p", {}, active.nextCheck),
      ),
    );
  }

  private renderQuiz(targetEl: HTMLElement, mapId: string, quiz: Quiz, rerender: () => void): void {
    const answerKey = mapKey(this.model.bundle.topic.id, mapId);
    const picked = this.quizAnswers.get(answerKey);
    const choices = html(
      "div",
      { class: "quiz-choices", role: "group", "aria-label": "선택지" },
      ...quiz.choices.map((choice, idx) => {
        const isPicked = picked === idx;
        const isCorrect = idx === quiz.answer;
        const cls = isPicked ? (isCorrect ? "quiz-choice correct" : "quiz-choice wrong") : "quiz-choice";
        return html(
          "button",
          {
            type: "button",
            class: cls,
            "data-choice-idx": String(idx),
            "aria-pressed": String(isPicked),
            onclick: () => {
              this.quizAnswers.set(answerKey, idx);
              rerender();
            },
          },
          `${idx + 1}. ${choice}`,
        );
      }),
    );

    targetEl.append(
      html("h2", { class: "quiz-title" }, "개념 확인"),
      html("p", { class: "quiz-question" }, quiz.question),
      choices,
    );

    if (picked !== undefined) {
      const ok = picked === quiz.answer;
      const msg = ok
        ? "정답입니다."
        : `선택한 답은 정답이 아닙니다. 정답은 ${quiz.answer + 1}번("${quiz.choices[quiz.answer]}")입니다.`;
      targetEl.append(
        html("p", { class: ok ? "quiz-feedback ok" : "quiz-feedback err", role: "status", "aria-live": "polite" }, msg),
      );
    }
  }

  private link(mapId: string, selection: Selection | null, text: string): HTMLAnchorElement {
    return html("a", { href: formatHash({ topic: this.model.bundle.topic.id, mapId, selection }) }, text);
  }
}

function selectionKey(selection: Selection | null): string {
  if (!selection) return "";
  if (selection.type === "step") return `step:${selection.index}`;
  return `${selection.type}:${selection.id}`;
}

function graphDrillTarget(map: Map, nodeId: string): string | undefined {
  return map.diagram.kind === "graph" ? map.diagram.nodes.find((n) => n.id === nodeId)?.drill : undefined;
}

function graphPortalTarget(map: Map, nodeId: string): string | undefined {
  return map.diagram.kind === "graph" ? map.diagram.nodes.find((n) => n.id === nodeId)?.portal : undefined;
}

function graphChildren(map: Map): { nodeId: string; mapId: string }[] {
  if (map.diagram.kind !== "graph") return [];
  return map.diagram.nodes.flatMap((n) => (n.drill ? [{ nodeId: n.id, mapId: n.drill }] : []));
}

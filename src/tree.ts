import { html } from "./dom.ts";
import { uiIcon } from "./icons.ts";
import type { C4TreeNode, Model } from "./model.ts";
import { mapKey, store } from "./store.ts";
import type { Level } from "./types.ts";

const LEVEL_SHORT: Record<Level, string> = {
  context: "L1",
  container: "L2",
  component: "L3",
  detail: "L4",
};

/** 실제 C4 드릴 관계를 반영하는 계층 트리 드로어. 항목 클릭·바깥 클릭·포커스 아웃·ESC 시 자동 닫힌다. */
export class TreeDrawer {
  readonly el: HTMLElement;
  private model: Model;
  private readonly onSelectMap: (mapId: string) => void;
  private readonly onMark: (mapId: string) => void;
  private readonly onClose: () => void;
  private currentMapId = "";
  private filterQuery = "";
  private filterInput: HTMLInputElement | null = null;
  private listHost: HTMLElement | null = null;

  constructor(
    model: Model,
    onSelectMap: (mapId: string) => void,
    onMark: (mapId: string) => void,
    onClose: () => void,
  ) {
    this.model = model;
    this.onSelectMap = onSelectMap;
    this.onMark = onMark;
    this.onClose = onClose;
    this.el = document.getElementById("tree-drawer")!;
  }

  setModel(model: Model): void {
    this.model = model;
    this.filterQuery = "";
    if (this.filterInput) this.filterInput.value = "";
  }

  isOpen(): boolean {
    return !this.el.hidden;
  }

  open(): void {
    this.el.hidden = false;
    document.getElementById("tree-open")?.setAttribute("aria-expanded", "true");
    if (this.currentMapId) this.render(this.currentMapId);
    const target = this.el.querySelector<HTMLElement>('[aria-current="page"]') ?? this.filterInput;
    target?.focus();
  }

  close(): void {
    this.el.hidden = true;
    document.getElementById("tree-open")?.setAttribute("aria-expanded", "false");
  }

  toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  render(currentMapId: string): void {
    this.currentMapId = currentMapId;
    if (!this.filterInput || !this.listHost) {
      const closeBtn = html(
        "button",
        {
          type: "button",
          class: "hud-icon-btn",
          "aria-label": "계층 트리 닫기",
          onclick: () => {
            this.close();
            this.onClose();
          },
        },
        uiIcon("close", 15),
      );
      this.filterInput = html("input", {
        type: "search",
        class: "tree-filter",
        placeholder: "지도 이름·ID로 필터...",
        "aria-label": "C4 계층 트리 필터",
      });
      this.filterInput.addEventListener("input", () => {
        this.filterQuery = this.filterInput!.value.trim().toLowerCase();
        this.renderList();
      });
      this.listHost = html("div", { class: "tree-scroll", role: "tree", "aria-label": "C4 아키텍처 지도 트리" });
      this.el.replaceChildren(
        html(
          "div",
          { class: "drawer-head" },
          html(
            "div",
            { class: "drawer-title-wrap" },
            html("span", { class: "drawer-eyebrow" }, "C4 계층 탐색"),
            html("strong", { class: "drawer-title" }, this.model.bundle.topic.title),
          ),
          closeBtn,
        ),
        html("div", { class: "tree-filter-wrap" }, this.filterInput),
        this.listHost,
      );
    } else {
      const titleEl = this.el.querySelector(".drawer-title");
      if (titleEl) titleEl.textContent = this.model.bundle.topic.title;
    }
    this.renderList();
  }

  private renderList(): void {
    if (!this.listHost) return;
    const topicId = this.model.bundle.topic.id;
    const ancestorIds = new Set(this.model.crumbs(this.currentMapId).map((m) => m.id));
    const q = this.filterQuery;
    const roots = this.model.tree();

    const filterTree = (node: C4TreeNode): C4TreeNode | null => {
      const matchedChildren = node.children.map(filterTree).filter((c): c is C4TreeNode => c !== null);
      if (!q) return { ...node, children: matchedChildren };
      const selfMatch =
        node.map.title.toLowerCase().includes(q) ||
        node.map.id.toLowerCase().includes(q) ||
        (node.parentNodeName?.toLowerCase().includes(q) ?? false);
      if (selfMatch || matchedChildren.length > 0) {
        return { ...node, children: matchedChildren };
      }
      return null;
    };

    const filtered = roots.map(filterTree).filter((n): n is C4TreeNode => n !== null);
    if (filtered.length === 0) {
      this.listHost.replaceChildren(html("p", { class: "tree-empty" }, "일치하는 지도가 없습니다."));
      return;
    }

    const renderBranch = (nodes: C4TreeNode[]): HTMLUListElement =>
      html(
        "ul",
        { class: "tree-branch", role: "group" },
        ...nodes.map((node) => this.renderItem(node, topicId, ancestorIds, renderBranch)),
      );

    this.listHost.replaceChildren(renderBranch(filtered));
  }

  private renderItem(
    node: C4TreeNode,
    topicId: string,
    ancestorIds: Set<string>,
    renderBranch: (nodes: C4TreeNode[]) => HTMLUListElement,
  ): HTMLLIElement {
    const map = node.map;
    const key = mapKey(topicId, map.id);
    const current = map.id === this.currentMapId;
    const onTrail = ancestorIds.has(map.id);
    const read = store.isRead(key);
    const marked = store.isMarked(key);

    const navBtn = html(
      "button",
      {
        type: "button",
        class: current ? "tree-row-btn current" : onTrail ? "tree-row-btn trail" : "tree-row-btn",
        "data-map-id": map.id,
        "aria-current": current ? "page" : undefined,
        onclick: () => {
          this.close();
          this.onSelectMap(map.id);
        },
      },
      html("span", { class: `tree-lvl lvl-${map.level}` }, LEVEL_SHORT[map.level]),
      html("span", { class: "tree-row-title" }, map.title),
      read && !current ? html("span", { class: "tree-read", "aria-label": "방문함" }, "✓") : html("span", { class: "tree-read-empty", "aria-hidden": "true" }, ""),
    );

    const markBtn = html(
      "button",
      {
        type: "button",
        class: "tree-star",
        "aria-label": marked ? `${map.title} 북마크 해제` : `${map.title} 북마크`,
        "aria-pressed": String(marked),
        onclick: (e) => {
          e.stopPropagation();
          this.onMark(map.id);
        },
      },
      uiIcon(marked ? "starFill" : "star", 13),
    );

    const li = html(
      "li",
      { class: "tree-item", role: "treeitem", "data-depth": String(node.depth) },
      html("div", { class: "tree-row" }, navBtn, markBtn),
    );
    if (node.children.length > 0) {
      li.append(renderBranch(node.children));
    }
    return li;
  }
}

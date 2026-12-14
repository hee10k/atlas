import { html } from "./dom.ts";
import type { Model } from "./model.ts";
import { formatHash } from "./route.ts";
import { mapKey } from "./store.ts";
import { stepId, type Map, type NodeInfo, type Selection, type TopicBundle } from "./types.ts";

export class Sidebar {
  readonly el: HTMLElement;
  private readonly model: Model;
  private readonly navigate: (route: { mapId: string; selection: Selection | null }) => void;
  private readonly toggleMark: (key: string) => void;

  constructor(model: Model, navigate: (route: { mapId: string; selection: Selection | null }) => void, toggleMark: (key: string) => void) {
    this.model = model;
    this.navigate = navigate;
    this.toggleMark = toggleMark;
    this.el = document.getElementById("sidebar")!;
  }

  render(mapId: string, selection: Selection | null, marked: boolean): void {
    const { el, model } = this;
    const bundle: TopicBundle = model.bundle;
    const map = model.map(mapId);
    el.replaceChildren();

    const heading = (text: string, tag: "h1" | "h2" = "h1"): HTMLHeadingElement => html(tag, {}, text);
    const para = (text: string): HTMLParagraphElement => html("p", {}, text);

    if (selection?.type === "edge") {
      const info = bundle.elements.edges[selection.id]!;
      el.append(
        heading(info.label),
        para(`${bundle.elements.nodes[info.from]!.name} → ${bundle.elements.nodes[info.to]!.name}`),
        html("p", { class: "meta" }, `선 · ${map.title}`),
        para(info.explanation),
      );
      return;
    }

    if (selection?.type === "step") {
      const diagram = map.diagram;
      if (diagram.kind === "sequence") {
        const step = diagram.steps[selection.index];
        if (step) {
          const info = bundle.elements.edges[stepId(step.from, step.to)]!;
          el.append(
            heading(`단계 ${selection.index + 1}`),
            para(`${bundle.elements.nodes[step.from]!.name} → ${bundle.elements.nodes[step.to]!.name} · ${step.label ?? info.label}`),
            para(step.explanation ?? info.explanation),
          );
          return;
        }
      }
    }

    if (selection?.type === "node") {
      const info: NodeInfo = bundle.elements.nodes[selection.id]!;
      const drill = model.parentOf(mapId);
      const target = graphDrillTarget(model.map(mapId), selection.id);
      el.append(
        heading(info.name),
        html("p", {}, html("span", { class: "tag" }, info.kind)),
        para(info.summary),
      );
      if (info.detail) el.append(para(info.detail));
      if (drill) {
        el.append(html("p", { class: "meta" }, `상위 지도: ${drill.map.title}`));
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
        el.append(heading("연결된 개념", "h2"), list);
      }

      if (target) {
        el.append(
          heading("하위 지도", "h2"),
          html("p", {}, html("button", { class: "primary", onclick: () => this.navigate({ mapId: target, selection: null }) }, "하위 지도 열기")),
        );
      }

      const others = model.otherMaps(mapId, selection.id);
      if (others.length) {
        const list = html("ul");
        for (const m of others) list.append(html("li", {}, this.link(m.id, null, m.title)));
        el.append(heading("이 개념이 나오는 다른 지도", "h2"), list);
      }

      if (info.related.length) {
        const list = html("ul");
        for (const id of info.related) {
          const where = model.findNode(id);
          if (where) list.append(html("li", {}, this.link(where, { type: "node", id }, `${bundle.elements.nodes[id]!.name} · ${model.map(where).title}`)));
        }
        el.append(heading("관련 개념", "h2"), list);
      }
      return;
    }

    // 지도 설명
    // 북마크 키는 주제와 지도를 함께 구분한다. 목차와 같은 키를 써야 양쪽 표시가 일치한다.
    const readKey = mapKey(bundle.topic.id, mapId);
    el.append(
      heading(map.title),
      html("p", { class: "meta" }, `${model.levelName(map.level)} · ${map.order} / ${model.ordered().length}`),
      html("button", { onclick: () => this.toggleMark(readKey) }, marked ? "★ 북마크됨" : "☆ 북마크"),
      para(map.summary),
    );
    if (map.detail) el.append(para(map.detail));
    const parent = model.parentOf(mapId);
    if (parent) {
      el.append(
        html("p", { class: "meta" }, "이 지도는 다음 개념을 확대한 것이다"),
        this.link(parent.map.id, { type: "node", id: parent.node.id }, `${parent.map.title} · ${bundle.elements.nodes[parent.node.id]!.name}`),
      );
    }
    const children = graphChildren(model.map(mapId));
    if (children.length) {
      const list = html("ul");
      for (const c of children) {
        list.append(html("li", {}, this.link(c.mapId, null, `${bundle.elements.nodes[c.nodeId]!.name} → ${model.map(c.mapId).title}`)));
      }
      el.append(heading("이 지도에서 확대할 수 있는 개념", "h2"), list);
    }
    const glossary = bundle.topic.glossary;
    const terms = Object.keys(glossary).filter((k) => map.summary.includes(k) || (map.detail ?? "").includes(k));
    if (terms.length) {
      const dl = html("dl");
      for (const t of terms) dl.append(html("dt", {}, t), html("dd", {}, glossary[t]!));
      el.append(heading("용어", "h2"), dl);
    }
  }

  private link(mapId: string, selection: Selection | null, text: string): HTMLAnchorElement {
    return html("a", { href: formatHash({ topic: this.model.bundle.topic.id, mapId, selection }) }, text);
  }
}

function graphDrillTarget(map: Map, nodeId: string): string | undefined {
  return map.diagram.kind === "graph" ? map.diagram.nodes.find((n) => n.id === nodeId)?.drill : undefined;
}

function graphChildren(map: Map): { nodeId: string; mapId: string }[] {
  if (map.diagram.kind !== "graph") return [];
  return map.diagram.nodes.flatMap((n) => (n.drill ? [{ nodeId: n.id, mapId: n.drill }] : []));
}

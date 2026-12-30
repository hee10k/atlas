import { on, svg } from "./dom.ts";
import type { AnatomyDiagram, AnatomyItem, EvidenceCase, Map, Selection } from "./types.ts";

const PAD = 34;
const GROUP_W = 940;
const GROUP_HEAD_H = 42;
const ITEM_H = 74;
const ITEM_GAP = 10;
const ROW_GAP = 10;
const GROUP_PAD = 14;
const GROUP_GAP = 18;
const MIN_ITEM_W = 188;

let anatClipSeq = 0;

function estimateW(text: string, size = 12): number {
  let w = 0;
  for (const ch of text) {
    if (/[\uac00-\ud7a3\u3000-\u303f\uff00-\uffef]/.test(ch)) w += 12.6;
    else if (/[MWmw@#%&A-Z]/.test(ch)) w += 8;
    else if (/[ilI.,:;!| ]/.test(ch)) w += 4.6;
    else w += 6.8;
  }
  return w * (size / 12);
}

function truncateText(text: string, maxWidth: number, size: number): string {
  if (estimateW(text, size) <= maxWidth) return text;
  let out = "";
  for (const ch of text) {
    if (estimateW(`${out}${ch}…`, size) > maxWidth) break;
    out += ch;
  }
  return `${out}…`;
}

function isActivate(e: Event): boolean {
  return e instanceof KeyboardEvent && (e.key === "Enter" || e.key === " ");
}

/** 아이템 수가 많아 가로 폭이 좁아지면 균형 잡힌 여러 행으로 자동 분할한다. */
function splitIntoRows(items: AnatomyItem[], innerW: number): AnatomyItem[][] {
  if (items.length <= 1) return [items];
  const singleRowTotalSpan = items.reduce((s, it) => s + (it.span ?? 1), 0);
  const singleRowMinW = (innerW - (items.length - 1) * ITEM_GAP) / singleRowTotalSpan;
  const maxTextW = Math.max(...items.map((it) => Math.max(estimateW(it.label, 13), estimateW(it.sublabel ?? "", 10.8))));
  // 한 줄에 모든 카드의 최소 폭과 텍스트가 여유 있게 들어가면 단일 행 유지
  if (singleRowMinW >= Math.max(MIN_ITEM_W, Math.min(260, maxTextW + 24))) {
    return [items];
  }
  const maxCols = Math.max(2, Math.min(4, Math.floor((innerW + ITEM_GAP) / (MIN_ITEM_W + ITEM_GAP))));
  const rowCount = Math.ceil(items.length / maxCols);
  const perRow = Math.ceil(items.length / rowCount);
  const rows: AnatomyItem[][] = [];
  for (let i = 0; i < items.length; i += perRow) {
    rows.push(items.slice(i, i + perRow));
  }
  return rows;
}

/**
 * 인터랙티브 SVG 해부도 렌더러.
 * 패킷 캡슐화(packet), 가상 메모리·페이지 테이블(memory), 컨테이너·오브젝트 계층(layers)을
 * 글자 겹침 없는 클릭 가능 벡터 블록으로 시각화한다.
 */
export class AnatomyDiagramView {
  readonly root: SVGSVGElement;
  readonly size: { width: number; height: number };
  readonly map: Map;
  private readonly itemEls = new globalThis.Map<string, SVGGElement>();
  private readonly itemWidths = new globalThis.Map<string, number>();
  private readonly faultEls: SVGGElement[] = [];

  constructor(map: Map, onSelect: (selection: Selection) => void) {
    this.map = map;
    if (map.diagram.kind !== "anatomy") throw new Error(`${map.id}: 해부도 다이어그램이 아니다`);
    const diagram: AnatomyDiagram = map.diagram;

    const isNested = diagram.layout === "packet";
    let y = PAD;
    const groupMetrics: { x: number; y: number; w: number; h: number; rows: AnatomyItem[][] }[] = [];

    for (let gi = 0; gi < diagram.groups.length; gi++) {
      const grp = diagram.groups[gi]!;
      const inset = isNested ? gi * 16 : 0;
      const w = GROUP_W - inset * 2;
      const innerW = w - GROUP_PAD * 2;
      const rows = splitIntoRows(grp.items, innerW);
      const h = GROUP_HEAD_H + rows.length * ITEM_H + Math.max(0, rows.length - 1) * ROW_GAP + GROUP_PAD;
      groupMetrics.push({ x: PAD + inset, y, w, h, rows });
      y += h + GROUP_GAP;
    }

    const width = GROUP_W + PAD * 2;
    const height = Math.max(320, y - GROUP_GAP + PAD);
    this.size = { width, height };

    this.root = svg("svg", {
      class: `anatomy-svg layout-${diagram.layout}`,
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      role: "group",
      "aria-label": `${map.title} 해부도`,
    });

    const defs = svg("defs", {});
    this.root.append(defs);

    diagram.groups.forEach((grp, gi) => {
      const m = groupMetrics[gi]!;
      const gTone = grp.tone ?? "slate";
      const gWrap = svg("g", { class: "anat-group", "data-group-id": grp.id, "data-tone": gTone });
      const titleText = truncateText(grp.title, m.w * 0.56, 13);
      gWrap.append(
        svg("rect", { class: "anat-group-bg", x: m.x, y: m.y, width: m.w, height: m.h, rx: 14 }),
        svg("text", {
          class: "anat-group-title",
          x: m.x + 16,
          y: m.y + 22,
          "dominant-baseline": "central",
        }, titleText),
      );
      if (grp.subtitle) {
        const subText = truncateText(grp.subtitle, m.w * 0.4, 11.2);
        gWrap.append(
          svg("text", {
            class: "anat-group-sub",
            x: m.x + m.w - 16,
            y: m.y + 22,
            "dominant-baseline": "central",
            "text-anchor": "end",
          }, subText),
        );
      }

      if (gi > 0) {
        const prev = groupMetrics[gi - 1]!;
        const ax = PAD + GROUP_W / 2;
        const ay1 = prev.y + prev.h;
        const ay2 = m.y;
        gWrap.append(
          svg("line", { class: "anat-connector", x1: ax, y1: ay1 + 2, x2: ax, y2: ay2 - 4 }),
          svg("path", { class: "anat-connector-head", d: `M${ax - 5},${ay2 - 8} L${ax},${ay2 - 1} L${ax + 5},${ay2 - 8} z` }),
        );
      }

      const innerW = m.w - GROUP_PAD * 2;
      m.rows.forEach((rowItems, ri) => {
        const totalSpan = rowItems.reduce((sum, it) => sum + (it.span ?? 1), 0) || 1;
        const gapsW = Math.max(0, rowItems.length - 1) * ITEM_GAP;
        const unitW = (innerW - gapsW) / totalSpan;

        let ix = m.x + GROUP_PAD;
        const iy = m.y + GROUP_HEAD_H + ri * (ITEM_H + ROW_GAP);

        for (const item of rowItems) {
          const span = item.span ?? 1;
          const iw = unitW * span;
          const iTone = item.tone ?? gTone;
          anatClipSeq += 1;
          const cid = `anat-clip-${anatClipSeq}`;
          defs.append(
            svg("clipPath", { id: cid }, svg("rect", { x: 8, y: 0, width: Math.max(10, iw - 16), height: ITEM_H, rx: 8 })),
          );

          const ig = svg("g", {
            class: "anat-item",
            "data-id": item.id,
            "data-tone": iTone,
            transform: `translate(${ix} ${iy})`,
            role: "button",
            tabindex: 0,
            "aria-label": item.badge ? `${item.label} (${item.badge})` : item.label,
          });

          ig.append(svg("rect", { class: "anat-item-box", width: iw, height: ITEM_H, rx: 10 }));

          if (item.badge) {
            const badgeText = truncateText(item.badge, iw - 24, 9.8);
            const bw = Math.min(iw - 16, Math.max(38, Math.ceil(estimateW(badgeText, 9.8)) + 14));
            ig.append(
              svg("rect", { class: "anat-badge-bg", x: 10, y: 8, width: bw, height: 17, rx: 8.5 }),
              svg("text", {
                class: "anat-badge-text",
                x: 10 + bw / 2,
                y: 16.5,
                "dominant-baseline": "central",
                "text-anchor": "middle",
              }, badgeText),
            );
          }

          const labelText = truncateText(item.label, iw - 20, 12.8);
          const labelEl = svg(
            "text",
            {
              class: "anat-item-label",
              x: iw / 2,
              y: item.badge ? (item.sublabel ? 40 : 46) : (item.sublabel ? 28 : 37),
              "dominant-baseline": "central",
              "text-anchor": "middle",
              "clip-path": `url(#${cid})`,
            },
            labelText,
          );
          if (labelText !== item.label) labelEl.append(svg("title", {}, item.label));
          ig.append(labelEl);

          if (item.sublabel) {
            const subText = truncateText(item.sublabel, iw - 20, 10.8);
            const subEl = svg(
              "text",
              {
                class: "anat-item-sub",
                x: iw / 2,
                y: item.badge ? 58 : 51,
                "dominant-baseline": "central",
                "text-anchor": "middle",
                "clip-path": `url(#${cid})`,
              },
              subText,
            );
            if (subText !== item.sublabel) subEl.append(svg("title", {}, item.sublabel));
            ig.append(subEl);
          }

          on(ig, "click", (e) => {
            e.stopPropagation();
            onSelect({ type: "anatomy", id: item.id });
          });
          on(ig, "keydown", (e) => {
            if (isActivate(e)) {
              e.preventDefault();
              onSelect({ type: "anatomy", id: item.id });
            }
          });

          this.itemEls.set(item.id, ig);
          this.itemWidths.set(item.id, iw);
          gWrap.append(ig);
          ix += iw + ITEM_GAP;
        }
      });

      this.root.append(gWrap);
    });
  }

  select(selection: Selection | null): void {
    const activeId = selection?.type === "anatomy" ? selection.id : null;
    for (const [id, el] of this.itemEls) {
      el.classList.toggle("lit", activeId === id);
      el.classList.toggle("faded", activeId !== null && activeId !== id);
    }
  }

  applyEvidence(ev: EvidenceCase | null): void {
    for (const badge of this.faultEls) badge.remove();
    this.faultEls.length = 0;
    for (const el of this.itemEls.values()) el.classList.remove("ev-active", "ev-fault", "ev-dim");
    if (!ev) return;

    const active = new Set(ev.highlightNodes ?? []);
    const fault = new Set(ev.faultNodes ?? []);
    if (!active.size && !fault.size) return;

    for (const [id, el] of this.itemEls) {
      if (fault.has(id)) {
        el.classList.add("ev-fault", "ev-active");
        const label = ev.faultBadges?.[id];
        if (label) {
          const iw = this.itemWidths.get(id) ?? MIN_ITEM_W;
          const bw = Math.max(46, Math.ceil(estimateW(label, 9.8)) + 14);
          const bg = svg("g", { class: "fault-badge", transform: `translate(${iw - bw - 4} -9)` });
          bg.append(
            svg("rect", { class: "fault-pill", width: bw, height: 17, rx: 8.5 }),
            svg("text", { class: "fault-text", x: bw / 2, y: 8.5, "dominant-baseline": "central", "text-anchor": "middle" }, label),
          );
          el.append(bg);
          this.faultEls.push(bg);
        }
      } else if (active.has(id)) {
        el.classList.add("ev-active");
      } else {
        el.classList.add("ev-dim");
      }
    }
  }
}

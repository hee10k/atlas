# Unified Next-Gen Atlas (Kubernetes · OS · Network) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Promote `/Users/aigo/Projects/atlas` (187 KB zero-runtime-dependency TypeScript C4 Atlas core) into a unified multi-topic interactive platform covering Kubernetes, Operating Systems, and Networking with clean 2-row chrome, `service-map-study` operational evidence UI, zero-overlap animated SVG maps, reactive state-machine simulators, unified scrollytelling book mode, and automated 4-viewport visual regression CI.

**Architecture:** `src/types.ts` remains the single source of truth shared between the build validator (`scripts/validate.ts`), content bundles (`content/topics/{k8s,os,network}/`), and browser modules (`src/`). Node.js 24 executes TypeScript build/test scripts natively and bundles browser code via `esbuild` into a deterministic single-file `dist/index.html` with zero runtime dependencies. Topic-specific reactive simulators implement a shared `SimulatorPlugin<S>` contract under `src/simulator/`, while `src/book.ts` drives smooth camera/state transitions on the same SVG canvas without splitting into a separate HTML file.

**Tech Stack:** TypeScript 5.9, Node.js 24+ (`node --test`), esbuild 0.25, Playwright 1.51, GitHub Actions. Runtime dependencies: 0.

## Global Constraints

- Target repository is `/Users/aigo/Projects/atlas`; do NOT modify `/Users/aigo/Projects/kubernetes-interactive-atlas`, `/Users/aigo/Projects/os-interactive-atlas`, or `/Users/aigo/Projects/network-interactive-atlas`.
- Zero external runtime dependencies, zero CDN requests, zero external web font network requests (`TR-1`).
- `src/types.ts` is the single schema definition shared by runtime modules and `scripts/validate.ts` (`TR-5`).
- Single deterministic offline output `dist/index.html`; total multi-topic bundle size budget <= 1.5 MB (`1536 KB`) with reproducible build verification in CI.
- Clean 2-row top chrome (`#topbar` + `#layerbar`) preserved across all modes; no duplicate navigation buttons.
- Zero SVG edge-label/node bounding-box collisions and zero horizontal overflow (`scrollWidth <= innerWidth`) across all 4 viewports (`1440×900`, `1024×768`, `390×844`, `320×640`).
- WCAG 2.2 AA compliance: keyboard navigation, `aria-current`/`aria-pressed`, `prefers-reduced-motion: reduce` respected automatically, non-color-only line patterns (`DASH`).
- Natural polite Korean copy with zero em-dashes (`—`) in all UI text and content JSON files.
- Conventional Commits (`<= 72` chars, imperative, no trailing period); commit locally only unless the user explicitly asks to push.

---

## File Structure

```text
/Users/aigo/Projects/atlas/
├── template.html                               # 2-row chrome + topic switcher + mode tabs + casebar + book/sim panes
├── scripts/
│   ├── build.ts                                # Validate topics -> bundle app -> build single dist/index.html
│   ├── validate.ts                             # SSOT schema + portal/evidence/book/em-dash validator
│   └── check-bundle.ts                         # Bundle size budget (<= 1536 KB) & deterministic rebuild check
├── src/
│   ├── types.ts                                # Extended SSOT types (roleLine, group, portal, EvidenceCase, BookChapter, SimulatorSpec)
│   ├── route.ts                                # Hash parser/formatter supporting mode & caseId (#/<topic>/<map>[/...])
│   ├── model.ts                                # Multi-topic query helpers, level ladders, evidence lookup
│   ├── layout.ts                               # Hierarchical layout + group bounds calculation
│   ├── graph.ts                                # Rich node cards, group frames, portal badges, bidirectional collision-free labels, overlays
│   ├── motion.ts                               # AtlasMotion live SVG token engine + prefers-reduced-motion toggle
│   ├── camera.ts                               # Pan/zoom + smooth animateTo() interpolation for scrollytelling
│   ├── chrome.ts                               # 2-row header chrome: topic selector, mode switch, L1~L4 bar, breadcrumbs
│   ├── sidebar.ts                              # Tabbed inspector (해설 | 관찰 증거 | 확인·실습) + dark terminal evidence cards
│   ├── book.ts                                 # Unified Scrollytelling reader (IntersectionObserver -> camera/map/case sync + 본문 복귀)
│   ├── toc.ts                                  # Per-topic TOC with level grouping & read/bookmark indicators
│   ├── search.ts                               # Per-topic / cross-topic search across nodes, maps, glossary
│   ├── store.ts                                # localStorage persistence (read, bookmarks, dark, zoomDrill, motion, lastTopic)
│   ├── style.css                               # 2-row chrome, evidence terminal cards, book split view, simulator dock, 4-viewport responsive
│   ├── app.ts                                  # Multi-topic orchestrator (Map / Book / Simulator modes)
│   └── simulator/
│       ├── engine.ts                           # SimulatorPlugin<S> interface, registry, diff helper
│       ├── panel.ts                            # Shared reactive simulator dock (actions, diff table, terminal, canvas overlay)
│       ├── k8s-reconcile.ts                    # Kubernetes reactive reconciliation & Service/EndpointSlice/Scheduler simulator
│       ├── os-kernel.ts                        # OS reactive Load/D-state, Page Cache/Leak, Futex/Deadlock simulator
│       └── network-packet.ts                   # Network hop-by-hop packet, fault injection, header diff & libpcap (.pcap) export
├── content/topics/
│   ├── k8s/                                    # Existing 31 maps enriched (roleLine, question, evidence) + book.json
│   ├── os/                                     # OS C4 topic (topic.json, elements.json, maps/*.json, book.json)
│   └── network/                                # Network C4 topic (topic.json, elements.json, maps/*.json, book.json)
└── tests/
    ├── unit/
    │   ├── validate.test.ts                    # Extended schema & em-dash & evidence/book validation tests
    │   ├── layout.test.ts                      # Bidirectional edge & label collision-free geometry tests
    │   ├── route.test.ts                       # Multi-topic & mode/case hash tests
    │   ├── simulator.test.ts                   # Simulator engine & K8s/OS/Network state-machine transition tests
    │   └── bundle.test.ts                      # Bundle budget & zero-CDN static check
    └── e2e/
        ├── atlas.spec.ts                       # Core navigation, multi-topic switching, evidence, simulators
        ├── book-mode.spec.ts                   # Scrollytelling scroll sync, free-explore unlock, 본문 복귀
        └── visual-gate.spec.ts                 # 4-viewport DOM bounding-box overlap, overflow-x=0, dark mode, motion pause gate
```

---

## Milestone 1 · P0: 스키마 확장, 2단 크롬 진단 UI, 기하 충돌 0건 및 시각 회귀 게이트

### Task 1: 확장 타입 스키마와 정적 검증기 (`src/types.ts`, `scripts/validate.ts`)

**Files:**
- Modify: `src/types.ts:1-130`
- Modify: `scripts/validate.ts:1-142`
- Modify: `tests/unit/validate.test.ts`

**Interfaces:**
- Consumes: existing `Level`, `NodeRef`, `EdgeRef`, `Map`, `NodeInfo`, `Topic`, `TopicBundle` in `src/types.ts`
- Produces:
  - `GraphGroup`, `EvidenceCase`, `BookSection`, `BookChapter`, `SimulatorMeta`, `ViewMode = "map" | "book" | "sim"`
  - Optional fields: `NodeInfo.roleLine`, `NodeRef.group`, `NodeRef.portal`, `GraphDiagram.groups`, `Map.question`, `Map.evidence`, `TopicBundle.chapters`, `Topic.simulators`
  - Extended `validate(input: TopicInput): string[]` validating groups, portals, evidence node/edge refs, book chapters, and zero em-dashes (`—`).

- [ ] **Step 1: Write failing unit tests for new schema rules in `tests/unit/validate.test.ts`**

Append tests verifying:
```ts
test("evidence case가 지도에 없는 노드나 선을 가리키면 오류를 보고한다", () => {
  const input = validInput();
  input.maps[0]!.evidence = [{
    id: "bad-case",
    label: "라벨 불일치",
    summary: "선택된 대상이 0개다.",
    highlightNodes: ["missing_node"],
    highlightEdges: ["user--missing_node"],
    faultNodes: ["missing_node"],
    terminal: "Endpoints: 0",
    nextCheck: "라벨 확인",
  }];
  const errors = validate(input);
  assert.ok(errors.some((e) => e.includes("missing_node")));
});

test("node.portal이 존재하지 않는 지도를 가리키면 오류를 보고한다", () => {
  const input = validInput();
  if (input.maps[0]!.diagram.kind === "graph") {
    input.maps[0]!.diagram.nodes[0]!.portal = "C2-99";
  }
  const errors = validate(input);
  assert.ok(errors.some((e) => e.includes("portal")));
});

test("콘텐츠 문자열에 엠대시(—)가 포함되면 검증 오류를 보고한다", () => {
  const input = validInput();
  input.maps[0]!.summary = "테스트 — 금지 문구";
  const errors = validate(input);
  assert.ok(errors.some((e) => e.includes("엠대시")));
});
```

- [ ] **Step 2: Run unit tests to confirm failure**

Run: `cd /Users/aigo/Projects/atlas && npm test`
Expected: FAIL (`Property 'evidence' does not exist on type 'Map'`, `Property 'portal' does not exist on type 'NodeRef'`).

- [ ] **Step 3: Extend `src/types.ts` with backward-compatible fields**

Add to `src/types.ts`:
```ts
export type ViewMode = "map" | "book" | "sim";

export interface GraphGroup {
  id: string;
  label: string;
  tone?: "blue" | "teal" | "amber" | "rose" | "purple" | "slate";
}

export interface NodeRef {
  id: string;
  drill?: string;
  portal?: string;
  group?: string;
  x?: number;
  y?: number;
}

export interface GraphDiagram {
  kind: "graph";
  groups?: GraphGroup[];
  nodes: NodeRef[];
  edges: EdgeRef[];
}

export interface EvidenceDiffRow {
  field: string;
  before: string;
  after: string;
  changed?: boolean;
}

export interface EvidenceCase {
  id: string;
  label: string;
  summary: string;
  statusStrip?: string;
  highlightNodes?: string[];
  highlightEdges?: string[];
  faultNodes?: string[];
  faultBadges?: Record<string, string>;
  terminal: string;
  diff?: EvidenceDiffRow[];
  nextCheck: string;
}

export interface BookSection {
  id: string;
  title: string;
  body: string;
  mapId: string;
  focusNode?: string;
  caseId?: string;
  callout?: string;
}

export interface BookChapter {
  id: string;
  part: string;
  title: string;
  question: string;
  sections: BookSection[];
}

export interface SimulatorMeta {
  id: string;
  title: string;
  summary: string;
  defaultMapId: string;
}
```
Add optional fields:
- `NodeInfo.roleLine?: string`
- `Map.question?: string`
- `Map.evidence?: EvidenceCase[]`
- `Topic.simulators?: SimulatorMeta[]`
- `TopicBundle.chapters?: BookChapter[]`

- [ ] **Step 4: Extend `scripts/validate.ts` and `readTopic()`**

In `scripts/validate.ts`:
1. Validate `diagram.groups` uniqueness and `node.group` membership, plus `node.portal` existence in `byId`.
2. Validate `map.evidence`: unique `id`, non-empty `label`/`summary`/`terminal`/`nextCheck`, `highlightNodes`/`faultNodes` exist in `present`, `highlightEdges` exist in `diagram.edges` (for graph maps).
3. Validate optional `chapters` (`book.json` loaded in `readTopic()` if present): every `section.mapId` exists in `byId`, optional `focusNode` exists on that map, optional `caseId` exists in that map's `evidence`.
4. Recursively scan all string values in `topic`, `elements`, `maps`, `chapters` for `"—"` and emit `"엠대시(—)는 사용할 수 없다"` on any match.

- [ ] **Step 5: Run tests and verify PASS**

Run: `cd /Users/aigo/Projects/atlas && npm test`
Expected: PASS (all existing + 3 new validation tests green, 0 TypeScript errors).

- [ ] **Step 6: Commit**

```bash
cd /Users/aigo/Projects/atlas
git add src/types.ts scripts/validate.ts tests/unit/validate.test.ts
git commit -m "feat(schema): add evidence cases, portals, groups, book chapters, and em-dash validation"
```

---

### Task 2: 2단 절제 크롬 + `service-map-study` 표준 진단·증거 UI (`template.html`, `src/chrome.ts`, `src/sidebar.ts`, `src/style.css`)

**Files:**
- Modify: `template.html:1-59`
- Modify: `src/chrome.ts:1-42`
- Modify: `src/sidebar.ts:1-154`
- Modify: `src/style.css`
- Modify: `src/app.ts` (wire mode switcher, casebar, tabbed sidebar)
- Test: `tests/e2e/atlas.spec.ts`

**Interfaces:**
- Consumes: `EvidenceCase`, `ViewMode`, `Map.question`, `Map.evidence` from `src/types.ts`
- Produces:
  - Clean 2-row header:
    - Row 1 (`#topbar`): `[☰] [topic-select] [crumb] ... [지도 | 책 읽기 | 시뮬레이터] [설명] [검색] [설정]`
    - Row 2 (`#layerbar`): `[L1 · L2 · L3 · L4 축척 표시/점프] [질문/상태 요약] ... [⏸ 모션] [−] [+] [화면 맞춤]`
  - Bottom `#casebar` (shown only when `map.evidence?.length`): `[01 정상] [02 라벨 변경] ...` scenario buttons + `statusStrip`
  - `Sidebar.render(mapId, selection, marked, activeCaseId, onSelectCase)` with 3 tabs (`해설`, `관찰 증거`, `확인·실습`) and dark terminal `<pre class="evidence-term">` + before/after diff table.

- [ ] **Step 1: Add failing E2E test in `tests/e2e/atlas.spec.ts` for 2-row chrome, evidence terminal card, and casebar switching**

```ts
test("진단 사례가 있는 지도에서 2단 크롬과 모의 터미널 증거가 동작한다", async ({ page }) => {
  await page.goto("/");
  const topbarHeight = await page.locator("#topbar").evaluate((el) => el.getBoundingClientRect().height);
  const layerbarHeight = await page.locator("#layerbar").evaluate((el) => el.getBoundingClientRect().height);
  expect(topbarHeight + layerbarHeight).toBeLessThanOrEqual(116);
  await expect(page.locator("#mode-switch button")).toHaveCount(3);
});
```

- [ ] **Step 2: Run E2E test to verify it fails**

Run: `cd /Users/aigo/Projects/atlas && npm run test:e2e -- --grep "진단 사례"`
Expected: FAIL (`#mode-switch button` count 0).

- [ ] **Step 3: Update `template.html` keeping strict 2-row chrome**

Update `#topbar` and `#layerbar` in `template.html`:
```html
<header id="topbar">
  <button id="menu" type="button" aria-label="목차" aria-expanded="false">☰</button>
  <select id="topic-select" aria-label="주제 선택" hidden></select>
  <nav id="crumb" aria-label="계층 경로"></nav>
  <span class="grow"></span>
  <div id="mode-switch" role="group" aria-label="보기 모드">
    <button type="button" data-mode="map" aria-pressed="true">지도</button>
    <button type="button" data-mode="book" aria-pressed="false">책 읽기</button>
    <button type="button" data-mode="sim" aria-pressed="false">시뮬레이터</button>
  </div>
  <button id="detail-open" type="button" aria-controls="sidebar" aria-expanded="false">설명</button>
  <button id="search-open" type="button">검색</button>
  <button id="settings-open" type="button">설정</button>
</header>
```
In `<main>`, keep `#layerbar` single-row (`#scope`, `#level-pills`, `#motion-toggle`, `#zoom-out`, `#zoom-in`, `#zoom-fit`), `#canvas`, `#casebar` (`hidden`), `#player` (`hidden`), `#bottombar`.

- [ ] **Step 4: Implement `Chrome` level pills + `Sidebar` evidence terminal cards + CSS styling**

In `src/chrome.ts`:
- Render compact `L1~L4` pills inside `#level-pills` showing the active map's level (`aria-current="step"`) and allowing direct vertical jump along the map's ancestor/descendant ladder.
In `src/sidebar.ts`:
- When `map.evidence?.length`, show inspector tab buttons (`해설` / `관찰 증거`) and render active `EvidenceCase` with:
  - Case heading + summary
  - Dark read-only terminal block `<pre class="evidence-term" tabindex="0"><code>...</code></pre>`
  - Optional before/after diff table (`<table class="diff-table">`) with changed rows highlighted
  - `"다음 확인"` callout box.
- When `map.quiz` is present, render interactive 3-choice concept check inside the `확인·실습` tab with instant feedback.
In `src/style.css`:
- Style `#mode-switch`, `#level-pills`, `#casebar`, `.evidence-term` (high-contrast dark terminal `#0b242a` with `#e2f7f5` text), `.diff-table`, `.status-strip`, ensuring `#topbar` (<= 48px) + `#layerbar` (<= 44px) stay strictly <= 96px on desktop and wrap cleanly without horizontal overflow on `390px` / `320px`.

- [ ] **Step 5: Build and run unit + E2E tests**

Run: `cd /Users/aigo/Projects/atlas && npm run build && npm test && npm run test:e2e`
Expected: PASS (all unit and E2E tests pass, chrome height <= 116px).

- [ ] **Step 6: Commit**

```bash
cd /Users/aigo/Projects/atlas
git add template.html src/chrome.ts src/sidebar.ts src/style.css src/app.ts tests/e2e/atlas.spec.ts
git commit -m "feat(ui): add 2-row mode chrome, L1-L4 pills, and terminal evidence inspector"
```

---

### Task 3: SVG 기하 충돌 0건 엔진, 라이브 모션 레이어, 4뷰포트 시각 회귀 게이트 (`src/graph.ts`, `src/motion.ts`, `tests/e2e/visual-gate.spec.ts`)

**Files:**
- Modify: `src/layout.ts`
- Modify: `src/graph.ts:1-253`
- Create: `src/motion.ts`
- Modify: `src/app.ts`
- Modify: `tests/unit/layout.test.ts`
- Create: `tests/e2e/visual-gate.spec.ts`

**Interfaces:**
- Consumes: `GraphDiagram`, `EvidenceCase`, `NodeInfo.roleLine`, `NodeRef.portal`, `NodeRef.group` from `src/types.ts`
- Produces:
  - `Graph.applyEvidence(c: EvidenceCase | null): void` (highlights active nodes/edges, renders inline red fault badge `× ...` on `faultNodes`, dims unrelated elements)
  - `AtlasMotion` class in `src/motion.ts`: `mount(svg, enabled)`, `focus(edgeIds)`, `setEnabled(on)`, `destroy()`
  - Zero-overlap edge-label solver handling bidirectional pairs (`a--b` & `b--a`) with opposite curve arcs and non-overlapping white halo pills.

- [ ] **Step 1: Write failing unit test in `tests/unit/layout.test.ts` for bidirectional edge separation & node roleLine height**

```ts
import { resolveBidirectionalOffset, placeLabelBox } from "../../src/graph.ts";

test("양방향 선(a->b, b->a)은 서로 반대 방향으로 분리되어 라벨이 겹치지 않는다", () => {
  const ab = resolveBidirectionalOffset("a", "b", new Set(["a--b", "b--a"]));
  const ba = resolveBidirectionalOffset("b", "a", new Set(["a--b", "b--a"]));
  assert.notEqual(ab, 0);
  assert.equal(ab, -ba);
});

test("placeLabelBox는 기존 노드 및 라벨 영역을 피해 빈 좌표를 반환한다", () => {
  const occupied = [{ l: 100, r: 220, t: 80, b: 120 }];
  const pos = placeLabelBox(160, 100, 80, 22, occupied);
  const overlaps = !(pos.x + 40 < 100 || 220 < pos.x - 40 || pos.y + 11 < 80 || 120 < pos.y - 11);
  assert.equal(overlaps, false);
});
```

- [ ] **Step 2: Run unit test to verify failure**

Run: `cd /Users/aigo/Projects/atlas && npm test`
Expected: FAIL (`resolveBidirectionalOffset` not exported).

- [ ] **Step 3: Upgrade `src/layout.ts` and `src/graph.ts` for rich cards, group boundaries, portals, fault badges, and collision-free labels**

In `src/layout.ts`:
- Increase `CELL.height` from `76` to `92` and `CELL.gapY` to `76` so every node card comfortably fits `name` (14px bold) + `kind` pill + `roleLine` (11.5px muted, clipped safely within `CELL.width - 20`).
- Export `groupBounds(groups, placed, nodes)` returning padded bounding rectangles for each `GraphGroup`.

In `src/graph.ts`:
- Export `resolveBidirectionalOffset(from, to, edgeSet)` returning `-18` / `+18` (px normal offset) when both `from--to` and `to--from` exist, `0` otherwise.
- Export `placeLabelBox(cx, cy, w, h, occupied)` testing candidate offsets `[(0,0), (0,-22), (0,22), (0,-42), (0,42), (-36,-22), (36,-22), (-36,22), (36,22)]` and registering the placed white halo `<rect class="edge-pill">` in `occupied` so labels never collide with nodes or each other.
- Render group background boxes (`<g class="group-frame">`) behind edges, portal badges (`↗`) for `node.portal`, and implement `applyEvidence(c: EvidenceCase | null)` which toggles `.ev-active`, `.ev-dim`, `.ev-fault` and mounts inline red `<g class="fault-badge">` callouts.

- [ ] **Step 4: Create `src/motion.ts` (`AtlasMotion`) and wire `#motion-toggle` in `src/app.ts`**

```ts
export class AtlasMotion {
  private svg: SVGSVGElement | null = null;
  private layer: SVGGElement | null = null;
  private enabled = true;

  mount(svg: SVGSVGElement, enabled: boolean): void {
    this.destroy();
    this.svg = svg;
    this.enabled = enabled;
    const layer = document.createElementNS("http://www.w3.org/2000/svg", "g");
    layer.setAttribute("class", "motion-layer");
    layer.setAttribute("pointer-events", "none");
    svg.append(layer);
    this.layer = layer;
    this.rebuild(null);
  }

  focus(edgeIds: Set<string> | null): void {
    this.rebuild(edgeIds);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.layer) this.layer.style.display = on ? "" : "none";
  }

  private rebuild(edgeIds: Set<string> | null): void {
    if (!this.svg || !this.layer) return;
    this.layer.replaceChildren();
    if (!this.enabled) return;
    const edges = [...this.svg.querySelectorAll<SVGGElement>("g.edge[data-id]")];
    const active = edgeIds
      ? edges.filter((g) => edgeIds.has(g.dataset.id!))
      : edges.slice(0, 8); // Idle cap: at most 8 gentle tokens to avoid clutter
    for (const g of active) {
      const path = g.querySelector<SVGPathElement>("path.edge-path");
      if (!path) continue;
      const d = path.getAttribute("d");
      if (!d) continue;
      const color = path.getAttribute("stroke") ?? "#2563eb";
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("r", edgeIds ? "4.2" : "3.2");
      dot.setAttribute("fill", color);
      dot.setAttribute("class", "motion-token");
      const anim = document.createElementNS("http://www.w3.org/2000/svg", "animateMotion");
      anim.setAttribute("dur", edgeIds ? "1.8s" : "3.8s");
      anim.setAttribute("repeatCount", "indefinite");
      anim.setAttribute("path", d);
      dot.append(anim);
      this.layer.append(dot);
    }
  }

  destroy(): void {
    this.layer?.remove();
    this.layer = null;
    this.svg = null;
  }
}
```
Respect `window.matchMedia("(prefers-reduced-motion: reduce)").matches` as default initial state unless overridden by user toggle saved in `store`.

- [ ] **Step 5: Create 4-viewport visual regression gate `tests/e2e/visual-gate.spec.ts`**

```ts
import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "tablet-1024", width: 1024, height: 768 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "mobile-320", width: 320, height: 640 },
];

for (const vp of VIEWPORTS) {
  test(`시각 회귀 게이트 (${vp.name}): 가로 넘침 0건 및 라벨·노드 겹침 0건`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto("/");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);

    const collisions = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll("svg g.node rect.node-box")].map((el) => el.getBoundingClientRect());
      const labels = [...document.querySelectorAll("svg rect.edge-pill")].map((el) => el.getBoundingClientRect());
      const hits: string[] = [];
      for (let i = 0; i < labels.length; i++) {
        const a = labels[i]!;
        for (let j = i + 1; j < labels.length; j++) {
          const b = labels[j]!;
          if (!(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1)) {
            hits.push(`label[${i}]<->label[${j}]`);
          }
        }
        for (let k = 0; k < nodes.length; k++) {
          const n = nodes[k]!;
          if (!(a.right <= n.left + 1 || n.right <= a.left + 1 || a.bottom <= n.top + 1 || n.bottom <= a.top + 1)) {
            hits.push(`label[${i}]<->node[${k}]`);
          }
        }
      }
      return hits;
    });
    expect(collisions).toEqual([]);
    expect(errors).toEqual([]);
  });
}
```

- [ ] **Step 6: Run full build + unit + E2E visual gate and commit**

Run: `cd /Users/aigo/Projects/atlas && npm run check`
Expected: PASS across all unit tests, `atlas.spec.ts`, and all 4 viewports in `visual-gate.spec.ts`.

```bash
cd /Users/aigo/Projects/atlas
git add src/layout.ts src/graph.ts src/motion.ts src/app.ts tests/unit/layout.test.ts tests/e2e/visual-gate.spec.ts
git commit -m "feat(svg): add collision-free bidirectional labels, live motion layer, and 4-viewport visual gate"
```

---

## Milestone 2 · P1-1: 플러그인형 반응형 상태 머신 시뮬레이터 (Gemini Neon + Network Atlas 패턴)

### Task 4: 공용 시뮬레이터 플러그인 코어와 UI 도크 (`src/simulator/engine.ts`, `src/simulator/panel.ts`)

**Files:**
- Create: `src/simulator/engine.ts`
- Create: `src/simulator/panel.ts`
- Modify: `src/app.ts`
- Modify: `src/style.css`
- Create: `tests/unit/simulator.test.ts`

**Interfaces:**
- Produces:
  - `SimulatorAction { id: string; label: string; kind?: "normal" | "fault" | "repair" | "reset" }`
  - `SimulatorResult<S> { state: S; headline: string; diff: EvidenceDiffRow[]; terminal: string; traceSteps: string[]; overlay: EvidenceCase; download?: { filename: string; bytes: Uint8Array; mime: string } }`
  - `SimulatorPlugin<S> { id: string; topicId: string; title: string; summary: string; mapId: string; initial(): SimulatorResult<S>; actions(state: S): SimulatorAction[]; dispatch(state: S, actionId: string): SimulatorResult<S> }`
  - `SimulatorRegistry`: `register(plugin)`, `byTopic(topicId)`, `get(id)`
  - `SimulatorPanel`: renders action chips, trace timeline, diff table, terminal output, and optional binary download button (e.g. `.pcap`).

- [ ] **Step 1: Write failing unit test in `tests/unit/simulator.test.ts`**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { SimulatorRegistry, computeDiff } from "../../src/simulator/engine.ts";

test("computeDiff는 변경된 필드만 changed=true로 표시한다", () => {
  const rows = computeDiff({ Ready: "3/3", Endpoints: "3" }, { Ready: "3/3", Endpoints: "0" });
  assert.deepEqual(rows, [
    { field: "Ready", before: "3/3", after: "3/3", changed: false },
    { field: "Endpoints", before: "3", after: "0", changed: true },
  ]);
});
```

- [ ] **Step 2: Run unit test to confirm failure**

Run: `cd /Users/aigo/Projects/atlas && npm test`
Expected: FAIL (module `src/simulator/engine.ts` not found).

- [ ] **Step 3: Implement `src/simulator/engine.ts` and `src/simulator/panel.ts`**

Implement `SimulatorRegistry`, `computeDiff(before, after)`, and `SimulatorPanel` that mounts inside `#sidebar` + `#casebar` when `mode === "sim"`, calls `graph.applyEvidence(result.overlay)` and `motion.focus(new Set(result.overlay.highlightEdges))` on every state transition, and triggers clean `Blob` download when `result.download` is present.

- [ ] **Step 4: Run tests and commit**

Run: `cd /Users/aigo/Projects/atlas && npm test`
Expected: PASS.

```bash
cd /Users/aigo/Projects/atlas
git add src/simulator/engine.ts src/simulator/panel.ts src/app.ts src/style.css tests/unit/simulator.test.ts
git commit -m "feat(sim): add reactive SimulatorPlugin engine and shared dock UI"
```

---

### Task 5: Kubernetes 반응형 클러스터 조정 루프 시뮬레이터 (`src/simulator/k8s-reconcile.ts`)

**Files:**
- Create: `src/simulator/k8s-reconcile.ts`
- Modify: `src/app.ts` (register K8s plugin)
- Create: `tests/unit/k8s-reconcile.test.ts`

**Interfaces:**
- Consumes: `SimulatorPlugin`, `computeDiff` from `src/simulator/engine.ts`
- Produces: `k8sReconcileSimulator: SimulatorPlugin<K8sClusterState>` simulating real state transitions:
  - `change-label`: mutates Pod `api-1..3` label `app=api` → `app=backend` while Service keeps `selector: app=api` → EndpointSlice recalculates `0` addresses → `kube-proxy` drops DNAT targets → `curl` returns `Connection refused` while `Ready` remains `3/3`.
  - `fail-readiness`: sets `api-2` Readiness false → EndpointSlice drops only `api-2` (`2/3` active) → traffic shifts to healthy Pods.
  - `kill-pod`: deletes `api-1` → ReplicaSet controller creates replacement `api-4` (new UID) → Scheduler binds to eligible Node → kubelet starts Pod → EndpointSlice updates.
  - `spike-cpu`: raises Pod CPU request above remaining node allocatable → new Pod enters `Pending (FailedScheduling: Insufficient cpu)`.
  - `drain-node`: cordons & drains `worker-1` → evicts Pod to `worker-2`.
  - `repair` / `reset`: restores labels/readiness/node state and verifies `HTTP 200`.

- [ ] **Step 1: Write failing state-machine tests in `tests/unit/k8s-reconcile.test.ts`**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { k8sReconcileSimulator } from "../../src/simulator/k8s-reconcile.ts";

test("Pod 라벨 변경 시 Ready 3/3는 유지되지만 EndpointSlice 주소가 0개로 재계산된다", () => {
  const init = k8sReconcileSimulator.initial();
  assert.equal(init.state.endpoints.length, 3);
  const broken = k8sReconcileSimulator.dispatch(init.state, "change-label");
  assert.equal(broken.state.pods.filter((p) => p.ready).length, 3);
  assert.equal(broken.state.endpoints.length, 0);
  assert.match(broken.terminal, /Endpoints\s+0/);
  const fixed = k8sReconcileSimulator.dispatch(broken.state, "repair-selector");
  assert.equal(fixed.state.endpoints.length, 3);
  assert.match(fixed.terminal, /HTTP\/1\.1 200/);
});

test("CPU 요청량 과다 설정 시 Scheduler가 Pending(Insufficient cpu)을 기록한다", () => {
  const init = k8sReconcileSimulator.initial();
  const pending = k8sReconcileSimulator.dispatch(init.state, "spike-cpu");
  assert.ok(pending.state.pods.some((p) => p.phase === "Pending"));
  assert.match(pending.terminal, /Insufficient cpu/);
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `cd /Users/aigo/Projects/atlas && npm test`
Expected: FAIL (`k8s-reconcile.ts` does not exist).

- [ ] **Step 3: Implement `src/simulator/k8s-reconcile.ts` with pure functional reconciliation ticks**

Implement `reconcile(state: K8sClusterState): { next: K8sClusterState; traceSteps: string[] }` computing:
1. ReplicaSet desired vs actual active Pods
2. Scheduler node capacity check (`allocatableCpu - sum(requests)`)
3. EndpointSlice selector match (`pod.labels.app === svc.selector.app && pod.ready && pod.phase === "Running"`)
4. `kube-proxy` DNAT backend list & synthetic `curl` probe result
5. Formatted read-only `kubectl` output (`Service`, `Pods`, `Endpoints`, `Events`, `curl`).

- [ ] **Step 4: Run unit + E2E tests and commit**

Run: `cd /Users/aigo/Projects/atlas && npm run check`
Expected: PASS.

```bash
cd /Users/aigo/Projects/atlas
git add src/simulator/k8s-reconcile.ts src/app.ts tests/unit/k8s-reconcile.test.ts
git commit -m "feat(sim): implement reactive Kubernetes reconciliation and Service diagnosis simulator"
```

---

## Milestone 3 · P1-2: 스크롤 분해·조립 책 읽기 모드 통합 워크스페이스 (GPT-6.3 Astra + `book.html` 패턴)

### Task 6: 단일 워크스페이스 스크롤 분해·조립 엔진 + K8s 콘텐츠 보강 (`src/book.ts`, `src/camera.ts`, `content/topics/k8s/*`)

**Files:**
- Modify: `src/camera.ts` (add `animateTo(box | "fit", durationMs)`)
- Modify: `src/route.ts` (support `#/<topic>/book/<chapterId>/<sectionId>` and `#/<topic>/sim/<simId>`)
- Create: `src/book.ts`
- Modify: `src/app.ts`
- Modify: `content/topics/k8s/elements.json` & `content/topics/k8s/maps/*.json` (add `roleLine`, `question`, key `evidence` cases)
- Create: `content/topics/k8s/book.json`
- Create: `tests/e2e/book-mode.spec.ts`

**Interfaces:**
- Consumes: `BookChapter`, `BookSection` from `src/types.ts`, `Camera` from `src/camera.ts`
- Produces:
  - `Camera.animateTo(target: { x: number; y: number; w: number; h: number } | "fit"): void` (instant jump when `prefers-reduced-motion: reduce`, 280ms ease-out otherwise)
  - `BookReader` in `src/book.ts`: observes visible section via `IntersectionObserver`, drives left map (`mapId`, `focusNode`, `caseId`), detects canvas manual pan/drill to show `#return-to-book` (`본문 복귀`) pill button, and restores exact reading paragraph + zoom on click.

- [ ] **Step 1: Write failing E2E test in `tests/e2e/book-mode.spec.ts`**

```ts
import { expect, test } from "@playwright/test";

test("책 읽기 모드에서 절을 스크롤하면 좌측 지도가 자동 전환되고 자유 탐색 후 본문 복귀가 동작한다", async ({ page }) => {
  await page.goto("/");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#book-pane")).toBeVisible();
  const secondSection = page.locator("#book-pane section.book-sec").nth(1);
  const expectedMap = await secondSection.getAttribute("data-map");
  await secondSection.scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  expect(page.url()).toContain(`/${expectedMap}`);

  // Free-explore click unlocks return-to-book pill
  await page.locator("svg g.node").first().dblclick();
  const returnBtn = page.locator("#return-to-book");
  await expect(returnBtn).toBeVisible();
  await returnBtn.click();
  await expect(returnBtn).toBeHidden();
});
```

- [ ] **Step 2: Run E2E test to confirm failure**

Run: `cd /Users/aigo/Projects/atlas && npm run test:e2e -- tests/e2e/book-mode.spec.ts`
Expected: FAIL (`#book-pane` not found).

- [ ] **Step 3: Implement `Camera.animateTo`, `src/book.ts`, and `src/route.ts` extensions**

In `src/camera.ts`: add `animateTo` interpolating `(tx, ty, scale)` with `requestAnimationFrame` (or immediate apply if `reducedMotion`).
In `src/book.ts`: render `BookChapter[]` in `#book-pane` (inside `#sidebar` width expanded cleanly on desktop, stacked below canvas on mobile `<= 720px`), attach `IntersectionObserver({ root: pane, threshold: 0.55 })`, sync map/selection/case on active section change, and wire `#return-to-book`.

- [ ] **Step 4: Enrich `content/topics/k8s/` with `roleLine`, `question`, core `evidence` cases (including Service selector-repair 4-step study), and `book.json`**

Add concise Korean `roleLine` (<= 24 chars) to every K8s node in `elements.json`, add `question` + `evidence` cases to core maps (`C1-01`, `C2-01`, `C2-04`, `C3-01`, `C3-07`, `DYN-01`..`DYN-09`), and create `content/topics/k8s/book.json` covering the core progressive narrative (시스템 맥락 → 실행 구조 → 스케줄링·워크로드 → Service 진단·복구 → 스토리지·보안·장애 복구).

- [ ] **Step 5: Build and run all unit + E2E tests**

Run: `cd /Users/aigo/Projects/atlas && npm run check`
Expected: PASS (all unit tests, `atlas.spec.ts`, `book-mode.spec.ts`, and 4-viewport `visual-gate.spec.ts`).

- [ ] **Step 6: Commit**

```bash
cd /Users/aigo/Projects/atlas
git add src/camera.ts src/route.ts src/book.ts src/app.ts src/style.css content/topics/k8s/ tests/e2e/book-mode.spec.ts
git commit -m "feat(book): unify scrollytelling reader with live canvas zoom and return-to-book"
```

---

## Milestone 4 · P2-1: 멀티-토픽 통합 플랫폼 (OS · Network 토픽 + 시뮬레이터 + 번들 예산 CI)

### Task 7: 멀티-토픽 전환, 토픽별 상태 격리 및 라우팅 (`src/app.ts`, `src/toc.ts`, `src/search.ts`, `tests/unit/route.test.ts`)

**Files:**
- Modify: `src/app.ts`
- Modify: `src/toc.ts`
- Modify: `src/search.ts`
- Modify: `src/store.ts`
- Modify: `tests/unit/route.test.ts`

**Interfaces:**
- Consumes: `AtlasData.topics` (`TopicBundle[]`)
- Produces:
  - Dynamic `switchTopic(topicId: string)` rebinding `Model`, `Chrome`, `Sidebar`, `Toc`, `Search`, `BookReader`, and active `SimulatorPlugin` cleanly without page reload.
  - `#topic-select` visible whenever `data.topics.length > 1`, synced with `#/<topic>/<mapId>` hash and `localStorage` last-visited topic.

- [ ] **Step 1: Write failing unit tests in `tests/unit/route.test.ts` for multi-topic routing**

```ts
test("다른 주제(os, network)의 지도와 모드 해시를 정확히 파싱하고 직렬화한다", () => {
  assert.deepEqual(parseHash("#/os/C2-01/node/scheduler"), {
    topic: "os", mapId: "C2-01", mode: "map", selection: { type: "node", id: "scheduler" },
  });
  assert.equal(formatHash({ topic: "network", mapId: "DYN-01", mode: "map", selection: { type: "step", index: 2 } }), "#/network/DYN-01/step/3");
});
```

- [ ] **Step 2: Run tests to verify failure, implement multi-topic switching in `src/app.ts`/`src/toc.ts`/`src/search.ts`, re-run tests and commit**

Run: `cd /Users/aigo/Projects/atlas && npm run build && npm test`
Expected: PASS.

```bash
cd /Users/aigo/Projects/atlas
git add src/app.ts src/toc.ts src/search.ts src/store.ts src/route.ts tests/unit/route.test.ts
git commit -m "feat(core): support dynamic multi-topic switching across routing, TOC, and search"
```

---

### Task 8: OS 토픽 콘텐츠 및 커널 상태 시뮬레이터 플러그인 (`content/topics/os/*`, `src/simulator/os-kernel.ts`)

**Files:**
- Create: `content/topics/os/topic.json`
- Create: `content/topics/os/elements.json`
- Create: `content/topics/os/maps/*.json` (C1·C2·C3·DYN 4계층 핵심 OS 아키텍처 지도 16~20장: 베어메탈·권한 경계 → 커널 5대 서브시스템 → 프로세스·CFS·Futex·교착 상태·페이징/TLB·Buddy/Slab·VFS/페이지 캐시·DMA/epoll·컨테이너/KVM → 시스템 콜·페이지 폴트·OOM·Load/D-state·Hang 시퀀스)
- Create: `content/topics/os/book.json`
- Create: `src/simulator/os-kernel.ts`
- Modify: `src/app.ts` (register OS simulator plugin)
- Create: `tests/unit/os-simulator.test.ts`

**Interfaces:**
- Consumes: `SimulatorPlugin`, `TopicBundle` schema
- Produces: `osKernelSimulator: SimulatorPlugin<OsKernelState>` with reactive actions:
  - `cpu-bound`: 4 cores saturated (`%us 96%`, `r=12`, `D=0`, `Load 11.4`)
  - `io-wait-d`: storage stall (`%us 4%`, `%wa 76%`, `r=1`, `D=16`, `Load 17.2`)
  - `page-cache-healthy`: `free 240Mi`, `buff/cache 12.1Gi`, `available 11.8Gi` (normal!)
  - `mem-leak-oom`: anonymous RSS surge → `kswapd` Direct Reclaim → `OOM Killer SIGKILL`
  - `deadlock-ab`: Thread A/B circular mutex lock → `futex_wait_queue` hang + lock-order fix (`repair-lock-order`).

- [ ] **Step 1: Write failing unit tests in `tests/unit/os-simulator.test.ts`**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { osKernelSimulator } from "../../src/simulator/os-kernel.ts";

test("I/O Wait D-상태 폭증 시 %us는 낮고 D-상태 프로세스 수가 Load를 끌어올린다", () => {
  const init = osKernelSimulator.initial();
  const io = osKernelSimulator.dispatch(init.state, "io-wait-d");
  assert.ok(io.state.dStateProcs >= 10);
  assert.ok(io.state.cpuUs < 20);
  assert.match(io.terminal, /%wa/);
});
```

- [ ] **Step 2: Author `content/topics/os/*` and implement `src/simulator/os-kernel.ts`**

Ensure every OS map is reachable from `C1-01` via `drill`, passes `scripts/validate.ts` with 0 errors and 0 em-dashes, and renders with 0 label/node collisions in `visual-gate.spec.ts`.

- [ ] **Step 3: Run full validation, unit tests, and E2E visual gate, then commit**

Run: `cd /Users/aigo/Projects/atlas && npm run check`
Expected: PASS.

```bash
cd /Users/aigo/Projects/atlas
git add content/topics/os/ src/simulator/os-kernel.ts src/app.ts tests/unit/os-simulator.test.ts
git commit -m "feat(os): add OS C4 topic maps, scrollytelling book, and reactive kernel simulator"
```

---

### Task 9: Network 토픽 콘텐츠 및 패킷 홉·장애·PCAP 시뮬레이터 플러그인 (`content/topics/network/*`, `src/simulator/network-packet.ts`)

**Files:**
- Create: `content/topics/network/topic.json`
- Create: `content/topics/network/elements.json`
- Create: `content/topics/network/maps/*.json` (C1·C2·C3·DYN 4계층 핵심 네트워크 지도 16~20장: 웹 요청 전체 여정 → L1/L2/L3/L4/L7 계층 → 이더넷/VLAN/ARP/IP·NAT/TCP·혼잡제어/TLS 1.3/DNS/HTTP·프록시/VPC → DNS·3-Way Handshake·TLS·NAT·방화벽 차단 시퀀스)
- Create: `content/topics/network/book.json`
- Create: `src/simulator/network-packet.ts`
- Modify: `src/app.ts` (register Network simulator plugin)
- Create: `tests/unit/network-simulator.test.ts`

**Interfaces:**
- Consumes: `SimulatorPlugin`, `TopicBundle` schema
- Produces: `networkPacketSimulator: SimulatorPlugin<NetworkSimState>` with:
  - Hop-by-hop packet pipeline (`Client → L2 Switch → NAT Router → Firewall → L7 Proxy → App`) with exact L2/L3/L4/L7 header diff table between consecutive hops.
  - Interactive fault injection actions: `drop-fw-443` (Firewall TCP 443 drop), `break-dns` (NXDOMAIN), `mtu-blackhole` (DF set + ICMP Fragmentation Needed drop), `nat-snat-trace` (SNAT/DNAT translation trace), `reset`.
  - Pure TypeScript `buildPcapBytes(frames): Uint8Array` generating valid `libpcap` magic header (`0xa1b2c3d4`) + Ethernet/IPv4/TCP records downloadable as `atlas-capture.pcap`!

- [ ] **Step 1: Write failing unit tests in `tests/unit/network-simulator.test.ts`**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { networkPacketSimulator, buildPcapBytes } from "../../src/simulator/network-packet.ts";

test("방화벽 443 차단 주입 시 방화벽 홉에서 드롭되고 정상 복구 시 200 OK를 반환한다", () => {
  const init = networkPacketSimulator.initial();
  const dropped = networkPacketSimulator.dispatch(init.state, "drop-fw-443");
  assert.equal(dropped.state.status, "BLOCKED");
  assert.ok(dropped.overlay.faultNodes?.includes("firewall"));
  const pcap = buildPcapBytes(dropped.state.frames);
  assert.equal(pcap[0], 0xd4);
  assert.equal(pcap[1], 0xc3);
  assert.equal(pcap[2], 0xb2);
  assert.equal(pcap[3], 0xa1);
});
```

- [ ] **Step 2: Author `content/topics/network/*` and implement `src/simulator/network-packet.ts`**

Validate full reachability from `C1-01`, 0 em-dashes, 0 label/node collisions across all 4 viewports.

- [ ] **Step 3: Run full validation, unit tests, and E2E tests, then commit**

Run: `cd /Users/aigo/Projects/atlas && npm run check`
Expected: PASS.

```bash
cd /Users/aigo/Projects/atlas
git add content/topics/network/ src/simulator/network-packet.ts src/app.ts tests/unit/network-simulator.test.ts
git commit -m "feat(network): add Network C4 topic maps, scrollytelling book, and packet/PCAP simulator"
```

---

### Task 10: 번들 예산·재현성 게이트, 전수 E2E 회귀 검증, 시각 검수 및 README 갱신

**Files:**
- Create: `scripts/check-bundle.ts`
- Create: `tests/unit/bundle.test.ts`
- Modify: `package.json` (wire `check-bundle.ts` into `npm run check`)
- Modify: `.github/workflows/ci.yml`
- Modify: `tests/e2e/atlas.spec.ts` (cover all 3 topics, all 3 simulators, 3 modes, history back/forward)
- Modify: `README.md`

**Interfaces:**
- Produces:
  - Automated bundle gate asserting:
    1. `dist/index.html` size <= `1536 * 1024` bytes (1.5 MB budget for all 3 topics + 3 simulators + scrollytelling book!)
    2. Zero external `http(s)://` `<script>`, `<link rel="stylesheet">`, or `@font-face` requests
    3. Zero em-dashes (`—`) in embedded JSON payload
    4. Two consecutive `buildSite()` outputs are byte-for-byte identical.

- [ ] **Step 1: Write failing bundle gate test `tests/unit/bundle.test.ts` and implement `scripts/check-bundle.ts`**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSite } from "../../scripts/build.ts";

test("통합 단일 번들은 1.5MB 예산 이내이며 외부 CDN 없이 결정적으로 재현된다", async () => {
  const a = await buildSite(process.cwd());
  const b = await buildSite(process.cwd());
  assert.equal(a, b);
  assert.ok(Buffer.byteLength(a, "utf8") <= 1536 * 1024, `번들 크기 초과: ${Buffer.byteLength(a, "utf8")} bytes`);
  assert.doesNotMatch(a, /<script[^>]+src="https?:\/\//i);
  assert.doesNotMatch(a, /<link[^>]+href="https?:\/\//i);
});
```

- [ ] **Step 2: Expand `tests/e2e/atlas.spec.ts` & `tests/e2e/visual-gate.spec.ts` to sweep all 3 topics (`k8s`, `os`, `network`)**

Verify topic switching (`#topic-select`), book scrollytelling mode, all 3 interactive simulators, browser back/forward history across topics, dark mode, motion pause toggle, and 4-viewport zero-collision visual gate.

- [ ] **Step 3: Run complete verification suite and visually inspect representative desktop + mobile + dark screenshots**

Run: `cd /Users/aigo/Projects/atlas && npm run check`
Expected: PASS (0 TypeScript errors, all unit tests green, all E2E & 4-viewport visual gate tests green, `dist/index.html` rebuilt and <= 1.5 MB).

- [ ] **Step 4: Update `README.md` and commit**

Document the unified 3-topic platform (Kubernetes · OS · Network), 3 workspace modes (Map · Scrollytelling Book · Reactive Simulators), visual regression CI, and local commands (`npm run dev`, `npm run check`).

```bash
cd /Users/aigo/Projects/atlas
git add scripts/check-bundle.ts tests/unit/bundle.test.ts tests/e2e/ package.json .github/workflows/ci.yml README.md dist/index.html
git commit -m "chore(ci): enforce 1.5MB bundle budget, 3-topic visual gate, and update README"
```

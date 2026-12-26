import { AnatomyDiagramView } from "./anatomy-diagram.ts";
import { BookReader } from "./book.ts";
import { Camera } from "./camera.ts";
import { clear } from "./dom.ts";
import { Graph, type ParentContextInfo } from "./graph.ts";
import { Hud } from "./hud.ts";
import { uiIcon } from "./icons.ts";
import { Model } from "./model.ts";
import { AtlasMotion } from "./motion.ts";
import { OverlayManager } from "./overlay.ts";
import { formatBookHash, formatHash, parseBookHash, parseHash, parseSimHash } from "./route.ts";
import { Search } from "./search.ts";
import { Sequence, startPlayback } from "./sequence.ts";
import { Sidebar } from "./sidebar.ts";
import { simulatorRegistry } from "./simulator/engine.ts";
import { k8sReconcileSimulator } from "./simulator/k8s-reconcile.ts";
import { networkPacketSimulator } from "./simulator/network-packet.ts";
import { osKernelSimulator } from "./simulator/os-kernel.ts";
import { SimulatorPanel } from "./simulator/panel.ts";
import { StateDiagramView } from "./state-diagram.ts";
import { mapKey, store } from "./store.ts";
import { TreeDrawer } from "./tree.ts";
import { edgeId, type AtlasData, type EvidenceCase, type Map, type Selection, type TopicBundle, type ViewMode } from "./types.ts";

const data: AtlasData = JSON.parse(document.getElementById("atlas-data")!.textContent!);
const defaultBundle = data.topics[0]!;

function findTopicBundle(topicId: string | undefined): TopicBundle | undefined {
  if (!topicId) return undefined;
  return data.topics.find((t) => t.topic.id === topicId);
}

function rootRoute(bundle: TopicBundle): { topic: string; mapId: string; selection: Selection | null } {
  return { topic: bundle.topic.id, mapId: bundle.topic.root, selection: null };
}

const workspaceEl = document.getElementById("workspace")!;
const canvas = document.getElementById("canvas")!;
const world = document.getElementById("world")!;
const player = document.getElementById("player")!;
const stepRange = document.getElementById("step-range") as HTMLInputElement;
const stepLabel = document.getElementById("step-label")!;
const playButton = document.getElementById("play") as HTMLButtonElement;
const speedSelect = document.getElementById("speed") as HTMLSelectElement;
const sidebarEl = document.getElementById("sidebar")!;
const sidebarBodyEl = document.getElementById("sidebar-body")!;
const sidebarEyebrowEl = document.getElementById("sidebar-eyebrow")!;
const sidebarPinBtn = document.getElementById("sidebar-pin") as HTMLButtonElement;
const sidebarCloseBtn = document.getElementById("sidebar-close") as HTMLButtonElement;
const detailToggle = document.getElementById("detail-open") as HTMLButtonElement;
const treeOpenBtn = document.getElementById("tree-open") as HTMLButtonElement;
const topicBtn = document.getElementById("topic-btn") as HTMLButtonElement;
const topicMenuEl = document.getElementById("topic-menu")!;
const settingsOpenBtn = document.getElementById("settings-open") as HTMLButtonElement;
const settingsEl = document.getElementById("settings")!;
const searchOpenBtn = document.getElementById("search-open") as HTMLButtonElement;
const themeToggleBtn = document.getElementById("theme-toggle") as HTMLButtonElement;
const motionToggleBtn = document.getElementById("motion-toggle") as HTMLButtonElement;
const casebarEl = document.getElementById("casebar")!;
const returnToBookBtn = document.getElementById("return-to-book") as HTMLButtonElement;

let model = new Model(findTopicBundle(store.lastTopic()) ?? defaultBundle);
const motion = new AtlasMotion();
let currentMap: Map | undefined;
let graph: Graph | null = null;
let sequence: Sequence | null = null;
let stateView: StateDiagramView | null = null;
let anatomyView: AnatomyDiagramView | null = null;
let camera: Camera | null = null;
let selection: Selection | null = null;
let stopPlayback: (() => void) | null = null;
let viewMode: ViewMode = "map";
let activeCaseId: string | null = null;
let preSimRoute: { hash: string; targetMapId: string } | null = null;
let isBookSync = false;
let isSimInit = false;
let bookSectionOverlay: { mapId: string; focusNode?: string; caseId?: string } | null = null;
let pendingEntrance: "in" | "out" | null = null;
let pendingPulseNodeId: string | null = null;
let darkEnabled = store.settings().dark;
let motionEnabled = store.settings().motion ?? !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let inspectorPinned = Boolean(store.settings().pinnedInspector);
let inspectorOpen = false;
let wheelInCount = 0;
let wheelOutCount = 0;

function isCompactViewport(): boolean {
  return window.matchMedia("(max-width: 960px)").matches;
}

/** 지도 모드에서 인스펙터가 고정 도킹 상태인지(또는 책/시뮬레이터 렌즈로 도킹 중인지) 반환한다. */
function isInspectorDocked(): boolean {
  if (!inspectorOpen) return false;
  if (isCompactViewport()) return false;
  return viewMode === "book" || viewMode === "sim" || inspectorPinned;
}

function syncInspectorLayout(refitCamera = true): void {
  const docked = isInspectorDocked();
  sidebarEl.classList.toggle("closed", !inspectorOpen);
  sidebarEl.classList.toggle("docked", docked);
  sidebarEl.classList.toggle("floating", inspectorOpen && !docked);
  workspaceEl.classList.toggle("inspector-docked", docked);
  workspaceEl.classList.toggle("mode-book", viewMode === "book");
  workspaceEl.classList.toggle("mode-sim", viewMode === "sim");

  sidebarPinBtn.hidden = viewMode !== "map" || isCompactViewport();
  sidebarPinBtn.setAttribute("aria-pressed", String(inspectorPinned));
  sidebarPinBtn.title = inspectorPinned ? "고정 해제 (자동 닫힘 모드로 전환)" : "패널 고정 (지도 옆에 비겹침 도킹)";
  sidebarPinBtn.setAttribute("aria-label", inspectorPinned ? "패널 고정 해제" : "패널 고정");

  if (viewMode === "book") sidebarEyebrowEl.textContent = "책 읽기 렌즈";
  else if (viewMode === "sim") sidebarEyebrowEl.textContent = "라이브 시뮬레이션";
  else if (selection?.type === "node") sidebarEyebrowEl.textContent = "노드 상세";
  else if (selection?.type === "edge") sidebarEyebrowEl.textContent = "연결 관계";
  else if (selection?.type === "state") sidebarEyebrowEl.textContent = "상태 상세";
  else if (selection?.type === "transition") sidebarEyebrowEl.textContent = "상태 전이";
  else if (selection?.type === "anatomy") sidebarEyebrowEl.textContent = "구조 해부";
  else sidebarEyebrowEl.textContent = "지도 해설";

  hud.syncDetailButton(inspectorOpen);
  if (refitCamera && camera) {
    requestAnimationFrame(() => {
      camera?.fit();
      hud.updateMinimapViewport(camera);
    });
  } else if (refitCamera && sequence) {
    requestAnimationFrame(() => fitSequence());
  }
}

function openInspector(focusFirst = false): void {
  const wasDocked = isInspectorDocked();
  inspectorOpen = true;
  if (!isInspectorDocked()) overlays.closeOthers("inspector");
  syncInspectorLayout(wasDocked !== isInspectorDocked());
  if (focusFirst) {
    const target = sidebarEl.querySelector<HTMLElement>("button, [tabindex='0'], a");
    target?.focus();
  }
}

function closeInspector(): void {
  if (!inspectorOpen) return;
  const wasDocked = isInspectorDocked();
  inspectorOpen = false;
  if (viewMode === "book" || viewMode === "sim") {
    setMode("map");
    return;
  }
  syncInspectorLayout(wasDocked);
}

function clearSelection(): void {
  if (!currentMap || selection === null) return;
  selection = null;
  history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection: null }));
  syncGraphOverlay();
  syncSide();
  syncInspectorLayout(false);
}

function exitBookLock(): void {
  if (viewMode === "book" && !isBookSync) {
    bookReader.markExploring();
    bookSectionOverlay = null;
  }
}

function go(mapId: string, next: Selection | null = null): void {
  exitBookLock();
  location.hash = formatHash({ topic: model.bundle.topic.id, mapId, selection: next });
}

function goQuietly(mapId: string, next: Selection): void {
  history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId, selection: next }));
  render();
}

function stop(): void {
  stopPlayback?.();
  stopPlayback = null;
  syncPlayButton(false);
}

function syncPlayButton(playing: boolean): void {
  playButton.replaceChildren(uiIcon(playing ? "pause" : "play", 13), document.createTextNode(playing ? "일시정지" : "재생"));
}

function fitSequence(): void {
  if (!sequence) return;
  const { clientWidth: cw, clientHeight: ch } = canvas;
  if (cw <= 0 || ch <= 0) return;
  const padTop = 76;
  const padBottom = 92;
  const availW = Math.max(120, cw - 64);
  const availH = Math.max(120, ch - padTop - padBottom);
  const fit = Math.min(availW / sequence.size.width, availH / sequence.size.height, 1.35);
  world.style.transform = `translate(${(cw - sequence.size.width * fit) / 2}px, ${padTop + (availH - sequence.size.height * fit) / 2}px) scale(${fit})`;
}

/** 현재 지도에서 상위 C4 레이어로 부드럽게 줌아웃한다. */
function zoomOutToParent(): void {
  if (!currentMap) return;
  const parent = model.parentOf(currentMap.id);
  if (!parent) return;
  exitBookLock();
  pendingEntrance = "out";
  pendingPulseNodeId = parent.node?.id ?? null;
  wheelInCount = 0;
  wheelOutCount = 0;
  hud.showZoomHint(null);
  location.hash = formatHash({ topic: model.bundle.topic.id, mapId: parent.map.id, selection: null });
}

function bindTopic(bundle: TopicBundle): void {
  stop();
  camera?.destroy();
  camera = null;
  motion.destroy();
  graph?.destroy();
  graph = null;
  sequence = null;
  stateView = null;
  anatomyView = null;
  currentMap = undefined;
  selection = null;
  activeCaseId = null;
  preSimRoute = null;
  bookSectionOverlay = null;
  pendingEntrance = null;
  pendingPulseNodeId = null;
  wheelInCount = 0;
  wheelOutCount = 0;
  viewMode = "map";
  inspectorOpen = inspectorPinned && !isCompactViewport();
  model = new Model(bundle);
  hud.setModel(model);
  hud.syncTopic(data.topics, bundle.topic.id);
  sidebar.setModel(model);
  treeDrawer.setModel(model);
  search.setModel(model);
  bookReader.setTopic(bundle.topic.title);
  store.setLastTopic(bundle.topic.id);
  syncInspectorLayout(false);
}

function switchTopic(topicId: string): void {
  const bundle = findTopicBundle(topicId);
  if (!bundle) return;
  if (model.bundle.topic.id === bundle.topic.id && viewMode === "map") {
    hud.syncTopic(data.topics, bundle.topic.id);
    return;
  }
  const targetHash = formatHash(rootRoute(bundle));
  bindTopic(bundle);
  if (location.hash === targetHash) {
    render();
  } else {
    location.hash = targetHash;
  }
}

function fallbackToDefaultMap(): void {
  if (model.bundle.topic.id !== defaultBundle.topic.id) {
    bindTopic(defaultBundle);
  } else if (viewMode !== "map") {
    viewMode = "map";
    bookReader.deactivate();
    bookSectionOverlay = null;
    preSimRoute = null;
    hud.syncMode(viewMode);
    inspectorOpen = inspectorPinned && !isCompactViewport();
    syncInspectorLayout(false);
  }
  renderRoute(rootRoute(defaultBundle));
}

function render(): void {
  if (!isBookSync) {
    const bookRoute = parseBookHash(location.hash);
    if (bookRoute) {
      const bookBundle = findTopicBundle(bookRoute.topic);
      if (!bookBundle) {
        fallbackToDefaultMap();
        return;
      }
      if (bookBundle.topic.id !== model.bundle.topic.id) bindTopic(bookBundle);
      viewMode = "book";
      inspectorOpen = true;
      syncInspectorLayout(false);
      const entry = bookReader.activate(model.bundle.chapters ?? [], {
        chapterId: bookRoute.chapterId,
        sectionId: bookRoute.sectionId,
      });
      if (entry) {
        applyBookSection(entry.chapter.id, entry.section);
        return;
      }
      renderRoute(rootRoute(model.bundle));
      return;
    }
    const simRoute = parseSimHash(location.hash);
    if (simRoute) {
      const simBundle = findTopicBundle(simRoute.topic);
      if (!simBundle) {
        fallbackToDefaultMap();
        return;
      }
      if (simBundle.topic.id !== model.bundle.topic.id) bindTopic(simBundle);
      viewMode = "sim";
      inspectorOpen = true;
      syncInspectorLayout(false);
      bookReader.deactivate();
      bookSectionOverlay = null;
      isSimInit = true;
      try {
        simulatorPanel.activate(model.bundle.topic.id, simRoute.simId);
      } finally {
        isSimInit = false;
      }
      const activePlugin = simulatorPanel.activePlugin();
      const targetMapId = activePlugin?.mapId ?? model.bundle.topic.root;
      renderRoute({ topic: model.bundle.topic.id, mapId: targetMapId, selection: null });
      return;
    }
  }
  const parsed = parseHash(location.hash);
  if (!parsed) {
    fallbackToDefaultMap();
    return;
  }
  const targetBundle = findTopicBundle(parsed.topic);
  if (!targetBundle) {
    fallbackToDefaultMap();
    return;
  }
  if (targetBundle.topic.id !== model.bundle.topic.id) bindTopic(targetBundle);
  renderRoute(parsed);
}

function renderRoute(initialRoute: { topic: string; mapId: string; selection: Selection | null }): void {
  let route = initialRoute;
  const bundle: TopicBundle = model.bundle;
  if (!bundle.maps.some((m) => m.id === route.mapId)) route = rootRoute(bundle);
  const map = model.map(route.mapId);
  const sameMap = currentMap?.id === map.id;

  if (viewMode === "book" && !isBookSync && currentMap && !sameMap && !bookReader.isExploring()) {
    bookReader.markExploring();
    bookSectionOverlay = null;
  }

  selection = selectionOn(map, route.selection);
  if (selection === null) route = { ...route, selection: null };

  // 노드나 선을 선택하면 지도 모드에서 해설 인스펙터를 자동으로 연다.
  if (viewMode === "map" && selection !== null) {
    inspectorOpen = true;
  }

  if (sameMap) {
    syncGraphOverlay();
    stateView?.select(selection);
    anatomyView?.select(selection);
    sequence?.show(selection?.type === "step" ? selection.index : sequence.steps - 1);
    syncPlayer();
    syncHud();
    syncSide();
    syncInspectorLayout(false);
    return;
  }

  stop();
  camera?.destroy();
  camera = null;
  motion.destroy();
  graph?.destroy();
  graph = null;
  sequence = null;
  stateView = null;
  anatomyView = null;
  currentMap = map;
  canvas.dataset.mapId = map.id;
  wheelInCount = 0;
  wheelOutCount = 0;

  if (viewMode === "book" && isBookSync && bookSectionOverlay?.mapId === map.id && bookSectionOverlay.caseId) {
    activeCaseId = bookSectionOverlay.caseId;
  } else {
    activeCaseId = map.evidence?.[0]?.id ?? null;
  }

  clear(world);
  player.hidden = map.diagram.kind !== "sequence";
  if (map.diagram.kind === "sequence") {
    sequence = new Sequence(bundle, map);
    sequence.root.querySelectorAll<SVGGElement>(".msg").forEach((el, i) => {
      el.addEventListener("click", () => jumpTo(i));
      el.addEventListener("keydown", (ev) => {
        if (ev instanceof KeyboardEvent && (ev.key === "Enter" || ev.key === " ")) {
          ev.preventDefault();
          jumpTo(i);
        }
      });
    });
    world.append(sequence.root);
    hud.renderMinimap(null, null);
    fitSequence();
    sequence.show(selection?.type === "step" ? selection.index : viewMode === "book" ? sequence.steps - 1 : -1);
  } else if (map.diagram.kind === "state") {
    stateView = new StateDiagramView(map, (s) => go(map.id, s));
    world.append(stateView.root);
    camera = new Camera(canvas, world, stateView.size);
    camera.onViewChange = (view, fitScale) => hud.syncZoomPercent(view.scale, fitScale);
    camera.onCanvasClick = () => {
      overlays.closeUnpinned("outside");
      if (selection !== null && viewMode === "map") clearSelection();
    };
    stateView.select(selection);
    setupSemanticWheelZoom();
    hud.renderMinimap(null, null);
    hud.syncZoomPercent(camera.view.scale, camera.fitScale);
    if (pendingEntrance) {
      const dir = pendingEntrance;
      pendingEntrance = null;
      camera.animateEntrance(dir);
    }
  } else if (map.diagram.kind === "anatomy") {
    anatomyView = new AnatomyDiagramView(map, (s) => go(map.id, s));
    world.append(anatomyView.root);
    camera = new Camera(canvas, world, anatomyView.size);
    camera.onViewChange = (view, fitScale) => hud.syncZoomPercent(view.scale, fitScale);
    camera.onCanvasClick = () => {
      overlays.closeUnpinned("outside");
      if (selection !== null && viewMode === "map") clearSelection();
    };
    anatomyView.select(selection);
    setupSemanticWheelZoom();
    hud.renderMinimap(null, null);
    hud.syncZoomPercent(camera.view.scale, camera.fitScale);
    if (pendingEntrance) {
      const dir = pendingEntrance;
      pendingEntrance = null;
      camera.animateEntrance(dir);
    }
  } else {
    const parent = model.parentOf(map.id);
    const parentInfo: ParentContextInfo | null = parent
      ? {
          parentMapId: parent.map.id,
          parentMapTitle: parent.map.title,
          parentNodeName: (parent.node ? bundle.elements.nodes[parent.node.id]?.name : undefined) ?? parent.map.title,
          levelLabel: model.levelName(map.level),
        }
      : null;

    graph = new Graph(
      bundle,
      map,
      (s) => go(map.id, s),
      openDrill,
      (portalMapId) => go(portalMapId),
      parentInfo,
      parent ? zoomOutToParent : undefined,
    );
    sequence = null;
    world.append(graph.root);
    camera = new Camera(canvas, world, graph.size);
    camera.onViewChange = (view, fitScale) => {
      hud.syncZoomPercent(view.scale, fitScale);
      hud.updateMinimapViewport(camera);
    };
    camera.onInteract = () => {
      if (viewMode === "book" && !isBookSync) {
        exitBookLock();
        syncGraphOverlay();
        syncCasebar();
      }
    };
    camera.onCanvasClick = () => {
      overlays.closeUnpinned("outside");
      if (selection !== null && viewMode === "map") {
        clearSelection();
      }
    };
    motion.mount(graph.root, motionEnabled);
    syncGraphOverlay();
    setupSemanticWheelZoom();
    hud.renderMinimap(graph, camera);
    hud.syncZoomPercent(camera.view.scale, camera.fitScale);

    if (pendingEntrance) {
      const dir = pendingEntrance;
      pendingEntrance = null;
      camera.animateEntrance(dir);
    }
    if (pendingPulseNodeId) {
      const pulseId = pendingPulseNodeId;
      pendingPulseNodeId = null;
      graph.pulseNode(pulseId);
    }
  }

  store.markRead(mapKey(bundle.topic.id, map.id));
  store.setLastTopic(bundle.topic.id);
  syncPlayer();
  syncHud();
  syncSide();
  syncInspectorLayout(false);
  treeDrawer.render(map.id);
}

function applyBookSection(
  chapterId: string,
  section: { id: string; mapId: string; focusNode?: string; caseId?: string },
): void {
  if (viewMode !== "book") return;
  isBookSync = true;
  try {
    bookSectionOverlay = { mapId: section.mapId, focusNode: section.focusNode, caseId: section.caseId };
    const nextSel: Selection | null = !section.caseId && section.focusNode
      ? { type: "node", id: section.focusNode }
      : null;
    if (section.caseId) activeCaseId = section.caseId;
    history.replaceState(null, "", formatBookHash(model.bundle.topic.id, chapterId, section.id));
    renderRoute({ topic: model.bundle.topic.id, mapId: section.mapId, selection: nextSel });
    if (graph && camera) {
      const box = section.focusNode && !section.caseId ? graph.nodeBox(section.focusNode) : null;
      if (box) camera.animateTo(box, 280);
      else camera.animateTo("fit", 280);
    } else if (sequence) {
      sequence.show(sequence.steps - 1);
      syncPlayer();
    }
  } finally {
    isBookSync = false;
  }
}

function selectionOn(map: Map, sel: Selection | null): Selection | null {
  if (!sel) return null;
  if (sel.type === "node" || sel.type === "edge") {
    return graphIds(map).has(sel.id) ? sel : null;
  }
  if (sel.type === "step") {
    const max = map.diagram.kind === "sequence" ? map.diagram.steps.length : 0;
    return sel.index >= 0 && sel.index < max ? sel : null;
  }
  if (sel.type === "state" && map.diagram.kind === "state") {
    return map.diagram.states.some((s) => s.id === sel.id) ? sel : null;
  }
  if (sel.type === "transition" && map.diagram.kind === "state") {
    return map.diagram.transitions.some((t) => t.id === sel.id) ? sel : null;
  }
  if (sel.type === "anatomy" && map.diagram.kind === "anatomy") {
    return map.diagram.groups.some((g) => g.items.some((it) => it.id === sel.id)) ? sel : null;
  }
  return null;
}

function graphIds(map: Map): Set<string> {
  const ids = new Set<string>();
  if (map.diagram.kind !== "graph") return ids;
  for (const node of map.diagram.nodes) ids.add(node.id);
  for (const edge of map.diagram.edges) ids.add(edgeId(edge.from, edge.to));
  return ids;
}

function syncPlayer(): void {
  if (!sequence) return;
  const max = Math.max(1, sequence.steps);
  stepRange.max = String(max);
  stepRange.value = String(sequence.current + 1);
  stepRange.disabled = sequence.steps === 0;
  stepLabel.textContent = `${Math.max(0, sequence.current + 1)} / ${sequence.steps}`;
}

function syncHud(): void {
  if (!currentMap) return;
  hud.render(currentMap);
  hud.syncMode(viewMode);
  syncCasebar();
  document.title = `${currentMap.title} · Atlas`;
}

function syncCasebar(): void {
  if (!currentMap) return;
  if (viewMode === "sim") {
    hud.renderCasebar({ ...currentMap, evidence: undefined }, null, selectCase);
    simulatorPanel.renderCasebar();
    return;
  }
  if (viewMode === "book") {
    const showEvidence = Boolean(
      currentMap.evidence?.length &&
      (bookReader.isExploring() || (bookSectionOverlay?.mapId === currentMap.id && bookSectionOverlay.caseId)),
    );
    hud.renderCasebar(showEvidence ? currentMap : { ...currentMap, evidence: undefined }, activeCaseId, selectCase);
    return;
  }
  hud.renderCasebar(currentMap, activeCaseId, selectCase);
}

function currentEvidenceCase(map: Map): EvidenceCase | null {
  if (!map.evidence?.length) return null;
  if (viewMode === "book") {
    if (bookReader.isExploring()) {
      return map.evidence.find((c) => c.id === activeCaseId) ?? map.evidence[0] ?? null;
    }
    if (bookSectionOverlay?.mapId === map.id && bookSectionOverlay.caseId) {
      return map.evidence.find((c) => c.id === bookSectionOverlay!.caseId) ?? null;
    }
    return null;
  }
  if (viewMode !== "map") return null;
  return map.evidence.find((c) => c.id === activeCaseId) ?? map.evidence[0] ?? null;
}

function syncGraphOverlay(): void {
  if (!graph || !currentMap) return;
  if (viewMode === "sim") {
    const activePlugin = simulatorPanel.activePlugin();
    const simOverlay = activePlugin && currentMap.id === activePlugin.mapId ? simulatorPanel.activeOverlay() : null;
    if (selection !== null) {
      graph.applyEvidence(null);
      graph.select(selection);
      if (selection.type === "edge") {
        motion.focus(new Set([selection.id]));
      } else if (selection.type === "node") {
        const touching = new Set(model.touchingEdges(currentMap.id, selection.id).map((e) => e.id));
        motion.focus(touching);
      }
      return;
    }
    graph.select(null);
    graph.applyEvidence(simOverlay);
    motion.focus(simOverlay ? new Set(simOverlay.highlightEdges ?? []) : null);
    return;
  }
  const ev = currentEvidenceCase(currentMap);
  if (selection !== null) {
    graph.applyEvidence(null);
    graph.select(selection);
  } else {
    graph.select(null);
    graph.applyEvidence(ev);
  }
  if (selection?.type === "edge") {
    motion.focus(new Set([selection.id]));
  } else if (selection?.type === "node") {
    const touching = new Set(model.touchingEdges(currentMap.id, selection.id).map((e) => e.id));
    motion.focus(touching);
  } else if (ev?.highlightEdges?.length) {
    motion.focus(new Set(ev.highlightEdges));
  } else {
    motion.focus(null);
  }
}

function selectCase(caseId: string): void {
  if (!currentMap?.evidence?.length) return;
  activeCaseId = caseId;
  if (viewMode === "book") {
    bookSectionOverlay = { mapId: currentMap.id, caseId };
    bookReader.markExploring();
    if (selection !== null) {
      selection = null;
      history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection: null }));
    }
    syncCasebar();
    syncGraphOverlay();
    return;
  }
  if (selection !== null) {
    selection = null;
    history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection: null }));
  }
  sidebar.showTab("evidence");
  openInspector(false);
  syncCasebar();
  syncSide();
  syncGraphOverlay();
}

function setMode(next: ViewMode): void {
  const prevMode = viewMode;
  viewMode = next;
  hud.syncMode(viewMode);
  if (prevMode === "book" && viewMode !== "book") {
    bookReader.deactivate();
    bookSectionOverlay = null;
  }
  if (viewMode === "book") {
    preSimRoute = null;
    inspectorOpen = true;
    syncInspectorLayout(false);
    const entry = bookReader.activate(model.bundle.chapters ?? [], { mapId: currentMap?.id });
    if (entry && currentMap && entry.section.mapId === currentMap.id && selection === null) {
      bookSectionOverlay = { mapId: entry.section.mapId, focusNode: entry.section.focusNode, caseId: entry.section.caseId };
      if (entry.section.caseId) activeCaseId = entry.section.caseId;
    }
    if (parseSimHash(location.hash)) {
      if (entry) {
        history.replaceState(null, "", formatBookHash(model.bundle.topic.id, entry.chapter.id, entry.section.id));
      } else {
        const targetMapId = currentMap?.id ?? model.bundle.topic.root;
        history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId: targetMapId, selection }));
      }
    }
    syncCasebar();
    syncGraphOverlay();
    syncInspectorLayout(true);
    return;
  }
  if (viewMode === "sim") {
    const prevHash = location.hash;
    const prevMapId = currentMap?.id;
    inspectorOpen = true;
    syncInspectorLayout(false);
    simulatorPanel.activate(model.bundle.topic.id);
    const activePlugin = simulatorPanel.activePlugin();
    if (prevMode === "map" && activePlugin && prevMapId !== activePlugin.mapId) {
      preSimRoute = { hash: prevHash, targetMapId: activePlugin.mapId };
    } else if (prevMode !== "sim") {
      preSimRoute = null;
    }
    syncCasebar();
    syncGraphOverlay();
    syncInspectorLayout(true);
    return;
  }
  if (viewMode === "map" && prevMode === "sim" && preSimRoute) {
    const hashMapId = parseHash(location.hash)?.mapId;
    const shouldRestore = currentMap?.id === preSimRoute.targetMapId || hashMapId === preSimRoute.targetMapId;
    const restoreHash = preSimRoute.hash;
    preSimRoute = null;
    if (shouldRestore) {
      inspectorOpen = inspectorPinned && !isCompactViewport();
      history.replaceState(null, "", restoreHash);
      render();
      syncInspectorLayout(true);
      return;
    }
  } else {
    preSimRoute = null;
  }
  if (viewMode === "map" && (prevMode === "book" || prevMode === "sim") && (parseBookHash(location.hash) || parseSimHash(location.hash)) && currentMap) {
    history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection }));
  }
  if (viewMode === "map" && (prevMode === "book" || prevMode === "sim")) {
    inspectorOpen = inspectorPinned && !isCompactViewport();
  }
  syncCasebar();
  syncSide();
  syncGraphOverlay();
  syncInspectorLayout(true);
}

function syncSide(): void {
  if (!currentMap) return;
  if (viewMode === "sim") {
    simulatorPanel.sync(model.bundle.topic.id);
    return;
  }
  if (viewMode === "book") {
    bookReader.syncHighlight();
    return;
  }
  const key = mapKey(model.bundle.topic.id, currentMap.id);
  sidebar.render(currentMap.id, selection, store.isMarked(key), activeCaseId, selectCase);
}

const DRILL_MS = 380;

/** 노드의 + 버튼·더블클릭·휠 확대로 하위 C4 지도로 부드럽게 줌인한다. */
function openDrill(nodeId: string): void {
  const target = graph?.drillTarget(nodeId);
  if (!camera || !graph || !target) return;
  exitBookLock();
  overlays.closeUnpinned("program");
  pendingEntrance = "in";
  hud.showZoomHint(null);
  const reduce = !motionEnabled || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) {
    location.hash = formatHash({ topic: model.bundle.topic.id, mapId: target, selection: null });
    return;
  }
  const cam = camera;
  const at = graph.nodeCenter(nodeId);
  const start = { ...cam.view };
  const endScale = start.scale * 3.4;
  const end = {
    scale: endScale,
    x: canvas.clientWidth / 2 - at.x * endScale,
    y: canvas.clientHeight / 2 - at.y * endScale,
  };
  const t0 = performance.now();
  const tick = (now: number): void => {
    const t = Math.min(1, (now - t0) / DRILL_MS);
    const eased = 1 - Math.pow(1 - t, 3);
    cam.setView({
      scale: start.scale + (end.scale - start.scale) * eased,
      x: start.x + (end.x - start.x) * eased,
      y: start.y + (end.y - start.y) * eased,
    });
    if (t < 1) requestAnimationFrame(tick);
    else location.hash = formatHash({ topic: model.bundle.topic.id, mapId: target, selection: null });
  };
  requestAnimationFrame(tick);
}

function advance(index: number): void {
  if (!sequence || !currentMap) return;
  goQuietly(currentMap.id, { type: "step", index });
  if (index >= sequence.steps - 1) stop();
}

function jumpTo(index: number): void {
  if (!sequence || !currentMap) return;
  const wasPlaying = stopPlayback !== null;
  stop();
  go(currentMap.id, { type: "step", index });
  if (wasPlaying && index < sequence.steps - 1) play(index);
}

function play(from?: number): void {
  if (!sequence || !currentMap) return;
  const start = from ?? (sequence.current >= sequence.steps - 1 ? 0 : sequence.current);
  if (from === undefined && start !== sequence.current) go(currentMap.id, { type: "step", index: start });
  stopPlayback = startPlayback({ sequence, speedSelect, onStep: advance, from: start });
  syncPlayButton(true);
}

function applyTheme(dark: boolean): void {
  darkEnabled = dark;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  hud.syncThemeIcon(dark);
}

function syncMotion(): void {
  document.documentElement.dataset.motion = motionEnabled ? "on" : "off";
  hud.syncMotionButton(motionEnabled);
  motionOptToggle.checked = motionEnabled;
  motion.setEnabled(motionEnabled);
}

/** 양방향 시맨틱 줌: 드릴 노드 위 확대 시 하위 레이어 진입, 최소 배율(0.58×)에서 한 번 더 축소 시 상위 레이어 복귀 */
function setupSemanticWheelZoom(): void {
  if (!camera) return;
  camera.onZoom = (zoomIn, clientX, clientY) => {
    if (!zoomDrillToggle.checked || !camera || !currentMap) {
      wheelInCount = 0;
      wheelOutCount = 0;
      return;
    }

    if (zoomIn) {
      wheelOutCount = 0;
      if (camera.view.scale < camera.fitScale * 1.65) {
        wheelInCount = 0;
        return;
      }
      const target = document.elementFromPoint(clientX, clientY)?.closest<SVGGElement>(".node");
      const nodeId = target?.dataset.id;
      if (!nodeId || !graph?.drillTarget(nodeId)) {
        wheelInCount = 0;
        return;
      }
      wheelInCount += 1;
      if (wheelInCount === 1) {
        const name = model.bundle.elements.nodes[nodeId]?.name ?? nodeId;
        hud.showZoomHint(`한 번 더 확대하면 「${name}」 내부 레이어로 진입합니다`);
      } else if (wheelInCount >= 2) {
        wheelInCount = 0;
        openDrill(nodeId);
      }
      return;
    }

    // 축소 시 상위 레이어 복귀 (2단계 완충: 최소 배율 0.58× 이하에서 한 번 더 축소)
    wheelInCount = 0;
    const parent = model.parentOf(currentMap.id);
    if (!parent || camera.view.scale > camera.fitScale * 0.58) {
      wheelOutCount = 0;
      return;
    }
    wheelOutCount += 1;
    if (wheelOutCount === 1) {
      hud.showZoomHint(`한 번 더 축소하면 상위 지도(${parent.map.title})로 돌아갑니다`);
    } else if (wheelOutCount >= 2) {
      wheelOutCount = 0;
      zoomOutToParent();
    }
  };
}

// ── 컴포넌트 초기화 및 통합 OverlayManager 등록 ──────────────────────
const hud = new Hud(model, go, zoomOutToParent);
const overlays = new OverlayManager(() => {
  if (selection !== null && viewMode === "map") clearSelection();
});

const bookReader = new BookReader({
  sidebarEl: sidebarBodyEl,
  rowEl: workspaceEl,
  returnBtn: returnToBookBtn,
  topicTitle: model.bundle.topic.title,
  onSectionChange: (section, chapter) => applyBookSection(chapter.id, section),
  onBackToMap: () => setMode("map"),
});

const sidebar = new Sidebar(model, (r) => go(r.mapId, r.selection), (key) => {
  store.toggleMark(key);
  syncSide();
  if (currentMap) treeDrawer.render(currentMap.id);
});

simulatorRegistry.register(k8sReconcileSimulator);
simulatorRegistry.register(networkPacketSimulator);
simulatorRegistry.register(osKernelSimulator);
const simulatorPanel = new SimulatorPanel({
  sidebarEl: sidebarBodyEl,
  casebarEl,
  registry: simulatorRegistry,
  onResult: (result, plugin) => {
    if (viewMode !== "sim" || isSimInit) return;
    if (selection !== null) {
      selection = null;
      history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId: currentMap?.id ?? plugin.mapId, selection: null }));
    }
    if (currentMap?.id !== plugin.mapId) {
      go(plugin.mapId);
      return;
    }
    if (graph) {
      graph.select(null);
      graph.applyEvidence(result.overlay);
      motion.focus(new Set(result.overlay.highlightEdges ?? []));
    }
  },
  onBackToMap: () => setMode("map"),
});

const treeDrawer = new TreeDrawer(
  model,
  (mapId) => go(mapId),
  (mapId) => {
    const key = mapKey(model.bundle.topic.id, mapId);
    store.toggleMark(key);
    if (currentMap) treeDrawer.render(currentMap.id);
    syncSide();
  },
  () => treeOpenBtn.focus(),
);

const search = new Search(
  model,
  (mapId, nodeId) => go(mapId, nodeId ? { type: "node", id: nodeId } : null),
  () => searchOpenBtn.focus(),
);

// 모든 오버레이를 단일 접근성 관리자에 등록(바깥 클릭·focusout·ESC·포커스 복원 일관 처리)
overlays.register({
  id: "search",
  el: search.root.querySelector<HTMLElement>(".panel")!,
  trigger: searchOpenBtn,
  priority: 30,
  isOpen: () => search.isOpen(),
  close: () => search.close(),
});
overlays.register({
  id: "topic-menu",
  el: topicMenuEl,
  trigger: topicBtn,
  priority: 22,
  isOpen: () => hud.isTopicMenuOpen(),
  dismissOnFocusOut: true,
  close: () => hud.closeTopicMenu(),
});
overlays.register({
  id: "settings",
  el: settingsEl,
  trigger: settingsOpenBtn,
  priority: 20,
  isOpen: () => !settingsEl.hidden,
  dismissOnFocusOut: true,
  close: () => {
    settingsEl.hidden = true;
    settingsOpenBtn.setAttribute("aria-expanded", "false");
  },
});
overlays.register({
  id: "tree",
  el: treeDrawer.el,
  trigger: treeOpenBtn,
  priority: 15,
  isOpen: () => treeDrawer.isOpen(),
  dismissOnFocusOut: true,
  close: () => treeDrawer.close(),
});
overlays.register({
  id: "inspector",
  el: sidebarEl,
  trigger: detailToggle,
  priority: 10,
  isOpen: () => inspectorOpen,
  isPinned: () => isInspectorDocked(),
  dismissOnFocusOut: true,
  // 캔버스 노드/선/상태/해부도 클릭이나 하단 사례 버튼 클릭은 인스펙터를 열어 유지하는 의도이므로 바깥 닫기에서 제외한다.
  ignoreOutside: (target) =>
    target instanceof Element && Boolean(target.closest("g.node, g.edge, g.state-node, g.state-tr, g.anat-item, #casebar, #mode-switch")),
  close: () => {
    inspectorOpen = false;
    syncInspectorLayout(false);
  },
});

// ── 이벤트 바인딩 ─────────────────────────────────────────────────────
treeOpenBtn.addEventListener("click", () => {
  if (!treeDrawer.isOpen()) overlays.closeOthers("tree");
  treeDrawer.toggle();
});

hud.renderTopics(data.topics, model.bundle.topic.id, (topicId) => switchTopic(topicId));
topicBtn.addEventListener("click", () => {
  if (hud.isTopicMenuOpen()) {
    hud.closeTopicMenu();
  } else {
    overlays.closeOthers("topic-menu");
    hud.openTopicMenu();
  }
});

document.querySelectorAll<HTMLButtonElement>("#mode-switch button[data-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.mode as ViewMode | undefined;
    if (mode === "map" || mode === "book" || mode === "sim") setMode(mode);
  });
});

searchOpenBtn.addEventListener("click", () => {
  overlays.closeOthers("search");
  search.open();
});

themeToggleBtn.addEventListener("click", () => {
  const next = !darkEnabled;
  store.setSetting("dark", next);
  applyTheme(next);
});

const zoomDrillToggle = document.getElementById("opt-zoom-drill") as HTMLInputElement;
const motionOptToggle = document.getElementById("opt-motion") as HTMLInputElement;
zoomDrillToggle.checked = store.settings().zoomDrill;
motionOptToggle.checked = motionEnabled;

settingsOpenBtn.addEventListener("click", () => {
  const willOpen = settingsEl.hidden;
  if (willOpen) overlays.closeOthers("settings");
  settingsEl.hidden = !willOpen;
  settingsOpenBtn.setAttribute("aria-expanded", String(willOpen));
  if (willOpen) zoomDrillToggle.focus();
});

zoomDrillToggle.addEventListener("change", () => {
  store.setSetting("zoomDrill", zoomDrillToggle.checked);
});

motionOptToggle.addEventListener("change", () => {
  motionEnabled = motionOptToggle.checked;
  store.setSetting("motion", motionEnabled);
  syncMotion();
});

motionToggleBtn.addEventListener("click", () => {
  motionEnabled = !motionEnabled;
  store.setSetting("motion", motionEnabled);
  syncMotion();
});

document.getElementById("zoom-in")!.addEventListener("click", () => {
  exitBookLock();
  const c = center();
  camera?.zoomAt(c.x, c.y, 1.28);
});
document.getElementById("zoom-out")!.addEventListener("click", () => {
  exitBookLock();
  const c = center();
  camera?.zoomAt(c.x, c.y, 1 / 1.28);
});
document.getElementById("zoom-fit")!.addEventListener("click", () => {
  exitBookLock();
  camera?.animateTo("fit", 220);
});

detailToggle.addEventListener("click", () => {
  if (inspectorOpen) closeInspector();
  else openInspector(true);
});

sidebarCloseBtn.addEventListener("click", () => {
  closeInspector();
  detailToggle.focus();
});

sidebarPinBtn.addEventListener("click", () => {
  inspectorPinned = !inspectorPinned;
  store.setSetting("pinnedInspector", inspectorPinned);
  syncInspectorLayout(true);
});

function center(): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return { x: rect.left + canvas.clientWidth / 2, y: rect.top + canvas.clientHeight / 2 };
}

window.addEventListener("hashchange", render);
window.addEventListener("resize", () => {
  syncInspectorLayout(false);
  if (camera) camera.fit();
  else if (sequence) fitSequence();
});

function isTyping(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

window.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    overlays.closeOthers("search");
    search.open();
    return;
  }
  if (isTyping() || overlays.hasOpenModal()) return;
  if (e.key === "/") {
    e.preventDefault();
    overlays.closeOthers("search");
    search.open();
  } else if (e.key.toLowerCase() === "m") {
    e.preventDefault();
    if (!treeDrawer.isOpen()) overlays.closeOthers("tree");
    treeDrawer.toggle();
  } else if (e.key.toLowerCase() === "i") {
    e.preventDefault();
    if (inspectorOpen) closeInspector();
    else openInspector(true);
  } else if (e.key === "Backspace" || e.key === "[") {
    if (currentMap && model.parentOf(currentMap.id)) {
      e.preventDefault();
      zoomOutToParent();
    }
  } else if (e.key === "0") {
    e.preventDefault();
    camera?.animateTo("fit", 220);
  }
});

playButton.addEventListener("click", () => {
  if (!sequence) return;
  if (stopPlayback) stop();
  else play();
});

stepRange.addEventListener("input", () => {
  if (!sequence) return;
  jumpTo(Number(stepRange.value) - 1);
});

speedSelect.addEventListener("change", () => {
  if (!stopPlayback) return;
  stop();
  play();
});

// 초기 설정 적용: 데스크톱에서도 인스펙터는 핀 고정 시에만 열리고, 기본은 100% 풀스크린 지도다.
applyTheme(darkEnabled);
syncMotion();
syncPlayButton(false);
inspectorOpen = inspectorPinned && !isCompactViewport();
syncInspectorLayout(false);

if (!location.hash) history.replaceState(null, "", formatHash(rootRoute(model.bundle)));
render();

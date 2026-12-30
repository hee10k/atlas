import { AnatomyDiagramView } from "./anatomy-diagram.ts";
import { BookReader } from "./book.ts";
import { Camera } from "./camera.ts";
import { clear } from "./dom.ts";
import { Graph, type ParentContextInfo } from "./graph.ts";
import { Hud, type TopicMenuItem } from "./hud.ts";
import { createTopicLoader, type Manifest } from "./loader.ts";
import { html } from "./dom.ts";
import { uiIcon } from "./icons.ts";
import { Model } from "./model.ts";
import { AtlasMotion } from "./motion.ts";
import { OverlayManager } from "./overlay.ts";
import { formatBookHash, formatHash, parseBookHash, parseHash, parsePortalTarget, type BookRoute, type Route } from "./route.ts";
import { Search } from "./search.ts";
import { Sequence, startPlayback } from "./sequence.ts";
import { Sidebar } from "./sidebar.ts";
import { StateDiagramView } from "./state-diagram.ts";
import { mapKey, store } from "./store.ts";
import { TreeDrawer } from "./tree.ts";
import { edgeId, type DepthLens, type EvidenceCase, type Map, type Selection, type TopicBundle, type ViewMode } from "./types.ts";
import { WhiteboardOverlay } from "./whiteboard.ts";

const byId = (id: string) => document.getElementById(id)!;
const manifest = JSON.parse(byId("atlas-manifest").textContent!) as Manifest;
const embedded = byId("atlas-embedded");
const loader = createTopicLoader({
  manifest,
  base: document.baseURI,
  embedded: embedded ? JSON.parse(embedded.textContent!) : undefined,
});
const topicOrder = Object.keys(manifest.topics);
const DEFAULT_TOPIC_ID = topicOrder[0]!;
const topicMenu: TopicMenuItem[] = topicOrder.map((id) => {
  const { title, mapCount } = manifest.topics[id]!;
  return { id, title, mapCount };
});

interface Workspace {
  readonly bundle: TopicBundle;
  stop(): void;
  showDestination(bundle: TopicBundle, route: Route | BookRoute, push: boolean): void;
}

function rootRoute(topic: string): Route {
  return { topic, mapId: manifest.topics[topic]!.root, selection: null };
}

const loadPendingEl = byId("load-pending");
const loadPendingMessageEl = byId("load-pending-message");
const loadErrorEl = byId("load-error");
const loadErrorMessageEl = byId("load-error-message");
const loadErrorCancelBtn = byId("load-error-cancel");

const workspaceEl = byId("workspace");
const canvas = byId("canvas");
const world = byId("world");
const player = byId("player");
const stepRange = byId("step-range") as HTMLInputElement;
const stepLabel = byId("step-label");
const playButton = byId("play") as HTMLButtonElement;
const speedSelect = byId("speed") as HTMLSelectElement;
const sidebarEl = byId("sidebar");
const sidebarBodyEl = byId("sidebar-body");
const sidebarEyebrowEl = byId("sidebar-eyebrow");
const sidebarPinBtn = byId("sidebar-pin") as HTMLButtonElement;
const sidebarCloseBtn = byId("sidebar-close") as HTMLButtonElement;
const detailToggle = byId("detail-open") as HTMLButtonElement;
const treeOpenBtn = byId("tree-open") as HTMLButtonElement;
const topicBtn = byId("topic-btn") as HTMLButtonElement;
const topicMenuEl = byId("topic-menu");
const settingsOpenBtn = byId("settings-open") as HTMLButtonElement;
const settingsEl = byId("settings");
const searchOpenBtn = byId("search-open") as HTMLButtonElement;
const themeToggleBtn = byId("theme-toggle") as HTMLButtonElement;
const motionToggleBtn = byId("motion-toggle") as HTMLButtonElement;
const returnToBookBtn = byId("return-to-book") as HTMLButtonElement;
const lectureToggleBtn = byId("lecture-toggle") as HTMLButtonElement;
const lectureExitBtn = byId("lecture-exit") as HTMLButtonElement;
const lecturePrevBtn = byId("lecture-prev") as HTMLButtonElement;
const lectureNextBtn = byId("lecture-next") as HTMLButtonElement;
const wbPenBtn = byId("wb-pen") as HTMLButtonElement;
const wbClearBtn = byId("wb-clear") as HTMLButtonElement;
const legendOpenBtn = byId("legend-open") as HTMLButtonElement;
const legendPopoverEl = byId("legend-popover");

let workspace: Workspace | undefined;
let committedHash = "";
// 처음 연 주소도 불러오는 도중에 뒤로 가기 대상이 될 수 있다.
let entryIndex: number = history.state?.atlasIndex ?? 0;
let committedIndex = entryIndex;
history.replaceState({ atlasIndex: entryIndex }, "", history.state?.atlasPending ?? location.href);
let requestId = 0;
let controller: AbortController | undefined;
let retry: (() => void) | undefined;

function cancelNavigation(keepRetry = false): void {
  requestId++;
  controller?.abort();
  controller = undefined;
  if (!keepRetry) retry = undefined;
  loadPendingEl.hidden = true;
  loadErrorEl.hidden = true;
}

function commitHash(hash: string, push = false): void {
  // 주소창에서 직접 바꾼 해시는 브라우저가 이미 추가한 항목을 사용한다.
  if (push && hash !== location.hash && !history.state?.atlasPending) {
    history.pushState({ atlasIndex: ++entryIndex }, "", hash);
  } else if (hash !== location.hash || history.state?.atlasPending) {
    history.replaceState({ atlasIndex: entryIndex }, "", hash);
  }
  committedHash = hash;
  committedIndex = entryIndex;
}

async function navigate(hash: string, push = false): Promise<void> {
  cancelNavigation();
  let destination = parseHash(hash) ?? parseBookHash(hash);
  if (!destination || !topicOrder.includes(destination.topic)) {
    const last = !hash && store.lastTopic();
    destination = rootRoute(last && topicOrder.includes(last) ? last : DEFAULT_TOPIC_ID);
  }
  const topic = destination.topic;
  let bundle = workspace?.bundle;
  if (bundle?.topic.id !== topic) {
    workspace?.stop();
    // 네이티브 해시 이동도 로드가 끝날 때까지 이전 지도의 주소를 표시한다.
    if (committedHash && location.hash !== committedHash) {
      history.replaceState({ atlasIndex: entryIndex, atlasPending: hash }, "", committedHash);
    }
    const previousHash = location.hash;
    const id = requestId;
    const asset = manifest.topics[topic]!;
    const address = hash || formatHash(rootRoute(topic));
    controller = new AbortController();
    retry = () => void navigate(address, push);
    loadPendingMessageEl.textContent = `「${asset.title}」 지도를 불러오는 중입니다.`;
    loadPendingEl.hidden = false;
    try {
      bundle = await loader.load(topic, controller.signal);
    } catch {
      if (id !== requestId || location.hash !== previousHash) return;
      controller = undefined;
      loadPendingEl.hidden = true;
      loadErrorMessageEl.textContent = `「${asset.title}」 지도를 불러오지 못했습니다. ${address} (${asset.file})`;
      loadErrorCancelBtn.hidden = !workspace;
      loadErrorEl.hidden = false;
      return;
    }
    if (id !== requestId || location.hash !== previousHash) return;
    controller = undefined;
    retry = undefined;
    loadPendingEl.hidden = true;
    workspaceEl.hidden = false;
  }
  workspace ??= boot(bundle);
  workspace.showDestination(bundle, destination, push);
}

function boot(firstBundle: TopicBundle): Workspace {
  let model = new Model(firstBundle);
  const motion = new AtlasMotion();
  const whiteboard = new WhiteboardOverlay(canvas);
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
  let isBookSync = false;
  let bookSectionOverlay: {
    mapId: string;
    focusNode?: string;
    caseId?: string;
    spotlightNodes?: string[];
    spotlightEdges?: string[];
  } | null = null;
  let pendingEntrance: "in" | "out" | null = null;
  let pendingPulseNodeId: string | null = null;
  /** 실제 드릴다운 이동 이력 스택. 상위 이동 시 BFS 추정 부모 대신 직전에 내려온 지도로 정확히 복귀한다. */
  let navTrail: { mapId: string; nodeId?: string }[] = [];
  let preserveTrailOnce = false;
  let darkEnabled = store.settings().dark;
  let motionEnabled = store.settings().motion ?? !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let inspectorPinned = Boolean(store.settings().pinnedInspector);
  let depthLens: DepthLens = store.settings().depthLens ?? "practitioner";
  let lectureMode = false;
  let inspectorOpen = false;
  let wheelInCount = 0;
  let wheelOutCount = 0;

  function isCompactViewport(): boolean {
    return window.matchMedia("(max-width: 960px)").matches;
  }

  /** 지도 모드에서 인스펙터가 고정 도킹 상태인지(또는 책 읽기 렌즈로 도킹 중인지) 반환한다. */
  function isInspectorDocked(): boolean {
    if (!inspectorOpen) return false;
    if (isCompactViewport()) return false;
    return viewMode === "book" || inspectorPinned;
  }

  function syncCameraInset(refit = false): void {
    if (!camera) return;
    let inset = 0;
    if (isCompactViewport() && (inspectorOpen || viewMode === "book")) {
      const measured = sidebarEl.getBoundingClientRect().height;
      const mode = sidebarEl.dataset.sheetSize ?? "half";
      const ratio = mode === "map" ? 0.34 : mode === "read" ? 0.76 : 0.52;
      inset = measured > 80 ? measured + 10 : Math.round(window.innerHeight * ratio) + 10;
    }
    camera.setBottomInset(inset);
    if (refit) {
      camera.fit();
      hud.updateMinimapViewport(camera);
    }
  }

  function syncInspectorLayout(refitCamera = true): void {
    const docked = isInspectorDocked();
    sidebarEl.classList.toggle("closed", !inspectorOpen);
    sidebarEl.classList.toggle("docked", docked);
    sidebarEl.classList.toggle("floating", inspectorOpen && !docked);
    workspaceEl.classList.toggle("inspector-docked", docked);
    workspaceEl.classList.toggle("mode-book", viewMode === "book");

    sidebarPinBtn.hidden = viewMode !== "map" || isCompactViewport();
    sidebarPinBtn.setAttribute("aria-pressed", String(inspectorPinned));
    sidebarPinBtn.title = inspectorPinned ? "고정 해제 (다른 곳을 클릭하면 자동으로 닫힙니다)" : "패널 고정 (지도 오른쪽에 고정합니다)";
    sidebarPinBtn.setAttribute("aria-label", inspectorPinned ? "패널 고정 해제" : "패널 고정");

    if (viewMode === "book") sidebarEyebrowEl.textContent = "책 읽기 해설서";
    else if (selection?.type === "node") sidebarEyebrowEl.textContent = "노드 상세";
    else if (selection?.type === "edge") sidebarEyebrowEl.textContent = "연결 관계";
    else if (selection?.type === "state") sidebarEyebrowEl.textContent = "상태 상세";
    else if (selection?.type === "transition") sidebarEyebrowEl.textContent = "상태 전이";
    else if (selection?.type === "anatomy") sidebarEyebrowEl.textContent = "구조 해부";
    else sidebarEyebrowEl.textContent = "지도 해설";

    hud.syncDetailButton(inspectorOpen);
    if (refitCamera && camera) {
      requestAnimationFrame(() => syncCameraInset(true));
    } else if (camera) {
      syncCameraInset(false);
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
    if (viewMode === "book") {
      setMode("map");
      return;
    }
    syncInspectorLayout(wasDocked);
  }

  function clearSelection(): void {
    if (!currentMap || selection === null) return;
    cancelNavigation();
    selection = null;
    commitHash(formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection: null }));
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
    cancelNavigation();
    exitBookLock();
    renderRoute({ topic: model.bundle.topic.id, mapId, selection: next }, true);
  }

  function openPortal(rawTarget: string): void {
    const parsed = parsePortalTarget(rawTarget);
    if (!parsed) return;
    if (parsed.topic && parsed.topic !== model.bundle.topic.id) {
      if (!topicOrder.includes(parsed.topic)) return;
      void navigate(formatHash({ topic: parsed.topic, mapId: parsed.mapId, selection: null }), true);
      return;
    }
    go(parsed.mapId);
  }

  function stop(): void {
    stopPlayback?.();
    stopPlayback = null;
    syncPlayButton(false);
  }

  function syncPlayButton(playing: boolean): void {
    playButton.replaceChildren(uiIcon(playing ? "pause" : "play", 13), document.createTextNode(playing ? "일시정지" : "재생"));
  }

  /** 현재 지도에서 상위 복귀 대상을 결정한다. 실제 내려온 navTrail을 최우선 사용하고, 직접 진입(딥링크) 시 정적 트리 부모로 폴백한다. */
  function resolveActiveParent(mapId: string): { map: Map; nodeId?: string; nodeName?: string } | null {
    if (navTrail.length > 0) {
      const top = navTrail[navTrail.length - 1]!;
      try {
        const parentMap = model.map(top.mapId);
        const nodeName = top.nodeId ? model.bundle.elements.nodes[top.nodeId]?.name : undefined;
        return { map: parentMap, nodeId: top.nodeId, nodeName };
      } catch {
        navTrail = [];
      }
    }
    const fallback = model.parentOf(mapId);
    if (!fallback) return null;
    return {
      map: fallback.map,
      nodeId: fallback.node?.id,
      nodeName: fallback.node ? model.bundle.elements.nodes[fallback.node.id]?.name : undefined,
    };
  }

  /** 실제 이동 경로(navTrail)가 있으면 그 경로를 반영한 브레드크럼을 만들고, 없으면 정적 최단 경로를 돌려준다. */
  function resolveCrumbs(mapId: string): Map[] {
    if (navTrail.length === 0) return model.crumbs(mapId);
    try {
      const headPrefix = model.crumbs(navTrail[0]!.mapId).slice(0, -1);
      const trailMaps = navTrail.map((entry) => model.map(entry.mapId));
      const current = model.map(mapId);
      const combined: Map[] = [];
      const seen = new Set<string>();
      for (const m of [...headPrefix, ...trailMaps, current]) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);
        combined.push(m);
      }
      return combined;
    } catch {
      navTrail = [];
      return model.crumbs(mapId);
    }
  }

  /** 연관 시각화(같은 부모 아래 시퀀스/상태/해부도 전환) 이동 시 직전 상위 스택을 유지한다. */
  function switchRelatedView(mapId: string): void {
    preserveTrailOnce = true;
    go(mapId);
  }

  /** 브레드크럼에서 특정 조상 지도를 클릭하면 navTrail을 그 지점까지 잘라내어 일관성을 유지한다. */
  function goToCrumb(targetMapId: string): void {
    const idx = navTrail.findIndex((e) => e.mapId === targetMapId);
    if (idx >= 0) {
      navTrail = navTrail.slice(0, idx);
      preserveTrailOnce = true;
    } else {
      navTrail = [];
    }
    go(targetMapId);
  }

  /** 현재 지도에서 직전 상위 레이어로 부드럽게 줌아웃한다. */
  function zoomOutToParent(): void {
    if (!currentMap) return;
    const parent = resolveActiveParent(currentMap.id);
    if (!parent) return;
    if (navTrail.length > 0) {
      navTrail.pop();
      preserveTrailOnce = true;
    }
    pendingEntrance = "out";
    pendingPulseNodeId = parent.nodeId ?? null;
    wheelInCount = 0;
    wheelOutCount = 0;
    hud.showZoomHint(null);
    go(parent.map.id);
  }

  function bindTopic(bundle: TopicBundle): void {
    stop();
    whiteboard.clear();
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
    bookSectionOverlay = null;
    pendingEntrance = null;
    pendingPulseNodeId = null;
    navTrail = [];
    preserveTrailOnce = false;
    wheelInCount = 0;
    wheelOutCount = 0;
    viewMode = "map";
    inspectorOpen = inspectorPinned && !isCompactViewport();
    model = new Model(bundle);
    hud.setModel(model);
    hud.syncTopic(topicMenu, bundle.topic.id);
    sidebar.setModel(model);
    treeDrawer.setModel(model);
    search.setModel(model);
    bookReader.setModel(model);
    store.setLastTopic(bundle.topic.id);
    syncInspectorLayout(false);
  }

  function switchTopic(topicId: string): void {
    if (topicId === model.bundle.topic.id) {
      stayHere();
      return;
    }
    void navigate(formatHash(rootRoute(topicId)), true);
  }

  function showDestination(bundle: TopicBundle, route: Route | BookRoute, push: boolean): void {
    if (bundle !== model.bundle) bindTopic(bundle);
    if ("chapterId" in route) {
      viewMode = "book";
      byId("welcome-bar").hidden = true;
      inspectorOpen = true;
      syncInspectorLayout(false);
      const entry = bookReader.activate(bundle.chapters ?? [], route);
      if (entry) {
        applyBookSection(entry.chapter.id, entry.section);
        return;
      }
      renderRoute(rootRoute(route.topic));
      return;
    }
    if (viewMode === "book") {
      viewMode = "map";
      bookReader.deactivate();
      bookSectionOverlay = null;
      inspectorOpen = inspectorPinned && !isCompactViewport();
      syncInspectorLayout(false);
    }
    renderRoute(route, push);
  }

  function renderRoute(initialRoute: Route, push = false): void {
    let route = initialRoute;
    const bundle = model.bundle;
    if (!bundle.maps.some((m) => m.id === route.mapId)) route = rootRoute(bundle.topic.id);
    const map = model.map(route.mapId);
    const sameMap = currentMap?.id === map.id;

    if (viewMode === "book" && !isBookSync && currentMap && !sameMap && !bookReader.isExploring()) {
      bookReader.markExploring();
      bookSectionOverlay = null;
    }

    selection = selectionOn(map, route.selection);
    if (!isBookSync) commitHash(formatHash({ topic: route.topic, mapId: map.id, selection }), push);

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
    whiteboard.clear();
    camera?.destroy();
    camera = null;
    motion.destroy();
    graph?.destroy();
    graph = null;
    sequence = null;
    stateView = null;
    anatomyView = null;
    if (preserveTrailOnce) {
      preserveTrailOnce = false;
    } else {
      navTrail = [];
    }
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
      camera = new Camera(canvas, world, sequence.size);
      camera.onViewChange = (view, fitScale) => hud.syncZoomPercent(view.scale, fitScale);
      camera.onCanvasClick = () => {
        overlays.closeUnpinned("outside");
        if (selection !== null && viewMode === "map") clearSelection();
      };
      setupSemanticWheelZoom();
      hud.renderMinimap(null, null);
      hud.syncZoomPercent(camera.view.scale, camera.fitScale);
      if (pendingEntrance) {
        const dir = pendingEntrance;
        pendingEntrance = null;
        camera.animateEntrance(dir);
      }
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
      syncGraphOverlay();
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
      syncGraphOverlay();
      setupSemanticWheelZoom();
      hud.renderMinimap(null, null);
      hud.syncZoomPercent(camera.view.scale, camera.fitScale);
      if (pendingEntrance) {
        const dir = pendingEntrance;
        pendingEntrance = null;
        camera.animateEntrance(dir);
      }
    } else {
      const parent = resolveActiveParent(map.id);
      const parentInfo: ParentContextInfo | null = parent
        ? {
            parentMapId: parent.map.id,
            parentMapTitle: parent.map.title,
            parentNodeName: parent.nodeName ?? parent.map.title,
            levelLabel: model.layerName(map),
          }
        : null;

      graph = new Graph(
        bundle,
        map,
        (s) => go(map.id, s),
        openDrill,
        (portalTarget) => openPortal(portalTarget),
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
    syncInspectorLayout(isCompactViewport() && (inspectorOpen || viewMode === "book"));
    treeDrawer.render(map.id);
  }

  function applyBookSection(
    chapterId: string,
    section: {
      id: string;
      mapId: string;
      focusNode?: string;
      caseId?: string;
      spotlightNodes?: string[];
      spotlightEdges?: string[];
    },
  ): void {
    if (viewMode !== "book") return;
    cancelNavigation();
    isBookSync = true;
    try {
      bookSectionOverlay = {
        mapId: section.mapId,
        focusNode: section.focusNode,
        caseId: section.caseId,
        spotlightNodes: section.spotlightNodes,
        spotlightEdges: section.spotlightEdges,
      };
      const hasSpotlight = Boolean(section.spotlightNodes?.length);
      const nextSel: Selection | null = !section.caseId && !hasSpotlight && section.focusNode
        ? { type: "node", id: section.focusNode }
        : null;
      if (section.caseId) activeCaseId = section.caseId;
      commitHash(formatBookHash(model.bundle.topic.id, chapterId, section.id));
      renderRoute({ topic: model.bundle.topic.id, mapId: section.mapId, selection: nextSel });
      if (graph && camera) {
        const box = section.focusNode && !section.caseId && !hasSpotlight ? graph.nodeBox(section.focusNode) : null;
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
    if (sel.type === "node" && map.diagram.kind === "graph") {
      return map.diagram.nodes.some((node) => node.id === sel.id) ? sel : null;
    }
    if (sel.type === "edge" && map.diagram.kind === "graph") {
      return map.diagram.edges.some((edge) => edgeId(edge.from, edge.to) === sel.id) ? sel : null;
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
    hud.render(currentMap, {
      crumbs: resolveCrumbs(currentMap.id),
      parent: resolveActiveParent(currentMap.id),
      onCrumbClick: goToCrumb,
      onViewSwitch: switchRelatedView,
    });
    hud.syncMode(viewMode);
    hud.renderLegend(currentMap);
    syncCasebar();
    document.title = `${currentMap.title} · Atlas`;
  }

  function syncCasebar(): void {
    if (!currentMap) return;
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
    return map.evidence.find((c) => c.id === activeCaseId) ?? map.evidence[0] ?? null;
  }

  function syncGraphOverlay(): void {
    if (!currentMap) return;
    const ev = currentEvidenceCase(currentMap);
    if (stateView) {
      if (selection !== null) {
        stateView.applyEvidence(null);
        stateView.select(selection);
      } else {
        stateView.select(null);
        stateView.applyEvidence(ev);
      }
      return;
    }
    if (anatomyView) {
      if (selection !== null) {
        anatomyView.applyEvidence(null);
        anatomyView.select(selection);
      } else {
        anatomyView.select(null);
        anatomyView.applyEvidence(ev);
      }
      return;
    }
    if (!graph) return;
    const spotlight =
      selection === null &&
      !ev &&
      viewMode === "book" &&
      !bookReader.isExploring() &&
      bookSectionOverlay?.mapId === currentMap.id &&
      bookSectionOverlay.spotlightNodes?.length
        ? ({
            id: "__book_spotlight__",
            label: "",
            summary: "",
            terminal: "",
            nextCheck: "",
            highlightNodes: bookSectionOverlay.spotlightNodes,
            highlightEdges: bookSectionOverlay.spotlightEdges,
          } satisfies EvidenceCase)
        : null;

    if (selection !== null) {
      graph.applyEvidence(null);
      graph.select(selection);
    } else if (spotlight) {
      graph.select(null);
      graph.applyEvidence(spotlight);
    } else {
      graph.select(null);
      graph.applyEvidence(ev);
    }
    if (selection?.type === "edge") {
      motion.focus(new Set([selection.id]));
    } else if (selection?.type === "node") {
      const touching = new Set(model.touchingEdges(currentMap.id, selection.id).map((e) => e.id));
      motion.focus(touching);
    } else if (spotlight?.highlightEdges?.length) {
      motion.focus(new Set(spotlight.highlightEdges));
    } else if (ev?.highlightEdges?.length) {
      motion.focus(new Set(ev.highlightEdges));
    } else {
      motion.focus(null);
    }
  }

  function selectCase(caseId: string): void {
    if (!currentMap?.evidence?.length) return;
    cancelNavigation();
    activeCaseId = caseId;
    if (viewMode === "book") {
      bookSectionOverlay = { mapId: currentMap.id, caseId };
      bookReader.markExploring();
      if (selection !== null) {
        selection = null;
        commitHash(formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection: null }));
      }
      syncCasebar();
      syncGraphOverlay();
      return;
    }
    if (selection !== null) {
      selection = null;
      commitHash(formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection: null }));
    }
    if (!lectureMode) {
      sidebar.showTab("evidence");
      openInspector(false);
    }
    syncCasebar();
    syncSide();
    syncGraphOverlay();
  }

  function setMode(next: ViewMode): void {
    cancelNavigation();
    const prevMode = viewMode;
    viewMode = next;
    if (next === "book") byId("welcome-bar").hidden = true;
    hud.syncMode(viewMode);
    if (prevMode === "book" && viewMode !== "book") {
      bookReader.deactivate();
      bookSectionOverlay = null;
    }
    if (viewMode === "book") {
      dismissWelcome();
      inspectorOpen = true;
      syncInspectorLayout(false);
      const entry = bookReader.activate(model.bundle.chapters ?? [], { mapId: currentMap?.id });
      if (entry && currentMap && entry.section.mapId === currentMap.id && selection === null) {
        bookSectionOverlay = {
          mapId: entry.section.mapId,
          focusNode: entry.section.focusNode,
          caseId: entry.section.caseId,
          spotlightNodes: entry.section.spotlightNodes,
          spotlightEdges: entry.section.spotlightEdges,
        };
        if (entry.section.caseId) activeCaseId = entry.section.caseId;
      }
      syncCasebar();
      syncGraphOverlay();
      syncInspectorLayout(true);
      return;
    }
    if (viewMode === "map" && prevMode === "book" && parseBookHash(location.hash) && currentMap) {
      commitHash(formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection }));
    }
    if (viewMode === "map" && prevMode === "book") {
      inspectorOpen = inspectorPinned && !isCompactViewport();
    }
    syncCasebar();
    syncSide();
    syncGraphOverlay();
    syncInspectorLayout(true);
  }

  function syncSide(): void {
    if (!currentMap) return;
    if (viewMode === "book") {
      bookReader.syncHighlight();
      return;
    }
    const key = mapKey(model.bundle.topic.id, currentMap.id);
    sidebar.render(currentMap.id, selection, store.isMarked(key), activeCaseId, selectCase);
  }

  const DRILL_MS = 380;

  /** 노드의 + 버튼·더블클릭·휠 확대로 하위 지도로 부드럽게 줌인한다. 직전 지도를 navTrail에 기록해 정확한 상위 복귀를 보장한다. */
  function openDrill(nodeId: string): void {
    const target = graph?.drillTarget(nodeId);
    if (!camera || !graph || !target || !currentMap) return;
    cancelNavigation();
    const id = requestId;
    const mapId = currentMap.id;
    exitBookLock();
    overlays.closeUnpinned("program");

    const enter = (): void => {
      const existingIdx = navTrail.findIndex((e) => e.mapId === target);
      if (existingIdx >= 0) navTrail = navTrail.slice(0, existingIdx);
      else navTrail.push({ mapId, nodeId });
      preserveTrailOnce = true;
      pendingEntrance = "in";
      go(target);
    };
    hud.showZoomHint(null);
    const reduce = !motionEnabled || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      enter();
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
      if (id !== requestId) return;
      const t = Math.min(1, (now - t0) / DRILL_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      cam.setView({
        scale: start.scale + (end.scale - start.scale) * eased,
        x: start.x + (end.x - start.x) * eased,
        y: start.y + (end.y - start.y) * eased,
      });
      if (t < 1) requestAnimationFrame(tick);
      else enter();
    };
    requestAnimationFrame(tick);
  }

  function advance(index: number): void {
    if (!sequence || !currentMap) return;
    renderRoute({ topic: model.bundle.topic.id, mapId: currentMap.id, selection: { type: "step", index } });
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
    cancelNavigation();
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

  function applyDepthLens(next: DepthLens): void {
    depthLens = next;
    document.documentElement.dataset.depth = next;
    store.setSetting("depthLens", next);
    hud.syncDepthLens(next);
    sidebar.setDepthLens(next);
    bookReader.setDepthLens(next);
    if (viewMode === "map") syncSide();
  }

  function setLectureMode(on: boolean): void {
    lectureMode = on;
    if (on) {
      if (viewMode === "book") setMode("map");
      overlays.closeUnpinned("program");
      if (inspectorOpen) {
        inspectorOpen = false;
        syncInspectorLayout(false);
      }
      hud.syncLectureMode(true, whiteboard.isEnabled(), whiteboard.getColor());
    } else {
      whiteboard.setEnabled(false);
      whiteboard.clear();
      hud.syncLectureMode(false, false, whiteboard.getColor());
    }
    requestAnimationFrame(() => {
      camera?.fit();
      hud.updateMinimapViewport(camera);
    });
  }

  function stepLecture(delta: -1 | 1): void {
    if (sequence) {
      const nextIdx = Math.max(0, Math.min(sequence.steps - 1, sequence.current + delta));
      jumpTo(nextIdx);
      return;
    }
    const cases = currentMap?.evidence;
    if (!cases?.length) return;
    const idx = Math.max(0, cases.findIndex((c) => c.id === activeCaseId));
    const next = cases[(idx + delta + cases.length) % cases.length]!;
    activeCaseId = next.id;
    syncCasebar();
    syncGraphOverlay();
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
          hud.showZoomHint(`한 번 더 확대하면 「${name}」 내부 구조로 이동합니다.`);
        } else if (wheelInCount >= 2) {
          wheelInCount = 0;
          openDrill(nodeId);
        }
        return;
      }

      // 축소 시 직전 상위 레이어 복귀 (2단계 완충: 최소 배율 0.58× 이하에서 한 번 더 축소)
      wheelInCount = 0;
      const parent = resolveActiveParent(currentMap.id);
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

  function focusBookItem(mapId: string, nextSel: Selection): void {
    if (viewMode !== "book") return;
    cancelNavigation();
    isBookSync = true;
    try {
      bookSectionOverlay = { mapId, focusNode: nextSel.type === "node" ? nextSel.id : undefined };
      renderRoute({ topic: model.bundle.topic.id, mapId, selection: nextSel });
      if (graph && camera && nextSel.type === "node") {
        const box = graph.nodeBox(nextSel.id);
        if (box) camera.animateTo(box, 260);
      }
    } finally {
      isBookSync = false;
    }
  }

  function selectBookCase(mapId: string, caseId: string): void {
    if (viewMode !== "book") return;
    cancelNavigation();
    isBookSync = true;
    try {
      activeCaseId = caseId;
      bookSectionOverlay = { mapId, caseId };
      renderRoute({ topic: model.bundle.topic.id, mapId, selection: null });
    } finally {
      isBookSync = false;
    }
  }

  const bookReader = new BookReader({
    sidebarEl: sidebarBodyEl,
    rowEl: workspaceEl,
    returnBtn: returnToBookBtn,
    model,
    depthLens,
    onSectionChange: (section, chapter) => applyBookSection(chapter.id, section),
    onFocusItem: focusBookItem,
    onSelectCase: selectBookCase,
    onBackToMap: () => setMode("map"),
    loadGuide: (topicId, mapId) => loader.loadGuide(topicId, mapId),
  });

  const sidebar = new Sidebar(
    model,
    (r) => go(r.mapId, r.selection),
    (key) => {
      store.toggleMark(key);
      syncSide();
      if (currentMap) treeDrawer.render(currentMap.id);
    },
    openPortal,
    (topicId, mapId) => loader.loadGuide(topicId, mapId),
  );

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
    (target) => {
      const tid = target.topicId ?? model.bundle.topic.id;
      if (target.book) {
        const hash = formatBookHash(tid, target.book.chapterId, target.book.sectionId);
        void navigate(hash, true);
      } else if (tid !== model.bundle.topic.id) {
        const hash = formatHash({ topic: tid, mapId: target.mapId, selection: target.selection ?? null });
        void navigate(hash, true);
      } else {
        go(target.mapId, target.selection ?? null);
      }
    },
    () => searchOpenBtn.focus(),
    () => loader.loadSearch(),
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
    id: "legend",
    el: legendPopoverEl,
    trigger: legendOpenBtn,
    priority: 18,
    isOpen: () => hud.isLegendOpen(),
    dismissOnFocusOut: true,
    close: () => hud.closeLegend(),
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
    // 캔버스 노드/선/상태/해부도 클릭이나 하단 사례·깊이 버튼 클릭은 인스펙터를 열어 유지하는 의도이므로 바깥 닫기에서 제외한다.
    ignoreOutside: (target) =>
      target instanceof Element && Boolean(target.closest(
        "g.node, g.edge, g.state-node, g.state-tr, g.anat-item, g.portal-badge, #casebar, #mode-switch, #depth-switch, .topic-wrap, .load-notice",
      )),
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

  hud.renderTopics(topicMenu, model.bundle.topic.id, (topicId) => switchTopic(topicId));
  topicBtn.addEventListener("click", () => {
    if (hud.isTopicMenuOpen()) {
      hud.closeTopicMenu();
    } else {
      hud.openTopicMenu();
    }
  });

  document.querySelectorAll<HTMLButtonElement>("#mode-switch button[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.mode as ViewMode | undefined;
      if (mode === "map" || mode === "book") setMode(mode);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("#depth-switch button[data-depth]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const d = btn.dataset.depth as DepthLens | undefined;
      if (d === "beginner" || d === "practitioner" || d === "expert") applyDepthLens(d);
    });
  });

  lectureToggleBtn.addEventListener("click", () => setLectureMode(!lectureMode));
  lectureExitBtn.addEventListener("click", () => setLectureMode(false));
  lecturePrevBtn.addEventListener("click", () => stepLecture(-1));
  lectureNextBtn.addEventListener("click", () => stepLecture(1));

  wbPenBtn.addEventListener("click", () => {
    const next = !whiteboard.isEnabled();
    whiteboard.setEnabled(next);
    hud.syncLectureMode(lectureMode, next, whiteboard.getColor());
  });
  document.querySelectorAll<HTMLButtonElement>(".wb-swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      const color = sw.dataset.color ?? "#ef4444";
      whiteboard.setColor(color);
      whiteboard.setEnabled(true);
      hud.syncLectureMode(lectureMode, true, color);
    });
  });
  const welcomeBar = byId("welcome-bar");
  const helpModal = byId("help-modal");
  const progressModal = byId("progress-modal");
  const progressBody = byId("progress-body");
  const progressStatus = byId("progress-status");
  const dismissWelcome = (): void => {
    if (!welcomeBar.hidden) welcomeBar.hidden = true;
    store.setSetting("dismissedWelcome", true);
  };
  if (!store.settings().dismissedWelcome && viewMode === "map" && !parseBookHash(location.hash)) {
    welcomeBar.hidden = false;
  }
  byId("welcome-book")?.addEventListener("click", () => {
    dismissWelcome();
    setMode("book");
  });
  byId("welcome-close")?.addEventListener("click", dismissWelcome);

  // 호버·포커스 의도가 있을 때만 현재 지도의 해설 청크를 미리 불러온다(초기 로드 네트워크 무영향).
  const prefetchCurrentGuide = (): void => {
    if (currentMap) void loader.loadGuide(model.bundle.topic.id, currentMap.id).catch(() => {});
  };
  for (const ev of ["mouseover", "focusin"] as const) {
    canvas.addEventListener(ev, (e) => {
      if (viewMode === "map" && e.target instanceof Element && e.target.closest("g.node,g.edge")) prefetchCurrentGuide();
    }, ev === "mouseover" ? { passive: true } : undefined);
  }
  detailToggle.addEventListener("pointerenter", prefetchCurrentGuide, { passive: true });

  // 모바일 3단 시트 높이 토글
  const sheetBtns = document.querySelectorAll<HTMLButtonElement>("#mobile-sheet-size button[data-sheet-size]");
  sheetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      sidebarEl.dataset.sheetSize = btn.dataset.sheetSize ?? "half";
      sheetBtns.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      requestAnimationFrame(() => syncCameraInset(true));
    });
  });

  // 현재 위치 링크 복사
  byId("share-link")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      hud.showZoomHint("현재 위치 링크를 복사했습니다");
    } catch {
      hud.showZoomHint("주소창의 링크를 직접 복사해 주세요");
    }
  });

  // 단축키 안내 및 학습 진도·백업 모달
  const renderProgress = (): void => {
    const s = store.summary();
    progressBody.replaceChildren(...topicMenu.map((t) => {
      const p = `${t.id}/`;
      const readCount = s.read.filter((k) => k.startsWith(p)).length;
      const doneCount = Object.entries(s.mastery).filter(([k, v]) => v === "done" && k.startsWith(p)).length;
      const wrongCount = s.wrongQuizzes.filter((k) => k.startsWith(p)).length;
      const pct = t.mapCount ? Math.round((readCount / t.mapCount) * 100) : 0;
      return html("div", { class: "progress-row" }, html("strong", {}, t.title), html("span", { class: "meta" }, `열람 ${readCount}/${t.mapCount} (${pct}%) · 완료 ${doneCount} · 오답 ${wrongCount}`));
    }));
    progressStatus.textContent = "";
  };
  const helpList = byId("help-list");
  const openHelp = (): void => {
    if (!helpList.childElementCount) {
      for (const [k, d] of [
        ["/ · Ctrl+K", "통합·책 검색"],
        ["M / I / 0", "목차 / 해설 / 맞춤"],
        ["Backspace · [", "상위 지도"],
        ["Alt+← / →", "책 이전/다음 절"],
        ["P / D / Ctrl+Z / C", "강의 / 펜 / 취소 / 지우기"],
        ["← / →", "강의 사례/단계"],
        ["? / Esc", "도움말 / 닫기"],
      ]) helpList.append(html("dt", {}, html("kbd", {}, k)), html("dd", {}, d));
    }
    overlays.closeOthers("help");
    helpModal.hidden = false;
  };
  const closeModals = (): void => {
    helpModal.hidden = progressModal.hidden = true;
  };
  byId("help-open")?.addEventListener("click", openHelp);
  byId("progress-open")?.addEventListener("click", () => {
    overlays.closeOthers("settings");
    renderProgress();
    progressModal.hidden = false;
  });
  for (const [id, modal, priority] of [["help", helpModal, 35], ["progress", progressModal, 34]] as const) {
    const close = (): void => { modal.hidden = true; };
    byId(`${id}-close`)?.addEventListener("click", close);
    modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
    overlays.register({
      id,
      el: modal.querySelector<HTMLElement>(".modal-panel")!,
      trigger: settingsOpenBtn,
      priority,
      isOpen: () => !modal.hidden,
      close,
    });
  }
  byId("progress-review")?.addEventListener("click", () => {
    progressModal.hidden = true;
    setMode("book");
    const btn = document.querySelector<HTMLButtonElement>('#book-pane button[data-book-review-filter="true"]');
    if (btn && btn.getAttribute("aria-pressed") !== "true") btn.click();
  });
  byId("progress-export")?.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([store.exportJson()], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: "atlas-progress.json" }).click();
    URL.revokeObjectURL(url);
    progressStatus.textContent = "학습 진도 파일을 저장했습니다.";
  });
  byId("progress-import")?.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const ok = store.importJson(await file.text());
    progressStatus.textContent = ok ? "학습 진도를 불러왔습니다." : "올바른 진도 JSON 파일이 아닙니다.";
    if (ok) renderProgress();
    input.value = "";
  });

  byId("wb-undo")?.addEventListener("click", () => { whiteboard.undo(); });
  wbClearBtn.addEventListener("click", () => whiteboard.clear());

  legendOpenBtn.addEventListener("click", () => {
    if (hud.isLegendOpen()) {
      hud.closeLegend();
    } else {
      overlays.closeOthers("legend");
      hud.openLegend();
    }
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

  const zoomDrillToggle = byId("opt-zoom-drill") as HTMLInputElement;
  const motionOptToggle = byId("opt-motion") as HTMLInputElement;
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

  byId("zoom-in").addEventListener("click", () => {
    exitBookLock();
    const c = center();
    camera?.zoomAt(c.x, c.y, 1.28);
  });
  byId("zoom-out").addEventListener("click", () => {
    exitBookLock();
    const c = center();
    camera?.zoomAt(c.x, c.y, 1 / 1.28);
  });
  byId("zoom-fit").addEventListener("click", () => {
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

  window.addEventListener("resize", () => {
    syncInspectorLayout(false);
    if (camera) camera.fit();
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
    if (lectureMode && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      whiteboard.undo();
      return;
    }
    if (e.altKey && viewMode === "book" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      bookReader.stepSection(e.key === "ArrowRight" ? 1 : -1);
      return;
    }
    if (isTyping() || overlays.hasOpenModal()) return;
    if (e.key === "?") {
      e.preventDefault();
      closeModals();
      openHelp();
    } else if (e.key === "/") {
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
    } else if (e.key.toLowerCase() === "p") {
      e.preventDefault();
      setLectureMode(!lectureMode);
    } else if (lectureMode && e.key.toLowerCase() === "d") {
      e.preventDefault();
      const next = !whiteboard.isEnabled();
      whiteboard.setEnabled(next);
      hud.syncLectureMode(lectureMode, next, whiteboard.getColor());
    } else if (lectureMode && e.key.toLowerCase() === "c") {
      e.preventDefault();
      whiteboard.clear();
    } else if (lectureMode && e.key === "ArrowLeft") {
      e.preventDefault();
      stepLecture(-1);
    } else if (lectureMode && e.key === "ArrowRight") {
      e.preventDefault();
      stepLecture(1);
    } else if (lectureMode && e.key === "Escape") {
      e.preventDefault();
      if (whiteboard.isEnabled()) {
        whiteboard.setEnabled(false);
        hud.syncLectureMode(lectureMode, false, whiteboard.getColor());
      } else {
        setLectureMode(false);
      }
    } else if (e.key === "Backspace" || e.key === "[") {
      if (currentMap && resolveActiveParent(currentMap.id)) {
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
  applyDepthLens(depthLens);
  hud.syncLectureMode(false, false, whiteboard.getColor());
  syncPlayButton(false);
  inspectorOpen = inspectorPinned && !isCompactViewport();
  syncInspectorLayout(false);

  return {
    get bundle() { return model.bundle; },
    stop,
    showDestination,
  };
}

function stayHere(): void {
  cancelNavigation();
  const destination = history.state?.atlasPending;
  if (destination) {
    // 기존 방문 항목을 덮어쓰지 않고, 이동해 온 방향의 반대로 돌아간다.
    history.replaceState({ atlasIndex: entryIndex }, "", destination);
    history.go(committedIndex - entryIndex);
  }
}

byId("load-cancel").addEventListener("click", () => {
  if (workspace) {
    stayHere();
    return;
  }
  cancelNavigation(true);
  loadErrorMessageEl.textContent = "지도를 불러오다가 취소했습니다.";
  loadErrorCancelBtn.hidden = true;
  loadErrorEl.hidden = false;
});
loadErrorCancelBtn.addEventListener("click", stayHere);
byId("load-error-retry").addEventListener("click", () => retry?.());

window.addEventListener("popstate", (event) => {
  if (event.state?.atlasIndex === undefined) {
    // 주소창이나 링크로 새 해시를 열면 브라우저가 상태 없는 항목을 만든다.
    history.replaceState({ atlasIndex: ++entryIndex }, "", location.href);
  } else {
    entryIndex = event.state.atlasIndex;
  }
  if (event.state?.atlasPending) {
    void navigate(event.state.atlasPending);
  } else if (committedHash && location.hash === committedHash) {
    cancelNavigation();
    committedIndex = entryIndex;
  }
});
window.addEventListener("hashchange", (event) => {
  if (event.newURL === location.href) void navigate(location.hash);
});
void navigate(location.hash);

import { AnatomyDiagramView } from "./anatomy-diagram.ts";
import { BookReader } from "./book.ts";
import { Camera } from "./camera.ts";
import { clear } from "./dom.ts";
import { Graph, type ParentContextInfo } from "./graph.ts";
import { Hud, type TopicMenuItem } from "./hud.ts";
import { createTopicLoader, type Manifest } from "./loader.ts";
import { uiIcon } from "./icons.ts";
import { Model } from "./model.ts";
import { AtlasMotion } from "./motion.ts";
import { OverlayManager } from "./overlay.ts";
import { formatBookHash, formatHash, parseBookHash, parseHash, parsePortalTarget } from "./route.ts";
import { Search } from "./search.ts";
import { Sequence, startPlayback } from "./sequence.ts";
import { Sidebar } from "./sidebar.ts";
import { StateDiagramView } from "./state-diagram.ts";
import { mapKey, store } from "./store.ts";
import { TreeDrawer } from "./tree.ts";
import { edgeId, type DepthLens, type EvidenceCase, type Map, type Selection, type TopicBundle, type ViewMode } from "./types.ts";
import { WhiteboardOverlay } from "./whiteboard.ts";

interface ShellManifest {
  version: string;
  topics: Record<string, { file: string; hash: string; title: string; root: string; mapCount: number }>;
}

const shellManifest = JSON.parse(document.getElementById("atlas-manifest")!.textContent!) as ShellManifest;
const topicOrder = Object.keys(shellManifest.topics);
const DEFAULT_TOPIC_ID = topicOrder[0]!;
const topicMenu: TopicMenuItem[] = topicOrder.map((id) => {
  const t = shellManifest.topics[id]!;
  return { id, title: t.title, mapCount: t.mapCount };
});

const loaderManifest: Manifest = {
  version: shellManifest.version,
  topics: Object.fromEntries(topicOrder.map((id) => [id, { file: shellManifest.topics[id]!.file, hash: shellManifest.topics[id]!.hash, bytes: 0 }])),
};
const loadErrorEl = document.getElementById("load-error")!;
const loadErrorMessageEl = document.getElementById("load-error-message")!;
const loadErrorRetryBtn = document.getElementById("load-error-retry") as HTMLButtonElement;
let retryRender: (() => void) | null = null;

function showLoadError(topicId: string): void {
  loadErrorMessageEl.textContent = `${topicId} 주제를 불러오지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도하세요.`;
  loadErrorEl.hidden = false;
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
const returnToBookBtn = document.getElementById("return-to-book") as HTMLButtonElement;
const lectureToggleBtn = document.getElementById("lecture-toggle") as HTMLButtonElement;
const lectureExitBtn = document.getElementById("lecture-exit") as HTMLButtonElement;
const lecturePrevBtn = document.getElementById("lecture-prev") as HTMLButtonElement;
const lectureNextBtn = document.getElementById("lecture-next") as HTMLButtonElement;
const wbPenBtn = document.getElementById("wb-pen") as HTMLButtonElement;
const wbClearBtn = document.getElementById("wb-clear") as HTMLButtonElement;
const legendOpenBtn = document.getElementById("legend-open") as HTMLButtonElement;
const legendPopoverEl = document.getElementById("legend-popover")!;

function boot(firstBundle: TopicBundle): void {
  const loader = createTopicLoader({ manifest: loaderManifest, base: document.baseURI });
    const loadedTopics = new globalThis.Map<string, TopicBundle>([[firstBundle.topic.id, firstBundle]]);
    let pendingTopicId: string | null = null;
      let loadToken = 0;

    function findTopicBundle(topicId: string | undefined): TopicBundle | undefined {
      if (!topicId) return undefined;
      return loadedTopics.get(topicId);
    }

    /** 이미 읽은 주제 중에서 기본으로 돌아갈 번들이다. 첫 주제가 로드된 뒤에만 부른다. */
    function defaultBundle(): TopicBundle {
      const first = loadedTopics.get(DEFAULT_TOPIC_ID);
      if (first) return first;
      const any = loadedTopics.values().next();
      if (any.done) throw new Error("읽은 주제가 없다");
      return any.value;
    }

    /** 주제가 있으면 true다. 없으면 요청을 보내고 false를 돌려준다. */
    function ensureTopic(topicId: string): boolean {
      if (loadedTopics.has(topicId)) return true;
      if (!topicOrder.includes(topicId) || pendingTopicId === topicId) return false;
      pendingTopicId = topicId;
      const token = ++loadToken;
      loader
        .load(topicId)
        .then((raw) => {
          if (token !== loadToken) return;
          loadedTopics.set(topicId, raw as TopicBundle);
          pendingTopicId = null;
            loadErrorEl.hidden = true;
          render();
        })
        .catch(() => {
          if (token !== loadToken) return;
          pendingTopicId = null;
            showLoadError(topicId);
        });
      return false;
    }

    let model = new Model(firstBundle);
    retryRender = render;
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
      requestAnimationFrame(() => {
        camera?.fit();
        hud.updateMinimapViewport(camera);
      });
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

  function openPortal(rawTarget: string): void {
    const parsed = parsePortalTarget(rawTarget);
    if (!parsed) return;
    exitBookLock();
    if (parsed.topic && parsed.topic !== model.bundle.topic.id) {
      if (!topicOrder.includes(parsed.topic)) return;
      location.hash = formatHash({ topic: parsed.topic, mapId: parsed.mapId, selection: null });
      return;
    }
    go(parsed.mapId);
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
    exitBookLock();
    preserveTrailOnce = true;
    location.hash = formatHash({ topic: model.bundle.topic.id, mapId, selection: null });
  }

  /** 브레드크럼에서 특정 조상 지도를 클릭하면 navTrail을 그 지점까지 잘라내어 일관성을 유지한다. */
  function goToCrumb(targetMapId: string): void {
    exitBookLock();
    const idx = navTrail.findIndex((e) => e.mapId === targetMapId);
    if (idx >= 0) {
      navTrail = navTrail.slice(0, idx);
      preserveTrailOnce = true;
    } else {
      navTrail = [];
    }
    location.hash = formatHash({ topic: model.bundle.topic.id, mapId: targetMapId, selection: null });
  }

  /** 현재 지도에서 직전 상위 레이어로 부드럽게 줌아웃한다. */
  function zoomOutToParent(): void {
    if (!currentMap) return;
    const parent = resolveActiveParent(currentMap.id);
    if (!parent) return;
    exitBookLock();
    if (navTrail.length > 0) {
      navTrail.pop();
      preserveTrailOnce = true;
    }
    pendingEntrance = "out";
    pendingPulseNodeId = parent.nodeId ?? null;
    wheelInCount = 0;
    wheelOutCount = 0;
    hud.showZoomHint(null);
    location.hash = formatHash({ topic: model.bundle.topic.id, mapId: parent.map.id, selection: null });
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
    if (!topicOrder.includes(topicId)) return;
    if (model.bundle.topic.id === topicId && viewMode === "map") {
      hud.syncTopic(topicMenu, topicId);
      return;
    }
    const targetHash = formatHash({ topic: topicId, mapId: shellManifest.topics[topicId]!.root, selection: null });
    if (location.hash === targetHash) {
      render();
    } else {
      location.hash = targetHash;
    }
  }

  function fallbackToDefaultMap(): void {
    if (model.bundle.topic.id !== defaultBundle().topic.id) {
      bindTopic(defaultBundle());
    } else if (viewMode !== "map") {
      viewMode = "map";
      bookReader.deactivate();
      bookSectionOverlay = null;
      hud.syncMode(viewMode);
      inspectorOpen = inspectorPinned && !isCompactViewport();
      syncInspectorLayout(false);
    }
    renderRoute(rootRoute(defaultBundle()));
  }

  function render(): void {
    const route = parseHash(location.hash) ?? parseBookHash(location.hash);
    const lastTopicId = store.lastTopic();
    const requested = route?.topic ?? (lastTopicId && topicOrder.includes(lastTopicId) ? lastTopicId : DEFAULT_TOPIC_ID);
    const wantedTopicId = topicOrder.includes(requested) ? requested : DEFAULT_TOPIC_ID;
    if (!ensureTopic(wantedTopicId)) return;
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
    syncInspectorLayout(false);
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
      history.replaceState(null, "", formatBookHash(model.bundle.topic.id, chapterId, section.id));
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
    if (!graph || !currentMap) return;
    const ev = currentEvidenceCase(currentMap);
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
    if (!lectureMode) {
      sidebar.showTab("evidence");
      openInspector(false);
    }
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
      history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection }));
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
    exitBookLock();
    overlays.closeUnpinned("program");

    const existingIdx = navTrail.findIndex((e) => e.mapId === target);
    if (existingIdx >= 0) {
      navTrail = navTrail.slice(0, existingIdx);
    } else {
      navTrail.push({ mapId: currentMap.id, nodeId });
    }
    preserveTrailOnce = true;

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
    (mapId, nextSel) => go(mapId, nextSel ?? null),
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
      target instanceof Element && Boolean(target.closest("g.node, g.edge, g.state-node, g.state-tr, g.anat-item, #casebar, #mode-switch, #depth-switch")),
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
      overlays.closeOthers("topic-menu");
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

  if (!location.hash) history.replaceState(null, "", formatHash(rootRoute(model.bundle)));
  render();
}

loadErrorRetryBtn.addEventListener("click", () => {
  loadErrorEl.hidden = true;
  if (retryRender) retryRender();
  else location.reload();
});

const firstRoute = parseHash(location.hash) ?? parseBookHash(location.hash);
const lastTopicId = store.lastTopic();
const firstTopicId = firstRoute && topicOrder.includes(firstRoute.topic)
  ? firstRoute.topic
  : lastTopicId && topicOrder.includes(lastTopicId)
    ? lastTopicId
    : DEFAULT_TOPIC_ID;

createTopicLoader({ manifest: loaderManifest, base: document.baseURI })
  .load(firstTopicId)
  .then(
    (raw) => boot(raw as TopicBundle),
    () => showLoadError(firstTopicId),
  );

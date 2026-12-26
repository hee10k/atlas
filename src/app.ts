import { BookReader } from "./book.ts";
import { Camera } from "./camera.ts";
import { Chrome } from "./chrome.ts";
import { clear } from "./dom.ts";
import { Graph } from "./graph.ts";
import { Model } from "./model.ts";
import { AtlasMotion } from "./motion.ts";
import { formatBookHash, formatHash, parseBookHash, parseHash, parseSimHash } from "./route.ts";
import { Search } from "./search.ts";
import { Sequence, startPlayback } from "./sequence.ts";
import { Sidebar } from "./sidebar.ts";
import { simulatorRegistry } from "./simulator/engine.ts";
import { k8sReconcileSimulator } from "./simulator/k8s-reconcile.ts";
import { networkPacketSimulator } from "./simulator/network-packet.ts";
import { osKernelSimulator } from "./simulator/os-kernel.ts";
import { SimulatorPanel } from "./simulator/panel.ts";
import { mapKey, store } from "./store.ts";
import { Toc } from "./toc.ts";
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

const canvas = document.getElementById("canvas")!;
const world = document.getElementById("world")!;
const player = document.getElementById("player")!;
const stepRange = document.getElementById("step-range") as HTMLInputElement;
const stepLabel = document.getElementById("step-label")!;
const playButton = document.getElementById("play") as HTMLButtonElement;
const speedSelect = document.getElementById("speed") as HTMLSelectElement;
const topbarEl = document.getElementById("topbar")!;
const motionToggle = document.getElementById("motion-toggle") as HTMLButtonElement;

let model = new Model(findTopicBundle(store.lastTopic()) ?? defaultBundle);
const motion = new AtlasMotion();
let currentMap: Map | undefined;
let graph: Graph | null = null;
let sequence: Sequence | null = null;
let camera: Camera | null = null;
let selection: Selection | null = null;
let stopPlayback: (() => void) | null = null;
let viewMode: ViewMode = "map";
let activeCaseId: string | null = null;
let preSimRoute: { hash: string; targetMapId: string } | null = null;
let isBookSync = false;
let isSimInit = false;
let bookSectionOverlay: { mapId: string; focusNode?: string; caseId?: string } | null = null;
let motionEnabled = store.settings().motion ?? !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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

/** 재생 중 단계를 옮긴다. 방문 기록에 남기지 않는다. 남기면 뒤로 가기를 단계 수만큼 눌러야 이전 지도로 돌아간다. */
function goQuietly(mapId: string, next: Selection): void {
  history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId, selection: next }));
  render();
}

function stop(): void {
  stopPlayback?.();
  stopPlayback = null;
  playButton.textContent = "재생";
}

function bindTopic(bundle: TopicBundle): void {
  stop();
  camera?.destroy();
  camera = null;
  motion.destroy();
  graph?.destroy();
  graph = null;
  sequence = null;
  currentMap = undefined;
  selection = null;
  activeCaseId = null;
  preSimRoute = null;
  bookSectionOverlay = null;
  wheelCount = 0;
  viewMode = "map";
  model = new Model(bundle);
  chrome.setModel(model);
  chrome.syncTopic(bundle.topic.id);
  sidebar.setModel(model);
  toc.setModel(model);
  search.setModel(model);
  bookReader.setTopic(bundle.topic.title);
  store.setLastTopic(bundle.topic.id);
}

/** 활성 주제를 전환하고 해당 주제의 시작 지도로 이동한다. */
function switchTopic(topicId: string): void {
  const bundle = findTopicBundle(topicId);
  if (!bundle) return;
  if (model.bundle.topic.id === bundle.topic.id && viewMode === "map") {
    chrome.syncTopic(bundle.topic.id);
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
    chrome.syncMode(viewMode);
  }
  renderRoute(rootRoute(defaultBundle));
}

/** 지도를 화면에 그린다. 같은 지도에서 선택만 바뀌면 다시 그리지 않고 강조만 바꾼다. */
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
      if (sidebarEl.classList.contains("closed")) {
        sidebarEl.classList.remove("closed");
        syncDetailToggle();
      }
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
  // 주소가 가리키는 지도가 이 주제에 없으면 시작 지도로 돌아간다. 정적 사이트에는 404 화면이 없다.
  if (!bundle.maps.some((m) => m.id === route.mapId)) route = rootRoute(bundle);
  const map = model.map(route.mapId);
  const sameMap = currentMap?.id === map.id;

  if (viewMode === "book" && !isBookSync && currentMap && !sameMap && !bookReader.isExploring()) {
    bookReader.markExploring();
    bookSectionOverlay = null;
  }

  // 주소가 가리키는 노드나 선이 이 지도에 없거나 단계 번호가 범위를 벗어나면 선택을 무시한다.
  // 손으로 쓴 주소에서 사이드바가 비고 오류가 나는 것을 막는다.
  selection = selectionOn(map, route.selection);
  if (selection === null) route = { ...route, selection: null };
  if (sameMap) {
    syncGraphOverlay();
    sequence?.show(selection?.type === "step" ? selection.index : sequence.steps - 1);
    syncPlayer();
    syncChrome();
    syncSide();
    return;
  }

  stop();
  // 이전 지도의 카메라가 등록한 이벤트 처리기를 떼어 낸다. 그대로 두면 지도를 바꿀 때마다 처리기가 쌓인다.
  camera?.destroy();
  camera = null;
  motion.destroy();
  graph?.destroy();
  currentMap = map;
  canvas.dataset.mapId = map.id;
  if (viewMode === "book" && isBookSync && bookSectionOverlay?.mapId === map.id && bookSectionOverlay.caseId) {
    activeCaseId = bookSectionOverlay.caseId;
  } else {
    activeCaseId = map.evidence?.[0]?.id ?? null;
  }
  clear(world);
  player.hidden = map.diagram.kind !== "sequence";
  if (map.diagram.kind === "sequence") {
    sequence = new Sequence(bundle, map);
    graph = null;
    sequence.root.querySelectorAll<SVGGElement>(".msg").forEach((el, i) => {
      el.addEventListener("click", () => jumpTo(i));
    });
    world.append(sequence.root);
    // 순서 다이어그램은 확대하거나 옮기지 않는다. 대신 처음 한 번 화면에 맞춘다.
    const { clientWidth: cw, clientHeight: ch } = canvas;
    if (cw > 0 && ch > 0) {
      const fit = Math.min(cw / sequence.size.width, ch / sequence.size.height, 1.5) * 0.92;
      world.style.transform = `translate(${(cw - sequence.size.width * fit) / 2}px, ${(ch - sequence.size.height * fit) / 2}px) scale(${fit})`;
    }
    sequence.show(selection?.type === "step" ? selection.index : viewMode === "book" ? sequence.steps - 1 : -1);
  } else {
    graph = new Graph(bundle, map, (s) => go(map.id, s), openDrill, (portalMapId) => go(portalMapId));
    sequence = null;
    world.append(graph.root);
    camera = new Camera(canvas, world, graph.size);
    camera.onInteract = () => {
      if (viewMode === "book" && !isBookSync) {
        exitBookLock();
        syncGraphOverlay();
        syncCasebar();
      }
    };
    motion.mount(graph.root, motionEnabled);
    syncGraphOverlay();
    setupZoomDrill();
  }
  store.markRead(mapKey(bundle.topic.id, map.id));
  store.setLastTopic(bundle.topic.id);
  syncPlayer();
  syncChrome();
  syncSide();
  toc.render(map.id);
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

/** 지도 위에서 실제로 가리킬 수 있는 선택만 돌려준다. 없으면 null이다. */
function selectionOn(map: Map, sel: Selection | null): Selection | null {
  if (!sel) return null;
  if (sel.type === "node" || sel.type === "edge") {
    return graphIds(map).has(sel.id) ? sel : null;
  }
  const max = map.diagram.kind === "sequence" ? map.diagram.steps.length : 0;
  return sel.index >= 0 && sel.index < max ? sel : null;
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

function syncChrome(): void {
  if (!currentMap) return;
  chrome.render(currentMap);
  chrome.syncMode(viewMode);
  syncCasebar();
  document.title = `${currentMap.title} · Atlas`;
}

function syncCasebar(): void {
  if (!currentMap) return;
  if (viewMode === "sim") {
    chrome.renderCasebar({ ...currentMap, evidence: undefined }, null, selectCase);
    simulatorPanel.renderCasebar();
    return;
  }
  if (viewMode === "book") {
    const showEvidence = Boolean(
      currentMap.evidence?.length &&
      (bookReader.isExploring() || (bookSectionOverlay?.mapId === currentMap.id && bookSectionOverlay.caseId)),
    );
    chrome.renderCasebar(showEvidence ? currentMap : { ...currentMap, evidence: undefined }, activeCaseId, selectCase);
    return;
  }
  chrome.renderCasebar(currentMap, activeCaseId, selectCase);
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
  syncCasebar();
  syncSide();
  syncGraphOverlay();
}

function setMode(next: ViewMode): void {
  const prevMode = viewMode;
  viewMode = next;
  chrome.syncMode(viewMode);
  if (prevMode === "book" && viewMode !== "book") {
    bookReader.deactivate();
    bookSectionOverlay = null;
  }
  if (viewMode === "book") {
    preSimRoute = null;
    if (sidebarEl.classList.contains("closed")) {
      sidebarEl.classList.remove("closed");
      syncDetailToggle();
    }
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
    camera?.fit();
    return;
  }
  if (viewMode === "sim") {
    const prevHash = location.hash;
    const prevMapId = currentMap?.id;
    simulatorPanel.activate(model.bundle.topic.id);
    const activePlugin = simulatorPanel.activePlugin();
    if (prevMode === "map" && activePlugin && prevMapId !== activePlugin.mapId) {
      preSimRoute = { hash: prevHash, targetMapId: activePlugin.mapId };
    } else if (prevMode !== "sim") {
      preSimRoute = null;
    }
    syncCasebar();
    syncGraphOverlay();
    camera?.fit();
    return;
  }
  if (viewMode === "map" && prevMode === "sim" && preSimRoute) {
    const hashMapId = parseHash(location.hash)?.mapId;
    const shouldRestore = currentMap?.id === preSimRoute.targetMapId || hashMapId === preSimRoute.targetMapId;
    const restoreHash = preSimRoute.hash;
    preSimRoute = null;
    if (shouldRestore) {
      history.replaceState(null, "", restoreHash);
      render();
      camera?.fit();
      return;
    }
  } else {
    preSimRoute = null;
  }
  if (viewMode === "map" && (prevMode === "book" || prevMode === "sim") && (parseBookHash(location.hash) || parseSimHash(location.hash)) && currentMap) {
    history.replaceState(null, "", formatHash({ topic: model.bundle.topic.id, mapId: currentMap.id, selection }));
  }
  syncCasebar();
  syncSide();
  syncGraphOverlay();
  camera?.fit();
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

function syncTopbarHeight(): void {
  document.documentElement.style.setProperty("--topbar-h", `${topbarEl.getBoundingClientRect().height}px`);
}

function syncMotionButton(): void {
  motionToggle.setAttribute("aria-pressed", String(motionEnabled));
  motionToggle.textContent = motionEnabled ? "⏸ 모션" : "▶ 모션";
  motionToggle.title = motionEnabled ? "모션 일시정지" : "모션 재생";
  document.documentElement.dataset.motion = motionEnabled ? "on" : "off";
}

const DRILL_MS = 420;

/** 노드를 누르면 그 노드가 화면을 채우도록 확대하고, 확대가 끝나면 하위 지도로 주소를 바꾼다. */
function openDrill(nodeId: string): void {
  const target = graph?.drillTarget(nodeId);
  if (!camera || !graph || !target) return;
  exitBookLock();
  const reduce = !motionEnabled || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) {
    location.hash = formatHash({ topic: model.bundle.topic.id, mapId: target, selection: null });
    return;
  }
  const cam = camera;
  const at = graph.nodeCenter(nodeId);
  const start = { ...cam.view };
  const endScale = start.scale * 4;
  const end = {
    scale: endScale,
    x: canvas.clientWidth / 2 - at.x * endScale,
    y: canvas.clientHeight / 2 - at.y * endScale,
  };
  const t0 = performance.now();
  const tick = (now: number): void => {
    const t = Math.min(1, (now - t0) / DRILL_MS);
    const eased = t * t * (3 - 2 * t);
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

/** 재생 중에 타이머가 다음 단계로 간다. 마지막 단계에 이르면 재생을 멈춘다. */
function advance(index: number): void {
  if (!sequence || !currentMap) return;
  goQuietly(currentMap.id, { type: "step", index });
  if (index >= sequence.steps - 1) stop();
}

/** 사용자가 단계를 직접 고른다. 재생 중이었다면 멈추고 그 단계에서 다시 재생한다. */
function jumpTo(index: number): void {
  if (!sequence || !currentMap) return;
  const wasPlaying = stopPlayback !== null;
  stop();
  go(currentMap.id, { type: "step", index });
  // go()는 주소만 바꾼다. 현재 단계 값은 화면이 다시 그려질 때 갱신되므로 시작 단계를 직접 넘긴다.
  if (wasPlaying && index < sequence.steps - 1) play(index);
}

/** 현재 단계부터 재생한다. 마지막 단계라면 처음부터 시작한다. */
function play(from?: number): void {
  if (!sequence || !currentMap) return;
  // 시작 단계를 항상 직접 정한다. go()는 주소만 바꾸므로 화면이 갱신되기 전에는 현재 단계 값이 옛것이다.
  const start = from ?? (sequence.current >= sequence.steps - 1 ? 0 : sequence.current);
  if (from === undefined && start !== sequence.current) go(currentMap.id, { type: "step", index: start });
  stopPlayback = startPlayback({ sequence, speedSelect, onStep: advance, from: start });
  playButton.textContent = "일시정지";
}

const rowEl = document.getElementById("row")!;
const sidebarEl = document.getElementById("sidebar")!;
const casebarEl = document.getElementById("casebar")!;
const returnToBookBtn = document.getElementById("return-to-book") as HTMLButtonElement;
const chrome = new Chrome(model, go);
const bookReader = new BookReader({
  sidebarEl,
  rowEl,
  returnBtn: returnToBookBtn,
  topicTitle: model.bundle.topic.title,
  onSectionChange: (section, chapter) => applyBookSection(chapter.id, section),
  onBackToMap: () => setMode("map"),
});
const sidebar = new Sidebar(model, (r) => go(r.mapId, r.selection), (key) => {
  store.toggleMark(key);
  syncSide();
  // 목차의 별도 같은 키를 쓰므로 함께 다시 그린다.
  if (currentMap) toc.render(currentMap.id);
});
simulatorRegistry.register(k8sReconcileSimulator);
simulatorRegistry.register(networkPacketSimulator);
simulatorRegistry.register(osKernelSimulator);
const simulatorPanel = new SimulatorPanel({
  sidebarEl,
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
const toc = new Toc(model, (mapId) => {
  const key = mapKey(model.bundle.topic.id, mapId);
  store.toggleMark(key);
  if (currentMap) toc.render(currentMap.id);
  syncSide();
});
const search = new Search(model, (mapId, nodeId) => go(mapId, { type: "node", id: nodeId }));

document.getElementById("menu")!.addEventListener("click", () => {
  syncTopbarHeight();
  toc.toggle();
});
chrome.renderTopics(data.topics, model.bundle.topic.id, (topicId) => switchTopic(topicId));
document.querySelectorAll<HTMLButtonElement>("#mode-switch button[data-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.mode as ViewMode | undefined;
    if (mode === "map" || mode === "book" || mode === "sim") setMode(mode);
  });
});
syncMotionButton();
motionToggle.addEventListener("click", () => {
  motionEnabled = !motionEnabled;
  store.setSetting("motion", motionEnabled);
  syncMotionButton();
  motion.setEnabled(motionEnabled);
});
document.getElementById("search-open")!.addEventListener("click", () => search.open());
document.getElementById("zoom-in")!.addEventListener("click", () => {
  exitBookLock();
  camera?.zoomAt(center().x, center().y, 1.3);
});
document.getElementById("zoom-out")!.addEventListener("click", () => {
  exitBookLock();
  camera?.zoomAt(center().x, center().y, 1 / 1.3);
});
document.getElementById("zoom-fit")!.addEventListener("click", () => {
  exitBookLock();
  camera?.fit();
});
// 사이드바는 모든 화면에서 접을 수 있다. 좁은 화면에서는 지도를 가리는 시트가 되므로 처음에는 접어 둔다.
const detailToggle = document.getElementById("detail-open")!;
if (window.matchMedia("(max-width: 860px)").matches) sidebarEl.classList.add("closed");
function syncDetailToggle(): void {
  const open = !sidebarEl.classList.contains("closed");
  detailToggle.textContent = open ? "닫기" : "설명";
  detailToggle.setAttribute("aria-expanded", String(open));
  detailToggle.setAttribute("aria-controls", "sidebar");
}
detailToggle.addEventListener("click", () => {
  sidebarEl.classList.toggle("closed");
  syncDetailToggle();
  camera?.fit();
});
syncDetailToggle();

function center(): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return { x: rect.left + canvas.clientWidth / 2, y: rect.top + canvas.clientHeight / 2 };
}

applyTheme(store.settings().dark);
const darkToggle = document.getElementById("opt-dark") as HTMLInputElement;
const zoomDrillToggle = document.getElementById("opt-zoom-drill") as HTMLInputElement;
darkToggle.checked = store.settings().dark;
zoomDrillToggle.checked = store.settings().zoomDrill;
document.getElementById("settings-open")!.addEventListener("click", () => {
  syncTopbarHeight();
  const panel = document.getElementById("settings")!;
  panel.hidden = !panel.hidden;
});
darkToggle.addEventListener("change", () => {
  store.setSetting("dark", darkToggle.checked);
  applyTheme(darkToggle.checked);
});
document.getElementById("opt-zoom-drill")!.addEventListener("change", () => {
  store.setSetting("zoomDrill", zoomDrillToggle.checked);
});

function applyTheme(dark: boolean): void {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

/** 줌 인으로 하위 지도를 연다. 설정이 켜져 있고, 확대하고 있는 노드에 drill이 있을 때만 동작한다. */
let wheelCount = 0;

function setupZoomDrill(): void {
  if (!camera) return;
  camera.onZoom = (zoomIn, clientX, clientY) => {
    if (!zoomDrillToggle.checked || !zoomIn) {
      wheelCount = 0;
      return;
    }
    if (camera!.view.scale < camera!.fitScale * 1.65) {
      wheelCount = 0;
      return;
    }
    const target = document.elementFromPoint(clientX, clientY)?.closest<SVGGElement>(".node");
    if (!target || !target.dataset.id) {
      wheelCount = 0;
      return;
    }
    wheelCount += 1;
    if (wheelCount >= 2) {
      wheelCount = 0;
      if (currentMap) openDrill(target.dataset.id);
    }
  };
}

window.addEventListener("hashchange", render);
window.addEventListener("resize", () => {
  syncTopbarHeight();
  if (graph) camera?.fit();
});
window.addEventListener("keydown", (e) => {
  if (e.key === "/" && !isTyping()) {
    e.preventDefault();
    search.open();
  }
});

/** 입력창에 글을 쓰고 있으면 / 키를 가로채지 않는다. */
function isTyping(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
}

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

// 빈 주소로 열리면 시작 지도를 보여 주되 주소 표시줄이 빈 채로 남는다. 그러면 방문 기록에 "빈 주소"가 남아
// 뒤로 가기를 눌렀을 때 지도가 없는 화면으로 돌아간다. 현재 기록 항목의 주소를 시작 지도로 바꿔 둔다.
if (!location.hash) history.replaceState(null, "", formatHash(rootRoute(model.bundle)));
render();
syncTopbarHeight();

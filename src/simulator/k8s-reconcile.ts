import type { EvidenceCase } from "../types.ts";
import { computeDiff, type SimulatorAction, type SimulatorPlugin, type SimulatorResult } from "./engine.ts";

export interface K8sNode {
  name: string;
  allocatableCpu: number;
  ready: boolean;
  cordoned: boolean;
}

export type K8sPodPhase = "Pending" | "Running";

export interface K8sPod {
  name: string;
  uid: string;
  ip: string;
  labels: Record<string, string>;
  phase: K8sPodPhase;
  ready: boolean;
  nodeName: string | null;
  cpuRequest: number;
  reason?: string;
  message?: string;
}

export interface K8sDeployment {
  name: string;
  desired: number;
  selector: Record<string, string>;
  templateLabels: Record<string, string>;
  cpuRequest: number;
  nextPodSeq: number;
}

export interface K8sService {
  name: string;
  clusterIP: string;
  port: number;
  targetPort: number;
  selector: Record<string, string>;
}

export interface K8sEvent {
  type: "Normal" | "Warning";
  reason: string;
  object: string;
  message: string;
}

export interface K8sClusterState {
  deployment: K8sDeployment;
  service: K8sService;
  nodes: K8sNode[];
  pods: K8sPod[];
  endpoints: string[];
  kubeProxyTargets: string[];
  events: K8sEvent[];
  httpStatus: string;
  lastAction: string;
  lastSummary: string;
  nextUidSeq: number;
  nextIpSeq: number;
}

const MAX_EVENTS = 8;
const MAX_DESIRED_PODS = 6;
const DEFAULT_CPU_REQUEST = 250;
const SPIKE_CPU_REQUEST = 900;

function cloneState(state: K8sClusterState): K8sClusterState {
  return {
    deployment: {
      ...state.deployment,
      selector: { ...state.deployment.selector },
      templateLabels: { ...state.deployment.templateLabels },
    },
    service: {
      ...state.service,
      selector: { ...state.service.selector },
    },
    nodes: state.nodes.map((node) => ({ ...node })),
    pods: state.pods.map((pod) => ({ ...pod, labels: { ...pod.labels } })),
    endpoints: [...state.endpoints],
    kubeProxyTargets: [...state.kubeProxyTargets],
    events: state.events.map((event) => ({ ...event })),
    httpStatus: state.httpStatus,
    lastAction: state.lastAction,
    lastSummary: state.lastSummary,
    nextUidSeq: state.nextUidSeq,
    nextIpSeq: state.nextIpSeq,
  };
}

function pushEvent(events: K8sEvent[], event: K8sEvent): K8sEvent[] {
  const prev = events[events.length - 1];
  if (prev && prev.type === event.type && prev.reason === event.reason && prev.object === event.object && prev.message === event.message) {
    return events;
  }
  const next = [...events, event];
  return next.length > MAX_EVENTS ? next.slice(next.length - MAX_EVENTS) : next;
}

function labelsMatch(labels: Record<string, string>, selector: Record<string, string>): boolean {
  const entries = Object.entries(selector);
  if (entries.length === 0) return false;
  return entries.every(([key, value]) => labels[key] === value);
}

function formatLabels(labels: Record<string, string>): string {
  return Object.entries(labels)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join(",");
}

function usedCpuOnNode(pods: K8sPod[], nodeName: string): number {
  let used = 0;
  for (const pod of pods) {
    if (pod.nodeName === nodeName && pod.phase === "Running") used += pod.cpuRequest;
  }
  return used;
}

function podIpForNode(nodeName: string, seq: number): string {
  const subnet = nodeName === "worker-1" ? 1 : nodeName === "worker-2" ? 2 : 3;
  const host = ((seq - 1) % 240) + 10;
  return `10.244.${subnet}.${host}`;
}

function formatUid(seq: number): string {
  return `uid-api-${String(seq).padStart(4, "0")}`;
}

function createInitialSeed(): K8sClusterState {
  return {
    deployment: {
      name: "api",
      desired: 3,
      selector: { app: "api" },
      templateLabels: { app: "api" },
      cpuRequest: DEFAULT_CPU_REQUEST,
      nextPodSeq: 4,
    },
    service: {
      name: "api",
      clusterIP: "10.96.0.10",
      port: 80,
      targetPort: 8080,
      selector: { app: "api" },
    },
    nodes: [
      { name: "worker-1", allocatableCpu: 1000, ready: true, cordoned: false },
      { name: "worker-2", allocatableCpu: 1000, ready: true, cordoned: false },
    ],
    pods: [
      {
        name: "api-1",
        uid: "uid-api-0001",
        ip: "10.244.1.11",
        labels: { app: "api" },
        phase: "Running",
        ready: true,
        nodeName: "worker-1",
        cpuRequest: DEFAULT_CPU_REQUEST,
      },
      {
        name: "api-2",
        uid: "uid-api-0002",
        ip: "10.244.2.12",
        labels: { app: "api" },
        phase: "Running",
        ready: true,
        nodeName: "worker-2",
        cpuRequest: DEFAULT_CPU_REQUEST,
      },
      {
        name: "api-3",
        uid: "uid-api-0003",
        ip: "10.244.1.13",
        labels: { app: "api" },
        phase: "Running",
        ready: true,
        nodeName: "worker-1",
        cpuRequest: DEFAULT_CPU_REQUEST,
      },
    ],
    endpoints: [],
    kubeProxyTargets: [],
    events: [
      {
        type: "Normal",
        reason: "Started",
        object: "deploy/api",
        message: "초기 Pod 3개(api-1, api-2, api-3)가 Running/Ready 상태로 기동됨",
      },
    ],
    httpStatus: "",
    lastAction: "initial",
    lastSummary: "정상: Pod 3/3 Ready, Endpoints 3개 연결됨",
    nextUidSeq: 4,
    nextIpSeq: 14,
  };
}

/**
 * 순수 함수형 Kubernetes 조정 루프.
 * 입력 상태를 변이시키지 않고 ReplicaSet -> Scheduler -> EndpointSlice -> kube-proxy 순서로 재계산한다.
 */
export function reconcile(state: K8sClusterState): { next: K8sClusterState; traceSteps: string[] } {
  const next = cloneState(state);
  const traceSteps: string[] = [];

  // 1. ReplicaSet 조정: 원하는 복제본 수와 현재 활성 Pod 수를 맞춘다.
  const createdNames: string[] = [];
  while (next.pods.length < next.deployment.desired) {
    const podName = `${next.deployment.name}-${next.deployment.nextPodSeq}`;
    const uid = formatUid(next.nextUidSeq);
    next.deployment.nextPodSeq += 1;
    next.nextUidSeq += 1;
    next.pods.push({
      name: podName,
      uid,
      ip: "",
      labels: { ...next.deployment.templateLabels },
      phase: "Pending",
      ready: false,
      nodeName: null,
      cpuRequest: next.deployment.cpuRequest,
    });
    createdNames.push(`${podName}(${uid})`);
    next.events = pushEvent(next.events, {
      type: "Normal",
      reason: "SuccessfulCreate",
      object: `rs/${next.deployment.name}`,
      message: `Created pod: ${podName} (${uid}, cpu=${next.deployment.cpuRequest}m)`,
    });
  }
  if (createdNames.length > 0) {
    traceSteps.push(`ReplicaSet: 부족한 복제본 ${createdNames.length}개 생성 -> ${createdNames.join(", ")}`);
  } else {
    traceSteps.push(`ReplicaSet: desired=${next.deployment.desired}, active=${next.pods.length} (추가 생성 없음)`);
  }

  // 2. Scheduler 조정: Pending Pod에 대해 노드 가용 CPU(allocatableCpu - sum(requests))를 검사한다.
  const scheduledLogs: string[] = [];
  const failedLogs: string[] = [];
  for (const pod of next.pods) {
    if (pod.phase !== "Pending") continue;

    let notReady = 0;
    let cordoned = 0;
    let insufficientCpu = 0;
    const candidates: Array<{ node: K8sNode; freeCpu: number }> = [];

    for (const node of next.nodes) {
      if (!node.ready) {
        notReady += 1;
        continue;
      }
      if (node.cordoned) {
        cordoned += 1;
        continue;
      }
      const freeCpu = node.allocatableCpu - usedCpuOnNode(next.pods, node.name);
      if (freeCpu < pod.cpuRequest) {
        insufficientCpu += 1;
        continue;
      }
      candidates.push({ node, freeCpu });
    }

    candidates.sort((a, b) => b.freeCpu - a.freeCpu || a.node.name.localeCompare(b.node.name));
    const chosen = candidates[0];
    if (chosen) {
      const ip = podIpForNode(chosen.node.name, next.nextIpSeq);
      next.nextIpSeq += 1;
      pod.nodeName = chosen.node.name;
      pod.ip = ip;
      pod.phase = "Running";
      pod.ready = true;
      delete pod.reason;
      delete pod.message;
      next.events = pushEvent(next.events, {
        type: "Normal",
        reason: "Scheduled",
        object: `pod/${pod.name}`,
        message: `Successfully assigned default/${pod.name} to ${chosen.node.name} (free ${chosen.freeCpu - pod.cpuRequest}m left)`,
      });
      next.events = pushEvent(next.events, {
        type: "Normal",
        reason: "Started",
        object: `pod/${pod.name}`,
        message: `Started container api (${ip}) on ${chosen.node.name}`,
      });
      scheduledLogs.push(`${pod.name}->${chosen.node.name}`);
    } else {
      const reasons: string[] = [];
      if (insufficientCpu > 0) reasons.push(`${insufficientCpu} Insufficient cpu`);
      if (cordoned > 0) reasons.push(`${cordoned} node(s) were unschedulable`);
      if (notReady > 0) reasons.push(`${notReady} node(s) had NotReady status`);
      const detail = reasons.length > 0 ? reasons.join(", ") : "no nodes available";
      const message = `0/${next.nodes.length} nodes are available: ${detail}.`;
      pod.nodeName = null;
      pod.ip = "";
      pod.ready = false;
      pod.reason = "Unschedulable";
      pod.message = message;
      next.events = pushEvent(next.events, {
        type: "Warning",
        reason: "FailedScheduling",
        object: `pod/${pod.name}`,
        message,
      });
      failedLogs.push(`${pod.name} (${detail})`);
    }
  }
  if (scheduledLogs.length > 0 && failedLogs.length > 0) {
    traceSteps.push(`Scheduler: 배치 완료(${scheduledLogs.join(", ")}), 실패(${failedLogs.join(", ")})`);
  } else if (scheduledLogs.length > 0) {
    traceSteps.push(`Scheduler: 노드 CPU 확인 후 배치 완료 -> ${scheduledLogs.join(", ")}`);
  } else if (failedLogs.length > 0) {
    traceSteps.push(`Scheduler: 배치 실패(Pending 유지) -> ${failedLogs.join(", ")}`);
  } else {
    traceSteps.push("Scheduler: Pending Pod 없음 (모든 활성 Pod 배치됨)");
  }

  // 3. EndpointSlice 조정: Running && Ready && Service selector 일치 Pod만 등록한다.
  const endpoints = next.pods
    .filter((pod) => pod.phase === "Running" && pod.ready && pod.ip !== "" && labelsMatch(pod.labels, next.service.selector))
    .map((pod) => `${pod.ip}:${next.service.targetPort}`)
    .sort();
  next.endpoints = endpoints;
  traceSteps.push(
    `EndpointSlice: selector ${formatLabels(next.service.selector)} 일치 Running/Ready Pod ${endpoints.length}개 등록`,
  );

  // 4. kube-proxy DNAT 규칙 및 합성 curl 확인.
  next.kubeProxyTargets = [...endpoints];
  if (endpoints.length > 0) {
    next.httpStatus = "HTTP/1.1 200 OK";
    traceSteps.push(`kube-proxy: DNAT 대상 ${endpoints.length}개 갱신 -> curl ${next.httpStatus}`);
  } else {
    next.httpStatus = `curl: (7) Failed to connect to ${next.service.clusterIP} port ${next.service.port}: Connection refused`;
    traceSteps.push(`kube-proxy: DNAT 대상 0개 -> curl Connection refused`);
  }

  return { next, traceSteps };
}

function summarizeLabels(pods: K8sPod[]): string {
  const unique = Array.from(new Set(pods.map((pod) => formatLabels(pod.labels)))).sort();
  return unique.length > 0 ? unique.join(" | ") : "<none>";
}

function formatNodeStatus(node: K8sNode): string {
  const base = node.ready ? "Ready" : "NotReady";
  return node.cordoned ? `${base},SchedulingDisabled` : base;
}

function snapshotOf(state: K8sClusterState): Record<string, string> {
  const readyCount = state.pods.filter((p) => p.ready).length;
  const pendingCount = state.pods.filter((p) => p.phase === "Pending").length;
  const result: Record<string, string> = {
    Ready: `${readyCount}/${state.deployment.desired}`,
    Pending: String(pendingCount),
    Endpoints: String(state.endpoints.length),
    "Pod 라벨": summarizeLabels(state.pods),
    "CPU 요청": `${state.deployment.cpuRequest}m`,
    "Pod 목록": state.pods.map((p) => p.name).join(", ") || "<none>",
    "curl": state.endpoints.length > 0 ? "200 OK" : "Connection refused",
  };
  for (const node of state.nodes) {
    const used = usedCpuOnNode(state.pods, node.name);
    result[node.name] = `${formatNodeStatus(node)} (${used}m/${node.allocatableCpu}m)`;
  }
  return result;
}

function formatTerminal(state: K8sClusterState): string {
  const readyCount = state.pods.filter((p) => p.ready).length;
  const lines: string[] = [];

  lines.push("$ kubectl get svc api -o wide");
  lines.push("NAME   TYPE        CLUSTER-IP   PORT   SELECTOR");
  lines.push(
    `${state.service.name.padEnd(6)} ClusterIP   ${state.service.clusterIP.padEnd(12)} ${String(state.service.port).padEnd(6)} ${formatLabels(state.service.selector)}`,
  );

  lines.push("");
  lines.push("$ kubectl get nodes");
  lines.push("NAME       STATUS                     ALLOC   USED    FREE");
  for (const node of state.nodes) {
    const used = usedCpuOnNode(state.pods, node.name);
    const free = Math.max(0, node.allocatableCpu - used);
    lines.push(
      `${node.name.padEnd(10)} ${formatNodeStatus(node).padEnd(26)} ${(node.allocatableCpu + "m").padEnd(7)} ${(used + "m").padEnd(7)} ${free}m`,
    );
  }

  lines.push("");
  lines.push("$ kubectl get pods -o wide --show-labels");
  lines.push("NAME    UID           READY   STATUS    IP            NODE        CPU    LABELS");
  for (const pod of state.pods) {
    const readyStr = pod.ready ? "1/1" : "0/1";
    const ipStr = pod.ip || "<none>";
    const nodeStr = pod.nodeName ?? "<none>";
    lines.push(
      `${pod.name.padEnd(7)} ${pod.uid.padEnd(13)} ${readyStr.padEnd(7)} ${pod.phase.padEnd(9)} ${ipStr.padEnd(13)} ${nodeStr.padEnd(11)} ${(pod.cpuRequest + "m").padEnd(6)} ${formatLabels(pod.labels)}`,
    );
  }

  lines.push("");
  lines.push(`Ready           ${readyCount}/${state.deployment.desired}`);
  lines.push(`Endpoints       ${state.endpoints.length} (${state.endpoints.length > 0 ? state.endpoints.join(", ") : "<none>"})`);
  lines.push(
    `kube-proxy      ${
      state.kubeProxyTargets.length > 0
        ? state.kubeProxyTargets.map((ep) => `DNAT->${ep}`).join(", ")
        : "0 backends (REJECT/Connection refused)"
    }`,
  );

  lines.push("");
  lines.push("Events:");
  for (const event of state.events.slice(-4)) {
    lines.push(`  ${event.type.padEnd(7)} ${event.reason.padEnd(17)} ${event.object}  ${event.message}`);
  }

  lines.push("");
  lines.push(`$ curl -i http://${state.service.clusterIP}:${state.service.port}/healthz`);
  lines.push(state.httpStatus);

  return lines.join("\n");
}

function buildOverlay(state: K8sClusterState): EvidenceCase {
  const readyCount = state.pods.filter((p) => p.ready).length;
  const runningPods = state.pods.filter((p) => p.phase === "Running");
  const pendingPods = state.pods.filter((p) => p.phase === "Pending");
  const labelMismatch = runningPods.some((p) => !labelsMatch(p.labels, state.service.selector));
  const notReadyRunning = runningPods.some((p) => !p.ready);
  const drainedNode = state.nodes.find((n) => n.cordoned);

  if (state.endpoints.length === 0 && labelMismatch) {
    return {
      id: "k8s-sim-label-mismatch",
      label: "라벨 불일치",
      summary: "Pod는 Ready 상태이지만 Service selector와 맞지 않아 EndpointSlice가 0개다.",
      statusStrip: `시뮬레이션: 단절 · Ready ${readyCount}/${state.deployment.desired} · Endpoints 0`,
      highlightNodes: ["user", "ingress", "nw_clusterip", "kproxy", "apiserver", "cm"],
      highlightEdges: ["user--ingress", "ingress--nw_clusterip", "nw_clusterip--kproxy", "cm--nw_ep", "kproxy--nw_ep"],
      faultNodes: ["nw_ep", "pod"],
      faultBadges: { nw_ep: "0개", pod: "라벨 불일치" },
      terminal: "",
      nextCheck: "selector 정렬 복구 버튼을 눌러 EndpointSlice와 curl 200 OK 회복을 확인한다.",
    };
  }

  if (labelMismatch && state.endpoints.length > 0) {
    return {
      id: "k8s-sim-label-mismatch-partial",
      label: "부분 라벨 불일치",
      summary: "일부 Pod만 Service selector와 일치해 EndpointSlice가 축소 등록되었다.",
      statusStrip: `시뮬레이션: 부분 축소 · Ready ${readyCount}/${state.deployment.desired} · Endpoints ${state.endpoints.length}`,
      highlightNodes: ["user", "ingress", "nw_clusterip", "kproxy", "nw_ep", "cm"],
      highlightEdges: ["user--ingress", "ingress--nw_clusterip", "nw_clusterip--kproxy", "cm--nw_ep", "kproxy--nw_ep", "kproxy--pod"],
      faultNodes: ["pod", "nw_ep"],
      faultBadges: { pod: "일부 불일치", nw_ep: `${state.endpoints.length}/${state.deployment.desired}개` },
      terminal: "",
      nextCheck: "selector 정렬 복구 버튼을 눌러 모든 Pod 라벨을 Service selector와 맞춘다.",
    };
  }

  if (pendingPods.length > 0) {
    return {
      id: "k8s-sim-pending",
      label: "스케줄링 대기",
      summary: "노드 가용 CPU 부족으로 새 Pod이 Pending 상태에 머물고 있다.",
      statusStrip: `시뮬레이션: Pending ${pendingPods.length} · Endpoints ${state.endpoints.length}`,
      highlightNodes: ["user", "ingress", "nw_clusterip", "kproxy", "nw_ep", "apiserver", "cm"],
      highlightEdges: [
        "user--ingress",
        "ingress--nw_clusterip",
        "nw_clusterip--kproxy",
        "kproxy--nw_ep",
        "kproxy--pod",
        "kproxy--apiserver",
      ],
      faultNodes: ["pod"],
      faultBadges: { pod: `Pending ${pendingPods.length}` },
      terminal: "",
      nextCheck: "Events의 FailedScheduling 사유와 노드별 FREE CPU를 확인한 뒤 초기화로 복구한다.",
    };
  }

  if (notReadyRunning) {
    const faultNodes = state.endpoints.length === 0 ? ["nw_ep", "pod"] : ["pod"];
    const faultBadges: Record<string, string> =
      state.endpoints.length === 0
        ? { nw_ep: "0개", pod: `Ready ${readyCount}/${state.deployment.desired}` }
        : { pod: `Ready ${readyCount}/${state.deployment.desired}` };
    return {
      id: "k8s-sim-readiness",
      label: "Readiness 실패",
      summary: "일부 Pod의 Readiness 프로브가 실패해 EndpointSlice에서 제외되었다.",
      statusStrip: `시뮬레이션: 부분 축소 · Ready ${readyCount}/${state.deployment.desired} · Endpoints ${state.endpoints.length}`,
      highlightNodes: ["user", "ingress", "nw_clusterip", "kproxy", "nw_ep"],
      highlightEdges: ["user--ingress", "ingress--nw_clusterip", "nw_clusterip--kproxy", "kproxy--nw_ep", "kproxy--pod"],
      faultNodes,
      faultBadges,
      terminal: "",
      nextCheck: "Readiness 복구 버튼을 다시 누르면 제외된 Pod가 EndpointSlice에 재등록된다.",
    };
  }

  if (drainedNode) {
    return {
      id: "k8s-sim-drained",
      label: "노드 드레인",
      summary: `${drainedNode.name}이 cordon/drain되어 Pod들이 남은 노드로 재배치되었다.`,
      statusStrip: `시뮬레이션: ${drainedNode.name} 드레인 · Endpoints ${state.endpoints.length} · HTTP 200`,
      highlightNodes: ["user", "ingress", "nw_clusterip", "kproxy", "nw_ep", "pod", "cm"],
      highlightEdges: [
        "user--ingress",
        "ingress--nw_clusterip",
        "nw_clusterip--kproxy",
        "kproxy--nw_ep",
        "kproxy--pod",
        "cm--nw_ep",
      ],
      faultNodes: [],
      faultBadges: {},
      terminal: "",
      nextCheck: "worker-2의 FREE CPU가 줄어든 상태에서 CPU 요청 과다로 Pending 전환을 확인한다.",
    };
  }

  return {
    id: "k8s-sim-healthy",
    label: "정상",
    summary: "Service selector와 Pod 라벨이 일치하며 EndpointSlice를 통해 정상 라우팅 중이다.",
    statusStrip: `시뮬레이션: 정상 · Ready ${readyCount}/${state.deployment.desired} · Endpoints ${state.endpoints.length}`,
    highlightNodes: ["user", "ingress", "nw_clusterip", "kproxy", "nw_ep", "pod"],
    highlightEdges: ["user--ingress", "ingress--nw_clusterip", "nw_clusterip--kproxy", "kproxy--nw_ep", "kproxy--pod"],
    faultNodes: [],
    faultBadges: {},
    terminal: "",
    nextCheck: "Pod 라벨 변경이나 Readiness 실패로 EndpointSlice 재계산을 실험한다.",
  };
}

function buildResult(beforeState: K8sClusterState, nextState: K8sClusterState, traceSteps: string[]): SimulatorResult<K8sClusterState> {
  return {
    state: nextState,
    headline: nextState.lastSummary,
    diff: computeDiff(snapshotOf(beforeState), snapshotOf(nextState)),
    terminal: formatTerminal(nextState),
    traceSteps,
    overlay: buildOverlay(nextState),
  };
}

function describeHeadline(state: K8sClusterState, prefix: string): string {
  const readyCount = state.pods.filter((p) => p.ready).length;
  const pendingCount = state.pods.filter((p) => p.phase === "Pending").length;
  const status = state.endpoints.length > 0 ? "HTTP 200 OK" : "Connection refused";
  const pendingPart = pendingCount > 0 ? `, Pending ${pendingCount}` : "";
  return `${prefix} (Ready ${readyCount}/${state.deployment.desired}${pendingPart}, Endpoints ${state.endpoints.length}, ${status})`;
}

export const k8sReconcileSimulator: SimulatorPlugin<K8sClusterState> = {
  id: "k8s-reconcile",
  topicId: "k8s",
  title: "Kubernetes 조정 루프 시뮬레이터",
  summary: "ReplicaSet, Scheduler, EndpointSlice, kube-proxy가 상태 변화에 반응해 재계산되는 과정을 확인한다.",
  mapId: "C2-06",

  initial(): SimulatorResult<K8sClusterState> {
    const seed = createInitialSeed();
    const { next, traceSteps } = reconcile(seed);
    next.lastSummary = describeHeadline(next, "정상 기동");
    return buildResult(next, next, traceSteps);
  },

  actions(state: K8sClusterState): SimulatorAction[] {
    const api2 = state.pods.find((p) => p.name === "api-2") ?? state.pods.find((p) => p.phase === "Running");
    const isApi2Ready = api2 ? api2.ready : true;
    return [
      { id: "change-label", label: "Pod 라벨 변경 (app=backend)", kind: "fault" },
      { id: "repair-selector", label: "라벨·selector 정렬 복구", kind: "repair" },
      {
        id: "fail-readiness",
        label: isApi2Ready ? "api-2 Readiness 실패" : "api-2 Readiness 복구",
        kind: isApi2Ready ? "fault" : "repair",
      },
      { id: "kill-pod", label: "api-1 삭제 (자가치유)", kind: "fault" },
      { id: "spike-cpu", label: "CPU 요청 과다 (Pending)", kind: "fault" },
      { id: "drain-node", label: "worker-1 드레인", kind: "fault" },
      { id: "reset", label: "초기화", kind: "reset" },
    ];
  },

  dispatch(state: K8sClusterState, actionId: string): SimulatorResult<K8sClusterState> {
    if (actionId === "reset") {
      const seed = createInitialSeed();
      const { next, traceSteps } = reconcile(seed);
      next.lastAction = "reset";
      next.lastSummary = describeHeadline(next, "초기화 완료");
      return buildResult(state, next, [`Reset: 초기 3-Pod 정상 클러스터로 복원`, ...traceSteps]);
    }

    const draft = cloneState(state);
    const actionNotes: string[] = [];

    switch (actionId) {
      case "change-label": {
        draft.pods = draft.pods.map((pod) => ({
          ...pod,
          labels: { ...pod.labels, app: "backend" },
        }));
        draft.events = pushEvent(draft.events, {
          type: "Warning",
          reason: "LabelChanged",
          object: "pods/api",
          message: `Pod labels updated to app=backend (Service selector remains app=${draft.service.selector.app})`,
        });
        draft.lastAction = actionId;
        actionNotes.push("Action: 모든 Pod 라벨을 app=backend로 변경 (Service selector는 app=api 유지)");
        break;
      }

      case "repair-selector": {
        const expectedApp = draft.service.selector.app ?? "api";
        draft.deployment.templateLabels = { ...draft.deployment.templateLabels, app: expectedApp };
        draft.pods = draft.pods.map((pod) => ({
          ...pod,
          labels: { ...pod.labels, app: expectedApp },
        }));
        draft.events = pushEvent(draft.events, {
          type: "Normal",
          reason: "SelectorAligned",
          object: "svc/api",
          message: `Restored Pod labels to app=${expectedApp} matching Service selector`,
        });
        draft.lastAction = actionId;
        actionNotes.push(`Action: Pod 라벨을 app=${expectedApp}로 정렬해 Service selector와 일치시킴`);
        break;
      }

      case "fail-readiness": {
        const target = draft.pods.find((pod) => pod.name === "api-2") ?? draft.pods.find((pod) => pod.phase === "Running");
        if (!target) {
          actionNotes.push("Action: Readiness를 전환할 실행 중 Pod가 없음");
          break;
        }
        target.ready = !target.ready;
        if (target.ready) {
          draft.events = pushEvent(draft.events, {
            type: "Normal",
            reason: "Ready",
            object: `pod/${target.name}`,
            message: "Readiness probe succeeded: HTTP 200 OK",
          });
          actionNotes.push(`Action: ${target.name} Readiness 프로브 복구 (ready=true)`);
        } else {
          draft.events = pushEvent(draft.events, {
            type: "Warning",
            reason: "Unhealthy",
            object: `pod/${target.name}`,
            message: "Readiness probe failed: HTTP probe failed with statuscode: 503",
          });
          actionNotes.push(`Action: ${target.name} Readiness 프로브 실패 (ready=false)`);
        }
        draft.lastAction = actionId;
        break;
      }

      case "kill-pod": {
        const targetIndex = draft.pods.findIndex((pod) => pod.name === "api-1");
        const removeIdx = targetIndex >= 0 ? targetIndex : 0;
        const removed = draft.pods[removeIdx];
        if (removed) {
          draft.pods.splice(removeIdx, 1);
          draft.events = pushEvent(draft.events, {
            type: "Normal",
            reason: "Killing",
            object: `pod/${removed.name}`,
            message: `Stopping container api (${removed.uid}) on ${removed.nodeName ?? "unscheduled"}`,
          });
          actionNotes.push(`Action: ${removed.name}(${removed.uid}) 삭제`);
        }
        draft.lastAction = actionId;
        break;
      }

      case "spike-cpu": {
        draft.deployment.cpuRequest = SPIKE_CPU_REQUEST;
        draft.deployment.desired = Math.min(MAX_DESIRED_PODS, Math.max(draft.deployment.desired + 1, draft.pods.length + 1));
        draft.events = pushEvent(draft.events, {
          type: "Warning",
          reason: "ScaledWithHighCpu",
          object: `deploy/${draft.deployment.name}`,
          message: `Scaled desired replicas to ${draft.deployment.desired} with cpu request ${SPIKE_CPU_REQUEST}m`,
        });
        draft.lastAction = actionId;
        actionNotes.push(`Action: CPU 요청을 ${SPIKE_CPU_REQUEST}m로 상향하고 desired를 ${draft.deployment.desired}로 확장`);
        break;
      }

      case "drain-node": {
        const worker1 = draft.nodes.find((node) => node.name === "worker-1");
        if (worker1) {
          worker1.cordoned = true;
          const evicted = draft.pods.filter((pod) => pod.nodeName === worker1.name);
          if (evicted.length > 0) {
            draft.pods = draft.pods.filter((pod) => pod.nodeName !== worker1.name);
            for (const pod of evicted) {
              draft.events = pushEvent(draft.events, {
                type: "Normal",
                reason: "Evicted",
                object: `pod/${pod.name}`,
                message: `Evicted from ${worker1.name} (node cordoned and drained)`,
              });
            }
            actionNotes.push(`Action: worker-1 cordon/drain 수행 -> ${evicted.map((p) => p.name).join(", ")} 축출`);
          } else {
            draft.events = pushEvent(draft.events, {
              type: "Normal",
              reason: "NodeCordoned",
              object: `node/${worker1.name}`,
              message: "worker-1 is already cordoned with no running pods",
            });
            actionNotes.push("Action: worker-1은 이미 cordon 상태이며 축출할 Pod가 없음");
          }
        }
        draft.lastAction = actionId;
        break;
      }

      default:
        actionNotes.push(`Action: 알 수 없는 동작(${actionId}), 현재 상태 재조정`);
    }

    const { next, traceSteps } = reconcile(draft);
    const labelMap: Record<string, string> = {
      "change-label": "라벨 불일치",
      "repair-selector": "selector 정렬 복구",
      "fail-readiness": next.pods.some((p) => p.phase === "Running" && !p.ready) ? "Readiness 실패" : "Readiness 복구",
      "kill-pod": "Pod 삭제 후 자가치유",
      "spike-cpu": "CPU 요청 과다",
      "drain-node": "worker-1 드레인",
    };
    next.lastSummary = describeHeadline(next, labelMap[actionId] ?? "상태 재조정");
    return buildResult(state, next, [...actionNotes, ...traceSteps]);
  },
};

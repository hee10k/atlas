import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { k8sReconcileSimulator, reconcile, type K8sClusterState } from "../../src/simulator/k8s-reconcile.ts";

const c206 = JSON.parse(
  fs.readFileSync(new URL("../../content/topics/k8s/maps/C2-06.json", import.meta.url), "utf8"),
) as {
  id: string;
  diagram: {
    nodes: Array<{ id: string }>;
    edges: Array<{ from: string; to: string }>;
  };
};
const C206_NODES = new Set(c206.diagram.nodes.map((n) => n.id));
const C206_EDGES = new Set(c206.diagram.edges.map((e) => `${e.from}--${e.to}`));

function assertValidOverlay(overlay: {
  highlightNodes?: string[];
  highlightEdges?: string[];
  faultNodes?: string[];
  faultBadges?: Record<string, string>;
}): void {
  for (const id of overlay.highlightNodes ?? []) assert.ok(C206_NODES.has(id), `unknown node: ${id}`);
  for (const id of overlay.faultNodes ?? []) assert.ok(C206_NODES.has(id), `unknown fault node: ${id}`);
  for (const id of Object.keys(overlay.faultBadges ?? {})) assert.ok(C206_NODES.has(id), `unknown badge node: ${id}`);
  for (const id of overlay.highlightEdges ?? []) assert.ok(C206_EDGES.has(id), `unknown edge: ${id}`);
}

test("Pod 라벨 변경 시 Ready 3/3는 유지되지만 EndpointSlice 주소가 0개로 재계산된다", () => {
  const init = k8sReconcileSimulator.initial();
  assert.equal(init.state.endpoints.length, 3);
  assert.equal(init.state.kubeProxyTargets.length, 3);
  assert.match(init.state.httpStatus, /HTTP\/1\.1 200 OK/);
  assertValidOverlay(init.overlay);

  const broken = k8sReconcileSimulator.dispatch(init.state, "change-label");
  assert.equal(broken.state.pods.filter((p) => p.ready).length, 3);
  assert.equal(broken.state.endpoints.length, 0);
  assert.equal(broken.state.kubeProxyTargets.length, 0);
  assert.match(broken.terminal, /Endpoints\s+0/);
  assert.match(broken.terminal, /Connection refused/);
  assert.ok(broken.overlay.faultNodes?.includes("nw_ep"));
  assert.ok(broken.overlay.faultNodes?.includes("pod"));
  assertValidOverlay(broken.overlay);

  const fixed = k8sReconcileSimulator.dispatch(broken.state, "repair-selector");
  assert.equal(fixed.state.endpoints.length, 3);
  assert.equal(fixed.state.kubeProxyTargets.length, 3);
  assert.match(fixed.terminal, /HTTP\/1\.1 200/);
  assert.equal(fixed.overlay.faultNodes?.length ?? 0, 0);
  assertValidOverlay(fixed.overlay);
});

test("change-label 후 kill-pod 시 일부 Pod만 매칭되어 부분 축소 오버레이를 반환한다", () => {
  const init = k8sReconcileSimulator.initial();
  const broken = k8sReconcileSimulator.dispatch(init.state, "change-label");
  const partial = k8sReconcileSimulator.dispatch(broken.state, "kill-pod");

  assert.equal(partial.state.endpoints.length, 1);
  assert.equal(partial.state.pods.filter((p) => p.ready).length, 3);
  assert.notEqual(partial.overlay.id, "k8s-sim-healthy");
  assert.equal(partial.overlay.id, "k8s-sim-label-mismatch-partial");
  assert.ok(partial.overlay.faultNodes?.includes("pod"));
  assert.ok(partial.overlay.faultNodes?.includes("nw_ep"));
  assert.match(partial.overlay.statusStrip ?? "", /부분 축소/);
  assertValidOverlay(partial.overlay);
});

test("CPU 요청량 과다 설정 시 Scheduler가 Pending(Insufficient cpu)을 기록한다", () => {
  const init = k8sReconcileSimulator.initial();
  const pending = k8sReconcileSimulator.dispatch(init.state, "spike-cpu");
  assert.ok(pending.state.pods.some((p) => p.phase === "Pending"));
  assert.match(pending.terminal, /Insufficient cpu/);
  assert.ok(pending.state.events.some((e) => e.reason === "FailedScheduling" && /Insufficient cpu/.test(e.message)));
  assert.ok(pending.overlay.faultNodes?.includes("pod"));
  assertValidOverlay(pending.overlay);
});

test("fail-readiness는 api-2를 토글해 EndpointSlice를 2/3로 축소했다가 복구한다", () => {
  const init = k8sReconcileSimulator.initial();
  const degraded = k8sReconcileSimulator.dispatch(init.state, "fail-readiness");
  const api2 = degraded.state.pods.find((p) => p.name === "api-2");
  assert.equal(api2?.ready, false);
  assert.equal(degraded.state.endpoints.length, 2);
  assert.equal(degraded.state.kubeProxyTargets.length, 2);
  assert.match(degraded.terminal, /Endpoints\s+2/);
  assert.match(degraded.terminal, /HTTP\/1\.1 200 OK/);
  assert.ok(degraded.overlay.faultNodes?.includes("pod"));
  assertValidOverlay(degraded.overlay);

  const restored = k8sReconcileSimulator.dispatch(degraded.state, "fail-readiness");
  assert.equal(restored.state.pods.find((p) => p.name === "api-2")?.ready, true);
  assert.equal(restored.state.endpoints.length, 3);
  assert.equal(restored.overlay.faultNodes?.length ?? 0, 0);
});

test("kill-pod는 api-1을 삭제하고 ReplicaSet이 새 UID의 대체 Pod을 생성·스케줄링한다", () => {
  const init = k8sReconcileSimulator.initial();
  const oldApi1 = init.state.pods.find((p) => p.name === "api-1");
  assert.ok(oldApi1);
  const oldUids = new Set(init.state.pods.map((p) => p.uid));

  const replaced = k8sReconcileSimulator.dispatch(init.state, "kill-pod");
  assert.equal(replaced.state.pods.length, 3);
  assert.equal(replaced.state.pods.some((p) => p.name === "api-1"), false);
  const newPod = replaced.state.pods.find((p) => !oldUids.has(p.uid));
  assert.ok(newPod);
  assert.equal(newPod.phase, "Running");
  assert.equal(newPod.ready, true);
  assert.ok(newPod.nodeName === "worker-1" || newPod.nodeName === "worker-2");
  assert.notEqual(newPod.uid, oldApi1.uid);
  assert.equal(replaced.state.endpoints.length, 3);
  assertValidOverlay(replaced.overlay);
});

test("drain-node는 worker-1을 cordon/drain하여 Pod들을 worker-2로 재배치하고 용량 부족 시 Pending으로 둔다", () => {
  const init = k8sReconcileSimulator.initial();
  const drained = k8sReconcileSimulator.dispatch(init.state, "drain-node");
  const w1 = drained.state.nodes.find((n) => n.name === "worker-1");
  assert.equal(w1?.cordoned, true);
  assert.equal(drained.state.pods.filter((p) => p.nodeName === "worker-1").length, 0);
  assert.equal(drained.state.pods.filter((p) => p.nodeName === "worker-2" && p.phase === "Running").length, 3);
  assert.equal(drained.state.endpoints.length, 3);
  assertValidOverlay(drained.overlay);

  // worker-2 allocatable을 600m으로 줄이면 250m x 3 = 750m이므로 1개는 Pending으로 남아야 한다.
  const tight: K8sClusterState = structuredClone(init.state);
  tight.nodes = tight.nodes.map((n) => (n.name === "worker-2" ? { ...n, allocatableCpu: 600 } : n));
  const tightDrained = k8sReconcileSimulator.dispatch(tight, "drain-node");
  assert.equal(tightDrained.state.pods.filter((p) => p.nodeName === "worker-2").length, 2);
  assert.equal(tightDrained.state.pods.filter((p) => p.phase === "Pending").length, 1);
  assert.match(tightDrained.terminal, /Insufficient cpu/);
  assertValidOverlay(tightDrained.overlay);
});

test("reset은 초기 건강한 3-Pod 상태로 복귀하고 reconcile은 입력 상태를 변이시키지 않는다", () => {
  const init = k8sReconcileSimulator.initial();
  const snapshot = structuredClone(init.state);
  const { next, traceSteps } = reconcile(init.state);
  assert.deepEqual(init.state, snapshot);
  assert.equal(next.endpoints.length, 3);
  assert.ok(traceSteps.length >= 4);

  const mutated = k8sReconcileSimulator.dispatch(init.state, "change-label");
  const drained = k8sReconcileSimulator.dispatch(mutated.state, "drain-node");
  const spiked = k8sReconcileSimulator.dispatch(drained.state, "spike-cpu");
  const reset = k8sReconcileSimulator.dispatch(spiked.state, "reset");
  assert.equal(reset.state.pods.length, 3);
  assert.equal(reset.state.deployment.desired, 3);
  assert.equal(reset.state.deployment.cpuRequest, 250);
  assert.equal(reset.state.nodes.find((n) => n.name === "worker-1")?.cordoned, false);
  assert.equal(reset.state.endpoints.length, 3);
  assert.match(reset.terminal, /HTTP\/1\.1 200 OK/);
  assert.equal(reset.overlay.faultNodes?.length ?? 0, 0);
});

test("k8sReconcileSimulator 메타데이터와 액션 목록이 C2-06 및 필수 액션과 일치한다", () => {
  assert.equal(k8sReconcileSimulator.id, "k8s-reconcile");
  assert.equal(k8sReconcileSimulator.topicId, "k8s");
  assert.equal(k8sReconcileSimulator.mapId, "C2-06");
  const init = k8sReconcileSimulator.initial();
  const actionIds = k8sReconcileSimulator.actions(init.state).map((a) => a.id);
  for (const required of ["change-label", "repair-selector", "fail-readiness", "kill-pod", "spike-cpu", "drain-node", "reset"]) {
    assert.ok(actionIds.includes(required), `missing action: ${required}`);
  }
});

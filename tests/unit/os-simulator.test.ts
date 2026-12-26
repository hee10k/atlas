import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { osKernelSimulator, stepKernelState, type OsKernelState } from "../../src/simulator/os-kernel.ts";

function loadC201GraphSets(): { nodes: Set<string>; edges: Set<string> } {
  const c201 = JSON.parse(
    fs.readFileSync(new URL("../../content/topics/os/maps/C2-01.json", import.meta.url), "utf8"),
  ) as {
    id: string;
    diagram: {
      nodes: Array<{ id: string }>;
      edges: Array<{ from: string; to: string }>;
    };
  };
  return {
    nodes: new Set(c201.diagram.nodes.map((n) => n.id)),
    edges: new Set(c201.diagram.edges.map((e) => `${e.from}--${e.to}`)),
  };
}

function assertValidOverlay(overlay: {
  highlightNodes?: string[];
  highlightEdges?: string[];
  faultNodes?: string[];
  faultBadges?: Record<string, string>;
}): void {
  const { nodes, edges } = loadC201GraphSets();
  for (const id of overlay.highlightNodes ?? []) assert.ok(nodes.has(id), `unknown node: ${id}`);
  for (const id of overlay.faultNodes ?? []) assert.ok(nodes.has(id), `unknown fault node: ${id}`);
  for (const id of Object.keys(overlay.faultBadges ?? {})) assert.ok(nodes.has(id), `unknown badge node: ${id}`);
  for (const id of overlay.highlightEdges ?? []) assert.ok(edges.has(id), `unknown edge: ${id}`);
}

function assertCpuTotals100(state: OsKernelState): void {
  assert.equal(state.cpuUs + state.cpuSy + state.cpuWa + state.cpuId, 100);
}

test("osKernelSimulator 메타데이터와 필수 액션 목록이 C2-01 및 OS 시나리오와 일치한다", () => {
  assert.equal(osKernelSimulator.id, "os-kernel");
  assert.equal(osKernelSimulator.topicId, "os");
  assert.equal(osKernelSimulator.mapId, "C2-01");
  const init = osKernelSimulator.initial();
  assert.equal(init.state.cores, 4);
  assert.equal(init.state.memTotalGi, 16);
  assert.equal(init.state.dStateProcs, 0);
  assert.equal(init.state.deadlockedThreads, 0);
  assert.equal(init.state.oomKills, 0);
  assertCpuTotals100(init.state);
  assertValidOverlay(init.overlay);

  const ids = osKernelSimulator.actions(init.state).map((a) => a.id);
  for (const required of [
    "cpu-bound",
    "io-wait-d",
    "page-cache-healthy",
    "mem-leak-oom",
    "deadlock-ab",
    "repair-lock-order",
    "reset",
  ]) {
    assert.ok(ids.includes(required), `missing action: ${required}`);
  }
});

test("CPU 바운드 폭주 시 4코어 포화(%us>=90), r 증가, D=0, Load 상승이 반영된다", () => {
  const init = osKernelSimulator.initial();
  const cpu = osKernelSimulator.dispatch(init.state, "cpu-bound");
  assert.ok(cpu.state.cpuUs >= 90);
  assert.ok(cpu.state.runQueue >= 10);
  assert.equal(cpu.state.dStateProcs, 0);
  assert.ok(cpu.state.loadAvg1m >= 10);
  assertCpuTotals100(cpu.state);
  assert.match(cpu.terminal, /%us/);
  assert.match(cpu.terminal, /load average/);
  assert.ok(cpu.overlay.faultNodes?.includes("proc_sched"));
  assertValidOverlay(cpu.overlay);
});

test("I/O Wait D-상태 폭증 시 %us는 낮고 D-상태 프로세스 수가 Load를 끌어올린다", () => {
  const init = osKernelSimulator.initial();
  const io = osKernelSimulator.dispatch(init.state, "io-wait-d");
  assert.ok(io.state.dStateProcs >= 10);
  assert.ok(io.state.cpuUs < 20);
  assert.ok(io.state.cpuWa >= 70);
  assert.ok(io.state.loadAvg1m >= 15);
  assertCpuTotals100(io.state);
  assert.match(io.terminal, /%wa/);
  assert.match(io.terminal, /\bD\b/);
  assert.ok(io.overlay.faultNodes?.includes("vfs_storage"));
  assertValidOverlay(io.overlay);
});

test("page-cache-healthy 시 free가 작아도 buff/cache와 available이 충분해 정상 상태다", () => {
  const init = osKernelSimulator.initial();
  const cached = osKernelSimulator.dispatch(init.state, "page-cache-healthy");
  assert.ok(cached.state.memFreeGi <= 0.35);
  assert.ok(cached.state.pageCacheGi >= 11);
  assert.ok(cached.state.memAvailableGi >= 11);
  assert.equal(cached.state.oomKills, 0);
  assert.equal(cached.overlay.faultNodes?.length ?? 0, 0);
  assertCpuTotals100(cached.state);
  assert.match(cached.terminal, /free -h/);
  assert.match(cached.terminal, /240Mi/);
  assert.match(cached.terminal, /available/);
  assert.match(cached.headline, /240Mi/);
  assertValidOverlay(cached.overlay);
});

test("mem-leak-oom 시 익명 RSS 급증, available 붕괴, Direct Reclaim 및 OOM Killer SIGKILL이 발생한다", () => {
  const init = osKernelSimulator.initial();
  const oom = osKernelSimulator.dispatch(init.state, "mem-leak-oom");
  assert.ok(oom.state.memAnonGi >= 14);
  assert.ok(oom.state.memAvailableGi < 1.2);
  assert.ok(oom.state.swapInRate > 0);
  assert.ok(oom.state.directReclaimCount > 0);
  assert.ok(oom.state.oomKills >= 1);
  assertCpuTotals100(oom.state);
  assert.match(oom.terminal, /OOM/);
  assert.match(oom.terminal, /SIGKILL/);
  assert.match(oom.terminal, /kswapd|direct reclaim/i);
  assert.ok(oom.overlay.faultNodes?.includes("virt_mem"));
  assertValidOverlay(oom.overlay);
});

test("deadlock-ab로 순환 대기가 발생하고 repair-lock-order로 교착 상태가 해소된다", () => {
  const init = osKernelSimulator.initial();
  const dead = osKernelSimulator.dispatch(init.state, "deadlock-ab");
  assert.ok(dead.state.deadlockedThreads >= 2);
  assert.equal(dead.state.lockOrderFixed, false);
  assertCpuTotals100(dead.state);
  assert.match(dead.terminal, /futex_wait_queue/);
  assert.ok(dead.overlay.faultNodes?.includes("sync_lock"));
  assertValidOverlay(dead.overlay);

  const repaired = osKernelSimulator.dispatch(dead.state, "repair-lock-order");
  assert.equal(repaired.state.deadlockedThreads, 0);
  assert.equal(repaired.state.lockOrderFixed, true);
  assert.equal(repaired.overlay.faultNodes?.length ?? 0, 0);
  assertCpuTotals100(repaired.state);
  assertValidOverlay(repaired.overlay);
});

test("reset은 상태를 초기화하고 stepKernelState는 입력 상태를 변이시키지 않는다", () => {
  const init = osKernelSimulator.initial();
  const snapshot = structuredClone(init.state);
  const { next } = stepKernelState(init.state, "cpu-bound");
  assert.deepEqual(init.state, snapshot);
  assert.ok(next.cpuUs >= 90);

  const oom = osKernelSimulator.dispatch(next, "mem-leak-oom");
  const reset = osKernelSimulator.dispatch(oom.state, "reset");
  assert.equal(reset.state.dStateProcs, 0);
  assert.equal(reset.state.deadlockedThreads, 0);
  assert.equal(reset.state.oomKills, 0);
  assert.equal(reset.state.status, "healthy");
  assert.equal(reset.overlay.faultNodes?.length ?? 0, 0);
  assertCpuTotals100(reset.state);
  assertValidOverlay(reset.overlay);
});

test("시나리오 전환(io-wait-d -> mem-leak-oom -> deadlock-ab -> repair-lock-order) 시 비활성 상태가 누출되지 않는다", () => {
  const init = osKernelSimulator.initial();
  const io = osKernelSimulator.dispatch(init.state, "io-wait-d");
  assert.equal(io.state.dirtyPagesMi, 1840);

  const oom = osKernelSimulator.dispatch(io.state, "mem-leak-oom");
  assert.equal(oom.state.dStateProcs, 2);
  assert.equal(oom.state.dirtyPagesMi, 24);
  assert.equal(oom.state.oomKills, 1);
  assert.equal(oom.state.swapInRate, 640);

  const dead = osKernelSimulator.dispatch(oom.state, "deadlock-ab");
  assert.equal(dead.state.oomKills, 0);
  assert.equal(dead.state.swapInRate, 0);
  assert.equal(dead.state.directReclaimCount, 0);
  assert.equal(dead.state.dirtyPagesMi, 24);
  assert.equal(dead.state.memAnonGi, 3.1);
  assert.equal(dead.state.deadlockedThreads, 2);
  assertValidOverlay(dead.overlay);

  const repaired = osKernelSimulator.dispatch(dead.state, "repair-lock-order");
  assert.equal(repaired.state.oomKills, 0);
  assert.equal(repaired.state.swapInRate, 0);
  assert.equal(repaired.state.dirtyPagesMi, 24);
  assert.equal(repaired.state.memAnonGi, 3.1);
  assert.equal(repaired.state.deadlockedThreads, 0);
  assert.equal(repaired.state.lockOrderFixed, true);
  assertValidOverlay(repaired.overlay);
});

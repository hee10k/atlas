import type { EvidenceCase } from "../types.ts";
import { computeDiff, type SimulatorAction, type SimulatorPlugin, type SimulatorResult } from "./engine.ts";

export type OsScenarioStatus =
  | "healthy"
  | "cpu-bound"
  | "io-wait-d"
  | "page-cache-healthy"
  | "mem-leak-oom"
  | "deadlock-ab"
  | "lock-repaired";

export interface OsKernelState {
  cores: number;
  runQueue: number;
  dStateProcs: number;
  cpuUs: number;
  cpuSy: number;
  cpuWa: number;
  cpuId: number;
  loadAvg1m: number;
  memTotalGi: number;
  memAnonGi: number;
  pageCacheGi: number;
  slabReclaimGi: number;
  kernelFixedGi: number;
  memFreeGi: number;
  memAvailableGi: number;
  swapInRate: number;
  directReclaimCount: number;
  oomKills: number;
  deadlockedThreads: number;
  lockOrderFixed: boolean;
  dirtyPagesMi: number;
  ioLatencyMs: number;
  status: OsScenarioStatus;
  lastAction: string;
  lastSummary: string;
  dmesgEvents: string[];
}

const MAX_DMESG = 6;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function cloneState(state: OsKernelState): OsKernelState {
  return {
    ...state,
    dmesgEvents: [...state.dmesgEvents],
  };
}

function pushDmesg(events: string[], line: string): string[] {
  const next = [...events, line];
  return next.length > MAX_DMESG ? next.slice(next.length - MAX_DMESG) : next;
}

/** CPU 합계(100%), Load Average, free/available 메모리를 순수 함수로 재계산한다. */
function recomputeMetrics(state: OsKernelState): OsKernelState {
  const next = cloneState(state);

  // CPU 비중 합계가 항상 정확히 100이 되도록 %id를 잔여로 정규화한다.
  const active = Math.min(100, Math.max(0, Math.round(next.cpuUs) + Math.round(next.cpuSy) + Math.round(next.cpuWa)));
  next.cpuUs = Math.max(0, Math.round(next.cpuUs));
  next.cpuSy = Math.max(0, Math.round(next.cpuSy));
  next.cpuWa = Math.max(0, Math.round(next.cpuWa));
  next.cpuId = 100 - active;

  // Linux Load Average는 실행 가능(r) + 인터럽트 불가 수면(D) 태스크 수요를 반영한다.
  next.loadAvg1m =
    next.runQueue === 0 && next.dStateProcs === 0
      ? 0.2
      : round1(next.runQueue * 0.95 + next.dStateProcs * 1.015);

  // 물리 메모리(16GiB) 회계: free = total - anon - pageCache - kernelFixed
  const rawFree = next.memTotalGi - next.memAnonGi - next.pageCacheGi - next.kernelFixedGi;
  next.memFreeGi = round3(Math.max(0.08, rawFree));

  const reclaimableCache = Math.max(0, next.pageCacheGi * 0.94);
  const reclaimableSlab = Math.max(0, next.slabReclaimGi * 0.85);
  const maxAvailable = Math.max(0.08, next.memTotalGi - next.memAnonGi - next.kernelFixedGi * 0.5);
  next.memAvailableGi = round3(Math.min(maxAvailable, next.memFreeGi + reclaimableCache + reclaimableSlab));

  return next;
}

function createBaselineState(): OsKernelState {
  return recomputeMetrics({
    cores: 4,
    runQueue: 1,
    dStateProcs: 0,
    cpuUs: 14,
    cpuSy: 4,
    cpuWa: 1,
    cpuId: 81,
    loadAvg1m: 1.0,
    memTotalGi: 16,
    memAnonGi: 3.1,
    pageCacheGi: 2.8,
    slabReclaimGi: 0.35,
    kernelFixedGi: 0.45,
    memFreeGi: 9.65,
    memAvailableGi: 12.58,
    swapInRate: 0,
    directReclaimCount: 0,
    oomKills: 0,
    deadlockedThreads: 0,
    lockOrderFixed: false,
    dirtyPagesMi: 24,
    ioLatencyMs: 2.1,
    status: "healthy",
    lastAction: "initial",
    lastSummary: "정상 기동: 4코어 여유, Load 1.0, available 12.6Gi",
    dmesgEvents: [
      "[    0.000] Linux version 6.8.0 (4 CPUs, 16GiB RAM)",
      "[   12.408] ext4 mounted /data with ordered journaling",
    ],
  });
}

function formatGiOrMi(gi: number): string {
  if (gi < 1.0) return `${Math.round(gi * 1024)}Mi`;
  return `${round1(gi).toFixed(1)}Gi`;
}

export function stepKernelState(state: OsKernelState, actionId: string): { next: OsKernelState; traceSteps: string[] } {
  const traceSteps: string[] = [];
  let draft: OsKernelState;

  switch (actionId) {
    case "reset": {
      const fresh = createBaselineState();
      fresh.lastAction = "reset";
      fresh.lastSummary = "초기화 완료: 정상 4코어·16GiB 기준 상태 복원";
      return {
        next: fresh,
        traceSteps: [
          "Reset: CPU, 런큐, 메모리 회계, 락 대기 큐를 기준 상태로 복원",
          `Scheduler: r=${fresh.runQueue}, D=${fresh.dStateProcs}, Load=${fresh.loadAvg1m.toFixed(1)}`,
          `Memory: free=${formatGiOrMi(fresh.memFreeGi)}, buff/cache=${formatGiOrMi(fresh.pageCacheGi)}, available=${formatGiOrMi(fresh.memAvailableGi)}`,
        ],
      };
    }

    case "cpu-bound": {
      draft = createBaselineState();
      draft.runQueue = 12;
      draft.dStateProcs = 0;
      draft.cpuUs = 96;
      draft.cpuSy = 3;
      draft.cpuWa = 0;
      draft.dirtyPagesMi = 32;
      draft.ioLatencyMs = 2.4;
      draft.status = "cpu-bound";
      draft.lastAction = actionId;
      draft.dmesgEvents = pushDmesg(draft.dmesgEvents, "[ 1042.110] sched: 4 CPUs saturated by worker pool (runnable=12)");
      traceSteps.push("Action: 12개 연산 스레드 동시 투입 (4코어 포화)");
      traceSteps.push("Scheduler: 런큐 r=12, D=0 -> %us 96%, %sy 3%, %id 1%");
      traceSteps.push("Load Average: 실행 대기(r)만으로 1m Load가 11.4까지 상승");
      break;
    }

    case "io-wait-d": {
      draft = createBaselineState();
      draft.runQueue = 1;
      draft.dStateProcs = 16;
      draft.cpuUs = 4;
      draft.cpuSy = 2;
      draft.cpuWa = 76;
      draft.dirtyPagesMi = 1840;
      draft.ioLatencyMs = 420;
      draft.status = "io-wait-d";
      draft.lastAction = actionId;
      draft.dmesgEvents = pushDmesg(draft.dmesgEvents, "[ 1188.502] blk-mq: nvme0n1 queue depth stalled (16 tasks in D-state)");
      traceSteps.push("Action: NVMe 쓰기 지연 및 fsync 정체 주입");
      traceSteps.push("VFS/Block: 16개 스레드가 io_schedule(D-상태)로 대기 진입");
      traceSteps.push("CPU vs Load: %us는 4%로 낮지만 D=16이 Load를 17.2로 끌어올림");
      break;
    }

    case "page-cache-healthy": {
      draft = createBaselineState();
      draft.runQueue = 1;
      draft.dStateProcs = 0;
      draft.cpuUs = 18;
      draft.cpuSy = 5;
      draft.cpuWa = 2;
      draft.memAnonGi = 3.2;
      draft.pageCacheGi = 12.1;
      draft.slabReclaimGi = 0.26;
      draft.kernelFixedGi = 0.466;
      draft.dirtyPagesMi = 96;
      draft.ioLatencyMs = 1.6;
      draft.status = "page-cache-healthy";
      draft.lastAction = actionId;
      draft.dmesgEvents = pushDmesg(draft.dmesgEvents, "[ 1290.004] vm: clean page cache warm (12.1Gi reclaimable, healthy)");
      traceSteps.push("Action: 대용량 순차 읽기로 파일 페이지 캐시 적재");
      traceSteps.push("Memory: free는 240Mi 수준이나 buff/cache 12.1Gi는 즉시 회수 가능");
      traceSteps.push("판정: available 11.8Gi로 충분 -> 메모리 누수나 OOM 위험 없음");
      break;
    }

    case "mem-leak-oom": {
      draft = createBaselineState();
      draft.runQueue = 6;
      draft.dStateProcs = 2;
      draft.cpuUs = 42;
      draft.cpuSy = 26;
      draft.cpuWa = 24;
      draft.memAnonGi = 14.9;
      draft.pageCacheGi = 0.45;
      draft.slabReclaimGi = 0.12;
      draft.kernelFixedGi = 0.45;
      draft.swapInRate = 640;
      draft.directReclaimCount = 48;
      draft.oomKills = 1;
      draft.status = "mem-leak-oom";
      draft.lastAction = actionId;
      draft.dmesgEvents = pushDmesg(draft.dmesgEvents, "[ 1412.221] kswapd0: watermark breached, entering direct reclaim");
      draft.dmesgEvents = pushDmesg(
        draft.dmesgEvents,
        `[ 1412.884] Out of memory (OOM Killer): Killed process 4812 (worker) total-vm:16012400kB, anon-rss:15120800kB (SIGKILL #${draft.oomKills})`,
      );
      traceSteps.push("Action: 회수 불가능한 익명 RSS 급증 주입");
      traceSteps.push("kswapd -> Direct Reclaim: 클린 캐시 0.45Gi까지 소진 후 앱 스레드 직접 회수 진입");
      traceSteps.push(`OOM Killer: available 붕괴 -> worker에 SIGKILL 전송 (누적 ${draft.oomKills}회)`);
      break;
    }

    case "deadlock-ab": {
      draft = createBaselineState();
      draft.runQueue = 0;
      draft.dStateProcs = 0;
      draft.cpuUs = 3;
      draft.cpuSy = 1;
      draft.cpuWa = 0;
      draft.deadlockedThreads = 2;
      draft.lockOrderFixed = false;
      draft.status = "deadlock-ab";
      draft.lastAction = actionId;
      draft.dmesgEvents = pushDmesg(draft.dmesgEvents, "[ 1505.730] futex: Thread A holds mutex_1, waits mutex_2 (futex_wait_queue)");
      draft.dmesgEvents = pushDmesg(draft.dmesgEvents, "[ 1505.731] futex: Thread B holds mutex_2, waits mutex_1 (cycle detected)");
      traceSteps.push("Action: Thread A(mutex_1->mutex_2), Thread B(mutex_2->mutex_1) 교차 잠금");
      traceSteps.push("Futex: 경합 실패 후 두 스레드 모두 커널 futex_wait_queue 수면 진입");
      traceSteps.push("증상: CPU는 96% 유휴인데 처리량이 0으로 멈추는 교착 Hang 발생");
      break;
    }

    case "repair-lock-order": {
      if (state.deadlockedThreads > 0) {
        draft = cloneState(state);
        draft.runQueue = 1;
        draft.dStateProcs = 0;
        draft.cpuUs = 12;
        draft.cpuSy = 4;
        draft.cpuWa = 1;
        draft.deadlockedThreads = 0;
        draft.lockOrderFixed = true;
        draft.status = "lock-repaired";
        draft.lastAction = actionId;
        draft.dmesgEvents = pushDmesg(draft.dmesgEvents, "[ 1548.012] lockdep: global order mutex_1 -> mutex_2 applied, deadlock cleared");
        traceSteps.push("Action: 전역 락 획득 순서(mutex_1 -> mutex_2) 적용");
        traceSteps.push("Futex: 순환 대기 조건 제거 -> futex_wait_queue 대기자 정상 기상");
        traceSteps.push("복구: 교착 스레드 0개, Thread A/B 작업 정상 완료");
      } else {
        draft = createBaselineState();
        draft.lockOrderFixed = true;
        draft.status = "lock-repaired";
        draft.lastAction = actionId;
        draft.dmesgEvents = pushDmesg(draft.dmesgEvents, "[ 1548.012] lockdep: no active deadlock; global order mutex_1 -> mutex_2 kept");
        traceSteps.push("Action: 활성 교착 상태 없음 (전역 락 순서 mutex_1 -> mutex_2 예방 유지)");
        traceSteps.push("상태: 정상 기준 지표와 교착 스레드 0개 유지");
      }
      break;
    }

    default:
      draft = cloneState(state);
      traceSteps.push(`Action: 알 수 없는 명령(${actionId}), 현재 지표 재계산`);
  }

  const next = recomputeMetrics(draft);
  const headlines: Record<OsScenarioStatus, string> = {
    healthy: `정상 기준 상태 (Load ${next.loadAvg1m.toFixed(1)}, available ${formatGiOrMi(next.memAvailableGi)})`,
    "cpu-bound": `CPU 포화 (%us ${next.cpuUs}%, r=${next.runQueue}, D=${next.dStateProcs}, Load ${next.loadAvg1m.toFixed(1)})`,
    "io-wait-d": `I/O Wait D-상태 폭증 (%us ${next.cpuUs}%, %wa ${next.cpuWa}%, D=${next.dStateProcs}, Load ${next.loadAvg1m.toFixed(1)})`,
    "page-cache-healthy": `정상 페이지 캐시 (free ${formatGiOrMi(next.memFreeGi)}, buff/cache ${formatGiOrMi(next.pageCacheGi)}, available ${formatGiOrMi(next.memAvailableGi)})`,
    "mem-leak-oom": `익명 누수 및 OOM (available ${formatGiOrMi(next.memAvailableGi)}, SIGKILL ${next.oomKills}회)`,
    "deadlock-ab": `Futex 교착 상태 (정지 스레드 ${next.deadlockedThreads}개, CPU idle ${next.cpuId}%)`,
    "lock-repaired": `락 순서 복구 완료 (전역 A->B 강제, 교착 스레드 0개)`,
  };
  next.lastSummary = headlines[next.status];
  return { next, traceSteps };
}

function snapshotOf(state: OsKernelState): Record<string, string> {
  return {
    "Load (1m)": state.loadAvg1m.toFixed(1),
    "r / D": `${state.runQueue} / ${state.dStateProcs}`,
    "%us / %sy / %wa / %id": `${state.cpuUs}% / ${state.cpuSy}% / ${state.cpuWa}% / ${state.cpuId}%`,
    "free": formatGiOrMi(state.memFreeGi),
    "buff/cache": formatGiOrMi(state.pageCacheGi),
    "available": formatGiOrMi(state.memAvailableGi),
    "OOM SIGKILL": `${state.oomKills}회`,
    "교착 스레드": `${state.deadlockedThreads}개`,
  };
}

function formatTerminal(state: OsKernelState): string {
  const usedGi = round1(Math.max(0, state.memAnonGi + state.kernelFixedGi));
  const lines: string[] = [];

  lines.push(`$ top -bn1 | head -n 4`);
  lines.push(`top - 14:22:08 up 14 days,  1 user,  load average: ${state.loadAvg1m.toFixed(2)}, ${round1(state.loadAvg1m * 0.85).toFixed(2)}, ${round1(state.loadAvg1m * 0.6).toFixed(2)}`);
  lines.push(`Tasks: 142 total, ${String(Math.max(1, state.runQueue)).padStart(2)} running, ${String(142 - Math.max(1, state.runQueue) - state.dStateProcs).padStart(3)} sleeping, ${String(state.dStateProcs).padStart(2)} D-uninterruptible`);
  lines.push(`%Cpu(s): ${state.cpuUs.toFixed(1)} %us, ${state.cpuSy.toFixed(1)} %sy, 0.0 ni, ${state.cpuId.toFixed(1)} %id, ${state.cpuWa.toFixed(1)} %wa`);

  lines.push("");
  lines.push("$ vmstat 1 2");
  lines.push(" r  b   swpd   free   buff  cache   si   so    us sy id wa");
  lines.push(
    `${String(state.runQueue).padStart(2)} ${String(state.dStateProcs).padStart(2)} ${String(state.swapInRate > 0 ? 184320 : 0).padStart(6)} ${String(Math.round(state.memFreeGi * 1024 * 1024)).padStart(7)} ${String(Math.round(state.dirtyPagesMi * 1024)).padStart(6)} ${String(Math.round(state.pageCacheGi * 1024 * 1024)).padStart(8)} ${String(state.swapInRate).padStart(4)} ${String(Math.round(state.swapInRate * 0.8)).padStart(4)}  ${String(state.cpuUs).padStart(3)} ${String(state.cpuSy).padStart(2)} ${String(state.cpuId).padStart(2)} ${String(state.cpuWa).padStart(2)}`,
  );

  lines.push("");
  lines.push("$ free -h");
  lines.push("               total        used        free      shared  buff/cache   available");
  lines.push(
    `Mem:          ${(state.memTotalGi + "Gi").padEnd(11)} ${usedGi.toFixed(1).concat("Gi").padEnd(11)} ${formatGiOrMi(state.memFreeGi).padEnd(9)} 120Mi      ${formatGiOrMi(state.pageCacheGi).padEnd(12)} ${formatGiOrMi(state.memAvailableGi)}`,
  );

  if (state.dStateProcs > 0) {
    lines.push("");
    lines.push("$ ps -eo pid,stat,wchan:20,comm | grep ' D ' | head -n 3");
    lines.push(` 2104 D    io_schedule          db-writer`);
    lines.push(` 2109 D    jbd2_log_wait_commit jbd2/nvme0n1`);
    lines.push(` 2115 D    submit_bio_wait      api-worker`);
  } else if (state.deadlockedThreads > 0) {
    lines.push("");
    lines.push("$ ps -eo pid,tid,stat,wchan:20,comm | grep futex");
    lines.push(` 3301 3302 Sl   futex_wait_queue     worker-A (holds mutex_1, waits mutex_2)`);
    lines.push(` 3301 3303 Sl   futex_wait_queue     worker-B (holds mutex_2, waits mutex_1)`);
  } else if (state.lockOrderFixed) {
    lines.push("");
    lines.push("$ ps -eo pid,tid,stat,wchan:20,comm | grep worker");
    lines.push(` 3301 3302 Rl   -                    worker-A (mutex_1 -> mutex_2 OK)`);
    lines.push(` 3301 3303 Sl   -                    worker-B (mutex_1 -> mutex_2 OK)`);
  }

  lines.push("");
  lines.push("$ dmesg -T | tail -n 3");
  for (const event of state.dmesgEvents.slice(-3)) {
    lines.push(event);
  }

  return lines.join("\n");
}

function buildOverlay(state: OsKernelState): EvidenceCase {
  switch (state.status) {
    case "cpu-bound":
      return {
        id: "os-sim-cpu-bound",
        label: "CPU 포화",
        summary: "4코어에 실행 가능 태스크 12개가 몰려 %us 96%와 Load 11.4가 발생했다.",
        statusStrip: `시뮬레이션: CPU 포화 · r=${state.runQueue} · D=${state.dStateProcs} · Load ${state.loadAvg1m.toFixed(1)}`,
        highlightNodes: ["user_proc", "syscall_gate", "proc_sched", "hw_devices"],
        highlightEdges: ["user_proc--syscall_gate", "syscall_gate--proc_sched"],
        faultNodes: ["proc_sched"],
        faultBadges: { proc_sched: `%us ${state.cpuUs}%` },
        terminal: "",
        nextCheck: "D=0이고 %us가 높으므로 병목은 CPU 연산이다. 코어 수 대비 동시 실행량을 줄인다.",
      };

    case "io-wait-d":
      return {
        id: "os-sim-io-wait-d",
        label: "D-상태 폭증",
        summary: "스토리지 정체로 D-상태 태스크 16개가 쌓여 %us는 4%지만 Load는 17.2다.",
        statusStrip: `시뮬레이션: I/O 정체 · %wa ${state.cpuWa}% · D=${state.dStateProcs} · Load ${state.loadAvg1m.toFixed(1)}`,
        highlightNodes: ["user_proc", "syscall_gate", "vfs_storage", "io_net_iso", "hw_devices"],
        highlightEdges: ["user_proc--syscall_gate", "syscall_gate--vfs_storage", "vfs_storage--io_net_iso", "io_net_iso--hw_devices"],
        faultNodes: ["vfs_storage"],
        faultBadges: { vfs_storage: `D=${state.dStateProcs}` },
        terminal: "",
        nextCheck: "ps -eo pid,stat,wchan으로 io_schedule·jbd2 대기를 확인하고 NVMe 지연 원인을 좁힌다.",
      };

    case "page-cache-healthy":
      return {
        id: "os-sim-page-cache-healthy",
        label: "정상 페이지 캐시",
        summary: "free는 작아 보이지만 buff/cache 12.1Gi가 회수 가능해 available 11.8Gi가 유지된다.",
        statusStrip: `시뮬레이션: 정상 캐시 · free ${formatGiOrMi(state.memFreeGi)} · available ${formatGiOrMi(state.memAvailableGi)}`,
        highlightNodes: ["user_proc", "syscall_gate", "vfs_storage", "virt_mem", "hw_devices"],
        highlightEdges: ["user_proc--syscall_gate", "syscall_gate--vfs_storage", "vfs_storage--virt_mem", "virt_mem--hw_devices"],
        faultNodes: [],
        faultBadges: {},
        terminal: "",
        nextCheck: "free 수치만으로 OOM을 오판하지 말고 항상 available 컬럼을 기준으로 판단한다.",
      };

    case "mem-leak-oom":
      return {
        id: "os-sim-mem-leak-oom",
        label: "누수·OOM",
        summary: "회수 불가 익명 RSS가 급증해 kswapd/Direct Reclaim 후 OOM Killer가 SIGKILL을 보냈다.",
        statusStrip: `시뮬레이션: OOM 발생 · available ${formatGiOrMi(state.memAvailableGi)} · SIGKILL ${state.oomKills}회`,
        highlightNodes: ["user_proc", "syscall_gate", "virt_mem", "proc_sched", "hw_devices"],
        highlightEdges: ["user_proc--syscall_gate", "syscall_gate--virt_mem", "proc_sched--virt_mem", "virt_mem--hw_devices"],
        faultNodes: ["virt_mem"],
        faultBadges: { virt_mem: "OOM Kill" },
        terminal: "",
        nextCheck: "dmesg의 anon-rss와 cgroup memory.max 한도를 대조해 누수 프로세스를 분석한다.",
      };

    case "deadlock-ab":
      return {
        id: "os-sim-deadlock-ab",
        label: "교착 상태",
        summary: "Thread A와 B가 mutex_1/mutex_2를 역순 잠금해 futex_wait_queue에 멈췄다.",
        statusStrip: `시뮬레이션: 교착 Hang · 정지 스레드 ${state.deadlockedThreads}개 · CPU idle ${state.cpuId}%`,
        highlightNodes: ["user_proc", "syscall_gate", "proc_sched", "sync_lock", "hw_devices"],
        highlightEdges: ["user_proc--syscall_gate", "syscall_gate--proc_sched", "proc_sched--sync_lock", "sync_lock--hw_devices"],
        faultNodes: ["sync_lock"],
        faultBadges: { sync_lock: "Deadlock" },
        terminal: "",
        nextCheck: "락 순서 복구 버튼으로 전역 획득 순서(A->B)를 강제해 순환 대기가 풀리는지 확인한다.",
      };

    case "lock-repaired":
      return {
        id: "os-sim-lock-repaired",
        label: "교착 해소",
        summary: "전역 락 순서(mutex_1->mutex_2)가 적용되어 두 스레드가 정상 기상·완료했다.",
        statusStrip: "시뮬레이션: 복구 완료 · 전역 락 순서 적용 · 교착 0개",
        highlightNodes: ["user_proc", "syscall_gate", "proc_sched", "sync_lock"],
        highlightEdges: ["user_proc--syscall_gate", "syscall_gate--proc_sched", "proc_sched--sync_lock"],
        faultNodes: [],
        faultBadges: {},
        terminal: "",
        nextCheck: "CPU 바운드나 D-상태 시나리오로 이동해 다른 커널 병목 지표를 비교한다.",
      };

    default:
      return {
        id: "os-sim-healthy",
        label: "정상 기준",
        summary: "4코어·16GiB Linux 호스트가 여유로운 Load와 available 메모리로 동작 중이다.",
        statusStrip: `시뮬레이션: 정상 · Load ${state.loadAvg1m.toFixed(1)} · available ${formatGiOrMi(state.memAvailableGi)}`,
        highlightNodes: ["user_proc", "syscall_gate", "proc_sched", "virt_mem", "vfs_storage"],
        highlightEdges: [
          "user_proc--syscall_gate",
          "syscall_gate--proc_sched",
          "syscall_gate--virt_mem",
          "syscall_gate--vfs_storage",
        ],
        faultNodes: [],
        faultBadges: {},
        terminal: "",
        nextCheck: "CPU 포화, D-상태 폭증, 페이지 캐시 vs 익명 누수 버튼을 눌러 커널 지표 변화를 비교한다.",
      };
  }
}

function buildResult(before: OsKernelState, next: OsKernelState, traceSteps: string[]): SimulatorResult<OsKernelState> {
  return {
    state: next,
    headline: next.lastSummary,
    diff: computeDiff(snapshotOf(before), snapshotOf(next)),
    terminal: formatTerminal(next),
    traceSteps,
    overlay: buildOverlay(next),
  };
}

export const osKernelSimulator: SimulatorPlugin<OsKernelState> = {
  id: "os-kernel",
  topicId: "os",
  title: "Linux 커널 상태 시뮬레이터",
  summary: "4코어·16GiB 호스트에서 CPU 포화, D-상태 Load 폭증, 페이지 캐시 vs 익명 누수(OOM), Futex 교착과 해소를 재현한다.",
  mapId: "C2-01",

  initial(): SimulatorResult<OsKernelState> {
    const base = createBaselineState();
    return buildResult(base, base, [
      "초기화: 4코어·16GiB 정상 Linux 커널 기준 상태",
      "Load 1.0 (r=1, D=0), available 12.6Gi, 교착 스레드 0개",
    ]);
  },

  actions(state: OsKernelState): SimulatorAction[] {
    return [
      { id: "cpu-bound", label: "CPU 바운드 포화 (%us 96%)", kind: "fault" },
      { id: "io-wait-d", label: "I/O Wait D-상태 폭증", kind: "fault" },
      { id: "page-cache-healthy", label: "페이지 캐시 확대 (정상)", kind: "normal" },
      { id: "mem-leak-oom", label: "익명 RSS 누수 (OOM Kill)", kind: "fault" },
      { id: "deadlock-ab", label: "AB 교착 상태 주입 (Futex)", kind: "fault" },
      {
        id: "repair-lock-order",
        label: "전역 락 순서 복구 (A->B)",
        kind: state.deadlockedThreads > 0 ? "repair" : "normal",
      },
      { id: "reset", label: "초기화", kind: "reset" },
    ];
  },

  dispatch(state: OsKernelState, actionId: string): SimulatorResult<OsKernelState> {
    const { next, traceSteps } = stepKernelState(state, actionId);
    return buildResult(state, next, traceSteps);
  },
};

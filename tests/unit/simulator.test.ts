import test from "node:test";
import assert from "node:assert/strict";
import { SimulatorRegistry, computeDiff, type SimulatorPlugin, type SimulatorResult } from "../../src/simulator/engine.ts";

test("computeDiff는 변경된 필드만 changed=true로 표시한다", () => {
  const rows = computeDiff({ Ready: "3/3", Endpoints: "3" }, { Ready: "3/3", Endpoints: "0" });
  assert.deepEqual(rows, [
    { field: "Ready", before: "3/3", after: "3/3", changed: false },
    { field: "Endpoints", before: "3", after: "0", changed: true },
  ]);
});

test("computeDiff는 한쪽에만 있는 키도 비교 대상으로 포함한다", () => {
  const rows = computeDiff({ Pod: "Running", OldKey: "yes" }, { Pod: "Running", NewKey: "added" });
  assert.deepEqual(rows, [
    { field: "Pod", before: "Running", after: "Running", changed: false },
    { field: "OldKey", before: "yes", after: "", changed: true },
    { field: "NewKey", before: "", after: "added", changed: true },
  ]);
});

interface DemoState {
  healthy: boolean;
  stepCount: number;
}

function makeDemoPlugin(id = "demo-svc", topicId = "k8s"): SimulatorPlugin<DemoState> {
  const render = (state: DemoState, before: Record<string, string>): SimulatorResult<DemoState> => {
    const after = {
      Selector: "app=web",
      Endpoints: state.healthy ? "2" : "0",
    };
    return {
      state,
      headline: state.healthy ? "정상 라우팅" : "엔드포인트 단절",
      diff: computeDiff(before, after),
      terminal: state.healthy ? "ENDPOINTS: 10.0.0.1:80,10.0.0.2:80" : "ENDPOINTS: <none>",
      traceSteps: state.healthy
        ? ["Service -> Endpoints(2) -> Pod"]
        : ["Service -> Endpoints(<none>) -> 연결 거부"],
      overlay: {
        id: state.healthy ? "ok" : "broken",
        label: state.healthy ? "정상" : "단절",
        summary: state.healthy ? "정상 상태" : "라벨 불일치 상태",
        highlightNodes: state.healthy ? ["service", "pod"] : ["service"],
        highlightEdges: state.healthy ? ["service--pod"] : [],
        faultNodes: state.healthy ? [] : ["pod"],
        faultBadges: state.healthy ? {} : { pod: "미매칭" },
        terminal: "",
        nextCheck: "kubectl get endpoints 확인",
      },
      download: state.healthy
        ? undefined
        : { filename: "trace.pcap", bytes: new Uint8Array([0xd4, 0xc3, 0xb2, 0xa1]), mime: "application/vnd.tcpdump.pcap" },
    };
  };

  return {
    id,
    topicId,
    title: "Service 엔드포인트 시뮬레이터",
    summary: "라벨 불일치로 Endpoints가 비는 과정을 재현한다.",
    mapId: "C2-01",
    initial() {
      const state: DemoState = { healthy: true, stepCount: 0 };
      return render(state, { Selector: "app=web", Endpoints: "2" });
    },
    actions(state) {
      return state.healthy
        ? [{ id: "break-label", label: "라벨 깨뜨리기", kind: "fault" }]
        : [
            { id: "repair-label", label: "라벨 복구", kind: "repair" },
            { id: "reset", label: "초기화", kind: "reset" },
          ];
    },
    dispatch(state, actionId) {
      const before = {
        Selector: "app=web",
        Endpoints: state.healthy ? "2" : "0",
      };
      if (actionId === "break-label") {
        return render({ healthy: false, stepCount: state.stepCount + 1 }, before);
      }
      if (actionId === "repair-label" || actionId === "reset") {
        return render({ healthy: true, stepCount: state.stepCount + 1 }, before);
      }
      return render(state, before);
    },
  };
}

test("SimulatorRegistry는 주제별 플러그인 조회와 ID 조회를 지원한다", () => {
  const registry = new SimulatorRegistry();
  const k8sA = makeDemoPlugin("k8s-a", "k8s");
  const k8sB = makeDemoPlugin("k8s-b", "k8s");
  const netA = makeDemoPlugin("net-a", "net");

  registry.register(k8sA);
  registry.register(k8sB);
  registry.register(netA);

  assert.deepEqual(
    registry.byTopic("k8s").map((p) => p.id),
    ["k8s-a", "k8s-b"],
  );
  assert.deepEqual(
    registry.byTopic("net").map((p) => p.id),
    ["net-a"],
  );
  assert.deepEqual(registry.byTopic("unknown"), []);
  assert.equal(registry.get("k8s-b")?.title, "Service 엔드포인트 시뮬레이터");
  assert.equal(registry.get("missing"), undefined);
});

test("SimulatorPlugin은 initial, actions, dispatch로 상태 전이와 오버레이·다운로드를 계산한다", () => {
  const plugin = makeDemoPlugin();
  const init = plugin.initial();
  assert.equal(init.state.healthy, true);
  assert.equal(init.download, undefined);
  assert.deepEqual(plugin.actions(init.state).map((a) => a.id), ["break-label"]);

  const fault = plugin.dispatch(init.state, "break-label");
  assert.equal(fault.state.healthy, false);
  assert.equal(fault.headline, "엔드포인트 단절");
  assert.deepEqual(fault.overlay.faultNodes, ["pod"]);
  assert.deepEqual(fault.overlay.highlightEdges, []);
  assert.equal(fault.diff.find((r) => r.field === "Endpoints")?.changed, true);
  assert.equal(fault.download?.filename, "trace.pcap");
  assert.deepEqual(Array.from(fault.download?.bytes ?? []), [0xd4, 0xc3, 0xb2, 0xa1]);

  const repaired = plugin.dispatch(fault.state, "repair-label");
  assert.equal(repaired.state.healthy, true);
  assert.deepEqual(repaired.overlay.highlightEdges, ["service--pod"]);
  assert.equal(repaired.download, undefined);
});

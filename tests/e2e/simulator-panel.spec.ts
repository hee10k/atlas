import { expect, test } from "@playwright/test";
import { build } from "esbuild";

async function bundleSimulatorHarness(): Promise<string> {
  const res = await build({
    stdin: {
      contents: `
        import { SimulatorRegistry, computeDiff } from "./src/simulator/engine.ts";
        import { SimulatorPanel } from "./src/simulator/panel.ts";

        const registry = new SimulatorRegistry();
        registry.register({
          id: "svc-sim",
          topicId: "k8s",
          title: "Service 라우팅 시뮬레이터",
          summary: "Selector 불일치 시 Endpoints 변화를 확인한다.",
          mapId: "C2-01",
          initial() {
            return {
              state: { broken: false },
              headline: "정상: Endpoints 2개 준비됨",
              diff: computeDiff({ Selector: "app=web", Endpoints: "2" }, { Selector: "app=web", Endpoints: "2" }),
              terminal: "$ kubectl get ep app\\n10.244.1.2:80,10.244.2.3:80",
              traceSteps: ["Service -> Endpoints(2) -> Pod"],
              overlay: {
                id: "ok",
                label: "정상",
                summary: "정상 라우팅",
                statusStrip: "시뮬레이션: 정상 · Endpoints 2/2",
                highlightNodes: ["service"],
                highlightEdges: ["service--pod"],
                terminal: "",
                nextCheck: "라벨 불일치 버튼으로 장애를 재현한다.",
              },
            };
          },
          actions(state) {
            return [
              { id: "break", label: "라벨 불일치 주입", kind: "fault" },
              { id: "repair", label: "라벨 복구", kind: state.broken ? "repair" : "normal" },
            ];
          },
          dispatch(_state, actionId) {
            if (actionId === "break") {
              return {
                state: { broken: true },
                headline: "장애: Endpoints 0개 (연결 단절)",
                diff: computeDiff({ Selector: "app=web", Endpoints: "2" }, { Selector: "app=web", Endpoints: "0" }),
                terminal: "$ kubectl get ep app\\n<none>",
                traceSteps: ["Service -> Endpoints(<none>)", "kube-proxy DROP"],
                overlay: {
                  id: "broken",
                  label: "단절",
                  summary: "Endpoints 비어 있음",
                  statusStrip: "시뮬레이션: 단절 · Endpoints 0/2",
                  faultNodes: ["pod"],
                  faultBadges: { pod: "미매칭" },
                  highlightEdges: [],
                  terminal: "",
                  nextCheck: "라벨 복구 버튼으로 회복을 확인한다.",
                },
                download: {
                  filename: "trace.pcap",
                  bytes: new Uint8Array([0xd4, 0xc3, 0xb2, 0xa1, 0x02, 0x00, 0x04, 0x00]),
                  mime: "application/vnd.tcpdump.pcap",
                },
              };
            }
            return this.initial();
          },
        });

        registry.register({
          id: "dns-sim",
          topicId: "k8s",
          title: "CoreDNS 질의 시뮬레이터",
          summary: "도메인 질의 실패 흐름을 재현한다.",
          mapId: "C2-04",
          initial() {
            return {
              state: { ok: true },
              headline: "DNS 정상 응답",
              diff: computeDiff({ CoreDNS: "1/1" }, { CoreDNS: "1/1" }),
              terminal: "Server: 10.96.0.10",
              traceSteps: ["Pod -> CoreDNS -> NXDOMAIN 없음"],
              overlay: {
                id: "dns-ok",
                label: "정상",
                summary: "DNS 정상",
                terminal: "",
                nextCheck: "응답 지연을 확인한다.",
              },
            };
          },
          actions() {
            return [{ id: "reset", label: "초기화", kind: "reset" }];
          },
          dispatch() {
            return this.initial();
          },
        });

        window.__simCalls = [];
        document.getElementById("sidebar").classList.remove("closed");
        const panel = new SimulatorPanel({
          sidebarEl: document.getElementById("sidebar-body"),
          casebarEl: document.getElementById("casebar"),
          registry,
          onResult: (result, plugin) => {
            window.__simCalls.push({ pluginId: plugin.id, mapId: plugin.mapId, headline: result.headline });
          },
          onBackToMap: () => {
            window.__simBackedOut = true;
          },
        });
        panel.activate("k8s");
      `,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    write: false,
  });
  return res.outputFiles[0]!.text;
}

test("시뮬레이터 빈 상태 안내와 돌아가기 버튼이 동작한다", async ({ page }) => {
  await page.goto("/");
  const res = await build({
    stdin: {
      contents: `
        import { SimulatorRegistry } from "./src/simulator/engine.ts";
        import { SimulatorPanel } from "./src/simulator/panel.ts";
        window.__simBackedOut = false;
        document.getElementById("sidebar").classList.remove("closed");
        const panel = new SimulatorPanel({
          sidebarEl: document.getElementById("sidebar-body"),
          casebarEl: document.getElementById("casebar"),
          registry: new SimulatorRegistry(),
          onResult: () => {},
          onBackToMap: () => {
            window.__simBackedOut = true;
          },
        });
        panel.activate("empty-topic");
      `,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    write: false,
  });
  await page.addScriptTag({ content: res.outputFiles[0]!.text });
  await expect(page.locator("#sidebar .sim-empty")).toBeVisible();
  await expect(page.locator("#sidebar")).toContainText("시뮬레이터 모드");
  await expect(page.locator("#sidebar")).toContainText("등록된 상태 변화 시뮬레이터가 아직 없습니다");
  await expect(page.locator("#casebar")).toBeHidden();
  await page.locator("#sidebar button", { hasText: "지도로 돌아가기" }).click();
  const backedOut = await page.evaluate(() => (window as unknown as { __simBackedOut: boolean }).__simBackedOut);
  expect(backedOut).toBe(true);
});

test("라이브 K8s 조정 루프 시뮬레이터가 C2-06에 연결되어 라벨 장애·복구와 오버레이를 갱신한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  await page.locator('#mode-switch button[data-mode="sim"]').click();
  await expect(page).toHaveURL(/#\/k8s\/C2-06$/);
  await expect(page.locator('#sidebar .sim-dock[data-sim-plugin-id="k8s-reconcile"]')).toBeVisible();
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("Endpoints       3");
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("HTTP/1.1 200 OK");
  await expect(page.locator("#world g.fault-badge")).toHaveCount(0);

  // Pod 라벨 변경 시 Endpoints가 0으로 재계산되고 C2-06 SVG에 fault-badge가 표시된다.
  await page.locator('#sidebar button[data-sim-action="change-label"]').click();
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("Endpoints       0");
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("Connection refused");
  await expect(page.locator("#world g.fault-badge")).toHaveCount(2);
  await expect(page.locator('#world g.node[data-id="nw_ep"] g.fault-badge')).toBeVisible();
  await expect(page.locator('#world g.node[data-id="pod"] g.fault-badge')).toBeVisible();

  // 다른 지도로 이동해도 C2-06 전용 fault-badge 오버레이가 잘못 그려지지 않는다.
  await page.goto("/#/k8s/C1-01");
  await expect(page.locator("#world g.fault-badge")).toHaveCount(0);

  // 다시 C2-06으로 돌아와 라벨·selector 정렬 복구 시 HTTP/1.1 200 및 배지 해제를 확인한다.
  await page.goto("/#/k8s/C2-06");
  await expect(page.locator("#world g.fault-badge")).toHaveCount(2);
  await page.locator('#sidebar button[data-sim-action="repair-selector"]').click();
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("Endpoints       3");
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("HTTP/1.1 200");
  await expect(page.locator("#world g.fault-badge")).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("SimulatorPanel은 플러그인 선택, 포커스 유지, diff·trace·터미널·Blob 다운로드를 제공한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const script = await bundleSimulatorHarness();
  await page.addScriptTag({ content: script });

  await expect(page.locator("#sidebar .sim-plugins button[data-sim-plugin]")).toHaveCount(2);
  await expect(page.locator("#sidebar .sim-headline")).toContainText("Endpoints 2개 준비됨");
  await expect(page.locator("#casebar .status-strip")).toContainText("Endpoints 2/2");

  // Enter로 액션 실행 시 포커스 유지 + diff/trace/terminal/download 갱신
  const faultBtn = page.locator('#sidebar button[data-sim-action="break"]');
  await faultBtn.focus();
  await faultBtn.press("Enter");
  await expect(page.locator('#sidebar button[data-sim-action="break"]')).toBeFocused();
  await expect(page.locator("#sidebar .sim-headline")).toContainText("Endpoints 0개");
  await expect(page.locator("#sidebar ol.sim-trace li")).toHaveCount(2);
  await expect(page.locator("#sidebar pre.evidence-term")).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("<none>");
  await expect(page.locator('#sidebar table.diff-table th[scope="col"]')).toHaveCount(3);
  await expect(page.locator('#sidebar table.diff-table tr.changed th[scope="row"]')).toContainText("Endpoints (변경)");
  await expect(page.locator("#casebar .status-strip")).toContainText("Endpoints 0/2");

  // Blob 다운로드 동작 확인
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('#sidebar button[data-sim-download="true"]').click(),
  ]);
  expect(download.suggestedFilename()).toBe("trace.pcap");

  // 플러그인 전환 시 포커스 유지 + onResult 호출 확인
  const dnsBtn = page.locator('#sidebar button[data-sim-plugin="dns-sim"]');
  await dnsBtn.focus();
  await dnsBtn.press("Enter");
  await expect(page.locator('#sidebar button[data-sim-plugin="dns-sim"]')).toBeFocused();
  await expect(page.locator("#sidebar h1")).toHaveText("CoreDNS 질의 시뮬레이터");

  const calls = await page.evaluate(() => (window as unknown as { __simCalls: Array<{ pluginId: string; mapId: string }> }).__simCalls);
  expect(calls.map((c) => c.pluginId)).toEqual(["svc-sim", "svc-sim", "dns-sim"]);
  expect(calls.map((c) => c.mapId)).toEqual(["C2-01", "C2-01", "C2-04"]);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("라이브 OS 커널 상태 시뮬레이터가 C2-01에 연결되어 D-상태·OOM·교착 상태·복구를 갱신한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/os/C2-01");

  await page.locator('#mode-switch button[data-mode="sim"]').click();
  await expect(page).toHaveURL(/#\/os\/C2-01$/);
  await expect(page.locator('#sidebar .sim-dock[data-sim-plugin-id="os-kernel"]')).toBeVisible();
  await expect(page.locator("#world g.fault-badge")).toHaveCount(0);

  await page.locator('#sidebar button[data-sim-action="io-wait-d"]').click();
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("%wa");
  await expect(page.locator('#world g.node[data-id="vfs_storage"] g.fault-badge')).toBeVisible();

  await page.locator('#sidebar button[data-sim-action="mem-leak-oom"]').click();
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("SIGKILL");
  await expect(page.locator('#world g.node[data-id="virt_mem"] g.fault-badge')).toBeVisible();

  await page.locator('#sidebar button[data-sim-action="deadlock-ab"]').click();
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("futex_wait_queue");
  await expect(page.locator('#world g.node[data-id="sync_lock"] g.fault-badge')).toBeVisible();

  await page.locator('#sidebar button[data-sim-action="repair-lock-order"]').click();
  await expect(page.locator("#world g.fault-badge")).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("라이브 Network 패킷 시뮬레이터가 C2-01에 연결되어 장애 주입과 atlas-capture.pcap 다운로드를 제공한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/network/C2-01");

  await page.locator('#mode-switch button[data-mode="sim"]').click();
  await expect(page).toHaveURL(/#\/network\/C2-01$/);
  await expect(page.locator('#sidebar .sim-dock[data-sim-plugin-id="network-packet"]')).toBeVisible();
  await expect(page.locator('#sidebar button[data-sim-download="true"]')).toBeVisible();
  await expect(page.locator('#sidebar button[data-sim-download="true"]')).toContainText("atlas-capture.pcap");
  await expect(page.locator("#world g.fault-badge")).toHaveCount(0);

  await page.locator('#sidebar button[data-sim-action="drop-fw-443"]').click();
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("DROP");
  await expect(page.locator('#world g.node[data-id="firewall"] g.fault-badge')).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('#sidebar button[data-sim-download="true"]').click(),
  ]);
  expect(download.suggestedFilename()).toBe("atlas-capture.pcap");

  await page.locator('#sidebar button[data-sim-action="break-dns"]').click();
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("NXDOMAIN");
  await expect(page.locator('#world g.node[data-id="dns_resolver"] g.fault-badge')).toBeVisible();

  await page.locator('#sidebar button[data-sim-action="mtu-blackhole"]').click();
  await expect(page.locator('#world g.node[data-id="nat_router"] g.fault-badge')).toBeVisible();

  await page.locator('#sidebar button[data-sim-action="normal"]').click();
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("200 OK");
  await expect(page.locator("#world g.fault-badge")).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

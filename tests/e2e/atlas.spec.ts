import { test, expect, type Page } from "@playwright/test";

const node = (page: Page, id: string) => page.locator(`#world .node[data-id="${id}"]`);
const drillBtn = (page: Page, id: string) => page.locator(`#world .drill-badge[data-node-id="${id}"]`);

async function clickEdge(page: Page, id: string): Promise<void> {
  const pt = await page.evaluate((edgeId) => {
    const r = document.querySelector(`#world .edge[data-id="${edgeId}"] .hit`)!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, id);
  await page.mouse.click(pt.x, pt.y);
}

async function selectTopic(page: Page, topicId: string): Promise<void> {
  await page.locator("#topic-btn").click();
  await page.locator(`#topic-menu button[data-topic-id="${topicId}"]`).click();
}

test("초기 진입 시 100% 풀스크린 지도 캔버스가 열리고 우측 인스펙터는 닫혀 있다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("#scope")).toHaveText("시스템 맥락 · Context");
  await expect(page.locator("#world .node")).toHaveCount(4);
  await expect(page.locator("#sidebar")).toBeHidden();
  await expect(page.locator("#tree-drawer")).toBeHidden();
  await expect(page.locator("#minimap svg")).toBeVisible();

  // 캔버스가 전체 뷰포트를 점유한다.
  const canvasBox = await page.locator("#canvas").boundingBox();
  expect(canvasBox!.width).toBeGreaterThanOrEqual(1430);
  expect(canvasBox!.height).toBeGreaterThanOrEqual(890);
});

test("노드 + 버튼 원클릭으로 하위 C4 레이어에 진입하고, 상위 경계 프레임·↑ 버튼·Backspace로 복귀한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  // + 배지 원클릭으로 즉시 L2 진입
  await drillBtn(page, "cluster").click();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await expect(page.locator("#scope")).toHaveText("실행 구조 · Container");
  await expect(page.locator("#world g.parent-frame")).toBeVisible();
  await expect(page.locator("#world g.parent-up-btn")).toBeVisible();
  await expect(page.locator("#zoom-out-parent")).toBeVisible();

  // 캔버스 내부 ↑ 상위로 버튼으로 L1 복귀
  await page.locator("#world g.parent-up-btn").click();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(page.locator("#zoom-out-parent")).toBeHidden();

  // 더블클릭 진입 후 Backspace로 복귀
  await node(page, "cluster").dblclick();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await page.keyboard.press("Backspace");
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
});

test("양방향 휠 시맨틱 줌: 2단계 축소로 상위 레이어 복귀 및 빈 캔버스 클릭으로 선택 해제", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C2-01");
  await expect(page.locator("#world .node")).toHaveCount(7);

  // 노드를 선택하면 인스펙터가 열리고, 빈 캔버스를 클릭하면 선택 해제 + 미고정 인스펙터가 자동으로 닫힌다.
  await node(page, "controlplane").click();
  await expect(page).toHaveURL(/node\/controlplane$/);
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#sidebar")).toHaveClass(/floating/);
  await expect(page.locator("#sidebar h1")).toHaveText("컨트롤 플레인");

  await page.mouse.click(40, 450);
  await expect(page.locator("#sidebar")).toBeHidden();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await expect(page.locator("#world .node.faded")).toHaveCount(0);

  // 최소 배율까지 축소한 뒤 2회 더 축소하면 상위 지도(C1-01)로 돌아간다.
  await page.mouse.move(720, 450);
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 360);
    await page.waitForTimeout(30);
  }
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
});

test("접근성 자동 닫힘: C4 트리 드로어·토픽 메뉴·설정·미고정 인스펙터는 바깥 클릭·focusout·ESC·항목 선택 시 자동 닫힌다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C2-06");

  // 1. C4 트리 드로어: 열기 -> 필터 -> 항목 선택 시 자동 닫힘
  await page.locator("#tree-open").click();
  await expect(page.locator("#tree-drawer")).toBeVisible();
  await expect(page.locator("#tree-drawer .tree-item").first()).toBeVisible();
  await page.locator("#tree-drawer .tree-row-btn", { hasText: "클러스터 전체 구성" }).click();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(page.locator("#tree-drawer")).toBeHidden();

  // 2. C4 트리 드로어: 바깥 클릭 시 자동 닫힘
  await page.locator("#tree-open").click();
  await expect(page.locator("#tree-drawer")).toBeVisible();
  await page.mouse.click(900, 450);
  await expect(page.locator("#tree-drawer")).toBeHidden();

  // 3. C4 트리 드로어: focusout(다른 컨트롤로 포커스 이동) 시 자동 닫힘
  await page.locator("#tree-open").click();
  await expect(page.locator("#tree-drawer")).toBeVisible();
  await page.locator("#search-open").focus();
  await expect(page.locator("#tree-drawer")).toBeHidden();

  // 4. 토픽 메뉴 & 설정 팝오버: ESC로 닫히고 트리거에 포커스 복원
  await page.locator("#topic-btn").click();
  await expect(page.locator("#topic-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#topic-menu")).toBeHidden();
  await expect(page.locator("#topic-btn")).toBeFocused();

  await page.locator("#settings-open").click();
  await expect(page.locator("#settings")).toBeVisible();
  await page.mouse.click(700, 450);
  await expect(page.locator("#settings")).toBeHidden();

  // 5. 미고정 인스펙터는 focusout/ESC에 닫히고, 핀 고정(#sidebar-pin) 시 비겹침 도킹되어 바깥 클릭에도 유지된다.
  await page.locator("#detail-open").click();
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#sidebar")).toHaveClass(/floating/);
  await page.locator("#tree-open").focus();
  await expect(page.locator("#sidebar")).toBeHidden();

  await page.locator("#detail-open").click();
  await page.locator("#sidebar-pin").click();
  await expect(page.locator("#sidebar")).toHaveClass(/docked/);
  const stageBox = await page.locator("#stage").boundingBox();
  const sideBox = await page.locator("#sidebar").boundingBox();
  expect(stageBox!.x + stageBox!.width).toBeLessThanOrEqual(sideBox!.x + 1);
  await page.mouse.click(500, 450);
  await expect(page.locator("#sidebar")).toBeVisible();
  await page.locator("#sidebar-close").click();
  await expect(page.locator("#sidebar")).toBeHidden();
});

test("선 선택, 경로 브레드크럼, 검색, 다크 모드, 순서 다이어그램 재생 및 히스토리가 정상 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C3-01");

  // 선 선택 -> 양 끝 노드 강조 + 인스펙터 자동 열림
  await clickEdge(page, "apiserver--etcd");
  await expect(page.locator("#world .edge.lit")).toHaveCount(1);
  await expect(page.locator("#world .node.lit")).toHaveCount(2);
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#sidebar")).toContainText("상태 저장");

  // 브레드크럼으로 상위 이동
  await page.locator("#crumb a", { hasText: "클러스터 전체 구성" }).click();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);

  // 검색 모달(/ 단축키)로 노드 찾아 이동
  await page.keyboard.press("/");
  await expect(page.locator("#search")).toBeVisible();
  await page.locator("#search-input").fill("etcd");
  await page.locator("#search-results button", { hasText: "etcd" }).first().click();
  await expect(page).toHaveURL(/#\/k8s\/C3-01\/node\/etcd$/);
  await expect(page.locator("#sidebar h1")).toHaveText("etcd");

  // 1클릭 다크 모드 전환 및 새로고침 유지
  await page.locator("#theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator("#theme-toggle").click();

  // L4 순서 다이어그램 단계 재생
  await page.goto("/#/k8s/DYN-01");
  await expect(page.locator("#player")).toBeVisible();
  await page.locator("#step-range").fill("3");
  await expect(page).toHaveURL(/#\/k8s\/DYN-01\/step\/3$/);
  await expect(page.locator("#step-label")).toHaveText("3 / 5");
  await page.selectOption("#speed", "2");
  await page.locator("#play").click();
  await expect(page.locator("#step-label")).toHaveText("5 / 5", { timeout: 10_000 });
});

test("진단 사례 전환, 관찰 증거 터미널·Diff 표, 확인·실습 퀴즈가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C2-06");
  await expect(page.locator("#casebar")).toBeVisible();

  const caseBtn = page.locator("#casebar button", { hasText: "라벨 변경" });
  await caseBtn.click();
  await expect(page.locator("#casebar .status-strip")).toContainText("Endpoints 0");
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator('#sidebar [role="tab"][aria-selected="true"]')).toHaveText("관찰 증거");
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("kubectl get endpoints");
  await expect(page.locator("#sidebar table.diff-table tr.changed").first()).toBeVisible();
  await expect(page.locator("#world g.fault-badge")).toHaveCount(2);

  // 계층 축척 알약 L1 -> L2 이동
  await page.locator("#level-pills button", { hasText: "L1" }).click();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(page.locator('#level-pills button[aria-current="step"]')).toHaveText("L1");
});

test("실제 3개 주제(k8s·os·network) 전환, 책 읽기·시뮬레이션 렌즈, 뒤로·앞으로 가기, lastTopic 복원이 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/");
  const topics = [
    { id: "k8s", rootTitle: "클러스터 전체 구성", sectionId: "sec-c1-01", simId: "k8s-reconcile", simMapId: "C2-06" },
    { id: "os", rootTitle: "사용자 앱과 커널 권한 경계", sectionId: "sec-os-c1-01", simId: "os-kernel", simMapId: "C2-01" },
    { id: "network", rootTitle: "발신 단말에서 목적지까지의 보편적 네트워크 여정", sectionId: "sec-net-c1-01", simId: "network-packet", simMapId: "C2-01" },
  ] as const;

  for (const t of topics) {
    await selectTopic(page, t.id);
    await expect(page).toHaveURL(new RegExp(`#/${t.id}/C1-01$`));
    await expect(page.locator("#crumb")).toContainText(t.rootTitle);
    await expect(page.locator("#world .node")).toHaveCount(4);

    await page.locator('#mode-switch button[data-mode="book"]').click();
    await expect(page.locator("#book-pane")).toBeVisible();
    await expect(page.locator("#sidebar")).toHaveClass(/docked/);
    await expect(page.locator(`#book-pane section.book-sec[data-section="${t.sectionId}"]`)).toBeVisible();

    await page.locator('#mode-switch button[data-mode="sim"]').click();
    await expect(page.locator(`#sidebar .sim-dock[data-sim-plugin-id="${t.simId}"]`)).toBeVisible();
    await expect(page.locator("#sidebar")).toHaveClass(/docked/);
    if (t.id === "network") {
      await expect(page.locator('#sidebar button[data-sim-download="true"]')).toContainText("atlas-capture.pcap");
    }

    await page.locator('#mode-switch button[data-mode="map"]').click();
    await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#book-pane")).toHaveCount(0);
    await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", t.simMapId);
    await expect(page).toHaveURL(new RegExp(`#/${t.id}/${t.simMapId}$`));
  }

  // 뒤로·앞으로 가기 및 lastTopic 복원
  await page.goto("/#/k8s/C1-01");
  await selectTopic(page, "os");
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await selectTopic(page, "network");
  await expect(page).toHaveURL(/#\/network\/C1-01$/);

  await page.goBack();
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await page.goto("/");
  await expect(page).toHaveURL(/#\/os\/C1-01$/);

  // 잘못된 해시는 기본 지도 모드로 안전 폴백
  await page.goto("/#/k8s/sim/k8s-reconcile");
  await expect(page.locator('#sidebar .sim-dock[data-sim-plugin-id="k8s-reconcile"]')).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#/unknown/C1-01";
  });
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");

  expect(errors).toEqual([]);
});

test("신규 L4 상태 머신·해부도·5단 직관 해설·연관 뷰 전환·보편 네트워크 L4 및 퀴즈가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  // 1. Network C2-01: L4 전송 계층, 로컬 피어, ISP/BGP가 존재하고 로컬 LAN 직접 통신 사례가 동작한다.
  await page.goto("/#/network/C2-01");
  await expect(page.locator('#world g.node[data-id="l4_transport"]')).toBeVisible();
  await expect(page.locator('#world g.node[data-id="local_peer"]')).toBeVisible();
  await expect(page.locator('#world g.node[data-id="isp_bgp"]')).toBeVisible();
  await page.locator('#world g.node[data-id="l4_transport"]').click();
  await expect(page.locator("#sidebar .explain-card.analogy")).toBeVisible();
  await expect(page.locator("#sidebar .explain-card.pitfall")).toBeVisible();

  // 2. Network ST-01 (상태 머신) & ANAT-01 (패킷 해부도) 클릭 상호작용 + 연관 뷰 전환
  await page.goto("/#/network/ST-01");
  await expect(page.locator("#world svg.state-svg g.state-node").first()).toBeVisible();
  await expect(page.locator("#view-switch")).toBeVisible();
  await page.locator("#world svg.state-svg g.state-node").first().click();
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#sidebar .explain-card.analogy")).toBeVisible();

  await page.locator('#view-switch button', { hasText: "해부도" }).first().click();
  await expect(page).toHaveURL(/#\/network\/ANAT-01$/);
  await expect(page.locator("#world svg.anatomy-svg g.anat-item").first()).toBeVisible();
  await page.locator("#world svg.anatomy-svg g.anat-item").first().click();
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#sidebar .explain-card.analogy")).toBeVisible();

  // 3. OS ST-01 (프로세스 상태 머신) & ANAT-01 (가상 메모리 해부도) & ANAT-02 (컨테이너 격리 해부도)
  await page.goto("/#/os/ST-01");
  await expect(page.locator("#world svg.state-svg g.state-node").first()).toBeVisible();
  await page.goto("/#/os/ANAT-01");
  await expect(page.locator("#world svg.anatomy-svg g.anat-item").first()).toBeVisible();
  await page.goto("/#/os/ANAT-02");
  await expect(page.locator("#world svg.anatomy-svg g.anat-item").first()).toBeVisible();

  // 4. K8s ST-01 (Pod 상태 머신) & ANAT-01 (Pod 샌드박스 해부도) + 퀴즈 탭 동작 확인
  await page.goto("/#/k8s/ST-01");
  await expect(page.locator("#world svg.state-svg g.state-node").first()).toBeVisible();
  await page.locator("#detail-open").click();
  await page.locator('#sidebar [role="tab"]', { hasText: "확인·실습" }).click();
  await expect(page.locator("#sidebar .quiz-choice").first()).toBeVisible();
  await page.goto("/#/k8s/ANAT-01");
  await expect(page.locator("#world svg.anatomy-svg g.anat-item").first()).toBeVisible();

  expect(errors).toEqual([]);
});

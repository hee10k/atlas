import { test, expect, type Page } from "@playwright/test";

const node = (page: Page, id: string) => page.locator(`#world .node[data-id="${id}"]`);
const drillBtn = (page: Page, id: string) => page.locator(`#world .drill-badge[data-node-id="${id}"]`);

async function clickEdge(page: Page, id: string): Promise<void> {
  // 첫 주제는 비동기로 불러오므로 선이 그려질 때까지 기다린다.
  await page.locator(`#world .edge[data-id="${id}"] .hit`).waitFor({ state: "attached" });
  const pt = await page.evaluate((edgeId) => {
    const r = document.querySelector(`#world .edge[data-id="${edgeId}"] .hit`)!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, id);
  await page.mouse.click(pt.x, pt.y);
}

async function selectTopic(page: Page, topicId: string): Promise<void> {
  await page.locator("#topic-btn").click();
  await page.locator(`#topic-menu button[data-topic-id="${topicId}"]`).click();
  // 주제는 비동기로 불러오므로 주소가 바뀐 뒤 지도가 그려질 때까지 기다린다.
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(
    topicId === "k8s" ? "Kubernetes" : topicId === "network" ? "네트워크 · TCP/IP" : "운영체제 · Linux",
  );
}

test("초기 진입 시 Kubernetes 5단계 아틀라스 100% 풀스크린 캔버스가 열리고 시뮬레이션 모드는 없다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  await expect(page.locator('#mode-switch button[data-mode="sim"]')).toHaveCount(0);
  await expect(page.locator("#level-pills button")).toHaveCount(5);
  await expect(page.locator("#world .node")).toHaveCount(4);
  await expect(page.locator("#sidebar")).toBeHidden();
  await expect(page.locator("#tree-drawer")).toBeHidden();
  await expect(page.locator("#minimap svg")).toBeVisible();

  // 캔버스가 전체 뷰포트를 점유한다.
  const canvasBox = await page.locator("#canvas").boundingBox();
  expect(canvasBox!.width).toBeGreaterThanOrEqual(1430);
  expect(canvasBox!.height).toBeGreaterThanOrEqual(890);
});

test("navTrail 정확한 상위 복귀: 5단계 연속 드릴·연관 뷰 전환 뒤 상위 이동 시 항상 직전 지도로 돌아간다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C1-01");

  // L1(C1-01) -> L2(C2-01) -> L3(C2-05) -> L4(C2-06) -> L5(C4-01) 연속 드릴
  await drillBtn(page, "cluster").click();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await expect(page.locator("#world g.parent-frame")).toBeVisible();
  await expect(page.locator("#zoom-out-parent")).toBeVisible();

  await drillBtn(page, "ingress").click();
  await expect(page).toHaveURL(/#\/k8s\/C2-05$/);
  await drillBtn(page, "nw_svc").click();
  await expect(page).toHaveURL(/#\/k8s\/C2-06$/);
  await drillBtn(page, "nw_ep").click();
  await expect(page).toHaveURL(/#\/k8s\/C4-01$/);

  // L5 -> L4 -> L3 -> L2 -> L1 역순 정확 복귀 검증
  await page.locator("#zoom-out-parent").click();
  await expect(page).toHaveURL(/#\/k8s\/C2-06$/);
  await page.keyboard.press("Backspace");
  await expect(page).toHaveURL(/#\/k8s\/C2-05$/);
  await page.locator("#world g.parent-up-btn").click();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await page.keyboard.press("Backspace");
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(page.locator("#zoom-out-parent")).toBeHidden();

  // 크로스-토픽 포털 점프: k8s/C3-06 (wk_cgroup) -> os/C3-06
  await page.goto("/#/k8s/C3-06");
  const crossPortal = page.locator('#world g.portal-badge[data-node-id="wk_cgroup"]');
  await expect(crossPortal).toBeVisible();
  await crossPortal.click();
  await expect(page).toHaveURL(/#\/os\/C3-06$/);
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

  // 선 선택 -> 양 끝 노드 강조 + 출발/도착 버튼 포함 인스펙터 자동 열림
  await clickEdge(page, "apiserver--etcd");
  await expect(page.locator("#world .edge.lit")).toHaveCount(1);
  await expect(page.locator("#world .node.lit")).toHaveCount(2);
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#sidebar .edge-endpoints button")).toHaveText(["출발: API 서버", "도착: etcd"]);
  const label = page.locator('#world .edge.lit[data-id="apiserver--etcd"] .edge-label');
  await expect(label).toHaveText(/\S/);
  await expect(page.locator("#sidebar")).toContainText((await label.textContent())!);

  // 브레드크럼으로 상위 이동
  await page.locator("#crumb a", { hasText: "클러스터 전체 구성" }).click();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);

  // Service 지도: 목록을 관찰하는 선과 패킷을 전달하는 선이 서로 다른 설명을 보인다
  for (const [eid, must] of [
    ["kproxy--nw_ep", "거부하는 규칙"],
    ["kproxy--pod", "Pod에 닿"],
  ] as const) {
    await page.goto(`/#/k8s/C2-06/edge/${eid}`);
    await expect(page.locator("#world .edge.lit")).toHaveCount(1);
    await expect(page.locator("#world .node.lit")).toHaveCount(2);
    await expect(page.locator("#sidebar")).toContainText(must);
  }

  // 통합 검색(/ 단축키): 노드뿐 아니라 상태 머신 상태(CrashLoopBackOff)까지 키보드로 검색 이동
  await page.keyboard.press("/");
  await expect(page.locator("#search")).toBeVisible();
  await page.locator("#search-input").fill("CrashLoopBackOff");
  await expect(page.locator('#search-results button[data-hit-kind="state"]').first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/k8s\/ST-01\/state\//);
  await expect(page.locator("#sidebar .explain-card.analogy")).toBeVisible();

  // 1클릭 다크 모드 전환 및 새로고침 유지
  await page.locator("#theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator("#theme-toggle").click();

  // L5 순서 다이어그램 단계 재생 + Camera 줌 동작
  await page.goto("/#/k8s/DYN-01");
  await expect(page.locator("#player")).toBeVisible();
  await page.locator("#zoom-in").click();
  await expect(page.locator("#zoom-fit")).not.toHaveText("100%");
  await page.locator("#zoom-fit").click();
  await page.locator("#step-range").fill("3");
  await expect(page).toHaveURL(/#\/k8s\/DYN-01\/step\/3$/);
  await expect(page.locator("#step-label")).toHaveText("3 / 6");
  await page.selectOption("#speed", "2");
  await page.locator("#play").click();
  await expect(page.locator("#step-label")).toHaveText("6 / 6", { timeout: 10_000 });
});

test("진단 사례 전환, 관찰 증거 터미널·Diff 표, 확인·실습 퀴즈가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C2-06");
  await expect(page.locator("#casebar")).toBeVisible();

  const caseBtn = page.locator("#casebar button", { hasText: "selector 변경" });
  await caseBtn.click();
  await expect(page.locator("#casebar .status-strip")).toContainText("주소 0개");
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator('#sidebar [role="tab"][aria-selected="true"]')).toHaveText("실무 사례");
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("kubectl get endpoints");
  await expect(page.locator("#sidebar table.diff-table tr.changed").first()).toBeVisible();
  await expect(page.locator("#world g.fault-badge")).toHaveCount(2);

  // 계층 축척 알약 L1 -> L2 이동
  await page.locator("#level-pills button", { hasText: "L1" }).click();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(page.locator('#level-pills button[aria-current="step"]')).toHaveText("L1");
});

test("실제 3개 주제(k8s·os·network) 전환, 책 읽기 렌즈, 뒤로·앞으로 가기, lastTopic 복원이 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/");
  await expect(page.locator('#mode-switch button[data-mode="sim"]')).toHaveCount(0);
  const topics = [
    { id: "k8s", rootId: "C1-01", nodeCount: 4 },
    { id: "os", rootId: "C1-01", nodeCount: 4 },
    { id: "network", rootId: "C1-01", nodeCount: 4 },
  ] as const;

  for (const t of topics) {
    await selectTopic(page, t.id);
    await expect(page).toHaveURL(new RegExp(`#/${t.id}/${t.rootId}$`));
    await expect(page.locator("#world .node")).toHaveCount(t.nodeCount);

    await page.locator('#mode-switch button[data-mode="book"]').click();
    await expect(page.locator("#book-pane")).toBeVisible();
    await expect(page.locator("#sidebar")).toHaveClass(/docked/);
    await expect(page.locator("#book-pane section.book-sec").first()).toBeVisible();

    await page.locator('#mode-switch button[data-mode="map"]').click();
    await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#book-pane")).toHaveCount(0);
    await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", t.rootId);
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

  // 구 시뮬레이션 주소나 잘못된 해시는 기본 지도 모드로 안전 폴백
  await page.goto("/#/k8s/sim/k8s-reconcile");
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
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

  // 4. K8s ST-01/ANAT-01/ANAT-02 + Network ANAT-02 + OS ST-02 신규 시각화 및 퀴즈 탭 동작 확인
  await page.goto("/#/k8s/ST-01");
  await expect(page.locator("#world svg.state-svg g.state-node").first()).toBeVisible();
  await page.locator("#detail-open").click();
  await page.locator('#sidebar [role="tab"]', { hasText: "개념 확인" }).click();
  await expect(page.locator("#sidebar .quiz-choice").first()).toBeVisible();
  await page.goto("/#/k8s/ANAT-01");
  await expect(page.locator("#world svg.anatomy-svg g.anat-item").first()).toBeVisible();
  await page.goto("/#/k8s/ANAT-02");
  await expect(page.locator("#world svg.anatomy-svg g.anat-item").first()).toBeVisible();
  await page.goto("/#/network/ANAT-02");
  await expect(page.locator("#world svg.anatomy-svg g.anat-item").first()).toBeVisible();
  await page.goto("/#/os/ST-02");
  await expect(page.locator("#world svg.state-svg g.state-node").first()).toBeVisible();

  expect(errors).toEqual([]);
});

test("M1/M2 학습 깊이 렌즈·기호 범례·흐름 배지·복사 버튼·강의 모드·화이트보드·퀴즈 보기별 해설이 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  // 1. 기본값은 실무(practitioner) 깊이 렌즈
  await page.goto("/#/k8s/C2-06");
  await expect(page.locator("html")).toHaveAttribute("data-depth", "practitioner");
  await expect(page.locator('#depth-switch button[data-depth="practitioner"]')).toHaveAttribute("aria-pressed", "true");

  // 2. 다중 엣지 활성 사례에서 순차 흐름 번호 배지(.flow-step-badge)가 표시되고 기호 범례 팝오버가 열린다.
  await expect(page.locator("#world .flow-step-badge").first()).toBeVisible();
  await page.locator("#legend-open").click();
  await expect(page.locator("#legend-popover")).toBeVisible();
  const legendBox = await page.locator("#legend-popover").boundingBox();
  expect(legendBox && legendBox.y >= 0 && legendBox.y + legendBox.height <= 900).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator("#legend-popover")).toBeHidden();

  // 3. 노드(kproxy) 인스펙터에서 깊이 렌즈 전환(입문 -> 심화) 및 관찰 증거 CLI 복사 버튼 확인
  await node(page, "kproxy").click();
  await expect(page.locator("#sidebar")).toBeVisible();
  await page.locator('#depth-switch button[data-depth="beginner"]').click();
  await expect(page.locator("html")).toHaveAttribute("data-depth", "beginner");
  await expect(page.locator("#sidebar .depth-more").first()).toBeVisible();

  await page.locator('#depth-switch button[data-depth="expert"]').click();
  await expect(page.locator("html")).toHaveAttribute("data-depth", "expert");
  await expect(page.locator("#sidebar .explain-card.deep").first()).toBeVisible();

  await page.locator('#sidebar [role="tab"]', { hasText: "실무 사례" }).click();
  await expect(page.locator("#sidebar .copy-code-btn").first()).toBeVisible();

  // 4. 퀴즈 보기별 교정 해설(choiceExplanations)
  await page.locator('#sidebar [role="tab"]', { hasText: "개념 확인" }).click();
  const choices = page.locator("#sidebar .quiz-choice");
  await expect(choices).toHaveCount(4);
  await choices.nth(0).click();
  await expect(page.locator("#sidebar .quiz-feedback")).toBeVisible();
  await choices.nth(1).click();
  await expect(page.locator("#sidebar .quiz-feedback")).toBeVisible();

  // 5. 강의 모드(P) + 화이트보드 펜(D) + 필기 지우기(C) + 종료(P)
  await page.locator('#depth-switch button[data-depth="practitioner"]').click();
  await page.locator("#canvas").focus();
  await page.keyboard.press("p");
  await expect(page.locator("html")).toHaveAttribute("data-lecture", "on");
  await expect(page.locator("#lecture-bar")).toBeVisible();
  await expect(page.locator("#hud-top")).toBeHidden();

  await page.keyboard.press("d");
  await expect(page.locator("#draw-layer")).toHaveClass(/active/);
  await page.mouse.move(420, 320);
  await page.mouse.down();
  await page.mouse.move(620, 420);
  await page.mouse.up();
  await expect(page.locator("#draw-layer path.draw-stroke")).toHaveCount(1);

  await page.keyboard.press("c");
  await expect(page.locator("#draw-layer path.draw-stroke")).toHaveCount(0);

  await page.keyboard.press("p");
  await expect(page.locator("html")).toHaveAttribute("data-lecture", "off");
  await expect(page.locator("#lecture-bar")).toBeHidden();
  await expect(page.locator("#hud-top")).toBeVisible();

  expect(errors).toEqual([]);
});

test("통합 3주제 검색(epoll), 한국어 별칭(인그레스), 내부 지도 ID 비노출", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C1-01");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");

  // 한국어 별칭 검색: 인그레스 -> Ingress, 부제목에 내부 지도 ID 비노출
  await page.keyboard.press("/");
  await page.locator("#search-input").fill("인그레스");
  const ingressHit = page.locator("#search-results .search-hit", { hasText: /Ingress/i }).first();
  await expect(ingressHit).toBeVisible();
  const subtitles = await page.locator("#search-results .search-hit-sub").allInnerTexts();
  for (const sub of subtitles) {
    expect(sub).not.toMatch(/\b(C[1-4]|DYN|ST|AN)-\d{2}\b/);
  }

  // 다른 주제에서 찾기: K8s에서 epoll 검색 -> OS 결과 클릭 후 #/os/... 이동
  await page.locator("#search-input").fill("epoll");
  const crossGroup = page.locator("#search-results", { hasText: "다른 주제에서 찾기" });
  await expect(crossGroup).toBeVisible();
  const crossHit = page.locator('#search-results [data-hit-kind="topic"]').first();
  await expect(crossHit).toBeVisible();
  await crossHit.click();
  await expect(page).toHaveURL(/#\/os\//);
});

test("학습 도구: 단축키(?), 진도·백업 모달, 링크 복사, 화이트보드 실행 취소", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C1-01");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");

  // ? 단축키 안내 모달
  await page.locator("#canvas").focus();
  await page.keyboard.press("?");
  await expect(page.locator("#help-modal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#help-modal")).toBeHidden();

  // 설정 -> 학습 진도·백업 모달 (3개 주제)
  await page.locator("#settings-open").click();
  await page.locator("#progress-open").click();
  await expect(page.locator("#progress-modal")).toBeVisible();
  await expect(page.locator("#progress-body .progress-row")).toHaveCount(3);
  await page.locator("#progress-close").click();
  await expect(page.locator("#progress-modal")).toBeHidden();

  // 링크 복사 버튼 존재 및 클릭 가능
  const shareBtn = page.locator("#share-link");
  await expect(shareBtn).toBeVisible();
  await shareBtn.click();

  // 강의 모드 펜 그리기 -> 실행 취소 버튼 및 Ctrl+Z
  await page.locator("#canvas").focus();
  await page.keyboard.press("p");
  await page.keyboard.press("d");
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(550, 380);
  await page.mouse.up();
  await expect(page.locator("#draw-layer path.draw-stroke")).toHaveCount(1);
  await page.locator("#wb-undo").click();
  await expect(page.locator("#draw-layer path.draw-stroke")).toHaveCount(0);

  await page.mouse.move(420, 320);
  await page.mouse.down();
  await page.mouse.move(580, 410);
  await page.mouse.up();
  await expect(page.locator("#draw-layer path.draw-stroke")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(page.locator("#draw-layer path.draw-stroke")).toHaveCount(0);
  await page.keyboard.press("p");
});

test("상태·해부도 진단 사례 강조(.ev-active/.ev-fault/.ev-dim) 및 교차 주제 포털 이동", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  // 상태 머신(ST-01): 오류·강조·흐림 클래스 적용
  await page.goto("/#/k8s/ST-01");
  await expect(page.locator("#world .state-node.ev-fault").first()).toBeVisible();
  await expect(page.locator("#world .state-node.ev-active").first()).toBeVisible();
  await expect(page.locator("#world .state-node.ev-dim").first()).toBeVisible();

  // 해부도(ANAT-02): 사례 전환 시 오류·강조·흐림 갱신
  await page.goto("/#/network/ANAT-02");
  await expect(page.locator("#world .anat-item.ev-active").first()).toBeVisible();
  await page.locator("#casebar button.case-btn").nth(1).click();
  await expect(page.locator("#world .anat-item.ev-fault").first()).toBeVisible();
  await expect(page.locator("#world .anat-item.ev-dim").first()).toBeVisible();

  // 교차 주제 포털(k8s C2-03 wk_kernel -> os:C2-01)
  await page.goto("/#/k8s/C2-03");
  const portal = page.locator('#world .portal-badge[data-node-id="wk_kernel"]');
  await expect(portal).toBeVisible();
  await portal.click();
  await expect(page).toHaveURL(/#\/os\/C2-01$/);
});

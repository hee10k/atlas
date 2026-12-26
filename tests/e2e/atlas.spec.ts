import { test, expect } from "@playwright/test";

const node = (page: import("@playwright/test").Page, id: string) =>
  page.locator(`#world .node[data-id="${id}"]`);

/** 선의 클릭 영역은 보이지 않는 굵은 선이다. 로케이터로 누르면 선 이름 등 다른 요소가 가로막을 수 있어 영역의 중심 좌표로 누른다. */
async function clickEdge(page: import("@playwright/test").Page, id: string): Promise<void> {
  const pt = await page.evaluate((edgeId) => {
    const r = document.querySelector(`#world .edge[data-id="${edgeId}"] .hit`)!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, id);
  await page.mouse.click(pt.x, pt.y);
}

test("시작 화면은 컨텍스트 지도다", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#scope")).toHaveText("시스템 맥락 · Context");
  await expect(page.locator("#world .node")).toHaveCount(4);
});

test("노드를 더블클릭하면 하위 지도로 전환한다", async ({ page }) => {
  await page.goto("/");
  await node(page, "cluster").dblclick();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await expect(page.locator("#scope")).toHaveText("실행 구조 · Container");
  await expect(page.locator("#crumb")).toContainText("클러스터의 실행 구조");
});

test("경로 바의 앞 단계를 누르면 상위 지도로 돌아간다", async ({ page }) => {
  await page.goto("/#/k8s/C3-01");
  await page.locator("#crumb a", { hasText: "클러스터 전체 구성" }).click();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(page.locator("#scope")).toHaveText("시스템 맥락 · Context");
  await expect(page.locator("#sidebar h1")).toHaveText("클러스터 전체 구성");
});

test("선을 선택하면 그 선과 양 끝 노드만 강조한다", async ({ page }) => {
  await page.goto("/#/k8s/C3-01");
  await clickEdge(page, "apiserver--etcd");
  await expect(page.locator("#world .edge.lit")).toHaveCount(1);
  await expect(page.locator("#world .node.lit")).toHaveCount(2);
  await expect(page.locator("#world .node.faded")).toHaveCount(3);
  await expect(page.locator("#sidebar")).toContainText("상태 저장");
});

test("노드를 선택하면 연결된 선의 목록이 나오고 누르면 그 선이 선택된다", async ({ page }) => {
  await page.goto("/#/k8s/C3-01");
  await node(page, "apiserver").click();
  const button = page.locator("#sidebar button", { hasText: "상태 저장" });
  await expect(button).toHaveCount(1);
  await button.click();
  await expect(page).toHaveURL(/#\/k8s\/C3-01\/edge\/apiserver--etcd$/);
  await expect(page.locator("#world .edge.lit")).toHaveCount(1);
  await expect(page.locator("#world .node.lit")).toHaveCount(2);
});

test("노드를 선택한 뒤 다른 선을 누르면 그 선이 선택된다", async ({ page }) => {
  await page.goto("/#/k8s/C3-01");
  await node(page, "apiserver").click();
  await expect(page.locator("#world .edge.faded").first()).toBeVisible();
  await clickEdge(page, "apiserver--etcd");
  await expect(page).toHaveURL(/#\/k8s\/C3-01\/edge\/apiserver--etcd$/);
  await expect(page.locator("#world .edge.lit")).toHaveCount(1);
});

test("없는 지도 주소는 시작 지도를 보여 준다", async ({ page }) => {
  await page.goto("/#/k8s/C3-99");
  await expect(page.locator("#sidebar h1")).toHaveText("클러스터 전체 구성");
  await expect(page.locator("#world .node")).toHaveCount(4);
});

test("순서 다이어그램은 화면에 맞춰 그려진다", async ({ page }) => {
  await page.goto("/#/k8s/DYN-01");
  const inside = await page.evaluate(() => {
    const c = document.querySelector("#canvas")!.getBoundingClientRect();
    return Array.from(document.querySelectorAll("#world .actor rect")).every((r) => {
      const b = r.getBoundingClientRect();
      return b.left >= c.left - 1 && b.right <= c.right + 1;
    });
  });
  expect(inside).toBe(true);
});

test("재생 중에는 방문 기록을 남기지 않는다", async ({ page }) => {
  await page.goto("/#/k8s/C2-02");
  await node(page, "kubelet").dblclick();
  await expect(page).toHaveURL(/#\/k8s\/DYN-01$/);
  await page.selectOption("#speed", "2");
  await page.locator("#play").click();
  await expect(page).toHaveURL(/step\/5$/, { timeout: 10_000 });
  await page.goBack();
  await expect(page).toHaveURL(/#\/k8s\/C2-02/);
});

test("주소로 선택을 복원한다", async ({ page }) => {
  await page.goto("/#/k8s/C3-01/node/etcd");
  await expect(page.locator("#sidebar h1")).toHaveText("etcd");
  await page.reload();
  await expect(page.locator("#sidebar h1")).toHaveText("etcd");
});

test("뒤로 가기로 지도 이동을 되돌린다", async ({ page }) => {
  await page.goto("/");
  await node(page, "cluster").dblclick();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(page.locator("#world .node")).toHaveCount(4);
});

test("순서 다이어그램의 단계를 재생한다", async ({ page }) => {
  await page.goto("/#/k8s/DYN-01");
  await expect(page.locator("#player")).toBeVisible();
  await page.locator("#step-range").fill("3");
  await expect(page).toHaveURL(/#\/k8s\/DYN-01\/step\/3$/);
  await expect(page.locator("#step-label")).toHaveText("3 / 5");
  await expect(page.locator("#sidebar h1")).toHaveText("단계 3");
});

test("재생은 저절로 다음 단계로 간다", async ({ page }) => {
  await page.goto("/#/k8s/DYN-01");
  await page.selectOption("#speed", "2");
  await page.locator("#play").click();
  await expect(page.locator("#step-label")).toHaveText("2 / 5", { timeout: 5_000 });
});

test("마지막 단계에서 재생을 누르면 처음부터 다시 재생한다", async ({ page }) => {
  await page.goto("/#/k8s/DYN-01");
  await page.selectOption("#speed", "2");
  await page.locator("#play").click();
  await expect(page.locator("#step-label")).toHaveText("5 / 5", { timeout: 10_000 });
  await page.locator("#play").click();
  await expect(page.locator("#step-label")).toHaveText("2 / 5", { timeout: 5_000 });
});

test("고른 노드의 선택은 하위 지도를 다녀온 뒤에도 남는다", async ({ page }) => {
  await page.goto("/#/k8s/C2-02");
  await node(page, "pod").click();
  await expect(page).toHaveURL(/node\/pod$/);
  await node(page, "kubelet").dblclick();
  await expect(page).toHaveURL(/#\/k8s\/DYN-01$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/k8s\/C2-02\/node\/pod$/);
  await expect(page.locator("#sidebar h1")).toHaveText("Pod");
});

test("노드를 누른 직후 다른 지도로 가면 되돌아오지 않는다", async ({ page }) => {
  await page.goto("/#/k8s/C3-01");
  await node(page, "etcd").click();
  await page.locator("#crumb a", { hasText: "클러스터 전체 구성" }).click();
  await expect(page.locator("#scope")).toHaveText("시스템 맥락 · Context");
  // 클릭 선택은 200ms 뒤에 실행된다. 그때까지 기다려 본 뒤에도 상위 지도에 머물러 있어야 한다.
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(page.locator("#scope")).toHaveText("시스템 맥락 · Context");
});

test("검색으로 노드를 찾아 이동한다", async ({ page }) => {
  await page.goto("/");
  await page.locator("#search-open").click();
  await page.locator("#search-input").fill("etcd");
  await page.locator("#search-results button", { hasText: "etcd" }).first().click();
  await expect(page.locator("#sidebar h1")).toHaveText("etcd");
});

test("다크 모드는 새로고침 뒤에도 유지된다", async ({ page }) => {
  await page.goto("/");
  await page.locator("#settings-open").click();
  await page.locator("#opt-dark").check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("넓은 화면에서 사이드바를 접으면 지도가 넓어지고 다시 펼칠 수 있다", async ({ page }) => {
  await page.goto("/#/k8s/C2-01");
  await expect(page.locator("#sidebar h1")).toHaveText("클러스터의 실행 구조");
  const before = (await page.locator("#world").boundingBox())!.width;

  await page.locator("#detail-open").click();
  await expect(page.locator("#sidebar")).toBeHidden();
  await expect(page.locator("#detail-open")).toHaveText("설명");
  await expect(page.locator("#detail-open")).toHaveAttribute("aria-expanded", "false");
  const after = (await page.locator("#world").boundingBox())!.width;
  expect(after).toBeGreaterThan(before + 300);

  await page.locator("#detail-open").click();
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#sidebar h1")).toHaveText("클러스터의 실행 구조");
  await expect(page.locator("#detail-open")).toHaveText("닫기");
});

test("좁은 화면에서는 사이드바가 접힌 채로 시작하고 설명 버튼으로 여닫는다", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 900 });
  await page.goto("/#/k8s/C2-01");
  await expect(page.locator("#world svg .node")).toHaveCount(7);
  await expect(page.locator("#sidebar")).toBeHidden();
  await expect(page.locator("#detail-open")).toHaveText("설명");

  await page.locator("#detail-open").click();
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#sidebar h1")).toHaveText("클러스터의 실행 구조");
  await expect(page.locator("#detail-open")).toHaveText("닫기");

  await page.locator("#detail-open").click();
  await expect(page.locator("#sidebar")).toBeHidden();
});

test("목차를 열면 모든 지도가 나오고 메뉴 버튼으로 다시 닫는다", async ({ page }) => {
  await page.goto("/#/k8s/C1-01");
  await page.locator("#menu").click();
  await expect(page.locator("#toc li")).toHaveCount(31);
  await expect(page.locator("#toc li [aria-current=\"page\"]")).toHaveText("클러스터 전체 구성");
  // 패널이 머리글을 덮으면 메뉴 버튼을 다시 누를 수 없다.
  await page.locator("#menu").click({ timeout: 5000 });
  await expect(page.locator("#toc")).toBeHidden();
  await expect(page.locator("#menu")).toHaveAttribute("aria-expanded", "false");
});

test("진단 사례가 있는 지도에서 2단 크롬과 모의 터미널 증거가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.resourceType() !== "document" || url.pathname !== "/") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.text();
    const patched = body.replace(
      /<script type="application\/json" id="atlas-data">([\s\S]*?)<\/script>/,
      (_m, raw: string) => {
        const data = JSON.parse(raw);
        const k8sTopic = data.topics.find((t: { topic: { id: string } }) => t.topic.id === "k8s");
        const c1 = k8sTopic.maps.find((m: { id: string }) => m.id === "C1-01");
        c1.question = "사용자의 요청은 어떤 경로로 클러스터에 들어가나요?";
        c1.evidence = [
          {
            id: "normal",
            label: "정상",
            summary: "kubectl 요청이 API 서버를 거쳐 정상 처리되는 상태다.",
            statusStrip: "상태: 정상 · Endpoints 2/2 준비됨",
            terminal: "$ kubectl get svc app -o wide\nNAME   TYPE        CLUSTER-IP     ENDPOINTS\napp    ClusterIP   10.96.0.10     10.244.1.4:8080,10.244.2.5:8080",
            diff: [
              { field: "selector", before: "app=web", after: "app=web", changed: false },
              { field: "endpoints", before: "2개 준비됨", after: "2개 준비됨", changed: false },
            ],
            nextCheck: "Pod 라벨을 변경한 뒤 Endpoints 변화를 비교한다.",
          },
          {
            id: "label-mismatch",
            label: "라벨 변경",
            summary: "selector와 Pod 라벨이 어긋나 Endpoints가 비어 있는 상태다.",
            statusStrip: "상태: 단절 · Endpoints 0/2",
            terminal: "$ kubectl get endpoints app\nNAME   ENDPOINTS   AGE\napp    <none>      4m",
            diff: [
              { field: "selector", before: "app=web", after: "app=web", changed: false },
              { field: "pod label", before: "app=web", after: "app=api", changed: true },
              { field: "endpoints", before: "2개 준비됨", after: "<none>", changed: true },
            ],
            nextCheck: "kubectl describe svc app으로 Selector와 Pod 라벨을 대조한다.",
          },
        ];
        c1.quiz = {
          question: "Service Endpoints가 <none>일 때 가장 먼저 확인할 항목은?",
          choices: ["Node 디스크 사용량", "Service selector와 Pod 라벨", "Container 이미지 태그"],
          answer: 1,
        };
        return `<script type="application/json" id="atlas-data">${JSON.stringify(data)}</script>`;
      },
    );
    await route.fulfill({ response, body: patched });
  });

  await page.goto("/");
  const topbarHeight = await page.locator("#topbar").evaluate((el) => el.getBoundingClientRect().height);
  const layerbarHeight = await page.locator("#layerbar").evaluate((el) => el.getBoundingClientRect().height);
  expect(topbarHeight).toBeLessThanOrEqual(48);
  expect(layerbarHeight).toBeLessThanOrEqual(44);
  expect(topbarHeight + layerbarHeight).toBeLessThanOrEqual(116);

  await expect(page.locator("#topic-select")).toBeVisible();
  await expect(page.locator("#topic-select option")).toHaveCount(3);
  await expect(page.locator("#mode-switch button")).toHaveCount(3);
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#level-pills button")).toHaveCount(4);
  await expect(page.locator('#level-pills button[aria-current="step"]')).toHaveText("L1");
  await expect(page.locator("#motion-toggle")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#motion-toggle").click();
  await expect(page.locator("#motion-toggle")).toHaveAttribute("aria-pressed", "false");

  // Casebar switching updates status strip, switches sidebar to evidence tab, and renders terminal + diff table
  await expect(page.locator("#casebar")).toBeVisible();
  await expect(page.locator("#casebar button")).toHaveCount(2);
  await expect(page.locator("#casebar .status-strip")).toContainText("Endpoints 2/2");

  const caseBtn = page.locator("#casebar button", { hasText: "라벨 변경" });
  await caseBtn.focus();
  await caseBtn.press("Enter");
  await expect(caseBtn).toBeFocused();
  await expect(page.locator("#casebar .status-strip")).toContainText("Endpoints 0/2");
  await expect(page.locator('#sidebar [role="tab"][aria-selected="true"]')).toHaveText("관찰 증거");
  await expect(page.locator("#sidebar pre.evidence-term code")).toContainText("kubectl get endpoints app");
  await expect(page.locator("#sidebar pre.evidence-term")).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#sidebar table.diff-table tr.changed")).toHaveCount(2);
  await expect(page.locator("#sidebar .callout-next")).toContainText("다음 확인");

  // Sidebar evidence-cases button preserves focus on activation
  const sideCaseBtn = page.locator("#sidebar .evidence-cases button", { hasText: "정상" });
  await sideCaseBtn.focus();
  await sideCaseBtn.press("Enter");
  await expect(page.locator("#sidebar .evidence-cases button", { hasText: "정상" })).toBeFocused();
  await expect(page.locator("#casebar .status-strip")).toContainText("Endpoints 2/2");

  // All 4 viewports have zero horizontal overflow with #casebar + #sidebar (evidence term & diff table) open (no overflow-x masking)
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
    { width: 320, height: 640 },
  ]) {
    await page.setViewportSize(vp);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, `evidence horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Selecting a node while on evidence tab switches back to guide tab
  await node(page, "cluster").click();
  await expect(page.locator('#sidebar [role="tab"][aria-selected="true"]')).toHaveText("해설");
  await expect(page.locator("#sidebar h1")).toHaveText("클러스터");

  // Quiz tab gives instant interactive feedback and preserves focus on the activated choice
  await page.locator('#sidebar [role="tab"]', { hasText: "확인·실습" }).click();
  const wrongChoice = page.locator("#sidebar .quiz-choice", { hasText: "Node 디스크 사용량" });
  await wrongChoice.focus();
  await wrongChoice.press("Enter");
  await expect(page.locator("#sidebar .quiz-choice", { hasText: "Node 디스크 사용량" })).toBeFocused();
  await expect(page.locator("#sidebar .quiz-feedback")).toContainText("정답이 아닙니다");
  const rightChoice = page.locator("#sidebar .quiz-choice", { hasText: "Service selector와 Pod 라벨" });
  await rightChoice.focus();
  await rightChoice.press("Enter");
  await expect(page.locator("#sidebar .quiz-choice", { hasText: "Service selector와 Pod 라벨" })).toBeFocused();
  await expect(page.locator("#sidebar .quiz-feedback")).toContainText("정답입니다");

  // Mode switch: map -> book -> map and map -> sim -> map preserve active quiz tab
  await page.locator('#mode-switch button[data-mode="book"]').click();
  await expect(page.locator('#mode-switch button[data-mode="book"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#sidebar")).toContainText("책 읽기 모드");
  await page.locator('#mode-switch button[data-mode="map"]').click();
  await expect(page.locator('#sidebar [role="tab"][aria-selected="true"]')).toHaveText("확인·실습");
  await expect(page.locator("#sidebar .quiz-feedback")).toContainText("정답입니다");
  await page.locator('#mode-switch button[data-mode="sim"]').click();
  await expect(page.locator("#sidebar")).toContainText("시뮬레이터 모드");
  await page.locator('#mode-switch button[data-mode="map"]').click();
  await expect(page.locator('#sidebar [role="tab"][aria-selected="true"]')).toHaveText("확인·실습");
  await expect(page.locator("#sidebar .quiz-feedback")).toContainText("정답입니다");
  await page.locator('#sidebar [role="tab"][aria-selected="true"]').press("ArrowRight");
  await expect(page.locator('#sidebar [role="tab"][aria-selected="true"]')).toHaveText("해설");
  await expect(page.locator("#sidebar h1")).toHaveText("클러스터");
});

test("계층 축척 알약으로 상위·하위 지도를 오가고 모바일 가로 넘침이 없다", async ({ page }) => {
  await page.goto("/#/k8s/C3-01");
  await expect(page.locator('#level-pills button[aria-current="step"]')).toHaveText("L3");
  await page.locator('#level-pills button', { hasText: "L2" }).click();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await expect(page.locator('#level-pills button[aria-current="step"]')).toHaveText("L2");

  // Evidence map shows #casebar; evidence-less map keeps #casebar hidden
  await expect(page.locator("#casebar")).toBeVisible();
  await page.goto("/#/k8s/C2-02");
  await expect(page.locator("#casebar")).toBeHidden();

  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
    { width: 320, height: 640 },
  ]) {
    await page.setViewportSize(vp);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, `horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
  }
});

test("prefers-reduced-motion 설정을 초기 모션 상태에 반영하고 모바일 설정 패널이 머리글을 덮지 않는다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/#/k8s/C3-01");
  await expect(page.locator("#motion-toggle")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await page.locator("#settings-open").click();
  const topbarBottom = await page.locator("#topbar").evaluate((el) => el.getBoundingClientRect().bottom);
  const settingsTop = await page.locator("#settings").evaluate((el) => el.getBoundingClientRect().top);
  expect(settingsTop).toBeGreaterThanOrEqual(topbarBottom);
});

test("멀티-토픽 전환 시 지도, 목차, 검색, 상태 격리, 히스토리, lastTopic 복원이 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.resourceType() !== "document" || url.pathname !== "/") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.text();
    const patched = body.replace(
      /<script type="application\/json" id="atlas-data">([\s\S]*?)<\/script>/,
      (_m, raw: string) => {
        const data = JSON.parse(raw);
        const k8sTopic = data.topics.find((t: { topic: { id: string } }) => t.topic.id === "k8s");
        const k8sC1 = k8sTopic.maps.find((m: { id: string }) => m.id === "C1-01");
        k8sC1.evidence = [
          {
            id: "normal",
            label: "정상",
            summary: "K8s 정상 상태다.",
            statusStrip: "K8s 상태: 정상",
            terminal: "$ kubectl get nodes",
            nextCheck: "다음 확인",
          },
        ];
        k8sC1.quiz = {
          question: "K8s 제어 평면 저장소는?",
          choices: ["etcd", "procfs"],
          answer: 0,
        };
        // 기본 번들에 실제 os·network 토픽이 포함되어 있으므로 멀티-토픽 격리 테스트용 픽스처로 교체한다.
        data.topics = data.topics.filter((t: { topic: { id: string } }) => t.topic.id === "k8s");
        data.topics.push({
          topic: {
            id: "os",
            title: "운영체제 구조",
            root: "C1-01",
            levels: {
              context: { name: "운영체제 맥락", c4: "Context" },
              container: { name: "커널 실행 구조", c4: "Container" },
            },
            edgeKinds: {
              request: { name: "호출", color: "#2563eb", pattern: "solid" },
            },
            glossary: { 커널: "하드웨어와 프로세스를 중재하는 핵심 계층이다." },
          },
          elements: {
            nodes: {
              user_app: {
                name: "사용자 프로세스",
                kind: "app",
                summary: "시스템 콜을 호출하는 사용자 공간 프로그램이다.",
                related: [],
              },
              kernel: {
                name: "커널",
                kind: "core",
                summary: "프로세스와 메모리를 관리하는 운영체제 핵심이다.",
                related: ["scheduler"],
              },
              scheduler: {
                name: "스케줄러",
                kind: "subsystem",
                summary: "실행 가능한 스레드에 CPU 시간을 배분한다.",
                related: ["kernel"],
              },
            },
            edges: {
              "user_app--kernel": {
                from: "user_app",
                to: "kernel",
                label: "시스템 콜",
                kind: "request",
                explanation: "트랩으로 커널 모드로 전환해 서비스를 요청한다.",
              },
              "kernel--scheduler": {
                from: "kernel",
                to: "scheduler",
                label: "실행 선택",
                kind: "request",
                explanation: "다음에 CPU에서 실행할 태스크를 고른다.",
              },
            },
          },
          maps: [
            {
              id: "C1-01",
              level: "context",
              title: "OS 전체 구조",
              order: 1,
              summary: "사용자 프로세스와 커널의 경계를 보여 준다.",
              diagram: {
                kind: "graph",
                nodes: [
                  { id: "user_app", x: 0, y: 0 },
                  { id: "kernel", drill: "C2-01", x: 1, y: 0 },
                ],
                edges: [{ from: "user_app", to: "kernel" }],
              },
              evidence: [
                {
                  id: "normal",
                  label: "정상",
                  summary: "OS 정상 상태다.",
                  statusStrip: "OS 상태: 정상",
                  terminal: "$ uname -a",
                  nextCheck: "스케줄러 지도를 확인한다.",
                },
              ],
              quiz: {
                question: "CPU 실행 순서를 정하는 커널 구성 요소는?",
                choices: ["페이지 테이블", "스케줄러"],
                answer: 1,
              },
            },
            {
              id: "C2-01",
              level: "container",
              title: "커널 내부 구조",
              order: 1,
              summary: "커널과 스케줄러의 상호작용을 보여 준다.",
              diagram: {
                kind: "graph",
                nodes: [
                  { id: "kernel", x: 0, y: 0 },
                  { id: "scheduler", x: 1, y: 0 },
                ],
                edges: [{ from: "kernel", to: "scheduler" }],
              },
            },
          ],
        });
        return `<script type="application/json" id="atlas-data">${JSON.stringify(data)}</script>`;
      },
    );
    await route.fulfill({ response, body: patched });
  });

  await page.goto("/");
  const topicSelect = page.locator("#topic-select");
  await expect(topicSelect).toBeVisible();
  await expect(topicSelect.locator("option")).toHaveCount(2);
  await expect(topicSelect).toHaveValue("k8s");
  await expect(page.locator("#casebar .status-strip")).toHaveText("K8s 상태: 정상");

  // k8s/C1-01에서 북마크와 퀴즈를 설정한 뒤 os로 전환했을 때 상태가 섞이지 않는지 확인한다.
  await page.locator("#sidebar button", { hasText: "☆ 북마크" }).click();
  await expect(page.locator("#sidebar button", { hasText: "★ 북마크됨" })).toBeVisible();
  await page.locator('#sidebar [role="tab"]', { hasText: "확인·실습" }).click();
  await page.locator("#sidebar .quiz-choice", { hasText: "etcd" }).click();
  await expect(page.locator("#sidebar .quiz-feedback")).toContainText("정답입니다");

  await topicSelect.selectOption("os");
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await expect(topicSelect).toHaveValue("os");
  await expect(page.locator("#crumb")).toContainText("OS 전체 구조");
  await expect(page.locator("#world .node")).toHaveCount(2);
  await expect(page.locator("#casebar .status-strip")).toHaveText("OS 상태: 정상");
  await expect(page.locator("#sidebar button", { hasText: "☆ 북마크" })).toBeVisible();
  await page.locator('#sidebar [role="tab"]', { hasText: "확인·실습" }).click();
  await expect(page.locator("#sidebar .quiz-feedback")).toHaveCount(0);

  // 목차는 활성 토픽의 지도만 표시한다.
  await page.locator("#menu").click();
  await expect(page.locator("#toc li")).toHaveCount(2);
  await expect(page.locator("#toc")).toContainText("OS 전체 구조");
  await expect(page.locator("#toc")).toContainText("커널 내부 구조");
  await page.locator("#menu").click();

  // 검색은 활성 토픽(os)의 노드만 찾는다.
  await page.locator("#search-open").click();
  await page.locator("#search-input").fill("etcd");
  await expect(page.locator("#search-results")).toContainText("결과가 없다");
  await page.locator("#search-input").fill("스케줄러");
  await page.locator("#search-results button", { hasText: "스케줄러" }).first().click();
  await expect(page).toHaveURL(/#\/os\/C2-01\/node\/scheduler$/);
  await expect(page.locator("#sidebar h1")).toHaveText("스케줄러");

  // 뒤로·앞으로 가기로 토픽을 넘나들어도 선택 상자, 경로, 지도, 목차가 동기화된다.
  await page.goBack();
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(topicSelect).toHaveValue("k8s");
  await expect(page.locator("#crumb")).toContainText("클러스터 전체 구성");
  await expect(page.locator("#world .node")).toHaveCount(4);
  await expect(page.locator("#casebar .status-strip")).toHaveText("K8s 상태: 정상");
  await expect(page.locator("#sidebar button", { hasText: "★ 북마크됨" })).toBeVisible();

  await page.goForward();
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await expect(topicSelect).toHaveValue("os");
  await expect(page.locator("#crumb")).toContainText("OS 전체 구조");

  // 해시 없이 '/'를 다시 열면 마지막 방문 토픽(os)이 복원된다.
  await page.goto("/");
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await expect(topicSelect).toHaveValue("os");
  await expect(page.locator("#crumb")).toContainText("OS 전체 구조");

  // 존재하지 않는 토픽 해시는 기본 토픽(k8s)의 시작 지도로 안전하게 돌아간다.
  await page.goto("/#/unknown/C1-01");
  await expect(topicSelect).toHaveValue("k8s");
  await expect(page.locator("#crumb")).toContainText("클러스터 전체 구성");
  await expect(page.locator("#world .node")).toHaveCount(4);

  // 직접 다른 토픽의 딥링크 해시로 진입하면 자동 전환된다.
  await page.goto("/#/os/C2-01/node/scheduler");
  await expect(topicSelect).toHaveValue("os");
  await expect(page.locator("#sidebar h1")).toHaveText("스케줄러");
});

test("책 읽기 모드에서 시뮬레이터를 거쳐 지도로 돌아오면 지도 모드를 유지한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C1-01");
  await page.locator('#mode-switch button[data-mode="book"]').click();
  await expect(page.locator("#book-pane")).toBeVisible();

  await page.locator('#mode-switch button[data-mode="sim"]').click();
  await expect(page.locator('#sidebar .sim-dock[data-sim-plugin-id="k8s-reconcile"]')).toBeVisible();

  await page.locator('#mode-switch button[data-mode="map"]').click();
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#book-pane")).toHaveCount(0);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-06");
  await expect(page).toHaveURL(/#\/k8s\/C2-06$/);

  // C2-06 절에서 book -> sim -> map으로 이동해도 book 해시가 정리되어 지도 모드를 유지한다.
  await page.goto("/#/k8s/book/ch4-service-debug/sec-c2-06-01");
  await expect(page.locator("#book-pane")).toBeVisible();
  await page.locator('#mode-switch button[data-mode="sim"]').click();
  await expect(page.locator('#sidebar .sim-dock[data-sim-plugin-id="k8s-reconcile"]')).toBeVisible();
  await page.locator('#mode-switch button[data-mode="map"]').click();
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#book-pane")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/k8s\/C2-06$/);
  await page.reload();
  await expect(page.locator("#book-pane")).toHaveCount(0);
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
});

test("실제 3개 주제(k8s·os·network) 전환, 책 읽기·시뮬레이터 모드, 뒤로·앞으로 가기가 정상 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/");
  const topicSelect = page.locator("#topic-select");
  await expect(topicSelect).toBeVisible();
  await expect(topicSelect.locator("option")).toHaveCount(3);

  const topics = [
    { id: "k8s", rootTitle: "클러스터 전체 구성", sectionId: "sec-c1-01", simId: "k8s-reconcile", simMapId: "C2-06" },
    { id: "os", rootTitle: "사용자 앱과 커널 권한 경계", sectionId: "sec-os-c1-01", simId: "os-kernel", simMapId: "C2-01" },
    { id: "network", rootTitle: "브라우저 요청에서 서비스 응답까지의 전체 네트워크 여정", sectionId: "sec-net-c1-01", simId: "network-packet", simMapId: "C2-01" },
  ] as const;

  // 각 주제에서 지도 -> 책 읽기 -> 시뮬레이터 -> 지도 모드를 실제 데이터로 검증한다.
  for (const t of topics) {
    await topicSelect.selectOption(t.id);
    await expect(page).toHaveURL(new RegExp(`#/${t.id}/C1-01$`));
    await expect(topicSelect).toHaveValue(t.id);
    await expect(page.locator("#crumb")).toContainText(t.rootTitle);
    await expect(page.locator("#world .node")).toHaveCount(4);

    await page.locator('#mode-switch button[data-mode="book"]').click();
    await expect(page.locator("#book-pane")).toBeVisible();
    await expect(page.locator(`#book-pane section.book-sec[data-section="${t.sectionId}"]`)).toBeVisible();

    await page.locator('#mode-switch button[data-mode="sim"]').click();
    await expect(page.locator(`#sidebar .sim-dock[data-sim-plugin-id="${t.simId}"]`)).toBeVisible();
    if (t.id === "network") {
      await expect(page.locator('#sidebar button[data-sim-download="true"]')).toContainText("atlas-capture.pcap");
    }

    await page.locator('#mode-switch button[data-mode="map"]').click();
    await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#book-pane")).toHaveCount(0);
    await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", t.simMapId);
    await expect(page).toHaveURL(new RegExp(`#/${t.id}/${t.simMapId}$`));
  }

  // 별도 클린 세션에서 3개 주제를 순차 이동한 뒤 뒤로·앞으로 가기를 검증한다.
  await page.goto("/#/k8s/C1-01");
  await topicSelect.selectOption("os");
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await topicSelect.selectOption("network");
  await expect(page).toHaveURL(/#\/network\/C1-01$/);

  await page.goBack();
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await expect(topicSelect).toHaveValue("os");
  await expect(page.locator("#crumb")).toContainText("사용자 앱과 커널 권한 경계");

  await page.goBack();
  await expect(page).toHaveURL(/#\/k8s\/C1-01$/);
  await expect(topicSelect).toHaveValue("k8s");
  await expect(page.locator("#crumb")).toContainText("클러스터 전체 구성");

  await page.goForward();
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await expect(topicSelect).toHaveValue("os");

  await page.goForward();
  await expect(page).toHaveURL(/#\/network\/C1-01$/);
  await expect(topicSelect).toHaveValue("network");
  await expect(page.locator("#crumb")).toContainText("브라우저 요청에서 서비스 응답까지의 전체 네트워크 여정");

  expect(errors).toEqual([]);
});

test("시뮬레이터 딥링크 이탈 시 sim 해시가 정리되고 기본 주제의 잘못된 해시 폴백은 지도 모드로 복원한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. #/k8s/sim/k8s-reconcile 딥링크에서 지도 모드로 나가면 URL이 #/k8s/C2-06으로 정리된다.
  await page.goto("/#/k8s/sim/k8s-reconcile");
  await expect(page.locator('#sidebar .sim-dock[data-sim-plugin-id="k8s-reconcile"]')).toBeVisible();
  await page.locator('#mode-switch button[data-mode="map"]').click();
  await expect(page).toHaveURL(/#\/k8s\/C2-06$/);
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");

  // 2. #/k8s/sim/k8s-reconcile 딥링크에서 책 읽기 모드로 나가도 sim 해시가 남지 않는다.
  await page.goto("/#/k8s/sim/k8s-reconcile");
  await expect(page.locator('#sidebar .sim-dock[data-sim-plugin-id="k8s-reconcile"]')).toBeVisible();
  await page.locator('#mode-switch button[data-mode="book"]').click();
  await expect(page.locator("#book-pane")).toBeVisible();
  await expect(page).not.toHaveURL(/\/sim\//);
  await expect(page).toHaveURL(/#\/k8s\/book\//);

  // 3. 기본 주제(k8s)에서 책 읽기/시뮬레이터 모드 중 잘못된 해시나 없는 주제로 이동하면 지도 모드로 깔끔히 복원된다.
  await page.evaluate(() => {
    location.hash = "#/unknown/C1-01";
  });
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#book-pane")).toHaveCount(0);
  await expect(page.locator("#sidebar .sim-dock")).toHaveCount(0);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");

  await page.goto("/#/k8s/sim/k8s-reconcile");
  await expect(page.locator('#sidebar .sim-dock[data-sim-plugin-id="k8s-reconcile"]')).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#/invalid-route";
  });
  await expect(page.locator('#mode-switch button[data-mode="map"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#sidebar .sim-dock")).toHaveCount(0);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
});

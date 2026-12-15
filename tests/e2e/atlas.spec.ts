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

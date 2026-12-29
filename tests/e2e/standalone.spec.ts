import { expect, test, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const chapters = [
  ["k8s", "ch4-service-debug", "sec-c2-06-01", "C2-06"],
  ["network", "ch4-reliable-tcp", "sec-net-c2-04", "C2-04"],
  ["os", "ch5-vfs-storage", "sec-os-c2-05-persist", "C2-05"],
];

for (const [topic, chapter, section, map] of chapters) {
  for (const book of [false, true]) {
    const path = book ? `book/${chapter}/${section}` : "C1-01";
    test(`빈 캐시 /atlas/#/${topic}/${path}: 첫 화면 gzip 250,000바이트 이내`, async ({ page }) => {
      const paths: string[] = [];
      const sizes: Promise<number>[] = [];
      page.on("request", (req) => paths.push(new URL(req.url()).pathname));
      page.on("response", (res) => sizes.push(res.body().then((body) => gzipSync(body).length)));
      await page.goto(`/atlas/#/${topic}/${path}`);
      await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", book ? map : "C1-01");
      if (book) {
        const article = page.locator(`.book-sec[data-section="${section}"][data-active="true"]`);
        await expect(article).toBeInViewport();
        await expect(article.locator(".book-sec-btn")).toBeEnabled();
      } else {
        await page.locator("#topic-btn").click();
        await expect(page.locator("#topic-menu")).toBeVisible();
      }
      expect(paths).toEqual(["/atlas/", `/atlas/topics/${topic}.json`]);
      const bytes = (await Promise.all(sizes)).reduce((sum, size) => sum + size, 0);
      expect(sizes).toHaveLength(paths.length);
      expect(bytes).toBeLessThanOrEqual(250_000);
    });
  }
}

async function searchState(page: Page) {
  await page.keyboard.press("/");
  await page.locator("#search-input").fill("CrashLoopBackOff");
  await expect(page.locator('#search-results [data-hit-kind="state"]').first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/k8s\/ST-01\/state\//);
}

const edgeHash = "#/k8s/C1-01/edge/user--cluster";
const edgeExplanation = "외부 사용자는 도메인이나 로드밸런서 주소를 통해";
const guidePath = "**/guides/k8s/C1-01.json";

test("네트워크를 끈 file://에서 책과 해설, 검색, 주제 전환이 외부 요청 없이 동작한다", async ({ context, page }) => {
  const requests: string[] = [];
  const file = pathToFileURL("artifacts/atlas.html").href;
  context.on("request", (req) => {
    if (req.url().split("#")[0] !== file) requests.push(req.url());
  });
  await context.setOffline(true);
  await page.goto(`${file}#/k8s/C1-01`);
  await page.locator('#mode-switch [data-mode="book"]').click();
  const card = page.locator(".book-item-card").first();
  await card.locator("summary").first().click();
  await expect(card.locator(".explain-card.analogy")).toBeVisible();
  await page.locator('#mode-switch [data-mode="map"]').click();
  await searchState(page);
  for (const topic of ["network", "os", "k8s"]) {
    await page.locator("#topic-btn").click();
    await page.locator(`#topic-menu [data-topic-id="${topic}"]`).click();
    await expect(page).toHaveURL(new RegExp(`#/${topic}/C1-01$`));
    await expect(page.locator("#world .node").first()).toBeVisible();
  }
  await page.goto(`${file}${edgeHash}`);
  await expect(page.locator("#sidebar p.guide-detail")).toContainText(edgeExplanation);
  expect(requests).toEqual([]);
});

test("선 해설을 재시도해도 방문 기록이 늘지 않고 노드와 뒤로가기에서 같은 해설을 재사용한다", async ({ page }) => {
  let requests = 0;
  await page.route(guidePath, (route) => ++requests === 1
    ? route.fulfill({ status: 503 })
    : route.continue());
  await page.goto(`/atlas/${edgeHash}`);
  const detail = page.locator("#sidebar p.guide-detail");
  const retry = page.locator("#sidebar .guide-retry");
  await expect(retry).toBeVisible();
  await expect(detail).toHaveCount(0);
  const before = await page.evaluate(() => history.length);
  await retry.click();
  await expect(detail).toContainText(edgeExplanation);
  await expect(retry).toHaveCount(0);
  expect(await page.evaluate(() => history.length)).toBe(before);

  await page.getByRole("button", { name: "도착: 클러스터" }).click();
  await expect(page.locator("#sidebar .node-guide .explain-card.analogy")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(`/atlas/${edgeHash}`);
  await expect(detail).toContainText(edgeExplanation);
  expect(requests).toBe(2);
});

test("선 해설을 기다리는 동안 출발 노드를 선택하면 늦게 도착한 선 설명이 노드 해설을 덮지 않는다", async ({ page }) => {
  await page.route(guidePath, async (route) => {
    await page.locator("#sidebar .node-guide").waitFor();
    await route.continue();
  });
  await Promise.all([page.waitForRequest(guidePath), page.goto(`/atlas/${edgeHash}`)]);
  const title = page.locator("#sidebar h1");
  const endpoints = page.locator("#sidebar .edge-endpoints button");
  await expect(title).toHaveText("서비스 이용");
  await expect(endpoints).toHaveText(["출발: 사용자", "도착: 클러스터"]);
  await endpoints.first().click();
  await expect(page.locator("#sidebar p.guide-detail")).toContainText("앱 요청은 외부 부하 분산기");
  await expect(title).toHaveText("사용자");
  await expect(page).toHaveURL(/#\/k8s\/C1-01\/node\/user$/);
});

test("같은 지도에서 함께 실패한 해설은 한 번만 재시도해도 모두 복구된다", async ({ page }) => {
  let failed = true;
  await page.route(guidePath, (route) => failed
    ? route.fulfill({ status: 503 })
    : route.continue());
  await page.goto("/atlas/#/k8s/book/ch1-context/sec-k8s-01-why-cluster");
  const cards = page.locator('.book-sec[data-section="sec-k8s-01-why-cluster"] .book-item-card');
  for (const index of [0, 1]) {
    const card = cards.nth(index);
    await card.locator("summary").first().click();
    await expect(card.locator(".guide-retry")).toBeVisible();
  }
  failed = false;
  await cards.first().locator(".guide-retry").click();
  await expect(cards.locator(".guide-retry")).toHaveCount(0);
  await expect(cards.nth(1).locator(".explain-card.analogy")).toBeVisible();
});

test("검색과 지도별 상세 해설은 필요할 때만 요청하고 실패하면 다시 읽는다", async ({ page }) => {
  const paths: string[] = [];
  page.on("request", (req) => paths.push(new URL(req.url()).pathname));
  await page.route(guidePath, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.route("**/search-index.json", (route) => route.fulfill({ status: 404 }), { times: 1 });
  await page.goto("/atlas/#/k8s/book/ch1-context/sec-k8s-01-why-cluster");
  const card = page.locator(".book-item-card").first();
  await expect(card).toBeVisible();
  expect(paths).toEqual(["/atlas/", "/atlas/topics/k8s.json"]);
  await card.locator("summary").first().click();
  await card.locator(".guide-retry").click();
  await expect(card.locator(".explain-card.analogy")).toBeVisible();
  await page.locator('#mode-switch [data-mode="map"]').click();
  await page.keyboard.press("/");
  await page.locator("#search-input").fill("CrashLoopBackOff");
  await page.locator("#search-results").getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator('#search-results [data-hit-kind="state"]').first()).toBeVisible();
  await page.keyboard.press("Escape");
  await searchState(page);
  expect(paths.filter((p) => p.endsWith("/search-index.json"))).toEqual(Array(2).fill("/atlas/search-index.json"));
  expect(paths.filter((p) => p.includes("/guides/"))).toEqual(Array(2).fill("/atlas/guides/k8s/C1-01.json"));
});

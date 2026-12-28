import { expect, test, type Page } from "@playwright/test";

const TOPIC_FILE_RE = /\/topics\/[a-z0-9_-]+\.json$/;
const LABEL: Record<string, string> = { k8s: "Kubernetes", network: "네트워크 · TCP/IP", os: "운영체제 · Linux" };

/** 주제 메뉴에서 주제를 고르고, 그 주제의 지도가 그려질 때까지 기다린다. */
async function selectTopic(page: Page, topicId: string): Promise<void> {
  await page.locator("#topic-btn").click();
  await page.locator(`#topic-menu button[data-topic-id="${topicId}"]`).click();
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL[topicId]!);
}

function trackTopicRequests(page: Page): string[] {
  const requested: string[] = [];
  page.on("request", (req) => {
    if (TOPIC_FILE_RE.test(req.url())) requested.push(req.url().split("/").pop()!);
  });
  return requested;
}

test("첫 주소의 주제만 자동으로 읽는다", async ({ page }) => {
  const requested = trackTopicRequests(page);
  await page.goto("/#/os/C2-04");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
  expect(requested).toEqual(["os.json"]);
});

test("주제를 바꾸면 그 주제만 더 읽고, 읽은 주제는 다시 요청하지 않는다", async ({ page }) => {
  const requested = trackTopicRequests(page);
  await page.goto("/#/k8s/C1-01");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  await selectTopic(page, "network");
  await expect(page).toHaveURL(/#\/network\//);
  await selectTopic(page, "os");
  await expect(page).toHaveURL(/#\/os\//);
  await selectTopic(page, "network");
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.network!);
  expect(requested).toEqual(["k8s.json", "network.json", "os.json"]);
});

test("첫 주제 요청이 실패하면 오류와 다시 시도 버튼을 보이고, 다시 시도하면 지도를 그린다", async ({ page }) => {
  let fail = true;
  await page.route("**/topics/os.json", async (route) => {
    if (fail) await route.fulfill({ status: 404, body: "not found" });
    else await route.continue();
  });
  await page.goto("/#/os/C2-04");
  await expect(page.locator("#load-error")).toBeVisible();
  await expect(page.locator("#load-error-message")).toContainText("os");
  fail = false;
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator("#load-error")).toBeHidden();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
});

test("다른 주제로 가다 실패하면 이전 화면을 두고 오류만 보이며, 다시 시도하면 전환된다", async ({ page }) => {
  await page.goto("/#/os/C2-04");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
  let fail = true;
  await page.route("**/topics/network.json", async (route) => {
    if (fail) await route.fulfill({ status: 500, body: "boom" });
    else await route.continue();
  });
  await page.locator("#topic-btn").click();
  await page.locator('#topic-menu button[data-topic-id="network"]').click();
  await expect(page.locator("#load-error")).toBeVisible();
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.os!);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
  fail = false;
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator("#load-error")).toBeHidden();
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.network!);
});

test("늦게 도착한 주제 응답은 화면을 바꾸지 않는다", async ({ page }) => {
  await page.goto("/#/k8s/C1-01");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  let release = (): void => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/topics/network.json", async (route) => {
    await released;
    await route.continue();
  });
  await page.locator("#topic-btn").click();
  await page.locator('#topic-menu button[data-topic-id="network"]').click();
  await page.locator("#topic-btn").click();
  await page.locator('#topic-menu button[data-topic-id="os"]').click();
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.os!);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  release();
  await page.waitForTimeout(400);
  await expect(page).toHaveURL(/#\/os\//);
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.os!);
});

import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { Manifest } from "../../src/loader.ts";

const TOPIC_FILE_RE = /\/topics\/[a-z0-9_-]+\.json$/;
const LABEL: Record<string, string> = { k8s: "Kubernetes", network: "네트워크 · TCP/IP", os: "운영체제 · Linux" };

async function chooseTopic(page: Page, topicId: string): Promise<void> {
  await page.locator("#topic-btn").click();
  await page.locator(`#topic-menu button[data-topic-id="${topicId}"]`).click();
}

async function selectTopic(page: Page, topicId: string): Promise<void> {
  await chooseTopic(page, topicId);
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL[topicId]!);
}

/** 취소 신호를 관찰하되 네트워크에는 전달하지 않아 오래된 응답이 실제로 도착하게 한다. */
async function holdNetworkResponse(page: Page): Promise<void> {
  await page.route("**/topics/network.json", async (route) => {
    const response = await route.fetch();
    await page.waitForFunction(() => document.documentElement.dataset.release === "true");
    await route.fulfill({ response });
  });
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.endsWith("/topics/network.json")) return fetch(input, init);
      const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
      signal?.addEventListener("abort", () => {
        document.documentElement.dataset.aborted = "true";
      });
      document.documentElement.dataset.held = "true";
      const count = Number(document.documentElement.dataset.heldCount ?? 0);
      document.documentElement.dataset.heldCount = String(count + 1);
      return fetch(input, { ...init, signal: null });
    };
  });
}

async function releaseAfterAbort(page: Page): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("data-aborted", "true");
  const response = page.waitForResponse("**/topics/network.json");
  await page.evaluate(() => { document.documentElement.dataset.release = "true"; });
  await (await response).finished();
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
  await expect(page.locator("#load-error-message")).toContainText("#/os/C2-04");
  await expect(page).toHaveURL(/#\/os\/C2-04$/);
  fail = false;
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.locator("#load-error")).toBeHidden();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
});

test("주제 전환이 실패하면 선택과 이력을 유지하고, 재시도에 성공한 뒤에만 이력을 추가한다", async ({ page }) => {
  await page.goto("/#/os/C2-04/node/page_table");
  const selected = page.locator('#world .node.lit[data-id="page_table"]');
  await expect(selected).toBeVisible();
  const before = await page.evaluate(() => history.length);
  await page.route("**/topics/network.json", (route) => route.fulfill({ status: 500 }), { times: 1 });
  await chooseTopic(page, "network");
  await expect(page.locator("#load-error")).toBeVisible();
  await expect(page).toHaveURL(/#\/os\/C2-04\/node\/page_table$/);
  await expect(selected).toBeVisible();
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.os!);
  expect(await page.evaluate(() => history.length)).toBe(before);
  await page.locator("#load-error-retry").click();
  await expect(page).toHaveURL(/#\/network\/C1-01$/);
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.network!);
  await page.goBack();
  await expect(page).toHaveURL(/#\/os\/C2-04\/node\/page_table$/);
  await expect(selected).toBeVisible();
  await page.goForward();
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.network!);
});

test("취소하면 요청을 중단하고 이전 지도에 머문다", async ({ page }) => {
  await holdNetworkResponse(page);
  await page.goto("/#/os/C2-04");
  await chooseTopic(page, "network");
  await expect(page.locator("html")).toHaveAttribute("data-held", "true");
  await expect(page).toHaveURL(/#\/os\/C2-04$/);
  await page.locator("#load-cancel").click();
  await releaseAfterAbort(page);
  await expect(page.locator("#load-pending")).toBeHidden();
  await expect(page.locator("#load-error")).toBeHidden();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
  await expect(page).toHaveURL(/#\/os\/C2-04$/);
});

test("처음 불러오는 도중 주소를 바꾸면 늦은 첫 응답이 새 지도를 덮지 않는다", async ({ page }) => {
  await holdNetworkResponse(page);
  await page.goto("/#/network/C1-01");
  await expect(page.locator("html")).toHaveAttribute("data-held", "true");
  await page.evaluate(() => { location.hash = "#/os/C2-04"; });
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
  await releaseAfterAbort(page);
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.os!);
  await expect(page).toHaveURL(/#\/os\/C2-04$/);
});

test("미완료였던 첫 주소로 뒤로 갔다가 취소하면 앞으로 복귀하며 첫 주소도 보존한다", async ({ page }) => {
  await holdNetworkResponse(page);
  await page.goto("/#/network/C2-05");
  await expect(page.locator("html")).toHaveAttribute("data-held", "true");
  await page.evaluate(() => { location.hash = "#/os/C2-04"; });
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
  await page.goBack();
  await expect(page.locator("html")).toHaveAttribute("data-held-count", "2");
  await page.locator("#load-cancel").click();
  await expect(page).toHaveURL(/#\/os\/C2-04$/);
  await expect(page.locator("#load-pending")).toBeHidden();
  await page.goBack();
  await expect(page.locator("html")).toHaveAttribute("data-held-count", "3");
  await releaseAfterAbort(page);
  await expect(page).toHaveURL(/#\/network\/C2-05$/);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-05");
});

for (const choice of ["os", "k8s"]) {
  test(`전환 중 ${choice} 주제를 선택하면 늦은 이전 응답을 무시한다`, async ({ page }) => {
    await holdNetworkResponse(page);
    await page.goto("/#/k8s/C2-01");
    await chooseTopic(page, "network");
    await expect(page.locator("html")).toHaveAttribute("data-held", "true");
    await selectTopic(page, choice);
    await releaseAfterAbort(page);
    await expect(page.locator("#load-pending")).toBeHidden();
    await expect(page).toHaveURL(choice === "os" ? /#\/os\/C1-01$/ : /#\/k8s\/C2-01$/);
    await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL[choice]!);
    await expect(page.locator("#load-error")).toBeHidden();
  });
}

test("뒤로 가면 진행 중인 요청을 취소하고 직전 지도를 복원한다", async ({ page }) => {
  await holdNetworkResponse(page);
  await page.goto("/#/os/C2-04");
  await selectTopic(page, "k8s");
  await chooseTopic(page, "network");
  await expect(page.locator("html")).toHaveAttribute("data-held", "true");
  await page.goBack();
  await releaseAfterAbort(page);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
  await expect(page).toHaveURL(/#\/os\/C2-04$/);
});

test("주소를 바꿔 주제를 불러오는 중에 뒤로 가면 원래 선택과 주소를 유지한다", async ({ page }) => {
  await holdNetworkResponse(page);
  await page.goto("/#/os/C2-04/node/page_table");
  const selected = page.locator('#world .node.lit[data-id="page_table"]');
  await expect(selected).toBeVisible();
  await page.evaluate(() => { location.hash = "#/network/C2-05"; });
  await expect(page.locator("html")).toHaveAttribute("data-held", "true");
  await expect(page).toHaveURL(/#\/os\/C2-04\/node\/page_table$/);
  await page.goBack();
  await releaseAfterAbort(page);
  await expect(selected).toBeVisible();
  await expect(page.locator("#load-pending")).toBeHidden();
  await expect(page).toHaveURL(/#\/os\/C2-04\/node\/page_table$/);
});

test("포털 이동이 실패해도 책의 현재 절과 지도 연동을 유지한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const section = "#/k8s/book/ch6-worker-runtime/sec-c3-06";
  await page.goto(`/${section}`);
  await page.route("**/topics/os.json", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.locator('#world .portal-badge[data-node-id="wk_cgroup"]').click();
  await expect(page.locator("#load-error")).toBeVisible();
  await expect(page.locator("#book-pane")).toBeVisible();
  await expect(page.locator("#return-to-book")).toBeHidden();
  expect(new URL(page.url()).hash).toBe(section);
  await page.locator("#load-error-retry").click();
  await expect(page).toHaveURL(/#\/os\/C3-06$/);
  await expect(page.locator("#book-pane")).toBeHidden();
  await page.goBack();
  await expect(page.locator("#book-pane")).toBeVisible();
  expect(new URL(page.url()).hash).toBe(section);
});

test("책 주소로 직접 이동하다 실패하면 기존 주소를 복원하고 같은 절로 재시도한다", async ({ page }) => {
  await page.goto("/#/k8s/C2-01");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-01");
  await page.route("**/topics/os.json", (route) => route.fulfill({ status: 404 }), { times: 1 });
  await page.evaluate(() => { location.hash = "#/os/book/ch4-virtual-memory/sec-os-c2-04"; });
  await expect(page.locator("#load-error")).toBeVisible();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await page.locator("#load-error-retry").click();
  await expect(page.locator("#book-pane")).toBeVisible();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
  await expect(page).toHaveURL(/#\/os\/book\/ch4-virtual-memory\/sec-os-c2-04$/);
  await page.goBack();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-01");
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
});

test("크기가 같은 이전 버전의 응답을 거부하고 새 응답으로 재시도한다", async ({ page }) => {
  await page.goto("/#/k8s/C2-01");
  await page.route("**/topics/os.json", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace("Linux", "LINUX");
    await route.fulfill({ response, body });
  }, { times: 1 });
  await chooseTopic(page, "os");
  await expect(page.locator("#load-error")).toBeVisible();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-01");
  await page.locator("#load-error-retry").click();
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(LABEL.os!);
});

test("해시가 일치해도 JSON이 깨졌다면 기존 지도를 유지하고 오류를 닫을 수 있다", async ({ page }) => {
  const malformed = '{"topic":';
  await page.route("**/", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const body = html.replace(/(<script[^>]*id="atlas-manifest"[^>]*>)([^<]+)/, (_, tag, json) => {
      const manifest: Manifest = JSON.parse(json);
      const asset = manifest.topics.os!;
      asset.hash = createHash("sha256").update(malformed).digest("hex").slice(0, 16);
      asset.bytes = Buffer.byteLength(malformed);
      return tag + JSON.stringify(manifest);
    });
    await route.fulfill({ response, body });
  });
  await page.route("**/topics/os.json", (route) => route.fulfill({ body: malformed, contentType: "application/json" }));
  await page.goto("/#/k8s/C2-01");
  await chooseTopic(page, "os");
  await expect(page.locator("#load-error")).toBeVisible();
  await page.locator("#load-error-cancel").click();
  await expect(page.locator("#load-error")).toBeHidden();
  await expect(page).toHaveURL(/#\/k8s\/C2-01$/);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-01");
});

test("잘못된 지도나 선택 주소를 실제로 표시한 지도 주소로 정정한다", async ({ page }) => {
  await page.goto("/#/os/C2-99");
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  await expect(page).toHaveURL(/#\/os\/C1-01$/);
  await page.evaluate(() => { location.hash = "#/os/C2-04/node/unknown"; });
  await expect(page).toHaveURL(/#\/os\/C2-04$/);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-04");
});

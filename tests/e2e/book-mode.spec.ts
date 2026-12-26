import { expect, test } from "@playwright/test";

test("책 읽기 모드에서 절을 스크롤하면 좌측 지도가 자동 전환되고 자유 탐색 후 본문 복귀가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#book-pane")).toBeVisible();

  const secondSection = page.locator("#book-pane section.book-sec").nth(1);
  const expectedMap = await secondSection.getAttribute("data-map");
  expect(expectedMap).toBeTruthy();

  await secondSection.scrollIntoViewIfNeeded();
  await page.waitForTimeout(450);
  expect(page.url()).toContain(`/${expectedMap}`);

  // 자유 탐색(하위 지도 드릴)으로 이동하면 본문 복귀 알약 버튼이 나타난다.
  const drillable = page.locator("#world svg g.node:has(circle.drill)").first();
  await expect(drillable).toBeVisible();
  await drillable.dblclick();
  const returnBtn = page.locator("#return-to-book");
  await expect(returnBtn).toBeVisible();
  await expect(returnBtn).toContainText("본문 복귀");

  // 본문 복귀 클릭 시 저장된 절의 지도로 돌아가고 버튼이 숨겨진다.
  await returnBtn.click();
  await expect(returnBtn).toBeHidden();
  await expect.poll(() => page.url()).toContain(`/${expectedMap}`);
});

test("책 읽기 모드의 모바일 화면(390x844)에서 본문이 바로 열리고 가로 넘침이 없다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#book-pane")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("책 읽기 딥링크가 Service 라벨 불일치 사례(C2-06)로 직접 열린다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/book/ch4-service-debug/sec-c2-06-02");
  await expect(page.locator("#book-pane")).toBeVisible();
  await expect(page.locator("#casebar .status-strip")).toContainText("Endpoints 0");
  await expect(page.locator("#world g.fault-badge")).toHaveCount(2);
  expect(page.url()).toContain("/C2-06");
});

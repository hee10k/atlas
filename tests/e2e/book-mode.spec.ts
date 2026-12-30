import { expect, test } from "@playwright/test";

test("책 읽기 모드에서 절 이동·노드 도감·전체 펼치기·이전/다음 절·본문 복귀가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C1-01");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#book-pane")).toBeVisible();
  await expect(page.locator("#book-pane .book-progress-text")).toContainText("1 /");

  // 1. 노드 도감 카드 클릭 -> 5단 상세 펼침 + 왼쪽 지도 노드 포커스
  const firstNodeCard = page.locator("#book-pane section.book-sec").first().locator("details.book-item-card").first();
  await expect(firstNodeCard).toBeVisible();
  await firstNodeCard.locator("summary").click();
  await expect(firstNodeCard).toHaveAttribute("open", "");
  await expect(firstNodeCard.locator(".explain-card.analogy")).toBeVisible();

  // 2. 전체 상세 펼치기 토글
  const expandAll = page.locator('#book-pane button[data-book-expand-all="true"]');
  await expandAll.click();
  await expect(expandAll).toHaveAttribute("aria-pressed", "true");
  await expandAll.click();
  await expect(expandAll).toHaveAttribute("aria-pressed", "false");

  // 3. 다음 절 버튼으로 두 번째 절 이동 -> 왼쪽 지도 자동 전환 + 딥링크 유지
  const secondSection = page.locator("#book-pane section.book-sec").nth(1);
  const expectedMap = await secondSection.getAttribute("data-map");
  const expectedChapter = await secondSection.getAttribute("data-chapter");
  const expectedSection = await secondSection.getAttribute("data-section");
  expect(expectedMap).toBeTruthy();

  await page.locator("#book-pane section.book-sec").first().locator(".book-nav-btn.next").click();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", expectedMap!);
  expect(page.url()).toContain(`#/k8s/book/${expectedChapter}/${expectedSection}`);

  // 4. 새로고침해도 책 읽기 모드와 같은 절·지도가 복원된다.
  await page.reload();
  await expect(page.locator("#book-pane")).toBeVisible();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", expectedMap!);
  await expect(
    page.locator(`#book-pane section.book-sec[data-chapter="${expectedChapter}"][data-section="${expectedSection}"]`),
  ).toHaveAttribute("data-active", "true");

  // 5. 자유 탐색(하위 지도 드릴)으로 이동하면 본문 복귀 알약 버튼이 나타난다.
  const drillable = page.locator("#world svg g.drill-badge").first();
  await expect(drillable).toBeVisible();
  await drillable.click();
  const returnBtn = page.locator("#return-to-book");
  await expect(returnBtn).toBeVisible();
  await expect(returnBtn).toContainText("본문 복귀");

  // 6. 본문 복귀 클릭 시 저장된 절의 지도와 딥링크 주소로 돌아가고 버튼이 숨겨진다.
  await returnBtn.click();
  await expect(returnBtn).toBeHidden();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", expectedMap!);
  expect(page.url()).toContain(`#/k8s/book/${expectedChapter}/${expectedSection}`);
});

test("C2-06 지도에서 책 읽기 모드로 들어가면 C1-01로 튀지 않고 C2-06 절에 머문다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C2-06");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#book-pane")).toBeVisible();
  await page.waitForTimeout(550);
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-06");
  await expect(page.locator('#book-pane section.book-sec[data-section="sec-c2-06-01"]')).toHaveAttribute("data-active", "true");
});

test("책 읽기 모드에서 4개 뷰포트 모두 가로 넘침이 없고 모바일(390x844)에서 본문이 바로 열린다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(page.locator("#book-pane")).toBeVisible();

  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
    { width: 320, height: 640 },
  ]) {
    await page.setViewportSize(vp);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, `book mode horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
  }
});

test("책 읽기 딥링크가 Service selector 불일치 사례(C2-06)로 직접 열리고 주소를 유지한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/book/ch4-service-debug/sec-c2-06-02");
  await expect(page.locator("#book-pane")).toBeVisible();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-06");
  await expect(page.locator("#casebar .status-strip")).toContainText("주소 0개");
  await expect(page.locator("#world g.fault-badge")).toHaveCount(2);
  expect(page.url()).toContain("#/k8s/book/ch4-service-debug/sec-c2-06-02");
});

test("책 읽기 모드 교육학 기능: 장 선행 조직자, 예측 질문, 반복 노드 참조 칩, 숙달도 체크 및 복습 필터가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C1-01");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#book-pane")).toBeVisible();

  await expect(page.locator("#book-pane .book-organizer").first()).toBeVisible();
  await expect(page.locator("#book-pane .book-predict").first()).toBeVisible();
  await expect(page.locator("#book-pane .book-ref-chip").first()).toBeVisible();

  const firstSec = page.locator("#book-pane section.book-sec").first();
  const doneBtn = firstSec.locator(".book-mastery-btn").first();
  await doneBtn.click();
  await expect(doneBtn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#book-pane .book-mastery-text")).toContainText("1");

  const reviewFilter = page.locator('#book-pane button[data-book-review-filter="true"]');
  await reviewFilter.click();
  await expect(reviewFilter).toHaveAttribute("aria-pressed", "true");
  await reviewFilter.click();
  await expect(reviewFilter).toHaveAttribute("aria-pressed", "false");
});

test("네트워크 책 모드(Nand2Tetris 서사): 1장 쉬운 진입, 점진적 왼쪽 지도 조명, 절 단위 퀴즈가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/network/C1-01");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#book-pane")).toBeVisible();

  const sec1 = page.locator('#book-pane section.book-sec[data-section="sec-net-01-hello"]');
  await expect(sec1).toBeVisible();
  await expect(sec1.locator(".book-problem")).toBeVisible();
  await expect(sec1.locator(".book-terms")).toBeVisible();
  await expect(sec1.locator(".book-limit")).toBeVisible();
  const sec1Text = await sec1.innerText();
  expect(sec1Text).toContain("IP 주소");
  expect(sec1Text).toContain("포트 번호");
  expect(sec1Text).not.toContain("BGP");
  expect(sec1Text).not.toContain("NAT");

  // 왼쪽 C1-01 지도에서 browser_client, backend_service만 강조되고 network_fabric, edge_gateway는 흐려진다.
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  await expect(page.locator('#world .node[data-id="browser_client"]')).toHaveClass(/ev-active/);
  await expect(page.locator('#world .node[data-id="backend_service"]')).toHaveClass(/ev-active/);
  await expect(page.locator('#world .node[data-id="network_fabric"]')).toHaveClass(/ev-dim/);
  await expect(page.locator('#world .node[data-id="edge_gateway"]')).toHaveClass(/ev-dim/);

  // 절 단위 퀴즈 확인 (중복 접두어 없음)
  await sec1.locator(".book-quiz .quiz-choice").nth(1).click();
  const fb = await sec1.locator(".book-quiz .quiz-feedback").innerText();
  expect(fb).toContain("정답입니다.");
  expect(fb).not.toMatch(/정답입니다\.\s*정답/);

  // 다음 절(sec-net-02-packets) 이동 시 같은 C1-01 지도 위에서 network_fabric이 새로 켜진다.
  await sec1.locator(".book-nav-btn.next").click();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  await expect(page.locator('#world .node[data-id="network_fabric"]')).toHaveClass(/ev-active/);
  await expect(page.locator('#world .node[data-id="edge_gateway"]')).toHaveClass(/ev-dim/);
});

test("운영체제 책 모드(Nand2Tetris 서사): 1장 쉬운 진입, 점진적 왼쪽 지도 조명, 절 단위 퀴즈가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/os/C1-01");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#book-pane")).toBeVisible();

  const sec1 = page.locator('#book-pane section.book-sec[data-section="sec-os-01-alone"]');
  await expect(sec1).toBeVisible();
  await expect(sec1.locator(".book-problem")).toBeVisible();
  await expect(sec1.locator(".book-terms")).toBeVisible();
  await expect(sec1.locator(".book-limit")).toBeVisible();
  const sec1Text = await sec1.innerText();
  expect(sec1Text).toContain("하드웨어");
  for (const term of ["Ring 3", "Ring 0", "MMU", "glibc", "syscall", "futex", "epoll", "cgroup"]) {
    expect(sec1Text, `OS Ch1 Sec1 should not leak ${term}`).not.toContain(term);
  }

  // 왼쪽 C1-01 지도에서 user_app, hw_baremetal만 강조되고 libc_abi, linux_kernel은 흐려진다.
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  await expect(page.locator('#world .node[data-id="user_app"]')).toHaveClass(/ev-active/);
  await expect(page.locator('#world .node[data-id="hw_baremetal"]')).toHaveClass(/ev-active/);
  await expect(page.locator('#world .node[data-id="libc_abi"]')).toHaveClass(/ev-dim/);
  await expect(page.locator('#world .node[data-id="linux_kernel"]')).toHaveClass(/ev-dim/);

  // 절 단위 퀴즈 확인 (중복 접두어 없음)
  await sec1.locator(".book-quiz .quiz-choice").nth(1).click();
  const fb = await sec1.locator(".book-quiz .quiz-feedback").innerText();
  expect(fb).toContain("정답입니다.");
  expect(fb).not.toMatch(/정답입니다\.\s*정답/);

  // 다음 절(sec-os-02-kernel-gate) 이동 시 같은 C1-01 지도 위에서 libc_abi, linux_kernel이 새로 켜진다.
  await sec1.locator(".book-nav-btn.next").click();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  await expect(page.locator('#world .node[data-id="libc_abi"]')).toHaveClass(/ev-active/);
  await expect(page.locator('#world .node[data-id="linux_kernel"]')).toHaveClass(/ev-active/);
});

test("Kubernetes 책 모드(Nand2Tetris 서사): 1장 쉬운 진입, 점진적 왼쪽 지도 조명, 절 단위 퀴즈가 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/C1-01");
  await page.locator("#mode-switch button[data-mode='book']").click();
  await expect(page.locator("#book-pane")).toBeVisible();

  const sec1 = page.locator('#book-pane section.book-sec[data-section="sec-k8s-01-why-cluster"]');
  await expect(sec1).toBeVisible();
  await expect(sec1.locator(".book-problem")).toBeVisible();
  await expect(sec1.locator(".book-terms")).toBeVisible();
  await expect(sec1.locator(".book-limit")).toBeVisible();
  const sec1Text = await sec1.innerText();
  expect(sec1Text).toContain("클러스터");
  for (const term of ["kubectl", "GitOps", "etcd", "Ingress", "kubelet", "Pod", "ReplicaSet", "RBAC", "Helm"]) {
    expect(sec1Text, `K8s Ch1 Sec1 should not leak ${term}`).not.toContain(term);
  }

  // 왼쪽 C1-01 지도에서 user, cluster만 강조되고 operator, registry는 흐려진다.
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  await expect(page.locator('#world .node[data-id="user"]')).toHaveClass(/ev-active/);
  await expect(page.locator('#world .node[data-id="cluster"]')).toHaveClass(/ev-active/);
  await expect(page.locator('#world .node[data-id="operator"]')).toHaveClass(/ev-dim/);
  await expect(page.locator('#world .node[data-id="registry"]')).toHaveClass(/ev-dim/);

  // 절 단위 퀴즈 확인 (중복 접두어 없음)
  await sec1.locator(".book-quiz .quiz-choice").nth(1).click();
  const fb = await sec1.locator(".book-quiz .quiz-feedback").innerText();
  expect(fb).toContain("정답입니다.");
  expect(fb).not.toMatch(/정답입니다\.\s*정답/);

  // 다음 절(sec-k8s-02-declarative) 이동 시 같은 C1-01 지도 위에서 operator, registry가 새로 켜진다.
  await sec1.locator(".book-nav-btn.next").click();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C1-01");
  await expect(page.locator('#world .node[data-id="operator"]')).toHaveClass(/ev-active/);
  await expect(page.locator('#world .node[data-id="registry"]')).toHaveClass(/ev-active/);
});

test("신규 K8s Gateway API 절 딥링크가 C2-10 지도와 서사 카드를 오류 없이 연다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  await page.goto("/#/k8s/book/ch4-service-debug/sec-c2-10");
  await expect(page.locator("#book-pane")).toBeVisible();
  await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", "C2-10");
  const sec = page.locator('#book-pane section.book-sec[data-section="sec-c2-10"]');
  await expect(sec).toBeVisible();
  await expect(sec.locator(".book-problem")).toBeVisible();
  await expect(sec.locator(".book-terms")).toBeVisible();
  await expect(sec.locator(".book-limit")).toBeVisible();
  expect(errors).toEqual([]);
});

test("신규 Network QUIC 절과 OS 프로세스 수명주기 절 딥링크가 오류 없이 열린다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  for (const [url, mapId, secId] of [
    ["/#/network/book/ch4-reliable-tcp/sec-net-c4-03", "C4-03", "sec-net-c4-03"],
    ["/#/os/book/ch2-process-sched/sec-os-c2-07", "C2-07", "sec-os-c2-07"],
  ] as const) {
    await page.goto(url);
    await expect(page.locator("#book-pane")).toBeVisible();
    await expect(page.locator("#canvas")).toHaveAttribute("data-map-id", mapId);
    const sec = page.locator(`#book-pane section.book-sec[data-section="${secId}"]`);
    await expect(sec).toBeVisible();
    await expect(sec.locator(".book-problem")).toBeVisible();
    await expect(sec.locator(".book-terms")).toBeVisible();
    await expect(sec.locator(".book-limit")).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("모바일 책 읽기 모드 3단 시트 높이 전환과 첫 절 문제 문장·지도 가시성", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/k8s/book/ch1-context/sec-k8s-01-why-cluster");
  const sidebar = page.locator("#sidebar");
  await expect(sidebar).toBeVisible();
  await expect(sidebar).toHaveAttribute("data-sheet-size", "half");

  const problem = page.locator('#book-pane section.book-sec[data-section="sec-k8s-01-why-cluster"] .book-problem');
  await expect(problem).toBeInViewport();

  const halfHeight = (await sidebar.boundingBox())!.height;
  await expect.poll(async () => {
    const sb = await sidebar.boundingBox();
    const nodes = await page.locator("#world .node rect.node-box").all();
    if (!sb || nodes.length === 0) return false;
    for (const n of nodes) {
      const box = await n.boundingBox();
      if (box && box.y + box.height <= sb.y + 12) return true;
    }
    return false;
  }).toBe(true);

  await page.locator('#mobile-sheet-size button[data-sheet-size="map"]').click();
  await expect(sidebar).toHaveAttribute("data-sheet-size", "map");
  await expect.poll(async () => (await sidebar.boundingBox())!.height).toBeLessThan(halfHeight - 60);

  await page.locator('#mobile-sheet-size button[data-sheet-size="read"]').click();
  await expect(sidebar).toHaveAttribute("data-sheet-size", "read");
  await expect.poll(async () => (await sidebar.boundingBox())!.height).toBeGreaterThan(halfHeight + 60);
});

test("현재 장만 토글이 비활성 장을 숨기고 다시 누르면 복원한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/book/ch1-context/sec-k8s-01-why-cluster");
  const btn = page.locator('#book-pane button[data-book-chapter-only="true"]');
  await expect(btn).toBeVisible();
  const totalChapters = await page.locator("#book-pane article.book-chapter").count();
  expect(totalChapters).toBeGreaterThan(1);

  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#book-pane article.book-chapter:not([hidden])")).toHaveCount(1);

  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#book-pane article.book-chapter:not([hidden])")).toHaveCount(totalChapters);
});

test("책 읽기 모드 깊이 렌즈(입문 비유 노출, 심화 deepDive 자동 펼침 및 deepNote 표시)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/k8s/book/ch1-context/sec-k8s-01-why-cluster");

  await page.locator('#depth-switch button[data-depth="beginner"]').click();
  const sec1 = page.locator('#book-pane section.book-sec[data-section="sec-k8s-01-why-cluster"]');
  await expect(sec1.locator(".explain-card.analogy").first()).toBeVisible();

  await page.goto("/#/k8s/book/ch4-service-debug/sec-c2-05");
  await page.locator('#depth-switch button[data-depth="expert"]').click();
  const sec5 = page.locator('#book-pane section.book-sec[data-section="sec-c2-05"]');
  await expect(sec5.locator(".book-deepdive")).toHaveAttribute("open", /.*/);
  await expect(page.locator("#book-pane .explain-card.deep").first()).toBeVisible();
});

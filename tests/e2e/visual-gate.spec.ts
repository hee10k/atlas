import { expect, test, type Page } from "@playwright/test";

const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "tablet-1024", width: 1024, height: 768 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "mobile-320", width: 320, height: 640 },
];

const GRAPH_MAPS = [
  "C1-01", "C2-01", "C2-02", "C2-03", "C2-04", "C2-05", "C2-06", "C2-07", "C2-08", "C2-09",
  "C3-01", "C3-02", "C3-03", "C3-04", "C3-05", "C3-06", "C3-07", "C3-08", "C3-09", "C3-10", "C3-11", "C3-12",
];

async function collectCollisions(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll("svg g.node rect.node-box")).map((el) => el.getBoundingClientRect());
    const labels = Array.from(document.querySelectorAll("svg rect.edge-pill")).map((el) => ({
      id: el.closest("g.edge")?.getAttribute("data-id") ?? "?",
      rect: el.getBoundingClientRect(),
    }));
    const hits: string[] = [];
    for (let i = 0; i < labels.length; i++) {
      const a = labels[i]!.rect;
      for (let j = i + 1; j < labels.length; j++) {
        const b = labels[j]!.rect;
        if (!(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1)) {
          hits.push(`label[${labels[i]!.id}]<->label[${labels[j]!.id}]`);
        }
      }
      for (let k = 0; k < nodes.length; k++) {
        const n = nodes[k]!;
        if (!(a.right <= n.left + 1 || n.right <= a.left + 1 || a.bottom <= n.top + 1 || n.bottom <= a.top + 1)) {
          hits.push(`label[${labels[i]!.id}]<->node[${k}]`);
        }
      }
    }
    return hits;
  });
}

for (const vp of VIEWPORTS) {
  test(`시각 회귀 게이트 (${vp.name}): 대표 지도 가로 넘침 0건 및 라벨·노드 겹침 0건`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    for (const mapId of ["C1-01", "C2-01", "C2-04", "C3-07"]) {
      await page.goto(`/#/k8s/${mapId}`);
      await expect(page.locator("#world svg g.node rect.node-box").first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `${mapId} 가로 넘침 (${vp.name})`).toBe(false);
      const collisions = await collectCollisions(page);
      expect(collisions, `${mapId} 충돌 (${vp.name})`).toEqual([]);
    }
    expect(errors).toEqual([]);
  });
}

test("전체 22개 K8s 그래프 지도에서 라벨·노드 겹침이 0건이다", async ({ page }) => {
  test.setTimeout(30_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  for (const mapId of GRAPH_MAPS) {
    await page.goto(`/#/k8s/${mapId}`);
    await expect(page.locator("#world svg g.node rect.node-box").first()).toBeVisible();
    const collisions = await collectCollisions(page);
    expect(collisions, `${mapId} 충돌`).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test("다크 모드, 라이브 모션 토글, prefers-reduced-motion, 그룹·포털·오류 배지가 정상 동작한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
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
        const topic = data.topics[0];
        const c1 = topic.maps.find((m: { id: string }) => m.id === "C1-01");
        c1.diagram.groups = [{ id: "g-ext", label: "클러스터 경계", tone: "blue" }];
        c1.diagram.nodes[2].group = "g-ext";
        c1.diagram.nodes[2].portal = "C3-01";
        topic.elements.nodes.user.roleLine = "요청을 클러스터로 전달하는 진입 역할 설명 텍스트";
        c1.evidence = [
          {
            id: "fault",
            label: "장애",
            summary: "엔드포인트 연결 오류",
            highlightNodes: ["user"],
            highlightEdges: ["user--cluster"],
            faultNodes: ["cluster"],
            faultBadges: { cluster: "단절" },
            terminal: "connection refused",
            nextCheck: "서비스 상태를 확인한다.",
          },
        ];
        return `<script type="application/json" id="atlas-data">${JSON.stringify(data)}</script>`;
      },
    );
    await route.fulfill({ response, body: patched });
  });

  await page.goto("/");
  await expect(page.locator("#world g.group-frame")).toHaveCount(1);
  await expect(page.locator("#world g.portal-badge")).toHaveCount(1);
  await expect(page.locator("#world text.role-line")).toHaveCount(1);
  await expect(page.locator("#world g.fault-badge")).toHaveCount(1);
  await expect(page.locator("#world g.fault-badge")).toContainText("단절");
  await expect(page.locator("#world g.node.ev-fault")).toHaveCount(1);
  await expect(page.locator("#world g.edge.ev-active")).toHaveCount(1);

  // prefers-reduced-motion: 초기에는 모션 비활성 & 토큰 0개
  await expect(page.locator("#motion-toggle")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#world .motion-layer .motion-token")).toHaveCount(0);

  // 사용자가 토글해 켜면 토큰이 생성되고 새로고침 후에도 유지된다.
  await page.locator("#motion-toggle").click();
  await expect(page.locator("#motion-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#world .motion-layer .motion-token")).toHaveCount(1);
  await expect(page.locator("#world .motion-layer")).toBeVisible();

  // drill(+)와 portal(↗) 배지가 같은 노드에 함께 있어도 겹치지 않는다.
  const badgeOverlap = await page.evaluate(() => {
    const drill = document.querySelector("#world g.node[data-id='cluster'] circle.drill")!.getBoundingClientRect();
    const portal = document.querySelector("#world g.node[data-id='cluster'] circle.portal")!.getBoundingClientRect();
    return !(drill.right <= portal.left || portal.right <= drill.left || drill.bottom <= portal.top || portal.bottom <= drill.top);
  });
  expect(badgeOverlap).toBe(false);

  // 역할 설명 텍스트가 노드 카드 안쪽 폭(좌우 여백 포함)에 머문다.
  const roleFits = await page.evaluate(() => {
    const box = document.querySelector("#world g.node[data-id='user'] rect.node-box")!.getBoundingClientRect();
    const role = document.querySelector("#world g.node[data-id='user'] text.role-line")!.getBoundingClientRect();
    return role.left >= box.left && role.right <= box.right;
  });
  expect(roleFits).toBe(true);

  await page.locator("#settings-open").click();
  await page.locator("#opt-dark").check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const collisionsDark = await collectCollisions(page);
  expect(collisionsDark).toEqual([]);

  await page.reload();
  await expect(page.locator("#motion-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#world .motion-layer .motion-token")).toHaveCount(1);

  // 포털 배지 클릭으로 대상 지도로 이동한다.
  await page.locator("#world g.portal-badge").click();
  await expect(page).toHaveURL(/#\/k8s\/C3-01$/);
});

test("양방향 선(a->b, b->a)은 곡선과 라벨이 분리되어 충돌이 0건이다", async ({ page }) => {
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
        const topic = data.topics[0];
        const c1 = topic.maps.find((m: { id: string }) => m.id === "C1-01");
        c1.diagram.edges.push({ from: "cluster", to: "user" });
        topic.elements.edges["cluster--user"] = {
          from: "cluster",
          to: "user",
          label: "응답",
          kind: "data",
          explanation: "클러스터가 사용자에게 응답을 돌려준다.",
        };
        return `<script type="application/json" id="atlas-data">${JSON.stringify(data)}</script>`;
      },
    );
    await route.fulfill({ response, body: patched });
  });

  await page.goto("/");
  await expect(page.locator("#world g.edge")).toHaveCount(4);
  const paths = await page.evaluate(() => {
    const forward = document.querySelector('#world g.edge[data-id="user--cluster"] path.edge-path')!.getAttribute("d");
    const reverse = document.querySelector('#world g.edge[data-id="cluster--user"] path.edge-path')!.getAttribute("d");
    return { forward, reverse };
  });
  expect(paths.forward).not.toEqual(paths.reverse);
  const collisions = await collectCollisions(page);
  expect(collisions).toEqual([]);
});

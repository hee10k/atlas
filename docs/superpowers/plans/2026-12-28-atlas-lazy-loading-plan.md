# Atlas 지연 로딩 전환 실행 계획

> **For agentic workers**: REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal**: 콘텐츠를 `index.html`에 모두 넣는 대신 주제별 JSON 파일로 분리해, 첫 화면에서는 첫 주제만 내려받도록 바꾼다.

**Architecture**: `npm run build`가 `dist/index.html`, `dist/topics/<id>.json`, 콘텐츠 해시가 든 `dist/manifest.json`을 만든다. 브라우저는 `src/loader.ts`를 통해 콘텐츠를 읽고, `src/app.ts`는 첫 주제를 읽은 뒤에만 지도를 그린다. 검색 인덱스는 이번 범위 밖이다. 오프라인 파일(`build:standalone`)도 이번 범위 밖이다.

**Tech Stack**: TypeScript, esbuild, Node 테스트 러너, Playwright

---

## 범위와 결정

통합 계획서 §6의 여섯 항목 중 이번 계획서는 다음 세 가지를 구현한다.

| §6 항목 | 이번 계획서 | 이유 |
|---|---|---|
| 웹 출력: `index.html`과 주제별 JSON, 해시 목록 | 구현 | 예산 문제를 푸는 데 필요하다 |
| 전환 상태: 늦은 응답 배제, 실패 안내, 재시도 | 구현 | 주제별 파일이 생기면 반드시 필요하다 |
| 기존 2MiB 검사를 교체 | 구현 | 기존 검사가 `atlas-data` 블록에 의존한다 |
| 오프라인 파일 `build:standalone` | 범위 밖 | 다른 계획서로 분리한다 |
| 250,000바이트 전송량 예산 | 범위 밖 | 오프라인 파일과 함께 다룬다 |
| CI 전환(Pages 아티팩트) | 범위 밖 | 오프라인 파일과 함께 다룬다 |

`build:standalone`이 없는 동안 `dist/index.html`은 계속 추적한다. CI의 `git diff --exit-code -- dist/index.html` 검사도 그대로 둔다.

## 파일 구조

| 파일 | 책임 |
|---|---|
| `scripts/build.ts`(수정) | 주제별 JSON과 `manifest.json`을 쓴다 |
| `scripts/manifest.ts`(신규) | 해시 계산, 목록 생성, 목록 검증 |
| `scripts/check-bundle.ts`(수정) | 웹 출력 전체를 검사한다 |
| `src/loader.ts`(신규) | 주제 번들을 불러오는 단일 경로 |
| `src/app.ts`(수정) | 동기 초기화를 비동기 로딩으로 바꾼다 |
| `template.html`(수정) | `atlas-data` 블록을 `atlas-manifest`로 바꾼다 |
| `tests/unit/loader.test.ts`(신규) | 로더의 성공·실패·취소 경로 |
| `tests/unit/bundle.test.ts`(수정) | 새 출력 형태 검사 |
| `tests/unit/embed.test.ts`(수정) | `escapeForScript` 대체 검사 |
| `tests/e2e/loading.spec.ts`(신규) | 주제 이동·실패·재시도·취소 |
| `tests/e2e/visual-gate.spec.ts`(수정) | `atlas-data` 의존 제거 |

## 검증 기준

- `dist/index.html`은 콘텐츠 없이 셸만 담고, 세 주제는 `dist/topics/<id>.json`에 각각 들어간다.
- 첫 주소의 주제만 자동으로 읽는다. 다른 두 주제는 사용자가 이동할 때 읽는다.
- 연속 두 번의 빌드에서 파일 목록과 내용 해시가 같다.
- 주제 파일 요청이 실패하면 빈 화면 대신 오류와 재시도 버튼을 보인다.
- 늦게 도착한 응답은 화면을 바꾸지 않는다.
- 로컬 서버에서 주제 이동, 책·지도 직행, 검색이 기존과 같이 동작한다.
## Task 1: 주제별 JSON과 해시 목록을 만든다

**Files:**
- Create: `scripts/manifest.ts`
- Modify: `scripts/build.ts`, `scripts/check-bundle.ts`, `template.html`
- Test: `tests/unit/bundle.test.ts`

- [ ] **Step 1: `scripts/manifest.ts`를 작성한다**

```ts
import { createHash } from "node:crypto";

/** 내용 해시. 처음 16자만 쓴다. */
export function contentHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

export interface TopicFile {
  id: string;
  json: string;
}

export interface Manifest {
  version: string;
  topics: Record<string, { file: string; hash: string; bytes: number }>;
}

/** 주제 파일 목록을 만든다. */
export function buildManifest(indexHtml: string, topics: TopicFile[]): Manifest {
  const parts = [indexHtml, ...topics.map((t) => t.json)];
  return {
    version: contentHash(parts.join("\n")),
    topics: Object.fromEntries(
      topics.map((t) => [
        t.id,
        { file: `topics/${t.id}.json`, hash: contentHash(t.json), bytes: Buffer.byteLength(t.json, "utf8") },
      ]),
    ),
  };
}

/** 목록 형식을 검사한다. 비어 있으면 유효하다. */
export function verifyManifest(manifest: unknown): string[] {
  const errors: string[] = [];
  const m = manifest as Partial<Manifest> | null;
  if (!m || !/^[0-9a-f]{16}$/.test(m.version ?? "")) errors.push("version");
  for (const [id, t] of Object.entries(m?.topics ?? {})) {
    if (!/^[a-z0-9_-]+$/.test(id)) errors.push(`id ${id}`);
    if (t.file !== `topics/${id}.json`) errors.push(`file ${id}`);
    if (!/^[0-9a-f]{16}$/.test(t.hash ?? "")) errors.push(`hash ${id}`);
  }
  return errors;
}
```

- [ ] **Step 2: `scripts/build.ts`의 `buildSite` 반환값을 바꾼다**

기존 `export async function buildSite(root: string): Promise<string> {` 부터 함수 끝 `}` 까지를 다음으로 바꾼다. `sortTopics`, `validateCrossTopicPortals`, `bundleApp`은 그대로 둔다.

```ts
export interface SiteOutput {
  indexHtml: string;
  topicFiles: TopicFile[];
  manifest: Manifest;
}

export async function buildSite(root: string): Promise<SiteOutput> {
  const topicsDir = join(root, "content", "topics");
  const rawNames = (await readdir(topicsDir, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const names = sortTopics(rawNames);
  if (names.length === 0) throw new Error("주제가 없다: content/topics/ 아래에 주제 폴더가 있어야 한다");

  const topics = names.map((name) => readTopic(resolve(topicsDir, name)));
  validateCrossTopicPortals(topics);
  const bundle = await bundleApp(root);
  const topicFiles: TopicFile[] = topics.map((t) => ({ id: t.topic.id, json: escapeForScript(t) }));

  const template = readFileSync(join(root, "template.html"), "utf8");
  const css = readFileSync(join(root, "src", "style.css"), "utf8");
  const fill = (s: string): (() => string) => () => s;
  const indexHtml = template.replace("/*STYLE*/", fill(css)).replace("/*APP*/", fill(bundle));

  return { indexHtml, topicFiles, manifest: buildManifest(indexHtml, topicFiles) };
}
```

파일 위쪽 import에 `buildManifest`, `Manifest`, `TopicFile`을 추가한다.

```ts
import { buildManifest, type Manifest, type TopicFile } from "./manifest.ts";
```

`AtlasData` 타입 import는 더 쓰지 않으므로 지운다. `TopicBundle` import는 남는다.

- [ ] **Step 3: `build.ts`의 실행부에서 파일을 쓴다**

파일 끝의 `if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {` 블록을 다음으로 바꾼다.

```ts
if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const out = await buildSite(process.cwd());
  mkdirSync("dist", { recursive: true });
  mkdirSync("dist/topics", { recursive: true });
  writeFileSync(join("dist", "index.html"), out.indexHtml);
  for (const t of out.topicFiles) writeFileSync(join("dist", "topics", `${t.id}.json`), t.json);
  writeFileSync(join("dist", "manifest.json"), JSON.stringify(out.manifest, null, 2) + "\n");
  const total = out.topicFiles.reduce((n, t) => n + Buffer.byteLength(t.json, "utf8"), 0);
  console.log(
    `dist/index.html ${(out.indexHtml.length / 1024).toFixed(0)}KB + topics ${(total / 1024).toFixed(0)}KB (${out.topicFiles.length}개)`,
  );
}
```

- [ ] **Step 4: `template.html`의 데이터 블록을 목록으로 바꾼다**

```html
<script type="application/json" id="atlas-manifest">/*MANIFEST*/</script>
```

`/*DATA*/` 치환은 `build.ts`에서 이미 지웠다. 이 시점에서 `index.html`에는 콘텐츠가 들어 있지 않다. 앱은 Task 3까지 데이터를 읽지 못하므로, Task 1과 Task 2 사이에서 사이트는 동작하지 않는다. 이 중간 상태를 피하려면 Task 1부터 Task 3까지를 한 브랜치에서 이어서 커밋하고, Task 3 뒤에 `npm run check`를 실행한다.

- [ ] **Step 5: `scripts/check-bundle.ts`가 새 출력 형태를 다루도록 바꾼다**

`index.html`에는 이제 `atlas-data` 블록이 없다. `verifyBundle`은 셸 HTML만 검사하고, 엠대시 검사는 주제 JSON에서 한다. 다음 함수들을 바꾼다.

```ts
export function verifyShell(html: string, budgetBytes = BUNDLE_BUDGET_BYTES): { bytes: number; externalRefs: number } {
  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes > budgetBytes) {
    throw new Error(
      `번들 크기 초과: ${bytes} bytes (${(bytes / 1024).toFixed(1)}KB > ${(budgetBytes / 1024).toFixed(0)}KB)`,
    );
  }
  const externalRefs = findExternalRefs(html);
  if (externalRefs.length > 0) {
    throw new Error(`외부 리소스 참조가 남아 있다 (${externalRefs.length}건): ${externalRefs.join(", ")}`);
  }
  if (!html.includes('id="atlas-manifest"')) throw new Error("번들에 atlas-manifest 블록이 없다");
  return { bytes, externalRefs: 0 };
}

export function verifyTopicJson(json: string): { emDashes: number } {
  JSON.parse(json);
  return { emDashes: (json.match(/—/g) ?? []).length };
}
```

`ATLAS_DATA_RE`와 `extractAtlasDataJson`은 지운다. `verifyBundle`, `BundleStats`도 더 쓰지 않으므로 지운다. `checkBundle`은 다음이 된다.

```ts
export async function checkBundle(root: string, options: { checkDisk?: boolean } = {}): Promise<BundleStats> {
  const a = await buildSite(root);
  const b = await buildSite(root);
  if (a.indexHtml !== b.indexHtml || JSON.stringify(a.manifest) !== JSON.stringify(b.manifest)) {
    throw new Error("빌드 재현성 실패: 연속 두 번의 buildSite() 결과가 바이트 단위로 다르다");
  }
  const manifestErrors = verifyManifest(a.manifest);
  if (manifestErrors.length > 0) throw new Error(`manifest 형식 오류: ${manifestErrors.join(", ")}`);

  const shell = verifyShell(a.indexHtml);
  const emDashes = a.topicFiles.reduce((n, t) => n + verifyTopicJson(t.json).emDashes, 0);
  if (emDashes > 0) throw new Error(`주제 JSON에 엠대시(—)가 ${emDashes}건 남아 있다`);

  if (options.checkDisk) {
    const distPath = join(root, "dist", "index.html");
    if (!existsSync(distPath)) throw new Error(`dist/index.html 파일이 없다: ${distPath}`);
    if (!readFileSync(distPath).equals(Buffer.from(a.indexHtml, "utf8"))) {
      throw new Error("dist/index.html이 최신 buildSite() 결과와 바이트 단위로 일치하지 않는다");
    }
    for (const t of a.topicFiles) {
      const topicPath = join(root, "dist", "topics", `${t.id}.json`);
      if (!existsSync(topicPath)) throw new Error(`dist/topics/${t.id}.json 파일이 없다`);
      if (readFileSync(topicPath, "utf8") !== t.json) throw new Error(`dist/topics/${t.id}.json이 최신 빌드 결과와 다르다`);
    }
    const manifestPath = join(root, "dist", "manifest.json");
    if (readFileSync(manifestPath, "utf8") !== JSON.stringify(a.manifest, null, 2) + "\n") {
      throw new Error("dist/manifest.json이 최신 빌드 결과와 다르다");
    }
  }

  return { bytes: shell.bytes, externalRefs: 0, emDashes, topicIds: Object.keys(a.manifest.topics) };
}
```

`BundleStats` 인터페이스는 그대로 둔다. 파일 위쪽에 `import { verifyManifest } from "./manifest.ts";`를 추가한다.

파일 끝의 `if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {` 블록은 그대로 둔다. `resolve`, `fileURLToPath`, `BUNDLE_BUDGET_BYTES` import와 선언도 그대로 둔다.

이 변경으로 `index.html`은 셸만 담는다. 로컬 실행에서 211KB였다. 주제 JSON 세 개는 `dist/topics/`에 있으며 합계 1,788KB다.

- [ ] **Step 6: `tests/unit/bundle.test.ts`의 빌드 호출을 바꾼다**

테스트가 `buildSite` 결과를 문자열로 쓰는 곳을 모두 `.indexHtml`로 바꾼다. 주제 JSON이 필요한 곳은 `topicFiles`에서 찾아 쓴다.

- [ ] **Step 7: `npx tsc --noEmit`로 타입을 확인한다**

Run: `npx tsc --noEmit`
Expected: 오류 없음

- [ ] **Step 8: `npm run build`로 파일이 생기는지 확인한다**

Run: `npm run build 2>&1 | tail -3; ls dist dist/topics`
Expected: `index.html`, `manifest.json`, `topics/k8s.json`, `topics/network.json`, `topics/os.json`

- [ ] **Step 9: `npm run check:bundle`을 실행한다**

Run: `npm run check:bundle`
Expected: `Bundle OK: ...KB / 2048KB budget, deterministic, 0 external refs, 0 em-dashes`

- [ ] **Step 10: 커밋한다**

`chore(build): 주제별 JSON과 해시 목록을 출력한다`


## Task 2: 주제 번들을 불러오는 로더를 만든다

**Files:**
- Create: `src/loader.ts`
- Test: `tests/unit/loader.test.ts`

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTopicLoader, LoadError, type Manifest } from "../../src/loader.ts";

const manifest: Manifest = {
  version: "0123456789abcdef",
  topics: { k8s: { file: "topics/k8s.json", hash: "fedcba9876543210", bytes: 10 } },
};

type Handler = (url: string, init: RequestInit) => Promise<Response>;

function fakeFetch(handler: Handler): typeof fetch {
  return ((input: string | URL, init?: RequestInit) => handler(String(input), init ?? {})) as typeof fetch;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

test("주제를 읽으면 캐시하고 두 번째 호출은 요청하지 않는다", async () => {
  const urls: string[] = [];
  const loader = createTopicLoader({
    manifest,
    base: "https://example.test/atlas/",
    fetchImpl: fakeFetch(async (url) => {
      urls.push(url);
      return jsonResponse({ topic: { id: "k8s" } });
    }),
  });
  const a = await loader.load("k8s");
  const b = await loader.load("k8s");
  assert.deepEqual(a, { topic: { id: "k8s" } });
  assert.strictEqual(a, b);
  assert.deepEqual(urls, ["https://example.test/atlas/topics/k8s.json"]);
});

test("목록에 없는 주제는 unknown 오류다", async () => {
  const loader = createTopicLoader({ manifest, base: "https://example.test/", fetchImpl: fakeFetch(async () => jsonResponse({})) });
  await assert.rejects(loader.load("nope"), (e: unknown) => e instanceof LoadError && e.kind === "unknown");
});

test("HTTP 오류는 http, 네트워크 오류는 network, JSON 오류는 parse다", async () => {
  const http = createTopicLoader({ manifest, base: "https://example.test/", fetchImpl: fakeFetch(async () => new Response("", { status: 404 })) });
  await assert.rejects(http.load("k8s"), (e: unknown) => e instanceof LoadError && e.kind === "http");

  const network = createTopicLoader({ manifest, base: "https://example.test/", fetchImpl: fakeFetch(async () => { throw new TypeError("boom"); }) });
  await assert.rejects(network.load("k8s"), (e: unknown) => e instanceof LoadError && e.kind === "network");

  const parse = createTopicLoader({ manifest, base: "https://example.test/", fetchImpl: fakeFetch(async () => new Response("{", { status: 200 })) });
  await assert.rejects(parse.load("k8s"), (e: unknown) => e instanceof LoadError && e.kind === "parse");
});

test("취소된 요청은 aborted다", async () => {
  const ac = new AbortController();
  ac.abort();
  const loader = createTopicLoader({
    manifest,
    base: "https://example.test/",
    fetchImpl: fakeFetch(async () => jsonResponse({})),
  });
  // 실제 fetch는 취소된 신호를 받으면 요청을 보내지 않고 거부한다. 가짜 fetch도 같은 동작을 흉내 낸다.
  const aborted = createTopicLoader({
    manifest,
    base: "https://example.test/",
    fetchImpl: fakeFetch(async (_url, init) => {
      if (init.signal?.aborted) throw new DOMException("aborted", "AbortError");
      return jsonResponse({});
    }),
  });
  await assert.rejects(aborted.load("k8s", ac.signal), (e: unknown) => e instanceof LoadError && e.kind === "aborted");
});
```

- [ ] **Step 2: 테스트가 실패하는지 확인한다**

Run: `node --test tests/unit/loader.test.ts`
Expected: FAIL. `Cannot find module '../../src/loader.ts'`

- [ ] **Step 3: `src/loader.ts`를 작성한다**

```ts
export interface Manifest {
  version: string;
  topics: Record<string, { file: string; hash: string; bytes: number }>;
}

export type LoadErrorKind = "aborted" | "network" | "http" | "parse" | "unknown";

export class LoadError extends Error {
  kind: LoadErrorKind;
  constructor(message: string, kind: LoadErrorKind) {
    super(message);
    this.name = "LoadError";
    this.kind = kind;
  }
}

export interface LoaderOptions {
  manifest: Manifest;
  base: string;
  fetchImpl?: typeof fetch;
}

export interface TopicLoader {
  loaded(id: string): boolean;
  load(id: string, signal?: AbortSignal): Promise<unknown>;
}

/** 주제별 JSON을 읽는다. 한 번 읽은 주제는 다시 요청하지 않는다. */
export function createTopicLoader(options: LoaderOptions): TopicLoader {
  const fetchImpl = options.fetchImpl ?? fetch;
  const cache = new globalThis.Map<string, unknown>();
  return {
    loaded(id) {
      return cache.has(id);
    },
    async load(id, signal) {
      const cached = cache.get(id);
      if (cached !== undefined) return cached;
      const entry = options.manifest.topics[id];
      if (!entry) throw new LoadError(`목록에 없는 주제: ${id}`, "unknown");
      const url = new URL(entry.file, options.base).href;
      let res: Response;
      try {
        res = await fetchImpl(url, { signal, cache: "no-cache" });
      } catch (e) {
        if (signal?.aborted) throw new LoadError("취소됨", "aborted");
        throw new LoadError(String(e instanceof Error ? e.message : e), "network");
      }
      if (!res.ok) throw new LoadError(`HTTP ${res.status}`, "http");
      try {
        const json = await res.json();
        cache.set(id, json);
        return json;
      } catch (e) {
        if (signal?.aborted) throw new LoadError("취소됨", "aborted");
        throw new LoadError(String(e instanceof Error ? e.message : e), "parse");
      }
    },
  };
}
```

- [ ] **Step 4: 테스트가 통과하는지 확인한다**

Run: `node --test tests/unit/loader.test.ts`
Expected: 4개 통과

- [ ] **Step 5: 커밋한다**

## Task 3: 앱이 첫 주제를 읽은 뒤 시작하도록 바꾼다

**Files:**
- Modify: `template.html`, `scripts/build.ts`, `src/hud.ts`, `src/app.ts`
- Test: `tests/e2e/loading.spec.ts` (Task 4에서 작성)

`src/app.ts`는 스크립트가 로드되는 순간 `model`을 만들고 `render()`까지 부른다. 첫 주제가 도착하기 전에는 이 코드를 실행할 수 없다. 그래서 `model`을 만드는 줄부터 파일 끝까지를 `boot()` 함수로 감싸고, 첫 주제를 읽은 뒤에만 `boot()`를 부른다.

`boot()` 안의 `render()`는 다른 주제로 이동할 때도 불린다. 이때는 대상 주제가 아직 없을 수 있으므로 `render()`의 첫 줄에서 주제를 확인한다. 없으면 요청을 보내고 돌아가며, 요청이 끝나면 다시 `render()`를 부른다.

- [ ] **Step 1: `template.html`에 실패 안내를 넣는다**

Task 1에서 `atlas-data` 블록을 `atlas-manifest`로 바꿨다. `<div id="workspace">` 여는 태그 바로 앞에 다음을 넣는다.

```html
<div id="load-error" role="alert" hidden>
  <p id="load-error-message"></p>
  <button type="button" id="load-error-retry">다시 시도</button>
</div>
```

- [ ] **Step 2: `scripts/build.ts`가 목록을 주입한다**

`buildSite`의 뒤쪽을 다음으로 바꾼다. 목록에는 메뉴와 루트 지도를 그리는 데 필요한 값만 넣는다.

```ts
  const shell = template.replace("/*STYLE*/", fill(css)).replace("/*APP*/", fill(bundle));
  const manifest = buildManifest(shell, topicFiles);
  const menu = Object.fromEntries(
    topics.map((t) => [
      t.topic.id,
      { file: `topics/${t.topic.id}.json`, hash: manifest.topics[t.topic.id]!.hash, title: t.topic.title, root: t.topic.root, mapCount: t.maps.length },
    ]),
  );
  const indexHtml = shell.replace("/*MANIFEST*/", fill(escapeForScript({ version: manifest.version, topics: menu })));
```

- [ ] **Step 3: `src/hud.ts`의 주제 메뉴 타입을 바꾼다**

`hud.ts`에 타입을 추가한다.

```ts
export interface TopicMenuItem {
  id: string;
  title: string;
  mapCount: number;
}
```

`renderTopics(topics: TopicBundle[], ...)`를 `renderTopics(topics: TopicMenuItem[], ...)`로 바꾸고, 본문의 `t.topic.id`를 `t.id`, `t.topic.title`를 `t.title`, `t.maps.length`를 `t.mapCount`로 바꾼다. `syncTopic(topics: TopicBundle[], ...)`도 `TopicMenuItem[]`로 바꾸고 `t.topic.id`를 `t.id`로, `t.topic.title`을 `t.title`로 바꾼다. `TopicBundle` import가 더 쓰이지 않으면 지운다.

- [ ] **Step 4: `src/app.ts`의 21~26행을 바꾼다**

다음 네 줄을 지운다.

```ts
const data: AtlasData = JSON.parse(document.getElementById("atlas-data")!.textContent!);
const defaultBundle = data.topics[0]!;
function findTopicBundle(topicId: string | undefined): TopicBundle | undefined {
  return data.topics.find((t) => t.topic.id === topicId);
}
```

그 자리에 다음을 넣는다. 이 코드는 `boot()` 밖에 있으므로 `render()`를 부를 수 없다. 첫 주제 로딩은 `boot()`를 부르는 역할만 한다.

```ts
interface ShellManifest {
  version: string;
  topics: Record<string, { file: string; hash: string; title: string; root: string; mapCount: number }>;
}

const shellManifest = JSON.parse(document.getElementById("atlas-manifest")!.textContent!) as ShellManifest;
const topicOrder = Object.keys(shellManifest.topics);
const DEFAULT_TOPIC_ID = topicOrder[0]!;
const topicMenu: TopicMenuItem[] = topicOrder.map((id) => {
  const t = shellManifest.topics[id]!;
  return { id, title: t.title, mapCount: t.mapCount };
});

const loadErrorEl = document.getElementById("load-error")!;
const loadErrorMessageEl = document.getElementById("load-error-message")!;
const loadErrorRetryBtn = document.getElementById("load-error-retry") as HTMLButtonElement;

function showLoadError(topicId: string): void {
  loadErrorMessageEl.textContent = `${topicId} 주제를 불러오지 못했습니다. 네트워크 연결을 확인한 뒤 다시 시도하세요.`;
  loadErrorEl.hidden = false;
}
```

`src/app.ts`의 import에 `createTopicLoader`를 추가하고, `Hud` import에 `type TopicMenuItem`을 더한다. `AtlasData` 타입 import는 더 쓰지 않으므로 지운다.

```ts
import { createTopicLoader } from "./loader.ts";
```

- [ ] **Step 5: `src/app.ts`의 65행부터 파일 끝까지를 `boot()`로 감싼다**

`let model = new Model(findTopicBundle(store.lastTopic()) ?? defaultBundle);`부터 마지막 줄 `render();`까지를 `function boot(firstBundle: TopicBundle): void {`와 `}`로 감싼다. 들여쓰기는 2칸씩 늘린다. 이 범위에 있던 `const`, `let`은 모두 `boot()`의 지역 변수가 된다.

`model`을 만드는 줄은 다음과 같이 바꾼다.

```ts
  let model = new Model(firstBundle);
```

- [ ] **Step 6: `boot()` 안에 주제 저장소와 로딩 함수를 둔다**

`boot()` 안, `model` 선언 바로 뒤에 다음을 넣는다.

```ts
  const loader = createTopicLoader({ manifest: shellManifest, base: document.baseURI });
  const loadedTopics = new globalThis.Map<string, TopicBundle>([[firstBundle.topic.id, firstBundle]]);
  let pendingTopicId: string | null = null;
  let failedTopicId: string | null = null;
  let loadToken = 0;

  function findTopicBundle(topicId: string | undefined): TopicBundle | undefined {
    if (!topicId) return undefined;
    return loadedTopics.get(topicId);
  }

  function defaultBundle(): TopicBundle {
    return loadedTopics.get(DEFAULT_TOPIC_ID)!;
  }

  /** 주제가 있으면 true다. 없으면 요청을 보내고 false를 돌려준다. */
  function ensureTopic(topicId: string): boolean {
    if (loadedTopics.has(topicId)) return true;
    if (!topicOrder.includes(topicId) || pendingTopicId === topicId) return false;
    pendingTopicId = topicId;
    const token = ++loadToken;
    loader
      .load(topicId)
      .then((raw) => {
        if (token !== loadToken) return;
        loadedTopics.set(topicId, raw as TopicBundle);
        pendingTopicId = null;
        failedTopicId = null;
        loadErrorEl.hidden = true;
        render();
      })
      .catch(() => {
        if (token !== loadToken) return;
        pendingTopicId = null;
        failedTopicId = topicId;
        showLoadError(topicId);
      });
    return false;
  }
```

`createTopicLoader`의 `manifest` 매개변수는 `Manifest` 타입이다. `ShellManifest`의 각 항목에는 `file`과 `hash`가 있으므로 할당할 수 있다.

- [ ] **Step 7: `render()`의 첫 줄에서 주제를 확보한다**

`boot()` 안의 `function render(): void {` 바로 뒤에 다음을 넣는다.

```ts
    const route = parseHash(location.hash) ?? parseBookHash(location.hash);
    const requested = route?.topic ?? DEFAULT_TOPIC_ID;
    const wantedTopicId = topicOrder.includes(requested) ? requested : DEFAULT_TOPIC_ID;
    if (!ensureTopic(wantedTopicId)) return;
```

주소에 주제가 없으면 첫 주제를 쓴다. 저장된 마지막 방문 주제는 쓰지 않는다. 목록에 없는 값이 저장돼 있으면 영영 멈출 수 있기 때문이다. `store.lastTopic()`는 `bindTopic`이 이미 기록하므로 첫 실행에만 영향을 준다.

- [ ] **Step 8: `defaultBundle`을 함수로 바꾼다**

`boot()` 안에서 `defaultBundle`을 값으로 쓰던 곳을 `defaultBundle()`로 바꾼다. 대상은 다음 세 줄이다.

```ts
  if (model.bundle.topic.id !== defaultBundle.topic.id) {
    bindTopic(defaultBundle);
  ...
  renderRoute(rootRoute(defaultBundle));
```

바꾼 뒤에는 다음과 같다.

```ts
  if (model.bundle.topic.id !== defaultBundle().topic.id) {
    bindTopic(defaultBundle());
  ...
  renderRoute(rootRoute(defaultBundle()));
```

- [ ] **Step 9: 주제 메뉴가 목록으로 그려지도록 바꾼다**

`hud.renderTopics(data.topics, ...)`를 다음으로 바꾼다.

```ts
  hud.renderTopics(topicMenu, model.bundle.topic.id, (topicId) => switchTopic(topicId));
```

`hud.syncTopic(data.topics, bundle.topic.id)` 두 곳은 `hud.syncTopic(topicMenu, bundle.topic.id)`로 바꾼다.

- [ ] **Step 10: `switchTopic`을 바꾼다**

대상 주제가 아직 없으면 `findTopicBundle`이 `undefined`를 돌려주므로, 해시를 먼저 옮기고 `render()`가 로딩을 맡게 한다.

```ts
  function switchTopic(topicId: string): void {
    if (!topicOrder.includes(topicId)) return;
    if (model.bundle.topic.id === topicId && viewMode === "map") {
      hud.syncTopic(topicMenu, topicId);
      return;
    }
    const targetHash = formatHash({ topic: topicId, mapId: shellManifest.topics[topicId]!.root, selection: null });
    if (location.hash === targetHash) render();
    else location.hash = targetHash;
  }
```

- [ ] **Step 11: `openPortal`을 바꾼다**

다른 주제의 지도로 가는 분기를 다음으로 바꾼다.

```ts
    if (parsed.topic && parsed.topic !== model.bundle.topic.id) {
      if (!topicOrder.includes(parsed.topic)) return;
      location.hash = formatHash({ topic: parsed.topic, mapId: parsed.mapId, selection: null });
      return;
    }
```

- [ ] **Step 12: 첫 주제를 읽고 `boot()`를 부른다**

`src/app.ts` 파일 끝에 다음을 넣는다. 다시 시도 버튼은 `retryRender`가 있으면 `render()`를, 없으면 페이지를 다시 읽는다. `retryRender`는 `boot()`가 시작될 때 채워진다.

```ts
let retryRender: (() => void) | null = null;

loadErrorRetryBtn.addEventListener("click", () => {
  loadErrorEl.hidden = true;
  if (retryRender) retryRender();
  else location.reload();
});

const firstRoute = parseHash(location.hash) ?? parseBookHash(location.hash);
const firstTopicId = firstRoute && topicOrder.includes(firstRoute.topic) ? firstRoute.topic : DEFAULT_TOPIC_ID;

createTopicLoader({ manifest: shellManifest, base: document.baseURI })
  .load(firstTopicId)
  .then(
    (raw) => boot(raw as TopicBundle),
    () => showLoadError(firstTopicId),
  );
```

`boot()` 안의 첫 줄에 `retryRender = render;`를 넣는다.

- [ ] **Step 13: 타입을 확인한다**

Run: `npx tsc --noEmit`
Expected: 오류 없음

- [ ] **Step 14: 커밋한다**

`feat(app): 첫 주제를 읽은 뒤 시작하고 주제별로 불러온다`


## Task 4: 주제 이동·실패·재시도를 브라우저에서 검증한다

**Files:**
- Create: `tests/e2e/loading.spec.ts`
- Modify: `tests/e2e/visual-gate.spec.ts`

- [ ] **Step 1: `tests/e2e/loading.spec.ts`를 작성한다**

```ts
import { expect, test } from "@playwright/test";

test("첫 주소의 주제만 자동으로 읽는다", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (req) => {
    if (/\/topics\/[a-z0-9_-]+\.json$/.test(req.url())) requested.push(req.url().split("/").pop()!);
  });
  await page.goto("/#/os/C2-04");
  await expect(page.locator("#world g.node").first()).toBeVisible();
  expect(requested).toEqual(["os.json"]);
});

test("주제를 바꾸면 그 주제만 더 읽는다", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (req) => {
    if (/\/topics\/[a-z0-9_-]+\.json$/.test(req.url())) requested.push(req.url().split("/").pop()!);
  });
  await page.goto("/#/k8s/C1-01");
  await expect(page.locator("#world g.node").first()).toBeVisible();
  await page.getByRole("menuitemradio", { name: /네트워크/ }).click();
  await expect(page).toHaveURL(/#\/network\//);
  await expect(page.locator("#world g.node").first()).toBeVisible();
  expect(requested).toEqual(["k8s.json", "network.json"]);
});

test("주제 파일 요청이 실패하면 오류와 다시 시도 버튼을 보인다", async ({ page }) => {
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
  await expect(page.locator("#world g.node").first()).toBeVisible();
});

test("늦게 도착한 주제 응답은 화면을 바꾸지 않는다", async ({ page }) => {
  await page.goto("/#/k8s/C1-01");
  await expect(page.locator("#world g.node").first()).toBeVisible();
  let releaseNetwork: (() => void) | undefined;
  await page.route("**/topics/network.json", async (route) => {
    await new Promise<void>((resolve) => {
      releaseNetwork = resolve;
    });
    await route.continue();
  });
  await page.getByRole("menuitemradio", { name: /네트워크/ }).click();
  await page.getByRole("menuitemradio", { name: /운영체제/ }).click();
  await expect(page.locator("#world g.node").first()).toBeVisible();
  releaseNetwork?.();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#\/os\//);
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(/운영체제/);
});

test("빠르게 주제를 오가도 마지막 선택이 화면에 남는다", async ({ page }) => {
  await page.goto("/#/k8s/C1-01");
  await expect(page.locator("#world g.node").first()).toBeVisible();
  for (const name of [/네트워크/, /운영체제/, /Kubernetes/]) {
    await page.getByRole("menuitemradio", { name }).click();
  }
  await expect(page).toHaveURL(/#\/k8s\//);
  await expect(page.locator("#topic-btn .topic-label")).toHaveText(/Kubernetes/);
});
```

`getByRole("menuitemradio", { name: /네트워크/ })`는 주제 메뉴가 열려 있어야 눌린다. 각 검사의 첫 클릭 전에 `#topic-btn`을 먼저 누른다.

- [ ] **Step 2: `tests/e2e/visual-gate.spec.ts`에서 `atlas-data` 의존을 없앤다**

이 파일은 184행과 294행에서 `page.route("**/*")`로 모든 요청을 가로챈다. 두 처리기가 같은 패턴이므로 같은 방법으로 바꾼다. 가로챌 대상을 문서에서 `/topics/k8s.json`으로 옮기고, 읽고 쓰는 대상을 `atlas-data` 블록에서 주제 파일 전체로 바꾼다.

184행과 294행의 조건을 다음으로 바꾼다.

```ts
    if (url.pathname !== "/topics/k8s.json") {
      await route.continue();
      return;
    }
```

`req.resourceType() !== "document"` 조건과 `||`는 지운다. 191행과 301행의 `const response = await route.fetch();`는 그대로 둔다.

`const body = await response.text();`와 `const patched = body.replace(...)` 블록을 다음으로 바꾼다. 184행 처리기의 내용이다. `topic`을 찾는 `data.topics.find(...)`는 주제 파일에는 `topic` 하나만 있으므로 필요 없다.

```ts
    const topic = JSON.parse(await response.text()) as { maps: Array<{ id: string; diagram: Record<string, unknown> }>; elements: { nodes: Record<string, unknown>; edges: Record<string, unknown> } };
    const c1 = topic.maps.find((m) => m.id === "C1-01")!;
    c1.diagram.groups = [{ id: "g-ext", label: "클러스터 경계", tone: "blue" }];
    c1.diagram.nodes[2]!.group = "g-ext";
    c1.diagram.nodes[2]!.portal = "C3-01";
    topic.elements.nodes.user!.roleLine = "요청을 클러스터로 전달하는 진입 역할 설명 텍스트";
```

기존 코드의 `c1.evidence = [...]` 대입은 그대로 둔다. 블록 끝의 반환과 `fulfill`은 다음으로 바꾼다.

```ts
    await route.fulfill({ response, body: JSON.stringify(topic), headers: { ...response.headers(), "content-type": "application/json; charset=utf-8" } });
```

294행 처리기도 같은 방법으로 바꾼다. 이 처리기는 `c1.diagram.edges.push(...)`와 `topic.elements.edges["cluster--user"] = {...}`를 넣는다. 기존 내용을 그대로 두고 읽고 쓰는 대상만 주제 파일로 바꾼다.

- [ ] **Step 3: 테스트를 실행한다**

Run: `npx playwright test tests/e2e/loading.spec.ts tests/e2e/visual-gate.spec.ts --reporter=dot`
Expected: 모두 통과

- [ ] **Step 4: 커밋한다**

`test(e2e): 주제별 로딩과 실패·재시도를 검증한다`

## Task 5: 문서와 통합 계획서에 변경을 반영한다

**Files:**
- Modify: `README.md`, `docs/superpowers/plans/2026-12-27-atlas-v4-2-integrated-plan.md`

- [ ] **Step 1: `README.md`의 빌드 설명을 바꾼다**

`README.md`에 빌드 결과가 `dist/index.html` 한 파일이라는 설명이 있으면 주제별 파일과 `manifest.json`을 함께 적는다. 배포 시 `dist/` 폴더 전체를 올려야 한다는 점도 적는다.

이 문서의 `npm run check:bundle` 설명에 예산이 `1536 KB`로 적혀 있다. 실제 `scripts/check-bundle.ts`의 `BUNDLE_BUDGET_BYTES`는 `2048 * 1024`다. `2,048KB`로 바로잡는다. `dist/index.html` 한 파일을 추적한다는 설명은 `dist/` 전체를 추적한다고 바꾼다.

- [ ] **Step 2: 통합 계획서 §6에 진행 상태를 적는다**

`docs/superpowers/plans/2026-12-27-atlas-v4-2-integrated-plan.md`의 §6 항목 중 다음 두 항목 앞의 `- [ ]`를 `- [x]`로 바꾼다. 실행 계획서는 `docs/superpowers/plans/2026-12-28-atlas-lazy-loading-plan.md`다.

- 웹: `npm run build`는 `dist/index.html`, 주제별 `dist/topics/<id>.json`, 콘텐츠 해시를 담은 목록을 만든다. 이 항목은 검색 인덱스 분리는 아직 아니므로, 문장 끝에 "검색 인덱스 분리는 남아 있다"를 덧붙인다.
- 전환 상태: 주제 이동 중에는 직전 본문과 선택을 유지한다. 이 항목은 그대로 완료로 표시한다.

나머지 네 항목(오프라인 파일, 250,000바이트 예산, 검사 교체, CI 전환)은 체크하지 않는다.

- [ ] **Step 3: `check-bundle`의 예산 검사를 유지한다**

`scripts/check-bundle.ts`의 `BUNDLE_BUDGET_BYTES`는 2,048KB 그대로 둔다. `index.html`이 셸만 담게 되므로 이 검사는 사실상 통과하지만, 셸이 예산을 넘지 않도록 하는 의미는 남는다. 주제 파일에는 예산을 두지 않는다. 전송량 예산은 §6의 별도 항목에서 다룬다.

- [ ] **Step 4: 커밋한다**

`docs: 주제별 로딩 전환을 문서와 통합 계획서에 반영한다`

## 완료 기준

- `npm run build` 뒤 `dist/`에 `index.html`, `manifest.json`, `topics/` 세 항목이 있다.
- `npm run check:bundle`이 통과하고, 재현성 검사가 `index.html`과 `manifest.json`을 모두 비교한다.
- `node --test tests/unit/*.test.ts`가 통과한다. `tests/unit/loader.test.ts`가 포함된다.
- `npx playwright test`가 통과한다. `tests/e2e/loading.spec.ts`가 포함된다.
- 첫 주소에서 주제 JSON 요청이 정확히 한 번 나간다.
- `git diff --exit-code -- dist/index.html`이 통과한다. `dist/topics/`와 `dist/manifest.json`도 추적 대상에 추가한다.

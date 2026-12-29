# Atlas v4.2 최종 통합 작업 계획 — 지도에서 찾고, 관계를 읽고, 스스로 진단하기

**목표**: 입문자는 첫 화면에서 배울 순서를 찾고, 실무자는 증상이나 개념만으로 원하는 구조를 찾는다. 두 사람 모두 같은 지도에서 관계를 짚고, 사이드바 설명과 실제 증거를 바탕으로 처음 보는 상황을 설명할 수 있어야 한다.

**실행 기준**: [최초 제품 요구사항](../../requirements.md)의 지도 중심 목표, v4.0의 출판 기준, [v4.1 계획](2026-12-27-atlas-v4-1-publishing-plan.md)의 세부 범위와 C12~C15를 통합했다. 기준 데이터는 `1c05346`이다. **이 문서 한 개로 진행한다.** 이전 계획은 이력으로 보존하며, 아래 항목은 구현·검증 예정 사항이다.

**구조**: 하나의 콘텐츠 원본을 GitHub Pages용 지연 로딩 사이트와 오프라인 단일 HTML로 만든다. 지도와 책은 같은 개념·사례를 참조한다. 별도 시뮬레이터 모드, 서버 계정, 클라우드 동기화, 새 과목은 이번 범위에 넣지 않는다.

**기술**: Node.js 24 이상, TypeScript, esbuild, 브라우저 DOM·SVG, Node 테스트 러너, Playwright, GitHub Actions·Pages. 런타임 CDN 의존성을 추가하지 않는다.

## 1. 우선순위와 작업 단위

**첫 번째 납품 단위는 Kubernetes Service 수업 하나다.** 첫 지도에서 출발해 대상을 찾고, 연결선을 선택하고, 내부로 내려가며, 증거를 해석하고, 원래 위치로 돌아오는 과정까지 만든다. 그다음 TCP 재전송과 페이지 폴트에 같은 방식을 적용한다. 15개 항목을 각각 별도 프로젝트로 진행하지 않는다.

| 순서 | 우선순위 | 책임 묶음 | 담당 항목 | 완료 판단 |
|---|---|---|---|---|
| A | P0 | 편집 기준과 기술 신뢰성 | C7 교열·검증, C8 기술 감수 | 같은 설명이 지도·선·본문·출력에서 일치한다. |
| B | P0 | 지도와 사이드바를 한 화면으로 | C13 의미 기반 확대, C9 다이어그램, C14 관계 설명, C4 점진적 조명 | 처음 보는 지도에서 노드와 선의 의미를 읽고 하위 구조를 탐색한 뒤 돌아온다. |
| C | P0 | 개념 한 개를 가르치는 방식 | C12 설계 의도·비교, C1 본문, C2 학습 깊이, C3 장애 추론 | 같은 개념의 필요성·원리·대안·장애를 그림과 증거로 설명한다. |
| D | P0 | 독립 탐색과 학습 효과 | C15 사용자 여정, C11 이해도 | 링크나 진행자 도움 없이 찾기와 이해하기를 각각 통과한다. |
| E | P1 | 학습 경로와 주제 간 연결 | C10 선수 지식, C6 통합 경로 | 필요한 선행 개념을 찾고 다른 주제를 거쳐 원래 질문에 답한다. |
| F | P2 | 검증된 형식으로 커리큘럼 확장 | C5 신규 지도 | 기존 지도로 답하지 못한 질문 15개를 보완하고 114개 지도를 완성한다. |

**P0는 대량 집필 전 검증, P1은 기존 99개 완성, P2는 확장과 출시 준비다.** 우선순위는 착수 순서이지 범위 삭제가 아니다. C 번호는 검수 항목이고 A~F는 책임 단위다. 같은 요구를 단계마다 다시 만들지 않는다.

| 실행 구간 | 선행 조건 | 함께 끝낼 일 | 다음 구간으로 넘길 증거 |
|---|---|---|---|
| P0-1 기준과 첫 수업 | 기준 목록 확보 | §2 A의 최소 규칙과 §3 B·§4 C를 Service에 적용한다. | 하나의 실제 URL에서 원고·그림·선·사례가 맞는 수업 |
| P0-2 다른 유형과 독자 검증 | 첫 수업 기술 감수 | TCP·가상 메모리까지 확장하고 §5 D를 수행한다. | 주제별 독립 탐색·이해 결과와 수정 후 재검증 |
| 병행 기반 작업 | A의 ID·주소 규칙 확정 | §6의 두 빌드와 배포 전환. 파일 용량이 기존 한계에 닿기 전 끝낸다. | 두 출력의 콘텐츠 일치, 실패 복구 및 배포 증거 |
| P1-1 기존 99개 | 해당 수업 유형 D 통과, 대량 통합 전 §6 완료 | §7에서 B와 C를 단원별로 함께 적용한다. | 13개 허브와 기존 지도·절 전수 검증 |
| P1-2 연결 | 해당 경로의 기존 단원 승인 | §8 E를 경로별로 묶는다. | 세 주제 왕복과 5개 통합 과제 |
| P2-1 신규 15개 | 연결 관계와 중복 여부 검토 | §9 F에 동일한 집필·탐색 기준을 적용한다. | 47+33+34개 지도와 책 전체 연결 |
| P2-2 보조 도구 | §6 완료 후 독립 진행 가능 | §10의 진도·백업·강의·인쇄를 완성한다. 검색과 위치 복귀의 기본 동작은 P0부터 필요하다. | 키보드·모바일·오프라인·복원 검증 |
| 베타 출시 | P0~P1 완료, §12의 베타 조건 충족 | 독자 시험 미실시 항목은 ‘미검증’으로 표기하고 §12의 베타 배포 절차를 따른다. | 베타 배포본, 미검증 항목 목록, 복구 대상 |
| 정식 출시 | 전체 묶음과 기반 작업 완료 | §11 검증 후 §12에서 출시 여부를 결정한다. | 독자 검수 기록, 배포본 확인, 복구 대상 |
| 출시 이후 운영 | 정식 출시 | §13의 오류 신고와 이용자 지표를 계속 수행하고, 새 버전 출시 때마다 재검증한다. | 처리된 오류 보고, 지표, 버전별 재검증 기록 |

- 각 작업은 **실패 사례 정의 → 단원 또는 기능 수정 → 해당 검증 → 독립 검토** 순으로 닫는다. 단원마다 원고·그림·문항·출처를 같은 검토 단위로 제출한다.
- 집필자는 근거와 예상 답을 기록하고, 기술 검수자는 사실·버전·명령 출력을 확인한다. 편집자는 난이도·용어·문장·그림의 일치를, 구현 담당자는 자동 검사·배포를 책임진다. 독자 검증은 집필자가 대신하지 않는다.
- **역할 배정(사용자 결정, 2026-12-27)**: 기술 검수자는 사용자가 지정한 AI 보조 에이전트가 맡는다. 집필과 검수를 같은 세션에서 하지 않고, 검수는 집필 커밋 이후 별도 검수 실행으로 분리한다. 검수 실행은 공식 문서 또는 구현 소스를 직접 열어 대조하고 URL·적용 버전·확인일을 기록한다. 검수 결과는 각 단원의 편집 기록에 남긴다.
- **검수의 한계**: AI 보조 에이전트의 검수는 공식 문서 대조에 그치며 사람 전문가의 검수를 대체하지 않는다. 정식 출시 전에는 사용자가 핵심 지도 18개의 검수 기록을 직접 확인하고 승인한다. 독자 시험 참가자는 여전히 집필에 참여하지 않은 사람이어야 하며 AI로 대체하지 않는다.
- 표본 수업에서 한 유형이 실패하면 그 유형의 확대만 멈춘다. 검색·인쇄·백업이 끝날 때까지 원고 수정을 기다리지 않는다. 기존 단일 파일 예산을 넘기기 전에 §6의 배포 전환을 완료한다.

## 2. P0 · A — 교열과 기술 감수를 한 번에 (C7·C8)

**작업 위치**: `content/topics/{k8s,network,os}/` 아래 `topic.json`, `elements.json`, `book.json`, `maps/*.json`; `src/types.ts`, `scripts/validate.ts`, `tests/unit/validate.test.ts`, `tests/unit/bundle.test.ts`. 새 집계 도구 `scripts/content-audit.ts`와 검증 `tests/unit/content-audit.test.ts`를 둔다. 아래의 새 파일은 구현 단계의 제안 경로다.

### 2.1 같은 대상을 같은 방식으로 센다

| 기준선 | Kubernetes | Network | OS | 전체 |
|---|---:|---:|---:|---:|
| 지도 | 41 | 29 | 29 | 99 |
| 책의 절 | 46 | 33 | 33 | 112 |
| 본문 200자 미만 | 28 | 10 | 3 | 41 |
| 본문 200자 이상 300자 미만 | 11 | 14 | 21 | 46 |
| 본문 합계(자) | 10,190 | 8,606 | 8,632 | 27,428 |
| 노드 | 170 | 107 | 116 | 393 |
| 노드 `deepNote` 누락 | 103 | 60 | 43 | 206 |
| 지도 `deepNote` 누락(v4.0 감사) | 19 | 13 | 7 | 39 |
| `predictQuestion` / `caseId` 누락 | 25 / 20 | 15 / 10 | 17 / 5 | 57 / 35 |
| 점진적 조명 적용 절 | 4 | 5 | 5 | 14 |

- [ ] 세 주제의 20개 장과 112개 절을 기준 목록으로 보존한다. 지도·노드·사례는 주제 ID와 지역 ID를 조합한다. 지도 수, 책의 장 수, 절 수, 조명 단계 수를 구분한다. 같은 노드의 여러 지도 출현은 한 번만 센다.
- [ ] 본문은 `paragraphs`가 있으면 단락 사이에 공백 하나를 넣어 합치고, 없으면 `body`를 사용한다. 둘을 중복 합산하지 않는다. 공백뿐인 단락은 불합격이다. 네트워크 33절 중 24절은 현재 `body`만 있으므로 누락으로 처리하지 않는다. 기준 통계는 Unicode 코드 포인트 수로 계산한다.
- [ ] **전체 서사**는 본문과 `problem`, `callout`, `limit`의 글자 수 합이다. 현재 합은 56,509자이며 편집 목표는 90,000자 이상이다. 같은 공통 원고를 세 번 노출해도 한 번만 센다. v4.0의 약 52,000자와 본문 합계를 혼용하지 않는다. 분량 달성을 위한 반복 문장은 삭제한다.
- [ ] 원안의 35절 대신 재집계한 **46절**을 2순위로 잡는다. 우선 검토 대상은 41+46=87절이다. 수치가 있는 절 6개, 추론형 23문항, 포털 7개 등 정성 분류가 개입한 v4.0 값은 최초 감사에서 분류 근거와 ID 목록을 함께 확정한다. 원안과 차이가 나면 사유를 남기고 출시 목표를 낮추지 않는다.
- [ ] `node scripts/content-audit.ts`가 주제별 분자·분모, 미달 항목의 ID와 이유를 출력하게 한다. 199/200, 279/280, 299/300자, 두 본문 필드 공존, 한글·기호, 중복 ID, 비어 있는 모음, 공통 글 재사용을 고정 예제로 검증한다. 비율 판정은 반올림 전 원값으로 한다.

### 2.2 기술 감수와 용어 원칙

- [ ] 주제별 `sources.json`을 추가해 출처 ID, 공식 URL, 문서 절 또는 소스 버전, 적용 제품·버전, 확인일을 기록한다. 지도·노드·절·사례에서 해당 주장과 출처를 연결한다. 단원별 편집 기록에는 검수자, 검수일, 대상 내용의 버전과 판정을 남긴다. 검수 이후 본문·그림·증거·정답이 바뀌면 재검수한다.
- [ ] 기본값은 버전과 변경 가능한 설정을, 실측값은 하드웨어·부하·측정 방법·분포를, 설명용 예산은 가정과 계산식을 붙인다. 셋을 서로 대체하지 않는다. 출처가 없는 수치, 합성 로그를 실측으로 표기한 사례, 비밀값·개인 정보가 남은 출력은 출시를 막는다.
- [ ] `topic.json`의 용어집과 공통 표기 규칙을 맞춘다. 설명에서는 ‘컨트롤 플레인’을 쓰고, Kubernetes `Namespace`와 Linux 네임스페이스를 구분한다. 명령·API 이름·출력 원문은 번역하지 않는다. 약어는 첫 등장에 설명하고 비유에서 전문 약어를 쓰지 않는다.
- [ ] 검증기는 필수 필드·연결·분량·편향을 확인하고, 사람은 인과·반례·버전·오답의 타당성을 판단한다. 기존 누락은 최초 목록으로 관리하고 새 누락 및 수정 완료 항목의 재발부터 차단한다. §7의 기존 99개 보강 종료 시 기존 자료의 유예를 없애며 신규 자료에는 처음부터 전 기준을 적용한다.

**가장 먼저 바로잡을 예시**

| 항목 | 편집 기준과 확인 자료 |
|---|---|
| kubelet `sec-c3-05` | Pod별 조율과 프로브·볼륨 관리 역할을 구분한다. Generic PLEG의 3분 기준은 단일 호출 타임아웃이 아니라 마지막 정상 갱신 이후의 경과 시간이다. 상태 보고와 노드 판정도 구분한다. [Kubernetes v1.34 구현](https://github.com/kubernetes/kubernetes/blob/v1.34.0/pkg/kubelet/pleg/generic.go#L177-L193) |
| 축출과 OOM | 메모리가 급증하면 커널의 OOM 처리가 먼저 일어날 수 있다. 대상 선택은 임의가 아니며 사용량·`oom_score_adj` 등이 관여한다. [노드 압박과 축출](https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/#node-out-of-memory-behavior) |
| Service·Readiness | Slice 객체 수, 등록된 주소 수, 정상 트래픽 대상 수를 구분한다. `ready: false` 주소도 남을 수 있다. 일반 Service와 `publishNotReadyAddresses`의 차이를 명시한다. [EndpointSlice 조건](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/#conditions) |
| etcd 3.6 이상 | 저장은 `etcdctl snapshot save`, 복구는 `etcdutl snapshot restore`다. 격리 실습에서 복구한 데이터와 Kubernetes 캐시 정합성까지 확인한다. [공식 복구 가이드](https://etcd.io/docs/v3.6/op-guide/recovery/) |
| 네트워크 `DYN-05` | IPv4에서 1,400B 성공과 1,500B 실패만으로 MTU가 정확히 1,400B라고 단정하지 않는다. DF·헤더 길이·ICMP 조건을 밝히고, 추가 경계 측정이나 장비 설정으로 확인한다. |

### 2.3 개념 단위로 모순 찾기

- [ ] 개념 ID를 기준으로 등장 지도와 노드, 들어오고 나가는 선, 책, 증거, 비교, 퀴즈를 함께 검토한다. 전역 정의는 주제의 `elements.json`에 한 번만 두고 특수 조건은 해당 사례에 명시한다. 구현·환경에 따라 다른 결론이면 조건을 나란히 보여 준다.
- [ ] 첫 검수 대상은 `content/topics/k8s/maps/C2-06.json`과 `content/topics/k8s/elements.json`이다. ‘모든 경로가 kube-proxy 규칙을 거친다’는 요약을 고쳐 ClusterIP 전달과 Ingress의 Pod IP 직접 전달을 구별한다. 정상 증거의 Slice 1개·주소 3개와 변경 후 Slice 1개·주소 0개를 실제 예시 출력과 맞춘다. 객체 개수를 가용 백엔드 개수로 쓰지 않는다.
- [ ] 자동 검사는 빠진 참조와 비어 있는 설명을 찾는다. 기술 검수자는 정상·예외 경로를 지도에서 직접 따라가 각 화살표가 본문과 같은 사실을 말하는지 확인한다. 수치 차이와 조건 누락이 남으면 B·C의 수업 승인을 보류한다.

## 3. P0 · B — 지도·확대·사이드바·단계 강조 (C13·C9·C14·C4)

**작업 위치**: `src/graph.ts`, `src/layout.ts`, `src/sequence.ts`, `src/state-diagram.ts`, `src/anatomy-diagram.ts`, `src/camera.ts`, `src/motion.ts`, `src/sidebar.ts`, `src/book.ts`, `src/route.ts`, `src/tree.ts`, `src/hud.ts`, `src/app.ts`, `src/style.css`, `template.html`. 검증: `tests/unit/layout.test.ts`, `tests/unit/route.test.ts`, `tests/e2e/atlas.spec.ts`, `tests/e2e/book-mode.spec.ts`, `tests/e2e/visual-gate.spec.ts`.

### 3.1 첫 화면과 의미 기반 확대

- [ ] 첫 화면은 전체 지도다. 별도 대시보드나 강제 튜토리얼로 가리지 않는다. 선택 전 사이드바는 ‘이 지도에서 답할 질문’과 시작점을 보여 준다. 입문자는 처음부터 배우기, 실무자는 검색·증상 찾기, 자유 탐색자는 전체 지도, 재방문자는 이전 위치로 들어간다.
- [ ] 항상 보이는 것은 현재 위치·검색·지도/책 전환·탐색 조작이다. 선택하면 설명과 하위 지도·연결선이 나타난다. 퀴즈·비교·사례·출처는 펼쳐서 읽고, 강의·화이트보드·인쇄·백업·설정은 도구 메뉴로 모은다. 선택하지 않아도 내부를 열 수 있는 노드와 다른 주제로 건너가는 포털을 구분할 수 있어야 한다.
- [ ] 휠·핀치는 기본적으로 현재 그림을 확대한다. 하위 구조가 있는 노드에서만 진입 예고를 보여 주고 의도적인 추가 확대, 더블클릭 또는 ‘하위 지도 열기’로 전환한다. 줌 진입을 끌 수 있고 키보드와 터치에서도 버튼으로 같은 목적지에 도달한다. 한 번의 연속 동작으로 여러 층을 건너뛰지 않는다.
- [ ] 선택한 노드의 경계가 하위 지도의 범위로 이어지게 한다. 전환 후 상위 이름과 현재 질문을 경로 바에 유지한다. 돌아오면 위치·배율·노드 또는 선·설명·초점을 복원한다. 모션 감소 설정에서는 애니메이션 없이 같은 맥락을 전달한다. 같은 개념의 명칭·아이콘·역할 표시는 다른 지도에서도 일관되게 한다.

- [ ] C4의 맥락·컨테이너·컴포넌트·세부 구현 관점과 현재 L1~L5 탐색 깊이를 구분한다. `level`이나 파일 이름을 `depth`로 환산하지 않는다. 단일 부모의 하위 탐색과 수평 참조·주제 간 포털도 구분한다. 모든 지도를 억지로 5단까지 복제하지 않는다.
- [ ] Service 사례의 경로는 전체 요청 맥락 → 클러스터 네트워킹 → Service와 전달 대상 → EndpointSlice 갱신과 전달 규칙 → 선택한 구현의 실제 패킷·연결 상태까지 설명한다. 데이터 패킷이 컨트롤러를 통과하는 것처럼 그리지 않는다. 확대 화면에서 상위 구조로 돌아갈 수 있다.
- [ ] 그래프는 시스템·프로세스·커널·하드웨어 경계, 방향, 제어·감시·호출·데이터 관계와 전달 내용을 표시한다. 시퀀스는 동시성·순서·재시도, 상태도는 전이 조건·회복, 해부도는 구성·필드·소유 관계를 보여 준다. 선 종류·범례·텍스트를 함께 쓰고 색만으로 구분하지 않는다.
- [ ] 정상과 장애의 위치를 유지하면서 바뀐 연결·상태·값과 영향받지 않은 경로를 구별한다. 핵심 경로와 보조 연결의 시각적 우선순위를 다르게 한다. 노드를 누르면 사이드바의 설명·출력과 지도 강조가 같은 대상을 가리켜야 한다.

### 3.2 설명과 지도를 양방향으로 연결

| 선택 | 사이드바 첫 화면 | 지도 반응 |
|---|---|---|
| 지도 | 핵심 질문, 현재 위치, 시작점 | 전체 범위와 대표 경로 표시 |
| 노드 | 한 문장 정의, 필요한 이유, 동작 순서 | 해당 노드와 연결 관계 강조, 주변 맥락 유지 |
| 연결선 | 출발·도착, 관계의 동사, 무엇이 언제 이동하는지 | 양 끝과 대상 선만 강조하고 나머지는 흐리게 표시 |
| 동작 단계 | 단계의 원인과 결과, 다음 확인 | 해당 노드·선·현재 상태를 함께 강조 |
| 장애 사례 | 증상, 정상과의 차이, 관찰값, 다음 확인 | 바뀐 경로·영향 없는 경로·회복 지점을 구분 |

- [ ] 노드에 연결된 선의 목록에서 선을 선택하고, 선에서 두 끝 노드로 이동할 수 있게 한다. 핵심 관계는 목적·데이터·동작 방식·시점·실패 영향·확인 방법을 설명하고 구조적 포함 관계에는 불필요한 장애 시나리오를 억지로 붙이지 않는다. 모든 선은 비어 있지 않은 라벨과 관계 설명을 가진다.
- [ ] 예: kube-proxy가 API 서버를 통해 EndpointSlice의 변화를 관찰하고 전달 규칙을 갱신하는 선과 실제 패킷 전달 경로를 구분한다. 관찰이 지연되면 대상 목록과 현재 전달 규칙 중 무엇을 비교할지 설명한다. 화면에 같은 방향의 화살표만 그려 서로 다른 의미를 감추지 않는다.
- [ ] 책이 아닌 일반 지도에서도 사이드바의 단계 선택이 그림을 바꾸고, 그림에서 선을 선택하면 그 관계의 설명이 열린다. 자동 스크롤이 키보드 초점이나 사용자의 명시적 선택을 빼앗지 않게 한다. 전체 원고를 항상 노출하지 말고 입문·실무·심화 렌즈와 접을 수 있는 근거·비교를 사용한다.

### 3.3 단계와 위치 복원

- [ ] 대표 수업마다 ‘전체 구조 → 지금 설명하는 관계 → 장애와 복구’를 실제 지도와 사이드바에서 동기화한다. 책의 절을 직접 열어도 같은 상태가 보여야 한다. 13개 허브 전수 적용은 §7에서 진행한다.
- [ ] `spotlightNodes`, `spotlightEdges`, `introduceNodes`, 절 퀴즈와 사례를 연결한다. 뒤 단계 직행 시 앞 단계를 읽지 않아도 올바른 요소를 복원한다. 모든 참조가 해당 지도에 존재하고 강조 대상이 화면에 실제로 보여야 한다.
- [ ] 기존 112개 절 주소를 전수 보존한다. 특히 `sec-c2-06-01`~`04`, `sec-k8s-01-why-cluster`, `sec-net-01-hello`, `sec-os-01-alone`, `sec-c2-10`, `sec-net-c4-03`, `sec-os-c2-07`을 직접 연다. 절 분할 시 원래 ID는 원래 질문의 시작 지점에 남긴다.
- [ ] 공유 링크에는 주제·모드·지도 또는 장/절과 필요한 노드·선·단계·사례를 담는다. 절 ID로 강조 단계를 재구성한다. 방문 기록에는 문단 위치·줌·카메라·사이드바 열림·키보드 초점도 보존한다. 검색·포털 왕복, 뒤로/앞으로, 새 탭 직행, 실패 또는 취소 후 복귀를 구분해 검증한다.
- [ ] 사이드바에서 선행 개념·현재 개념·관련 개념·다음 학습·장애 사례의 관계를 구분한다. 닫기 버튼과 Esc로 실제로 닫히고 호출 지점으로 초점이 돌아와야 한다. 닫은 직후 자동 선택으로 다시 열리지 않아야 하며 같은 노드로 재개할 수 있어야 한다.
- [ ] 모바일은 지도 중심 65%, 균형 50%, 본문 중심 78%의 세 분할을 제공한다. 회전·분할 변경 후 현재 문단과 초점을 유지한다. 새 강조 단계는 가려진 대상만 화면 안으로 옮기며 사용자의 수동 확대를 매번 초기화하지 않는다. 두 손가락의 중점을 기준으로 확대하고 버튼·키보드 대안도 제공한다.
- [ ] P0에서는 기존 검색과 목차로 실제 수업에 도달할 수 있어야 한다. §6의 로딩 전환과 함께 §10의 통합 검색·공유 주소를 연결하고 같은 과제를 다시 검증한다. 최초 방문 과제 전에 대상 지도 이름이나 클릭 순서를 알려 주지 않는다.

- [ ] **해부도·상태 다이어그램의 사례 강조 누락(2026-12-28 발견)**: `src/graph.ts`의 `applyEvidence`는 그래프 지도에만 사례 강조를 적용한다. `src/anatomy-diagram.ts`와 `src/state-diagram.ts`에는 같은 메서드가 없어서 사례를 바꾸면 사이드바의 설명과 터미널만 바뀌고 지도는 그대로 남는다. 영향을 받는 지도는 해부도 7개와 상태 다이어그램 4개다. Kubernetes `ANAT-01`, `ANAT-02`, `ST-01`, Network `ANAT-01`, `ANAT-02`, `ST-01`, OS `ANAT-01`, `ANAT-02`, `ST-01`, `ST-02`다. `syncGraphOverlay`의 분기에 해부도와 상태 다이어그램용 `applyEvidence`를 추가한다. `highlightNodes`는 켜고 `faultNodes`는 장애 표시를 붙이며 나머지는 흐리게 처리한다. 항목을 직접 선택한 상태이면 선택을 우선한다. `tests/e2e/atlas.spec.ts`에 해부도와 상태 다이어그램에서 사례를 바꿀 때 활성 항목 집합이 달라지는 확인을 추가한다. 순서 다이어그램은 사례의 `highlightNodes`가 참여자이므로 이 항목에서 다루지 않는다.

**B 통과 조건**: 노드 → 선 → 설명 단계 → 하위 구조 → 상위 복귀가 마우스·키보드·모바일에서 모두 이어진다. 하위 지도가 없는 노드, 줌 진입 비활성화, 다른 주제 이동 실패, 사이드바를 닫고 같은 대상을 다시 고르는 경로도 확인한다.

## 4. P0 · C — 설계 의도부터 비교·진단까지 한 수업으로 (C12·C1·C2·C3)

**작업 위치**: 주제별 `book.json`·`elements.json`·`maps/<ID>.json`과 출처, `src/types.ts`, `src/book.ts`, `src/sidebar.ts`. 확인은 `tests/unit/validate.test.ts`, `tests/e2e/book-mode.spec.ts`, `tests/e2e/atlas.spec.ts`에서 한다. §7의 공통 품질 기준을 대표 수업부터 적용한다.

### 4.1 집필과 비교 원칙

- [ ] 각 수업은 ‘현장 문제 → 가장 단순한 해법과 한계 → 설계 의도 → 실제 구조와 동작 → 관찰 증거 → 한계와 대안’ 순으로 구성한다. 이 순서는 내용 검수 기준이다. 모든 노드에 여섯 개의 똑같은 소제목을 만들지 않는다.
- [ ] Service 예시: 재생성되는 Pod의 주소를 호출자가 직접 관리할 때 생기는 문제를 먼저 보여 준다. 접속 주소와 대상 목록을 분리하는 이유, 선택 조건과 실제 전달 방식, 갱신 지연과 Headless Service·직접 탐색의 차이까지 설명한다.
- [ ] 같은 요청·자원·장애 조건을 고정하고 하나의 변수를 바꿔 두 구조를 비교한다. 바뀐 노드·선·출력과 그대로인 요소를 표시한다. 독자가 어느 조건에서 다른 선택이 유리한지 말할 수 있어야 한다. 단순 비교표나 두 개의 정의를 나열하는 데 그치지 않는다.
- [ ] 입문에서는 ‘왜 필요한가’와 혼동하는 개념 한 쌍을, 실무에서는 정상·장애 출력과 다음 확인을, 심화에서는 내부 구현과 비용·반례를 다룬다. 답을 공개하기 전에 증거로 예상 결과를 고르게 한다. 새로운 상황에 적용하는 문제를 본문 예제와 분리한다.

| 주제 | 대표 비교 | 기존 지도 보강 때 함께 다룰 비교 |
|---|---|---|
| Kubernetes | selector 불일치와 Readiness 실패 | Deployment와 StatefulSet, Service·Ingress·Gateway, Readiness·Liveness·Startup |
| Network | 중복 ACK 기반 복구와 타이머 만료 | TCP·UDP·QUIC, L4·L7 분산, NAT와 프록시 |
| OS | TLB 미스와 페이지 폴트 | 프로세스와 스레드, Mutex·Semaphore·Spinlock, 가상·물리 메모리 |

### 4.2 첫 수업과 두 가지 확장 사례

**작업 위치**: 각 행의 지도 파일과 주제별 `book.json`, `elements.json`; `src/book.ts`, `src/sidebar.ts`, `tests/e2e/book-mode.spec.ts`, `tests/e2e/atlas.spec.ts`. 기존 지도·절 ID로 시작하고 별도 데모 앱을 만들지 않는다.

| 수업과 진입점 | 그림에서 따라갈 경로 | 정답을 가린 새 과제와 통과 기준 |
|---|---|---|
| `k8s/maps/C2-06.json` · `sec-c2-06-01`~`04` | Service 선택 조건 → EndpointSlice 갱신 → 전달 대상 → HTTP 검증. `C4-01`에서 패킷 전달 구현으로 내려간다. | Ready 3/3인데 요청 실패. Service selector만 변경해 ReplicaSet 교체와 분리한다. 조건 불일치와 Readiness 실패를 서로 다른 출력으로 제시한다. 독자가 주소·조건을 비교하고 수정 후 예상 대상 수와 응답을 설명한다. |
| `network/maps/DYN-03.json` · `sec-net-dyn-03` | 연결 수립 → 순번·ACK → 손실 감지 → 재전송. `C3-03`의 윈도와 `ST-01`의 종료 상태에 연결한다. | 정상 캡처와 손실 캡처를 비교한다. 중복 ACK를 이용한 복구와 타이머 만료를 구분할 증거를 고르고, 근거가 모자라면 다음 관찰값을 요청한다. |
| `os/maps/C2-04.json` · `sec-os-c2-04` | 가상 주소 → TLB·페이지 테이블 → 폴트 → 메모리 또는 저장소. `ANAT-01`, `DYN-03`으로 연결한다. | 캐시가 큰 정상 시스템과 실제 I/O를 기다리는 프로세스를 비교한다. TLB 미스·minor fault·major fault를 구분하고 I/O 지표와 함께 판단한다. |

- [ ] 각 수업에 핵심 질문 1개, 선행 개념, 본문, 3단 렌즈, 단계별 지도, 정상·장애 출력, 차이표, 예측 질문, 오답별 해설, 다음 지도를 준비한다. 원래 URL로 진입하고 다른 주제를 방문한 뒤 돌아오는 과정까지 한 수업으로 본다.

**C 통과 조건**: 같은 학생이 지도에서 동작을 추적한 뒤 다른 사례의 차이를 설명할 수 있는 형태로 문제와 정답 기준을 제출한다. B와 C를 세 수업에 따로따로 일괄 적용하지 않고, Service 한 수업에서 먼저 합친 다음 나머지 두 수업으로 옮긴다.

## 5. P0 · D — 스스로 찾는 능력과 이해도를 분리 검증 (C15·C11)

**검증 순서**: 먼저 빈 방문 기록에서 질문만 준다. 그다음에만 수업 URL 직행과 복귀를 별도 검사한다. 진행자가 알려 준 주소에서 문제를 풀었다고 첫 방문 탐색을 성공으로 기록하지 않는다.

**시험 자료**: [참가자용 과제 카드](../../reader-test/tasks.md)에서 한 번에 한 과제만 보여 준다. [진행자용 판정표와 익명 기록지](../../reader-test/record.md)는 참가자와 공유하지 않는다.

| 과제 | 시작 조건과 행동 | 개별 성공 조건 |
|---|---|---|
| 입문자의 첫 방문 | 홈에서 처음 배울 곳을 찾고 다음 순서로 이동 | 30초 안에 시작점을 발견하고, 현재 위치와 상위 구조를 자기 말로 설명 |
| 실무자의 개념 검색 | 용어만 주고 첫 화면에서 검색 | 30초 안에 올바른 주제의 개념 설명에 도달 |
| 실무자의 증상 탐색 | 첫 화면에서 시작하고, 지도명·노드명을 숨긴 증상만 제시 | 60초 안에 본문 해설을 보기 전 관련 하위 지도를 찾고 노드와 연결선으로 의심 구간과 이유를 설명 |
| 새 사례 이해 | **본문을 접은 채** 그림과 증거를 관찰하고 설명한다. 학습자가 인용한 노드와 연결선의 이름을 기록한다. | 입문자는 핵심 경로·인과와 §4의 대표 비교를 지도의 노드·선을 짚으며 설명하고, 실무자는 적어도 한 가설을 증거로 배제한 뒤 다음 확인과 회복 신호를 제시한다. 지도 없이 본문만으로 답한 경우는 통과로 기록하지 않는다. |
| 맥락 유지 | 다른 주제를 열고 뒤로 가기, 모바일 분할·회전과 사이드바 닫기 | 원래 문단·선택·확대·초점이 복원되며 도움 없이 학습을 재개 |

- [ ] 입문자 3명과 실무자 3명은 집필에 참여하지 않은 사람으로 모집한다. 첫 방문은 한 사람당 한 번만 측정하고 첫 수업을 분산한다. 실무자의 증상 과제를 용어 검색보다 먼저 주거나 서로 다른 개념으로 배정해 앞 과제가 답을 노출하지 않게 한다. 시간은 첫 화면이 조작 가능한 순간부터 잰다.
- [ ] 집단별 첫 방문 과제, 재개 과제, 실무자의 개념 검색과 증상 탐색은 각 3명 중 2명 이상이 도움 없이 통과한다. 개념 검색은 30초, 증상 탐색은 60초 이내에 끝내며 두 과제 모두 첫 화면에서 시작한다. 시작 화면과 시간 제한은 참가자마다 같게 유지한다. 세 대표 수업과 대표 수업이 아닌 무작위 지도 2개, 그리고 다섯 통합 경로의 이해 과제도 각각 집단별 3명 중 2명 이상이 통과해야 한다. 무작위 지도는 집필 전 대상을 고정해 두고, 퀴즈·해설 없이 본문만으로 절 과제를 푼다. 본문에 없는 조건이 필요하면 그 지도의 본문은 불합격으로 처리한다. 경로는 §8에서 만든 뒤 평가한다. 시범 수업 승인에 아직 만들지 않은 경로의 결과를 요구하지 않는다.
- [ ] 과제마다 학습자가 도착한 지도 ID와 인용한 노드·연결선 이름을 기록한다. 입문자와 실무자가 같은 지도에 도달했는지, 지도를 가린 조건에서 같은 문제를 다시 풀면 실패하거나 눈에 띄게 느려지는지를 확인한다. 두 조건의 차이가 없으면 지도가 학습에 기여하지 않은 것이므로 B를 다시 검토한다.
- [ ] 탐색 시간, 잘못 들어간 지도, 되돌아간 위치, 도움 요청, 오개념과 증거를 구분해 기록한다. 찾지 못하면 B를, 찾았으나 이해하지 못하면 C를, 사실이 모순되면 A를 수정한다. 어느 하나가 실패해도 다른 점수로 상쇄하지 않는다.
- [ ] 실패한 구간과 근거를 익명으로 남기고, 설명이나 그림을 고친 후 동등한 새 문제로 재검증한다. 표본은 형식 결정용이지 전체 이용자 효과의 통계적 증명이 아니다. 참여자가 없으면 ‘미검증’으로 남기며 자동 테스트로 대체하지 않는다.
- [ ] 첫 방문을 재검증할 때는 기존 참가자의 기억을 피하도록 새 참가자를 쓴다. 출시 전에는 실제 배포 후보에서 최초 방문과 모바일 재개를 다시 확인한다. 자동 회귀는 §3·§4에 명시한 E2E에 두고, 독자별 결과와 판정은 익명 검수 기록으로 보관한다.
- [ ] 첫 수업을 순서대로 읽는 동안 각 절의 자체 점검을 통과하는지 확인한다. 입문자 3명이 첫 수업의 절을 차례로 읽으며, 한 절에서 배운 기전 하나만으로 그 절의 예측 질문에 답한다. 점검에 실패한 절은 다음 절로 넘어가기 전에 수정한다. 절마다 중간 점검이 있는지는 `scripts/content-audit.ts`로 확인하고, 점검 없는 절은 수업 완료로 세지 않는다.

## 6. P0 병행 — 두 출력물과 배포 전환

**수정**: `package.json`, `scripts/build.ts`, `scripts/embed.ts`, `scripts/check-bundle.ts`, `scripts/serve.ts`, `template.html`, `src/app.ts`, `src/route.ts`, `.github/workflows/ci.yml`, `.gitignore`, `README.md`. **신규**: `src/loader.ts`, `tests/e2e/loading.spec.ts`, `tests/e2e/standalone.spec.ts`. 기존 `tests/unit/embed.test.ts`, `tests/unit/bundle.test.ts`, `tests/unit/route.test.ts`도 두 출력 형식에 맞춘다.

- [x] **웹**: `npm run build`로 `dist/index.html`, `topics/<id>.json`, `guides/<id>/<mapId>.json`, `search-index.json`, `manifest.json`을 만든다. 첫 주소의 주제만 읽고, 그래프의 연결선 설명과 노드 상세 해설은 해당 지도에서 둘 중 하나를 처음 열 때 함께 읽는다. 시퀀스 설명은 본문에 유지하고 검색 색인은 첫 검색어 입력 때 불러온다. 상대 경로를 사용하며 셸에 기록한 해시와 다른 파일은 사용하지 않는다.
- [x] **오프라인**: `npm run build:standalone`으로 `artifacts/atlas.html`을 만든다. 동일한 로더가 HTTP 대신 내장 자료를 읽는다. 네트워크를 차단한 `file://`에서 책·노드 해설·검색·지도·주제 이동을 확인했다. 외부 요청은 0건이었다.
- [x] **전환 상태**: 이전 본문과 선택은 요청이 끝날 때까지 유지한다. `AbortController`와 요청 식별자로 늦게 도착한 응답을 배제한다. 성공한 경우에만 선택·화면·방문 기록을 확정한다. 실패하면 같은 주소로 다시 시도하거나 취소할 수 있다. 첫 요청이 실패하면 요청한 주소를 보여 준다.
- [x] **예산**: 각 주제의 첫 지도와 대표 절에 빈 캐시로 직접 진입했다. 조작 가능한 화면까지의 자동 요청은 HTML과 주제 JSON 두 건뿐이다. gzip 합은 각 경로에서 **250,000바이트 이하**여야 한다. 2026-12-28 `5d0081d1` 기준 Kubernetes 237,052바이트, 네트워크 197,508바이트, 운영체제 203,502바이트였다.
- [x] **완전성·재현성**: 2MiB 단일 파일 검사 대신 웹 전송량과 오프라인 원본 복원을 검사한다. 연속 두 빌드의 파일 목록과 내용을 비교하고 디스크 파일도 대조한다. `5d0081d1`의 오프라인 파일은 2,646,955바이트로 이전 단일 파일보다 600,174바이트 늘었다.
- [x] **CI 구성**: 생성 파일 없이 두 출력물을 빌드했다. `dist/` 추적과 Git 차이 검사를 제거했다. 검증 작업에서 검사한 `dist/` 전체를 Pages 아티팩트로, 오프라인 파일을 `atlas-offline`으로 올리도록 바꿨다. 배포 작업은 체크아웃 없이 검증 작업의 아티팩트를 사용한다.
- [x] **로컬 회귀**: `/atlas/` 하위 경로, A→B→C의 역순 응답, 취소, 404, 잘못된 JSON, 이전 버전, 재시도, 뒤로 가기와 앞으로 가기를 검사했다. [기존 Pages](https://hee10k.github.io/atlas/)에서도 세 주제의 첫 지도와 `sec-c2-06-01`, `sec-net-c2-04`, `sec-os-c2-05`를 열어 기존 주소를 확인했다.
- [x] **배포 후 확인**: [Actions 실행 52208909145](https://github.com/hee10k/atlas/actions/runs/52208909145)에서 `github-pages`와 `atlas-offline`을 내려받았다. 두 HTML과 실제 Pages의 버전이 `9cb63ac0195b7834`로 일치했다. 브라우저에서 세 주제의 첫 지도와 위 세 절을 기존 주소로 열어 지도와 활성 절을 확인했다. 배포 실패 시에는 마지막 정상 웹 아티팩트 전체를 다시 배포한다. HTML만 되돌리지 않는다.

## 7. P1 · 기존 99개 완성 — A~D를 같은 단원에 적용

**작업 순서**: ① 허브의 절 경계·강조 대상을 먼저 결정한다. ② 주제별로 원래 절과 관련 지도·선·비교·문항을 한 묶음으로 고친다. ③ 조명과 사이드바 상태를 확인한다. ④ 기술 감수와 수업 형식 검증을 통과한 단원만 완료로 센다. 대표 수업 3개는 99개에 포함하며 중복 제작하지 않는다.

### 7.1 먼저 정할 13개 허브와 절 경계

| 주제 | 2~3단계로 나눌 허브 |
|---|---|
| K8s 6개 | `C3-01`, `C2-08`, `C2-05`, `C2-07`, `C2-09`, `C2-02` |
| Network 4개 | `C2-04`, `C2-05`, `C2-06`, `C3-06` |
| OS 3개 | `C2-04`, `C2-05`, `C2-06` |

- [x] 허브 13개의 기존 첫 절 주소를 유지하고, 핵심 경로 → 주변 구성 요소 → 필요한 경우 장애 비교 순으로 나눴다. 2026-12-30에 허브의 37개 절을 브라우저에서 직접 열어 주소와 강조 대상을 대조했다. 점진적 조명은 허브 외 21개 절을 합쳐 **58개 절**에 적용했다. 목표 40개 절을 넘었으며, 중복 없이 주제별로 Kubernetes 28개, 네트워크 16개, 운영체제 14개다.

**허브별 절 경계와 강조할 선** · 첫 열의 절 주소는 유지한다. `→`는 현재 지도에 있는 선의 방향이고, 쉼표는 서로 다른 분기다. 두 번째 단계부터는 앞 단계에서 무엇이 달라지는지 묻는다. 아래는 집필 기준이며 구현·독자 검증 완료 목록이 아니다.

| 주제/지도 · 첫 절 | 1단계: 핵심 경로 | 2단계: 비교할 경로 | 3단계가 필요할 때 |
|---|---|---|---|
| k8s/C3-01 · `sec-c3-01` | 쓰기 요청: `operator → apiserver → etcd` | 상태를 읽고 조정하는 주체: `scheduler → apiserver`, `cm → apiserver` | 저장 실패와 배치 지연을 구분한다. |
| k8s/C2-08 · `sec-c2-08` | 복제 수 유지: `dp_deploy → dp_rs → pod` | 고정된 신원과 노드별 배치: `dp_sts → pod`, `dp_ds → pod` | 완료되는 작업: `dp_cronjob → dp_job → pod` |
| k8s/C2-05 · `sec-c2-05` | 이름 질의와 서비스 호출: `pod → nw_dns`, `pod → nw_svc` | 규칙을 갱신하는 경로 `kproxy → apiserver`와 직접 전달하는 경로 `ingress → pod` | 이름 질의가 실패해도 주소로 호출되는지 확인한다. |
| k8s/C2-07 · `sec-c2-07` | 사용 요청: `pod → st_vol → st_pvc → st_pv` | 동적 할당: `st_pvc → st_sc → st_csi → st_backend` | 할당을 기다리는 경우와 마운트 실패를 구분한다. |
| k8s/C2-09 · `sec-c2-09` | 신원 확인과 권한 판정: `apiserver → sc_authn`, `apiserver → sc_authz` | 권한의 출처: `sc_authz → sc_binding → sc_role` | 인가 이후의 거부: `apiserver → sc_admission` |
| k8s/C2-02 · `sec-c2-02` | 기동 요청과 이미지 가져오기: `kubelet → cri → registry` | 기동된 대상과 전달 규칙: `kubelet → pod`, `kproxy → pod` | 런타임 응답 실패와 이미지 조회 실패를 구분한다. |
| network/C2-04 · `sec-net-c2-04` | 전달 단위: `app_socket → tcp_core`, `app_socket → udp_core` | 송신 한도: `tcp_core → cc_engine → nic_queue` | |
| network/C2-05 · `sec-net-c2-05` | 이름 확인과 보안 연결: `dns_client → tls_layer` | 요청을 넘기는 구간: `http_codec → rev_proxy → origin_app` | 인증서 오류와 상류 서버 응답 오류를 구분한다. |
| network/C2-06 · `sec-net-c2-06` | 외부 요청: `igw_edge → l4_transport → nacl_gate → sg_filter → priv_workload` | 내부에서 시작한 외부 연결: `priv_workload → nat_gw → igw_edge` | |
| network/C3-06 · `sec-net-c3-06` | 수신과 처리 예약: `nic_dma → ring_buffer → napi_softirq` | 앱이 읽기까지: `napi_softirq → sk_buff_core → socket_buf` | 링에서 버린 패킷과 소켓에서 기다리는 데이터를 구분한다. |
| os/C2-04 · `sec-os-c2-04` | 주소 변환과 예외 분기(기존 01·02절): `va_space → tlb_cache → page_table`, `page_table → page_fault` | 폴트 처리(03절): `page_fault → ram_frame`, `page_fault → page_cache` | 회수 압력(04절): `ram_frame → reclaim_oom` |
| os/C2-05 · `sec-os-c2-05` | 쓰기를 받아들이는 곳: `app_io → vfs_layer → page_cache` | 저장 장치까지의 경로: `page_cache → journal_fs → blk_nvme` | 이름을 지운 뒤에도 파일이 열린 경우: `app_io → vfs_layer` |
| os/C2-06 · `sec-os-c2-06` | 수신과 이벤트 처리: `net_client → irq_dma → epoll_loop` | 실행 제한을 관찰하는 곳: `epoll_loop → ns_cgroup → ebpf_diag` | |

OS 가상 메모리는 이미 네 절이므로 새 절을 중복 생성하지 않는다. 대표 수업 3개와 허브 13개, 주제별 시작 지도 3개를 `주제/지도`로 합치면 `os/C2-04`만 겹쳐 **18개**다. 승인 대상 목록은 그대로 두고, 기존 합계 16개를 18개로 바로잡았다.

### 7.2 본문·렌즈·비교를 함께 편집

**공통 작업 위치**: `content/topics/<주제>/book.json`, `elements.json`, `maps/<ID>.json`, `sources.json`, `scripts/validate.ts`. 검증: `tests/unit/content-audit.test.ts`, `tests/unit/validate.test.ts`, `tests/unit/bundle.test.ts`, `tests/e2e/book-mode.spec.ts`.

- [ ] §7.1에서 정한 경계를 기준으로 200자 미만 41절 → 200~299자 46절 → 나머지 25절 순으로 편집한다. 분할 전 원래 절 ID 기준으로 진행 상황을 세고, 파생 절은 별도로 검증한다.
- [ ] `sec-c3-05`, `sec-c2-04`, `sec-net-c3-05`, `sec-os-anat-02`부터 보강한다. 절 하나는 **기전(메커니즘) 하나**를 다루고, 현장 상황 → 동작의 인과관계 → 관찰 가능한 규모·조건 → 혼동하는 개념의 차이를 3~4단락에 담는다. 기전이 둘 이상이면 §3.3의 주소 보존 규칙에 따라 절을 나눈다. 숫자가 필요 없는 절은 억지 수치 대신 조건이나 반례를 쓴다.
- [ ] **본문 합격은 분량이 아니라 내용으로 판정한다.** 네 요소(현장 상황, 인과관계, 규모·조건, 혼동 구분)가 모두 채워지고, 단락마다 새로운 주장·근거·조건이 하나 이상 있으면 통과한다. 정의 나열이나 같은 문장을 바꿔 반복해 분량을 채운 절은 불합격이다. 글자 수는 3~4단락 구성과 420~650자를 권장 범위로 남기고, 평균·최솟값은 추적 목표로만 사용한다. 신규 지도 본문도 같은 내용 기준을 적용한다.
- [ ] **입문**: 일상 비유와 비유가 성립하지 않는 경계를 설명한다. K8s 39/41개의 같은 종결 문형을 의미에 맞춰 고친다. 금지 약어가 든 아래 비유를 우선 교정하고 전수 검사한다. 명령어·정식 용어 섹션까지 금지 규칙을 적용하지 않는다.
- [ ] **실무**: 무엇을 확인할지 → 실제 또는 재현용 출력 → 판독 → 다음 조치 → 회복 신호를 제시한다. `predictQuestion`과 `predictHint`를 기존 55절에서 최소 100절로 늘리고, 기존 `caseId` 누락 35절 중 최소 20절을 실제 사례에 연결한다. 새 절의 사례 링크는 같은 지도에 존재해야 한다.
- [ ] **심화**: 자료구조·알고리즘, 공식 스펙·RFC, 운영상 절충점·예외 중 둘 이상을 담는다. 지도와 노드의 `deepNote`를 모두 작성하되 요약의 반복은 불합격이다. 렌즈를 바꿔도 선택·줌·읽던 위치를 유지한다.

| 주제 | 입문 비유 정비 대상 | 심화 누락 지도와 노드 |
|---|---|---|
| K8s | `C2-09`, `C2-11`, `C3-13`; `sc_enc` | `C1-01`, `C2-01~04`, `C2-07`, `C2-09`, `C3-01`, `C3-08`, `C3-12`, `DYN-01~09` 및 노드 103개 |
| Network | `C2-08`, `C3-02`, `C3-04`, `C3-07`, `C4-03`, `DYN-02`, `DYN-04~05`; `network_fabric`, `edge_gateway`, `isp_bgp`, `l7_proxy`, `nat_engine`, `http_codec`, `quic_tls0` | `C1-01`, `C2-01`, `C3-01`, `C3-04~05`, `C4-01~02`, `DYN-01~06` 및 노드 60개 |
| OS | `ANAT-01`, `C2-07`, `C3-07~08`; `pmd_pte`, `false_share_numa` | `ANAT-01~02`, `C1-01`, `C2-01`, `C2-03`, `C2-05~06` 및 노드 43개 |

### 7.3 정상·장애 증거와 퀴즈

- [ ] 사례에 정상·장애·복구 유형을 명시한다. `evidence.length >= 2`만 검사하지 말고 지도마다 정상 1건과 장애 1건 이상을 보장한다. 장애마다 `diff`에 관측값의 전후 차이·해석을 한 행 이상 기록한다. 출력·강조 대상·차이표·설명·다음 확인이 모순되면 실패다.
- [ ] Network `DYN-01`은 ARP 무응답, `DYN-02`는 매핑 또는 반환 경로 이상, `DYN-04`는 이름 해석이나 인증서 실패를 추가한다. `DYN-03`은 이미 재전송, `DYN-05`는 이미 블랙홀 사례이므로 각각 손실 없는 정상 전송과 정상 PMTUD를 짝으로 넣는다. 기존 사례의 장애 구간에는 차이표를 붙인다.
- [x] Network `C2-06/net-c2-06-mtu`: 경로 한도 알림을 호스트가 거부한 경우와 다시 허용한 경우의 차이표를 추가했다. 여섯째 편집분에서 정상·장애·복구 출력을 대조했다.
- [ ] 남은 차이표 5건: Network `DYN-06/net-dyn-06-fw`, `DYN-06/net-dyn-06-dns`, `ST-01/net-st-01-timewait`, `ST-01/net-st-01-closewait`, OS `DYN-06/os-dyn-06-dstate`. 정상적인 TIME_WAIT 자체를 장애로 가르치지 않는다.
- [ ] 지도 대표 퀴즈와 절 퀴즈를 분리 집계한다. 대표 퀴즈는 K8s 13→26, Network 6→18, OS 4→17로 **최소 38개 전환, 61/99개 이상**을 달성한다. 신규 15개는 모두 추론형으로 작성한다. 출시 시 전체 76/114개 이상과 각 주제 60% 이상을 모두 만족한다.
- [ ] 짧은 로그·명령 출력·증상 1~2줄을 읽어야 후보를 좁히거나 다음 확인을 고를 수 있어야 한다. 단서를 가려도 답을 고를 수 있으면 회상형이다. `Pending` 정의 대신 이벤트로 자원 부족과 배치 제약을 구분하게 한다. 네 보기 각각의 `choiceExplanations`에서 해당 단서로 채택·배제하는 이유를 설명한다.
- [ ] `kubectl get/describe/events`, 502·403, `ss -ti`, `tcpdump`, `dig`, MTU·TLS, `vmstat`, `iostat -x`, `ps -eLo`, `free -h`, `dmesg`, D 상태·False Sharing·OOM을 주제별로 배분한다. 주제별 정답 위치 최대 비중과 최장 보기가 정답인 비중은 기존 **35% 이하**를 유지한다. 상투적인 공통 접두어와 정답 길이 단서는 제거한다.

- [ ] **단원 승인**: §4의 주제별 비교를 빠짐없이 적용한다. 집필과 분리된 검수 실행에서 지도와 선을 이용해 정상·장애 경로를 재구성하고, 해설을 가린 상태에서 단서를 바꾸면 정답이나 다음 판단이 달라지는지 확인한다. §5의 독자 시험은 대표 수업·통합 경로에 적용한다.
- [ ] **핵심 지도 별도 기준**: 대표 수업 3개와 §7.1의 13개 허브, 그리고 각 주제의 시작 지도(`C1-01`)를 **핵심 지도 18개**로 지정한다. 핵심 지도는 평균과 관계없이 다음을 모두 충족해야 한다. 정상·장애·복구 사례, 장애 차이표, 입문·실무·심화 설명, 본문의 네 요소, 추론형 대표 퀴즈, 지도 단계 강조, 선수·후속 연결, 기술 검수 완료. 핵심 지도 하나가 미달이면 §12의 해당 항목과 별개로 출시를 보류한다.

#### 첫 편집분 기술 검수 기록 · 2026-12-28

집필본 `889c266d5a`에서 세 주제의 AI 기술 검수자가 수정할 점 다섯 가지를 찾았다. 아래 판정은 수정본 `7f476f1837`의 기술적 정확성에 한한다. 공식 구현과 설명용 출력을 대조했으며, 실제 클러스터나 커널에서 장애를 재현한 결과가 아니다. **독자 시험과 사용자 승인은 미검증**이다. 다음 출처 ID의 URL·문서 절·버전·확인일은 주제별 원장에 기록했다.

- [Kubernetes 출처](../../../content/topics/k8s/sources.json) · `k8s/C3-05` · `sec-c3-05` · Kubernetes v1.34.0 · KubeletProof **재검수 통과**. 정상 조회가 시작된 지 정확히 3분이면 통과하고, 3분을 넘기면 실패한다. 이벤트 스트림 오류가 5회 누적돼 일반 조회로 복귀하면 기준이 10분에서 3분으로 돌아온다.
  - PLEG 조회·복귀와 `c3-05-pleg`: `k8s-pleg`, `k8s-kubelet`, `k8s-evented-pleg`.
  - 정상·복구 사례와 퀴즈 ③: `k8s-runtime-health`, `k8s-node-conditions`, `k8s-node-monitor`, `k8s-node-print`. Lease도 끊기고 Ready가 Unknown이라면 통신과 상태 보고부터 확인한다.
  - Pod별 조율·마운트·프로브·보고: `k8s-pod-workers`, `k8s-volumes`, `k8s-probes`, `k8s-probe-worker`, `k8s-container-actions`, `k8s-pod-status`. 디스크 압박과 `c3-05-eviction`: `k8s-eviction`, `k8s-eviction-signals`.
- [네트워크 출처](../../../content/topics/network/sources.json) · `network/C2-04` · Linux 6.12, iproute2 6.12.0 · TransportProof **재검수 통과**. 마지막 세그먼트를 탐색용으로 다시 보낸 경우 확인 응답이 오기 전에도 `retrans`의 앞 숫자가 0일 수 있다.
  - `sec-net-c2-04`와 `net-c2-04-boundary`에서 비교한 메시지 경계 및 스트림: `tcp.stream`, `udp.datagram`, `quic.streams`. 소켓 포트와 장치 큐: `linux.ports`, `linux.xps`.
  - `sec-net-c2-04-window`의 일반 전송 한도: `tcp.windows`, `linux.tcp-output`. 수신 윈도가 4,000바이트라면 미확인분 3,000바이트를 빼고 1,000바이트가 남는다.
  - `net-c2-04-ss`, `net-c2-04-retrans`, `net-c2-04-recovered`와 지도 퀴즈 ③: `linux.tcp-info`, `linux.tcp-retrans`, `iproute2.ss`. 누적값이 그대로여도 확인받은 바이트가 늘면 전송이 진행된 것이다.
- [운영체제 출처](../../../content/topics/os/sources.json) · `os/C2-04` · `sec-os-c2-04`부터 네 절 · Linux 6.12, procps-ng 4.0.6 · MemoryProof **재검수 통과**. `vmstat b`의 집계 단위와 `ps`의 열 이름을 고치고, OOM 최초 후보와 주소 공간을 공유해 함께 종료될 수 있는 프로세스를 구분했다.
  - 01·02절 주소 변환과 예외: `linux-page-tables`, `linux-mm-concepts`, `linux-mmap`, `linux-mm-fault`, `linux-filemap-fault`, `linux-proc-vmstat`.
  - 03절 `os-c2-04-minor`, `os-c2-04-major`와 퀴즈 ②: `linux-proc-stat`, `procps-ps`, `procps-ps-output`, `procps-vmstat`, `procps-vmstat-output`, `linux-iowait`, `linux-psi`, `linux-proc-io`. 호스트 대기 지표만으로는 지연된 스레드를 특정할 수 없다.
  - 04절 `os-c2-04-cache-ok`, `os-c2-04-oom`: `linux-mem-available`, `linux-proc-meminfo`, `procps-free`, `linux-oom-kill`, `linux-cgroup-memory`. 파일 페이지 1,000개와 하한 워터마크 합 100개를 가정하면 가용량에 반영하는 파일 페이지는 900개다.

#### 둘째 편집분 기술 검수 기록 · 2026-12-28

집필본 `ae16a824`에서 세 주제의 AI 기술 검수자가 수정할 점을 찾았다. 아래 판정은 수정본의 기술적 정확성에 한한다. 검수자는 공식 구현 소스와 설명용 출력을 대조했고, 집필자는 셸 동작만 로컬에서 재현했다. **독자 시험과 사용자 승인은 미검증**이다. 다음 출처 ID의 URL·문서 절·버전·확인일은 주제별 원장에 기록했다.

- [Kubernetes 출처](../../../content/topics/k8s/sources.json) · `k8s/C2-04` · Kubernetes v1.34.0 · PodStructureProof **재검수 통과**. `sh -c`에 명령이 하나뿐이면 셸이 그 명령으로 교체되어 앱이 1번이 되고, `&&`나 `;`으로 명령을 잇으면 셸이 1번으로 남아 SIGTERM을 자식에게 넘기지 않는다.
  - 01·02절 `sec-c2-04-init`, `sec-c2-04-sidecar`와 퀴즈: `k8s-docs-init-containers`, `k8s-docs-sidecar-containers`, `k8s-api-pod-v1`. 아직 시작하지 않은 Init의 `started`는 false로 취급되지만 jsonpath 출력에는 `null`로 보인다. describe의 컨테이너 블록은 `Container ID`, `Image`, `Image ID`, `State`, `Last State`, `Ready`, `Restart Count` 순서로 출력된다.
  - 03절 `sec-c2-04-pid1`: `k8s-docs-pod-lifecycle`, `k8s-docs-share-process-namespace`. 종료 신호는 컨테이너의 1번 프로세스에게 간다.
  - 04절 `sec-c2-04-recover`와 `c2-04-*` 사례: `k8s-docs-init-containers`, `k8s-docs-pod-lifecycle`. 볼륨 마운트 실패는 `Unable to attach or mount volumes`로 시작하는 FailedMount 이벤트로 남고, Init의 재시도 횟수는 `RESTARTS`에 합산된다.
- [네트워크 출처](../../../content/topics/network/sources.json) · `network/C3-05` · Amazon VPC User Guide, AWS CLI v2 · VpcFilterProof **재검수 통과**. NACL은 상태를 저장하지 않으므로 응답의 임시 포트 범위도 아웃바운드에서 따로 허용해야 한다.
  - 01·02절 `sec-net-c3-05`, `sec-net-c3-05-tcpdump`와 `net-c3-05-*` 사례: `aws.nacl-basics`, `aws.nacl-ephemeral-ports`, `aws.security-groups`, `aws.nacl-examples`, `aws.cli-create-network-acl-entry`. `create-network-acl-entry`에서 `--egress`는 필수 인자다.
- [운영체제 출처](../../../content/topics/os/sources.json) · `os/ANAT-02` · Linux v6.12 · ContainerAnatomyProof **재검수 통과**. 컨테이너 상한 OOM과 호스트 OOM은 `oom-kill:` 로그의 `constraint` 값으로 구분한다.
  - 02절 `sec-os-anat-02-oom`과 `os-anat-02-memmax`, `os-anat-02-hostoom`: `linux-oom-kill`, `linux-memcontrol-oom`, `linux-oom-kill-constraint`, `linux-cgroup-memory`. `oom-kill:` 줄이 `Killed process` 줄보다 먼저 찍히고, `oom_memcg=` 또는 `global_oom`과 `task_memcg=`가 이어진다. 호스트 OOM으로 종료된 컨테이너의 `memory.events`에는 `max`와 `oom`이 0인 채 `oom_kill`만 1이 될 수 있다.
  - 01·03절 `sec-os-anat-02`, `sec-os-anat-02-layers`와 `os-anat-02-inspect`: `linux-proc-pid-status`, `linux-pid-namespaces`, `linux-cgroup-procs-path`. `NSpid`는 읽는 쪽 네임스페이스부터 안쪽 순서로 적힌다.

#### 셋째 편집분 기술 검수 기록 · 2026-12-28

[운영체제 출처](../../../content/topics/os/sources.json) · `os/C2-05` · 집필본 `ab205a0a`, 수정본 `14dfe852` · StorageProof **재검수 통과**. 검수자는 Linux v6.12 구현과 문서, Linux man-pages 6.20, lsof 4.99.7, GNU coreutils의 df 9.13과 du 9.12를 대조했다. df는 접속 지연으로 내려받아 둔 공식 원문을 사용했다. 장애 수치는 설명용 예시이며 실제 장치에서 측정한 값이 아니다. **독자 시험과 사용자 승인은 미검증**이다.

- `sec-os-c2-05`: `linux-vfs`, `linux-write-man`. 4MiB를 요청해 2MiB가 반환되면 남은 2MiB를 이어 쓴다. 양수 반환만으로 전체 쓰기나 저장 장치 기록이 끝났다고 판단하지 않는다.
- `sec-os-c2-05-persist`: `linux-ext4-journal`, `linux-blk-mq`, `linux-fsync-man`. 02절 문제는 출력 없이도 답을 고를 수 있어 고쳤다. 파일 동기화만 성공했으면 ③, 파일 동기화가 빠졌으면 ①, 부분 쓰기면 ②, 파일과 상위 디렉터리 동기화까지 모두 성공했으면 ④다.
- `os-c2-05-buffered`, `os-c2-05-dirty-stall`, `os-c2-05-dirty-recovered`: `linux-proc-meminfo`, `linux-sysctl-vm-dirty`, `linux-writeback`. Dirty와 Writeback은 순간값이다. 쓰기 지연과 함께 늘어도 장치 포화나 저널 지연을 단정하지 않는다.
- `sec-os-c2-05-unlinked`, `os-c2-05-unlinked`, 지도 퀴즈 ④: `linux-unlink-man`, `lsof-plus-l1`, `gnu-df`, `gnu-du`. 링크 수가 0이어도 프로세스가 파일을 열어 두면 블록이 남는다. `SIZE/OFF`와 실제 할당량은 구별한다.

#### 넷째 편집분 기술 검수 기록 · 2026-12-28

[운영체제 출처](../../../content/topics/os/sources.json) · `os/C2-06` · 집필본 `943f57b`, 수정본 `0249bc5` · EventLoopProof **재검수 통과**. 검수자는 Linux man-pages 6.20의 epoll(7), epoll_wait(2), getrlimit(2), accept(2)와 Linux 6.12의 NAPI 문서, `fs/eventpoll.c`, cgroup v2 문서, BPF 문서 색인을 대조했다. 재현용 출력의 수치는 검수자가 서로 모순이 없는지 계산해 확인했으며 실제 부하에서 측정한 값은 아니다. **독자 시험과 사용자 승인은 미검증**이다.

- `sec-os-c2-06`과 01절 퀴즈: `man7-epoll`, `man7-epoll-wait`, `linux-napi`, `linux-eventpoll`. 에지 트리거에서는 덜 읽은 데이터만으로 다시 알림이 온다고 가정하지 않는다. 논블로킹 소켓에서 `EAGAIN`과 연결 종료를 구분한다.
- `sec-os-c2-06-limit`과 02절 퀴즈: `man7-getrlimit`, `man7-prlimit`, `linux-cgroup-pids`, `linux-bpf-docs`. 소프트 한도 아래에 빈 파일 서술자 번호가 없으면 `accept`는 -1을 반환하고 `errno`를 `EMFILE`로 설정한다. 특권 없이 하드 한도까지 소프트 한도를 올릴 수 있다. `pids.max`를 넘기는 `fork`나 `clone`은 실패한다.
- `os-c2-06-throttle`, `os-c2-06-limit-cpu-recovery`: `nr_throttled`는 실행이 제한된 기간 수, `throttled_usec`은 CPU별 실행 큐가 제한된 시간의 합이다. 개별 요청의 지연 시간과 다르다. 넷째 편집분에서는 복구 사례의 누적값이 0으로 돌아가는 오류를 놓쳤다. 정정 근거는 다음 검수 기록에 남긴다.
- `os-c2-06-limit-fd-exhausted`, `os-c2-06-limit-fd-recovery`: `man7-getrlimit`. `/proc/<pid>/limits`의 `Max open files` 줄은 소프트 한도, 하드 한도, 단위 순으로 출력된다. 한도는 프로세스마다 있으므로 장애 표시를 `ns_cgroup`이 아니라 `epoll_loop`에 붙인다.

#### 다섯째 편집분 기술 검수 기록 · 2026-12-28

검수 반영본 `deb7be2` · 8개 절, 사례 15개, 퀴즈 11개. 집필과 별도로 검수자가 공식 문서와 구현을 대조했다. 출력은 판독 연습용이며 실제 클러스터나 서버에서 측정한 값이 아니다. **독자 시험과 사용자 승인은 미검증**이다.

- [Kubernetes 출처](../../../content/topics/k8s/sources.json) · `k8s/C3-01` · PlaneProof **통과**, 앞뒤 지도 연결 **재검수 통과**. v1.34 문서와 v1.34.0 구현의 `k8s-cp-` 출처 24개, `k8s-node-print`, `k8s-kubelet`, `k8s-docs-pod-lifecycle`을 대조했다. `k8s-cp-timeout`, `k8s-cp-probe`, `k8s-cp-not-found`에 따라 시간 초과와 etcd 검사만으로 쓰기 결과를 단정하지 않는다. 연결이 복구되고 원래 요청이 끝난 뒤 같은 위치에서 다시 조회한다. `k8s-cp-fit`, `k8s-cp-bind`에 따라 최근 배치 실패 이벤트와 현재 노드 이름을 함께 읽고 배정과 기동을 구분한다.
- [네트워크 출처](../../../content/topics/network/sources.json) · `network/C2-05` · ProxyProof **재검수 통과**. `dns.resolver`, `tls.sni`, `tls.handshake`, `tls.identity`, `curl.verify`, `http.gateway`, `http.h2`, `aws.alb-502`, `nginx.retry`를 대조했다. RFC 8446 §2·§4.2에 따라 TLS 1.3 서버가 인증서보다 먼저 `EncryptedExtensions`에서 ALPN 선택 결과를 알리도록 선 세 곳의 설명을 고쳤다. 초기 데이터가 없는 새 연결에서 이름 검증에 실패한 경우와, 프록시가 상류 연결을 한 번 시도했다가 거절당해 502를 보낸 경우를 구분한다.
- [운영체제 출처](../../../content/topics/os/sources.json) · `os/C2-06` · CpuCounterProof **재검수 통과**. Linux 6.12의 `linux-napi`, `linux-eventpoll`, `linux-cgroup-pids`, `linux-cpu-stat`, `linux-cfs-counters`, `linux-cpu-stat-show`와 man-pages 6.20의 `man7-epoll`, `man7-epoll-wait`, `man7-getrlimit`, `man7-accept`, `man7-proc-pid-fd`를 대조했다. 같은 그룹의 `nr_throttled`는 장애 구간에 371에서 412로 늘고 복구 구간에는 412로 유지된다. `do_sched_cfs_period_timer`는 기간 경계에서 집계한다. `do_sched_cfs_slack_timer`가 남은 시간을 재분배해 제한이 도중에 풀리면 `throttled_usec`만 늘 수 있다. 파일 서술자 한도 사례에서는 `accept`의 반환값과 `errno`를 구분한다.

#### 여섯째 편집분 기술 검수 기록 · 2026-12-29

두 단원의 5개 절과 사례 10개, 퀴즈 7개를 집필과 별도로 검수했다. 사례의 출력은 판독 연습용이며 실제 클러스터나 AWS 환경에서 측정한 값이 아니다. **독자 시험과 사용자 승인은 미검증**이다.

- [Kubernetes 출처](../../../content/topics/k8s/sources.json) · `k8s/C2-08` · `2a12049` · WorkloadProof **재검수 통과**. Kubernetes v1.34 문서 `k8s-cp-deploy`, `k8s-cp-rs`, `k8s-docs-pod-lifecycle`, `k8s-wl-probe`와 v1.34.0 구현 `k8s-node-print`, `k8s-cp-replicas`, `k8s-cp-active`, `k8s-wl-rolling`을 대조했다. 준비된 세 개가 모두 이전 버전일 수 있다. 새 버전의 준비 실패 사례에서 이전 복제본을 줄일 수 있는 수는 4 − 3 − 1 = 0이다. API 서버에 요청을 보내는 운영자와 각 컨트롤러를 구분했다.
- `k8s-wl-statefulset`, `k8s-wl-daemonset`으로 복제본의 순번과 대상 노드 수를 비교했다. `k8s-wl-cron-jobs`, `k8s-wl-cronctl`, `k8s-wl-job`, `k8s-wl-jobctl`로 예약 기록과 실행별 최종 조건을 구분했다. `manageJob`에서 `parallelism`은 활성 Pod의 목표 수에 두는 상한이다. 종료 중인 Pod과 대체 Pod이 겹치면 실제 실행 수는 이를 넘을 수 있어 해설을 고쳤다.
- [네트워크 출처](../../../content/topics/network/sources.json) · `network/C2-06` · `e85e779` · VpcProof **통과**. AWS 공식 문서 `aws.igw`, `aws.vpc-routes`, `aws.elb-routing`, `aws.nlb-targets`, `aws.nlb-client-ip`, `aws.nlb-acls`, `aws.nlb-sg`와 RFC 9293 `tcp.handshake`를 대조했다. 고객 주소를 보존한 TCP 연결에서 서버가 첫 응답을 보내도 대상 서브넷의 송신 규칙이 고객의 임시 포트로 가는 패킷을 막을 수 있다.
- `aws.nat-addresses`, `aws.nat-basics`, `aws.path-mtu`와 RFC 791 `ipv4.header`, RFC 1191 `ipv4.pmtu`, RFC 8085 `udp.message-size`를 대조했다. 별도 발신 경로에서 외부 라우터 설정과 ICMP 알림으로 한도 1,400바이트를 확인했다. 복구 후에도 첫 1,500바이트 패킷은 버려진다. 이번에는 호스트가 알림을 받아 앱이 데이터 1,472바이트를 1,372바이트와 100바이트로 나눠 보낸다.

#### 일곱째 편집분 기술 검수 기록 · 2026-12-29

두 단원의 6개 절, 사례 10개, 퀴즈 8개를 집필과 별도로 검수했다. 실제 클러스터나 장치의 측정값이 아니라 조건을 바꿔 비교하는 교육용 기록이다. **독자 시험과 사용자 승인은 미검증**이다.

- [Kubernetes 출처](../../../content/topics/k8s/sources.json) · `k8s/C2-05` · `e3e88e7` · ServicePathProof **재검수 통과**. Kubernetes v1.34 문서와 v1.34.0 구현의 `k8s-net-dns`, `k8s-net-net`, `k8s-net-svc`, `k8s-net-ing`, `k8s-net-gateway`, `k8s-net-proxy`, `k8s-net-ep`, CNI 규격 1.1.0의 `k8s-net-cni`를 대조했다. 다음 절에서는 `k8s-docs-pod-lifecycle`에 따라 Pod 교체와 컨테이너 재시작을 구분하고, 준비된 주소로만 새 연결을 보내는 설명을 종료 중인 대상이 없는 기본 설정에 한정했다.
- Traefik v3.5.0의 `k8s-net-traefik`에서 일반 Service의 `nativeLB` 설정에 따라 접속 대상이 Pod 주소와 ClusterIP로 갈린다. CoreDNS v1.12.1의 `k8s-net-core`, `k8s-net-watch`와 curl 8.14.1의 `k8s-net-resolve`, `k8s-net-errors`, `k8s-net-output`을 대조했다. `--resolve`로 Host·경로·포트를 유지해 DNS 무응답과 대상이 없는 경우를 구분했다. `ignore empty_service`를 켜면 준비된 대상이 없을 때 이름 조회도 실패할 수 있다.
- [네트워크 출처](../../../content/topics/network/sources.json) · `network/C3-06` · `9ad5f9e` · RxPathProof **통과**. Linux 6.12의 `linux.rx-dma`, `linux.rx-stats`, `linux.napi`, `linux.skb`, `linux.igb-rx`, `linux.igb-drops`, `linux.igb-ethtool`을 대조했다. `igb` 0번 큐의 누적 폐기는 40건에서 52건으로 늘고 복구 뒤에도 52건이다. 가용 항목이 소진된 시점은 별도 모형으로 제시했다. 장치 전체 통계나 캡처에 패킷이 없다는 사실만으로 특정 링의 고갈을 단정하지 않는다.
- `linux.tcp-queue`, `linux.tcp-recv`, `linux.tcp-diag`, `linux.inet-accept`, `linux.accept-backlog`와 iproute2 v6.12.0의 `iproute2.ss-queues`를 대조했다. `Recv-Q`는 사례의 ESTAB 행에서는 읽지 않은 바이트 수이고 LISTEN 행에서는 수락을 기다리는 연결 수다. 앱이 읽기를 재개한 구간에서는 이전 잔량과 새 데이터가 각각 8,192바이트여서 총 16,384바이트를 읽었다.

#### 여덟째 편집분 기술 검수 기록 · 2026-12-30

[Kubernetes 출처](../../../content/topics/k8s/sources.json) · `9d8c563` · 3개 단원의 9개 절, 사례 15개, 퀴즈 12개를 집필과 별도로 검수했다. Kubernetes v1.34 문서와 v1.34.0 구현을 기준으로 삼았다. 출력은 실제 환경의 측정값이 아니라 조건을 바꿔 비교하는 교육용 기록이다. **독자 시험과 사용자 승인은 미검증**이다.

- `k8s/C2-07` · StorageProof-2 **통과**. `k8s-storage-volumes`, `k8s-storage-pv`, `k8s-storage-class`, `k8s-storage-binder`, `k8s-storage-helpers`, `k8s-storage-controller`, `k8s-storage-lister`, CSI external-provisioner v5.3.0의 `k8s-storage-provisioner`를 대조했다. 지연 할당에서는 사용할 Pod이 없어 기다릴 수 있다. 반면 이 사례에서는 일치하는 기존 PV가 없고 요청한 클래스도 등록되지 않아 할당에 실패했다.
- `k8s-storage-mount`, `k8s-storage-message`, `k8s-storage-events`, `k8s-storage-publish`, `k8s-storage-columns`, util-linux 2.41.1의 `k8s-storage-findmnt`를 대조했다. PVC가 Bound여도 노드에서 `NodePublishVolume`을 거부하면 앱이 시작되지 않는다. 복구 뒤에는 예전 실패 이벤트가 아니라 컨테이너의 현재 `/data` 마운트를 확인했다.
- `k8s/C2-09` · AccessProof **재검수 통과**. `k8s-policy-authn`, `k8s-policy-authz`, `k8s-policy-rbac`, `k8s-policy-least`, `k8s-policy-sa`, `k8s-policy-resolve`, `k8s-policy-match`를 대조했다. 역할의 종류는 `ClusterRole`, 이름은 `notice-writer`로 바로잡았다. 이 역할을 참조하는 RoleBinding은 `lab` 안에서만 허용 근거가 된다.
- `k8s-policy-admission`, `k8s-policy-quota`, `k8s-policy-audit`, `k8s-policy-decision`, `k8s-policy-message`, `k8s-policy-check`, `k8s-policy-create`를 대조했다. 대상이 `demo`이면 인가에서 거절한다. `lab`에서는 인가가 허용돼도 기존 2개에 1개를 더하면 상한 2개를 넘는다. 응답은 둘 다 403이므로 인가 결정과 거부 문구를 함께 읽는다.
- `k8s/C2-02` · RuntimeProof **재검수 통과**. `k8s-worker-images`, `k8s-worker-cri`, `k8s-worker-pull`, `k8s-worker-image-api`, `k8s-worker-start`, `k8s-worker-events`, `k8s-worker-runtime`, `k8s-worker-pod`, OCI Distribution Specification v1.1.1의 `k8s-worker-manifest`를 대조했다. 런타임이 응답하지 않아 태그 조회를 시작하지 못한 경우와 조회에 404가 돌아온 경우를 구분했다.
- `k8s-worker-slices`, `k8s-worker-endpoint`, `k8s-net-proxy`를 대조했다. 사용하지 않는 iptables 체인에는 이전 주소가 남을 수 있다. 대표 퀴즈에는 결제 Service로 들어오는 새 연결이 실제로 이전 주소로 전달되는 경로를 명시했다.

### 7.4 대표 수업 실습

- [ ] 세 대표 수업마다 독자가 직접 실행해 보는 실습을 하나 둔다. 실습은 그 수업의 정상 상태를 만들고, 장애를 일으키고, 확인 명령으로 원인을 좁히고, 복구하는 순서로 구성한다.
- [ ] 실습 환경은 읽기만 하는 사이트를 유지한다. 로컬 클러스터 또는 공개 샌드박스에서 실행할 수 있는 명령과 예상 출력을 제시하고, 실행할 수 없는 독자는 제공되는 가상 터미널로 같은 출력을 따라간다.
- [ ] 각 실습에는 실행할 명령, 예상 출력, 출력이 다를 때 확인할 조건, 실습 후 스스로 점검할 문제를 붙인다. 실습에서 다루는 장애는 같은 수업의 정상·장애 사례와 같은 것이어야 한다.

## 8. P1 · E — 선수 지식과 통합 학습 경로 (C10·C6)

- [ ] 포털을 늘리기 전에 각 단원의 출발 질문과 필요한 선행 개념을 정한다. 예를 들어 conntrack에서 TCP 상태·IP·포트로 돌아가거나 NAT·방화벽과 비교하고 Kubernetes Service 전달로 이어갈 수 있어야 한다. 선수·관련·다음 관계는 섞지 않는다.
- [ ] 경로를 설계할 때 먼저 기존 99개로 완주해 본다. 없는 개념은 §9의 지도에 연결할 항목으로 기록한다. 최종 검증은 신규 지도를 합친 뒤 다시 한다.

**작업 위치**: `content/paths.json` 신설, 주제별 `book.json`, `elements.json`, `src/model.ts`, `src/book.ts`, `src/sidebar.ts`, `src/route.ts`. 검증: `tests/unit/model.test.ts`, `tests/e2e/book-mode.spec.ts`, `tests/e2e/loading.spec.ts`.

- [ ] `결제 요청 100ms의 여정`을 세 책의 마지막에 연결한다. 같은 원고·시간표를 공유하고, 출발한 책으로 복귀시킨다. 공통 원고를 지도 3개로 세지 않는다. 첫 연결/재사용, DNS 캐시, 외부 QUIC·TLS 1.3 종료 위치, Gateway의 업스트림 선택, Service DNAT 사용 여부, epoll과 저장소 동기화 가정을 밝힌다.
- [ ] 설명용 한 경로의 예산 예시: 이름 확인 5ms + 연결 15ms + 게이트웨이·전달 5ms + 앱 처리 25ms + 저장 확인 30ms + 응답 20ms = 100ms. 직렬 구간만 합산한다. 연결 재사용 시 생략되는 구간과 `fdatasync`를 기다리는 경로를 비교한다. 모든 요청에 이 단계가 필수라고 쓰지 않는다.
- [ ] 아래 다섯 경로마다 출발 질문, 순서가 있는 지도·노드, 주제 전환 이유, 관찰할 증거와 마지막 미공개 과제를 둔다. 새 모드를 추가하지 않고 기존 책과 포털에서 진입한다.

| 경로 | 핵심 연결 | 마지막 질문 |
|---|---|---|
| 결제 요청 100ms | DNS·전송 → Gateway·Service → 소켓·페이지 캐시·NVMe | 예산을 초과한 구간을 어느 증거로 가릴까? |
| 컨테이너 시작 | Scheduler → kubelet·CRI → Namespace·cgroup → 네트워크 | 배치는 끝났는데 앱이 왜 시작하지 않을까? |
| 메모리 부족 | 리소스 제한 → 캐시·회수 → OOM·재시작 | 노드 축출과 컨테이너 OOM을 어떻게 구별할까? |
| 응답 지연 | TCP 재전송·큐 → CPU 제한 → I/O 대기 | 서로 다른 세 가설을 어떤 순서로 점검할까? |
| 무중단 배포 | 롤링 업데이트 → Readiness → EndpointSlice → 연결 정리 | 새 요청과 기존 연결이 왜 다르게 실패할까? |

- [ ] 기존 7개 포털을 확인하고 **유효한 방향성 연결 24개 이상**을 확보한다. conntrack, TLS, DNS, cgroup, Namespace, CSI·NVMe, SoftIRQ, 소켓 버퍼, OverlayFS 등을 우선한다. 출발·도착의 주제/지도/노드 조합으로 중복을 제거한다. 단순 뒤로 가기는 세지 않는다. 선수 관계의 순환·끊어진 참조·고립 지도는 금지하고 관련 개념 간 왕복은 허용한다.

## 9. P2 · F — 중복 없이 신규 지도 15개 추가 (C5)

원안의 10개 묶음 중 Kubernetes 2개, Network 1개, OS 1개를 분리해 5개 지도를 더한다. **K8s 47개, Network 33개, OS 34개로 총 114개**다. ID는 해당 주제 안에서만 유일하다. 기존 번호는 바꾸지 않는다.

| 주제 | 신규 ID | 지도 한 장이 답할 질문과 필수 범위 |
|---|---|---|
| k8s | C2-12 | 클러스터를 어떻게 안전하게 갱신·복구하는가? kubeadm 업그레이드, 인증서 만료·갱신, etcd 백업과 복구 검증 |
| k8s | C2-13 | 자원 부족 시 누구에게 영향이 가는가? LimitRange, requests·limits, 세 QoS 등급, 축출과 OOM의 차이 |
| k8s | C2-14 | 우선순위가 높은 Pod은 어디에 배치되는가? PriorityClass, 선점, TopologySpreadConstraints, 실패 이벤트 |
| k8s | C3-16 | 실행 중인 장애를 어떻게 좁히는가? Prometheus, OpenTelemetry, 로그·메트릭·트레이스, kubectl debug와 임시 컨테이너 |
| k8s | C3-17 | 선언한 상태를 누가 유지하는가? Helm 템플릿, Kustomize 패치, Argo CD의 GitOps 조정 |
| k8s | C3-18 | 서비스 간 트래픽 정책은 어디서 실행되는가? 사이드카, Ambient, eBPF 기반 구현의 역할과 비용 |
| network | C2-09 | 서버와 어떤 방식으로 데이터를 주고받는가? HTTP/2 위 gRPC, 장기 연결 분산, WebSocket, SSE |
| network | C3-09 | 캐시가 언제 원본에 다시 묻는가? Cache-Control, ETag, stale-while-revalidate, Origin Shield |
| network | C3-10 | NAT 뒤에서 터널은 어떻게 연결되는가? WireGuard·IPsec의 캡슐화와 MTU, STUN·TURN·ICE |
| network | C3-11 | IPv6 전환 중 목적지에 어떻게 도달하는가? SLAAC, 이중 스택, NAT64와 DNS64 |
| os | C2-09 | 전원 인가에서 서비스 시작까지 누가 제어하는가? UEFI, 부트로더, 커널, initramfs, systemd unit, journald |
| os | C3-09 | ELF가 어떻게 실행되는가? 로더, ld.so, PLT·GOT, 지연 바인딩, ASLR·Canary·NX의 역할 |
| os | C3-10 | 시간 보정 중 경과 시간을 어떻게 재는가? TSC, CLOCK_MONOTONIC·REALTIME, NTP |
| os | C3-11 | 저장 방식에 따라 일관성과 비용은 어떻게 달라지는가? ext4·XFS·Btrfs·ZFS, 저널링·CoW, 복구와 쓰기 비용 |
| os | C3-12 | 커널 이벤트를 어떻게 관찰하는가? eBPF 검증기, BPF Map, 연결 지점, XDP의 패킷 처리 위치 |

- [ ] 각 행마다 `content/topics/<주제>/maps/<ID>.json` 생성, `elements.json`과 `book.json` 연결, 출처 등록, 단일 부모·탐색 경로·책 절·심화·정상과 장애·추론 퀴즈를 함께 검수한다. `tests/unit/model.test.ts`, `tests/unit/bundle.test.ts`, `tests/e2e/visual-gate.spec.ts`의 기대 집합을 같은 단위로 갱신한다.
- [ ] 기존·신규를 합쳐 모든 노드에 해설을 제공한다. 원안의 460개 이상을 설계 목표로 추적하되 단순 복제나 장식용 노드로 채우지 않는다. 부족하면 누락된 구성 요소와 중복 제거 이유를 검토하고 목표 변경은 별도 승인을 받는다.

- [ ] 각 신규 지도에서 B의 탐색과 관계, C의 설계 의도·비교·추론, E의 선행·후속 연결, A의 기술 감수를 함께 마친다. 새 가지에서 기존 지도로 되돌아가며 같은 개념이 다른 주제와 모순되지 않는지 확인한다. 새 수업 형식이 도입되면 §5의 독자 과제로 먼저 검증한다.

## 10. 지원 작업 — 검색·위치 복귀는 먼저, 편의 기능은 병행

**우선순위**: B·D 검증에 필요한 검색·위치·키보드·접근성은 P0부터 적용한다. 주제 통합 검색은 §6의 데이터 전환과 함께 검증한다. 진도·백업·강의 보조·인쇄는 P2 출시 전까지 끝내되 대표 수업 집필을 막지 않는다.

| 작업 | 수정 위치 | 작동 기준과 검증 파일 |
|---|---|---|
| 통합 검색 | `scripts/build.ts`, `src/search.ts`, `src/loader.ts`, `src/app.ts` | 지도·노드·책 절·용어·한영 동의어를 주제 구분과 함께 제시한다. ‘가상 메모리/virtual memory’, ‘서비스/Service’, 동일 ID의 다른 주제, 결과 없음·인덱스 실패·재시도를 `tests/e2e/search.spec.ts`(신규)에서 검증한다. |
| 위치·단축키 | `src/hud.ts`, `src/route.ts`, `src/sequence.ts`, `src/whiteboard.ts`, `template.html` | 위치 링크 복사와 실패 시 직접 선택, `?` 도움말, 시퀀스 앞뒤 이동, `Ctrl/Cmd+Z`로 현재 보드의 마지막 획 취소를 제공한다. 입력 중 브라우저 편집 단축키를 가로채지 않는다. `tests/e2e/atlas.spec.ts`에서 강의 모드와 일반 모드 모두 확인한다. |
| 진도와 오답 | `src/store.ts`, `src/book.ts`, `src/hud.ts`, `src/types.ts` | 주제·절별 완료 상태와 문항별 오답 요약을 기기 안에 보존한다. 재방문·중복 응답·저장 공간 부족·절 분할 후 이전 기록 매핑을 `tests/unit/store.test.ts`(신규)와 `tests/e2e/progress.spec.ts`(신규)에서 확인한다. |
| 진도 활용 | `src/store.ts`, `src/book.ts`, `src/hud.ts`, `src/sidebar.ts` | 오답이 많은 개념을 모아 복습 목록을 보여 준다. 완료한 절을 기준으로 다음에 읽을 지도를 제안한다. 제안은 끌 수 있고 진도가 없을 때는 표시하지 않는다. `tests/e2e/progress.spec.ts`에서 복습 목록과 제안을 확인한다. |
| JSON 백업·복원 | `src/store.ts`, `src/hud.ts` | 형식 버전·콘텐츠 버전·허용 필드만 내보낸다. 상세 오답 이력은 기본 제외하고 포함 범위를 표시한다. 전체 검증 → 변경 내역 미리 보기 → 명시적 교체 확인 → 한 번에 반영한다. 잘못된 파일·미지원 버전·알 수 없는 ID·취소·저장 실패 시 원본을 보존한다. 위 두 진도 테스트에서 왕복과 실패를 검증한다. 서버 업로드는 없다. |
| 인쇄·접근성 | `src/style.css`, `template.html`, `src/sidebar.ts`, `src/book.ts` | `@media print`에서 조작 도구를 숨기고 선택 수업의 본문·지도·범례·증거·출처를 잘림 없이 출력한다. 명도 대비, 보이는 초점, 모션 감소, 확대 대체 수단, 키보드 닫기·복귀를 WCAG 2.2 AA 기준으로 점검한다. `tests/e2e/visual-gate.spec.ts`와 실제 인쇄 미리 보기에서 확인한다. |

## 11. 최종 검증과 배포

**단원별 확인**: 변경된 데이터와 직접 관련된 테스트부터 실행한다. 아래 명령은 해당 단계에서 새 도구와 파일이 마련된 뒤 사용하는 검증 절차다. 최종 CI는 Node.js 24 이상에서 실행한다.

| 시점 | 확인 방법 | 통과 증거 |
|---|---|---|
| 감사·원고 | `node scripts/content-audit.ts` 및 `node --test tests/unit/content-audit.test.ts tests/unit/validate.test.ts` | 주제별 분자·분모, 실패 ID, 예외 사유, 누락과 잘못된 참조를 거부하는 결과 |
| 모델·주소 | `node --test tests/unit/model.test.ts tests/unit/route.test.ts tests/unit/layout.test.ts` | 중복 ID 구분, 선수 관계와 주소 보존, 실제 요소와 라벨 배치 검증 |
| 두 출력물 | `npm run build`, `npm run build:standalone`, `npm run check:bundle` | 전송량 명세, 파일 목록·해시, 웹과 오프라인의 ID·검색 결과 일치 |
| 수업·탐색 | 빌드 후 `npx playwright test tests/e2e/book-mode.spec.ts tests/e2e/atlas.spec.ts` | 대표 수업의 강조·진단·복귀, 사이드바 닫기, 강의·키보드 동작 |
| 브라우저 호환성 | `playwright.config.ts`에 WebKit·Firefox 프로젝트를 추가하고 `npx playwright test --project=webkit --project=firefox` 실행 | 대표 수업 3개, 오프라인 파일 열기, 사이드바와 지도 상호작용이 세 엔진에서 모두 동작 |
| 실패·오프라인·학습 기록 | `npx playwright test tests/e2e/loading.spec.ts tests/e2e/standalone.spec.ts tests/e2e/search.spec.ts tests/e2e/progress.spec.ts` | 느린 응답·오류·재시도, 오프라인 검색, 백업 실패 시 기존 진도 보존 |
| 시각 검증 | `npx playwright test tests/e2e/visual-gate.spec.ts` | 전체 지도별 실제 렌더링 수, 충돌·잘림 보고서, 대표 경로 스크린샷 |
| 정식 출시 | 두 출력과 감사가 포함되도록 갱신한 `npm run check` | 타입·빌드·콘텐츠·번들·단위·E2E 통과, 기술 감수와 독자 과제 결과 별첨 |

- [ ] **전수 화면 검사**: 1440×900, 1024×768, 390×844, 320×640에서 114개 지도 × 4개 화면 × 라이트·다크 = 912개 기본 조합을 나눠 실행한다. 먼저 지도 ID와 유형별 예상 노드·단계·영역이 실제로 나타나는지 검사한다. 빈 SVG는 통과할 수 없다. 의도하지 않은 라벨 충돌·말줄임·가림·화면 밖 조작 버튼은 0건이어야 한다.
- [ ] **수동 확인**: 세 대표 수업과 다섯 통합 경로에서 본문↔그림↔사례 일치, 모바일 회전·핀치·분할 전환, 마우스 없이 탐색·복귀, 인쇄를 확인한다. 자동 검사만으로 독자 이해나 접근성 준수를 선언하지 않는다. §5의 판정표로 주제별 미공개 문제와 통합 경로 과제를 다시 확인한다. **실제 기기의 Safari**에서 핀치 확대, 하단 패널, 오프라인 파일, 인쇄를 추가로 확인한다.
- [ ] **배포 준비**: `README.md`의 지도 수·실행법·두 산출물·검색·오프라인·백업·단축키·출처 정책을 실제 결과와 맞춘다. 이전 정상 웹 아티팩트와 대상 빌드 식별자를 확보한다. 공개 배포 승인을 받은 뒤에만 `main`의 Pages 배포 절차를 진행한다.
- [ ] **라이브 판정**: `https://hee10k.github.io/atlas/`에서 새 프로필로 첫 진입, 기존 공유 링크, 세 주제 전환, 검색, 포털 왕복, 대표 장애 사례, 사이드바 닫기와 뒤로 가기를 확인한다. 빌드 식별자·네트워크 실패·콘솔 오류·스크린샷을 기록한다. 필수 파일 누락, 주소·진도 손실, 주요 탐색 중단 시 이전 정상본으로 복원하고 같은 경로를 다시 검증한다.

## 12. 출시 판정표 — 책임 묶음 순으로 검수

**지원 브라우저**: Chrome·Edge 최신 2개 버전, Safari 17 이상(iOS 포함), Firefox ESR. 목록 밖의 브라우저에서 발견한 결함은 결함으로 기록하되 출시를 막지 않는다.

**판정 원칙**: 아래 필수 항목을 모두 충족해야 한다. P0는 대량 확대 전, P1은 기존 콘텐츠 승인 전, 전체 항목은 실제 출시 전에 다시 확인한다. 목표 수치와 필수 하한을 구분하고, 수치를 맞추려는 중복·장식용 콘텐츠는 불합격으로 처리한다.

**베타 출시 조건**: P0와 P1의 기술·콘텐츠 기준을 충족하고, 독자 시험은 P0 수업에 한해 완료했으면 베타로 배포할 수 있다. 나머지 독자 시험은 ‘미검증’으로 표기한다. 미검증 항목이 남은 상태에서는 정식 출시로 판정하지 않으며, 독자 시험을 마친 뒤 정식 출시 판정을 다시 한다. 베타 출시 전에 §13의 오류 신고 경로와 라이선스 표시를 마친다.

| 책임과 기준 | 최종 합격선 | 근거 |
|---|---|---|
| A · C7 교열 | 모든 간선의 라벨·설명, 노드 4대 해설·심화·사례·약어·본문 길이의 6대 검사 활성화, 미승인 용어 혼용 0건 | §2·§7 |
| A · C8 정확성 | 출처·조건·독립 감수 기록, 지도·노드·선·본문·터미널·해설 사이 미해결 모순과 사실 오류 0건 | §2·§11 |
| B · C13 의미 기반 확대 | 하위 구조를 미리 식별하고 진입한다. 줌 진입 해제·키보드 대안·상위 위치 복원과 모션 감소가 모두 작동한다. | §3.1·§5 |
| B · C9 표현 | 유형별 상세도 검수와 912개 화면 조합 통과, 제어와 실제 전달·정상과 장애·회복 신호를 구별한다. | §3·§11 |
| B · C14 관계 학습 | 지도·책 양쪽에서 노드→선→양 끝과 설명 단계→지도 강조가 일치한다. 닫기·재개·포털 왕복 후 선택과 초점이 맞는다. | §3.2~3.3·§5 |
| B · C4 조명 | 13개 허브 2~3단계, 조명 적용 40절 이상, 기존 112절 주소와 원래 맥락 보존 | §3·§7 |
| C · C12 설계 의도 | 각 수업에서 문제·해법의 한계·선택 근거가 연결되고 대표 비교 3개 및 주제별 추가 비교 9개가 동일 조건에서 차이를 보여 준다. | §4·§7 |
| C · C1 본문 | 114개 지도 전체 책 연결, 모든 절이 네 요소(현장 상황·인과관계·규모·조건·혼동 구분)를 충족하고 단락마다 새 주장·근거·조건이 있음, 대표 수업이 아닌 무작위 지도 2개의 본문만 과제 통과. 평균 420자·200자 미만 0절·280자 이상·정량 설명 60%·90,000자는 추적 목표로 실적과 예외를 기록 | §2·§7·§9 |
| C · C2 렌즈 | 입문 비유 전문 약어 0건, 모든 노드의 4대 해설과 전체 지도·노드 심화 설명 100%, 기존 절 예측 질문 100개 이상·사례 연결 97개 이상 | §4·§7 |
| C · C3 추론 | 모든 지도 정상·장애 각 1건 이상, 장애 차이표 100%, 대표 추론형 76개 이상 및 주제별 60% 이상, 주제별 정답·최장 보기 편향 각각 35% 이하 | §4·§7·§9 |
| C · 핵심 지도 | 대표 수업 3개, 13개 허브, 각 주제의 시작 지도를 합친 18개가 평균과 관계없이 사례·차이표·3단 설명·본문 네 요소·추론형 퀴즈·단계 강조·선수·후속 연결·기술 검수를 모두 충족 | §7.3 |
| C · 실습 | 대표 수업 3개에 정상 만들기 → 장애 → 확인 명령 → 복구 실습과 예상 출력, 출력이 다를 때 확인할 조건, 자체 점검 문제가 있음 | §7.4 |
| 기반 · 역할 | 기술 검수가 집필과 분리된 별도 실행으로 수행되고 공식 문서 대조 기록이 남음. 검수되지 않은 단원은 미검수로 표시. 정식 출시 전 사용자가 핵심 지도 18개 검수 기록 승인 | §1 |
| D · C15 사용성 | 첫 화면부터 안내 없이 학습 시작·개념 찾기·증상 탐색·복귀를 검증한다. 네 과제 모두 집단별 3명 중 2명 이상이 무도움으로 통과하고, 개념 검색은 30초·증상 탐색은 60초 이내에 완료 | §5·§11 |
| D · C11 학습 | 대표 수업 3개, 무작위 지도 2개, 통합 경로 5개의 새 사례를 각각 집단별 3명 중 2명 이상이 **본문을 접고 지도의 노드·선을 짚으며** 설명한다. 도착 지도 ID와 인용한 노드·선이 기록되고, 중대한 오개념 0건. 첫 수업은 절마다 중간 점검 통과 | §5·§8·§11 |
| E · C10 선수 지식 | 순환·끊어진 참조·고립 지도 0건, 선행·관련·다음 관계와 원래 질문으로의 복귀 검증 | §8·§9 |
| E · C6 주제 연결 | 유효한 주제 간 포털 24개 이상, 세 책의 공통 에필로그와 5개 경로 완주 | §8 |
| F · C5 커리큘럼 | 기존 99개 + 신규 15개 = 114개. 중복·누락 0건. 460개 노드 목표 검토와 미달 시 승인 기록 | §7·§9 |
| 기반·도구·출시 | 초기 gzip 250,000바이트 이하, dist 비추적, 오프라인 외부 요청 0건, Chrome·Edge·Safari 17 이상·Firefox ESR에서 대표 수업·오프라인·인쇄 동작(자동 WebKit·Firefox 프로젝트와 실제 Safari 수동 확인), 모바일·검색·강의·진도·복원·접근성 검수, 최종 CI 통과 및 라이브 필수 경로 오류 0건 | §6·§10·§11 |
| 출시 이후 · 운영 | 새 버전 출시 때마다 출처를 재검증하고, 오류 신고 절차가 있으며, 이용자 지표를 수집함 | §13 |

## 13. 출시 이후 운영

계획의 나머지 부분은 출시 전까지를 다룬다. 이 장은 출시 뒤에 콘텐츠가 낡지 않도록 하고, 독자의 오류 제보를 받고, 실제 이용자의 반응을 보는 일을 정한다. **정식 출시 직후부터 시작한다.**

### 13.1 새 버전 출시 때 재검증

- [ ] 재검증은 따로 주기를 두지 않고 **새 버전 출시 때마다** 수행한다. 새 버전 준비가 시작되면 `scripts/content-audit.ts`가 `sources.json`의 모든 출처를 목록으로 출력한다.
- [ ] 확인한 사람은 각 출처의 날짜와 변경 여부를 기록한다. 내용이 바뀌었으면 그 출처를 참조하는 지도·절·사례·퀴즈를 다시 검수하고, 변경이 없어도 확인 날짜를 갱신한다.
- [ ] 재검증을 마치지 않은 출처가 남아 있으면 그 버전을 출시하지 않는다. 각 지도에는 마지막으로 재검증한 버전과 날짜를 보여 준다.

### 13.2 오류 신고와 처리

- [ ] 각 지도와 사이드바에 오류 신고 버튼을 둔다. 신고는 GitHub 이슈로 접수되며, 지도 ID와 확인한 내용을 함께 남긴다.
- [ ] 접수된 신고는 기술 오류, 표현 오류, 개선 제안으로 구분한다. 기술 오류는 확인 뒤 수정하고 같은 개념이 쓰인 다른 지도도 함께 검토한다. 처리 결과는 신고자에게 답변으로 남긴다.
- [ ] 콘텐츠 라이선스는 **출처 표기 의무와 상업적 이용 금지** 두 가지 조건으로 정한다. 저작권 표시와 함께 README와 사이트에 라이선스 전문을 표시하고, 참조한 외부 자료의 출처를 지도·절에 표시한다. 라이선스 전문은 법률 검토를 거쳐 확정한다.

### 13.3 이용자 지표

- [ ] 개인 정보를 수집하지 않는 방식으로 첫 방문 시작점 도달률, 검색·증상 탐색 성공률, 지도 체류 시간, 이탈 위치를 모은다. 계정이나 입력 내용은 수집하지 않는다.
- [ ] 이용자 지표는 정기 회고 일정 없이 제품을 개선할 때마다 확인한다. 시작점을 찾지 못하고 나가는 비율이 높으면 §3을, 탐색은 되는데 이해도가 낮으면 §4와 §5를 조정한다.
- [ ] 독자 시험의 3명 표본은 형식 결정용으로만 쓰고, 실제 이용자 지표가 쌓이면 그 지표를 우선해 판단한다. 지표가 독자 시험 결과와 다르면 둘을 함께 검토하고 그 차이를 기록한다.

**완료 증빙**: 출시 대상 버전별로 콘텐츠 감사 결과, 기술 감수 및 독자 과제 기록, 테스트 결과와 화면 증거, 웹·오프라인 산출물 식별자, 라이브 검수 및 복구 대상을 함께 남긴다. 코드 통과, 교육 품질 승인, 실제 배포 완료는 각각 별도로 판정한다. 출시 이후에는 버전별 재검증 기록, 처리된 오류 신고, 이용자 지표를 같은 곳에 보관한다.

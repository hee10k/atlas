# Graph Report - .  (2026-12-28)

## Corpus Check
- 38 files · ~78,872 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 339 nodes · 816 edges · 23 communities detected
- Extraction: 72% EXTRACTED · 28% INFERRED · 0% AMBIGUOUS · INFERRED: 230 edges (avg confidence: 0.8)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- [[_COMMUNITY_Community 0|Community 0]]
- [[_COMMUNITY_Community 1|Community 1]]
- [[_COMMUNITY_Community 2|Community 2]]
- [[_COMMUNITY_Community 3|Community 3]]
- [[_COMMUNITY_Community 4|Community 4]]
- [[_COMMUNITY_Community 5|Community 5]]
- [[_COMMUNITY_Community 6|Community 6]]
- [[_COMMUNITY_Community 7|Community 7]]
- [[_COMMUNITY_Community 8|Community 8]]
- [[_COMMUNITY_Community 9|Community 9]]
- [[_COMMUNITY_Community 10|Community 10]]
- [[_COMMUNITY_Community 11|Community 11]]
- [[_COMMUNITY_Community 12|Community 12]]
- [[_COMMUNITY_Community 13|Community 13]]
- [[_COMMUNITY_Community 14|Community 14]]
- [[_COMMUNITY_Community 15|Community 15]]
- [[_COMMUNITY_Community 16|Community 16]]
- [[_COMMUNITY_Community 17|Community 17]]
- [[_COMMUNITY_Community 18|Community 18]]
- [[_COMMUNITY_Community 19|Community 19]]
- [[_COMMUNITY_Community 20|Community 20]]
- [[_COMMUNITY_Community 21|Community 21]]
- [[_COMMUNITY_Community 22|Community 22]]

## God Nodes (most connected - your core abstractions)
1. `html()` - 31 edges
2. `BookReader` - 30 edges
3. `renderRoute()` - 30 edges
4. `Hud` - 26 edges
5. `Camera` - 16 edges
6. `render()` - 15 edges
7. `Model` - 15 edges
8. `validate()` - 14 edges
9. `syncInspectorLayout()` - 14 edges
10. `syncGraphOverlay()` - 13 edges

## Surprising Connections (you probably didn't know these)
- `validate()` --calls--> `stepId()`  [INFERRED]
  scripts/validate.ts → src/types.ts
- `validate()` --calls--> `edgeId()`  [INFERRED]
  scripts/validate.ts → src/types.ts
- `validate()` --calls--> `parsePortalTarget()`  [INFERRED]
  scripts/validate.ts → src/route.ts
- `validateCrossTopicPortals()` --calls--> `parsePortalTarget()`  [INFERRED]
  scripts/build.ts → src/route.ts
- `escapeForScript()` --calls--> `buildSite()`  [INFERRED]
  scripts/embed.ts → scripts/build.ts

## Communities

### Community 0 - "Community 0"
Cohesion: 0.06
Nodes (33): on(), setAttrs(), svg(), clamp(), edgeKinds(), edgePath(), estimateTextWidth(), Graph (+25 more)

### Community 1 - "Community 1"
Cohesion: 0.09
Nodes (47): advance(), applyBookSection(), bindTopic(), clearSelection(), closeInspector(), currentEvidenceCase(), exitBookLock(), fallbackToDefaultMap() (+39 more)

### Community 2 - "Community 2"
Cohesion: 0.14
Nodes (6): resolveActiveParent(), resolveCrumbs(), ids(), Model, Sidebar, mapKey()

### Community 3 - "Community 3"
Cohesion: 0.15
Nodes (2): BookReader, html()

### Community 4 - "Community 4"
Cohesion: 0.11
Nodes (4): setLectureMode(), syncMotion(), OverlayManager, WhiteboardOverlay

### Community 5 - "Community 5"
Cohesion: 0.12
Nodes (4): applyDepthLens(), applyTheme(), Hud, uiIcon()

### Community 6 - "Community 6"
Cohesion: 0.22
Nodes (1): Camera

### Community 7 - "Community 7"
Cohesion: 0.18
Nodes (2): AtlasMotion, Search

### Community 8 - "Community 8"
Cohesion: 0.24
Nodes (10): auditSections(), auditTopic(), blank(), codePoints(), formatReport(), list(), main(), num() (+2 more)

### Community 9 - "Community 9"
Cohesion: 0.36
Nodes (10): bothExist(), checkPoliteAndMeta(), reachable(), readTopic(), scanProhibited(), validate(), validateChapters(), validateEvidence() (+2 more)

### Community 10 - "Community 10"
Cohesion: 0.29
Nodes (9): buildSite(), bundleApp(), sortTopics(), validateCrossTopicPortals(), checkBundle(), extractAtlasDataJson(), findExternalRefs(), verifyBundle() (+1 more)

### Community 11 - "Community 11"
Cohesion: 0.32
Nodes (4): AnatomyDiagramView, estimateW(), splitIntoRows(), truncateText()

### Community 12 - "Community 12"
Cohesion: 0.4
Nodes (0): 

### Community 13 - "Community 13"
Cohesion: 0.4
Nodes (0): 

### Community 14 - "Community 14"
Cohesion: 0.5
Nodes (0): 

### Community 15 - "Community 15"
Cohesion: 0.67
Nodes (0): 

### Community 16 - "Community 16"
Cohesion: 1.0
Nodes (0): 

### Community 17 - "Community 17"
Cohesion: 1.0
Nodes (0): 

### Community 18 - "Community 18"
Cohesion: 1.0
Nodes (0): 

### Community 19 - "Community 19"
Cohesion: 1.0
Nodes (0): 

### Community 20 - "Community 20"
Cohesion: 1.0
Nodes (0): 

### Community 21 - "Community 21"
Cohesion: 1.0
Nodes (0): 

### Community 22 - "Community 22"
Cohesion: 1.0
Nodes (0): 

## Knowledge Gaps
- **Thin community `Community 16`** (2 nodes): `flattenTree()`, `model.test.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 17`** (1 nodes): `playwright.config.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 18`** (1 nodes): `route.test.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 19`** (1 nodes): `embed.test.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 20`** (1 nodes): `bundle.test.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 21`** (1 nodes): `book-mode.spec.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 22`** (1 nodes): `serve.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `renderRoute()` connect `Community 1` to `Community 0`, `Community 2`, `Community 5`, `Community 6`, `Community 7`, `Community 11`?**
  _High betweenness centrality (0.129) - this node is a cross-community bridge._
- **Why does `Hud` connect `Community 5` to `Community 0`, `Community 1`, `Community 2`, `Community 4`, `Community 6`, `Community 7`?**
  _High betweenness centrality (0.064) - this node is a cross-community bridge._
- **Why does `html()` connect `Community 3` to `Community 0`, `Community 1`, `Community 2`, `Community 5`, `Community 7`?**
  _High betweenness centrality (0.062) - this node is a cross-community bridge._
- **Are the 29 inferred relationships involving `html()` (e.g. with `.renderGroup()` and `.run()`) actually correct?**
  _`html()` has 29 INFERRED edges - model-reasoned connections that need verification._
- **Are the 14 inferred relationships involving `renderRoute()` (e.g. with `.map()` and `.isExploring()`) actually correct?**
  _`renderRoute()` has 14 INFERRED edges - model-reasoned connections that need verification._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.06 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.09 - nodes in this community are weakly interconnected._
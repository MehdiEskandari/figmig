# Viewer App System Context

This document is the architecture map for `apps/viewer_app`. It is intended to let humans and coding agents modify the viewer without re-reading the full monolithic app file first.

The current runtime is not a pure single-file app anymore, but the operational center is still `viewer-app.js` (`62,184` lines). `index.html` provides the shell and static DOM anchors, `viewer-loader.js` handles upload/doc loading/realtime bootstrapping, and the WebGL/WASM bridge lives under `engine-host/`.

## 1. Purpose Layer

### System Purpose

`apps/viewer_app` is the browser viewer/editor for decoded Figma `.fig` manifests and authenticated document sessions. It renders the document canvas, Figma-like app chrome, layer/sidebar UI, inspector controls, local editing tools, comments, sharing, presence, and export flows.

### Main Responsibilities

- Load a manifest from the split converter flow or a document from the authenticated API.
- Normalize manifest asset/font URLs and inject runtime font CSS.
- Build fast lookup indexes for pages, nodes, children, components, styles, variables, fonts, images, and instances.
- Render a Figma-like shell with sidebar, page tabs, layers/assets browser, viewport, toolbar, inspector, modals, menus, and comments.
- Render document visuals through a hybrid stack:
  - WebGL base host for GPU-capable scene commands.
  - 2D canvas document layer for raster/tile fallback.
  - WebGL overlay host for selection/chrome/text/interaction overlays.
  - 2D chrome canvas and DOM for transient editor affordances.
- Support interactions: selection, hover, click-drill, marquee, pan, zoom, resize, rotate, local tools, vector point editing, comments, keyboard shortcuts, inspector mutation, layer reordering, copy/paste, drag/drop image upload.
- Mirror editable authenticated document mutations to realtime sync when available.
- Persist local-only scene changes and UI preferences in `localStorage`.
- Expose debug hooks for live visual audits and smoke tests.

### Core Problems Solved

- Converts a normalized manifest into a usable, editable, Figma-like browser scene.
- Keeps canvas rendering usable on large documents through cache layers, tiled raster fallback, GPU partial promotion, spatial indexes, and render throttling.
- Bridges JS-built scene snapshots into a Rust/WASM + WebGL command pipeline while preserving fallback behavior.
- Maintains parity-oriented UI behavior in a codebase that still has tightly coupled global state and closure-heavy logic.

## 2. Architecture Layer

### Runtime File Roles

| File | Role |
| --- | --- |
| `index.html` | Static DOM shell, upload shell, loading skeleton, sidebar/viewport/inspector anchors, script load order. |
| `viewer.css` | Figma-like visual styling for shell, viewport, inspector, comments, menus, modals, loader, and responsive/minimized states. |
| `viewer-loader.js` | Entry bootstrapper for upload flow, manifest flow, authenticated doc flow, comments panel, realtime session/presence, and `window.FigmaViewerApi`. |
| `viewer-app.js` | Main closure-based viewer/editor implementation. Owns state indexes, rendering orchestration, inspector logic, interaction handlers, local mutation, export, and debug API. |
| `scene-graph.js` | Lightweight scene graph helper exposed globally as `window.FigmaSceneGraph`. Tracks scene nodes, matrices, bounds, dirty propagation, hit tests, render commands. |
| `engine-host.js` | Small module that exposes `window.FigmaViewerEngineHost.createHost`. |
| `engine-host/*` | WebGL host, WASM/mock bridges, snapshot normalization, command batching, shader renderer, camera/geometry helpers, GPU resources. |
| `realtime-client.js` | WebSocket client for realtime transport with reconnect/backoff. |
| `realtime-codec.js` | Binary frame codec for realtime messages. |
| `realtime-sync.js` | Mutation sync coordinator and optimistic/pending mutation handling. |
| `yjs-loader.js` / `yjs-adapter.js` | Optional Yjs CRDT binding if Yjs is present. |
| `auth-gate.js` | Synchronous auth/localStorage redirect guard for private viewer routes. |
| `public-mode.js` | Synchronous body-class setup for public/share role modes. |
| `core/*` | Extracted constants and generic utilities used by the monolith. |
| `state/create-state.js` | Extracted initial state factory and local history object factory. |
| `data/*`, `rendering/*`, `interactions/*`, `modules/*` | Partial refactor/scaffold modules. Some are integrated, some are examples/stubs. Treat `viewer-app.js` as source of truth unless a module is explicitly imported and called. |

### Script Load Order

`index.html` loads scripts in this order:

1. `auth-gate.js`
2. `public-mode.js`
3. `scene-graph.js`
4. `engine-host.js`
5. import map for Yjs dependencies
6. `yjs-loader.js`
7. `realtime-codec.js`
8. `realtime-client.js`
9. `realtime-sync.js`
10. `viewer-loader.js`
11. `viewer-app.js`

Important consequence: `viewer-loader.js` may call `window.FigmaViewerApp.bootstrapViewer(...)`, but it waits for `viewer-app.js` to define `window.FigmaViewerApp`.

### Primary Dependency Graph

```text
index.html
  ├─ auth-gate.js / public-mode.js
  ├─ viewer.css
  ├─ scene-graph.js ───────────────┐
  ├─ engine-host.js                │
  │   └─ engine-host/host.js       │
  │       ├─ bridges.js            │
  │       │   └─ engine/pkg/* WASM │
  │       ├─ snapshot.js           │
  │       ├─ renderer.js           │
  │       ├─ batches.js            │
  │       ├─ resources.js          │
  │       └─ camera/geometry       │
  ├─ realtime-codec/client/sync.js ├─ viewer-loader.js
  ├─ yjs-loader/adapter.js         │      ├─ fetch manifest/doc/API
  │                                │      ├─ install window.FigmaViewerApi
  │                                │      ├─ comments/presence/realtime
  │                                │      └─ call bootstrapViewer(...)
  └─ viewer-app.js ◀───────────────┘
      ├─ core/constants.js
      ├─ core/utils.js
      ├─ state/create-state.js
      ├─ viewer-app/* data constants
      ├─ modules/inspector/* partially integrated
      ├─ window.FigmaViewerEngineHost
      ├─ window.FigmaSceneGraph
      └─ window.FigmaViewerApi
```

### DOM Layer Stack

Inside the viewport the important DOM/canvas layer order is:

1. `#scene-gpu-layer` / `#scene-gpu-canvas`
2. `#scene-stage`
3. `#scene-document-layer` / `#scene-document-canvas`
4. `#scene-gpu-overlay-layer` / `#scene-gpu-overlay-canvas`
5. `#scene-gpu-chrome-layer` / `#scene-gpu-chrome-canvas`
6. `#scene-stage-content`

`scene-stage-content` owns DOM affordances such as local text editors, comment composers, local object handles, and transient previews. The canvas/GPU layers own document visual output and selection/chrome.

### Rendering Subsystems

- **Document raster/tile renderer**: Generates SVG/HTML-like document markup, rasterizes it into canvas or tiles, and uses caches keyed by revision, viewport, tile band, markup signature, and asset state.
- **Partial/full GPU document renderer**: Builds JS scene snapshots with painted rects, images, gradients, vector triangles, text atlas pages, and direct commands; sends snapshots to WebGL host(s).
- **Chrome/overlay renderer**: Produces frame labels, ruler guides, selection outlines, handles, hover outlines, comments, local object overlays, smart guides, and text/vector edit handles.
- **Scene graph view**: Maintains an auxiliary graph of page/document/overlay nodes for bounds, ownership, render class, and hit-test structure.
- **Text atlas/glyph system**: Measures and rasterizes text into atlas pages and glyph snapshots, with complex shaping fallback and DOM-owned text exclusions.

### Refactor Status

The repo contains extracted modules under `core/`, `state/`, `data/`, `rendering/`, `interactions/`, and `modules/`. The active app still lives mostly in `viewer-app.js`. Use extracted modules only when they are actually imported/called:

- Active imports in `viewer-app.js`: `core/constants.js`, `core/utils.js`, `state/create-state.js`, `viewer-app/*-data.js`, `viewer-app/normalize-url-import.js`, `modules/inspector/*`.
- Several files in `rendering/` and `interactions/` mirror extracted logic but may not be wired into the live path. Verify references before editing them.

## 3. Entry Points

### Browser Entry

- `index.html` is the route HTML for `/design/`.
- Without `?manifest=` or `?doc=`, `viewer-loader.js` shows the upload shell.
- With `?manifest=...`, `viewer-loader.js` fetches the manifest and calls `bootstrapViewer(payload, { manifestUrl })`.
- With `?doc=...`, `viewer-loader.js` uses authenticated API calls to load document metadata/session/manifest and calls `bootstrapViewer(payload, viewerContext)`.

### Public API Globals

| Global | Owner | Purpose |
| --- | --- | --- |
| `window.FigmaViewerApp` | `viewer-app.js` | Exposes `bootstrapViewer` first, then wait/debug readiness helpers after boot. |
| `window.__viewerDebug` | `viewer-app.js` | Extensive test/audit API for state, selection, render summaries, toggles, node lookup, scene snapshots, and debug actions. |
| `window.FigmaViewerEngineHost` | `engine-host.js` | Factory for WebGL/WASM engine hosts. |
| `window.FigmaSceneGraph` | `scene-graph.js` | Scene graph helper factory and utilities. |
| `window.FigmaViewerApi` | `viewer-loader.js` | Authenticated `apiFetch`, realtime/session helpers, comments/events bridge, public mode metadata. |

### Main Function

`viewer-app.js:13` defines:

```text
bootstrapViewer(data, viewerContext = {})
```

It:

1. Normalizes URL-import coordinates.
2. Builds node/page/style/component/variable/font indexes.
3. Creates initial `state` and local history.
4. Builds DOM element cache `el`.
5. Sets up debug APIs and rendering caches.
6. Restores persisted local scene and UI prefs.
7. Applies hash/query location state.
8. Creates base and overlay render hosts.
9. Registers event handlers.
10. Performs initial `render(true)`.

### Loader Entry Functions

| Function | Location | Purpose |
| --- | --- | --- |
| `uploadSelectedFile` | `viewer-loader.js:350` | Uploads `.fig` to converter `/api/convert`, redirects to returned viewer URL. |
| `loadManifest` | `viewer-loader.js:482` | Fetches `?manifest=...`, normalizes URLs/assets/fonts, calls `bootstrapViewer`. |
| `loadDocMode` | `viewer-loader.js:656` | Authenticated `?doc=...` path; loads doc metadata/current user/manifest, wires comments/realtime. |
| `apiFetch` | `viewer-loader.js:613` | Authenticated fetch with bearer token and refresh retry. |
| `mountCommentsPanel` | `viewer-loader.js:778` | Creates API-backed comments panel and event bridge. |
| `wireRealtimePresence` | `viewer-loader.js:1245` | Mints session, starts WebSocket/CRDT pipeline, presence, reconnect, viewer polling. |

### Core Render Entry

`viewer-app.js:52854` defines:

```text
render(forceFit = false)
```

It updates:

1. quick toolbar
2. sidebar shell/project menus/panels
3. minimized chrome
4. aside layout
5. canvas/scene via `renderCanvas(forceFit)`
6. help/shortcut/profile/prototype menus
7. missing fonts/share/URL import modals

`renderCanvas` is the canvas-specific entrypoint at `viewer-app.js:51691`.

### Event Handler Entry Clusters

| Cluster | Approx lines | Responsibilities |
| --- | ---: | --- |
| Sidebar/page tabs/search/toolbar | `52871-53125` | Sidebar mode, resize, page rename/switch/context menu, search, quick tools. |
| Global menu/modals | `53126-53830` | Keyboard drawer, missing fonts, share, URL import, project/sidebar menus, help widget. |
| Inspector top/right chrome | `53860-54035` | Profile, present, zoom menu, prototype menu. |
| Scene-stage DOM editors/context/layers | `54072-54738` | Text editors, comments, context menu, sidebar layer events. |
| Canvas pointer handlers | `54739-55234` | Selection, resize, rotate, drag, local objects, vector points, clicks/double-click, pointer completion. |
| Keyboard shortcuts | `55249-56446` | Copy/paste payload, select/delete/duplicate/group/arrange/nudge commands, shortcut routing. |
| Viewport pan/zoom | `56458-56583` | Wheel zoom/pan, space-pan, pointer pan lifecycle. |
| Inspector controls | `60080-61776` | Design/prototype tab clicks, inline fields, scrubbing, color/gradient pickers, flyouts, drag reorder. |
| Resize/hash/upload/drop | `61781-62165` | Fit on resize, hash navigation, paste/drop image upload. |

## 4. Data Layer

### Manifest Input Shape

The viewer expects a normalized manifest with these important fields:

- `pages`: array of page records with `id`, `name`, `bounds`, `topLevelIds`, `backgroundColor`, metadata.
- `nodes`: flat array of Figma-like node records.
- `imageMap`: map of image references/hashes to URLs.
- `preview`: optional document preview metadata.
- `fontStacks`: family/style to CSS stack mapping.
- `fontFaceCss`: runtime `@font-face` CSS.
- `installedFontFamilies` / `embeddedFontFamilies`: font availability metadata.
- `variables` / `variableCollections`: variable system metadata.
- `styles`: paint/text/effect/grid style records.

### Node Record Model

Node records are flat and indexed by `id`. Common fields include:

- Identity/tree: `id`, `name`, `type`, `pageId`, `parentId`, `index`, `parentPosition`.
- Geometry: `x`, `y`, `width`, `height`, `rotation`, `absoluteBoundingBox`, `bounds`.
- Visibility/editing: `visible`, `locked`, `opacity`, `clipsContent`, `mask`.
- Paint: `fills`, `strokes`, `strokeWeight`, `strokeAlign`, `strokeDashes`, `effects`, `blendMode`.
- Shape/vector: `cornerRadius`, `cornerRadii`, `vectorPaths`, `strokeVectorPaths`, `vectorViewWidth`, `vectorViewHeight`.
- Text: `text`, `fontFamily`, `fontSize`, `fontStyle`, `fontWeight`, `lineHeight`, `letterSpacing`, alignment fields.
- Auto layout: `layoutMode`, `stackMode`, `layoutWrap`, padding, item spacing, sizing/alignment modes.
- Component/instance: `symbolId`, `componentPropDefs`, `componentProperties`, overrides, variant metadata.
- Export/prototype: export settings, interaction/prototype fields when present.

### Primary Indexes Built at Bootstrap

`viewer-app.js:13-140` builds:

- `nodes`: mutable node array from `data.nodes`.
- `nodeById`: `Map<nodeId, node>`.
- `pageById`: `Map<pageId, page>`.
- `initialPageById`, `initialNodeById`, `initialNodeSignatureById`: reset/diff baselines.
- `childrenById`: `Map<parentId, childId[]>`.
- `instancesByMasterId`: reverse index from master component/symbol id to instance ids.
- `pageNodeIds`: nodes grouped by page.
- `depthCache`, `orderPathCache`, `overridePathCache`, `instanceDataCache`: traversal/instance caches.
- `componentPropDefById`, `componentPropCanonicalCache`, `symbolDefaultComponentPropsCache`, `symbolVariantTextCache`.
- `styleNodeByRef`: style lookup by id or `key@version`.
- `variableById`, `variableCollectionById`.
- `componentBrowserEntries`, `componentBrowserInfoById`, `layerTreeCacheByPageId`.
- Font availability caches and normalized installed/embedded font sets.

### Application State

`state/create-state.js` returns the initial state. Important groups:

- **Selection/navigation**: `pageId`, `selectedId`, `selectedLayerTreeId`, `selectedLayerTreeIds`, `layerSelectionAnchorId`, `selectionHitCycle`.
- **Tree/sidebar**: `expanded`, `componentExpanded`, `query`, `assetsQuery`, `sidebarTab`, `sidebarMode`, `visibleTreeIds`.
- **Layout**: `sidebarWidth`, `inspectorWidth`, `asideResize`, `sidebarPagesHeight`, `sidebarPagesResize`.
- **Inspector**: `inspectorTab`, `designSectionsOpen`, `numericScrub`, active design menu/color editor/flyout state.
- **Color/gradient/picker**: color model, active stops, drag state, popover positions.
- **Mutation preview**: `paintMutationPreview`, `inspectorMutationPreview`, preview markup/elements/release timers.
- **Viewport/camera**: `viewport.pageId`, `scale`, `fitScale`, `panX`, `panY`, `fitTargetKey`, `viewportGesture`.
- **Interaction**: `dragging`, `moveMarquee`, `spacePanActive`, `nodeDrag`, `nodeResize`, `nodeRotate`, `documentNodePreview`.
- **Tools**: `activeTool`, `activeMoveTool`, `activeFrameTool`, `activeShape`, `activePenTool`, `toolbarMenuOpen`.
- **Local objects**: `localObjects`, `activeLocalObjectId`, `localTextEditor`, `draftObject`, `localDrag`, `localResize`, local/vector point drag state.
- **Comments**: `comments`, `activeCommentId`, `commentComposer`, `showComments`.
- **Persistence**: `persistenceKey`, `localSceneStatus`, `restoredSceneItemCount`, `persistedDocumentChangeCount`.
- **UI chrome**: `uiMinimized`, profile/prototype/share/URL import/sidebar/help/keyboard/modal states.
- **View options**: rulers, pixel grid, comments, outlines, layout guides, multiplayer cursors, snap guides.
- **Missing fonts**: modal/banner state, pending replacements, picker state.
- **Page switch/reveal**: `pageSwitchSettling`, `pageSwitchSettlingPageId`.

### Local History Model

`createLocalHistory()` returns:

- `undo`: snapshots
- `redo`: snapshots
- `applying`: guard during restore
- `suppressRecordDepth`: nested suppression counter

History snapshots include cloned `nodes`, `pages`, `localObjects`, `comments`, `rulerGuides`, selection, and page id. Snapshot restore rebuilds indexes, clears derived caches, persists local scene, and re-renders sidebar/inspector/canvas.

### Scene Graph Model

`scene-graph.js` defines `SceneGraphNode` with:

- `id`, `pageId`, `layer`, `kind`, `renderClass`
- `sourceId`, `sourceNode`
- `parentId`, `childIds`, `depth`
- `localBounds`, `worldBounds`, `clipBounds`, `visibleBounds`
- `localTransform`, `worldMatrix`
- `constraints`, `layout`
- `dirty`

`createSceneGraph()` supports upserting document nodes, setting parents, recomputing dirty transforms/bounds, hit-testing, and collecting render commands.

### Engine Snapshot Contract

The JS-to-engine snapshot is normalized by `engine-host/snapshot.js` and consumed by `EngineHost`:

- `camera`: viewport scale/pan/bounds.
- `page`: page bounds/background/grid/ruler state.
- `paintedRects`: solid/gradient/image/ellipse/rounded-rect paint commands.
- `textQuads`, `textGlyphs`, `textAtlasPages`: text rendering payload.
- `vectorTriangles`: triangulated vector payload.
- `interactionNodes`: hit-test rectangles and interaction metadata.
- `frameLabelNodes`: frame/component label metadata.
- `resources`: texture pages, image resources, gradient resources.
- `directCommands`: prebuilt commands for shapes/chrome/fallback paths.

If this shape changes, update JS normalization, `engine/src/snapshot.rs`, and command generation in the Rust engine.

## 5. Business Logic Layer

### Page and Tree Normalization

During bootstrap:

- Child ids are grouped by `parentId`.
- Siblings are sorted with `compareNodeTreeOrder`.
- Page roots are normalized from `topLevelIds` when available.
- Legacy root order is reversed if it matches old decoded order.
- Invisible page nodes are filtered from user-visible pages.

### Selection and Hit Testing

The selection path combines multiple sources:

- WebGL/WASM `interactionNodes` if the host is available.
- Scene graph/document hit candidates.
- DOM target hints for local objects and text/vector handles.
- Fallback rectangle math.

Important decision paths:

- Direct selection modifiers can bypass wrapper/drill behavior.
- Candidate order uses tree/render order, depth, render class, edge distance, own visuals, and wrapper heuristics.
- Repeated clicks can cycle through overlapping candidates using `selectionHitCycle`.
- Frame label clicks can start node drag directly.
- Local object selection is separate from document node selection.

### Rendering Mode Decision

`documentRenderMode` is read from URL query or `localStorage` and normalized to:

- `raster`: default/high-fidelity fallback.
- `tiles`: tiled raster + partial GPU promotion.
- `gpu`: full GPU path where safe.

The flags derived from mode:

- `useDocumentTiles`
- `useGpuDocumentScene`
- `usePartialGpuDocumentScene`

Large documents may still fall back to raster/tile paths even when GPU mode is requested.

### Render Cache Invalidation

Critical revision/cache fields include:

- `documentContentRevision`: bumped by document mutations; render derive caches depend on it.
- `sceneDocumentAssetRevision`: image/font/asset readiness changes.
- `sceneDocumentNodeImageReadyRevision`: node-image readiness changes.
- `sceneDocumentTileImageGeneration`: tile image cache generation.
- `renderDeriveCache`, `renderDocumentMarkupCache`, `embeddedSceneDocumentMarkupCache`.
- Vector triangle/command caches and cull caches.
- Text atlas and glyph atlas signatures/revisions.

Correctness rule: any committed mutation that changes document structure, bounds, paint, text, image, or render ownership must invalidate the relevant derived caches.

### Incremental Derive Fast Path

`useIncrementalDerive` allows position-only and safe layout moves to update cached scene nodes without full O(N) re-derive. It is guarded by type sets in `core/constants.js`.

Risk rule: if a mutation changes child ownership, render class, text metrics, paint, masks, effects, component instance expansion, or visibility, prefer a full cache clear over incremental shift.

### Inspector Mutation Flow

Inspector UI generally follows:

1. User changes a control.
2. Event handler identifies a `data-design-*` target.
3. `commitSelectedNodeMutation(...)` or a specialized setter creates the next node record.
4. Mutation mirrors to realtime through `syncNodeRecord` when document-backed.
5. Derived caches are invalidated by mutation kind.
6. Optional interactive preview keeps canvas responsive during scrub/color edits.
7. Inspector, sidebar, chrome, and canvas are re-rendered.

Mutation kinds commonly include layout, appearance, text, effects, and structural changes.

### Local Tool Logic

Local overlay tools are stored in `state.localObjects` and persisted separately from source document nodes. Tools include frame, rectangle, ellipse, line, arrow, polygon, star, pen/path, text, and comments.

Tool lifecycle:

1. Active tool is selected from quick toolbar/shortcuts.
2. Pointer down creates or selects a draft/local object.
3. Pointer move updates draft geometry, snapping, modifiers, auto-pan.
4. Pointer up commits or discards based on min-size/validity.
5. Local history and persistence are updated.
6. Canvas/toolbar/inspector re-render.

### Realtime Mutation Flow

Authenticated document mode wires `window.FigmaViewerApi`, realtime session tokens, WebSocket transport, optional Yjs adapter, presence, and viewer polling.

Document mutations route through chokepoints such as `syncNodeRecord`, page sync helpers, and comment/doc event dispatch. Pending mutations are queued until realtime is ready and then flushed.

### Export Flow

There are two export paths:

- Local browser export builds an SVG payload from current page/selection, rasterizes via `Image` + canvas for PNG/JPG, or downloads SVG directly.
- Server export creates `/v1/documents/{id}/jobs` with `kind: export`, polls `/v1/jobs/{jobId}`, and downloads the returned URL.

Manifest-only documents fall back to local export.

### Validation Rules and Guards

Common guards:

- Public viewer/read-only body classes block mutating paste/drop/upload actions.
- Clipboard/drop image upload enforces MIME and 10MB limit.
- Numeric inspector inputs are parsed and clamped.
- Minimum sizes are enforced during resize and shape creation.
- Vector edit mode disables incompatible paste/actions.
- Auth API refresh retries once on unauthorized responses.
- Share invite validates email format before API calls.
- Export dimensions are clamped to safe maximums.

## 6. Full System Flow

### Split Manifest Flow

```text
User opens /design/
  → viewer-loader.js shows upload shell
  → user uploads .fig
  → POST converter /api/convert
  → server returns manifest URL / viewer URL
  → browser navigates to /design/?manifest=...
  → loadManifest()
  → fetch manifest JSON
  → normalize asset URLs and runtime font CSS
  → window.FigmaViewerApp.bootstrapViewer(payload, { manifestUrl })
  → indexes/state/caches/event handlers/render hosts initialized
  → render(true)
  → loading skeleton waits for document reveal helpers
  → viewer becomes visible
```

### Authenticated Document Flow

```text
User opens /design/?doc=<id>
  → auth-gate checks localStorage auth
  → loadDocMode()
  → apiFetch(/v1/documents/<id>) and /v1/me
  → fetch document manifest URL when present
  → normalize manifest
  → bootstrapViewer(payload, { documentId, me, role, manifestUrl, ... })
  → mount comments panel
  → mint realtime session
  → connect realtime WebSocket / optional Yjs binding
  → publish presence/viewers
  → render and reveal
```

### Render Frame Flow

```text
render(forceFit)
  → renderQuickToolbar()
  → renderSidebar()
  → renderSidebarPanel()
  → syncAsideLayout()
  → renderCanvas(forceFit)
      → update/fit camera if needed
      → collect current page document nodes
      → derive renderable document scene nodes
      → build scene graph view
      → decide raster/tile/GPU ownership
      → build document markup and/or GPU snapshots
      → update base and overlay EngineHost snapshots
      → draw scene-document canvas/tile images if needed
      → draw scene chrome layer/rulers/labels/handles
      → sync transient DOM editors and overlays
  → render modals/menus/flyouts
```

### Pointer Selection/Drag Flow

```text
sceneStage pointerdown
  → ignore if viewport pan modifier is active
  → gradient handles first
  → selection resize/rotate handles
  → local pen/document vector points
  → frame label drag
  → local object handles/selection
  → document hit test at world point
  → choose preferred drag and click selection ids
  → startNodeDrag or focus selection

document pointermove
  → update active drag/resize/rotate/marquee/local/vector operation
  → run edge auto-pan when pointer nears viewport edge
  → schedule canvas/chrome refresh

document pointerup/cancel
  → completePointerAction()
  → commit mutation/history/realtime when valid
  → clear transient state
  → render affected UI
```

### Inspector Edit Flow

```text
inspector event target
  → identify data-design-* action/input/flyout
  → parse value and determine mutation kind
  → optional begin interactive preview
  → commitSelectedNodeMutation / specialized mutator
  → syncNodeRecord / realtime mirror
  → mark document dirty and clear caches
  → update inline display/flyouts
  → renderInspector()
  → renderCanvas(false, preservation options)
```

### Realtime Flow

```text
loadDocMode()
  → mintRealtimeSession()
  → wireRealtimePresence()
  → buildPipeline()
      → RealtimeClient opens WebSocket
      → RealtimeSync/Yjs binding listens for mutation frames
      → outbound local mutations queue until ready
      → inbound mutations apply snapshots to local nodes/pages/comments
      → presence/awareness frames update overlay
  → reconnect/backoff on disconnect
  → pagehide/unload sends close/teardown
```

### Paste/Drop Image Flow

```text
paste/drop image
  → skip if target is text input/contentEditable
  → block if vector edit or read-only
  → validate MIME and size
  → POST /v1/documents/{id}/assets via FigmaViewerApi.apiFetch
  → load natural image size
  → add image URL to data.imageMap
  → create RECTANGLE node with IMAGE fill
  → syncNodeRecord and children/page indexes
  → structuralMutationFinalize()
  → render and show hint
```

## 7. Side-Effect Layer

### Network Calls

`viewer-loader.js`:

- `POST {converterBase}/api/convert`
- `GET manifestUrl`
- `GET /v1/documents/{id}`
- `GET /v1/me`
- `POST /v1/auth/refresh`
- `GET/POST/PATCH/DELETE comments endpoints`
- `POST /v1/documents/{id}/session`
- `GET /v1/documents/{id}/viewers`
- WebSocket realtime connection through `RealtimeClient`

`viewer-app.js`:

- `POST /api/import-url`
- `POST /v1/documents/{id}/restore`
- `GET/POST/DELETE /v1/documents/{id}/share`
- `POST /v1/users/resolve`
- `GET/POST/DELETE public share token endpoints through share helpers`
- `POST /v1/documents/{id}/jobs`
- `GET /v1/jobs/{jobId}`
- `POST /v1/documents/{id}/assets`
- plugin route navigation under `/plugins/`

### Browser Storage

- `figma.auth`: auth tokens.
- `figma.accounts`: auth account hints.
- `figma.share_role`: public/share role hint.
- `figma-viewer:ui-prefs:v1` or keyed variant: sidebar/inspector widths, minimized UI, page section sizes.
- `figma.viewer.documentRenderMode`: raster/tiles/gpu render mode.
- Per-document local scene key from `buildPersistenceKey()`: local objects, comments, ruler guides, persisted document overlays/changes.
- Render profile flags in `figma-viewer-render-profile`.

### DOM and Browser APIs

- Creates/removes modal roots, comments panel, presence overlay, tool hints, temporary anchors.
- Uses `requestAnimationFrame`, timers, idle callbacks where available.
- Uses canvas 2D APIs, WebGL2 through `EngineHost`, `Image`, `Blob`, `URL.createObjectURL`, `canvas.toBlob`, `canvas.toDataURL`.
- Uses clipboard APIs for copy/paste payloads and PNG copy.
- Uses `window.location`, hash/query state, `window.open`, and file download anchors.
- Uses pointer capture for drag/scrub operations.

### Generated Runtime Assets

- Runtime font CSS is inserted into `#runtime-font-faces`.
- Image uploads mutate `data.imageMap` with `local-asset-*` refs.
- Local exports create object URLs and revoke them after download/rasterization.

## 8. Risky Areas

### Heavy Coupling

- `viewer-app.js` is closure-heavy: most helpers depend on shared `state`, `data`, `nodes`, `nodeById`, `childrenById`, `el`, and render caches.
- Many functions have side effects beyond their names, especially mutation helpers that also sync realtime, update indexes, clear caches, persist, and render.
- Extracted modules may duplicate or lag behind monolith behavior.

### Cache Correctness

- Missing a cache invalidation can render stale document visuals, hit-test stale bounds, or keep old text/image data.
- Over-invalidating is usually safer than under-invalidating, but can hurt performance on large files.
- `documentContentRevision` is the key correctness signal for render derive caches.

### Rendering Ownership Ambiguity

The same visual may be represented in multiple places:

- Raster document canvas.
- GPU base host.
- GPU overlay host.
- 2D chrome canvas.
- DOM stage content.

Before fixing a visual bug, determine the owning layer with DOM inspection/debug summaries.

### Realtime and Local Mutation Races

- Local optimistic state can diverge from inbound realtime snapshots.
- Pending mutation queues flush after connection readiness; order matters.
- Page/document events can arrive while modals or comments are open.
- Yjs adapter batches updates to avoid one WebSocket frame per keystroke.

### Input/Event Ordering

- Pointer handlers prioritize gradient handles, selection handles, vector points, frame labels, local objects, then document selection.
- Global `click`, `keydown`, `pointerup`, and modal outside-click handlers can interfere with nested flyouts.
- Invalid nested buttons in HTML can silently alter hit targets; keep action controls as siblings where needed.

### Large Document Performance

- Full-page derivation/rasterization can be expensive; rely on spatial index, tiles, partial GPU promotion, and budgets.
- Text atlas generation, vector triangulation, and image rasterization can block if budgets are bypassed.
- Some cache limits and budgets in `core/constants.js` are tuned for current behavior.

### WASM Contract Drift

- `engine-host/constants.js` has `REQUIRED_WASM_API_VERSION`.
- If Rust exports, command stride, snapshot fields, or command encodings change, update JS and rebuild `apps/viewer_app/engine/pkg`.
- Mock bridge fallback must continue to work unless deliberately removed.

### Public/Read-only Mode

- Body classes from `public-mode.js` gate editing behavior in multiple places.
- New mutating actions must check read-only/public role state.

## 9. How To Modify This System

### First Decision

Classify the change before editing:

- **Upload/manifest/auth load**: start in `viewer-loader.js`.
- **Static shell/DOM anchors**: start in `index.html` and `viewer.css`.
- **Canvas/document rendering**: start in `viewer-app.js`, render ranges, then `engine-host/*` if GPU-owned.
- **WASM camera/hit-test/commands**: start in `engine-host/*` and `engine/src/*`.
- **Scene graph ownership/bounds**: start in `scene-graph.js`, then the scene graph usage in `viewer-app.js`.
- **Inspector controls**: start in `viewer-app.js` inspector ranges; check `modules/inspector/*` only if the active panel delegates there.
- **Sidebar/layers/pages**: start in `viewer-app.js` sidebar/page/layer tree ranges.
- **Local tools/comments**: start in `viewer-app.js` local tool/comment ranges and `viewer-loader.js` for API comments panel.
- **Realtime**: start in `viewer-loader.js`, `realtime-client.js`, `realtime-sync.js`, `yjs-adapter.js`, then mutation chokepoints in `viewer-app.js`.

### Change Map

| If changing... | Touch/read these first |
| --- | --- |
| Manifest load or asset URL rewriting | `viewer-loader.js:300-519` |
| Authenticated doc mode | `viewer-loader.js:550-777` |
| Comments panel API UI | `viewer-loader.js:778-1190`, `viewer.css` comments styles |
| Realtime/presence | `viewer-loader.js:1204-2215`, `realtime-client.js`, `realtime-sync.js`, `yjs-adapter.js` |
| Initial state fields | `state/create-state.js`, all reads/writes in `viewer-app.js` |
| DOM anchors | `index.html`, `viewer-app.js:735-839`, `viewer.css` |
| Layout/sidebar/inspector widths | `viewer-app.js:840-1093`, `core/constants.js` |
| Render mode/tile/GPU flags | `viewer-app.js:1270-1400`, `core/constants.js`, `engine-host/*` |
| Scene document raster/tiles | `viewer-app.js:1727-3331`, `51691-52854` |
| Text rendering/atlas | `viewer-app.js:5077-6778`, text-related snapshot builders |
| Scene graph | `scene-graph.js`, `viewer-app.js` scene graph setup/usage |
| Selection/hit testing | `viewer-app.js:50949-51618`, pointer handlers `54739-55234` |
| Frame labels/rulers/chrome | `viewer-app.js:26000-28000`, `50000-50360` |
| Sidebar/layers/pages | `viewer-app.js:27000-30850`, event handlers `52871-54738` |
| Inspector Design tab | `viewer-app.js:30000-40500`, `60080-61450`, `modules/inspector/design-panel.js` |
| Variables manager | `viewer-app.js:36000-38000` |
| Export | `viewer-app.js:45500-46030`, project/export menu handlers |
| Keyboard shortcuts | `viewer-app.js:55249-56446`, `viewer-app/keyboard-shortcuts-data.js` |
| Local overlay tools | `viewer-app.js:18000-24000`, pointer handlers |
| Paste/drop image upload | `viewer-app.js:61780-62165` |

### Refactoring Guide

- Prefer extracting pure helpers that accept explicit arguments over moving closure-dependent code directly.
- Do not move a function until all hidden dependencies are listed: `state`, `data`, `nodes`, `nodeById`, `childrenById`, `el`, caches, render hosts, realtime helpers.
- Keep mutation chokepoints centralized. New code should route node writes through existing sync/commit helpers instead of mutating `nodes` and `nodeById` ad hoc.
- When adding state, add it to `createInitialState`, initialize restoration/persistence if needed, and search for render/reset paths.
- When adding DOM nodes, update `index.html`, `viewer.css`, `el` cache, event handlers, and any minimized/public/read-only state.
- When adding a render snapshot field, update JS snapshot normalization, Rust snapshot structs, command generation, mock bridge behavior, and API version.
- When changing selection/hit-testing, verify both WASM host and JS fallback paths.
- When editing visual parity, identify whether the target is GPU, raster canvas, chrome canvas, or DOM before patching.

## 10. Agent Optimization Notes

### Read These First

1. `index.html:34` for upload shell and static app DOM anchors.
2. `index.html:1221` for script load order.
3. `viewer-loader.js:482` for manifest load.
4. `viewer-loader.js:656` for authenticated doc load.
5. `viewer-app.js:13` for bootstrap and top-level indexes.
6. `state/create-state.js:11` for the full state shape.
7. `viewer-app.js:735` for DOM element cache.
8. `viewer-app.js:1270` for render mode flags.
9. `viewer-app.js:52854` for top-level render orchestration.
10. `viewer-app.js:54739` for canvas pointer selection/drag behavior.

### High-Value Debug Hooks

Use `window.__viewerDebug` in the browser console or audit scripts. Useful methods include:

- `getStateSnapshot()`
- `getNodeSummary(nodeId)`
- `findNodeSummariesByName(pattern, limit)`
- `getPageSummary(pageRef)`
- `getDocumentSceneSummary()`
- `getRenderableNodeDebug(nodeId)`
- `getRenderableNodeSummariesInWorldRect(rect)`
- `getSelectionCandidateIdsAtClientPoint(x, y)`
- `getSelectionCandidateDetailsAtWorldPoint(x, y)`
- `selectNode(nodeId)`
- `centerNode(nodeId)`
- `fitNode(nodeId)`
- render-mode/debug toggles exposed in the same object

### Known Hotspots

- `viewer-app.js:13-839`: bootstrap, indexes, debug API, DOM cache.
- `viewer-app.js:1200-1400`: render caches and document render mode flags.
- `viewer-app.js:17000-17600`: local history and persisted document/page state.
- `viewer-app.js:18000-24000`: local objects/tools, comments, text editors, missing fonts/URL/share setup.
- `viewer-app.js:26000-30000`: scene labels, auto-layout metrics, pages/layer tree structural mutations.
- `viewer-app.js:30000-40500`: realtime mutation mirror, inspector sections, design controls, variables.
- `viewer-app.js:42000-46750`: renderable node collection, component instance materialization, GPU snapshot building, export helpers.
- `viewer-app.js:50000-52880`: rulers/chrome, transforms, hit testing, `renderCanvas`, `render`.
- `viewer-app.js:54700-56583`: scene pointer/keyboard/viewport interaction handlers.
- `viewer-app.js:60050-61776`: inspector event handling and flyout controls.
- `viewer-loader.js:1204-2215`: realtime/presence pipeline.
- `engine-host/host.js`: host lifecycle, WASM/mock bridge coordination.
- `engine-host/snapshot.js`: snapshot normalization contract.
- `engine-host/renderer.js`: WebGL shaders, command rendering, chrome/ruler commands.

### Critical Constraints

- Treat `viewer-app.js` as source of truth for active behavior unless an extracted module is demonstrably wired in.
- Do not remove fallback paths without checking mock bridge, raster mode, manifest-only mode, and public/read-only mode.
- Do not make visual changes from screenshots alone when live DOM/canvas/GPU layer ownership can be inspected.
- Always keep scene snapshot shape consistent across JS host, Rust engine, and mock bridge.
- For Rust/WASM changes, run `npm run check:engine` and `npm run build:engine`.
- For viewer-only changes, at minimum run targeted syntax/smoke checks where practical.

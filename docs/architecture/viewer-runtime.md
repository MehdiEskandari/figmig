---
id: architecture-viewer-runtime
type: architecture
surface: Design editor
owners:
  - apps/viewer_app/index.html
  - apps/viewer_app/viewer-loader.js
  - apps/viewer_app/viewer-app.js
  - apps/viewer_app/engine-host
  - apps/viewer_app/scene-graph.js
tags:
  - viewer
  - rendering
  - state
status: active
last_verified: 2026-07-13
---

# Viewer Runtime

## Entrypoints

| File | Active role |
| --- | --- |
| `index.html` | DOM anchors, loading shell, layer stack, script order |
| `auth-gate.js` | synchronous redirect for private document routes |
| `public-mode.js` | public/share role body state |
| `viewer-loader.js` | manifest/doc boot, API, comments, realtime, presence |
| `viewer-app.js` | editor state, UI, rendering orchestration, interactions, mutations |
| `scene-graph.js` | structural graph and geometry helpers |
| `engine-host.js` and `engine-host/` | WebGL host, WASM/mock bridge, resources and command rendering |
| `realtime-*.js` | transport framing and sync |
| `yjs-*.js` | optional browser Yjs binding |

`viewer-app.js` is currently about 76,000 lines. Extracted helpers reduce duplication, but the monolith remains the operational owner until the active graph says otherwise.

## Boot Modes

### Manifest Mode

```text
/design/?manifest=<manifest-url>
  -> viewer-loader.loadManifest()
  -> fetch JSON with progress
  -> normalize asset and CSS URLs
  -> install font-face CSS
  -> FigmaViewerApp.bootstrapViewer(payload, { manifestUrl })
```

This path can run with only the Python app host.

### Authenticated Document Mode

```text
/design/?doc=<document-uuid>
  -> auth gate reads figma.auth
  -> viewer-loader.loadDocMode()
  -> GET document metadata
  -> fetch/import manifest when present
  -> bootstrap viewer
  -> POST document session
  -> connect realtime WS and presence
  -> mount comments/public APIs
```

The exact request set evolves; inspect `loadDocMode`, `mintRealtimeSession`, and `wireRealtimePresence` before changing it.

## Script Order

`index.html` loads the runtime in this order:

1. auth gate
2. public mode
3. scene graph
4. engine host
5. Yjs import map and loader
6. realtime codec/client/sync
7. viewer loader
8. draw preset assets
9. viewer app

The loader is a classic script and the app is an ES module. The loader waits for `window.FigmaViewerApp` before bootstrapping.

## State Ownership

The viewer combines several state classes:

- decoded/imported document records
- authenticated live document records
- selection, hover, tool, camera, inspector, menu, and modal state
- local-only objects/comments/drafts
- local history and clipboard state
- realtime pending/remote mutation state
- rendering caches, snapshots, atlases, and resource registries

Before changing a mutation, identify:

1. canonical record being mutated
2. local preview state
3. undo/history boundary
4. realtime serialization path
5. derived cache invalidation
6. render owner
7. persistence fallback

## Rendering Stack

Important viewport layers:

1. base GPU canvas
2. scene stage
3. 2D document canvas
4. overlay GPU canvas
5. 2D chrome canvas
6. DOM stage content

The stack is hybrid:

- WebGL/WASM renders supported scene commands and query math.
- 2D canvas keeps document raster/tile fallback available.
- overlay/chrome paths draw selection, rulers, labels, glyphs, and interaction feedback.
- DOM owns transient text/comment editors and selected local affordances.

Never patch a visual mismatch until its active owner is classified as GPU, document canvas, chrome canvas, or DOM.

## Engine Host Contract

`EngineHost` starts with `MockEngineBridge` and attempts to load the generated WASM bridge. The API version is guarded by `REQUIRED_WASM_API_VERSION`.

If command, snapshot, or exported engine APIs change, inspect:

- `apps/viewer_app/engine-host/constants.js`
- `apps/viewer_app/engine-host/snapshot.js`
- `apps/viewer_app/engine-host/bridges.js`
- `apps/viewer_app/engine-host/host.js`
- `engine/src/snapshot.rs`
- `engine/src/command.rs`
- `engine/src/lib.rs`

Then run both `npm run check:engine` and `npm run build:engine`.

## Active Versus Stale Modules

The active graph test intentionally prevents accidental imports from old extraction trees. Directory names such as `rendering/` or `modules/rendering/` do not make a module authoritative.

Run:

```bash
node --test apps/viewer_app/active-module-graph.test.mjs
```

This validates parse/link integrity, cycles, and stale-tree exclusion.

## Debug Surfaces

The viewer exposes:

- `window.FigmaViewerApp`
- `window.__figmaViewerDebug`
- `window.FigmaViewerApi`
- custom readiness and realtime state events

Debug APIs are internal and can change. Search the assignment blocks around `window.__figmaViewerDebug` and the public API block at the end of `viewer-app.js` before relying on a method.

## High-Risk Changes

- boot or loader reveal timing
- selection source-of-truth changes
- document/local object projection
- snapshot or render invalidation
- inspector mutation routing
- layer hierarchy/order
- WebGL resource lifecycle
- protocol version changes
- auth/public mode branching

For these changes, pair focused unit/contract tests with a live browser scenario.

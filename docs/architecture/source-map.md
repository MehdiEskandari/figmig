---
id: architecture-source-map
type: architecture
surface: Code ownership routing
owners:
  - apps
  - backend
tags:
  - ownership
  - routing
  - agents
status: active
last_verified: 2026-07-13
---

# Source Map

Use this document to choose the first files to inspect. Owner paths are entrypoints, not permission to skip call-site tracing.

## Task Routing

| Task | Primary owner | Adjacent contracts |
| --- | --- | --- |
| Browser route/static hosting | `apps/converter_app/server.py` | every `apps/*_app/` entrypoint |
| Local `.fig` conversion | `apps/converter_app/pipeline.py`, `parse_canvas.cjs` | `apps/converter_app/server.py`, viewer manifest loader |
| URL-to-manifest import | `apps/converter_app/url_importer.py` | local job assets, viewer manifest loader |
| Design editor boot | `apps/viewer_app/viewer-loader.js` | API sessions, manifests, auth gate, realtime |
| Design editor UI/state/rendering | `apps/viewer_app/viewer-app.js` | imported `core/`, `data/`, `inspector/`, `viewer-app/` helpers |
| WebGL/WASM host | `apps/viewer_app/engine-host/` | `engine/` package and viewer snapshots |
| Viewer scene graph | `apps/viewer_app/scene-graph.js` | viewer collections and hit testing |
| Viewer inspector | `apps/viewer_app/inspector/` plus `viewer-app.js` | selection/mutation helpers under `viewer-app/` |
| Viewer realtime client | `viewer-loader.js`, `realtime-*.js`, `yjs-*.js` | API session endpoint and realtime protocol |
| Files/projects/admin UI | `apps/files_app/src/components/`, `src/features/` | typed adapters in `src/legacy/`, platform manifest, API routes |
| Login/auth UX | `apps/login_app/src/` | shared `packages/session/`, API auth routes and tab storage |
| Public share flow | `apps/share_viewer_app/index.html` | API share-token routes and viewer public mode |
| Invite flow | `apps/login_app/src/features/account-entry/`, `apps/invite_app/index.html` | API invite routes, one-shot tab handoffs and login return handling |
| Product-owner admin | `apps/admin_app/`, `figma-api/src/app_admin.rs` | five credential fields, Telegram OTP, Redis admin session |
| HTTP endpoint | `backend/crates/figma-api/src/app.rs` | feature module, middleware, storage |
| Authorization | `figma-api/src/permissions.rs`, feature handler | tenancy/domain types and tests |
| Realtime frames | `figma-protocol/src/realtime.rs` | browser codec, realtime WS handler |
| Realtime rooms/persistence | `figma-realtime/src/rooms.rs`, `ws.rs` | `figma-crdt`, storage, routing |
| Background job | `figma-api/src/jobs.rs`, `figma-worker/`, `figma-converter/` | protocol/domain job DTOs and NATS storage |
| Database schema | `backend/migrations/` | SQLx queries and `.sqlx` cache |
| Backend configuration | service `config.rs`, `figma-storage` config | `backend/.env.example`, start scripts |
| Load/chaos testing | `backend/crates/figma-load/` | live API and realtime services |

## Active Viewer Modules

`apps/viewer_app/active-module-graph.test.mjs` rejects active imports from these stale/scaffold trees:

- `rendering/`
- `interactions/`
- `modules/rendering/`
- `modules/interactions/`
- `modules/state/`
- `modules/ui/`
- `viewer-app-integrated.js`

Do not patch those directories for runtime behavior unless the task explicitly activates them and updates the graph test.

Active extracted families currently include:

- `core/`: constants, records, ordering, visibility, general utilities
- `data/`: page order and variable resolution; other files require import verification
- `state/`: initial state and selection controller
- `engine-host/`: active WebGL/WASM host
- `inspector/`: active section renderers imported by `viewer-app.js`
- `viewer-app/`: active focused controllers, utilities, data, and contracts
- `modules/inspector/inspector-core.js`: active inspector core

Verify any specific file with:

```bash
rg -n "from './path/to/file.js'|from \"./path/to/file.js\"" apps/viewer_app/viewer-app.js
node --test apps/viewer_app/active-module-graph.test.mjs
```

## Files Application Entry

`apps/files_app/index.html` performs synchronous theme and credential ingress, then loads the application guard and one React bundle. `src/main.tsx` installs the typed integration APIs, mounts React surfaces and calls `startFilesPlatform()` from the Vite virtual module.

`scripts/files-platform-plugin.mjs` assembles the remaining platform adapters in the order declared by `apps/files_app/src/platform/host-manifest.mjs`. The fragments execute in one private lexical scope, ending with feature host connections and account bootstrap. The plugin watches each fragment as a build input. Production ships the compiled bundle rather than these individual modules.

For feature changes, start with the corresponding `src/features/` store/API and `src/components/` surface, then follow its `src/legacy/` adapter to the platform host. When changing platform composition:

- preserve initialization order in the manifest
- inspect direct references within the composed scope and the explicit `FigmigFilesHost` façade
- preserve identity/revision checks and owner cleanup on account or workspace changes
- rebuild the Files bundle and exercise startup and the affected user flow

Browser regression fixtures install their own compatibility getters; those bare helper exports are not part of production startup.

## Backend Crate Map

| Crate | Responsibility |
| --- | --- |
| `figma-domain` | shared domain models and errors |
| `figma-protocol` | REST DTOs and realtime binary frames |
| `figma-storage` | PostgreSQL, Redis, S3, NATS adapters |
| `figma-crdt` | Yrs document store, snapshots, rollups, compaction policy |
| `figma-auth` | Argon2id, JWT, Redis refresh sessions |
| `figma-observability` | tracing, metrics, readiness, shutdown, audit helpers |
| `figma-render` | headless render trait/scaffold; verify implementation before using |
| `figma-api` | HTTP router and product handlers |
| `figma-realtime` | WebSocket rooms, presence, persistence, maintenance |
| `figma-worker` | job dispatcher and handlers |
| `figma-converter` | import/export/convert/thumbnail job implementation |
| `figma-cli` | migrations, keys, seeds, verification, backup/operations |
| `figma-load` | realtime, job, reconnect, and chaos load harness |

## Search Recipes

```bash
# Find an HTTP route and handler.
rg -n '"/v1/.+target' backend/crates/figma-api/src/app.rs

# Find browser callers of an endpoint.
rg -n '/v1/.+target' apps

# Find a viewer helper owner and tests.
rg -n 'helperName' apps/viewer_app/viewer-app.js apps/viewer_app/**/*.test.mjs

# Find a backend type across service boundaries.
rg -n 'TypeName' backend/crates

# Find all environment reads.
rg -n 'std::env::var|env::var' backend/crates
```

---
id: docs-home
type: handbook
surface: Documentation entrypoint
owners:
  - docs/README.md
  - apps
  - backend
tags:
  - docs
  - agents
  - navigation
status: active
last_verified: 2026-07-13
---

# Figmig engineering handbook

This folder is the maintained map of the product implemented under `apps/` and `backend/`. It is optimized for engineers and coding agents that need to find the active owner, understand a cross-system flow, make a focused change, and validate it without trusting stale plans.

## Authority

Use this precedence when sources disagree:

1. Executed source and tests in `apps/` and `backend/`.
2. Runtime entrypoints and configuration in those trees.
3. This handbook.
4. Historical notes, phase reports, comments, and root-level research files.

Treat words such as `phase`, `task`, `M14`, or `planned` as history unless the described code is reachable from an active entrypoint. A file that exists is not necessarily active.

## Start Here

| Need | Read |
| --- | --- |
| Understand the whole system | `docs/architecture/system-overview.md` |
| Find the owning files | `docs/architecture/source-map.md` |
| Connect an MCP client and inspect or edit a design | [Figmig MCP guide](operations/figmig-mcp.md) |
| Work on the design editor | `docs/architecture/viewer-runtime.md` |
| Work on API, realtime, storage, or jobs | `docs/architecture/backend-runtime.md` |
| Understand product data flows | `docs/architecture/data-and-control-flows.md` |
| Deploy on a company network | [Company deployment](operations/company-deployment.md) |
| Install development tools | `docs/operations/installation.md` |
| Understand frontend ownership | `docs/frontend-react-inventory.md` |
| Start or inspect the local stack | `docs/operations/local-development.md` |
| Manage local goals, tasks, agents, and evidence | `docs/operations/parity-ops.md` |
| Choose validation commands | `docs/operations/testing-and-validation.md` |
| Debug a failure systematically | `docs/operations/debugging.md` |
| Run a Figma parity task | `docs/workflows/figma-parity.md` |
| Make a cross-layer product change | `docs/workflows/change-playbooks.md` |
| Review HTTP route families | `docs/reference/http-api.md` |
| Review browser routes and storage | `docs/reference/browser-runtime.md` |
| Review service ports and dependencies | `docs/reference/services-and-ports.md` |
| Review backend configuration | `docs/reference/configuration.md` |
| Assess current product maturity | `docs/reference/product-maturity.md` |
| Plan the path toward Figma Design parity | `docs/backlog/figma-design-parity-roadmap.md` |
| See known uncertainty and debt | `docs/backlog/revalidation.md` |
| Maintain this folder | `docs/contributing/documentation.md` |

## Fast Agent Workflow

1. Parse the task into a user-visible surface and a data path.
2. Read `docs/architecture/source-map.md`.
3. Follow active imports, router wiring, or process entrypoints before editing.
4. Read the narrow architecture or workflow document for the affected subsystem.
5. Search tests adjacent to the owner files.
6. Patch the smallest coherent owner set.
7. Run focused validation, then broader validation if risk crosses a boundary.
8. Update docs only when a durable contract, route, owner, or workflow changed.

## Product Surfaces

The local Python host in `apps/converter_app/server.py` serves these browser applications:

| Route | Source | Purpose |
| --- | --- | --- |
| `/design/` | `apps/viewer_app/` | Design editor, manifest viewer, authenticated document editor |
| `/files/` | `apps/files_app/` | Files, projects, workspace administration, recent/shared content |
| `/login/` | `apps/login_app/` | Password, signup, reset, phone OTP, OAuth, TOTP entry |
| `/invite/` | `apps/invite_app/` | Invite preview and acceptance |
| `/share/` | `apps/share_viewer_app/` | Public share-token landing |
| `/admin/` | `apps/admin_app/` | Product-owner administration, separate from workspace admin |
| `/board/` | `apps/board_app/` | Lightweight board/FigJam-style surface |
| `/plugins/` | `apps/plugin_app/` | Sandboxed plugin manifest host |

## Backend Services

| Service | Port | Active responsibility |
| --- | ---: | --- |
| `figma-api` | `8080` | HTTP API, auth, tenancy, documents, sharing, administration, job enqueue |
| `figma-realtime` | `8081` | Document WebSockets, presence, CRDT rooms, event bridges, maintenance tasks |
| `figma-worker` | `8082` | JetStream job consumption, import/export/convert/thumbnail execution |
| `figma-converter` | `8083` | Operations-only placeholder process; conversion logic currently runs in the worker library |
| Python app host | `8123` | Browser apps, local `.fig` conversion, URL import, job assets |

## Current Reality

- `apps/viewer_app/viewer-app.js` is still the active design-editor orchestrator and is intentionally treated as a monolith with extracted helpers.
- `apps/viewer_app/active-module-graph.test.mjs` is the executable authority for which viewer module trees are active. The `rendering/`, `interactions/`, and several `modules/` trees contain stale or scaffold code and must not be assumed active.
- Auth and Files are separate React/Vite applications with typed Zustand feature stores. Files mounts React from `src/main.tsx`, then starts the platform composition assembled at build time by `scripts/files-platform-plugin.mjs`; `src/platform/host-manifest.mjs` declares its remaining adapter inputs and explicit host façade.
- The backend is a Rust workspace with 13 crates and four long-running binaries.
- The Python converter app and Rust `figma-converter` are different things. The Python service performs direct local upload/URL conversion. The Rust binary exposes only operations endpoints today; reusable conversion work is called by `figma-worker`.
- Product capability claims not reverified from source are deliberately kept in `docs/backlog/revalidation.md`, not stated as fact.
- Capability status and the current Figma Design distance are tracked in `docs/reference/product-maturity.md`. Visible UI alone never counts as implementation.

## Useful Commands

```bash
./start_all.sh
npm test
npm run test:viewer-render
cd backend && cargo test --workspace --all-features
cd backend && cargo clippy --workspace --all-targets --all-features -- -D warnings
node scripts/ai-specs.mjs validate
```

The last command validates documentation metadata and owner paths. It does not prove product behavior.

---
id: architecture-system-overview
type: architecture
surface: Whole product
owners:
  - apps
  - backend
tags:
  - architecture
  - services
  - browser-apps
status: active
last_verified: 2026-07-13
---

# System Overview

## System Shape

The repository contains two cooperating product halves:

- `apps/`: browser applications plus a lightweight Python host/converter.
- `backend/`: the Rust API, realtime, job, persistence, authentication, and operational stack.

```text
Browser
  |
  |  http://127.0.0.1:8123
  v
Python app host (`apps/converter_app/server.py`)
  |- /design/  -> viewer_app
  |- /files/   -> files_app
  |- /login/   -> login_app
  |- /invite/  -> invite_app
  |- /share/   -> share_viewer_app
  |- /admin/   -> admin_app
  |- /board/   -> board_app
  |- /plugins/ -> plugin_app
  |- /api/convert and /api/import-url
  `- /jobs/<job-id>/...

Browser apps
  |
  |  REST :8080             WebSocket :8081
  v                          v
figma-api                 figma-realtime
  |                          |
  | PG / Redis / NATS / S3   | PG / Redis / NATS / S3
  v                          v
PostgreSQL  Redis  NATS JetStream  MinIO/S3
                 |
                 v
             figma-worker
                 |
                 v
       figma-converter library
```

## Browser Applications

### Design Editor

`apps/viewer_app/` supports two boot modes:

- manifest mode: `/design/?manifest=<url>`
- authenticated document mode: `/design/?doc=<uuid>`

`viewer-loader.js` selects the mode, retrieves data, normalizes asset URLs, injects font CSS, mints realtime sessions when applicable, and calls `window.FigmaViewerApp.bootstrapViewer(...)`.

### Files and Workspace App

`apps/files_app/` is more than a recent-files shell. It owns:

- workspace and project navigation
- document lists, tags, stars, trash, bulk actions, import
- sharing and member-facing flows
- workspace admin pages
- organization admin pages
- billing/plan UI and plugin management surfaces

Files is a React/Vite application. Atomic components render its surfaces, and typed Zustand features own state and command lifecycles. `src/main.tsx` mounts React before starting one compiled platform composition. The remaining adapter fragments listed in `src/platform/host-manifest.mjs` share a private lexical scope inside that composition; they are not fetched as separate scripts. `FigmigFilesReact` and `FigmigFilesHost` expose explicit integration APIs, while compatibility state aliases are read-only projections.

The parser-blocking theme, auth, invite and OAuth ingress remains ahead of the application bundle. Session and workspace epochs fence late responses during account or workspace replacement. Feature owners retire requests, timers, listeners and native callbacks at their documented scope boundaries.

### Authentication and Landing Apps

- `login_app`: React Auth writes short-lived active access state and account metadata to tab storage; refresh credentials use the HttpOnly cookie. It also builds the React account-entry bundle for `/invite/`.
- `invite_app`: hosts the account-entry shell for invitation preview/acceptance and email verification.
- `share_viewer_app`: exchanges share tokens for public document sessions.
- `admin_app`: uses `figma.admin_session`, not normal user auth.
- `board_app` and `plugin_app`: isolated single-page surfaces with narrower contracts.

## Backend Services

### `figma-api`

The stateless HTTP front door. It owns:

- user auth, refresh sessions, OAuth, TOTP, phone OTP, PATs
- users, workspaces, organizations, groups, projects, documents
- sharing, invites, comments, notifications, stars, UI preferences
- administration, billing stubs/integration, plugins, webhooks
- realtime session minting and job submission
- liveness, readiness, deep health, metrics, OpenAPI output

The route authority is `backend/crates/figma-api/src/app.rs`.

### `figma-realtime`

The stateful collaboration service. It owns:

- `/ws` document collaboration sessions
- `/ws/user-events` per-user event stream
- Yrs room/subdocument loading and updates
- awareness/presence fan-out
- room ownership, migration, drain, and eviction
- snapshots and persistence coordination
- NATS bridges for comments, document events, memberships, audit webhooks
- periodic pruning, digest, and text-extraction tasks

### `figma-worker`

Consumes NATS JetStream jobs with PostgreSQL-backed idempotency. Active job kinds are:

- import
- export
- convert
- thumbnail

It calls the `figma-converter` library and owns post-import/post-export thumbnail side effects.

### `figma-converter`

This name has two meanings:

- Rust library: active conversion/import/export/thumbnail implementation used by `figma-worker`.
- Rust binary: operations endpoint placeholder on `8083`; it does not accept conversion requests today.

Do not route product work to the Rust binary merely because of its name.

## Persistence and Messaging

| System | Primary use |
| --- | --- |
| PostgreSQL | identity, tenancy, metadata, ACLs, jobs, updates, snapshots, comments, notifications, audit |
| Redis | refresh sessions, rate limits, presence, routing/ownership leases, locks, short-lived auth challenges |
| NATS JetStream | background jobs and cross-service event delivery |
| S3/R2/MinIO | document snapshots, rollups, assets, imports, exports, avatars |
| Browser localStorage | auth mirrors, multi-account state, local UI preferences, selected local editor state |
| Browser IndexedDB | files-app stale-while-revalidate caches for documents, members, projects |

## Architecture Invariants

1. `apps/` and `backend/` source outrank documentation.
2. Viewer active ownership is determined by the import graph, not directory names.
3. Authenticated document editing begins with API metadata/session calls; manifest viewing can bypass backend persistence.
4. Realtime peer broadcast and durable acknowledgement are separate concerns.
5. Job handlers must remain idempotent for at-least-once JetStream delivery.
6. Workspace admin and product-owner admin are separate security domains.
7. A coordinated protocol or manifest schema change must update every producer and consumer.

---
id: architecture-backend-runtime
type: architecture
surface: Backend services
owners:
  - backend/Cargo.toml
  - backend/crates/figma-api
  - backend/crates/figma-realtime
  - backend/crates/figma-worker
  - backend/crates/figma-converter
tags:
  - backend
  - rust
  - realtime
  - jobs
status: active
last_verified: 2026-07-13
---

# Backend Runtime

## Workspace

`backend/Cargo.toml` defines a Rust 2021 workspace with Rust `1.85` and 13 members. Shared lints forbid unsafe code and CI-style linting treats warnings as errors.

The services share adapters and DTOs rather than duplicating infrastructure logic.

## API Request Path

```text
HTTP request
  -> figma-api app router
  -> middleware/auth/rate-limit
  -> feature handler
  -> permission/domain checks
  -> SQLx / Redis / NATS / S3
  -> JSON response + audit/event side effects
```

Key files:

- router: `figma-api/src/app.rs`
- process wiring: `figma-api/src/main.rs`
- config: `figma-api/src/config.rs`
- state dependencies: `figma-api/src/state.rs`
- auth middleware: `figma-api/src/middleware.rs`
- permissions: `figma-api/src/permissions.rs`
- operations: `figma-api/src/ops.rs`

Feature modules generally align with route families: `documents.rs`, `workspaces.rs`, `comments.rs`, `share.rs`, and so on.

## Realtime Request Path

```text
POST /v1/documents/{id}/session
  -> API authorizes document access
  -> API selects realtime node and mints short-lived JWT
  -> browser connects to /ws
  -> realtime validates token and opens document/page room
  -> binary protocol handles sync, awareness, subscriptions, migration
  -> updates broadcast to peers
  -> persistence queue writes durable update batches
```

Primary owners:

- frame definitions: `figma-protocol/src/realtime.rs`
- route and upgrade: `figma-realtime/src/app.rs`
- socket loop: `figma-realtime/src/ws.rs`
- rooms and subscribers: `figma-realtime/src/rooms.rs`
- storage: `figma-crdt/` and `figma-storage/`
- browser codec: `apps/viewer_app/realtime-codec.js`

Protocol changes are coordinated changes. The viewer declares `VIEWER_PROTOCOL_VERSION` in `viewer-loader.js` and reloads on a newer server protocol.

## CRDT and Persistence

`figma-crdt` wraps Yrs persistence behind `DocStore`. `S3PgDocStore` uses:

- PostgreSQL for durable update rows and metadata
- S3/MinIO for snapshots and rollups
- Redis for locks and ownership coordination

The realtime service maintains in-memory document/page rooms, subscriber indexes, batching, persistence queues, snapshot triggers, and idle eviction.

Do not infer exact timing thresholds from old architecture prose. Read `figma-realtime/src/config.rs`, `rooms.rs`, and `figma-crdt/src/policy.rs`.

## Background Jobs

```text
API handler
  -> JobEnvelope
  -> NATS JetStream subject/consumer
  -> figma-worker claims job execution in PostgreSQL
  -> typed handler
  -> figma-converter library
  -> S3/PG artifacts and result
  -> mark completed / retry / failed
```

`figma-worker` registers import, export, convert, and thumbnail handlers. Handler output explicitly distinguishes:

- `Done`
- `Retry`
- `Failed`

The converter library promises idempotency by `job_id`. Preserve stable object keys and deterministic retry behavior.

## Service Operations

The API, realtime, worker, and converter binary expose:

- `/healthz`
- `/readyz`
- `/metrics`

The API also exposes `/healthz/deep` and `/v1/openapi.json`.

Readiness semantics differ by service:

- API probes PostgreSQL, Redis, NATS, and storage dependencies.
- realtime probes dependencies required for rooms/routing/events.
- worker probes its execution dependencies.
- converter binary currently has no live conversion dependency and reports ready after startup.

## Database Changes

Migrations are append-only under `backend/migrations/`. The current latest migration is `0051_users_admin_status.sql`.

For a schema change:

1. add a numbered migration
2. update SQLx queries and DTOs
3. update `.sqlx` offline metadata when required
4. run focused tests
5. run migration on a disposable database
6. update browser callers if response shape changes

Do not edit an applied migration to change production behavior.

## Security Boundaries

- normal access JWTs use the API audience
- realtime sessions use a separate audience and short TTL
- refresh sessions are Redis-backed and opaque
- app-admin requires five primary credentials plus Telegram OTP, then uses a separate Redis-backed admin session
- public share tokens are exchanged through dedicated routes
- permission checks belong server-side even when the browser hides controls
- browser `localStorage` is convenience state, not authorization

## Tests

Backend validation is distributed across:

- module unit tests
- integration tests under crate `tests/`
- API router tests
- realtime multi-client and persistence tests
- worker dispatch/export tests
- load/chaos scenarios in `figma-load`

Use `cargo test --workspace --all-features` for the full backend and a package/test filter during iteration.

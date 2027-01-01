---
id: workflow-change-playbooks
type: workflow
surface: Engineering changes
owners:
  - apps
  - backend
tags:
  - playbooks
  - changes
  - agents
status: active
last_verified: 2026-07-13
---

# Change Playbooks

## New or Changed API Capability

1. Add or update DTO/domain types in the narrowest shared crate.
2. Add handler logic and server-side permission checks.
3. Wire the route in `figma-api/src/app.rs`.
4. Add audit/event side effects when the neighboring routes do.
5. Add integration tests.
6. Update browser callers and error handling.
7. Update `docs/reference/http-api.md` only if the route family/contract changed durably.

## Browser Feature Backed by API

1. Identify the owning app and active bootstrap model.
2. Verify existing auth/refresh helper instead of creating another.
3. Add loading, empty, error, success, and permission states.
4. Keep optimistic state reversible.
5. Invalidate or refresh the correct caches.
6. Test backend behavior and browser lifecycle.

For `files_app`, preserve classic-script load order. For `viewer_app`, preserve canonical state, history, realtime, and render invalidation.

## Viewer Inspector Capability

1. Identify selection aggregation and visibility rules in `viewer-app.js`.
2. Find the active section renderer under `inspector/`.
3. Identify the mutation owner and preview/commit lifecycle.
4. Preserve mixed selection semantics.
5. Update history, realtime, caches, and render scheduling.
6. Add focused tests next to the helper/section.
7. Run a live inspector/canvas scenario.

Do not create a new high-level inspector panel module unless the active graph is intentionally changed.

## Viewer Rendering Change

1. Verify manifest/source fields.
2. Verify node transforms and scene bounds.
3. Classify GPU, canvas, chrome, or DOM ownership.
4. Inspect both mock and WASM bridges if the engine contract is involved.
5. Patch invalidation/resource lifecycle at the root cause.
6. Run focused tests and visual/performance audit.

## Realtime Protocol Change

1. Update `figma-protocol`.
2. Update realtime encoder/decoder/handler.
3. Update browser codec/client.
4. Decide whether `VIEWER_PROTOCOL_VERSION` changes.
5. Test handshake, sync, reconnect, migration, and older-client behavior.
6. Update load harness if it emits affected frames.

## Background Job

1. Add or update `JobKind` and typed payload/result.
2. Add API enqueue/read behavior.
3. Ensure NATS streams/consumers support the kind.
4. Add worker handler registration.
5. Implement idempotent converter behavior.
6. Define retry versus permanent failure.
7. Add dispatch and end-to-end tests.
8. Update browser polling if exposed to users.

## Database Migration

1. Add the next numbered migration.
2. Make compatibility/rollback expectations explicit.
3. Update SQLx queries and domain DTOs.
4. Regenerate `.sqlx` metadata if needed.
5. Test migration on disposable state.
6. Test old/empty/null data paths.

## Authentication Change

1. Define threat model and session boundary.
2. Implement server validation, rate limiting, and audit.
3. Keep login responses consistent where possible.
4. Update `figma.auth` and `figma.accounts` behavior carefully.
5. Test expiry, refresh, logout, multi-account, return URL, and failure states.
6. Never trust browser-visible roles for authorization.

## Refactor

1. Prove the active call graph.
2. Add characterization tests where behavior is implicit.
3. Move one coherent owner at a time.
4. Delete duplicate owners after wiring.
5. Keep public/global contracts stable or migrate all callers.
6. Run active graph and focused behavior tests.

Existing scaffold directories are not destinations by default. Prefer active owners unless the refactor explicitly replaces them.

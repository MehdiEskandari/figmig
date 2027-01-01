---
id: backlog-revalidation
type: backlog
surface: Documentation and architecture uncertainty
owners:
  - apps
  - backend
  - docs
tags:
  - backlog
  - audit
  - uncertainty
status: active
last_verified: 2026-07-13
---

# Revalidation Backlog

This file records uncertainty found during the July 13, 2026 source audit. It prevents old claims from silently returning as fact.

## High Priority

- Repair the root validation baseline. `npm run test:decoder` and `npm run test:split` currently process `DUXFLIX.fig` and then fail because `airbnb.fig` is absent.
- Repair `npm run test:realtime`. Its `.js` tests use CommonJS `require()` under `apps/viewer_app/package.json`, which declares `"type": "module"`.
- Reconcile `backend/.env.example` comments and names with every current environment read. The example contains historical architecture references and may omit newer integrations.
- Regenerate or audit `/v1/openapi.json` against every route in `figma-api/src/app.rs`; this handbook intentionally does not claim full schema parity.
- Reverify public share and board flows end-to-end against current backend authorization.
- Reverify persisted import ownership: Python direct conversion, API document import, backend job import, and Rust convert jobs overlap and need a single product-level contract.
- Document the current Yjs browser adapter schema from executed code and server frame handling.

## Viewer

- Establish a canonical Figma-parity fixture corpus and repeatable live comparison matrix before raising rendering-fidelity status.
- Replace line-count and phase-status notes in `apps/viewer_app/SYSTEM_CONTEXT.md` with generated/current information or retire it after confirming no external consumer requires it.
- Audit all files in `apps/viewer_app/rendering/`, `interactions/`, and stale `modules/` trees for deletion versus future activation.
- Generate an active viewer module inventory from `active-module-graph.test.mjs` rather than maintaining lists manually.
- Inventory stable methods on `window.__figmaViewerDebug` and separate test API from ad hoc debug hooks.
- Revalidate manifest field ownership across Python converter, viewer normalization, backend manifest validation, and Rust worker import.

## Files and Browser Apps

- Add an executable load-order contract test for `apps/files_app/files-core.js`.
- Map files-app hash routes and admin subroutes from `readHashState` into a generated reference.
- Split browser auth storage into a shared module or document intentional duplication across login, files, invite, and viewer.
- Add focused smoke tests for invite, share, board, and plugin apps. Product-admin now has `npm run test:admin`.

## Backend

- Expand the canonical export corpus to masks, production boolean geometry, advanced gradients, complex text, image adjustments, color profiles, and editor/export pixel equivalence.
- Prove exported bundles re-import without depending on their original manifest, image, or font URLs.
- Keep comments, job schemas, viewer wiring, and `figma-render` documentation synchronized as the remaining fidelity work lands.
- Audit `figma-converter` binary naming because it suggests a conversion API that does not exist.
- Generate route-family documentation from router source or OpenAPI.
- Inventory job subjects, payloads, and result schemas in one generated report.
- Audit maintenance tasks running inside `figma-realtime` and decide whether any should move to worker processes.

## Documentation Tooling

- `scripts/ai-specs.mjs` still indexes `docs/ai`, `docs/specs`, `docs/architecture`, and `.ai`. The renewed handbook keeps compatibility through frontmatter, but the helper naming and generated prompts still reflect the old spec system.
- Update the tool in a separate code-scoped task if it should index all handbook sections or stop referencing retired files.
- Add a markdown link/path checker and command-verification script.

## Revalidation Rule

Move an item out of this backlog only when:

1. active source was traced
2. runtime behavior or tests confirmed the contract
3. the canonical doc was updated
4. the validation command or evidence is recorded in the change

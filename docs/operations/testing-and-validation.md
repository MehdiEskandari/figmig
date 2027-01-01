---
id: operations-testing-validation
type: runbook
surface: Validation
owners:
  - package.json
  - backend/Makefile
  - apps/viewer_app
  - backend/crates
tags:
  - testing
  - validation
  - quality
status: active
last_verified: 2026-07-14
---

# Testing and Validation

## Principle

Validate the changed contract, not merely the changed file. Start narrow, then cross boundaries in proportion to risk.

## Root JavaScript and Converter Suite

```bash
npm test
```

This runs:

- decoder regressions
- split-flow smoke
- viewer render/unit/contract tests
- realtime browser tests

Focused commands:

```bash
npm run test:decoder
npm run test:split
npm run test:viewer-render
npm run test:realtime
npm run test:admin
npm run test:parity-ops
```

`test:parity-ops` validates the local SQLite workflow, strict completion and
publication gates, loopback-only network contract, responsive admin workspace,
and hidden online-admin state.

## Viewer Tests

Run a specific test during iteration:

```bash
node --test apps/viewer_app/viewer-app/target.test.mjs
```

Always include the active graph test after changing imports or extraction boundaries:

```bash
node --test apps/viewer_app/active-module-graph.test.mjs
```

For local tool interaction changes:

```bash
node scripts/check_viewer_local_tools_e2e.js DUXFLIX.fig "Digital Health App-1.fig"
```

For render correctness, choose relevant audits:

```bash
npm run audit:render:inventory
npm run audit:render
npm run audit:selection
npm run audit:pages
npm run audit:performance
```

Some audits require a running app, fixture manifests, or a DevTools-enabled browser. Inspect the script arguments before running.

## Engine

```bash
npm run check:engine
npm run build:engine
```

Run both after:

- Rust engine changes
- WASM export changes
- snapshot/command contract changes
- API version changes

Generated output belongs under `apps/viewer_app/engine/pkg`.

## Backend

From `backend/`:

```bash
cargo fmt --all -- --check
cargo check --workspace --all-targets
cargo test --workspace --all-features
cargo clippy --workspace --all-targets --all-features -- -D warnings
```

Focused examples:

```bash
cargo test -p figma-api auth_flow
cargo test -p figma-realtime sync_flow
cargo test -p figma-worker export_pipeline
cargo test -p figma-crdt store_flow
```

Package filters are faster, but route/storage/protocol changes often require more than one crate.

## Database Changes

Use a disposable local database:

```bash
cd backend
cargo run -p figma-cli -- migrate
cargo sqlx prepare --workspace -- --all-targets
```

Then run the affected API and persistence tests. Never validate a destructive migration only against valuable local data.

## Documentation

```bash
node scripts/ai-specs.mjs validate
```

This checks:

- unique documentation IDs
- H1 presence
- owner-path existence

Also run a link/path audit:

```bash
rg -o '`(apps|backend|docs)/[^` ]+' docs
```

Review every new command against `package.json`, `backend/Makefile`, or the owning script.

## Change Matrix

| Change | Minimum validation |
| --- | --- |
| Viewer pure helper | focused unit test |
| Viewer imports/module extraction | focused test + active graph |
| Viewer render/interaction | focused tests + browser scenario/audit |
| Engine snapshot/API | JS tests + engine check/build |
| Files app UI/API call | browser smoke + affected backend test |
| API handler | package test + caller check |
| Auth/permission | API integration tests + browser redirect/session flow |
| Realtime frame | protocol + realtime tests + browser codec tests |
| Job payload/handler | API enqueue + worker + converter tests |
| Migration | migrate disposable DB + SQLx + affected tests |
| Docs only | docs validation + path/link review |
| Parity Ops workflow or dashboard | `npm run test:parity-ops`; add `npm run test:admin` for shared admin shell/CSS |

## Completion Evidence

A strong handoff records:

- commands run
- focused scenarios covered
- files or modules not validated
- environment-dependent checks skipped
- unrelated failures observed

Do not claim visual parity from unit tests or backend correctness from a browser happy path alone.

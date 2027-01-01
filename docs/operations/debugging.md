---
id: operations-debugging
type: runbook
surface: Debugging
owners:
  - apps
  - backend
tags:
  - debugging
  - diagnostics
  - incidents
status: active
last_verified: 2026-07-13
---

# Debugging

## Start With the Failing Boundary

Classify the failure before editing:

| Symptom | First boundary |
| --- | --- |
| Route returns HTML/404 | Python host or nginx route |
| Login loop/401 | browser auth storage, refresh, API auth |
| Files page stale/empty | files bootstrap, IndexedDB cache, API list route |
| Viewer loading hangs | loader mode, data fetch, bootstrap readiness |
| Canvas wrong but inspector correct | render ownership/invalidation |
| Inspector wrong but canvas correct | selection aggregation or section mutation |
| Peers diverge | browser sync, frame codec, realtime room, persistence |
| Job never completes | API enqueue, NATS, worker claim, handler result |
| Restart loses edits | acknowledgement/persistence/snapshot path |

## Service Triage

```bash
curl -i http://127.0.0.1:8123/health
curl -i http://127.0.0.1:8080/healthz
curl -i http://127.0.0.1:8080/readyz
curl -i http://127.0.0.1:8080/healthz/deep
curl -i http://127.0.0.1:8081/readyz
curl -i http://127.0.0.1:8082/readyz
curl -i http://127.0.0.1:8083/readyz
```

If liveness passes and readiness fails, inspect dependencies. If both fail, inspect process startup and bind/config errors.

## Browser Boot Triage

Check:

1. current route and query mode (`manifest` versus `doc`)
2. `figma.auth` validity for private document mode
3. failed network request and response payload
4. console/module parse errors
5. whether `window.FigmaViewerApp` exists
6. whether `window.__figmaViewerDebug` is initialized
7. realtime state events after initial render

For viewer import failures:

```bash
node --test apps/viewer_app/active-module-graph.test.mjs
```

## Viewer Render Triage

Record the same state before and after the failure:

- selected node IDs
- page ID
- camera pan/zoom and viewport size
- layer/canvas pixel dimensions
- document render mode
- scene snapshot bounds/signature
- engine runtime (`mock` or `wasm`)
- render call and invalidation counts
- DOM overlay geometry

Then classify the owner:

- GPU base
- document raster/tile canvas
- GPU overlay
- chrome canvas
- DOM transient layer

Patch only after the painted owner is known.

## Files App Triage

Files mounts React before starting its compiled platform composition:

- inspect the first console error and `data-files-platform-state` on the document root; `failed` reports an application download or startup failure
- verify `react-dist/files-react.js` loaded and rebuild it after source changes; `npm run dev --workspace @figmig/files` watches the entry and platform fragments
- trace state and commands through the feature's `src/features/` owner and `src/legacy/` adapter; browser fixtures' bare helper getters are not production globals
- verify route/hash precedence and the current account/workspace epoch before comparing cached and network data
- check whether pending reads or commands were correctly retired after an account, workspace or route change
- clear `figma-cache` IndexedDB only as a diagnostic, not a product fix
- verify tab-scoped `figma.auth` and `figma.viewer.auth` match the active `figma.accounts` entry without copying credentials into logs

## Realtime Triage

Inspect in order:

1. session mint response: URL, token, protocol version
2. WebSocket upgrade/auth
3. open document/page frames
4. local update encoding
5. server apply and peer fan-out
6. durable acknowledgement
7. reconnect state vector/replay
8. ownership migration or drain frames

Use focused tests before changing wire format:

```bash
npm run test:realtime
cd backend && cargo test -p figma-realtime
```

## Job Triage

Trace one `job_id`:

1. API response
2. `job_executions` row
3. JetStream subject/consumer
4. worker claim result
5. typed payload parse
6. converter result or retry class
7. S3 key/artifact
8. completion status polled by browser

Idempotency failures often appear as duplicate artifacts or inconsistent retry results.

## Database and Storage Triage

Use:

```bash
cd backend
cargo run -p figma-cli -- verify
cargo run -p figma-cli -- stats
cargo run -p figma-cli -- audit-tail
```

Inspect MinIO through `http://127.0.0.1:9001/` for local object keys. Never expose or paste JWT private keys, admin tokens, access tokens, refresh tokens, OTPs, or provider secrets into docs/evidence.

## Evidence Discipline

For parity and timing bugs, store disposable artifacts outside canonical docs, typically under `trash/figma-live-inspection/<task>/`. Record:

- exact URL/state
- timestamp
- reproduction steps
- raw measurements
- before/after screenshots or JSON
- validation command

The docs should capture durable conclusions, not large transient dumps.

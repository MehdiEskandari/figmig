---
id: operations-local-development
type: runbook
surface: Local stack
owners:
  - start_all.sh
  - apps/converter_app/server.py
  - backend/scripts/dev.sh
  - backend/docker-compose.yml
tags:
  - development
  - startup
  - operations
status: active
last_verified: 2026-07-14
---

# Local Development

## Recommended Full Stack

From the repository root:

```bash
./start_all.sh
```

The script:

1. builds changed/missing backend binaries
2. stages backend executables under the local runtime directory
3. generates JWT keys when missing
4. loads product-admin access from the protected local configuration when present
5. starts PostgreSQL, Redis, NATS, and MinIO
6. applies migrations
7. starts API, realtime, worker, and Rust converter services
8. starts the Python browser app host
9. starts the loopback-only Parity Ops sidecar unless explicitly disabled
10. checks service readiness and the project Parity Ops MCP/tool contract

Runtime state defaults to:

```text
/tmp/figma-viewer-stack/
  bin/
  logs/
  pids/
  state/
```

The staged binaries are byte-for-byte copies of `backend/target/debug`. Running
the stable copies avoids a macOS launch stall that can affect a freshly replaced
build inode; it does not change the compiled backend or its configuration.

The effective `FIGMA_ADMIN_*` configuration is fingerprinted at
`/tmp/figma-viewer-stack/state/admin-config.sha256`. The file contains only a
SHA-256 digest. When the configuration changes, `start_all.sh` restarts
`figma-api` before reporting the stack ready so an older process cannot keep
serving stale or disabled admin-login settings.

Important URLs:

```text
Design:       http://127.0.0.1:8123/design/
Files:        http://127.0.0.1:8123/files/
Login:        http://127.0.0.1:8123/login/
Admin login:  http://127.0.0.1:8123/admin/login/
Admin stage:  http://127.0.0.1:8123/admin/
Parity Ops:   http://127.0.0.1:8123/admin/#parity
Parity API:   http://127.0.0.1:8125/healthz
API ready:    http://127.0.0.1:8080/readyz
Realtime:     http://127.0.0.1:8081/readyz
Worker:       http://127.0.0.1:8082/readyz
Converter:    http://127.0.0.1:8083/readyz
MinIO:        http://127.0.0.1:9001/
```

`start_all.sh` is a start/ensure script, not a general process manager. Stop services using the PID files or your local process supervisor.

To validate only the agentic connection contract:

```bash
npm run check:parity-ops-connection
```

Before the first product-admin login, run:

```bash
./scripts/setup_admin_access.sh
```

This writes `/tmp/figma-viewer-stack/state/admin.env` with mode `0600` after
validating Telegram bot delivery. `start_all.sh` also imports `FIGMA_ADMIN_*`
values from the gitignored `backend/.env` while preserving variables already
set by the process environment. The admin API remains disabled until the
required five-credential and Telegram settings are available.

The protected stage includes global user, workspace, document, job, audit,
security, and product-health views. Run `npm run test:admin` after changing its
routes, dialogs, confirmations, or responsive layout.

On a loopback admin page, a healthy local sidecar also reveals the Parity Ops
workspace for goals, tasks, todos, evidence, agents, and gated maturity
publication. It is never exposed in online environments. Read
`docs/operations/parity-ops.md` for the calculation and completion contract.

To omit it from a local full-stack run:

```bash
FIGMA_DISABLE_PARITY_OPS=1 ./start_all.sh
```

## Browser Apps and Local Conversion Only

```bash
./start_converter.sh
```

This starts `apps/converter_app/server.py` on `8123`. Use this mode for:

- manifest-only viewer work
- local `.fig` decoding
- URL import development
- browser app styling that does not need the Rust backend

Authenticated `/files/` and `/design/?doc=...` functionality still requires backend services.

## Docker Infrastructure

From `backend/`:

```bash
./scripts/dev.sh up
./scripts/dev.sh ps
./scripts/dev.sh logs
./scripts/dev.sh down
./scripts/dev.sh nuke
```

This default flow starts infrastructure only. To run infrastructure and app services through Compose:

```bash
docker compose --profile apps up -d --build
```

The Compose viewer is served by nginx on `8090`; the Python host on `8123` is a different development topology.

## Backend Commands

From `backend/`:

```bash
make check
make test
make lint
make fmt-check
make migrate
make jwt-keys
make run-api
make run-realtime
make run-worker
make run-converter
```

Run individual binaries only after their required dependencies and environment are available.

## Common Setup

Backend environment reference:

```bash
cp backend/.env.example backend/.env
```

The services do not automatically load every `.env` file in every launch path. Export variables or use the provided scripts/Compose environment.

Core dependencies:

- Node.js and npm
- Python 3
- Rust/Cargo 1.85+
- PostgreSQL 16
- Redis 7
- NATS with JetStream
- MinIO or S3-compatible storage

Engine work also requires `wasm-pack`; `scripts/run-with-rustup.sh` helps locate Rust tooling.

## First Health Checks

```bash
curl -fsS http://127.0.0.1:8123/health
curl -fsS http://127.0.0.1:8080/readyz
curl -fsS http://127.0.0.1:8081/readyz
curl -fsS http://127.0.0.1:8082/readyz
curl -fsS http://127.0.0.1:8083/readyz
curl -fsS http://127.0.0.1:8125/healthz
```

For dependency-level API diagnostics:

```bash
curl -fsS http://127.0.0.1:8080/healthz/deep
cd backend && cargo run -p figma-cli -- health
```

## Logs

With `start_all.sh`, inspect:

```bash
tail -f /tmp/figma-viewer-stack/logs/figma-api.log
tail -f /tmp/figma-viewer-stack/logs/figma-realtime.log
tail -f /tmp/figma-viewer-stack/logs/figma-worker.log
tail -f /tmp/figma-viewer-stack/logs/viewer.log
tail -f /tmp/figma-viewer-stack/logs/parity-ops.log
```

With Compose:

```bash
cd backend && docker compose logs -f --tail=200
```

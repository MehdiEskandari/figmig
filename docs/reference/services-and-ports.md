---
id: reference-services-ports
type: reference
surface: Runtime topology
owners:
  - start_all.sh
  - apps/converter_app/server.py
  - backend/docker-compose.yml
tags:
  - services
  - ports
  - routes
status: active
last_verified: 2026-07-14
---

# Services and Ports

## Local Native Stack

| Port | Process | Health |
| ---: | --- | --- |
| `8123` | Python browser app/converter host | `/health` |
| `8125` | Local-only Parity Ops sidecar | `/healthz`, `/api/dashboard`, `/api/preflight`, `/api/events` |
| `8080` | `figma-api` | `/healthz`, `/readyz`, `/healthz/deep`, `/metrics` |
| `8081` | `figma-realtime` | `/healthz`, `/readyz`, `/metrics`, `/ws`, `/ws/user-events` |
| `8082` | `figma-worker` | `/healthz`, `/readyz`, `/metrics` |
| `8083` | Rust `figma-converter` binary | `/healthz`, `/readyz`, `/metrics` |
| `5432` | PostgreSQL | database protocol |
| `6379` | Redis | Redis protocol |
| `4222` | NATS | client protocol |
| `8222` | NATS | monitoring |
| `9000` | MinIO | S3 API |
| `9001` | MinIO | console |

## Python Host Routes

| Route | App or function |
| --- | --- |
| `/design/` | `apps/viewer_app/` |
| `/viewer/` | redirect alias to `/design/` |
| `/files/` | `apps/files_app/` |
| `/login/` | `apps/login_app/` |
| `/invite/*` | `apps/invite_app/index.html` |
| `/share/*` | `apps/share_viewer_app/index.html` |
| `/admin/login/` | `apps/admin_app/login.html` |
| `/admin/` | `apps/admin_app/` |
| `/board/*` | `apps/board_app/index.html` |
| `/plugins/*` | `apps/plugin_app/index.html` |
| `/fonts/*` | local font assets |
| `/vendor/*` | selected dev dependencies from `node_modules` |
| `/jobs/*` | local conversion job artifacts |
| `POST /api/convert` | local `.fig` upload conversion |
| `POST /api/import-url` | URL capture/import |

The `8125` sidecar is deliberately outside the online service topology. It
binds only to loopback, rejects online origins, and is not a `figma-api` route.

## Compose Difference

`backend/docker-compose.yml` exposes a separate nginx viewer at:

```text
http://127.0.0.1:8090/
```

That image is not the Python host and does not provide the Python `/api/convert` implementation.

## Default Browser Overrides

Browser apps accept global overrides before their scripts load:

- `FIGMA_API_BASE`
- `FIGMA_CONVERTER_BASE`
- `FIGMA_FILES_PATH`
- `FIGMA_LOGIN_PATH`
- `FIGMA_VIEWER_PATH`

Draw preset vector globals also exist, but are asset injection contracts rather than service configuration.

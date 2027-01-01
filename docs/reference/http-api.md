---
id: reference-http-api
type: reference
surface: HTTP API
owners:
  - backend/crates/figma-api/src/app.rs
  - backend/crates/figma-api/src/ops.rs
tags:
  - api
  - routes
  - http
status: active
last_verified: 2026-07-13
---

# HTTP API

This is a route-family map, not a duplicate OpenAPI specification. The executable route authority is `backend/crates/figma-api/src/app.rs`. Retrieve the current machine-readable description from:

```text
GET /v1/openapi.json
```

## Operations

- `/healthz`
- `/healthz/deep`
- `/readyz`
- `/metrics`
- `/v1/openapi.json`

## Authentication and Identity

- `/v1/auth/password`, `/password/totp`
- `/v1/auth/signup`
- `/v1/auth/password-reset/*`
- `/v1/auth/phone/*`
- `/v1/auth/refresh`, `/session`, `/logout-all`, `/sessions`
- `/v1/auth/2fa*`
- `/v1/auth/oauth/{provider}/*`
- `/v1/auth/tokens*`
- `/v1/me`, avatar, password, feature flags, stats, activity, comments
- `/v1/me/ui-preferences`, notification preferences
- `/v1/users/resolve`

## OAuth Platform

- `/v1/oauth/apps*`
- `/v1/oauth/authorize`
- `/v1/oauth/token`
- `/v1/me/connected-apps*`

This makes the product an OAuth client for Google/GitHub and also an OAuth provider for connected apps. These are separate flows.

## Workspaces and Organizations

- `/v1/workspaces*`
- workspace membership, members, invites, invite links, groups
- workspace admin dashboard/metrics/audit/billing/content routes
- workspace export, clone, restore, transfer, plan, logo
- `/v1/organizations*`
- organization admin overview/audit/workspaces

## Projects and Documents

- workspace projects and project members/stars
- document create/list/get/update/delete
- import, duplicate, fork, transfer
- trash, restore, purge, bulk move/reorder
- viewed/viewers
- assets and tags
- version list/preview/restore
- realtime session minting

## Sharing and Collaboration

- document principal and group share routes
- document share tokens
- public fixed-path `/v1/share/inspect` and `/v1/share/session` JSON exchanges
  (share bearers are never placed in request URIs; disabled unless
  `PUBLIC_SHARE_ENABLED=true`)
- comments, history, reactions
- notifications and unread/read operations

## Jobs

- `POST /v1/documents/{id}/jobs`
- `GET /v1/jobs/{id}`
- document thumbnail refresh

## Billing, Plugins, and Webhooks

- billing checkout/customer portal/webhook
- workspace plugins
- workspace webhooks and test delivery

## Product-Owner Admin

- authentication:
  - `POST /v1/app-admin/login` — verifies username, email, and three secrets; returns a Telegram challenge
  - `POST /v1/app-admin/login/telegram` — consumes the six-digit challenge and mints the admin session
  - `POST /v1/app-admin/logout`
  - `GET /v1/app-admin/session`
- command center:
  - `GET /v1/app-admin/overview`
- identity operations:
  - `GET /v1/app-admin/users`
  - `PATCH /v1/app-admin/users/{id}`
  - `GET /v1/app-admin/users/{id}/detail`
  - `POST /v1/app-admin/users/{id}/revoke-sessions`
- tenant and content operations:
  - `GET /v1/app-admin/workspaces`
  - `PATCH /v1/app-admin/workspaces/{id}`
  - `GET /v1/app-admin/documents`
  - `PATCH /v1/app-admin/documents/{id}`
- pipeline and evidence:
  - `GET /v1/app-admin/jobs`
  - `DELETE /v1/app-admin/jobs/{id}`
  - `GET /v1/app-admin/audit`
- global security:
  - `GET /v1/app-admin/security`
  - `POST /v1/app-admin/security/clear-rate-limits`
  - `POST /v1/app-admin/security/revoke-user-sessions`
  - `POST /v1/app-admin/security/revoke-other-admin-sessions`
  - `POST /v1/app-admin/security/test-telegram`

Only the Telegram verification route can mint an app-admin session. Protected
routes use `X-Figma-Admin-Session`, not normal user bearer authentication.
Mutations append to the separate `app_admin_audit_log`.

## Route Change Checklist

When adding or changing a route:

- update router wiring
- update handler tests
- update OpenAPI generation
- inspect browser callers
- preserve permission and rate-limit patterns
- update this family map only if its navigation value changes

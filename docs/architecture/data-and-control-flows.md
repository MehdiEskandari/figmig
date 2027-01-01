---
id: architecture-data-control-flows
type: architecture
surface: Cross-system flows
owners:
  - apps
  - backend
tags:
  - flows
  - import
  - auth
  - realtime
status: active
last_verified: 2026-07-13
---

# Data and Control Flows

## Local Manifest Flow

```text
User selects .fig
  -> POST /api/convert on Python host
  -> job folder under apps/converter_app/jobs/<id>/
  -> pipeline invokes decoder and writes manifest/assets
  -> response returns manifestUrl and /design/?manifest=...
  -> viewer-loader fetches manifest
  -> bootstrapViewer
```

This is a local development/import path. It is distinct from the backend job system.

## Persisted Import Flow

```text
Files app import
  -> Python /api/convert
  -> manifest URL returned
  -> POST /v1/documents/import
  -> document metadata stores manifest URL
  -> browser opens /design/?doc=<id>
```

There is also a backend job pipeline for import/convert work. When modifying import behavior, identify which front door the task uses.

## Auth Flow

```text
React Login app
  -> password/signup/phone/OAuth/TOTP endpoint
  -> short-lived access token + HttpOnly refresh cookie
  -> fetch /v1/me
  -> commit active account and access mirrors to tab storage
  -> redirect to safe same-origin return path or /files/
```

Browser apps attempt refresh when possible. Failed refresh retires the active identity, clears its access state and redirects to `/login/?return=...&reason=expired`. OAuth return destinations and invitation credentials use separate one-shot tab handoffs; credentials are removed from the URL before application startup.

## Files Bootstrap

```text
/files/
  -> synchronous theme/auth/invite/OAuth ingress
  -> guarded React application bundle
  -> React surfaces mount; compiled platform hosts connect
  -> typed session recovery and context bootstrap
  -> UI preferences hydration
  -> fenced account, workspace, feature-flag and star reads
  -> accepted workspace activation and collection reads
  -> typed collection/cache revalidation and notification lifecycle
  -> route-specific admin or document UI
```

Access credentials remain in tab storage. Device UI preferences use localStorage, and supported list caches use IndexedDB. Typed stores own preference hydration and serialized persistence; explicit URL and user choices take precedence over late reads. Settings and notification delivery saves retain failed edits with retry feedback. Account/workspace epochs and command revisions prevent obsolete responses from publishing into replacement state.

## Authenticated Document Open

```text
/design/?doc=<id>
  -> auth gate
  -> API document metadata
  -> manifest/document bootstrap
  -> viewer bootstrap
  -> POST /v1/documents/<id>/viewed
  -> POST /v1/documents/<id>/session
  -> realtime connection
  -> presence/comments/event subscriptions
```

The loader intentionally separates initial visual readiness from realtime readiness. Do not block document reveal on optional collaboration features without evidence.

## Realtime Edit

```text
UI mutation
  -> viewer canonical/local record mutation
  -> history boundary
  -> derived caches invalidated
  -> render scheduled
  -> realtime/Yjs mutation emitted
  -> server applies update
  -> peer broadcast
  -> persistence queue
  -> durable acknowledgement
```

Remote updates travel back through the realtime adapter into document records, then trigger the same derived/render paths.

## Comments and Events

Comments are HTTP-authored and can be delivered live through NATS-to-WebSocket bridges. The realtime service also bridges:

- document lifecycle events
- workspace membership events
- per-user notifications
- audit events to outbound webhooks

Do not add a new event by wiring only one side. Define the event DTO/subject, publisher, subscriber/fan-out, browser handling, and reset/reconnect behavior.

## Export and Thumbnail Jobs

```text
Browser/API request
  -> POST document job
  -> NATS job envelope
  -> worker claim
  -> converter export/thumbnail logic
  -> object storage artifact
  -> job result/status
  -> browser polling
```

The viewer has focused export polling/raster utilities under `apps/viewer_app/viewer-app/`.

## Public Share

This surface is disabled by default for the invite-only beta. A deployment
must explicitly set `PUBLIC_SHARE_ENABLED=true` before the authenticated UI
will expose link controls or the anonymous exchanges will accept requests.

```text
/share/#share=<token> (fragment stripped into tab storage)
  -> POST /v1/share/inspect with JSON token
  -> POST /v1/share/session with JSON token
  -> short-lived public viewer session
  -> design viewer in public/read-only mode
```

Public mode must remain isolated from normal editor permissions even if it reuses viewer rendering.

## Product-Owner Admin

```text
/admin/login/
  -> username + email + three Argon2id-verified secrets
  -> Telegram-delivered one-time code
  -> figma.admin_session
  -> /v1/app-admin/overview
  -> global users / workspaces / documents / jobs
  -> security operations
  -> app_admin_audit_log
```

This is independent from workspace owner/admin roles shown inside `/files/`.
The product-health view reads checked-in maturity evidence plus live health
probes; runtime health does not modify feature-completeness percentages.

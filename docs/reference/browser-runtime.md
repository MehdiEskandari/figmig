---
id: reference-browser-runtime
type: reference
surface: Browser applications
owners:
  - apps
tags:
  - browser
  - routes
  - storage
status: active
last_verified: 2026-07-13
---

# Browser Runtime

## Route Modes

### Design

```text
/design/
/design/?manifest=<url>
/design/?doc=<uuid>
```

Useful viewer query parameters found in active source:

- `converter`
- `page`
- `node-id`
- `selection`
- `local-document-state`
- `persist-document-state`
- `restore-document-state`
- `restore-local-scene`

Some are internal/debug controls. Verify their code path before using them as stable automation APIs.

### Login

Common parameters:

- `return`
- `reason=expired`
- `add=1`
- `lang=en|fa`
- `qa=1`
- `reset=<token>`

Only same-origin absolute paths beginning with `/` are accepted as return targets.

### Invite, Share, Board, Plugin

Tokens or document identifiers can be read from path, query, or hash depending on the app. Inspect the single-page entry before generating links.

## Storage Keys

| Key | Owner | Purpose |
| --- | --- | --- |
| `figma.auth` | login/files/viewer | active access/refresh token mirror and expiry |
| `figma.accounts` | login/files | multi-account token and identity list |
| `figma.login.lang` | login | language preference |
| `figma.ui_prefs` | files | files/workspace UI preferences |
| `figma.admin_session` | admin app | product-owner admin session |

The viewer stores additional local editor state. Search for `localStorage` in the active owner before changing or clearing keys.

## IndexedDB

The files app uses database `figma-cache`, version `1`, with stores:

- `documents`
- `members`
- `projects`

It uses stale-while-revalidate behavior. A cached first paint is not proof that the network request succeeded.

## Auth Shape

`figma.auth` contains:

```json
{
  "access_token": "...",
  "refresh_token": "...",
  "expires_at": 0
}
```

`figma.accounts` contains identity metadata plus tokens and one `active: true` entry. The active account is mirrored into `figma.auth` for older single-account consumers.

## Public Globals

Key runtime globals include:

- `window.FigmaViewerApp`
- `window.FigmaViewerApi`
- `window.__figmaViewerDebug`
- `window.FigmaViewerEngineHost`
- `window.FigmaSceneGraph`

These are internal integration surfaces, not versioned public SDKs.

## Custom Events

Active source emits or listens for events including viewer readiness and realtime state changes. Search:

```bash
rg -n "CustomEvent|addEventListener\\('figma:" apps/viewer_app
```

Use exact event payloads from source when writing automation.

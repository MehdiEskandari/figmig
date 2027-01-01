# Product Admin App

The product admin is the owner-only operations console for the entire local
Figma Viewer stack:

- `/admin/login/` — five deployment credentials followed by Telegram OTP
- `/admin/` — global product operations, security controls, and product-health evidence

This boundary is independent from normal user authentication, workspace roles,
and organization administration. A workspace owner cannot use these routes.

## Console Views

### Overview

The command center combines:

- global user, workspace, project, document, and job counts
- failed-job, disabled-account, trash, and Telegram follow-up signals
- active user/admin session and authentication-enrollment counts
- the newest product-owner audit entries
- quick links into the exact filtered view for each signal

### Users

The user directory supports:

- search by display name, email, or UUID
- active/disabled filtering and pagination
- account-detail drill-down
- active-session, workspace-membership, and recent-document inspection
- display-name and internal role-label edits
- global disable/enable
- targeted session revocation

Disabling a user also revokes that user's active application sessions.

### Organizations

The global tenant directory supports:

- search by name, slug, owner email, or UUID
- owner, membership, workspace, project, and document inspection
- recursive drill-down into members and attached workspaces
- organization name and slug edits
- reversible soft-delete and restore

### Workspaces

The workspace directory supports:

- search, status filtering, plan filtering, and pagination
- member, owner, project, live-document, and trash counts
- name and plan edits
- soft-delete and restore
- scoped document and job drill-down

Supported owner-console plans are:

```text
free
starter
professional
team
enterprise
```

### Projects

The global project directory supports:

- search by name, description, workspace, or UUID
- active, archived, and deleted lifecycle filtering
- direct-member and document drill-down
- name and description edits
- archive and unarchive
- reversible soft-delete and restore

### Documents

The global document directory supports:

- search by document, workspace, owner email, or UUID
- live/trashed and design/board filtering
- workspace- and owner-scoped drill-down
- storage, owner, project, update-sequence, and snapshot-sequence inspection
- rename, trash, and restore
- opening live documents through `/design/?doc=...` or `/board/?doc=...`

Opening the normal app does not bypass normal user authorization. The owner
console itself can inspect metadata and mutate lifecycle state through its
separate admin API.

### Jobs

The durable job-execution directory supports:

- search by job UUID, workspace, document, or error
- status, kind, and workspace filtering
- attempt, duration, error, and result-payload inspection
- terminal record deletion

In-progress records cannot be deleted. Deleting a terminal job record removes
the database row; it does not delete an exported object from storage.

### Access

The access queue combines:

- pending, accepted, cancelled, and expired workspace invitations
- pending, approved, and denied seat requests
- workspace- and user-scoped investigation
- exact-confirmation invitation cancellation
- exact-confirmation seat approval or denial

Seat decisions are product-admin operations. Notifications are system-authored;
the owner console never impersonates an application user.

### Product Health

The product-health view keeps two different concepts separate:

- weighted capability maturity from `product-maturity.json`
- live API, dependency, converter, and readiness health
- automatic validation evidence from the localhost Parity Ops sidecar

Runtime uptime never changes the capability percentages.

The sidecar watches the owner paths declared in `product-maturity.json`, waits
for a short quiet period, and reruns only the affected validation commands. It
also performs a complete evidence refresh every 15 minutes and whenever a
Parity Ops task completes. Changed capability owners are visibly marked for
review; their percentages remain at the last gated assessment until an
approved Parity Ops publication updates the catalog.

### Parity / Coverage

The corpus view accepts real `.fig` files and combines manifest-based
feature-support classification with separately imported visual-fidelity
evidence. It remains available without the Parity Ops sidecar and never starts
a live Figma, browser, or Codex run.

The version-1 local flow is:

1. an authenticated Admin selects or drops one or more `.fig` files
2. the converter stores each original under its ignored local jobs root and
   deduplicates uploads by SHA-256
3. a bounded background worker records `queued`, `processing`, `ready`, or
   `failed`
4. the existing converter emits `manifest.json` and `summary.json`
5. `scripts/manifest_render_inventory.js` emits the real support inventory
6. the table refreshes while work is pending and displays page/frame counts,
   support counts, unsupported names, and independent visual-evidence state

The support adapter maps inventory `risky` and `metadata-only` hits into the
user-facing `unsupported` bucket. It preserves the raw inventory status counts
on each ready record. Unknown hits remain unknown and are excluded from the
weighted coverage denominator.

Each new canonical manifest also records a separate `conversion` contract with
content-derived converter/parser versions and declared decoder capabilities.
This is intentionally distinct from `schemaVersion`/`manifestVersion`, which
only describe the accepted manifest shape.

The authenticated corpus dataset adds a read-only `conversionCompatibility`
report for each record. Historical manifests with no producer contract are
shown as `unversioned`; they are not inferred current from schema version or
timestamps. A typed variable alias missing both `aliasId` and `id` is reported
as a deterministic compatibility defect. If the original source is retained,
the report recommends conversion into a **new job**; otherwise it fails closed
as blocked. The report never rewrites a canonical manifest, infers an alias
target, queues conversion, or deletes an existing job.

By default, corpus metadata lives in
`apps/converter_app/jobs/.parity-corpus/records/`, while each converted job and
retained original lives under the ignored `apps/converter_app/jobs/` directory.
Set `FIGMIG_PARITY_CORPUS_ROOT` to move only the private record index. These are
runtime files and must not be committed.

#### Original-file privacy

Corpus list, upload, retry, inventory, and original-file download requests all
require the existing `X-Figma-Admin-Session` credential and validate it against
`/v1/app-admin/session`. A missing authentication service fails closed.

The original upload is stored at a non-public job path. `/jobs/...` serves only
the manifest and converted assets, so a guessed `source` path returns `404`.
The **Download .fig** action performs a fresh authenticated request to
`/api/admin/parity-corpus/<record-id>/source`; the server streams the attachment
only after authorization. The browser uses a short-lived in-memory object URL
and revokes it immediately. There is no durable direct source URL. If the
retained source is missing, the API returns `410` and the UI disables the
download action.

#### Bulk directory import

For a corpus around 100 files, use the streaming loopback-only importer. Copy
the `access_token` from the authenticated Admin Panel's
`figma.admin_session` local-storage record into a temporary shell variable,
then unset it after the import:

```bash
export FIGMIG_ADMIN_SESSION='the-current-admin-access-token'
python3 scripts/import_parity_corpus.py /absolute/path/to/corpus --recursive
unset FIGMIG_ADMIN_SESSION
```

The script uploads one file at a time, reports queued/duplicate/failed results,
and refuses non-loopback destinations. Use `--dry-run` to inspect the discovered
files first. The same 750 MiB per-file limit and server-side Admin authorization
apply to UI and CLI imports.

### Parity Ops

Parity Ops appears only on a loopback admin page when the local sidecar on
`127.0.0.1:8125` reports `mode: local-staging` and `local_only: true`.

It manages:

- atomic mission composition plus goals, tasks, and mini todo workflows
- one-click current-session prompts for the selected goal and task
- one-click exact-task handoff into a new local Codex task
- verified project-MCP preflight and live runtime state
- auditable progress, parity gap, and evidence gap
- live/local artifacts and validation results
- agent, subagent, MCP-client, and handoff status
- an operator decision inbox and cooperative agent controls
- strict task completion
- explicit product-maturity publication

The primary workflow is:

1. compose or select a goal/task
2. click **Insert into current chat** when a trusted host bridge is present, or
   **Copy for current chat** from the command deck, goal card, or task tab
3. when a host composer hook is available, review the inserted prompt; otherwise focus the
   current Chrome side-panel composer and paste the prompt copied by the dashboard
4. send once so the current session calls `parity_dashboard`, then `parity_start_agent`
5. answer focused decisions or queue cooperative controls when needed
6. watch the registered agent, subagents, current step, checklist, evidence, and gates update
   in real time

Use the adjacent Codex launch action when the mission should be isolated in a new task.
That path retains the one-time claim token and `parity_claim_handoff` contract.

The Connections panel reports the current composer mode as `direct` or `copy`,
so the page never implies that an extension composer was changed when only the
clipboard fallback is available.

Launch is disabled when the checked-in MCP config, repository binding,
publication approval, initialize handshake, or 19-tool contract fails. The
Connections panel keeps verified project readiness separate from a currently
connected Codex runtime.

The sidecar and project MCP server use `scripts/run-with-node-sqlite.sh`, which
rejects incompatible Node runtimes and falls back to a compatible local `nvm`
installation. `FIGMA_PARITY_OPS_NODE_BIN` can pin an explicit local runtime.

If the page reloads before a queued handoff is claimed, use **Replace Codex
link**. The original one-time token is not exposed through dashboard state.

The new-task handoff prompt invokes `@Chrome` for signed-in live Figma inspection when
the ChatGPT Chrome plugin is installed and connected. The admin page cannot
read or bypass ChatGPT's Chrome permission state.

Online admin deployments do not use this view. It has no Rust API route,
Postgres migration, or production database dependency. The full contract is in
`docs/operations/parity-ops.md`.

### Audit Log

Every supported owner mutation records:

- actor label
- action
- target type, identifier, and label
- optional operator note
- structured metadata, including before/after values where relevant
- timestamp

This log is separate from workspace audit logs because product-owner operations
can target global security state and records outside one workspace.

### Security

The security view shows:

- active application user sessions
- active product-admin sessions
- authentication rate-limit and resend-cooldown keys
- TOTP enrollment
- verified-phone enrollment
- Telegram delivery configuration

Global actions require exact typed confirmation and create audit records:

| Action | Confirmation phrase |
| --- | --- |
| Clear auth rate limits | `CLEAR RATE LIMITS` |
| Revoke every application user session | `REVOKE USER SESSIONS` |
| Revoke other product-admin sessions | `REVOKE ADMIN SESSIONS` |
| Send Telegram delivery test | `SEND TELEGRAM TEST` |

The current product-admin session is preserved when revoking other admin
sessions.

## Login Contract

The primary login form requires every field:

1. username
2. email
3. password short
4. password long
5. password hash secret

The last field is a third plaintext private secret chosen by the product owner.
It is not the server-side Argon2id PHC hash.

| Browser field | Server configuration |
| --- | --- |
| username | `FIGMA_ADMIN_USERNAME` |
| email | `FIGMA_ADMIN_EMAIL` |
| password short | `FIGMA_ADMIN_PASSWORD_SHORT_HASH` |
| password long | `FIGMA_ADMIN_PASSWORD_LONG_HASH` |
| password hash secret | `FIGMA_ADMIN_PASSWORD_HASH_HASH` |

The three password-like values are Argon2id-verified. Their plaintext values are
not stored in browser storage or written to the generated admin configuration.

## Telegram Second Factor

After all five primary credentials match:

1. the API creates a short-lived Redis challenge
2. a random six-digit code is sent through the configured Telegram bot
3. the browser submits the challenge token and code
4. the challenge is deleted after success
5. only then is `figma.admin_session` issued

Default controls:

- five-minute OTP lifetime
- five-attempt hard limit
- 45-second resend cooldown
- per-IP and per-identity rate limits
- single-use challenge consumption

## First-Time Setup

Run:

```bash
./scripts/setup_admin_access.sh
```

The script:

- prompts for username and email
- securely prompts twice for each of the three secrets
- generates Argon2id hashes through `figma-cli hash-secret`
- validates Telegram delivery before saving configuration
- writes a mode-`0600` file to `/tmp/figma-viewer-stack/state/admin.env`

Telegram preparation:

1. create a bot through `@BotFather`
2. open a private chat with the bot and send `/start`
3. obtain the numeric positive private chat ID
4. enter the bot token and chat ID in the setup script

A Telegram bot cannot initiate a private conversation before the user opens the
bot chat and sends a message.

## Runtime Configuration

`start_all.sh` first imports `FIGMA_ADMIN_*` values from the ignored:

```text
backend/.env
```

If those values are not complete, it loads `FIGMA_ADMIN_CONFIG_FILE`,
defaulting to:

```text
/tmp/figma-viewer-stack/state/admin.env
```

After loading the effective values, `start_all.sh` compares a secret-safe
configuration fingerprint and restarts `figma-api` when needed. Editing
credentials and rerunning `./start_all.sh` is therefore sufficient; manually
finding and killing an older API process is not required.

Required variables:

```text
FIGMA_ADMIN_USERNAME
FIGMA_ADMIN_EMAIL
FIGMA_ADMIN_PASSWORD_SHORT_HASH
FIGMA_ADMIN_PASSWORD_LONG_HASH
FIGMA_ADMIN_PASSWORD_HASH_HASH
FIGMA_ADMIN_OTP_PEPPER
FIGMA_ADMIN_TELEGRAM_BOT_TOKEN
FIGMA_ADMIN_TELEGRAM_CHAT_ID
```

Optional variables:

```text
FIGMA_ADMIN_TELEGRAM_API_BASE
FIGMA_ADMIN_OTP_TTL_SEC
FIGMA_ADMIN_OTP_RESEND_SEC
FIGMA_ADMIN_SESSION_TTL_SEC
```

## API Routes

### Authentication

```text
POST /v1/app-admin/login
POST /v1/app-admin/login/telegram
POST /v1/app-admin/logout
GET  /v1/app-admin/session
```

### Operations

```text
GET    /v1/app-admin/overview
GET    /v1/app-admin/users
PATCH  /v1/app-admin/users/{id}
GET    /v1/app-admin/users/{id}/detail
POST   /v1/app-admin/users/{id}/revoke-sessions
GET    /v1/app-admin/organizations
PATCH  /v1/app-admin/organizations/{id}
GET    /v1/app-admin/organizations/{id}/detail
GET    /v1/app-admin/workspaces
PATCH  /v1/app-admin/workspaces/{id}
GET    /v1/app-admin/projects
PATCH  /v1/app-admin/projects/{id}
GET    /v1/app-admin/projects/{id}/detail
GET    /v1/app-admin/documents
PATCH  /v1/app-admin/documents/{id}
GET    /v1/app-admin/jobs
DELETE /v1/app-admin/jobs/{id}
GET    /v1/app-admin/access
POST   /v1/app-admin/access/invites/{id}/cancel
POST   /v1/app-admin/access/seat-requests/{id}/decide
GET    /v1/app-admin/audit
GET    /v1/app-admin/security
POST   /v1/app-admin/security/clear-rate-limits
POST   /v1/app-admin/security/revoke-user-sessions
POST   /v1/app-admin/security/revoke-other-admin-sessions
POST   /v1/app-admin/security/test-telegram
```

Authenticated requests use:

```text
X-Figma-Admin-Session: <opaque-session-token>
```

Only a SHA-256 digest of the opaque token is stored in Redis.

## Data Ownership

- user and product resource metadata lives in Postgres
- application and product-admin sessions live in Redis
- owner mutations append to `app_admin_audit_log`
- the product-health capability catalog is checked-in static evidence
- runtime health is fetched live and is not persisted as product maturity

Migration `0052_app_admin_audit_log.sql` creates the owner-audit table and its
action, target, and timestamp indexes.

## Rotation and Incident Response

Rotate the five primary credentials or Telegram configuration by rerunning:

```bash
./scripts/setup_admin_access.sh
```

Then restart `figma-api`. Existing product-admin sessions remain valid until
their Redis TTL expires or another admin uses the revoke-other-admin-sessions
operation.

Recommended incident sequence:

1. inspect Users, Jobs, and Audit Log
2. apply the narrowest available session or lifecycle operation
3. refresh the affected view
4. verify the new audit entry
5. rotate deployment credentials when compromise is suspected

## Focused Validation

```bash
npm run test:admin
```

This validates:

- safe local environment loading
- weighted maturity calculations
- local Parity Ops calculation and gate contracts
- project MCP preflight, runtime ownership, reconnect, and expiry contracts
- mission composition, subagent hierarchy, decisions, and cooperative controls
- hidden online-admin and complete real-MCP local Parity Ops browser flows
- all five primary login fields and Telegram challenge exchange
- secret and challenge storage hygiene
- all eleven protected console views
- nested user, organization, workspace, project, document, access, job, audit, and security modals
- organization, workspace, project, document, invitation, and seat-request mutations
- terminal job deletion
- exact lifecycle, access, and security confirmation payloads
- mobile containment for every protected view

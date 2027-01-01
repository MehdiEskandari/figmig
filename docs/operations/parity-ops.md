---
id: operations-parity-ops
type: runbook
surface: Local parity operations
owners:
  - scripts/parity-ops
  - scripts/parity-ops-mcp.mjs
  - apps/admin_app/parity-ops-dashboard.js
  - start_all.sh
tags:
  - parity
  - agents
  - mcp
  - local
status: active
last_verified: 2026-08-10
---

# Parity Ops

Parity Ops is a local-staging control plane for Figma parity work. It connects:

- goals and ordered tasks
- one-step mission composition for a goal plus its first executable task
- per-task todo checklists
- explicit parity and evidence assessments
- live/local artifacts and validation results
- one-click Codex task handoffs
- current-session goal/task prompt handoffs
- agent, subagent, and MCP-client activity
- a local operator decision inbox
- cooperative pause, resume, stop, and instruction directives
- a generated progress report
- gated publication into the product-maturity catalog

It is engineering infrastructure, not an online product feature.

## Local-Only Boundary

The exclusion from online environments is enforced in multiple layers:

1. `scripts/parity-ops/server.mjs` accepts only `127.0.0.1`, `localhost`, or
   `::1` as bind hosts.
2. The HTTP server rejects non-loopback client addresses.
3. Browser CORS accepts only HTTP origins on loopback hostnames.
4. `apps/admin_app/parity-ops-dashboard.js` starts only when the admin page
   itself is on a loopback hostname.
5. The dashboard requires `/healthz` to report both `mode: local-staging` and
   `local_only: true` before revealing its navigation item.
6. The Parity Ops navigation item remains hidden when the sidecar is absent or
   the page is not local.
7. No `figma-api` route, Postgres migration, production database table, or
   online service dependency is added for this workflow.

Do not reverse-proxy port `8125`, expose it through a public tunnel, add it to
production Compose/Kubernetes, or make online admin behavior depend on it.

Disable automatic local startup when needed:

```bash
FIGMA_DISABLE_PARITY_OPS=1 ./start_all.sh
```

## Runtime

Start the complete local stack:

```bash
./start_all.sh
```

Or start only the sidecar:

```bash
npm run start:parity-ops
```

Verify the project Codex connection independently:

```bash
npm run check:parity-ops-connection
```

The check validates:

- `.codex/config.toml` contains the `parity_ops` server
- the MCP working directory is this repository
- the configured MCP script exists
- maturity publication remains approval-gated
- the MCP initialize handshake succeeds
- all 19 required Parity Ops tools are advertised

`start_all.sh` runs the same check after the sidecar becomes healthy and fails
startup if the project connection contract is broken.

Parity Ops always enters Node through `scripts/run-with-node-sqlite.sh`. The
launcher probes the runtime instead of trusting the first `node` on `PATH`:

1. `FIGMA_PARITY_OPS_NODE_BIN`, when explicitly set
2. the current `node`, when its `node:sqlite` module works
3. the newest compatible runtime under `$HOME/.nvm/versions/node`

This matters because `start_all.sh` adds system package-manager paths for the
backend toolchain, and an older `/usr/local/bin/node` can otherwise shadow the
compatible Node selected in the interactive shell.

Open:

```text
Admin workspace: http://127.0.0.1:8123/admin/#parity
Sidecar health:  http://127.0.0.1:8125/healthz
```

Default local state:

```text
/tmp/figma-viewer-stack/state/parity-ops/parity-ops.sqlite
```

Generated status:

```text
docs/operations/parity-ops-progress.md
```

The SQLite database is local runtime state. The generated Markdown report is a
reviewable snapshot and must not be edited by hand.

## Agentic Autopilot

The Parity Ops page is an agent command center rather than a passive progress
report.

### Continue In The Current Session

From `http://127.0.0.1:8123/admin/#parity`:

1. select a goal and active task
2. click **Insert into current chat** when the trusted host bridge is present,
   or **Copy for current chat** in the command deck, selected goal workspace,
   task workflow, or the copy affordance on a goal/task selector
3. the dashboard builds a complete prompt containing the repository, goal and
   task IDs, context, acceptance, owner paths, remaining todos, and validation
   commands
4. a trusted host can implement `PARITY_OPS_SEND_TO_CURRENT_CHAT(prompt,
   metadata)` to insert the prompt into its current composer
5. without that host hook, the dashboard copies the prompt and explains the
   single `Cmd/Ctrl+V` fallback
6. after Send, the current session calls `parity_dashboard`, then
   `parity_start_agent`, and reports through the normal agent loop

Web content cannot directly type into another Chrome extension's private side
panel. Parity Ops therefore does not claim that an unsupported cross-extension
insertion happened. The tested host hook is progressive enhancement; clipboard
copy is the safe browser fallback. The Connections panel exposes this as a
`direct` or `copy` composer state.

### Start An Isolated Codex Task

When a separate task is preferable:

1. select a goal and active task
2. click the adjacent Codex launch action
3. the dashboard synchronously creates the one-time handoff before leaving the
   click gesture
4. the browser opens a new local Codex task through the supported
   `codex://threads/new` deep link
5. the repository path, exact goal, exact task, one-time handoff ID, claim
   token, and `@Chrome` workflow are already in the composer
6. press **Send** once
7. Codex calls `parity_claim_handoff`
8. the claim atomically registers the agent, binds it to the exact task and
   MCP runtime, and
   moves the task into progress
9. heartbeats, todos, evidence, validation, gaps, blockers, and completion
   appear in the dashboard without a manual refresh

The one Send action is intentional. Codex deep links may prefill a task but do
not submit it automatically. Parity Ops does not bypass that user-control
boundary or automate clicks inside ChatGPT.

### Chrome Extension Contract

The handoff prompt starts with `@Chrome`, so a Codex task can use the connected
ChatGPT Chrome plugin for the signed-in live Figma tab.

Before the first run:

1. install and enable the Chrome plugin in ChatGPT Desktop
2. confirm the Chrome extension reports **Connected**
3. open this repository as a trusted Codex project
4. start a new task after changes to `.codex/config.toml`
5. verify the `parity_ops` MCP server is available

The local admin page can prove sidecar, event-stream, MCP-client, handoff, and
agent state. It cannot inspect ChatGPT's private Chrome-plugin permission state,
so Chrome still owns its normal site confirmation prompts.

### Exact Handoff Contract

Each launch creates a short-lived, one-time handoff:

- the handoff is bound to one goal and one task
- only a hash of the claim token is stored in SQLite
- a second launch supersedes older queued handoffs for the same task
- an already active task cannot be launched again
- an expired or cancelled handoff cannot be claimed
- a successful claim is idempotent for the same handoff
- product-maturity publication is never included in autopilot authority

The claim token is deliberately never returned by `/api/dashboard`. If the
admin page reloads while a handoff is still queued, the old link cannot be
reconstructed. The button changes to **Replace Codex link**, cancels the older
queued handoff, and creates a fresh token-bound link. Inside the original page
session, **Open again** can reuse the exact link until it is claimed,
cancelled, or expires.

This prevents a newly opened agent from grabbing the first task in a generic
queue or silently switching to a different goal.

### Mission Composer

**Compose mission** creates the outcome and first executable task in one SQLite
transaction. It records:

- goal title, context, priority, owner, capability mapping, and live/local URLs
- task title, description, acceptance criteria, and repository owner paths
- exact validation commands
- the initial ordered todo checklist

If any task field is invalid, neither the goal nor task is retained. The new
task can immediately be launched through the exact handoff contract. The
goal-only and task-only editors remain available for incremental planning.

### Connection Preflight

The Connections panel distinguishes two different states:

- **Project MCP**: static and protocol readiness proved by the preflight
- **Codex runtime**: a currently connected MCP process for an active task

An idle runtime is normal before the user sends the newly opened task. A failed
project preflight is not normal and disables launch. **Run connection check**
refreshes the cached preflight through `/api/preflight?refresh=1`.

## Auditable Calculation

Task progress is recalculated after every todo, evidence, validation, or
assessment mutation:

```text
task progress =
  todo coverage × 50%
  + parity coverage × 30%
  + evidence coverage × 20%
```

Where:

```text
todo coverage     = completed todos / total todos
parity coverage   = 100 - parity gap
evidence coverage = 100 - evidence gap
```

The result is rounded to a whole percent. A completed task is fixed at `100%`;
a cancelled task is fixed at `0%`.

Goal progress and dashboard progress are arithmetic means of their task
progress values. Goal and dashboard parity/evidence gaps are arithmetic means
of the corresponding task gaps.

This percentage is a workflow indicator. It does not automatically change
`apps/admin_app/product-maturity.json` and is not a claim of product parity.

### Proof-gated Figma parity measurement

The Admin summary deliberately keeps four different signals separate:

- **Exact Figma parity** is shown only when every weighted capability domain
  has a fresh atomic ledger covering interaction states, visuals, behavior,
  persistence/reload, accessibility, performance, reliability, and both mock
  and WASM runtimes.
- **Recorded proof** is a conservative lower bound from checked-in atomic
  ledgers. Only `verified` rows receive credit. Partial, unknown, blocked,
  unsupported, and stale rows receive zero.
- **Fresh automated checks** reports how many configured commands have current
  automatic results. A recorded green result is labelled stale after the
  freshness window instead of being presented as current health.
- **Execution workflow** is the task formula above. It describes work
  completion, not product parity.

`docs/parity/coverage-registry.json` is the checked-in denominator and evidence
policy. A domain with no matrix stays in the denominator and contributes zero;
it is never silently excluded. A matrix that lacks any required measurement
dimension can contribute historical recorded proof but cannot unlock the exact
score.

The source-audited `Figma Design parity` score in
`apps/admin_app/product-maturity.json` remains visible as **audited
implementation maturity** with its verification date. It is explicitly not a
live-Figma parity percentage.

## Task Completion Gate

`parity_complete_task` and the dashboard Complete button reject completion
unless all conditions pass:

- at least one todo exists
- every todo is complete
- parity gap is exactly `0`
- evidence gap is exactly `0`
- acceptance criteria are present
- a result summary is present
- at least one repository owner path is present and exists
- live-reference evidence has an existing repository artifact
- local-after evidence has an existing repository artifact
- every configured validation command has a latest passing result
- a passing validation records exit code `0` when an exit code is supplied
- when no validation command is configured, at least one passing validation
  still exists

A rejected completion moves the task to `review` and records every failed gate.
Writing code or passing one test is never sufficient on its own.

## Assessment Publication Gate

Product maturity changes only through an explicit
`parity_publish_assessment` action or the dashboard Publish button.

Publication requires:

- a goal mapped to one product-maturity capability
- at least one task
- every task completed through its strict gate
- no active, waiting, or blocked agent sessions for that goal

One publication updates together:

- `apps/admin_app/product-maturity.json`
- `docs/reference/product-maturity.md`
- a record under `docs/operations/parity-ops-publications/`
- the local SQLite publication log
- `docs/operations/parity-ops-progress.md`

Filesystem changes use backup-and-rename staging and are restored when the
SQLite transaction fails. Publication is still a local checked-in source
change and must be reviewed like any other maturity assessment.

Never promote a capability because a shell, route, DTO, test fixture, or visual
control exists. Publish only the audited status supported by the completed task
scope.

## Agent and Subagent Lifecycle

Project MCP configuration lives in `.codex/config.toml` under the server name
`parity_ops`.

For managed parity work:

1. claim a dashboard launch with `parity_claim_handoff`, or call
   `parity_dashboard` and manually select/create a focused goal/task
2. use `parity_start_agent` only for work that did not originate from a
   dashboard handoff
3. register delegated subagents independently with `parent_agent_id`
4. send `parity_agent_heartbeat` when step, blocker, assignment, or status
   changes
5. poll `parity_agent_inbox` at safe checkpoints and before a new irreversible
   step
6. acknowledge operator directives with `parity_ack_directive`
7. use `parity_request_decision` only for a focused choice the agent cannot
   safely infer
8. complete todos only after the work is actually done
9. record artifacts and validation as they are produced
10. set gaps honestly
11. call `parity_complete_task`
12. finish every agent session before attempting publication

Each MCP-created agent and subagent is bound to the exact runtime client that
created or claimed it.

- a graceful MCP disconnect marks only that runtime's active, waiting, or
  blocked agents `stopped`
- a missing client heartbeat is reconciled within roughly five seconds
- queued handoffs are promoted to the explicit `expired` state
- restarting only the sidecar preserves agents whose MCP runtime is still
  connected and heartbeating
- a full local restart marks unowned or disconnected active agents `stopped`
- sending the same already-claimed handoff after an MCP restart resumes the
  same stopped agent instead of creating a duplicate

Opening an additional MCP process does not run restart recovery. Only the
sidecar reconciles interrupted clients, agents, and queued handoffs.

## Operator Decisions and Controls

Agents can call `parity_request_decision` with one focused question, optional
context, up to eight options, an optional recommended option, and a blocking
flag. Blocking requests move the agent to `waiting` and appear in **Operator
inbox**. An operator can choose an option or write a custom response.

Resolving a decision does not silently resume the agent. The response remains
available through `parity_agent_inbox`, and the operator can then queue
**Resume** when continuing is appropriate.

The operator can queue:

- **Instruct**: durable guidance without changing status
- **Pause**: stop at the next safe checkpoint
- **Resume**: continue a waiting or blocked agent
- **Stop**: end at the next safe checkpoint

These are cooperative directives, not operating-system process signals. Codex
reads them through `parity_agent_inbox`, reaches a safe checkpoint, and calls
`parity_ack_directive`. The acknowledgement applies the status transition and
records an auditable event. A dashboard button therefore never pretends to
safely interrupt an in-flight tool or filesystem mutation.

## MCP Tool Map

| Need | Tool |
| --- | --- |
| Read portfolio state | `parity_dashboard` |
| Read one goal | `parity_get_goal` |
| Create/update scope | `parity_create_goal`, `parity_update_goal`, `parity_create_task`, `parity_update_task` |
| Maintain checklist | `parity_add_todo`, `parity_update_todo` |
| Record proof | `parity_add_evidence`, `parity_record_validation` |
| Assess remaining work | `parity_set_task_assessment` |
| Complete with gates | `parity_complete_task` |
| Claim a dashboard mission | `parity_claim_handoff` |
| Monitor agents | `parity_start_agent`, `parity_agent_heartbeat` |
| Read operator controls | `parity_agent_inbox` |
| Ask for a decision | `parity_request_decision` |
| Acknowledge control | `parity_ack_directive` |
| Publish maturity | `parity_publish_assessment` |

The project config requires interactive approval for maturity publication.

## Environment

```text
FIGMA_DISABLE_PARITY_OPS
FIGMA_PARITY_OPS_HOST
FIGMA_PARITY_OPS_PORT
FIGMA_PARITY_OPS_STATE_DIR
FIGMA_PARITY_OPS_REPORT_PATH
FIGMA_PARITY_OPS_SEED
FIGMA_PARITY_OPS_REPO_ROOT
FIGMA_PARITY_OPS_PROBE
```

`FIGMA_PARITY_OPS_HOST` remains subject to the loopback-only validation. Setting
it to a public bind address fails startup.

`FIGMA_PARITY_OPS_REPO_ROOT` and `FIGMA_PARITY_OPS_PROBE` are MCP/test runtime
controls. Normal project configuration does not need to set them.

The browser can override its local sidecar URL before admin scripts load:

```javascript
window.FIGMA_PARITY_OPS_BASE = 'http://127.0.0.1:8125';
```

This override does not bypass the loopback-page or health-response checks.

## HTTP Surface

The loopback sidecar exposes:

```text
GET    /healthz
GET    /api/dashboard
GET    /api/maturity/evidence
POST   /api/maturity/evidence/refresh
GET    /api/preflight
GET    /api/events
POST   /api/seed
POST   /api/missions
POST   /api/goals
GET    /api/goals/{goalId}
PATCH  /api/goals/{goalId}
POST   /api/goals/{goalId}/publish
POST   /api/tasks
GET    /api/tasks/{taskId}
PATCH  /api/tasks/{taskId}
POST   /api/tasks/{taskId}/complete
POST   /api/tasks/{taskId}/assessment
POST   /api/tasks/{taskId}/todos
POST   /api/tasks/{taskId}/evidence
POST   /api/tasks/{taskId}/validations
PATCH  /api/todos/{todoId}
DELETE /api/todos/{todoId}
POST   /api/agents
PATCH  /api/agents/{agentId}
POST   /api/agents/{agentId}/directives
POST   /api/decisions/{decisionId}/resolve
POST   /api/handoffs
GET    /api/handoffs/{handoffId}
POST   /api/handoffs/{handoffId}/opened
POST   /api/handoffs/{handoffId}/cancel
```

The event stream sends `dashboard.updated` for work-state mutations and
`connection.updated` for preflight changes; clients fetch the canonical
dashboard snapshot after either event.

HTTP mutations broadcast immediately. MCP writes occur in another process, so
the sidecar watches the shared SQLite event cursor and broadcasts changes within
roughly 400 milliseconds. The admin page also performs a five-second visible-tab
fallback refresh so stale browser or proxy event connections self-heal.

The dashboard response includes:

- current goals, tasks, todos, evidence, validation, and gates
- active and historical agents
- pending and completed agent directives
- pending and resolved operator decisions
- queued, claimed, expired, and cancelled handoffs
- connected, stale, and disconnected local runtime clients
- cached project-MCP preflight checks and tool count
- recent event records

## Validation

Run the focused suite:

```bash
npm run test:parity-ops
```

It covers:

- project MCP config and protocol preflight
- weighted progress calculation
- rejected and successful task completion
- structured-field preservation during partial updates
- agent restart recovery
- sidecar-only restart preservation for healthy runtimes
- runtime-owned agent cleanup and reconnect/resume
- handoff expiry reconciliation
- active-agent publication blocking
- one-time exact-task handoff claims
- atomic mission composition
- primary/subagent hierarchy through the real MCP transport
- blocking decision requests and dashboard responses
- cooperative instruction, pause/resume, and stop directives
- real browser-launched MCP tool discovery and claim execution
- reload-safe queued-handoff replacement
- connected, stale, and disconnected MCP presence
- cross-process MCP-to-dashboard event invalidation
- isolated maturity/docs publication
- filesystem rollback after a failed SQLite publication
- loopback origin acceptance and online-origin rejection
- non-loopback bind refusal
- the complete desktop/mobile admin workflow
- the hidden online-admin state

Run the broader owner-console suite after shared admin shell or CSS changes:

```bash
npm run test:admin
```

## Troubleshooting

Check health and logs:

```bash
curl -fsS http://127.0.0.1:8125/healthz
npm run check:parity-ops-connection
tail -f /tmp/figma-viewer-stack/logs/parity-ops.log
```

If the tab is hidden locally:

1. confirm the page hostname is `127.0.0.1`, `localhost`, or `::1`
2. confirm port `8125` is listening only on loopback
3. inspect `/healthz` for the required local-staging fields
4. confirm `FIGMA_DISABLE_PARITY_OPS` is not `1`
5. reload the admin stage after the sidecar becomes healthy

If the Connections panel reports **Project MCP: blocked**:

1. run `npm run check:parity-ops-connection`
2. inspect the failing check and `.codex/config.toml`
3. confirm its `cwd` is the exact repository root
4. confirm `parity_publish_assessment` uses `approval_mode = "prompt"`
5. restart the coding client from this repository after config changes
6. click **Run connection check**

If the failing check is **Node SQLite runtime**:

1. run `./scripts/run-with-node-sqlite.sh --version`
2. install a current Node release through `nvm`, or set
   `FIGMA_PARITY_OPS_NODE_BIN=/absolute/path/to/node`
3. rerun `npm run check:parity-ops-connection`
4. restart the Codex task so the project MCP process uses the repaired runtime

If **Start in Codex** opens the composer but the agent does not appear:

1. press **Send** in the opened Codex task
2. verify the prompt still contains the handoff ID and claim token
3. verify `parity_claim_handoff` is listed by the `parity_ops` MCP server
4. check the Connections panel for a connected Codex MCP client
5. check `/tmp/figma-viewer-stack/logs/parity-ops.log`

If the admin page was reloaded while the task was waiting, click
**Replace Codex link**. The original token is intentionally not recoverable
from dashboard state.

If the deep link is blocked, use **Copy prompt**, open a new local Codex task in
this repository, paste the prompt, and send it. The same exact handoff claim is
preserved.

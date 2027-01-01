# Collaboration production qualification

This gate covers evidence that cannot be established by the local two-account
suite alone: multi-day load, rolling deployments, real regional failure,
physical mobile devices, external email delivery, replicated recovery,
telemetry, alert routing, and on-call response.

The preflight is deliberately strict. A green preflight means only that the
external targets, credentials, controls, and authorized windows are ready. It
does not mean the production qualification passed; each drill still has to run
and produce evaluated evidence.

The collaboration evidence graph has a separate integrity gate:

```sh
npm run test:collaboration:evidence-graph
npm run check:collaboration:evidence-graph
```

It recursively resolves evidence beginning at the collaboration completion
audit, validates reached JSON and image bytes, and checks declared SHA-256 and
dimension metadata. Missing future result paths in checked-in example manifests
remain visible as non-qualifying placeholders. A passing graph does not turn
those placeholders into executed production evidence and does not replace any
drill below.

## Configure without storing secrets

Copy the checked-in template to the ignored operator file:

```sh
cp config/collaboration-production-qualification.example.json \
  config/collaboration-production-qualification.json
```

Fill in endpoints, resource identifiers, runbook/control references, approval
windows, and approver identities. Secret values must stay outside JSON. The
configuration names the environment variables that hold credentials instead.
The preflight rejects likely inline passwords, tokens, API keys, private keys,
and credential values and never includes environment values in its output.

For an Iran-hosted deployment, use the procurement and access boundary in
`docs/operations/iran-production-infrastructure.md`. It separates the first
external staging node from the additional failure domains and quorum services
required by strict multi-region and replicated-recovery evidence.

At minimum, export the variables referenced by the completed configuration:

```sh
export FIGMA_QUAL_ACCOUNT_EMAIL='...'
export FIGMA_QUAL_ACCOUNT_PASSWORD='...'
export FIGMA_QUAL_JWT_PRIVATE_KEY_PATH='/secure/path/qualification-jwt.pem'
export FIGMA_QUAL_POSTGRES_READONLY_DSN='...'
export FIGMA_QUAL_DEVICE_LAB_TOKEN='...'
export FIGMA_QUAL_MOBILE_ACCOUNT_EMAIL='...'
export FIGMA_QUAL_MOBILE_ACCOUNT_PASSWORD='...'
export SENDGRID_API_KEY='...'
export FIGMA_QUAL_TELEMETRY_TOKEN='...'
export FIGMA_QUAL_ALERT_TOKEN='...'
```

Use the configured provider's actual variable set. SMTP, including Liara or
HostIran, should reference `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURITY`,
`SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` instead of `SENDGRID_API_KEY`.
Set the qualification provider to `smtp`; the evidence receipt can identify
the Iranian vendor separately. Liara's documented port `465` works with
`SMTP_SECURITY=auto` or `smtps`, while port `587` providers use `auto` or
`starttls`.

## Verify the qualification runner

The runner itself must have the clients needed to observe the external system:

- `psql` is mandatory for the read-only durability-head and pending-outbox
  probes used by the steady and rolling soak gates.
- `kubectl` plus the configured context is required for rolling-deployment
  readiness, even though the workload never performs the rollout itself.
- Local physical-device mode needs connected iOS/Android device identifiers
  and the corresponding Apple/Android tooling. Device-lab mode instead uses
  the provider credential referenced by the operator configuration.

The readiness output includes only capability booleans and counts for these
tools, contexts, devices, and credential references. It deliberately excludes
Kubernetes context names, physical device IDs, and every credential value.

The runner auto-detects Homebrew's keg-only libpq clients at
`/opt/homebrew/opt/libpq/bin/psql` and `/usr/local/opt/libpq/bin/psql`. For a
different installation, set `FIGMA_QUAL_PSQL_BIN` for preflight and
`FIGMA_SOAK_PSQL_BIN` for the external run; neither path is written to evidence.

## Run the supplemental iOS Simulator gate

An installed Xcode/iOS runtime can exercise native iOS WebKit before physical
hardware is available. Start the local stack, boot an iPhone simulator, and run:

```sh
xcrun simctl boot "iPhone 17 Pro" 2>/dev/null || true
npm run test:collaboration:ios-simulator
```

The gate creates an isolated two-account workspace/document, launches a real
iOS SafariDriver session plus a desktop Chromium peer, and then deletes the
fixture. It verifies the phone view-only shell, mutual presence, peer
create/update/delete convergence, a native W3C one-finger pan, selected-layer
reload with camera retention, and stale selection/deep-link cleanup. Results
and native screenshots are written under
`trash/collaboration-audit/ios-simulator/`.

This is supplemental evidence only. It must not be entered as a physical-iOS
pass. SafariDriver 26.5 currently serializes the test's two W3C touch sources
into one pointer stream, so the gate records that limitation and uses an
in-page two-pointer fallback only to verify the iOS WebKit pinch handler. That
fallback is not native hardware multi-touch evidence.

For a connected physical iPhone, follow Apple's
[iOS WebDriver setup](https://developer.apple.com/documentation/safari-developer-tools/ios-enabling-webdriver)
and [device inspection setup](https://developer.apple.com/documentation/safari-developer-tools/inspecting-ios).
This includes enabling Settings > Apps > Safari > Advanced > Web Inspector and
Remote Automation, keeping the device unlocked, and trusting/pairing the Mac.

## Run the cabled physical-device gates

Start the local stack, connect and authorize both phones, then run:

```sh
npm run test:collaboration:ios-physical
npm run test:collaboration:android-physical
```

The iPhone runner uses physical SafariDriver plus a USB network bridge for the
viewer, API, and realtime service. The Android runner uses ADB reverse plus the
physical Chrome DevTools endpoint. Each runner creates and finally purges an
isolated two-account workspace/document. Both verify the phone view-only shell,
mutual presence, peer create/update/delete convergence, native touch pan, a
network interruption, reconnect, and missed-update catch-up.

Passing evidence is written to
`trash/collaboration-audit/ios-physical/result.json` and
`trash/collaboration-audit/android-physical/result.json`, with screenshots in
the same directories. Raw device identifiers and credential values are not
written to evidence. On this host both physical gates passed 8/8 on 2026-07-18,
so physical mobile is ready and executed-pass in the strict nine-category
qualification. Desktop Safari is separate from this physical-mobile gate; the
native desktop Safari matrix passed
89/89 on this host on 2026-07-22.

## Run the native desktop Safari gate

Enable Safari Settings > Developer > Allow Remote Automation, keep the local
stack running, and execute:

```sh
npm run test:collaboration:safari
```

The adapter drives signed-in native Safari tabs through the same 89-check
collaboration lifecycle used by Chromium, Firefox, and Playwright WebKit. It
correspondingly covers presence, a third same-account transport session that
collapses to one visible collaborator, cursor chat plus its canvas-menu entry
and exit lifecycle, view-only peer typing beside Ask-to-edit, Yjs convergence,
receiver-projected selections,
spotlight, comments, reactions, offline replay and cached reload, direct/group
permission transitions, Ask-to-edit review and live approval, stale-token
rejection, private/public Share state, anonymous viewer admission, public-link
revocation, viewer-safe Share controls, and final-access cleanup. The
result and screenshots are written under
`trash/collaboration-audit/safari-e2e/`.

On 2026-07-22 this host completed the current 89/89 run with zero unexpected
browser or HTTP failures. This closes the local desktop Safari matrix; it does
not replace any of the external production categories below.

## Run the gate

```sh
npm run test:collaboration:production-preflight
npm run check:collaboration:production-preflight
```

The second command writes a redacted structured result to
`trash/collaboration-audit/production-qualification-readiness.json` and exits
with status 2 while any category is blocked. To refresh the evidence artifact
without treating an expected blocked state as a shell failure:

```sh
node scripts/check_collaboration_production_preflight.js --allow-blocked
```

The operator configuration can live elsewhere:

```sh
FIGMA_PRODUCTION_QUALIFICATION_CONFIG=/secure/path/qualification.json \
  npm run check:collaboration:production-preflight
```

## Dry-run and start the external soak

After `multiDaySoak` is ready, verify the exact mapped target without sending
traffic:

```sh
npm run run:collaboration:external-soak -- --dry-run
```

The summary includes endpoints, fixture IDs, duration, client count, artifact
directory, and observation-presence booleans. It excludes account passwords,
database DSNs, JWT material, and Prometheus/NATS tokens. Without `--dry-run`,
the same entrypoint starts the approved external soak:

```sh
npm run run:collaboration:external-soak
```

The wrapper validates `multiDaySoak` again immediately before execution and
then maps the operator configuration to the existing load harness. External
observation mode replaces local `docker exec` and `lsof` assumptions with:

- `psql` using the referenced read-only PostgreSQL DSN through `PGDATABASE` so
  the DSN is not placed on the process command line;
- Prometheus instant queries for realtime resident memory;
- the configured remote NATS monitoring endpoint and optional bearer token;
- the external API/realtime/viewer health and readiness endpoints.

The configured external workspace and document are used directly and are
never deleted by cleanup. They should be dedicated qualification fixtures.
UUIDv7 identifiers emitted by the current API are accepted. The built-in
read-only PostgreSQL probe records the document durability head and pending
workspace outbox rows; a second unused operator query is not required.

Qualification fails if fewer than two RSS, collaboration-stream, or PostgreSQL
outbox samples are available. Missing observation data cannot be silently
treated as a passing soak.

Before approving a 48-hour window, run a short signed-WSS transport smoke
against the exact public ingress. The 2026-07-22 probe against the current
single-host Cloudflare Tunnel admitted 10/10 editors but acknowledged only
4,026/4,249 updates, with 223 timeouts, 642 dropped frames, 6.293-second sync
p95, and no external metrics sample. The raw result is
`trash/collaboration-audit/staging-external-smoke-20260722/load-report-tls.json`.
Do not start the qualification through that ingress: deploy staging behind a
production-grade external ingress or direct TLS endpoint first, then expose
external realtime health/metrics and the read-only PostgreSQL/NATS observations
required above. A short smoke is diagnostic only and never counts toward the
two-day duration.

A later fail-closed gate replay tested both Cloudflare transports from the
origin network. QUIC registered edge connections but lost request streams;
forced HTTP/2 could open TCP port `7844` but every edge TLS handshake ended in
EOF. Public routes consequently return Cloudflare `530` while the tunnel is
stopped. The exact redacted diagnosis is
`trash/collaboration-audit/staging-ingress-diagnostic-20260722.json`. This is an
origin-network/ingress blocker, not evidence against the locally healthy
application release.

For a rolling run, configure both candidate HTTPS and WSS endpoints, then run:

```sh
npm run run:collaboration:external-rolling -- --dry-run
npm run run:collaboration:external-rolling
```

The rolling client begins on `environment.realtimeWsUrl`, waits for a real
`MIGRATE`, reconnects to the candidate WSS endpoint, publishes its complete
local Yjs state, waits for the replay ACK, and continues editing. Health,
resident memory, active-connection, and broker-lag checks are scoped to the
candidate HTTPS endpoint and candidate NATS consumer IDs after cutover. The
operator still owns the authorized Kubernetes rollout action; the workload
does not mutate a cluster by itself.

## Evaluate executed evidence

Readiness and execution are separate gates. After the drills, copy the evidence
template and point it at the actual result files and receipts:

```sh
cp config/collaboration-production-evidence.example.json \
  config/collaboration-production-evidence.json
npm run check:collaboration:production-evidence
```

The evidence gate parses the real external soak and rolling JSON rather than
accepting an operator checkbox. The steady result must contain at least two
days of externally observed traffic. The rolling result must prove every
client migrated, reconnected, replayed full state, and received its replay ACK.
The other categories require resolving evidence references plus ordered
timestamps and category-specific invariants: zero regional update loss,
physical iOS and Android collaboration actions, delivery evidence for comment
mention, comment reply, digest, password reset, and document invite plus a
provider-native or RFC 3464 DSN bounce receipt for a controlled test address,
zero-loss replicated recovery within declared RPO/RTO, gap-free query evidence,
fired/routed/acknowledged/resolved alerts, and an on-call response timeline with
a retrospective. Missing files, loopback URLs, inline credentials, or
incomplete timelines fail closed. The redacted result is written to
`trash/collaboration-audit/production-qualification-evidence.json`.

## What each ready state requires

- `multiDaySoak`: external TLS API/realtime/viewer endpoints, an existing
  workspace/document, load-signing access, test-account credentials, at least
  a two-day approved window, a read-only PostgreSQL telemetry path, an external
  NATS monitor, and explicit RSS/outbox queries.
- `rollingDeployments`: an available Kubernetes context, namespace and
  deployment names, baseline/candidate versions, candidate HTTPS/WSS routes,
  rollback reference, approver, and a ready soak configuration.
- `multiRegionFailover`: at least two distinctly named real regions with TLS
  endpoints plus authorized traffic-shift, partition, failover, and failback
  controls.
- `physicalMobileDevices`: physical iOS and Android declarations plus either
  connected local IDs or a credentialed device-lab account and test account.
- `credentialedEmailDelivery`: SMTP or SendGrid credential references, verified
  sender/domain, test inbox, permission to send and inspect delivery, and
  resolving acceptance/delivery evidence for comment mention, comment reply,
  digest, password reset, and document invite. Set `deliverySignal` to the
  actual provider webhook/event API, RFC 3464 DSN, or mailbox-observation
  source; mailbox observation also requires an explicit boundary note. Add one
  controlled-address `bounceProbe` backed by a provider webhook/event API or
  RFC 3464 DSN; mailbox absence is not bounce evidence.
- `replicatedRecovery`: replicated PostgreSQL, Redis, NATS, and object storage,
  with failover/failback/backup controls and the snapshot-orphan lifecycle rule.
- `telemetry`: a queryable Prometheus or OTLP sink, dashboard, credentials,
  sufficient retention, and latency/error/connection/durability queries.
- `alerts`: authorized alert manager route, destination, credential, and an
  acknowledgement evidence location, on top of ready telemetry.
- `onCallDrills`: roster, escalation path, approved scenarios, stop conditions,
  an unexpired drill window, and ready alert routing.

## Execution order and evidence boundary

Run telemetry validation first, then begin the multi-day soak. Exercise rolling
deployments during the soak while checking exact edit/ACK accounting and
reconnect convergence. Regional partition/failover and replicated data drills
must record the traffic/control actions, timestamps, recovery and failback,
durability head before and after, and user-visible convergence. Email and
physical-device runs must retain provider/device identifiers and screenshots or
delivery receipts without copying credentials. Finish with test alerts and the
authorized on-call drill, retaining alert-fired, routed, acknowledged, and
resolved timestamps.

Local Docker restarts, two in-process realtime nodes, browser emulation, and
the local log email provider remain useful harness tests, but they must never be
recorded as substitutes for these external qualifications.

### Email receipt boundary

`email_delivery_receipts` stores the provider's acceptance timestamp, response
code, queue/message ID, provider name, recipient domain, evidence path, and the
explicit `delivery_signal` or `bounce_signal` provenance. It
deliberately does not store the recipient local-part, subject, or message body.
SMTP `250` means the relay accepted responsibility for the message; it is not
by itself inbox-delivery proof. A receipt may be promoted to `delivered` only
after a provider delivery event or an independently observed test-mailbox
artifact is attached. When the latter is used, set `deliverySignal` to
`gmail_mailbox_observation` (or the actual mailbox provider) and retain the
note that no provider delivery webhook was available. Bounces must remain a
separate provider/DSN event and must never be inferred from a missing inbox row.
The storage transition API makes this boundary structural: delivery accepts a
provider event, RFC 3464 DSN, or named mailbox observation; bounce accepts only
a provider event or RFC 3464 DSN. Identical observations are idempotent, while
conflicting terminal rewrites are rejected. Migration
`0068_email_delivery_signal_provenance.sql` backfills older outcomes as
`legacy_unclassified` instead of guessing their source.

The generic RFC 3464 path is implemented and ready for a real provider sample.
It uses a maintained MIME parser, requires the standard
`multipart/report; report-type=delivery-status` envelope and exactly one
7-bit `message/delivery-status` part, rejects duplicate or missing required
fields, and retains only recipient domains, actions, enhanced status codes,
and timestamps. Local-parts, human-readable explanations, returned message
bodies, and raw diagnostics are never persisted or printed.

For a controlled probe, use a provider-approved receiving mailbox on the
verified sender domain as the explicit SMTP envelope sender. This leaves normal
mail and the visible `From` header unchanged, generates a unique address under
the reserved `example.invalid` domain, and stores only its domain plus the
provider queue metadata. The command refuses real recipient domains. An
outbound relay subscription does not necessarily include this receiving inbox:

```sh
SMTP_RETURN_PATH=<authorized-bounce-mailbox> \
  ./scripts/run_email_bounce_probe.sh
```

The command is one-shot and does not retry the SMTP message transaction. Keep
the returned receipt UUID for the correlated import below. If the relay rejects
the authorized Return-Path, no acceptance is recorded and provider support must
approve a receiving address on the verified domain.

If a guaranteed-invalid destination is accepted but no DSN appears, verify
whether the relay rewrites the envelope sender by sending one message to the
authorized mailbox itself, then inspect that message's raw `Return-Path` header:

```sh
SMTP_RETURN_PATH=<authorized-bounce-mailbox> \
EMAIL_RETURN_PATH_CHECK_RECIPIENT=<same-authorized-mailbox> \
  ./scripts/run_email_return_path_check.sh
```

The command refuses different addresses and prints domains plus provider queue
metadata only. A rewritten Return-Path means the relay owns the bounce event and
must expose it through support, a panel, webhook, or event API.

First preserve the raw message from the authorized Envelope-From/Return-Path
mailbox as a repo-relative `.eml` evidence artifact. Validate it without a
database mutation:

```sh
cargo run --manifest-path backend/Cargo.toml -p figma-api \
  --example import_email_dsn -- --dry-run \
  trash/collaboration-audit/email-delivery/hostiran-controlled-bounce.eml
```

Then correlate it with the exact durable acceptance receipt and import it:

```sh
cargo run --manifest-path backend/Cargo.toml -p figma-api \
  --example import_email_dsn -- <acceptance-receipt-uuid> \
  trash/collaboration-audit/email-delivery/hostiran-controlled-bounce.eml
```

Import requires exactly one failed DSN recipient matching the acceptance's
redacted recipient domain. It hashes the raw artifact, rejects event times
before acceptance or implausibly in the future, and records
`bounce_signal=rfc3464_dsn`. A checked-in synthetic fixture proves only the
local parser/importer harness; it must never be copied into executed production
evidence. The local check is recorded in
`trash/collaboration-audit/email-delivery/rfc3464-dsn-ingestion-local-check-2026-07-19.json`.

The current credentialed reset and document-invite paths both persist this
acceptance record after a successful HostIran transaction. Both messages were
also observed in the authorized Gmail account and their rendered tables,
typography, padding, borders, radii, and CTA geometry were measured against the
supplied live Figma messages. The redacted result is
`trash/collaboration-audit/email-delivery/figma-template-live-check-2026-07-19.json`.
Those Gmail observations prove the executed mailbox outcome; they do not create
a provider-native delivered or bounce event.

#### Current HostIran/Mailii handoff

The authenticated `SMTP Relay Basic` panel currently exposes only SMTP and DNS
configuration; it has no visible delivery/bounce log, webhook, or event-API
control. Focused searches of the official HostIran and Mailii domains found no
public event contract. Ticket `HCS-758129` is waiting for the provider to state
whether the service offers delivered/deferred/bounced/complaint events, RFC 3464
DSNs, log retention, or support-only queue inspection. The redacted audit is
`trash/collaboration-audit/email-delivery/hostiran-provider-capability-audit-2026-07-19.json`.

Do not invent a Mailii-specific webhook/event adapter before that written
contract exists:

- If HostIran provides an authenticated webhook or event API, validate its
  signature/credential, correlate only the provider queue ID, and persist a
  redacted event; never retain the raw recipient or payload in qualification
  evidence.
- If HostIran provides only RFC 3464 DSNs, first provision an authorized
  receiving mailbox and confirm the required Envelope-From/Return-Path behavior.
  Preserve the provider-returned raw `.eml`, run the implemented dry-run and
  correlated import commands above, and retain its SHA-256. Do not assume the
  visible `From` header is the bounce destination.
- If HostIran provides neither, SMTP 250 plus an independently observed mailbox
  row remains valid for the executed delivery gate, but provider-native bounce
  handling remains unqualified. A provider with a documented event contract is
  required if that stronger lifecycle is a release requirement.

Keep provider credentials in the referenced environment variables or a secret
manager. Do not paste them into the JSON manifests, evidence files, tickets, or
chat transcripts.

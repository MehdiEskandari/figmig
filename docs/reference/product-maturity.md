---
id: reference-product-maturity
type: reference
surface: Product capability maturity
owners:
  - apps
  - backend
tags:
  - capability
  - maturity
  - figma
  - roadmap
status: active
last_verified: 2026-07-23
---

# Product Maturity

This is a source-derived assessment of the product implemented under `apps/` and `backend/`. It answers two different questions:

1. How capable is the current design editor?
2. How close is the whole product to replacing Figma Design?

Those are not the same bar. A credible editor can create and manipulate complex documents while still lacking the systems, collaboration depth, prototyping, developer handoff, ecosystem, reliability, and scale expected from Figma.

## Assessment Rules

Count a capability only when active code owns the complete user-visible path.

| Status | Meaning |
| --- | --- |
| `Operational` | Executable behavior exists, mutations persist through the intended model, and focused tests or runtime evidence cover the path. |
| `Substantial` | The primary path works, but important edge cases, scale, fidelity, or integration depth remain. |
| `Partial` | Useful behavior exists, but the Figma capability is materially incomplete. |
| `Shell` | UI, routes, DTOs, or scaffolding exist without the complete product behavior. |
| `Unavailable` | Active code explicitly rejects the operation or has no owning path. |
| `Unverified` | Source suggests a capability, but the end-to-end behavior was not proven during this audit. |

Do not promote a capability because:

- a Figma-like control is visible
- a route is registered
- a DTO or database table exists
- a file is named after the feature
- a unit test covers only markup
- a comment describes a future milestone

## Automatic Evidence Lifecycle

The localhost-only Parity Ops sidecar keeps validation evidence current without
turning source activity into an unreviewed score change:

1. owner paths and validation watch paths are declared in
   `apps/admin_app/product-maturity.json`
2. relevant source changes are debounced, then only affected commands rerun
3. the complete validation set reruns every 15 minutes and after a Parity Ops
   task completes
4. affected capability cards are marked `Review required`
5. percentages remain at their last published values until the capability's
   evidence, status, summary, next milestone, and blockers pass the gated
   Parity Ops publication workflow

Live command results are persisted under the local Parity Ops state directory
and served from `/api/maturity/evidence`. They are operational evidence, not a
replacement for semantic capability review.

## Executive Assessment

As of July 23, 2026:

- The repository contains an **impressive Figma-like design editor**, not merely a `.fig` viewer.
- The weighted capability model scores the **Core editor at 67%** and **Figma Design parity at 57%**.
- Readiness as a **Production replacement is 52%**; reliability, prototype-graph depth, design-system distribution, remaining export fidelity, ecosystem, and production-scale qualification remain major gaps.
- The July 23 range audit sets the directional bands to **60–70% Core editor**, **50–60% Figma Design parity**, and **45–55% Production replacement**. The current scores include evidence-backed normal multi-selection transforms, portable image editing, and complete local variable authoring; ranges remain directional and are audited separately from promotions.

These are directional product-distance ranges, not measured source coverage. They must not be used for release gating. The scorecard and parity gates below are the auditable assessment.

## Comparison Baseline

The July 2026 comparison treats modern Figma Design as more than a canvas editor. The baseline includes:

- layout, typography, vector, image, effect, and multi-edit workflows
- components, variables, modes, shared libraries, and design-system checking
- multiplayer editing, comments, cursor communication, version history, branching, and merging
- interactive prototypes and motion systems
- Dev Mode, code inspection, Code Connect, code syntax, and asset export
- plugins, widgets, codegen extensions, and organization governance
- in-canvas AI assistance, agent-driven bulk edits, MCP design context, and write-to-canvas workflows

This assessment does not require parity with every adjacent Figma product, but it counts capabilities that Figma exposes directly inside the Design and Dev Mode workflow.

## Capability Scorecard

| Product pillar | Status | Current evidence | Main distance from Figma |
| --- | --- | --- | --- |
| Canvas navigation and selection | `Substantial` | Camera math, hit testing, culling, selection chrome, marquee, move, single-node transforms, normal Move-tool multi-resize and rotation, dedicated multi-selection Scale, rulers, and zoom are active across `apps/viewer_app/viewer-app.js`, `apps/viewer_app/engine-host/`, and `engine/`. | Large-file interaction qualification and broader nested affine/mixed-node transform stress coverage remain incomplete. |
| Node creation and editing | `Operational` | Shapes, text, images, VIDEO fills, hierarchy, grouping, alignment, distribution, masks, fills, strokes, effects, typography, transforms, history, and portable media mutate active document records end to end. MP4, MOV, and WebM placement, posters, Crop/Fit/Fill editing, missing-poster fallback, masking/clipping, nested affine prototype playback, and clean save/reopen are qualified across Chrome, Firefox, and WebKit/Safari. Evidence: `apps/viewer_app/viewer-app.js`, `apps/viewer_app/viewer-app/image-upload-controller.js`, `apps/viewer_app/viewer-app/prototype-video-geometry.test.mjs`. | Keep the node-editing regression corpus current as browsers, codecs, and imported Figma documents evolve; expand performance sampling without reopening the proven end-to-end path. |
| Auto Layout and responsive structure | `Substantial` | Horizontal, vertical, wrap, grid, sizing, padding, gaps, alignment, child positioning, track editing, Suggest Auto Layout, branch-recursive removal, Resize to fit, atomic Undo, persistence, and reflow utilities are active and tested. A seven-owner nested branch was removed and restored as one reversible browser transaction. | Deep mixed-sizing/constraint, wrap/grid overflow, stroke, absolute-child, component-instance, repeated-edit, and renderer/export equivalence coverage remains incomplete. |
| Vector and illustration tools | `Substantial` | Pen and point editing includes tested add, insert, delete, heal, Bend, Cut, Join, Smooth Join, Delete-and-Heal, contour-aware layer-level Split Vector, Simplify and Offset preview transactions, Shape Builder, variable-width, brush, boolean, flatten, outline, mask, and text-on-path paths. Live/local evidence proves a two-record/three-contour vector splits into three selected siblings and restores with one Undo. | Production-grade boolean/path robustness, complex stroked-network mapping, very high contour counts, and cross-renderer/export qualification remain incomplete. |
| Components, instances, and variants | `Substantial` | Component creation, instance creation/detach, structured variant addition, component properties, instance overrides, slots, browsing, and local insertion are implemented. | Organization-grade publishing, dependency updates, remote libraries, governance, analytics, and cross-file reliability are not complete. |
| Variables and styles | `Substantial` | Local collection, mode, and six-type variable CRUD owns direct values, aliases, scopes, publishability, code syntax, row operations, inspector and paint creation, immediate binding, shared history, and persistence. Variable resolution retains inherited modes and color/layout/typography consumption; Text styles have a live-matched definition editor, nested settings, delta-only linked-layer propagation, history, and persistence. | Server/realtime definition synchronization, concurrent conflicts, cross-file library publication, organization governance, and the remaining non-text style lifecycle are incomplete. |
| Design-system distribution and libraries | `Shell` | Library-facing assets and settings UI exists, and local components/variables provide useful inputs. | There is no production publish, subscribe, version, dependency-update, governance, or cross-file migration contract. |
| Rendering fidelity | `Substantial` | The active renderer combines WebGL/WASM, raster tiles, canvas chrome, DOM editors, image resources, text atlases, and fallback paths. WASM API version 22 is enforced. | No repository-wide visual proof demonstrates exact Figma parity across representative files, zoom levels, fonts, effects, masks, blend modes, and GPU/fallback transitions. |
| Prototyping and motion | `Partial` | The Prototype inspector authors retained node interactions with Figma-shaped Trigger/Action controls, history, persistence, and undo. Live-matched Position and Overflow menus retain canonical `STICKY_SCROLLS`, keyboard and focus lifecycle, replacement Prototype settings with history-backed background color, the exact 57-device catalog, and component-set-specific inspector ownership. Navigate-to, Change-to, Scroll-to, Open link, Open/Swap/Close overlay, variables, ordered Conditionals, Play/Pause animation, and Set playhead own their decoded and retained authoring/playback contracts. Video now owns imported MP4/poster/thumbnail assets, the Video properties section, observed Autoplay/Loop/Sound defaults, media-hit/end triggers, Play/Pause, Mute/Unmute, Set time, Jump time, reset, real DOM playback, overlays, atomic click/keyboard interactive-component state, matching-layer playhead preservation across Smart Animate frame navigation, nested virtual-instance controls, instance-authored nested state swaps, matching-layer instance overrides through variant swaps, timed completion overlays, chapter seeking, three-frame pointer-drag social navigation, ended-video replay through component-owner replacement, private video-override continuity across music-player variants, same-node runtime continuity through component swaps, transition-aware autoplay/playhead continuity through a timed four-state audio-message chain, three-state Default/Theatre/Full expansion with preserved playback, per-card hover video overrides with virtual text overrides and leave reset, direct-child animated Product-gallery Scroll-to with exact stroke-inset clipping and restart reset, component and frame-level play/pause continuity, deepest-owner vertical prototype overflow with complete-instance bounds, fixed ancestor clips, live media, clamping, and restart reset, and coordinate-invariant horizontal overflow inside a translated swapped overlay with exact terminal clamping and restart reset. The decoded runtime matches pointer, hover, press, mouse, drag, delay, keyboard, navigation, swap-state, scroll-to, nested overflow, URL, variables, conditionals, Motion, media, overlays, back/close, history, restart, and transition playback. Evidence: `trash/figma-live-inspection/prototype-scroll-position-overflow-menus-2026-07-23/README.md`. | Arithmetic/composite expression authoring, nested Conditional authoring, imported Figma Motion timeline-definition/keyframe decoding and per-timeline duration, arbitrary noodle-only Scroll-to descendants, deeper multi-level nested-overflow stress coverage, inertia/overscroll, Fixed/Sticky runtime behavior, deeper animation/Smart Animate fidelity, broader interactive-component and media-codec qualification, and production prototype qualification remain incomplete. |
| Multiplayer collaboration | `Substantial` | Role-enforced realtime sessions, nested `Y.Text` convergence, durable offline replay, persistent reconnect, awareness, user-deduplicated rosters, exact follow/observed chrome, projected cursors and remote selections, cursor chat, room-authoritative admission, spotlight, anchored comments, private shared images, Unicode reactions, Figma-matched Comments menus/thread cards/unread state, durable viewer edit requests with editor review and no-reload promotion, private/public Share settings with anonymous viewer admission and live revocation, grouped email generation, fail-closed permission refresh, migration, and 200-editor/500-participant admission are active. Evidence includes 209/209 focused tests; current 89/89 two-account runs in Chromium, Firefox, Playwright WebKit, and native desktop Safari with duplicate transport sessions for one account collapsed to one visible collaborator, genuine durable offline recovery, view-only peer cursor-chat typing, the live-matched cursor-chat canvas menu/exit lifecycle, Ask-to-edit coverage, the private/public/revoked Share permission lifecycle, and the searchable Share/file-menu Move-file lifecycle from Drafts to a project and back; iOS Simulator plus physical iPhone Safari and Android Chrome gates; physical live Figma cursor chat; 59/59 API/shared-email unit, 27/27 focused API integration, and 62/62 Rust realtime tests; a one-hour 40-client qualification with 575,985/575,985 ACKs; 501-client admission; local rolling migration/replay; dependency interruption recovery; a 16-check logical restore; credentialed HostIran SMTP acceptance plus Gmail observation for comment mention, comment reply, digest, password-reset, and document-invite mail; and a fail-closed RFC 3464 parser/importer ready for a genuine provider-returned DSN. The reset and invite messages match the supplied live Figma templates at measured Gmail geometry. | External two-day/real rolling-deploy soak, real multi-region partition/failover, and replicated production backup/failover/observability/alert/on-call drills remain unqualified. Physical mobile is the sole strict executed-pass category, so the aggregate is 1/9. The five credentialed email delivery flows are proven, but the email category remains blocked until an authenticated provider event or a genuine RFC 3464 DSN supplies the controlled bounce receipt; mailbox observation and the synthetic DSN harness are identified explicitly rather than represented as provider evidence. The local desktop Safari matrix is complete. The current single-host Cloudflare Tunnel failed a 10-editor transport readiness smoke and resets production browser asset streams intermittently; it must be replaced by production-grade external staging ingress before the 48-hour run. Evidence: `trash/collaboration-audit/evidence.md`, `trash/collaboration-audit/completion-audit.json`, `trash/collaboration-audit/full-89-cross-engine-summary.json`, `trash/collaboration-audit/staging-external-smoke-20260722/load-report-tls.json`, `trash/collaboration-audit/email-delivery/mailbox-delivery-evidence-2026-07-19.json`, `trash/collaboration-audit/email-delivery/figma-template-live-check-2026-07-19.json`, `trash/collaboration-audit/email-delivery/rfc3464-dsn-ingestion-local-check-2026-07-19.json`, and `trash/figma-live-inspection/task3-ask-to-edit-live-check.json`. |
| Version history and branching | `Operational` | Server-owned named versions, multi-page historical previews, collaboration-safe all-page restore, durable branches, inherited access, reviewer approval, update, merge, persisted conflict recovery, archive/restore, revision fencing, and idempotent retries pass focused runtime gates. Evidence: `trash/history-parity/live-figma-version-history.png`, `trash/history-parity/local-after-branch-review.png`, `trash/history-parity/evidence.md`. | Add server-version deletion and autosave naming, then qualify large-document previews, already-issued token expiry, multi-user load, chaos, multi-region, and backup recovery behavior. Remaining tracked contract: History still needs secondary-action and production-scale qualification. |
| Dev Mode and handoff | `Substantial` | Inspect/Plugins tabs, read-only enforcement, box-model and selection measurements, assets, ready-for-dev history, and generated CSS, SwiftUI, UIKit, Compose, Android XML, and JSON output are active; 9/9 focused tests pass. | Revision-pinned team handoff, Code Connect-style component mapping, production plugin/codegen integrations, and codebase change awareness remain incomplete. |
| AI and agentic workflows | `Partial` | Send to Figma Make opens a retained workspace with prompt/chat, sandboxed generated preview and code, selected-node SVG/CSS context, and deterministic responsive, interaction, motion, and theme transforms. | It is not model-backed and lacks permissioned transactional canvas writes, design-system-aware planning, revision pinning, review/diff/rollback, attribution, MCP context, and provider evaluation. |
| Files, workspaces, sharing, and administration | `Substantial` | The product has files, projects, tags, stars, trash, sharing, invites, notifications, workspaces, organizations, auth, billing surfaces, and an owner admin console backed by a broad API. All 42 current Node tests plus the admin login/mutation and Parity Ops browser E2Es pass. | Product-grade tenancy, billing, permissions, migration, recovery, and representative non-admin workflows still require validation. |
| Import, export, and thumbnails | `Substantial` | `.fig` decoding now emits the shared schema contract; API imports validate it; revision-pinned canonical JSON/SVG/PNG/PDF, 16:9 auto/custom thumbnails, deterministic bundles, stable persisted thumbnail artifacts, and viewer project/inspector job wiring are active. | Masks, production boolean geometry, advanced gradients, complex mixed/wrapped text, image adjustments, color profiles, fully portable bundle imports, and corpus-wide pixel equivalence remain incomplete. |
| Plugins and extensibility | `Shell` | Workspace plugin registry routes and a sandboxed iframe manifest host exist. | The host is not a Figma-grade editor plugin API: no document API, command model, editor selection integration, permissions runtime, widgets, codegen plugins, or mature marketplace lifecycle. |
| Reliability, architecture, and scale | `Partial` | Viewer rendering passes 178/178 pretests and 725/725 main tests; all 147 focused-editor tests, all 138 expanded-editor tests, all 174 maturity-editor tests, decoder, split flow, admin/Parity Ops, realtime, and focused History backend gates pass. Collaboration additionally passes 501-participant admission, reconnect/drain chaos, a clean one-hour 40-client soak, throttled blackout and shared-image recovery, complete 89-check Chromium/Firefox/Playwright WebKit/native Safari desktop matrices, phone-width Chromium/WebKit qualification, cabled physical iPhone Safari and Android Chrome qualification, two-node durable owner migration, live single-service dependency recovery, and a local logical restore. | The current public staging tunnel still fails the short signed-WSS latency/ACK readiness gate. Full production performance, day-scale/rolling-deploy sessions, real multi-region partitions, and replicated backup/failover/observability remain unqualified. |

## Strongest Product Area

The strongest area is the **design-editor core**:

- native document node creation and mutation
- hierarchy, ordering, grouping, alignment, and distribution
- shape and text editing
- fills, strokes, effects, typography, constraints, and inspector mutation
- Auto Layout including wrapping and grid behavior
- components, instances, variants, properties, and local assets
- variable resolution and binding
- hybrid rendering with meaningful Rust/WASM ownership

The operational center remains `apps/viewer_app/viewer-app.js`. Active helpers under `apps/viewer_app/viewer-app/`, `apps/viewer_app/inspector/`, `apps/viewer_app/data/`, `apps/viewer_app/state/`, and `apps/viewer_app/engine-host/` reduce local complexity but do not yet remove the monolithic orchestration boundary.

## Largest Product Gaps

### 1. Prototyping

The Prototype inspector now authors retained trigger/action records, including Navigate-to, Change-to, Scroll-to, Open link, Open/Swap/Close overlay, typed variables/modes, ordered Conditionals, Motion actions, and the four Figma video action families. Video import and playback own exact MP4/poster/thumbnail resources, live-observed Autoplay/Loop/Sound defaults, media-hit/end triggers, reset, seeking, timed completion overlays, chapter jumps, click/keyboard interactive-component synchronization, matching-layer playhead preservation across Smart Animate frame navigation, nested virtual-instance controls, instance-authored nested state swaps, matching-layer instance overrides through variant swaps, three-frame pointer-drag social navigation, ended-video replay through component-owner replacement, private video-override continuity across music-player variants, same-node runtime continuity through component swaps, transition-aware autoplay/playhead continuity through a timed four-state audio-message chain, three-state Default/Theatre/Full expansion with preserved playback, per-card hover video overrides with virtual text overrides and leave reset, direct-child animated Product-gallery Scroll-to with exact stroke-inset clipping and restart reset, component and frame-level play/pause continuity, deepest-owner vertical overflow through a clipped component instance with exact bounds and restart, and translated swapped-overlay horizontal overflow with coordinate-invariant content bounds and exact terminal clamping. The decoded runtime plays the main pointer, drag, timer, keyboard, navigation, swap-state, scroll-to, nested-overflow, URL, variable, conditional, Motion, media, overlay, back, and transition families. The missing center is arithmetic/composite expression and nested Conditional authoring, imported Figma Motion timeline-definition/keyframe decoding and per-timeline duration, arbitrary noodle-only Scroll-to descendants, deeper multi-level nested-overflow stress coverage, inertia/overscroll, Fixed/Sticky runtime behavior, deeper Smart Animate/interactive-component fidelity, wider media-codec qualification, and production-scale runtime qualification. Evidence includes `trash/figma-live-inspection/prototype-motion-actions-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-actions-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-state-sharing-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-controls-runtime-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-completion-overlay-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-completion-overlay-carousel-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-play-again-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-chapters-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-keyboard-toggle-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-social-drag-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-player-controls-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-music-player-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-audio-message-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-expand-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-thumbnail-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-product-gallery-2026-07-23/README.md`, `trash/figma-live-inspection/prototype-video-frame-interactions-2026-07-23/README.md`, and `trash/figma-live-inspection/prototype-video-landing-page-2026-07-23/README.md`.

### 2. Design-System Distribution

Local components and variable consumption are meaningful. The missing layer is collaborative distribution:

- create and edit variables
- publish and subscribe to libraries
- resolve cross-file identities and updates
- review changes and dependency impact
- govern access and release versions
- keep components, variables, styles, and code mappings synchronized

### 3. Production Export Fidelity

The former synthetic backend path has been replaced by one revision-aware projection: validated converter manifest plus Yjs `nodes`, `pages`, and `meta` state at a pinned durable revision. The viewer's shared `page-1` document update stream is layered before any exact-page stream, while logical page identity remains manifest-owned. `figma-render` produces the shared SVG scene consumed by PNG and PDF; JSON, bundles, page/layer selection, scale, bounds, fonts, images, auto-thumbnails, and custom frame thumbnails use the same source revision and scene digest. The viewer recovers locally persisted records only when the remote Y.Map has no winner, drains its durable realtime outbox before enqueueing canonical jobs, and keeps the browser renderer only as an explicit manifest/local-only fallback.

The remaining gap is fidelity breadth, not a stub architecture. Before calling Gate 5 complete, the canonical corpus must prove masks and boolean geometry, advanced gradient families, complex mixed/wrapped and multilingual text, image crop/adjustments, blend/effect edge cases, color profiles, self-contained bundle re-import, and GPU/editor-to-export pixel equivalence.

### 4. Developer Handoff

Local inspection, measurements, assets, tokens, and multi-target code output now work. A Figma-class handoff product still needs:

- trustworthy measurements and computed properties
- generated code in multiple targets
- reusable codegen/plugin hooks
- design-token and variable output
- component-to-code mapping
- source links and change awareness
- exportable assets tied to the selected revision

### 5. AI and Agentic Workflows

The retained Make workspace can consume selected-node SVG/CSS context and generate deterministic interactive previews, but it does not yet have the model-backed runtime needed for safe agentic design:

- a stable machine-readable design context contract
- scoped read and write permissions
- deterministic prompt-to-command planning
- transactional write-to-canvas operations
- design-system-aware generation and validation
- human review, diff, rollback, and attribution
- model/provider abstraction, evaluation, cost, and abuse controls

Agentic product work should build on the canonical document, command, revision, and permission models. It should not mutate inspector DOM or bypass editor history.

### 6. Reliability at Product Scale

Feature breadth is ahead of product hardening. The current risks are:

- one very large editor orchestrator
- multiple rendering ownership paths
- duplicated browser/realtime/fallback contracts
- focused editor gates are green, but no complete live visual-parity matrix
- no complete live visual-parity matrix
- no proven large-document, hours/day-scale session, real multi-region, or replicated production-recovery release gate

## Current Validation Snapshot

The current audit, refreshed through July 23, 2026, records:

- `npm run test:viewer-render` passed all 178 pretests and all 725 main tests; all 27 text render-owner checks, render continuity, and font embedding checks also passed. The portable snapshot gate additionally passed all 9 converter tests and all 9 focused browser-contract tests for manifest capture, canonical/signed URL rewriting, multipart media transport, and video placement.
- `npm run test:maturity-editor` passed all 174 focused-editor tests, including normal multi-selection transform, exact vector-lasso cursor coverage, and the Simplify, Offset, and contour-aware Split Vector contracts.
- `npm run test:expanded-editor` passed all 138 Dev Mode, Motion, Figmig Make, Copy/Paste as, vector-point, Prototype, layout, toolbar, and editor-settings tests.
- The backend workspace passed `cargo check` with three non-blocking warnings.
- `npm run test:admin` passed all 42 Node tests, the admin login/twelve-view mutation E2E, and the Parity Ops E2E after converter startup was decoupled from optional URL-import dependencies.
- `npm run test:decoder` and `npm run test:split` both completed successfully with the available fixtures.
- `npm run test:realtime` passed all 209 realtime, codec, sync, persistent-reconnect, bounded session-mint, permission-coalescing, offline-cache/service-worker-isolation, durable-outbox, cursor-chat, authoritative cursor-limit, user-deduplicated presence-roster, exact participant-follow UI/lifecycle, spotlight, rich-comment/read-state/menu/card-visibility, event-healing, email-preference, canonical/signed document-asset, touch-gesture, cable-network bridging, Yjs, multi-client, awareness, per-tab authentication, phone owner/editor read-only admission, and record-convergence tests; the full Rust realtime crate passed 62/62, including real shared-provider digest dispatch plus atomic token-owned lease, failed-send retry, successful-send commit, and duplicate-suppression coverage.
- The current two-account collaboration browser E2E passed 89/89 checks in Chromium, Firefox, Playwright WebKit, and native desktop Safari (356/356 aggregate) with zero unexpected browser errors, HTTP failures, or transport retries. It covers two transport-owned sessions for one peer account collapsed to one roster row, one top avatar, one follow target, and one participant-menu target; live cursor chat; view-only peer typing beside Ask-to-edit; the exact blank-canvas cursor-chat menu and its canvas-click/tool-switch/menu-open exits; cursor limits; exact remote-selection projection; nested `Y.Text` convergence; rich comment/reaction/thread lifecycles; genuine durable offline reload/Yjs recovery; direct/workspace/group authorization; the complete Figma-style Ask-to-edit lifecycle; owner-private, public-view, anonymous-viewer, viewer-gated, and revoked-link Share states; and Move file through both the Share banner and file menu, including search/empty state, project persistence, and return to Drafts. Firefox exposed and the implementation fixed an identical-background-refresh race that could detach an existing Approve/Deny row; all four engines pass with the stable row lifecycle. The strengthened Chromium path also passed under 60–300 ms latency, 1,500/750 Kbps throttling, and complete offline/100%-loss windows. Evidence: `trash/collaboration-audit/full-89-cross-engine-summary.json`.
- View-only users can request edit access. Verify approval and revocation with two separate accounts before a team rollout.
- Firefox's earlier offline-reload miss was an HTTP-cache false positive: the document opened from an ordinary cached authenticated GET, so the explicit IndexedDB restore path was bypassed. Document and current-user bootstrap metadata now use `cache: 'no-store'`, removing stale permission metadata and forcing a real blackout through durable recovery. The offline cache contract passes 5/5 and the full four-engine 89-check matrix is green. Evidence: `trash/figma-live-inspection/task3-firefox-offline-cache-fix.json`.
- Direct document-ACL changes now enqueue typed `access_changed`/`access_removed` events in the source PostgreSQL transaction, removing the generic-versus-precise NATS ordering race found by the strengthened browser lifecycle. The outbox integration suite passes 5/5, the focused API flow passes 27/27, and the post-migration desktop matrix remains 219/219.
- The full native desktop Safari matrix now proves the same 89-check lifecycle as the Playwright engines, including duplicate-session roster collapse, cursor chat and its canvas-menu exits, view-only peer typing, Yjs/Y.Text convergence, remote selection geometry, comments/reactions, offline cached reload and replay, the complete view-only toolbar, exact Ask-to-edit rest/focus/pending paint and approval, private/public/revoked Share permissions, both Move-file entry points, stale-token fencing, and total-access cleanup. It remains separate from physical iOS coverage. Evidence: `trash/collaboration-audit/local-permission-safari-20260722/result.json`.
- The phone-width collaboration gate passed 10/10 in Chromium with native CDP touch dispatch and 10/10 in Playwright WebKit with synthetic touch pointers, covering view-only enforcement, presence/live edits, pan, pinch, long-press comments, reconnect catch-up, and portrait/landscape containment. This is browser emulation, not physical-device qualification; the separate native Safari proof is desktop-only.
- A real iPhone 17 Pro Simulator SafariDriver run passed 11/11 recorded checks: the owner kept role identity while becoming phone view-only, desktop chrome stayed hidden across the 402 px viewport, two accounts exchanged presence and peer create/update/delete mutations, a native W3C finger panned the canvas, a selected 24 px layer reloaded with zero scale/pan drift, and peer deletion cleaned selection plus the hash. SafariDriver serialized two W3C touch sources, so pinch used an explicit in-page WebKit fallback and is not claimed as native multi-touch.
- A cabled physical iPhone Safari run and a cabled physical Android Chrome run each passed 8/8 recorded checks: correct phone view-only shell, mutual presence, peer create/update/delete convergence, native touch pan, disconnect/reconnect, and missed-update catch-up. Temporary fixtures were purged and evidence stores SHA-256 device fingerprints rather than raw identifiers. These two results close the physical-mobile qualification category; the separate desktop Safari matrix is also complete.
- Credentialed HostIran password-reset and document-invite sends both returned SMTP 250, persisted privacy-safe provider-acceptance rows, and arrived in the requested Gmail account. Live measurement against the supplied Figma messages found exact template geometry for the reset 650/550 px composition and the invite 544 px card/460 px CTA. The receipt ledger now stores explicit delivery/bounce signal provenance and enforces terminal, idempotent outcome transitions; mailbox observation cannot be mislabeled as a provider webhook, and bounce requires a provider event or RFC 3464 DSN. A maintained-MIME, fail-closed RFC 3464 parser and operator importer now validate the report structure, retain only domains/action/status/timestamps, correlate exactly one failed outcome with the durable acceptance, hash the raw artifact, and persist `bounce_signal=rfc3464_dsn`; the synthetic fixture is explicitly local harness evidence only. This extends the already passing comment-mention/reply/digest email category without claiming a provider-native delivered or bounce event. Evidence: `trash/collaboration-audit/email-delivery/figma-template-live-check-2026-07-19.json` and `trash/collaboration-audit/email-delivery/rfc3464-dsn-ingestion-local-check-2026-07-19.json`.
- Collaboration load gates passed at 205 clients (200 edit, 5 live view) and 501 clients (200 edit, 300 live view, 1 static), with zero dropped frames, zero ACK timeouts, and zero writes from downgraded sessions; the clean one-hour 40-client qualification ACKed all 575,985 updates with a 43.47 ms maximum RTT, and the 20-client graceful-drain gate delivered MIGRATE to every client within 12–13 ms.
- The integrated two-node gate ACKed a pre-drain write, observed MIGRATE in 1 ms, re-routed and cold-loaded the replacement in 10 ms, ACKed a post-migration write, and recovered the exact combined state on a fresh connection.
- The migration-aware rolling runner additionally survived a real two-process SIGTERM drain with 801/801 edit ACKs, two client migrations/reconnects/full-state replay ACKs, zero drops/timeouts, 13.36 ms reconnect p95, and 5.10 ms replay p95. This is a local orchestration proof; external fleet rollout remains unqualified.
- The dependency-recovery gate stopped PostgreSQL, Redis, NATS, and MinIO independently while liveness stayed up and strict readiness tracked failure/recovery; its live phase proved PostgreSQL outbox replay to a cold peer, Redis/S3 owned-room continuity, NATS comment-event healing in 6.3 seconds, and shared-canvas-image repaint from a preserved canonical binding with a refreshed signature.
- The History/branching gate passed 33 viewer contracts, 6 version tests, 2 branching tests, 8 ops tests, realtime compilation, Rust formatting, syntax, and diff checks.

The checked-in matrix is therefore **8 passing, 1 failing, and 0 blocked**. The single failure is retained because the exact Figma cursor evidence asset is not available locally and must not be fabricated.

The Product Health page now replaces these recorded results with automatic
sidecar evidence when the local service is available. The checked-in snapshot
remains the offline fallback.

## Evidence Anchors

Use these anchors to revalidate the highest-value claims:

| Claim | Active source |
| --- | --- |
| Native node creation | `apps/viewer_app/viewer-app.js`, `createNativeDocumentNodeFromDraft` |
| Single-node resize, multi-selection Scale, and remaining transform gap | `apps/viewer_app/viewer-app.js`, `scaleToolSelectionTarget`, `startNodeResize`, `startNodeRotate` |
| Node movement | `apps/viewer_app/viewer-app.js`, `moveNodeRecord` |
| Boolean groups | `apps/viewer_app/viewer-app.js`, `createBooleanOperationSelection` |
| Flatten and outline | `apps/viewer_app/viewer-app.js`, `flattenNodeSelection`, `outlineStrokeNodeSelection` |
| Advanced vector tools | `apps/viewer_app/viewer-app/native-pen-contract.test.mjs`; `apps/viewer_app/viewer-app/vector-width-utils.js` |
| Image asset placement | `apps/viewer_app/viewer-app/image-upload-controller.js` |
| Auto Layout and grid | `apps/viewer_app/viewer-app.js`, `enableAutoLayoutNode`; `apps/viewer_app/viewer-app/auto-layout-reflow-utils.js` |
| Prototype and Motion runtime | `apps/viewer_app/viewer-app.js`, `renderPrototypePanel`; `apps/viewer_app/viewer-app/motion-timeline-controller.js` |
| Variables manager and creation gap | `apps/viewer_app/viewer-app.js`, `openVariablesManager`; actions containing `Creating variables is not available` |
| Components and instances | `apps/viewer_app/viewer-app.js`, `createComponentSelectionCommand`, `createInstanceSelectionCommand` |
| Remote-library gap | `apps/viewer_app/viewer-app.js`, assets setting action handler |
| Branching gap | `apps/viewer_app/viewer-app.js`, project menu action handler |
| Dev Mode inspection and remaining integration gap | `apps/viewer_app/viewer-app/dev-mode-inspector.js`; `apps/viewer_app/viewer-app/dev-mode-measurement.js` |
| Retained Figma Make workspace | `apps/viewer_app/viewer-app/make-workspace-controller.js` |
| Realtime browser wiring | `apps/viewer_app/viewer-loader.js`, `wireRealtimePresence` |
| Version history | `backend/crates/figma-api/src/app.rs`, document version routes |
| Stub backend exports | `backend/crates/figma-converter/src/export.rs`, `render_stub_*` |
| Plugin runtime boundary | `apps/plugin_app/index.html`; `backend/crates/figma-api/src/plugins.rs` |
| Active viewer ownership | `apps/viewer_app/active-module-graph.test.mjs`; `docs/architecture/source-map.md` |

## Reassessment Rule

Update this document only after:

1. tracing the active owner
2. proving the end-to-end path
3. distinguishing local behavior from remote/team behavior
4. recording focused validation
5. updating the status and the missing parity contract together

Do not improve a status because more controls were cloned visually.

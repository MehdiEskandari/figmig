---
id: backlog-figma-design-parity-roadmap
type: roadmap
surface: Figma Design product parity
owners:
  - apps
  - backend
tags:
  - roadmap
  - figma
  - parity
  - product
status: active
last_verified: 2026-07-15
---

# Figma Design Parity Roadmap

This roadmap orders work by product leverage, not by how visible a feature is. The goal is to turn the current broad Figma-like editor into a reliable design platform without accumulating more disconnected UI shells.

Read `docs/reference/product-maturity.md` before using this roadmap.

## Strategy

The shortest credible path is:

1. make the current product testable and trustworthy
2. establish one canonical editable document and collaboration contract
3. finish the missing product pillars that block real team adoption
4. prove fidelity, performance, and reliability at scale
5. expand ecosystem and advanced parity only after the foundations hold

Do not prioritize another broad chrome-cloning pass ahead of these gates unless it fixes a concrete workflow blocker.

## Gate 0: Restore a Trustworthy Baseline

**Outcome:** every later parity claim starts from a green, reproducible baseline.

Required work:

- make root test fixtures explicit and either restore `airbnb.fig` or remove the implicit dependency
- convert realtime tests to the active module format or isolate them in a CommonJS package
- run backend checks with a documented local dependency profile
- classify Rust warnings and remove or explicitly accept them
- add a docs path/link checker
- record a small canonical fixture set for rendering, editing, components, variables, and collaboration

Exit evidence:

- `npm test` passes from a documented clean checkout
- focused backend checks pass
- fixture requirements are versioned and discoverable
- failures identify the owning layer instead of cascading through the whole suite

## Gate 1: Canonical Document and Realtime Model

**Outcome:** local edits, persisted edits, remote edits, undo/redo, version restore, and exports all refer to one coherent document model.

Required work:

- document the browser Yjs adapter schema and mutation ownership
- eliminate ambiguous local-only versus persisted document mutations
- define transaction boundaries for inspector edits, drags, hierarchy changes, and multi-selection
- prove ordering, parentage, IDs, variables, component links, and asset references survive round trips
- make version restore notify or safely reconnect active peers
- add multi-client edit conflict scenarios for geometry, text, hierarchy, component properties, and variables
- prove reconnect, duplicate delivery, delayed delivery, and offline recovery behavior

Exit evidence:

- two or more clients converge after mixed edit sequences
- undo/redo has defined local and collaborative semantics
- saved/reopened documents reproduce the same editable state
- version restore cannot leave connected clients silently on divergent heads

## Gate 2: Rendering and Editing Qualification

**Outcome:** the existing editor core becomes dependable enough to build the rest of the product on top of it.

Required work:

- complete normal Move-tool multi-selection resize and rotation while preserving the tested dedicated Scale path
- prove image asset save-and-reopen behavior and add video placement
- close advanced vector gaps: join, heal, split, simplify, offset, and robust boolean flattening
- consolidate render ownership for text, images, masks, effects, and transient edit previews
- define exact GPU/fallback equivalence expectations
- build a representative visual corpus across fonts, scripts, gradients, blend modes, masks, clips, shadows, blur, strokes, images, and nested Auto Layout
- qualify large pages, deep trees, long sessions, zoom extremes, and resource cleanup

Exit evidence:

- representative files pass same-state live Figma visual audits
- GPU and fallback paths do not visibly diverge beyond documented tolerances
- editor operations preserve document geometry and hierarchy
- performance budgets exist for load, pan/zoom, selection, drag, text edit, and inspector mutation

## Gate 3: Real Prototyping

**Outcome:** Prototype mode creates and runs interactive product flows rather than rendering a settings shell.

Required work:

- define persisted prototype connection records
- implement triggers, actions, destinations, back/navigation history, and scrolling behavior
- add transitions, easing, duration, overlays, and overlay positioning
- add interactive component behavior
- implement variables, conditions, and stateful actions
- build Smart Animate-compatible layer matching and interpolation
- create a dedicated prototype runtime with deterministic preview/share behavior
- add inspector creation/editing, canvas connection handles, flow starts, and broken-link diagnostics

Exit evidence:

- prototype graphs survive save, reload, collaboration, duplication, and version restore
- shared prototype links run the same revision the editor authored
- interaction and animation behavior is covered by deterministic tests and live parity evidence

## Gate 4: Writable Design Systems and Libraries

**Outcome:** teams can author, publish, consume, and update reusable systems across files.

Required work:

- create, rename, delete, and reorder variable collections, modes, and variables
- support aliases, type constraints, scopes, descriptions, and code syntax
- implement style creation and lifecycle operations
- define stable cross-file identities for components, styles, and variables
- publish library versions and dependency manifests
- subscribe files to libraries and resolve updates
- show reviewable change sets, conflicts, missing assets, and migration impact
- add permissions, audit history, and organization governance
- connect component-to-code metadata for later Dev Mode use

Exit evidence:

- a library producer and consumer file update safely across users and workspaces
- detached, missing, renamed, aliased, and conflicting resources have explicit recovery paths
- updates are revisioned, permission-checked, and observable

## Gate 5: Production Export and Developer Handoff

**Outcome:** assets and implementation guidance are trustworthy outputs of a specific document revision.

Required work:

- keep the completed canonical foundation—revision-pinned manifest + Yjs projection, shared SVG/PNG/PDF/JSON output, deterministic bundles, and auto/custom thumbnails—covered by focused integration tests
- finish masks, production boolean geometry, advanced gradients, complex text, image adjustments, color profiles, and every remaining export setting
- qualify revision-aware exports against the same representative visual corpus as the editor preview
- implement measurements, spacing, typography, paints, effects, variables, and asset inspection
- add copy-as-code and codegen adapters
- support component-to-code mappings comparable to Code Connect
- expose stable plugin/codegen extension points
- add source links, ready-for-dev workflows, change tracking, and completion lifecycle

Exit evidence:

- server exports match editor visuals for the canonical corpus
- developers can select a layer and obtain repeatable assets, measurements, tokens, and code output
- handoff output identifies the source revision and design-system dependency version

## Gate 6: Agentic Design and Engineering Bridge

**Outcome:** agents can inspect, reason about, and safely modify designs through the same canonical contracts as human editor actions.

Required work:

- define a versioned structured design-context API for nodes, variables, components, prototypes, assets, selection, and revisions
- expose scoped read operations for external coding agents and internal design assistants
- implement transactional write-to-canvas commands instead of direct record or DOM mutation
- route agent writes through permissions, validation, history, collaboration, and render invalidation
- provide dry-run plans, structural/visual diffs, human approval, cancellation, rollback, and attribution
- add design-system-aware generation, bulk text/image edits, and rule-based design checks
- connect code context and design context without leaking tenant data or secrets
- build evaluations for edit correctness, visual fidelity, design-system compliance, reversibility, latency, cost, and abuse resistance

Exit evidence:

- the same agent command produces a deterministic reviewed transaction against a pinned revision
- every write is permission-checked, collaborative, undoable, attributable, and recoverable
- agents can read and write through documented contracts without depending on inspector markup
- evaluation fixtures catch structural, visual, and design-system regressions

## Gate 7: Branching, Review, and Release Workflows

**Outcome:** teams can isolate work, review it, merge it, and recover safely.

Required work:

- create branches from explicit source revisions
- track lineage and changed document entities
- compute reviewable structural and visual diffs
- merge non-conflicting changes automatically
- provide conflict resolution for text, hierarchy, geometry, variables, components, and prototype graphs
- integrate comments, approvals, permissions, version history, and audit logs
- define rollback and failed-merge recovery

Exit evidence:

- concurrent branch edits can be reviewed and merged without silent data loss
- conflicts are explicit, attributable, and recoverable
- history preserves the pre-merge and merged states

## Gate 8: Ecosystem and Platform Hardening

**Outcome:** the product supports third-party extension and production operation without exposing the document or tenant boundary.

Required work:

- define a versioned editor plugin API
- expose selection, document read/write, UI, storage, network, export, and command capabilities through permissions
- add lifecycle, cancellation, resource, and abuse controls
- support codegen plugins and, if desired, widgets as separate capability families
- add signing, review, installation policy, versioning, and update behavior
- qualify auth, tenancy, sharing, billing, backups, migrations, observability, incident recovery, and data export
- run load/chaos programs for API, realtime, storage, jobs, and many-user documents

Exit evidence:

- untrusted extensions cannot escape declared permissions
- platform operations have SLOs, dashboards, backup/restore drills, and migration rollback
- representative production load stays inside defined latency and error budgets

## Architecture Work That Must Accompany the Gates

Feature work alone will not close the distance. During the gates:

- split `apps/viewer_app/viewer-app.js` by state ownership and transaction boundaries, not arbitrary line count
- preserve `apps/viewer_app/active-module-graph.test.mjs` as the authority while retiring stale trees
- move canonical document operations behind focused command/model modules
- make render snapshots generated from one document projection
- keep mock and WASM contracts behaviorally aligned
- generate route, protocol, job, and environment references where possible
- convert shared-global browser apps toward explicit modules without breaking load order

Avoid a rewrite that pauses product validation. Extract one proven ownership boundary at a time.

## What Not to Do

- Do not count visual chrome as feature completion.
- Do not add another implementation path for the same document mutation.
- Do not build library UI before cross-file identities and version contracts exist.
- Do not build branching before canonical revisions and mergeable entity identities exist.
- Do not build codegen against inspector markup instead of the document model.
- Do not replace the renderer without a fixed visual corpus and equivalence gates.
- Do not claim Figma parity from one file, one frame, or one screenshot.

## Recommended Near-Term Sequence

For the next major engineering cycle:

1. Gate 0: green test baseline
2. Gate 1: canonical document/realtime contract
3. Gate 2: multi-transform, media placement, vector completion, visual corpus
4. Gate 3: prototype graph and runtime
5. Gate 4: writable variables and remote libraries
6. Gate 5: real server exports and Dev Mode/codegen
7. Gate 6: structured agent read/write contracts and evaluations

Branching and ecosystem work should start only after the underlying revision, identity, permission, and transaction contracts are stable.

---
id: figmig-prototype-coverage-v1
type: parity-coverage
surface: Figma Design Prototype
owners:
  - apps/viewer_app
  - parse_canvas.cjs
status: active
version: 1.0.0
official_sources_checked: 2026-07-28
---

# Figma Prototype coverage matrix v1.0.0

This directory is the versioned source of truth for Figmig's Figma Design
Prototype coverage. It inventories stable capabilities documented by the
official Figma Help Center and maps each capability across:

- decoder and import
- Prototype inspector authoring
- canvas wires and chrome
- runtime and playback
- persistence and reload
- fixtures and live evidence
- focused tests
- explicit overall status and priority

It does **not** infer full Prototype parity from one document or from source
code alone. A capability is `verified` only after a matching live Figma state,
local-before evidence, local-after evidence, and focused validation exist.

## Files

- `sources.json` records the official Help Center source set and plan gates.
- `matrix.tsv` is the atomic capability ledger.
- `priorities.md` records the evidence-driven work queue.
- `scripts/check_prototype_coverage_matrix.mjs` validates the ledger contract.

## Status vocabulary

Lane statuses:

- `verified`: matched live Figma/local evidence plus a focused test.
- `implemented-tested`: focused source/unit/E2E coverage exists, but the exact
  official behavior has not completed a matched live comparison.
- `implemented-unverified`: an owner exists, but evidence is incomplete.
- `partial`: only part of the documented behavior exists.
- `unsupported`: the lane is known to be absent.
- `blocked`: verification requires an unavailable plan, platform, or external
  state.
- `not-applicable`: the capability does not use that lane.

Overall statuses:

- `verified`: every applicable lane is live-evidence verified.
- `partial`: meaningful implementation exists but at least one applicable lane
  is incomplete or unverified.
- `unverified`: no adequate official-state comparison exists yet.
- `unsupported`: the capability is known to be absent end to end.
- `blocked`: the current environment cannot reach the required official state.

## Plan tags

- `all`: documented on every Figma plan.
- `paid`: paid-plan capability, shown as Upgrade-gated on Starter.
- `paid-video`: video authoring requires Education, Professional,
  Organization, or Enterprise; existing video can still be edited on Starter.
- `paid-prototype-link`: prototype-only links require a paid plan.
- `enterprise`: Enterprise-specific sharing/security behavior.
- `platform-mobile`: official mobile app or mobile-browser behavior.

Plan gating is product metadata, not a reason to omit a row. A plan-gated row
remains part of the parity program and is tested with an authorized fixture or
account when available.

## Verification rule

Every completed behavior batch follows:

1. lock the exact Figma page, selection, mode, zoom, and nested state;
2. save live DOM/SVG/geometry/behavior evidence;
3. save the equivalent local-before state;
4. trace the smallest decoder, inspector, canvas, runtime, or persistence owner;
5. patch only that owner;
6. repeat the identical local state and save local-after evidence;
7. run focused tests and update `matrix.tsv` plus `priorities.md`.

Run the ledger check with:

```sh
node scripts/check_prototype_coverage_matrix.mjs
```

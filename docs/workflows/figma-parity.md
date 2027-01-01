---
id: workflow-figma-parity
type: workflow
surface: Live Figma parity
owners:
  - apps
tags:
  - figma
  - parity
  - cdp
status: active
last_verified: 2026-07-14
---

# Figma Parity Workflow

## Rule

For a claim that something matches Figma, live Figma is the behavioral and visual reference. Local code, old screenshots, and remembered metrics are only hypotheses.

## Scope Contract

Before probing, define:

- exact surface and nested states
- live Figma file/page/node
- local route/document/node
- whether the task covers visuals, behavior, data mutation, or all three
- explicit non-goals

When Parity Ops is available, create or select the matching managed task before
implementation. Define acceptance, owner paths, validation commands, and todos
there so progress is derived from observable work rather than chat narration.

## Live-First Loop

1. Keep one reusable logged-in Figma tab.
2. Open the matching local surface.
3. Put both in the same state.
4. Inspect the actually painted node, not only its semantic ancestor.
5. Capture geometry, computed style, typography, SVG/assets, cursor, and event behavior.
6. Identify the local active owner.
7. Patch the smallest mismatch.
8. Repeat the identical state and measurements locally.
9. Continue through nested and reset states.

## Required State Coverage

As applicable:

- rest
- hover
- pressed
- selected
- focused
- open
- editing
- dragging
- disabled
- close/reopen
- deselect/reselect
- reload persistence

Nested popovers, menus, dialogs, and inline editors are part of the surface unless the task explicitly excludes them.

## Visual Measurements

Capture:

- bounding boxes and offsets
- padding, gap, margin, overflow owner
- font family, size, weight, line height, letter spacing
- foreground/background, border, radius, shadow
- icon/SVG viewBox, path, fill, stroke, rendered box
- clipping, z-index, portal/positioning behavior
- viewport-width and ruler-on/ruler-off variants when relevant

If screenshot and shallow DOM inspection disagree, keep probing until a painted node explains the screenshot.

## Behavior Measurements

Capture:

- hit target and cursor
- pointerdown/move/up/click order
- keyboard shortcuts and browser-default prevention
- focus ownership
- open/close trigger
- state mutation payload
- undo/redo boundary
- realtime preview versus committed state
- reset lifecycle

## Viewer Rendering Parity

Before a canvas patch, identify:

- decoded/source data correctness
- document record correctness
- world/local geometry correctness
- render owner
- cache/invalidation owner
- GPU versus fallback difference

A visual workaround is not a valid fix when the decoder or document model is wrong.

## Evidence

Save task evidence under:

```text
trash/figma-live-inspection/<task>/
```

Use stable descriptive names. Keep secrets and personal data out of artifacts.
Record the resulting paths as `live_reference`, `local_before`, `local_after`,
or owner-path evidence in Parity Ops while the work is active.

## Completion Gate

Do not state exact parity unless:

- live and local states match
- touched nested states were checked
- same-state local evidence was captured after the final patch
- relevant syntax/tests pass
- no unrelated surface was changed to hide the mismatch

If the live reference is unavailable, state that parity is unverified and limit work to code-grounded correctness.

For a managed task, also require the Parity Ops completion gate. Do not set the
parity or evidence gap to zero merely because implementation and unit tests are
complete.

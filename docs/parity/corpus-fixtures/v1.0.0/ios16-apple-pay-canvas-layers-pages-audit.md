# iOS 16 Apple Pay Canvas, Layers, and Pages audit

Audit date: `2026-07-28`

Fixture: `ios16-ui-kit`

Page: `1002:6666` (`📱 Templates`)

Root: `74:2920` (`Apple Pay`)

## Scope

This is an independent manifest-first audit of Canvas selection/chrome, the
nested Layers hierarchy, and page switching. It intentionally excludes active
Inspector Selection Colors, Prototype `STATE-006`, Styles descriptions,
Variables modes, and realtime structural-mutation work.

## Manifest and source result

The decoded root is a `2058 × 2856` vertical Auto Layout frame with five direct
children. Decoder record order is not visual order, but the authored
`parentPosition` values produce:

1. `140:5524` — `Header + Icon`
2. `126:5826` — `_Component Type`
3. `126:6635` — `Helper(s)`
4. `74:2922` — `_Component Type`
5. `74:2923` — `ApplePay`

`createNodeOrderUtils` sorts those raw Figma position keys before
`layerTreeDisplayOrderForParent` preserves the structural flow order for Auto
Layout. The suspected nested Layers ordering drift is therefore not a product
defect and no UI or rendering code was changed.

The exact fixture invariant is pinned by
`apps/viewer_app/viewer-app/ios16-apple-pay-layer-order.fixture.test.mjs`.

## Live gate

The only bounded browser attempt navigated to the exact Figma and local URLs,
but the navigation command timed out. Per the lane contract it was not retried.
Canvas paint, selection chrome, Layers row geometry/visibility, and page-switch
lifecycle remain explicitly **unverified**, not passed.

Evidence:
`trash/figma-live-inspection/ios16-ui-kit-2026-07-28/apple-pay-74-2920-canvas-layers-pages-evidence.json`

## Validation

- Focused Canvas/Layers/Pages contracts: `74/74` passed.
- Viewer-render pretest: `195/195` passed.
- Viewer-render suite: `785/787` passed. The two failures are in existing,
  unrelated dirty-work contracts for Position More stable-flyout ownership and
  native text auto-width calibration; neither file is touched by this batch.

## Status

- Manifest/root inventory: verified
- Nested direct-child order contract: source-verified
- Product fix: none; no evidence-backed mismatch was available
- Live Figma/local Canvas comparison: unverified
- Live nested Layers comparison: unverified
- Live page switching: unverified

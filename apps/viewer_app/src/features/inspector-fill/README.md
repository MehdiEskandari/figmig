# Inspector Fill owner and host

This is unmounted preparation. The current native Fill renderer and delegated
handlers still run. No central bridge, Inspector island or package registration
was changed by this batch. The prepared Atomic section/rows remain the only
presentation components; `host.tsx` composes them with the canonical Zustand
store and the separate autocomplete molecule.

## Integration contract

`createInspectorFillStore()` returns a StoreApi. Connect exactly one
`InspectorFillEngine` (`engine-types.ts`) and publish after native selection,
route, record, permission or shared-picker changes. Capture is cold when Fill is
unavailable. The native section lease owns the complete original selected
entries and slot identities; it must include page/actor ABA and accept its own
acknowledged record replacements. Do not implement `isCurrent` by comparing a
revision which increments on every owned preview.

`InspectorFillHost({store,ports,portal?})` mounts inside a persistent Inspector
island. Its default autocomplete/cursor portal is document.body. The island
must be parked before a native Inspector body replacement. Host disposal cancels
only its UI edit id/pointer session; engine disconnect/release belongs to the
native bootstrap. Player and unavailable routes must never acquire a Fill lease.

Native ports:

- `capture/isCurrent/read/release` supply one section lease and detached scalar
  `InspectorFillSnapshot`. The existing projector owns row capabilities and Fill
  reverse display order; Stroke forward order is not reversed here. Shared Paint
  Editor active/open state comes from its canonical owner in the native read
  adapter, not another mutable Fill flag.
- `begin/preview/step/finish` capture one exact target/slot and return scalar
  draft/validation/completion values. Session tokens remain private to the store.
  Native parsing, paint/style detachment, preview records, history, persistence,
  realtime and rollback remain native. `step` must use the current field draft,
  not the unrounded stored opacity; native row arrows parse expressions and use
  Shift 10 / ordinary and Alt 1.
- HEX preview normalizes and validates but does not write before Enter/blur.
  HEX Escape cancels; inline opacity Escape commits its current valid value.
  IME does not preview; cancelled composition releases without a mutation.
  Invalid terminal input restores the captured display value.
- Scrub preview receives a precise 0..1 opacity scalar (never a percent draft).
  UI pointer math reuses native velocity tiers/modifiers, .004 base step, 3px
  activation and no transform /2 divisor. The native owner is captured before
  movement; pointer cancel/lock-loss restores only an acknowledged preview.
- `execute` receives discrete typed intents and raw source indices. It returns
  boolean or `{accepted,pickerToken?}`. Add/replace must preserve the native
  distinction: append adds the native default SOLID; mixed replacement replaces
  all captured stacks, then opens new index0 only after accepted installation.
  The pure planner returns an open-picker hint; only the native executor can
  generate `pickerToken`. Remove-style clears the entire consumed stack and its
  style reference, matching the current native UI.
- `autocomplete` returns the formatted raw option plus compatible COLOR
  variables with resolved scalar labels/colors. It must preserve exact native
  type/scope/availability/mode/alias policy. Hex input does not filter away
  variables. Binding is revalidated against a fresh catalog before execute.
- `capturePicker` returns a single-use opaque native capture of the exact
  section source and paint slot; it cannot wrap a later current-selection lookup.
  `ports.openPaintEditor(token, anchor, operation)` consumes it with the actual
  trigger kept privately in the DOM controller. `releasePicker` always runs in
  finally and must be idempotent after consumption. Rejected commands, retired
  scope and a failed opener discard the capture without another selection read.

The Help-owned record-paint adapter's `captureEntrance` and captured target
`captureToken` are the intended bridge. A Fill section capture/read wrapper and
native inline parser/catalog bindings are still required; this feature must not
call Draw's current-target opener for node paints.

## DOM ownership

Every callback closes over its rendered section token. Fields additionally use
a monotonically unique UI edit id, so delayed blur, stale row input and an old
controller cleanup cannot act on a newer edit. Pointer capture, optional lock,
window/document listeners, queued blur/focus, actual anchor elements and popup
measurements remain private resources. Reorder drag/drop computes display
placement, translates to source index, and calls one native command. Escape,
pointercancel and unmount cancel; keyboard reorder restores the moved grabber
only while the exact owner remains current.

Existing DOM classes are retained. New owned datasets are
`data-inspector-fill-*`; no retired native dispatch attributes are emitted.
Autocomplete is an explicit pointer-enabled portal; input focus stays in the
combobox during arrows. Cursor and speed toast match the native scrub carrier.
Styles still need the already-recorded three HEX and visibility/remove selector
retargets at central cutover. The global native delegates must exclude the new
host before mounting to prevent duplicate dispatch.

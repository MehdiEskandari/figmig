# Inspector Layout

## Ownership

`store.ts` owns transient drafts, the open menu path, pending min/max rows, paired-padding preference, Grid panel route, grid-picker preview, track selection/reorder metadata, variable search/filter and focus tickets. `types.ts` contains scalar DTOs and explicit intent descriptors only. Native document/local records, selection, layout solving, variable resolution, history, persistence and realtime remain authoritative behind `LayoutEngine`.

`inspector-layout-presentation.js` projects the actual native route, native capabilities, numeric/bound values, track IDs and eligible variable catalog. It is cold when the section is unavailable. It uses the existing variable, Grid track, selection-spacing, native-line and Auto Layout capability modules. `copyLayoutSnapshot` and intent copying explicitly strip extra data before any value enters Zustand.

`InspectorLayoutSection` has a permanent React island. The native Inspector must place/park the same host across normal section reconciliation and the Grid settings subpanel. It must not compare React descendants using native `outerHTML` or rebuild the host on numeric previews. The organism reuses the existing audited Position pointer-lock lease; it does not reuse Position selection or transaction state. A later shared-resource extraction can rename that lease without duplicating it.

## Adapter ports

`createInspectorLayoutReactAdapter` takes these explicit callbacks:

- `getContext()` → `{scopeKey,pageId,selectionKey,available,editable}`. The selection key includes native source generations and monotonic retirement epochs; an acknowledged own preview retains its current operation. No deep document scan belongs here.
- `read(ui)` → `LayoutSnapshot`; `menu(descriptor)` → readonly `LayoutMenuRow[]`; `variables(property,query,filter)` → `LayoutVariableCatalog`.
- `format(target,value)`, `begin(target,kind,context)`, `preview(token,value,context)`, `finish(token,phase,context)`, `execute(command,context)`.
- `uiChanged(ui,context)` only for necessary Grid panel routing/guide side effects; `hover(target|null,context)` for actual native hover-owned padding/gap guides.
- `editorUi.connectInspectorLayout(engine)`, `publishInspectorLayout()`, `readInspectorLayoutUi()`, `changeInspectorLayoutUi(change)`, `cancelInspectorLayoutInteractions()`, `disconnectInspectorLayout()`.

The adapter supplies numeric expression parsing, including a trailing `fr` for fill tracks. It exposes `publish`, `readUi`, `changeUi`, `cancelInteractions`, and `dispose`. Native `readUi` ingresses remain cheap and receive a frozen detached UI value.

Native numeric callbacks must preflight and capture the complete affected record set (selected roots, resized descendants, fitted ancestors, Grid child placement, local/document mixed roots). All writes must be acknowledged before any reentrant publication. A false/throwing terminal commit must roll back only a still-owned preview. Do not replay old DOM events or construct fake numeric DOM targets.

All discrete command descriptors are listed in `types.ts`. The native executor must recheck captured source capability and stable track IDs at execution. Track indices are presentation data and may never redirect a command after external reorder. Variables and New variable delegate to the existing native binding/creation owners.

## Preserved input contracts

- Compact dimension sizing controls use transient editors; ordinary scalar controls remain persistent.
- Text-input Escape commits min/max, paired/individual padding, main/counter spacing and Grid spans, matching their actual native handlers. Width/height and the Grid gap aliases cancel. Pointer-scrub Escape is an independent cancellation path.
- Blank pending min/max rows and Set current are draft-only. Bound constraints retain a blank numeric entry for explicit detach. Constraint arrows enforce the native `0.01` minimum; direct numeric input remains validated by the native writer.
- Grid picker drafts support 1–100 columns/rows and Auto rows. The 12×8 cells only provide the bounded preview. Hover never changes native records.
- Grid Fill presets pass through the same captured numeric transaction as free input. Mode switches/add/remove/reorder stay native commands.

## Leaf resource contracts

Every menu opening and pointer gesture has its own sequence. Variable-picker dragging rejects a closed/reopened or replaced picker, including same-scope replacement, and releases only its own pointer capture. Scrub subscriptions release listeners/capture/lock immediately when the store retires; a pending lock acquired after retirement is released by the existing shared lease. Fixed dimensions use the native three-pixel activation threshold without pointer lock or a speed toast. Other native numeric fields keep weighted speed and modifier semantics. Locked mouse movement has one input path. Escape and window blur cancel; Grid grabbing cursor is an owned temporary body class.

Settings parent Tab order is Strokes → Canvas stacking → checked enabled baseline → Close. While its child popup is open, the parent cycles only its two triggers. Child Shift+Tab returns to its trigger without closing; forward Tab closes only the child and advances to the next parent control. All four baseline arrows dispatch one native command and use the scoped focus ticket.

`showDimensionLabel` is explicit scalar metadata. `scrubValue` is the native primary numeric start for Mixed text fields; `value` remains null so display and accessibility do not pretend the selection shares a value. Shared numeric text editors retain the native rounded entry, while Mixed children retain authored fractional entry. Menu viewport geometry is measured only on a new menu generation, never on highlight, text draft or pointer updates, and no closed-menu measurement is performed.

## Native UI change ingress

`changeInspectorLayoutUi({paddingIndependent?: boolean, panel?: 'section' | 'grid'})` delegates to `store.getState().changeUi(change)` and returns a boolean. The adapter forwards only these two frozen scalar properties. Missing bridge, disconnected/unavailable scope or a Grid request without a projected Grid capability returns false. Same values are a cheap true no-op: no projection read, notification, focus or native command.

A real change cancels an outgoing Layout numeric transaction before hiding its controls, rechecks the captured scope, clears old menus/reorder/drafts/focus, updates canonical UI once, clears native hover through the existing port and republishes the scalar snapshot. It never commits an input or calls `execute`, and creates no focus ticket. `uiChanged` fires only for actual UI changes. Native canvas mutation preflight must already retire competing numeric ownership; this ingress only owns the Layout session. The interactive `changePanel` button path remains separate because it intentionally focuses the entered panel. The frozen snapshot is required for Grid capability; no headless native-state alias is installed.

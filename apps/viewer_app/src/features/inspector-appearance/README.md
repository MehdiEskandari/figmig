# Inspector Appearance

Current status (2026-10-03): mounted on ordinary/mixed Editor Inspector routes,
with native captured records/history and opaque transaction tokens behind the
six-method bridge. Basic source/release gates pass13 groups/32 captures each.
Extended variable/mode/scope acceptance and old delegate retirement remain;
the browser baseline records a transient Star backdrop mismatch. Earlier
isolated preparation evidence below is historical and is not full acceptance.

Preparation baseline before mounting: 30 typed store/Atomic/resource tests and
14 native-projector comparison tests initially passed, with strict TypeScript.
Later capture/plan/transaction/adapter tests and actual mounted evidence supersede
that count. Isolated tests alone do not establish native-browser or Figma parity.

## UI ownership and implemented controls

`types.ts` contains scalar presentation metadata, UI state and explicit command/transaction ports. The Zustand store owns drafts/composition, individual-corner disclosure, menu paths, Boolean picker query/source/highlight, numeric gesture metadata and scoped focus tickets. It does not contain selected source records, history snapshots, corner arrays, variable definitions, geometry trees or native transaction tokens. Tokens and captured native engine/context references are private closures.

Atomic controls cover ordinary/local/mixed opacity and corner input; authored fractional individual corners; polygon/star count and ratio; disabled text/ellipse/line radius; smoothing text/range; visibility and Boolean binding; bound-value source/detach controls; the distinct header Blend menu and applied Blend listbox; collection/mode rows and nested mode selection. Position remains the owner of vector-point radius. Mask, Variables Manager, styles, paint editors and other Inspector sections are separate owners.

`InspectorAppearanceSection({portalHost})` owns the semantic fixed-open section and the native `design-section-body-appearance` carrier. It returns no shell when the portal host is absent. The portal carrier itself has no pointer ownership; each actual popup explicitly enables pointer interaction. Native classes and static JSX SVG geometry are retained. Dialog/listbox scroll carriers own their own overflow. No native HTML strings are rendered by React.

## Proposed six-method mount bridge

The native adapter is **not implemented or connected yet**. The matching bridge can forward the following calls to `inspectorAppearanceStore.getState()`:

- `connectInspectorAppearance(engine)` → `connect(engine)`.
- `publishInspectorAppearance()` → `publish()`.
- `readInspectorAppearanceUi()` → `readUi()`.
- `changeInspectorAppearanceUi({individualCornersOpen?})` → `changeUi(change)`.
- `cancelInspectorAppearanceInteractions()` → `cancelInteractions()`.
- `disconnectInspectorAppearance()` → `disconnect()`.

`readUi()` is cheap and returns a frozen value after a cheap scope check. It must never invoke presentation or traverse source nodes. `changeUi` is scoped, idempotent and sends `uiChanged` once for a real change; it executes no document command. No alternate mutable native `appearanceIndividualCornersOpen` field should remain after the final cutover.

The mount must reuse one permanent parked host and the existing Inspector section-island reconciliation contract. Do not include React children in native `outerHTML` equality or replace/unmount the host on numeric previews. Move it to an empty Appearance slot for eligible routes and park it for absent routes. Before route/selection/history/actor retirement, cancel the old owner while its captured records are still available. The existing Position/Layout isolation must remain intact. Editor-only availability stays false until both the section route and permanent host are ready; player creates no Appearance root and must not read the projector or command ports.

## Engine contract

`AppearanceEngine` supplies:

- `context()` → `{scopeKey,pageId,pageRevision,selectionKey,available,editable}`. `scopeKey` includes document/branch/actor identity, never a token. `pageRevision` is the native monotonic page-switch generation, including A → B → A. `selectionKey` covers selected identity/source ownership and mode; an acknowledged own preview must not invalidate itself. The native adapter still must check exact live records immediately before every write.
- `read(ui)` → `AppearanceSnapshot`; `menu(descriptor)` → `AppearanceMenuSnapshot`. Use the frozen `createInspectorAppearancePresentation` projector with authoritative native inputs. Inactive routes must be cold before any catalog/source traversal.
- `visibilityVariables(query,sourceId)` → `AppearanceVisibilityCatalog`. This is a **source-library filter**, not a variable collection ID. Use the actual native Boolean picker grouping, eligibility, unavailable active binding and scalar formatter. Emit only observed source options; the UI does not manufacture library rows. Collections/folders remain distinct grouping metadata. The current shared native picker contains three external source placeholders; their availability is not a claim of remote-library service support.
- `parse(text)` → finite scalar or null, using the actual native numeric expression parser; `format(target,value)` → native presentation string. Percent units apply to opacity, star ratio and smoothing; corner units are authored units.
- `begin(target,'input'|'scrub'|'range',context)` → opaque token/null; `preview(token,{kind:'value'|'delta',value},context)` → boolean; `finish(token,'commit'|'cancel',context)` → actual native acknowledgement.
- `completion(token)` → detached `{status,acknowledged,wrote}` or null. Only a current `unchanged` result with no writes/acknowledgement may permit the next UI action without claiming a commit. Rejected, deferred or replaced-source releases remain blocked. `completeEdit()` exposes `{accepted,canContinue}` to UI transitions; `finishEdit()` retains the acknowledged result.
- `beginBlend(context)` → opaque token/null; `chooseBlend(token,mode,context)` → boolean; `cancelBlend(token,context)` → boolean. Single and mixed selections use the same UI protocol. The adapter decides whether a mixed preview/history reservation is necessary; the UI does not recreate it.
- `execute(command,context)` and `uiChanged(ui,context)`.

The discrete command union is complete in `types.ts`: toggle visibility, bind visibility, detach Appearance binding, remove Blend, choose/inherit a variable mode, open a bound source, apply variable/property and native Undo/Redo. The open-source/property commands preserve focus transferred into their native destination. All methods are synchronous at this boundary; do not return promises masquerading as booleans.

### Required native transaction guarantees

Capture the actual selected document/local/mixed targets, mutation versions, native source identity and the complete affected-record plan before any write. Preserve native opacity raster-preview release, per-corner normalization, local/document representation differences, polygon/star regeneration, variable detachment, history domains, persistence and realtime batching.

A single unequal-corner scrub sends a **signed delta** starting at zero. Its four original radii remain native. Other numeric fields send scalar values. The native executor must preflight the whole batch before its first write, acknowledge its own silent changes before reentrant publication and return success only after the real native terminal command has succeeded. One accepted gesture/text terminal owns one native history action. A rejected/throwing terminal must restore only a still-owned preview; a replaced record is never overwritten by an old baseline.

The existing shared `createInspectorRecordTransaction` is an appropriate native foundation, but its `finish()` return means the session was released, not that a requested commit was accepted. The Appearance wrapper must observe its real native terminal acknowledgement, like Layout's command wrapper does. The shared scope comparator currently checks `scopeKey/pageId/selectionKey` only; include the monotonic page retirement generation in the native selection key, or explicitly extend the shared protocol during coordinated integration. Passing `pageRevision` only to the UI cannot protect the shared native rollback path from A → B → A.

Do not wrap `setNodeChoice()` as a pretend boolean executor: it returns void. `commitMixedAppearanceBlendModeChoice()` also returns true when its preview could not begin, and `finishMixedAppearanceBlendModePreview('cancel')` builds baseline replacements from the old preview without its own exact current-record guard. Reuse its geometry/raster/history semantics inside the captured protocol, with meaningful native acknowledgement and replacement fencing; forwarding those legacy return values or cancellation calls directly would violate this bridge.

A retired `context.isCurrent()` permits resource release only. It must not commit, copy old records into the new selection or publish stale hints. The UI observes scope again on blur, even if selection changed without an intervening UI publication. Native selection/page/history/realtime ingresses still require pre-retirement cancellation where rollback must occur before source replacement; the scope guard is not a substitute for those entry points.

`uiChanged` is for necessary cheap native side effects/publication only. Do not call a read/publish loop from every no-op UI observation. Retire only Appearance branches of generic native menus/numeric handlers; the shared variables, typography, Fill and other consumers still need their native owners until separately migrated.

## Interaction and resource contracts

Manual drafts preserve caret/IME; composing text does not preview. Invalid final input cancels a previously previewed value. Enter/blur commit once; Escape cancels. Input keyboard handlers own native history and stop canvas shortcuts while retaining clipboard/text defaults. A small scrub click focuses the field without creating a native transaction. Real scrubs reuse the existing native speed tiers and two-pixel divisor. Each gesture retains its starting scalar and accumulated speed-weighted movement; current Shift 10× / Alt 0.1× and the native field step (including Star Ratio 0.1) apply to that total. Horizontal movement alone crosses the three-pixel activation threshold, and earlier samples still contribute. Pointer-lock movement shares that baseline; native commands retain normalization and the captured unequal-corner tuple. Pointer capture, wrapped cursor geometry and speed feedback remain UI resources.

Scrub capture/listeners and the reused audited Position pointer-lock lease are owned by one gesture sequence. Scope retirement, pointer cancel, Escape, lock loss and window blur release them. A delayed lock acquisition is released only if it still belongs to the old target lease; it cannot unlock another tool or overwrite newer source data.

Smoothing remains mounted through its text/range previews. Range pointer/key terminals finish once; pointer cancellation/capture loss, outside dismissal and window blur cancel owned previews. Close commits valid current input before dismissing. These safe lifecycle requirements need actual source-browser verification because the old Close pointer route was broken.

Mode hover opens a child without moving focus. Pointer click keeps the main launcher focused; keyboard activation enters the child. Left/Escape returns from the child, while Escape/Right on the pointer-owned main launcher remains isolated as in the native owner. Header and applied Blend retain their distinct roles and option placement. Resize or external scroll closes obsolete anchors rather than keeping a submenu at stale coordinates.

The Boolean picker preserves search focus while arrows clamp its highlighted row; typed search keeps working after navigation. Its no-query Tab cycle is search → source → list → Close, with the list omitted while filtering. The shared native source-menu forward-Tab branch attempts to focus a New variable control that this visibility route intentionally omits. The React owner instead continues to the next existing list/Close control; this explicit gap repair is unit-tested and still pending browser acceptance. Escape outside search remains isolated; source-option Escape returns to its trigger.

Focus tickets capture context, generation and origin. If layout measurement precedes portal mounting, the ticket waits for its actual target; it is not prematurely consumed. Independently focused controls win. Scoped old tickets never restore into a new actor/selection or steal a newly opened manager's focus.

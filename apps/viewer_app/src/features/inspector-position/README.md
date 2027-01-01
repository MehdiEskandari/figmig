# Inspector Position

## Ownership

Zustand owns constraints-preview visibility, the three menus and their focus tickets, persistent input drafts and pointer scrub lifecycle. Position itself is fixed open, so there is no duplicate section disclosure state. Native owns all document/local records, parent-relative coordinates, affine/rotation conventions, constraint storage, variable semantics, history, persistence and raster-preview handoff.

`InspectorPositionSection` composes Atomic field/icon controls and Constraints/Menu molecules. Every native icon path is preserved as JSX; neither the bridge nor components transport HTML. Main owns native Position integration and retirement; root owns its browser gates. Vector-point controls share this permanent island, while completed-vector headers, existing Layout/Text variable controls and loose list-spacing remain separate owners.

## Required bridge

`createInspectorPositionReactAdapter` takes `{getContext,read,format,begin,preview,finish,execute,uiChanged,editorUi}` and returns `{publish,readUi,cancelInteractions,dispose}`. `editorUi` implements:

- `connectInspectorPosition(engine)` -> store `connect`.
- `publishInspectorPosition()` -> store `publish`.
- `readInspectorPositionUi()` -> store `readUi`, returning a stable frozen `{constraintsPreviewOpen,menu}` without a native projection read.
- `cancelInspectorPositionInteractions()` -> store `cancelInteractions`.
- `disconnectInspectorPosition()` -> store `disconnect`.

`uiChanged(ui, context)` fires exactly once when the voluntary preview or open menu changes. Native uses it for `refreshSelectionChromeFast({skipInspector:true})`, so guides update immediately; focus/index-only movement and unchanged publications do not notify. Calling `readUi` in that refresh is safe and does not recurse into projection. Menu focus and trigger restoration recheck scope after this callback.

Missing Editor host/player should not connect this feature. An unavailable context never invokes `read`. No component obtains a native node or mutable record.

`getContext()` returns `{scopeKey,pageId,selectionKey,available,editable}`. Scope includes document and actor; selection includes source identities and route generation. An own preview mutation must not change the selection key. Native session capture separately fences source-record replacement and current capability. `context.isCurrent()` checks ownership, page, availability and selection; readonly changes still permit cancellation of the captured own preview, but new begin/preview/commands are blocked. A different document/page/source gets release-only cancellation.

`createInspectorPositionPresentation` lives on the native side. Inject existing `positionValues`, `rotationValue`, `parentForInspector`, `childContext`, `canMove`, `supportsConstraints`, `selectionBounds`, `autoLayoutInfo`, `nodeById`, `variantOwner`, `formatMetric`, `formatDegrees`. Its `read({active,node,selection,textSelection,crop})` returns only immutable presentation. All source records are consumed before the UI boundary. `active:false` does not query nodes. `crop` is the existing native effective image edit mode.

## Native edit port (executor prepared; central writer extraction pending)

- `begin(property,kind,context)` returns an opaque string token, or null. No transaction is created for untouched focus or unchanged scalar input.
- `preview(token,numericDisplayValue,context)` is synchronous and returns whether it accepted the value. The native session resolves relative-space/line-sign/multiple selection semantics and uses the existing branch/local/history owner. Store keeps the user's draft text even if native projection updates.
- `finish(token,'commit'|'cancel',context)` terminates exactly once. On current ownership cancel restores baseline records and the native history cursor. On stale ownership it releases resources without writing into a replacement document. Commit prepares the complete native raster before preview release.
- `execute(command,context)` accepts the literal alignment/rotate/flip/constraint/layout-positioning/More/history union. It rechecks native capability before mutation. No action mutates the native selection by an invented UI replica.
- `format(property,value)` uses native metric/degree formatting; the adapter imports the existing expression parser.

The ongoing central cutover extracts DOM-coupled `commitNumericScrubValue`, `inspectorPositionPresentationAction` and related functions behind typed native callbacks. Do not adapt these by constructing fake datasets/elements. Native session records stay private to that executor. Isolated tests verify ports, fencing and representative actual native geometry functions; **full native write integration and browser history correctness remain pending**.

`createInspectorPositionTransaction` now implements scoped tokens, accepted-record acknowledgement, reentrant cancellation, terminal rollback and release-only retirement. `createInspectorPositionScalarWriter` forwards typed X/Y/Rotation to native geometry owners; `createInspectorPositionCommandExecutor` forwards existing choice/history vocabulary. The native writers must still implement/forward the explicit `willWrite` and `acknowledge` protocol before publication. Capture includes affected descendants and fitted ancestors across local/document owners, never only selected roots. Actual native mixed branch planning tests reject the complete batch before any write when one affected owner is omitted. Their silent-write boundary is explicitly injected; active native callback forwarding remains pending.

The qualified native baseline retains two proven gaps: delayed native field blur mutates a new selection after cancelled scrub, and the constraints menu's renderer dependency is missing. React acceptance requires unchanged complete records after that selection switch, and a working constraints menu with storage/history proof. The old generic delegated blur path must exclude this island.

## Interaction details

X/Y multi values use the native scalar Mixed contract and cannot scrub. Rotation preserves its opposite arrow/scrub direction and Shift=15°; scalar arrows use Shift=10. Ordinary X/Y/rotation scrubs use a 3px activation threshold, 2px/unit, no acceleration or pointer lock, and exact native cursor geometry/hotspot. Escape/pointercancel cancels; pointerup commits. Rotation cancellation keeps the focused editor selected, X/Y cancellation blurs. IME drafts do not preview intermediate text. Input/history keys and button default activation are isolated from global canvas commands.

Menus retain literal labels, radio checks, shortcuts and exact icons. Variant Tidy up remains disabled. Escape restores the captured trigger only while focus ownership is current; outside click and Tab dismiss without focus theft. Scroll/resize retires stale anchors. Constraints preview stays open for native absolute children regardless of the voluntary preview toggle.

## Vector-point mode

Snapshot `mode` is `node | vector-point`; `vector` is null for ordinary nodes and a frozen `{source,editing,editToggle,mirrorMode,mirrorEnabled}` for points. Source is `document | local | pen-draft`, and mirror mode is `NONE | ANGLE | ANGLE_AND_LENGTH`. Only detached scalar X/Y/cornerRadius fields cross the UI boundary. Each field's capability remains authoritative; document radius is readonly and a pen draft gets no invented numeric editing fallback.

`InspectorPositionVector` renders the complete existing Vector heading, alignment/More, X/Y, three mirroring controls and the separate radius row. Local/pen mode keeps Edit/Done. More acts on native node selection and remains present without selected points. New commands are `{kind:'vector-mirror',mode}` and `{kind:'vector-edit-toggle'}`; the existing opaque begin/preview/finish protocol receives `cornerRadius` as an additional property. Point arrays, record identity and history remain native.

Radius preserves the native nonpersistent editor, Shift ×10/Alt ×0.1 step, native movement speed weighting, speed toast and optional pointer lock. Acquiring, losing and retiring that resource is gesture-scoped; held completion cannot steal a newer same-target gesture. Native capture must include vector mode and point/handle selection identity while allowing acknowledged own writes to retain the token. Scalar snapshots alone are never proof that an old transaction may write a new source.

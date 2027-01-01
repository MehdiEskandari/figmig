# Controlled nested paint definition forms

These unmounted Atomic leaves preserve the current local color-style editor,
create-style/create-variable form, and draft-color alias picker. They have no
store, native records, document listeners, effects, timers or transaction owner.
The existing provider style viewer remains read-only and separate: catalog-only
styles are rejected by this local-editor projector.

## Scalar presentation and component ports

`createPaintEditorNestedPresentation(deps)` in
`viewer-app/paint-editor-nested-presentation.js` exposes:

- `readStyle({active,current,editable,style,draft})` → `PaintLocalStyleSnapshot`.
- `readCreate({active,current,editable,node,draft})` → `PaintDefinitionSnapshot`.
- `readAlias({...creationInput,librariesGrid})` → `PaintDefinitionAliasSnapshot`.

All three return `null` while inactive/retired before invoking helpers. Successful
results are detached, recursively frozen JSON-only metadata. Native source IDs,
consumer records, scope keys, identity/version ownership and history tokens stay
with the caller; the visible style/collection/variable IDs are command arguments.
The caller validates `current`, refreshes native style drafts on source replacement,
and injects the actual collection/read/mode/alias/paint helpers. Projecting never
repairs a draft or mutates a definition. A stale collection can display the first
collection under the native presentation rule, but its stored target must not be
silently replaced; the native final command rejects a removed/foreign selection.

`nested/index.ts` exports `PaintLocalStyleEditor`, `PaintDefinitionForm` and
`PaintDefinitionAlias`. Each takes its scalar `snapshot`, measured `position`,
`callbacks`, optional controlled `edit`, and optional unique `idPrefix`.
Creation position includes native viewport-clamped `extraHeight`; local style
height and alias height are clamped to the available host space. Final placement,
portal ownership and scroll/resize adjustment are still host work.

The callback interfaces are in `nested/types.ts`:

- `command(PaintNestedCommand)` emits one explicit intent without a later menu or
  focus mutation. `style-*`, `definition-*`, `alias-*` remain distinct scopes.
- `field(control,event)` receives raw focus/input/blur/composition/key events;
  key returns `true` only when the owner consumed the browser default.
- `key(surface,event)` handles outer Escape/Tab lifecycle. Read-only fields route
  these navigation keys while refusing mutation callbacks. Checkboxes preserve
  native Space activation and forward other keys to their surface owner.
- `menuKey('definition-collection'|'alias-source',event)` owns menu navigation.

The Custom alias tab composes the real existing `PaintEditor` with an injected
scalar `PaintEditorSnapshot` for captured `styleVariableDraft` index 0 and supplied
`customCallbacks`/`customEdit`. It must reuse its captured draft owner, not open a
new document-paint session. Nested gradient-stop controls additionally retain the
explicit stop index supplied by the shared host.

## Native mutation distinctions to retain

The local style form has no Save/Cancel transaction: name/color/opacity commit on
Enter or blur/change; description allows newline and commits on blur/change.
Add/Remove/visibility/Delete commit immediately. Scope must capture the style's
identity/version plus all linked consumers before any write. Description-only
changes retain the native no-consumer-reflow behavior. Close restores the old
trigger only if no newer owner has taken focus.

Creation metadata/color/opacity/visibility edits are private draft changes.
Creation Add/Remove are different: `updateStyleVariableCreatePaint` commits the
captured consumers with history immediately, detaches their styles, then updates
the same draft after accepted record commit. Final Create commits the definition
and all prepared consumers atomically. Empty style stacks reject. Variable
creation may create a collection only when none was selected and no writable
collection exists; a disappeared or foreign collection is not that permission.

The form delegates parsing and commit outcomes. Native three-digit hex validation
currently accepts `#abc`, while the style-paint helper requires six digits and
therefore does not change that draft. Direct variable-value editing expands the
three digits. This existing discrepancy is pinned, not silently repaired here.
Creation Enter on numeric paint/value fields validates then focuses the creation
dialog without submitting. Enter on creation metadata submits; Shift+Enter in
Description preserves newline. Local style opacity is rounded for presentation;
creation opacity keeps two decimal places. Records keep native precision.

Alias Libraries excludes the destination collection, read-only/remote/deleted or
catalog-only collections and incompatible variable scopes. Values use native
active modes and alias resolution. The visible provider source choices currently
only dismiss the menu: `alias-source-dismiss` deliberately does not load a remote
catalog. The native missing `variableDetach` icon remains empty; this unit does
not invent an asset. Provider style inspection uses the existing provider viewer.

## Integration still required

Mount/register one scoped host and adapter; retire old renderer and delegated
action owners only after the native command ports are connected. Capture document,
actor, page epoch, selection/source identity, definition generation and draft
identity on every nested request; guard all delayed focus/preview/file work and
terminal acknowledgments. Preserve complete-record native history/realtime and
consumer preparation. Outside click, Escape/Tab focus cycling, autofocus, metadata
textarea sizing, nested close order, pointer hit testing and restoration require
actual DOM resource ownership and browser acceptance. No tests here claim those.

Before mounting, replace the exact `viewer.css` selector token
`[data-style-variable-create-dialog]` with `[data-paint-nested-definition]` in its
16 scoped selectors (lines around 28738–28868), preserving every declaration and
suffix. The alias source trigger also needs the previously documented shared
`[data-color-picker-library-filter-value="local"]` →
`[data-paint-editor-library-source="local"]` selector retirement. None of the CSS
or old action attributes have been changed or restored by this unit.

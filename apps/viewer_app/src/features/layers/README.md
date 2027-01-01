# Layers React boundary

Scope is normal **File → Layers**. Draw rows, Components, Assets, Fonts, Dev Ready and the canvas/inspector retain their existing owners.

`LayersPanel` mounts in a persistent `#editor-layers-root` inside `#sidebar-panel`. The latter keeps scrolling, CSS classes and geometry. Other routes render into a sibling native container. The React feature never transports source nodes or generated HTML.

## Bridge

Expose these `FigmigEditorUI` methods, delegating to `layersStore.getState()`:

| Bridge method | Store method |
| --- | --- |
| `connectLayers(engine)` | `connect(engine)` |
| `publishLayersTree()` | `publishTree()` |
| `publishLayersSelection()` | `publishSelection()` |
| `publishLayersFields(patches, options)` | `publishFields(patches, options)` |
| `isLayersActive()` | `isActive()` |
| `hasExpandedLayer(pageId, id)` | `hasExpanded(pageId, id)` |
| `changeLayerDisclosure(change, options)` | `changeDisclosure(change, options)` |
| `restoreLayerDisclosure(entries)` | `restoreDisclosure(entries)` |
| `serializeLayerDisclosure()` | `serializeDisclosure()` |
| `pruneLayerDisclosurePages(ids)` | `prunePages(ids)` |
| `beginLayerRename(id)` | `beginRename(id)` |
| `cancelLayerRename()` | `cancelRename()` |
| `isLayerRenaming()` | scope-aware current rename ID or null |
| `isLayersDragging()` | scope-aware current drag presence |
| `cancelLayersDrag()` | `cancelDrag()` |

Connect before restoring persisted disclosure or publishing the first tree. Disclosure is stored as per-page sets in Zustand only. Native commands call add/remove/replace batches, with optional `{publish,persist}` (both default false) to avoid repeated projections inside a structural transaction. A document/actor/branch scope change retires disclosure; a page change preserves other pages' sets. Every disclosure ingress reads the cheap current scope first.

`createLayersReactAdapter` injects the following native callbacks:

- `getContext()` → `{scopeKey,pageId,active,query}`; cheap and free of tree/glyph scans. `active` includes every normal Layers visibility/suppression condition.
- `projectTree(expandedIds)` and `getSelection()` → the types in `types.ts`; `createLayersPresentation` provides detached metadata projection. Selection snapshots can request native keyboard focus/reveal.
- `getCapabilities(id)` → null or `{canRename,canDrag,canLock,canChangeVisibility}` from current live native membership. This must not build glyph metadata.
- `runCommand(command, expected)` → boolean success. Commands select, rename, visibility, lock, hover, context-menu, navigate and reparent use existing native history/selection/hierarchy helpers. `expected` contains scopeKey/pageId. Selection retains native Shift range, Cmd/Ctrl toggle and component-peer semantics. Right-click preserves a current selected batch. The adapter fences scope and capabilities; native reparent still validates hierarchy/cycles/current targets.
- `getDragIds(id)` → authoritative selected members; members may be collapsed. `resolveDrop(ids,pointer,measuredRows)` → typed target or null. This retains native three-zone/depth math but no longer reads or mutates DOM.
- `persistDisclosure()` writes existing preference schema via `serializeLayerDisclosure()`.
- `treePublished(ids,totalCount,empty)` updates native navigation order/count without DOM scraping or recursively publishing the tree.
- `focusCanvas()` uses the existing application focus target.
- Optional `revealConsumed(id)` clears pending reveal only if that same ID remains pending.

## Publication and lifecycle

Full hierarchy projection happens only through `publishLayersTree`. Native selection/hover changes must avoid it. Selection updates reuse every unchanged row/glyph/order/topology reference. Field updates are scoped to supplied IDs; `{queryAffected:true}` reruns filtering only when a query is active. Cached native wrapper metadata must be refreshed from the changed record before producing a field patch, preserving virtual overrides.

Native global Layer keyboard command dispatch and shortcut feedback stay native. Replace every disclosure and begin-rename ingress with the bridge. React owns the inline input and its Enter/Escape/blur lifecycle. The draft is retired before committing so synchronous native rendering cannot commit it twice. Focus requests are consumed once and cannot replay after another surface takes focus.

React owns row, control, pointer and drag UI events. Ordinary row clicks bubble so shared menus can dismiss outside. Dragover/drop listeners are installed by the mounted component on `#sidebar-panel`, preserving blank-space drop targets despite the `display:contents` React mount; they are removed when inactive. Drop/dragend consume one drag session before native mutation. Native row event branches and direct DOM patches must be removed or scoped to retained routes.

Cold portable-local restore must invalidate the native Layers hierarchy cache before the first publication. The browser helper explicitly rejects the previous native warm-up workaround for React ownership.

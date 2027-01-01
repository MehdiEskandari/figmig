# Assets and Components boundary

This feature owns Assets search,
settings, details, drag sessions and Components disclosure/keyboard focus.
Document nodes, component registry, selection, clone/swap, source navigation,
history, persistence and world-coordinate conversion remain native.

`AssetsPanel` is mounted in one persistent `#editor-assets-root` inside the shared
`#sidebar-panel`, beside Layers and native retained routes. It renders one
`data-editor-assets="react"` wrapper with `display:contents` while active.
Keep current routing precedence: Agents, Draw and Dev Ready suppress this owner.
The native host must hide its sibling content when mode is Assets or Components.
Do not use `innerHTML` on a parent containing any React mount.

`main.tsx` exposes these `FigmigEditorUI` bridge methods:

- `connectAssets(engine)` → `assetsStore.getState().connect(engine)`
- `publishAssets()` / `publishAssetsSelection()` → same-named store actions
- `isAssetsActive()` → `isActive()`
- `focusAssetsSearch()` → `focusSearch()` (preserves the current search draft)
- `openAssetsSettings()` → `openSettings()` (route to Assets first)
- `openAssetsDetails(id)` → `openDetails(id)`
- `closeAssetsDetails(options)` → `closeDetails(options?.restoreFocus !== false)`
- `hasExpandedComponent(id)` → `hasExpanded(id)`
- `changeComponentDisclosure(change, publish = true)` → `changeDisclosure`
- `cancelAssetsDrag()` → `cancelDrag()`

The native `createAssetsReactAdapter` connects the injected engine. Supply:

- `getContext()`: cheap `{scopeKey,pageId,mode,componentQuery,catalogRevision,editable}`.
  `scopeKey` includes actor/document/manifest/branch; `mode` is `assets`,
  `components` or `none`; `componentQuery` is the shared Sidebar filter. Increment
  `catalogRevision` on registry rebuild or metadata mutation, not selection/hover.
- `presentation`: `createAssetsPresentation` from `assets-presentation.js`, with
  getters for native entries/info/nodes, variable count, native summary/variant
  labels/property chip formatter. It exports only detached typed metadata.
  Source identity tokens fence deletion/replacement. Native record nodes and
  HTML never cross this boundary. No registry rebuild occurs inside getters.
- `getSelection()`: `{selectedId,parentSetId,ancestorIds,revealId}` from native selection
  and registry; `revealId` is the current `pendingScrollNodeId`. `revealConsumed(id, expectedScope)` clears it only when the native pending ID and scope/page still match. React reveals the published row only when it falls outside the scroll panel, then acknowledges; it never focuses during this reveal. Hidden/filtered rows remain pending. Parent-set auto-expansion stays typed; no native Set alias.
- `insert(id, options)`: retained `insertComponentInstanceFromBrowser`; returns
  its actual changed/result value. Adapter validates the current source/version
  and editable scope, then computes native `worldPoint` only for a canvas drop.
- `selectSource(id)`: retained `navigateSelection` (including source page change).
- `hover(id: string | null)`: retained Components source hover with the native `highlightLayersOnHover` preference. Only published Components rows send hover; Assets library cards do not. Keep the native route/page clear-hover lifecycle.
- `openContextMenu(id,x,y,{selectBeforeOpen})`: retained native component menu inventory/actions. Right-click sets `selectBeforeOpen: true`, so native navigates to that source with `{center:false}` before building its menu. The More button passes false and must not change selection.
- `library(key)`: preserve preset-card index-to-local-source navigation. These
  presets are not connected remote libraries; do not fabricate remote data.
- `setting(action)`: Local components routes File/Components; Team library shows
  the current unconnected hint; Variables opens the retained Variables manager.
- `scenePointFromClient(x,y)`, `published(ids,title,count)`, `focusCanvas()`.
  `published` synchronizes native visibleTreeIds and Sidebar section chrome.

Redirect **all** `componentExpanded` reads/writes, including initial small-set
seeding, selected trail expansion, context Show all variants, Sidebar
collapse/expand, and retained native keyboard commands, to the explicit bridge.
Delete migrated state fields (`assetsQuery`, detail/return IDs, settings,
assetsComponentDrag, componentExpanded) rather than installing property aliases.
Component browser query continues to use the shared Sidebar state query.

Native publication ingress includes route change, page/scope replacement,
component registry rebuild, metadata/realtime/history/local restore and native
selection. `publishAssetsSelection` is a cheap selection publication; only new
selected-variant disclosure can require new Components rows. `publishAssets`
caches by mode, revision, both queries and disclosure. Inactive reads perform no
catalog projection. Same-scope route/page changes preserve drafts/disclosure but
retire dialog, drag and scheduled focus; replacement scope clears all UI state.

Remove only migrated native renderers/event branches. Shared Components/Draw
helpers, other sidebar branches and the global context-menu UI keep their own
owners until their consumers migrate. Native canvas Assets drag handlers retire:
`AssetsPanel` owns real stage dragover/leave/drop and scoped Escape; typed drag
sessions consume before synchronous insertion so drop+dragend cannot duplicate.
A dragend fallback requires the browser's `dropEffect === 'copy'` plus a live
pending point from a real stage dragover. Escape/leave/route/source retirement
cannot insert. DataTransfer retains the native MIME and text fallback.

Focused Components rows now own Enter/ArrowRight expand-then-first-variant and
ArrowLeft parent-then-collapse, along with Home/End/Up/Down. Canvas Enter remains
the native all-direct-children command. Frozen native Components keyboard is
known unavailable and explicitly qualified in the baseline; React acceptance
requires these focused-row commands. Result Enter/Space suppress default double
activation and downstream canvas shortcuts; other buttons retain their browser default click while the shared Assets wrapper stops unmodified Enter/Space from reaching canvas shortcuts. Cmd/Ctrl shortcuts remain available outside modal/menu owners; Alt click/keyboard requests swap.
Details owns Tab/Shift+Tab and Escape, and scheduled focus cannot replay after a
new control, route, source or scope takes ownership.

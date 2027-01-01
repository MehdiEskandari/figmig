# Quick Toolbar boundary

## Ownership and mount

`QuickToolbar` owns the existing `#quick-toolbar` subtree: five groups, Actions,
read-only navigation, four modes, access/status UI and the Draw, vector/width,
image/video crop/area rows. The disconnected component keeps a hidden root and
`#quick-image-file-input` mounted so native element collection can run after the
React bootstrap. Mount synchronously before the native `el` table is created.
Preserve the existing toolbar CSS carrier; a new wrapper must not change its
fixed positioning or selectors. Native code must not render into this subtree.

Keep active tools, drawing settings, selection, vector geometry, image paint,
crop pointer transactions, history and persistence native. Zustand owns only
menus, Actions query/category/navigation, Draw banner dismissal and focus
tickets. Published snapshots are immutable literal presentation; no source
node, document replica, HTML or engine command implementation is transported.

## Canonical metadata

`catalog.ts` derives group labels, shortcuts/defaults, crop ratios and Draw presets
from the retained native plain-data modules. Adjacent `.d.ts` contracts preserve
tool/menu/preset identity unions. UI projections copy and deeply freeze only the
fields consumed by components; native `Set`/`Map` state, drawing normalization and
command metadata remain outside React. Native preset factories stay mutable for
their existing engine callers. Tests compare every projected Draw preview/fallback
field, as well as group and crop metadata, against these canonical owners.

Actions are UI-only metadata. Icons remain static JSX; their exact pre-cutover
native SVGs live in `testfixtures/quick-toolbar-native-icons.json` for equality
checks, without retaining a second runtime markup owner.

## Bootstrap bridge

`main.tsx` exposes these methods on the existing `FigmigEditorUI` interface:

```ts
connectQuickToolbar(engine)             // store.connect(engine)
publishQuickToolbar()                   // store.publish()
openQuickToolbarMenu(name, options?)     // store.openMenu(name, options)
closeQuickToolbarMenus(options?)        // store.closeMenus(options)
readQuickToolbarMenus()                 // store.readMenus(): current scope + frozen copy, no presentation read
publishQuickToolbarCropZoom(value)      // store.publishCropZoom(value)
```

`openMenu` accepts the ordinary `ToolbarMenu` names plus `draw`, `vectorMore`,
`imageMore` and `crop` (`ToolbarMenuName`). It takes
`{toggle?: boolean, focus?: boolean}`. Empty name closes the ordinary menu;
`toggle:false` preserves explicit native open semantics. Reopening an already
open special menu is a no-op, preserves its child/focus state and does not
retire a pending command. Optional focus targets that menu's first real item.
`closeMenus` takes `{restore?: boolean, only?: 'toolbar' | 'draw' | 'vectorMore'
| 'imageMore' | 'crop'}`. Omit `only` for all menus. A no-op close does not retire
an async command whose activation already consumed that menu. A real menu
replacement or scope change retires it. Focus restoration is explicit and never
overwrites focus moved into another control or modal.

The adapter exports `publish`, `publishCropZoom(zoom,scale)`, `openMenu`,
`closeMenus` and `menus()`. No native UI state aliases or setters are installed.

## Native adapter dependencies

Supply `createQuickToolbarReactAdapter` with:

- `getContext()` returning cheap `{scopeKey,pageId,ownerKey,available}`.
  `scopeKey` includes actor, document/manifest and branch. `ownerKey` identifies
  the current selection/media/vector source and editing capability/mode; use
  existing revisions and scalar IDs, never a document walk. Do not advance it
  for every crop pointer move. `available` is false before bootstrap, after
  teardown and on prototype-only surfaces. Read-only is a supported snapshot.
- `getPresentation({menus})` returning the fields in `QuickToolbarSnapshot`.
  Resolve native group values through `currentToolbarGroupValue`, current
  comment presentation through `inspectorTab`/annotation state, and all native
  selection eligibility through existing predicates. Compute expensive Actions
  capabilities only while `menus.toolbar === 'actions'`; opening Actions makes
  an immediate second publication so its initial rows are already accurate.
- `validateCommand(command,context)` returning true only when the current native
  capability allows it. This includes hidden/disabled state, current source and
  read-only/mode restrictions; React checks do not replace domain validation.
  Validation-only kinds `crop-drag` and `import-files` use the same source fence.
- `executeCommand(command,context,anchor?)`, `beginCropDrag(event,slider,context)`
  and `importFiles(files,input,context)` as described below. `anchor`, real DOM
  event, `FileList` and input are transient callback arguments, never stored in
  Zustand or serialized. `onError` is only invoked for a current operation.

Native `renderQuickToolbar` must first retain its non-UI reconciliation, then
publish: read-only mode normalization, Motion activation/deactivation and
inspector routing, `.app.dev-mode`, stale source/video image-mode reset, and
canvas cursor classes. Its many native callsites remain publication ingresses.
Do not move these side effects into the read-only presentation callback.

## Commands

| Typed command | Retained native owner |
|---|---|
| `tool` | `setActiveTool`; shape Image primary preserves `setActiveShape('image')` chooser special case |
| `group` | `setActiveToolbarGroupItem(group,value)`; scale session and chooser behavior stay native |
| `mode`, `draw-tool` | `setToolbarMode`, `setActiveDrawTool`; same-value mode click still runs the native routing behavior |
| `action` | Existing native shortcut command implementation, current modifier values and scope guard |
| `plugin` | Existing missing-plugin-runtime hint only |
| `draw-size` | `setDrawStrokeSize(state.activeDrawTool,value,{previewCanvas:true})`; native normalization and canvas preview |
| `draw-preset` | `setDrawBrushPreset` / `setDrawPencilPreset` with `closeMenu:true, previewCanvas:true` |
| `draw-color` | `toggleDrawColorPicker(anchor)`; separate color flyout remains native |
| `draw-close` | `setToolbarMode('design')` while the previous Draw mode is still observable, then the native Pen/Move reset and Draw-color flyout cleanup |
| `vector-tool`, `vector-more` | Existing native width/document/local/pen-draft branches, `activateVectorEditSubtool`, width mode entry/exit and fallback hints |
| `image-action` | `enterImageToolbarMode`, `removeImageToolbarBackground`, `openImageToolbarDialog` |
| `image-more` | `expandImageToolbarImage`, `boostImageToolbarResolution`, vectorize dialog |
| `image-secondary` | `closeImageToolbarMode`, `applyImageToolbarMode`, `resetSelectedImageCropTransform`, `runImageToolbarAreaAction` |
| `crop-preset` | `applyImageToolbarCropPreset` |
| `request-edit`, `copy-colors` | `submitDocumentEditRequest`, `copyDevModeColors` |

Preserve native mutations and unsupported-tool hints exactly. Generic
`runEditorShortcutCommand` currently fire-and-forgets some asynchronous work;
for toolbar-originated Flatten/rasterize/copy, use the real retained command
owner with an optional current-operation guard so the guard survives awaits.
Do not duplicate those commands in React or infer success from a menu closing.

## Crop pointer and asynchronous boundaries

`beginCropDrag` receives the trusted native pointer event and the stable slider
element. Existing pointer capture, measured track geometry, history/realtime
identity and global move/up/cancel handlers remain native. Replace the UI-only
body of `syncImageToolbarCropSliderDom` with
`toolbarUi.publishCropZoom(safeZoom,nativeScale)`. It updates only the image
presentation and does no full scene/capability read. False means the source or
scope retired; use ordinary native reconciliation/publication instead of writing
the old slider. Keep native zoom-to-scale math outside React.

Lift the file input listener's domain callback into `importFiles`. Preserve the
real chooser and original FileList, prepare each asset through the native upload
controller, and check `context.isCurrent()` after each await and before queuing
placements, setting the Image tool or publishing a hint. Retire only resources
owned by that abandoned preparation. Do not store File objects in Zustand.

`image-toolbar-operation-controller.js` now owns the awaited source, transform,
encode, asset preparation and synchronous commit lifecycle. Its native ports
capture document/page/actor/capability, node/paint identity and resolved source
URL; every awaited continuation rechecks that owner. Only the owning successful
commit may finish its dialog/hint; an abandoned operation cannot clear a newer
busy state. `image-upload-controller.js` captures document/API identity before
metadata loading and fences upload/poster results and hints. Closing an already
consumed menu is a no-op; replacing its document/source/menu retires the request.
Image dialogs and color flyouts remain separate native UI owners to migrate.

The native baseline exposed a Draw Pen close defect: its delegated listener
assigns `activeToolbarMode = 'design'` before `setActiveTool`, so the latter no
longer sees the previous Draw sidebar and leaves its thumbnails visible. The
React command port must perform the mode transition through `setToolbarMode`
before the tool reset and publish Layers immediately. A later mode click is
only the documented native-baseline recovery, never React acceptance.

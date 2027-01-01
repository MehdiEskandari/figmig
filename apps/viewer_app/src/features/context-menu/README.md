# Editor context menu

## Ownership

React owns the three global surfaces `#context-menu`, `#context-submenu` and `#context-nested-submenu`, rendered by `EditorContextMenu` inside the persistent `#editor-context-menu-root`. Zustand owns the open request, detached literal item metadata, expanded child surfaces, active/roving rows, focus and restoration tickets. Atomic atoms/molecules render the existing icon geometry, shortcuts and rows. Existing CSS remains the styling contract; each visible surface retains its `.context-menu-scroll` carrier.

Native code owns root/child generators, command eligibility, document/local/virtual identity, hit-test candidates, selection, history, persistence, clipboard/export, Motion, Dev Ready and Make. It does not render or query the three global surfaces. The Sidebar Pages context menu and Variables/style/text-editor popovers remain separate owners.

Reachable entry points include Layers (document, local and virtual rows), Components More and right-click, retained Draw/Dev sidebar routes, overlapping canvas Select layer, canvas collaboration, Inspector text/variant/generic actions and Dev Ready badges. More versus right-click selection behavior remains in the native caller.

First-level resolvers retain Select layer, Move to page, Copy/Paste as, Add motion, More layout options, Boolean group, Plugins, Widgets, Main component and Reset instance. Third-level resolvers retain Copy as code, Motion More and Motion animation styles. Unsupported commands retain their existing hints; this extraction does not add backend capabilities.

## Public bridge and adapter

`types.ts` defines the typed contract. `src/main.tsx` exposes:

- `connectEditorContextMenu(engine)`
- `openEditorContextMenu(request): boolean`
- `closeEditorContextMenu(options?: { restoreFocus?: boolean })`
- `publishEditorContextMenu()`
- `isEditorContextMenuOpen(): boolean`

The prototype player mounts no menu. Prototype or missing-host connections install an unavailable engine without reading native context or invoking commands. Native bootstrap also gates context reads until presentation readiness, avoiding reads of later-initialized revisions.

`createEditorContextMenuReactAdapter` accepts:

- `getContext()`: cheap `{ scopeKey, pageId, ownerKey, available }`.
- `resolveChildren(command, expectedScope)`: current native metadata for the published parent.
- `validateItem(command, expectedScope)`: live native eligibility for the exact action/path/source.
- `executeItem(command, context)`: native operation; boolean/void or a promise. `context.isCurrent()` fences async continuations.
- `onClosed(requestId)`: cleanup for the active request only.
- `focusCanvas()` and `onError(error)`: retained native focus/hint owners.

It returns `openContextMenu(x,y,items,options)`, `closeContextMenu(options)`, `publishContextMenu()` and `isContextMenuOpen()`.

Opening options preserve `surfaceClass`, `edgeInset`, `focusFirstItem`, `expandedTriggerElement`, `returnFocusElement` and `returnFocusTarget:'canvas-application'`. Inspector expanded state is independent of return focus: compact text/variant menus pass the actual trigger for `aria-expanded` while returning to canvas. Dev Ready passes its class at open. There are no post-open native class/ARIA writes.

Only literal action/id/label/hint/targetPageId, shortcuts, accessibility labels, an allowlisted icon key, explicit checked value and presentation flags cross to React. There are no document records, raw HTML or command DOM elements in the store. The 13 icon keys preserve native SVG geometry. Native default role remains `menuitemcheckbox`; `aria-checked` is emitted only for an authoritative checked boolean. Active blue paint does not imply checked state.

## Native request provenance and validation

`viewer-app/context-menu-native-owner.js` wraps the public adapter. Each native opener supplies an immutable `nativeRoot` descriptor with a kind (`layer`, `document`, `components`, `inspector`, `ready` or `canvas`), relevant ID and optional detached hit candidates. This descriptor stays native. Candidate command IDs (`document:<id>` or `local:<id>`) remain distinct from tree/selection IDs.

Validation regenerates the relevant live root and each requested ancestry level. It matches exact projected metadata, rejects disabled/removed/changed entries and checks native mutation capability. The adapter independently checks published request/item/path membership and rechecks scope after callbacks. Readonly selection, navigation and copy remain available; mutation commands retain native permission checks.

The native scalar context uses file/actor/document/branch identity, page, document mutation/content revisions, immediate-presentation revision, selection/local collection identities, explicit Sidebar UI mode/tab, active toolbar/Inspector modes, minimized state and editability. `getContextMenuContext` performs no layer-tree/registry walk or document serialization. Generators run only when their menu branch needs validation/resolution.

Publication occurs at geometry, selection, Sidebar/Inspector presentation and immediate local selection seams. The latter uses `immediateLocalPresentation.subscribe('selection', publishContextMenu)`, an existing multi-subscriber canonical surface. Context eligibility is not a sixth atomic paint surface. Page/document/branch, history and realtime changes retire the request through these native ingresses; no polling loop is added.

## Async operations and committed results

Terminal activation consumes UI before invoking a native executor, so a second Enter/click cannot execute the same request. The executors are `executeRootContextMenuCommand`, `executeSubmenuContextMenuCommand` and `executeNestedContextMenuCommand`. They capture the native request descriptor synchronously. Their old unconditional close tails are removed; a delayed completion cannot close a newer menu.

Copy's existing target-selection normalization is native synchronous preparation. The owner captures the continuation scope after this preparation, before any await, so the operation does not cancel itself merely because it selected its target. Scope/page checks still reject a preparation that changes document or opens a new request.

The native owner tracks full context generation and request/document generation separately:

- `isCurrent()` authorizes work before async continuation effects. Selection/source/capability changes and observed page A→B→A transitions retire it. Closing consumed UI does not by itself invalidate the captured native command.
- Native-only `canReportCommit()` permits reporting an already successful Flatten/Outline mutation after that mutation changes its own revision. It cannot authorize a mutation. New menu requests, explicit close and observed document/page transitions suppress the old success hint while preserving the true committed result.

Flatten and text Outline check scope, source identity and current capability after awaited geometry and before history or record mutation. Leaf Flatten and no-fill leaf Outline save the changed native record once; unchanged/denied/retired results do not save. This repairs a preexisting native omission found by the second source browser attempt. Structural conversions retain their existing finalization/persistence owner. Thumbnail work checks between flush/enqueue/job/refresh stages and before preview replacement. Revision-pinned links check before publishing version metadata or copying. PNG checks after rasterization before clipboard dispatch; SVG/code/plain links pass the guard into clipboard helpers and suppress stale hints.

Shared clipboard helpers accept optional `isCurrent` with a default of `() => true`, preserving ordinary shortcut callers. MIME-to-text and rejected text-to-textarea fallbacks keep the same guard. A stale rejection cannot select a textarea or execute a second copy. Copy/cut checks precede delayed hint/history/deletion; Paste over selection checks precede delayed parsing/application/fallback. Already-dispatched clipboard writes or server requests cannot be retroactively cancelled; guards prevent subsequent effects and stale reporting.

## Keyboard, focus and geometry

Hover and focus open children immediately. Sibling actions close descendants; disabled items never activate or enter roving navigation. Root opens focused as a menu unless `focusFirstItem` is requested. Arrow Up/Down wrap and Home/End skip disabled rows. Enter/Space owns one activation; composition never activates. All menu keys are isolated from canvas shortcuts. Tab dismisses while preserving browser traversal.

Root and first-submenu Escape dismiss all and restore the recorded owner. Nested Escape closes only the third surface and returns to the second menu container. ArrowLeft returns to the parent trigger without immediately reopening the branch; later genuine hover/focus still opens normally. New request/scope/control focus wins over delayed focus tickets.

Action restoration retains the existing root/first-submenu rules. Send to Make and inline text editing preserve their destination owner, and third-level actions add no canvas restoration. The native public `closeContextMenu` wrapper still explicitly dismisses the separate Pages menu for callers that previously closed both. Internal Context lifecycle does not own Pages.

Placement retains viewport clamping, the 12px child gap, 8px top offset, Inspector classes/insets and the native tall-left `(x+10,y-304)` rule. Child anchors are remeasured after positioning and on viewport resize/menu scroll. Fully clipped triggers retire only descendants and their pending focus. Keyboard reveal scrolls only the relevant menu carrier.

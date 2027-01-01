# Inspector frame and canonical route

Zustand owns frozen `InspectorUi {tab, devTab, revision}`. `tab` is
Design/Prototype/Motion/Comments; `devTab` is Inspect/Plugins. Native mode determines
the effective display: Comments takes precedence, then Handoff selects the
remembered Dev tab, otherwise the main tab applies. Width, camera, tools, document
records and history stay native. No mutable tab mirror or property aliases belong
on native `state` after cutover.

The headless route owner is shared with player Comments. Context has `scopeKey`
(document + actor), `pageId`, `available`, `prototype`, `frameAvailable`. Player
forces the last flag false; a missing Editor frame also disables frame/layout
ports without disabling route state. Context reads must be cheap and must not
call Inspector rendering, route setters or presentation projection.

Native adapter ports are:

- `getContext()` — the bounded scope/capabilities above.
- `initialUi()` — immutable/default UI seed once per connection, lazily when the
  headless session becomes available; no future reads of retired native fields.
- `getPresentation()` — native `activeToolbarMode`, history/minimized/expanded/
  compact flags. Route is derived with canonical UI, never supplied by native.
- `getLayout()` — current native width/bounds/capability; no section reads.
- `routeChanged(previous,next,context)` — synchronous native transition effects
  after canonical state commits. Deferred work must check `context.isCurrent()`.
- `resize(width,phase,context)` — numeric preview/commit/cancel, with native camera
  compensation and terminal preference persistence.
- `scrolled(context)` — reposition an already-owned native flyout only.

The main bridge implements `connectInspectorFrame`, `readInspectorUi`,
`changeInspectorUi`, `publishInspectorFrame`, `publishInspectorFrameLayout`,
`cancelInspectorFrameInteractions`. Adapter methods are `readUi`, `changeUi`,
`publish`, `publishLayout`, `cancelInteractions`.

`readUi()` returns the exact frozen canonical object using only a context check.
`changeUi(patch,{notify:true})` validates literal values, returns a boolean, changes
revision only on actual changes, then calls native transition effects once and
publishes Editor frame/layout if still current. Same-value changes do nothing.
`notify:false` supports existing native tool/restore ingresses: it changes UI but
adds no route effects or presentation reads; the caller retains its existing
cleanup/render/publication once. Both variants cancel an active current resize
before the route changes. Same-tab requests that intentionally cancel a native
edit retain that cancellation at their native entry point.

Page changes retain route preferences while retiring pending interactions. A new
document/actor resets defaults; the old seed is never reimported. Reconnect adopts
its own seed once. Context tokens include UI revision as well as document/page
scope, so old effects cannot publish after a later route change. Reentrant reads
or effects cannot overwrite a newer route, frame or width publication.

`InspectorFrame` composes permanent `toolbar`, `zoom`, `metadata`, `comments`,
`history` and future `sections` slots. Existing roots must be stable unmanaged
islands or stable children; never key/remount them on route changes. Zoom keeps the
same host as it moves slots. The empty native `#inspector-body` is not HTML
transport and remains an incomplete migration until every native section owner
is actually replaced. Comments content/services remain the Comments feature's
responsibility; `panelVisible` derives from shared route/history/surface policy.

Resize preview/cancel/commit contains no document history mutation. Pointercancel
and Escape restore the captured width; the old native owner committed on
pointercancel, a qualification retained for browser baseline evidence. Native
`canResize` must account for minimized/hidden state and conflicting gestures.

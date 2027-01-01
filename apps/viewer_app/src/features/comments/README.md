# Comments React owner

## Ownership

`CommentsPanel`, `CommentsCanvas`, `CommentsComposer`, `CommentsCanvasThread`, menus/pickers and SVG/text atoms own reachable DOM. The typed Zustand store owns filters, menu identity, editable draft text/selection/attachment occurrences, reply text, picker state, request tokens, timers and focus intent. Separate panel/canvas snapshots contain only detached allowlisted metadata, never canonical records or HTML. The feature owns the static emoji catalog; native supplies persisted frequent-emoji preference.

`viewer-app/comments-domain-controller.js` retains canonical local/account comment commands, pending reconciliation, native history, permissions, anchor/region geometry and captured Sharing deletion confirmation. `comments-native-owner.js` indexes native records, derives stable semantic source revisions, and checks captured capability/source before a command. `comments-account-service.js` retains actual HTTP and scoped service staging. Headless `viewer-loader.js` retains canonical account collection/metadata, public API, refresh/realtime/hash/access lifecycle and original service endpoints.

`comments`, `activeCommentId`, visibility, region draft and pin drag geometry remain native. A native immutable composer descriptor holds only captured source/anchor/session geometry; typed state owns its text and attachments. No retired UI-state alias is installed. Annotations use the same composer/pin owner. Authenticated viewers may create/reply/react and edit/delete their own comments; owner/author restrictions and editor-or-owner resolve remain distinct from document editing permission.

## Mount and camera

`CommentsPanel` mounts once inside persistent `#viewer-comments-shell`. Account row-menu and resolution/copy toast use body portals. `CommentsCanvas` mounts under `#editor-comments-canvas-root` inside native `#editor-comments-camera`, a child of permanent `#editor-comments-carrier`. The carrier is a sibling of replaceable `#scene-stage-content`, inherits the native camera transform, and travels into the viewport for prototype Comments. Native owns camera/anchor math; React measures its own chrome and applies bounded placement returned by `comments-placement.js`.

Editor and prototype player share these hosts. Canonical Inspector `readUi/changeUi` owns routing; Comments derives `panelVisible`. Player capture handlers yield to Comments canvas, panel, row-menu and toast controls. Actual player open requests a scoped panel focus ticket immediately; ordinary metadata publication never requests focus. Newer explicit focus wins over a queued ticket.

## Exact bridge

`createCommentsReactAdapter` connects nine methods:

- `connectComments(engine)` connects the typed owner.
- `publishCommentsPanel({focusSearch?,focusPanel?}?)` publishes panel metadata and optional explicit scoped focus intent.
- `publishCommentsCanvas()` publishes visible canvas metadata.
- `openCommentsComposer(seed)` creates a captured UI draft.
- `readCommentsComposer()` validates scope/source before returning the draft.
- `isCommentsComposing()` performs a cheap validating read.
- `closeCommentsMenus()` closes the typed menu/picker.
- `cancelCommentsComposer({keepSelection?}?)` aborts captured upload/submit work and dispatches native cancellation.
- `handleCommentsEscape()` consumes one picker/menu, draft or active thread; routing stays native.

Missing hosts connect an unavailable owner without invoking native projection. A missing bridge fails with a refresh error. The adapter returns matching native wrappers (`publishPanel`, `publishCanvas`, `openComposer`, `readComposer`, `isComposing`, `closeMenus`, `cancelComposer`, `handleEscape`).

Context is cheap `{scopeKey,pageId,permissionKey,available,panelVisible,player,canCompose,canAttach}`. It contains no token. Account scope includes the service’s opaque `getScopeEpoch()` value, which observes live actor/document/branch/permission changes and cannot be reused after a service remount. Equivalent token refresh for the same authenticated subject preserves the epoch. `readPanel` returns readonly cards and notification/visibility capabilities; `readCanvas` returns pin/region placements, captured entries and bounded author/mention/emoji preferences. Ordinary canvas publication does not build panel cards.

Native binding uses `isReady/hasHost/getContext`, scalar `getRecordsVersion`, monotonic restore `getRecordsEpoch`, canonical `readRecords`, native capability/author/page/time readers, `getCanvasLayout`, immutable `getComposerDescriptor`, placement measurement, named commands, upload, typing and preference ports. Equivalent cloned server refresh records preserve semantic target tokens; deletion/reintroduction, meaningful record changes and cold restore retire them.

## Captured asynchronous commands

Commands contain explicit IDs/revisions, session/text/attachment values and booleans. An operation carries scope/page, AbortSignal, `isCurrent`, `canPublish` and `acknowledge`. Native checks source/capability before every write and after awaited stages. `transaction.commit(write,publish)` performs one synchronous silent domain write, acknowledges successful ownership, then publishes. An acknowledged own source replacement may finish its cleanup; further writes are fenced.

Account React commands use `prepareCreate/Update/Remove/Read/ReadAll/Reaction/NotificationMode`. A prepared result has completed captured HTTP/JSON stages but has not applied its canonical snapshot. Its `commit(transaction,{write,publish})` applies the canonical snapshot, silently syncs native canvas records, acknowledges ownership and then emits. Legacy `remove` retains the Sharing DELETE/own-refresh contract.

New account comments accept a native pending record synchronously, acknowledge it and close only their captured composer. Later transport uses `captureReconciliation` tied to that exact pending record and actor/document/branch/permission. It may finish after a page or newer-draft transition, but cannot replace another pending record or trigger a compensating DELETE merely because focus changed. Current offline failure retains the pending record. Scoped edit/reply/reaction/resolve/upload and pin movement instead retire when their relevant UI/source scope changes. Pin movement reconciles only its captured preview and cannot publish/roll back over a new draft, record, page, actor or move.

Uploads retain the PNG/JPEG/GIF and five-file policy. Each UI attachment occurrence gets a stable local key, separate from the unchanged native asset/hash ID, so repeated identical images can be removed independently. Wire serialization strips UI occurrence identity. Typing cleanup retains the original realtime room. Clipboard commands pass the captured transaction to the existing guarded native clipboard/fallback port.

## Recovery and evidence

The exact pre-cutover sources and hashes are saved under `trash/editor-comments-react-migration/recovery/active-cutover/`. The central recovery preserves the latest Inspector cancellation changes; its `viewer-app.js` hash begins `c190b7694c8859d6`. `retired-ui-ast.json` records 34 bounded native renderer/listener edits. Loader recovery separately records its retired DOM helpers and UI globals. The current shipping graph contains no legacy Comments HTML renderer. The unused root rich-text helper has also been removed from HTML, worker precache and production allowlist; its byte-identical native comparator exists only under excluded test fixtures. The verifier forbids its current unversioned design/proto runtime paths. Prior immutable release hashes remain eligible for normal old-client retention.

Executed focused check: `/tmp/comments-cutover-actor-final.log`, 127/127 PASS: feature30, domain24, native-owner13, account-service16, account-remove5, loader10, placement4, retained pure helper3, local-panel4, player8, menu-layout3 and central bootstrap7. TypeScript, central/loader syntax and diff whitespace checks pass. The 25-file readability pass records exact pre-format hashes and identical normalized compiler output in `recovery/readability-applied.json`; `readability-semantic-followup.json` records the later account-scope semantic repair. The final ownership audit is `recovery/final-audit/ownership.json`. Central tests execute the actual viewer role policy and pin gesture accessible cleanup; domain tests combine the actual typed store with the actual account service.

Earlier retained-native service browser evidence remains separate: `service/native-source-capture/result.json` and `service/native-release-capture/result.json`, each16 total groups (3common Editor +13Comments), clean errors/network/cleanup, and `service/source-release-visual.json`36/36 pixel-identical pairs. The extended native geometry baseline `before/geometry-first/result.json` passes19 groups including annotation edit/cancel,70×44 region create/reload and real server pin relocation.

Source React browser `source/full-final/result.json` passed 260 total Editor groups with no errors or unexpected requests and closed cleanup. Focused Comments coverage includes repeated uploads and actual paste/drop, authenticated-viewer own actions, player portal keyboard ownership, actor/session ABA and equivalent token refresh, late completions, annotation/region persistence and scoped pin movement. Visual review confirms the repaired native 56px nonempty composer and account sidebar same-page camera centering; pin/local camera semantics remain distinct. The full Editor aggregate passes 1,286 tests. The subsequent retired rich-text shipping cleanup passes 69 affected feature/graph/worker/asset tests plus five native-comparator tests. Final source/final-retired and release/final-retired each pass 37 checks with clean error/request arrays and closed cleanup; their 59 PNGs match exactly. production-retired/web-verification.json validates the final 511-file package. Full source/full-final and release/full-current-engine each pass 260 checks; their shared narrow History background anomaly remains a separate open whole-Editor issue. Fixtures use private loopback APIs and a fake clipboard; realtime/provider success and large-document performance remain unverified. The old hidden bottom composer is retired rather than made into a new product surface; the nonfunctional skin-tone footer remains an explicit existing limitation.

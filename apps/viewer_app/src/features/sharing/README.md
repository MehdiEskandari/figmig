# Sharing, movement and shared confirmation owner

`SharingDialog` renders main, audience settings, embed, move, prototype comment
prompt and comment-delete confirmation using Atomic React controls. The shared
root also belongs in prototype windows. Preserve `#share-modal-root` and its
classes; a missing host must connect an unavailable context without native reads.
Modal views use `DialogSurface`; editor embed/move preserve their existing
non-modal outside-click passage. CSS and native link generation remain unchanged.
The component owns host hidden/confirmation classes and Share-trigger
`aria-expanded`; the superseded native writers and delegated listeners are removed.

## Mounted bridge

- `connectSharing(engine)` → `sharingStore.getState().connect(engine)`
- `openSharing(options?)` → `show(options)`
- `openSharingEmbed()` → `showEmbed()`
- `openSharingMove()` → `showMove()`
- `closeSharing({focusTrigger?}?)` → `close(options?.focusTrigger === true)`
- `publishSharing()` → `publish()`
- `isSharingOpen()` → `isOpen()`
- `refreshSharingRequests()` → `refreshRequests()`
- `getSharingPendingRequestCount()` → validate scope, then count pending requests

Open options include main/comment views, captured comment ID and optional
return-focus element. Embed and move use the dedicated bridge methods so their
input/resource lifecycle cannot be skipped. No property aliases for the retired `shareModal*`
state belong in native code.

`createSharingReactAdapter` takes `getContext`, `getSnapshot`, authenticated
`apiFetch`, `beforeOpen`, `commitLocation`, `deleteComment`, `copyText`,
`requestsChanged`, `markCommentPromptSeen`, `hint`, and `focusTrigger` ports.
`copyText(value, operation)` must pass `operation.isCurrent` to the native
clipboard controller's options. The adapter wraps this guard with current
document/permission validation, so a rejected async write cannot fall back to a
legacy clipboard write or temporary focus change after the scope retires.
`types.ts` is the canonical metadata/command contract. `getContext` is cheap:
actor/document/manifest/branch identity, page, permission generation, playback
mode, captured document/workspace/project IDs and three current capabilities.
Permission generation includes role, access mode and refresh reason. Projection
runs only while open; ordinary closed publication does not build UI metadata.
`canManagePublic` is role/access eligibility only (editor/owner, non-static,
not permission-refresh). The store separately owns the loaded public feature
flag; do not reuse the old flag-dependent helper in this cheap context or the
first load would never become eligible. `links.main` uses the prototype URL
variant when playback is active, matching the original Copy link action.

`getSnapshot` publishes file name, identity, role and the four native URL strings.
Use existing `shareModalLinkUrl` and `shareModalEmbedCode`, including prototype
scale/start-frame handling. The adapter detaches/allowlists metadata. Raw records,
credentials and public-token secrets never reach the store. Native secret cache
ownership is scoped to identity; token-creation responses are never displayed or
persisted by this feature.

The adapter preserves existing endpoint semantics and captures identifiers:
resolve one email then grant editor, owner member mutations, editor/owner edit
request decisions (409 tolerated), feature-gated canonical token management,
workspace/project listing and document movement. Sequential requests validate
scope/signal/permission after each await and before the next mutation. Audience
saves reload canonical tokens before mutation and after partial failure; they
cannot create the currently disabled public-editor option. Backend permission
checks remain authoritative. Move uses the adapter's actual loaded destination
catalog, including synthetic Drafts, rather than accepting forged metadata.

`commitLocation(value, operation)` must guard its native commit with
`operation.isCurrent()`, update the captured document's context and dispatch
`figma:document-location-changed`. `deleteComment(id, operation)` must keep the
real deletion command and its own await/commit scope guards. The store cannot
undo an already accepted backend mutation. Comment confirmation prevents repeat
dispatch and rejects stale completion; its pending UI is an intentional lifecycle
addition covered by scoped persistence tests and the focused source browser run.

The request-access toolbar's `editAccessRequest*` submission/status poll stays
native. Background reviewer list refresh moves to the typed `requests` resource
and can run while Share is closed; `requestsChanged(count)` republishes the
existing badge. Native permission/realtime ingress must call the new refresh or
publication bridge. Closing the modal cancels its form mutations and timers but
does not destroy the independent current-scope reviewer list.

The isolated tests execute held requests, ABA retirement, old
optimistic rollback, serial ACL writes, partial token failure, canonical move
destinations, timer/copy retirement, comment duplicate prevention, all six SSR
views, prototype restrictions and native adapter commit fences. They are not
a substitute for browser or production evidence. Native integration is complete:
40 obsolete functions removed, 7 thin wrappers, 5 listeners removed, 29 UI fields
removed. Full source/release acceptance passed; fixture and visual limits remain explicit.

The prepared private browser harness is `scripts/editor-react-sharing-capture.mjs`
with a separate checks module and nine executed fixture-service tests. It uses
the real loader against a fixed fixture document and a session-limited fetch/
clipboard provider. Realtime is explicitly unavailable. Prototype Comment now
only toggles its panel; the old comment-prompt and prototype Move-tabs branch has
no native launcher and is covered only by isolated feature tests. The harness
does not inject editor state to fabricate that reachability.
Prototype visits use the native Present URL builder and wait for actual playback
activation. The native fifth attempt passed 12 groups; focused React source passed 14 and
full source/release each passed 184. All fixture cleanup closed. Source/release
visuals have 17 exact pairs of 19; the other two differ only in ephemeral fixture
port text inside embed textareas. Native/replacement comparisons additionally
qualify preserved focus, bounded glyph/edge differences and unchanged requester
initials. These checks do not claim live backend acceptance.

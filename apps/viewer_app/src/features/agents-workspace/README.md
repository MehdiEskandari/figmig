# Agents, setup and Make ownership

## Mounts and bridge

`AgentsWorkspaceSidebar` mounts at existing `#agents-sidebar-content`,
`AgentSetupDialog` at `#agent-setup-modal-root`, and `AgentsWorkspaceMake` at
`#make-workspace-root`, preserving wrapper classes and root IDs. No mounts
belong in the prototype player. If any of the three hosts is missing, the entry
connects a constant unavailable context without invoking native context,
snapshot or service methods. The sidebar component owns its parent section's
hidden flag and `.app.is-agents-sidebar`; the two modal components own their
root hidden flags. Both modal surfaces use the existing shared `DialogSurface`.
Make's generated document is an explicitly sandboxed `iframe.srcDoc` resource;
its controls and transcript use React elements and escaped text.

`FigmigEditorUI` exposes these methods through `agentsWorkspaceStore`:

- `connectAgentsWorkspace(engine)` → `connect(engine)`
- `publishAgentsWorkspace()` → `publish()`
- `isAgentsWorkspaceActive()` → `isActive()`
- `startAgentsChat()` → `newChat()`
- `getAgentsView()` → `getView()` (cheap scope validation, then current view)
- `getAgentsActiveThreadId()` → `getState().activeThreadId`
- `getAgentsDraft()` → `getState().draft`
- `clearAgentsError()` → `clearError()`
- `openAgentSetup(trigger)` → `openSetup(trigger)`
- `closeAgentSetup()` → `closeSetup()`
- `openMakeWorkspace(source)` → `openMake(source)`
- `closeMakeWorkspace()` → `closeMake()`

`createAgentsWorkspaceReactAdapter` validates this bridge and exposes equivalent
native command wrappers. The prototype bridge remains unmounted and uses
`available:false, sidebarActive:false`, or return false/no-op from ingress.

## Native dependencies

`getContext()` is cheap and returns `{scopeKey,pageId,available,sidebarActive,
editable}`. Scope includes actor, document, manifest and branch identity. No
conversation, document or selection scan belongs in this getter. `available`
is false for prototype/player; `sidebarActive` follows the actual Agents route.

`getSnapshot()` runs only while the sidebar is active. It returns detached UI
metadata: connected status, context label, threads/messages, selected preferences,
and the existing native option definitions. Use the `AgentsSnapshot` shape.
Thread text uses existing `agentsMessageText`; relative time stays presentation.
Avoid calling `agentsSelectionContext()` for the context label: that existing
helper prepares a 180-node command payload. Derive the same label cheaply from
selected node/page/file instead. Native prompts still use the complete helper.

Keep native `agentsThreads`, `agentsHydrated`, thread storage keys/hydration and
`persistAgentsState`, native agent preference values and localStorage keys,
connected bridge, service transport, instant action validation, export/capture,
history and `window.FigmigAgents` operations. The UI owns no document nodes,
service operation payloads, camera state or history snapshots.

The adapter's preference setter calls existing `setAgentsMode/Model/Effort/Method`
without the retired menu-state writes. `requestConnection` dispatches
the existing `figmig:codex-connect-request` event and returns bridge availability.
The context menu's Selection/Libraries choices preserve native behavior: they
close that menu; they do not currently attach separate remote resources.

## Prompt transaction contract

`agents-prompt-controller.js` owns native
`runPrompt(request, expectedScope, operation)` and preserves the actual
request/review/apply domain pipeline. `request` captures `{prompt,threadId,
preferences:{mode,model,effort,method}}` at dispatch. It must not reread mutable
preferences partway through a running operation. `operation` provides:

- `signal` and `isCurrent()` for scope and operation lifetime;
- `onThread(id)` after creating the native thread and appending the user message;
- `onStatus(text)` for the existing work/capture/review/repair statuses;
- `publish()` after transcript updates.

The UI prevents duplicate submit and owns draft, error, sending state and status.
Native code resolves or creates the thread from the captured thread ID, appends
and persists actual transcript records, retains all request/action/review logic,
and throws failures for the UI. Call `operation.isCurrent()` before every native
mutation/persistence and after **each** await, including screenshot settling,
initial service response, every visual-review/repair iteration and final reply.
Return immediately when it fails. Pass the signal through transport where
supported. An already-dispatched host operation may not support cancellation;
that never permits its later reply to mutate another file/page/branch. Guard the
native final persistence too. UI-only late-result fencing is insufficient for
the engine's document mutations.

`agents-history-session.js` captures real native repair deltas and merges their
after-images only while the prompt owns the current undo entry, history length,
redo reference and mutation stamp. The stamp covers node mutation generation
and document content revision. An intervening user/peer edit or history move
ends the group; the next repair keeps a separate native undo entry. Browser
acceptance covers both one Undo/Redo for a contiguous initial/repair result and
three Undo/Redo steps when a real user edit separates those operations.

Starting/opening another chat retires pending thread-focus assignment and error
publication for that view. Leaving the Agents route preserves an in-flight
same-scope native request (existing behavior), but cancels dictation and menus.
Changing page/document/actor/branch aborts all UI operations and clears drafts,
dialogs, Make project and stale snapshots before a new command can run.

## Setup, speech and Make commands

- `getSetupBridge()` returns `window.FigmigCodexBridge`; only actual `.status()`
  success qualifies ready. `connectSetupBridge(bridge)` calls the retained host
  connect API if needed. The adapter checks signal/scope after await and before
  connecting, so closed/replaced dialogs cannot connect late.
- `createSpeechRecognition()` constructs the existing browser SpeechRecognition
  or webkitSpeechRecognition. It is called only from an explicit Dictate action.
  Adapter cleanup nulls handlers and aborts on finish, route/scope/view changes,
  or newer dictation. No speech is started by render or connect.
- `openAgents()` routes native Sidebar to Agents and republishes actual chrome
  and canvas layout. The typed owner then starts the new chat.
- `getMakeSource(id)` validates live non-PAGE membership and returns only
  `{nodeId,name,nodeType,version}`. Use a stable per-record identity/revision that
  changes when the source is replaced; it must not advance on ordinary reads.
  Native document mutation, history/restore and realtime publication must call
  `agentsUi.publish()`: when a Make project exists, that validates just its source
  identity even if the Agents sidebar is inactive. A deleted/replaced source
  retires the cached/open project and its own queued focus. Inactive publication
  never projects chat metadata, and an unchanged source retains reopen state.
  `make-source-tracker.js` keeps one native source/dependency watch: document
  revisions trigger a scoped comparison, while repeated reads stay constant work.
  `make-variable-dependencies.js` projects only referenced variable values,
  aliases, collection defaults and inherited page modes. Its semantic records
  survive catalog cloning and unrelated page metadata changes. Its `retain`
  method is wired to the tracker's `onCollect` callback to retire old caches.
  Native mutation IDs invalidate the watch before command reads; variable-index
  replacement also invalidates it when no node or document revision changes.
- `generateMake({nodeId,prompt})` remains native `makeWorkspaceDocumentForNode`.
  `makePrototypeDocument` and `makePrototypeFeatures` remain the canonical
  deterministic generator in `make-workspace-controller.js`; its replaced DOM
  controller is removed and the active call sites use this adapter.
  The UI's `makeAssistantReply` preserves the existing generator explanation.
- `copyText`, `hint`, `focusCanvas` retain the current clipboard/hint/focus owners.
  Make copies validate the current open project, generated HTML and source both
  before writing and before reporting completion; retired callbacks cannot copy
  an old rendered resource or report success against another workspace session.
  The iframe uses exactly `sandbox="allow-scripts"` without same-origin grants.

Make remains a local deterministic prototype generator with keyword-based
responsive/hover/click/motion/dark effects. It does not call an AI service or
create a hosted app. Setup tabs retain their current command text/provider
instructions and existing Learn more URL; those strings are not evidence that
all third-party tools were tested. The native Copy icon currently resolves to
empty markup; the React button retains its accessible label and behavior.

## Retired UI state and ingress

The native UI fields `agentsView`, `agentsActiveThreadId`,
`agentsSearchQuery`, `agentsDraft`, `agentsSending`, `agentsSendingStatus`,
`agentsError`, `agentsLibraryMenuOpen`, `agentsModeMenuOpen`,
`agentsSettingsSection`, all four `agentSetup*` fields and dynamic
`makeWorkspaceProject` are removed without property aliases. The six persistent
thread/hydration/preference domain fields remain.
`window.FigmigAgents.newChat/getSnapshot/open/connect/disconnect` reads/calls the
explicit typed bridge while preserving public API shape and native design
commands. Host publication follows bridge connect/disconnect, thread
hydration/update, selected label changes and route changes.
In particular, keep `FigmigAgents.getSnapshot()` fields `view: agentsUi.view()`
and `activeThreadId: agentsUi.activeThreadId()`. The view read retires a changed
scope before the following active-thread read without projecting chat metadata.
Native `FigmigAgents.connect(bridge)` must call `agentsUi.clearError()` before
publication to retain its existing error reset. This action also works when the
sidebar is inactive and preserves same-scope draft, send status, menu and focus.
The design-page Agents callout and global context-menu owner are separate UI;
their setup/Make ingress uses the bridge without moving unrelated markup here.

`agents-workspace-react.test.mjs` covers held requests, ABA scope changes,
single send, status/speech cleanup, setup tabs, native Make resource generation,
escaped React output and sandbox policy. Native prompt/history, source tracker,
variable dependency and integration suites exercise the retained domain owners.
The guarded `editor-react-agents` browser helpers operate on an isolated local
fixture with fake host/status/review, speech and clipboard providers; actual
native mutation/history commands run against that fixture. Those checks do not
verify external agent quality, live speech or the operating-system clipboard.

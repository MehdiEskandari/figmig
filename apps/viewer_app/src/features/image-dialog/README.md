# Image editing dialogs

## Ownership

The Zustand store owns the dialog session, source-scoped prompt draft, Vectorize mode/color-count/threshold drafts, single-shot submission, pending/error presentation and scheduled focus requests. Atomic React forms preserve existing classes, text and `data-image-toolbar-*` controls. `ImageDialogs` uses the shared `DialogSurface` for focus trapping, inert background and shortcut ownership. Same-source close/reopen retains drafts; changing document/page/actor/capability/source retires a pending request and clears private drafts. Explicit threshold `0` is valid (the old renderer used `value || 50`).

Native code continues to own selected nodes/paint slots, decoded pixels, PNG/vector preparation, upload, resources, crop/canvas state, history, persistence and rendering. A form transports only a string or frozen scalar options. This feature does not add an image provider or expand the existing local prompt vocabulary.

## Public bridge and adapter

`createImageDialogReactAdapter` needs these five synchronous entry methods on `window.FigmigEditorUI`:

- `connectImageDialog(engine)` → `imageDialogStore.getState().connect(engine)`.
- `publishImageDialog()` → `.publish()`.
- `openImageDialog(kind, options?)` → `.open(kind, options)`; kind is `edit-prompt | vectorize`, options has a transient `returnFocus?: HTMLElement | null`.
- `closeImageDialog({restoreFocus?}?)` → `.close(options)`.
- `readImageDialogSession()` → `.session()`, returning `null | {id, kind}`. This is intentionally a cheap scalar read without a native context callback to prevent recursive busy checks.

The adapter returns `{publish, open, close, session}`. Its injected native ports are:

```ts
getContext(): {
  scopeKey: string; pageId: string; ownerKey: string;
  sourceKey: string; available: boolean;
};
getOperation(): {
  action: string;
  phase: 'idle' | 'preparing' | 'committing' | 'committed';
};
beforeOpen(): void;
cancelOperation(): void;
submitPrompt(prompt: string, context: ImageDialogCommandContext): boolean | Promise<boolean>;
submitVector(options: Readonly<{
  mode: 'full-color' | 'grayscale' | 'black-white';
  colorCount: number; threshold: number; // 0..1 at the command boundary
}>, context: ImageDialogCommandContext): boolean | Promise<boolean>;
onError?(error: unknown): void;
```

`available` represents editor readiness and mutation capability, not whether the selection is an image. Use an empty `sourceKey` for an unsupported selection. `ownerKey` must contain route/page epoch and capability identity, excluding a command's own selected-image content. `sourceKey` must distinguish the captured concrete source record, selected node and paint index/identity plus resolved source URL. Busy state, modal-open state, hints and draft changes must not advance these keys.

The command context has `session`, `isCurrent()` and `canFinish()`. `isCurrent` is the strict request/source guard checked before each awaited continuation and before a native commit. `canFinish` permits reporting after that operation's successful synchronous commit changes its own source; it does not authorize a document mutation. Native source/capability guards remain mandatory.

## Own-commit protocol

The existing `image-toolbar-operation-controller.js` owns a single async operation and already marks `committing` before the synchronous `commitPixels`/`commitVector` callbacks. Its `getOperation()` exposes an immutable action/phase pair while preserving the existing busy/cancel semantics. A stale preparation is retired by this getter; a synchronous own-commit is checked with the captured completion guard.

1. A form freezes its scalar payload and captures its dialog session/source.
2. Native preparation continues through the existing controller, with the dialog context passed through `submitImageToolbarPrompt`/`vectorizeImageToolbarImage`.
3. Before a native document write, strict `isCurrent` must still pass.
4. During the controller's `committing` phase, publish the image dialog after the source/record replacement. The store records only that matching request's accepted source. Vectorize may replace an IMAGE with a VECTOR, so the new `sourceKey` may be empty while `available` remains true.
5. The native finish callback releases busy ownership and reports existing hints/rendering, without closing a newer dialog. The store consumes a successful result and closes only its own session. A changed source without a matching commit publication cannot claim an old success.

Do not call the old dialog-close function from successful native completion: that would retire the active typed request before it can consume success. Closing the typed dialog must cancel native work; successful typed completion closes without cancellation. The native target captures the typed session ID and preserves its concrete node/paint/source-URL and page epoch guards.

## Connected native boundary

- `#editor-image-dialog-root` (`display:contents`) is mounted synchronously before native bootstrap. React renders the preserved inner `#image-tools-modal-root`.
- The five bridge methods disconnect or no-op in the prototype player and missing-host case. They perform no native context/operation/command reads there; the shared Sharing root remains the only player React dialog mount.
- `createImageToolbarDialogController` and its 6,561-byte module are deleted. `openImageToolbarDialog` is now only a typed command, and `publishImageDialog` is only a readiness-gated publisher.
- Five initial UI fields were removed: `imageToolbarDialog`, `imageToolbarPromptText`, `imageToolbarVectorMode`, `imageToolbarVectorColorCount`, `imageToolbarVectorThreshold`.
- Four dedicated root listeners (`click`, `input`, `change`, `submit`), the cached modal element, and only the image-dialog fragments of mixed document click/Escape listeners were removed. Image crop Escape and other dialogs remain.
- `submitImageToolbarPrompt` receives/passes the captured command context and does not write a global prompt field. Existing full render, initial render and Quick Toolbar publication keep the selected-image context current.
- Both native pixel and Vectorize commits publish while the operation owns `committing`. Native completion preserves mode reset, hints and Inspector refresh, while only the requesting typed session consumes success and closes.

Image crop/select-area canvas overlays, the Quick Toolbar and pixel operation controller are separate owners. This slice must not reimplement them.

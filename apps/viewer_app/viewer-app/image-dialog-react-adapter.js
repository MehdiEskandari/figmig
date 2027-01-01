const sameOwner = (a, b) => a?.scopeKey === b?.scopeKey && a?.pageId === b?.pageId && a?.ownerKey === b?.ownerKey;
/** Scalar presentation + guarded commands; never transports a node, paint,
 * bitmap, history entry or native HTML into the UI owner. */
export function createImageDialogReactAdapter({ getContext, getOperation, beforeOpen, cancelOperation, submitPrompt, submitVector, onError, editorUi = globalThis.window?.FigmigEditorUI }) {
  const methods = ['connectImageDialog', 'publishImageDialog', 'openImageDialog', 'closeImageDialog', 'readImageDialogSession'];
  if (!editorUi || methods.some(name => typeof editorUi[name] !== 'function')) throw new Error('Image dialogs could not load. Refresh the page.');
  const context = () => { const value = getContext(); return Object.freeze({ scopeKey: String(value.scopeKey || ''), pageId: String(value.pageId || ''), ownerKey: String(value.ownerKey || ''), sourceKey: String(value.sourceKey || ''), available: value.available === true }); };
  editorUi.connectImageDialog({
    context,
    operation() { const value = getOperation(); return Object.freeze({ action: String(value?.action || ''), phase: ['preparing', 'committing', 'committed'].includes(value?.phase) ? value.phase : 'idle' }); },
    beforeOpen, cancelOperation,
    submit(command, operation) {
      const current = context();
      if (!current.available || !current.sourceKey || !sameOwner(current, operation) || current.sourceKey !== operation.sourceKey || !operation.isCurrent()) return false;
      if (command.kind === 'edit-prompt') return command.prompt.trim() ? submitPrompt(command.prompt, operation) : false;
      if (command.kind !== 'vectorize') return false;
      return submitVector(Object.freeze({ mode: command.mode, colorCount: command.colorCount, threshold: command.threshold }), operation);
    },
    failed: onError,
  });
  return Object.freeze({ publish: () => editorUi.publishImageDialog(), open: (kind, options) => editorUi.openImageDialog(kind === 'vectorize' ? 'vectorize' : 'edit-prompt', options), close: options => editorUi.closeImageDialog(options), session: () => editorUi.readImageDialogSession() });
}

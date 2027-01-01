const sameOwner = (a, b) => a.scopeKey === b.scopeKey && a.pageId === b.pageId && a.ownerKey === b.ownerKey;
const descriptor = value => value ? Object.freeze({id: value.id, kind: value.kind, range: Object.freeze({...value.range}), value: value.value, join: value.join, canConfirm: value.canConfirm === true}) : null;
export function createVectorToolbeltReactAdapter({ getContext, transaction, beforeOpen, onError, editorUi = globalThis.window?.FigmigEditorUI }) {
  const required = ['connectVectorToolbelt', 'publishVectorToolbelt', 'openVectorToolbelt', 'cancelVectorToolbelt', 'confirmVectorToolbelt', 'readVectorToolbeltSession'];
  if (!editorUi || required.some(name => typeof editorUi[name] !== 'function')) throw new Error('Vector controls could not load. Refresh the page.');
  const context = () => { const value = getContext(); return Object.freeze({scopeKey: String(value.scopeKey || ''), pageId: String(value.pageId || ''), ownerKey: String(value.ownerKey || ''), available: value.available === true}); };
  const allowed = operation => { const current = context(); return current.available && sameOwner(current, operation) && operation.isCurrent() === true; };
  editorUi.connectVectorToolbelt({
    context, beforeOpen,
    begin: (kind, operation) => allowed(operation) && ['simplify', 'offset'].includes(kind) ? descriptor(transaction.begin(kind, operation)) : null,
    read: id => descriptor(transaction.read(id)),
    preview: (id, controls, operation) => allowed(operation) ? descriptor(transaction.preview(id, Object.freeze({value: controls.value, join: controls.join}), operation)) : null,
    confirm: (id, operation) => allowed(operation) && transaction.confirm(id, operation),
    // Native cancellation owns rollback permission/source checks; a retired UI
    // context cannot be used to prevent necessary same-document cleanup.
    cancel: (id, options) => transaction.cancel(id, options), failed: onError,
  });
  return Object.freeze({publish: () => editorUi.publishVectorToolbelt(), open: (kind, options) => editorUi.openVectorToolbelt(kind, options),
    cancel: options => editorUi.cancelVectorToolbelt(options), confirm: () => editorUi.confirmVectorToolbelt(), session: () => editorUi.readVectorToolbeltSession()});
}

import { parseInspectorNumericExpression } from './inspector-numeric-expression.js';

const owners = new WeakMap();
const bridgeMethods = [
  'connectInspectorAppearance', 'publishInspectorAppearance', 'readInspectorAppearanceUi',
  'changeInspectorAppearanceUi', 'cancelInspectorAppearanceInteractions', 'disconnectInspectorAppearance',
];
const nativeMethods = [
  'getContext', 'read', 'menu', 'visibilityVariables', 'format', 'begin', 'preview', 'finish',
  'completion', 'beginBlend', 'chooseBlend', 'cancelBlend', 'execute', 'uiChanged',
];
const statuses = new Set(['active', 'deferred', 'committed', 'cancelled', 'unchanged', 'released', 'rejected']);
const emptyUi = Object.freeze({ individualCornersOpen: false, menu: null });
const unavailable = Object.freeze({ scopeKey: '', pageId: '', pageRevision: 0,
  selectionKey: '', available: false, editable: false });
const emptyList = Object.freeze([]);
const emptyCatalog = Object.freeze({ rows: emptyList, collections: emptyList, detachable: false });
const emptySnapshot = Object.freeze({ visible: false, title: 'Appearance', multi: false, mixedText: false,
  fields: emptyList, individualCorners: Object.freeze({ supported: false, open: false, enabled: false }),
  smoothing: null, visibility: null, blend: null, applyVariableMode: false, applyVariableProperty: false,
  variableActionsEnabled: false, modeRows: emptyList });
const sameContext = (a, b) => !!a && !!b && a.scopeKey === b.scopeKey && a.pageId === b.pageId
  && a.pageRevision === b.pageRevision && a.selectionKey === b.selectionKey
  && a.available === b.available && a.editable === b.editable;

/** Unmounted bridge only. Native ports retain records, geometry, history and
 * terminal acknowledgements; the typed store owns drafts and popup lifecycle.
 * Callbacks are synchronous. Readiness can begin false without touching native
 * presentation. Player/missing-host adapters do not connect or read native data.
 */
export function createInspectorAppearanceReactAdapter(ports) {
  const { editorUi, hasHost = () => true, isPlayer = () => false, isReady = () => true } = ports;
  const owner = {};
  let connected = false, disposed = false, numericToken = null, blendToken = null;
  const ownsBridge = () => connected && owners.get(editorUi) === owner;
  const surface = () => !disposed && hasHost() === true && isPlayer() !== true;

  function context() {
    if (!ownsBridge() || !surface() || isReady() !== true) return unavailable;
    const value = ports.getContext();
    if (!ownsBridge() || !surface() || isReady() !== true || !value
      || typeof value.scopeKey !== 'string' || typeof value.pageId !== 'string'
      || typeof value.selectionKey !== 'string' || !Number.isSafeInteger(value.pageRevision)
      || value.pageRevision < 0) return unavailable;
    return Object.freeze({ scopeKey: value.scopeKey, pageId: value.pageId,
      pageRevision: value.pageRevision, selectionKey: value.selectionKey,
      available: value.available === true, editable: value.editable === true });
  }

  function current(operation) {
    const before = context();
    return before.available && before.editable && sameContext(before, operation)
      && operation?.isCurrent?.() === true && sameContext(before, context());
  }

  function readNative(callback, fallback) {
    const before = context();
    if (!before.available) return fallback;
    const value = callback();
    return sameContext(before, context()) ? value : fallback;
  }

  function beginNative(callback, cancel, operation) {
    if (!current(operation)) return null;
    const token = callback();
    if (typeof token !== 'string' || token.length === 0) return null;
    if (!current(operation)) { cancel(token);return null; }
    return token;
  }

  const engine = Object.freeze({
    context,
    read: ui => readNative(() => ports.read(ui), emptySnapshot),
    menu: menu => readNative(() => ports.menu(menu), null),
    visibilityVariables: (query, sourceId) => readNative(() => ports.visibilityVariables(query, sourceId), emptyCatalog),
    parse: parseInspectorNumericExpression,
    format: (target, value) => ports.format(target, value),
    begin(target, kind, operation) {
      const token = beginNative(() => ports.begin(target, kind, operation),
        orphan => ports.finish(orphan, 'cancel', operation), operation);
      if (token) numericToken = token;
      return token;
    },
    preview(token, value, operation) {
      return token === numericToken && current(operation)
        && ports.preview(token, value, operation) === true && current(operation);
    },
    finish(token, phase, operation) {
      if (token !== numericToken || !['commit', 'cancel'].includes(phase)) return false;
      numericToken = null;
      const actualPhase = phase === 'commit' && current(operation) ? 'commit' : 'cancel';
      const accepted = ports.finish(token, actualPhase, operation) === true;
      // Retirement still forwards exact-token cancellation for owned rollback;
      // it can never turn an obsolete requested commit into a successful one.
      return accepted && actualPhase === phase && (phase === 'cancel' || current(operation));
    },
    completion(token) {
      return readNative(() => {
        const value = ports.completion(token);
        if (!value || !statuses.has(value.status) || typeof value.acknowledged !== 'boolean'
          || typeof value.wrote !== 'boolean') return null;
        return Object.freeze({ status: value.status, acknowledged: value.acknowledged, wrote: value.wrote });
      }, null);
    },
    beginBlend(operation) {
      const token = beginNative(() => ports.beginBlend(operation),
        orphan => ports.cancelBlend(orphan, operation), operation);
      if (token) blendToken = token;
      return token;
    },
    chooseBlend(token, mode, operation) {
      if (token !== blendToken || !current(operation)) return false;
      const accepted = ports.chooseBlend(token, mode, operation) === true;
      if (accepted) blendToken = null;
      return accepted && current(operation);
    },
    cancelBlend(token, operation) {
      if (token !== blendToken) return false;
      blendToken = null;
      return ports.cancelBlend(token, operation) === true;
    },
    execute(command, operation) {
      if (!current(operation)) return false;
      const transfersDestination = ['open-variable-source', 'apply-variable-property', 'history'].includes(command?.kind);
      const accepted = ports.execute(command, operation) === true;
      // A manager or history owner can deliberately retire the old selection.
      // Its true acknowledgement must survive that handoff; the store's focus
      // lease still rejects restoration to the retired origin. Record commands
      // retain the post-call fence and cannot borrow this destination exception.
      return accepted && (transfersDestination || current(operation));
    },
    uiChanged(ui, operation) {
      // Disclosure is UI state and remains available for a readonly selection.
      const before = context();
      if (before.available && sameContext(before, operation) && operation?.isCurrent?.() === true
        && sameContext(before, context())) ports.uiChanged(ui, operation);
    },
  });

  function connect() {
    if (connected) return ownsBridge();
    if (!surface()) return false;
    if (!editorUi || bridgeMethods.some(name => typeof editorUi[name] !== 'function'))
      throw new Error('Inspector Appearance UI is unavailable. Refresh the editor.');
    for (const name of nativeMethods) {
      if (typeof ports[name] !== 'function') throw new TypeError(`Inspector Appearance requires ${name}`);
    }
    connected = true;
    owners.set(editorUi, owner);
    try { editorUi.connectInspectorAppearance(engine); }
    catch (error) {
      if (ownsBridge()) owners.delete(editorUi);
      disposed = true;
      throw error;
    }
    return ownsBridge();
  }

  connect();
  return Object.freeze({
    publish() { if (!disposed && connect()) editorUi.publishInspectorAppearance(); },
    readUi() { return !disposed && connect() ? editorUi.readInspectorAppearanceUi() : emptyUi; },
    changeUi(change) {
      if (disposed || !connect() || typeof change?.individualCornersOpen !== 'boolean') return false;
      return editorUi.changeInspectorAppearanceUi(Object.freeze({ individualCornersOpen: change.individualCornersOpen })) === true;
    },
    cancelInteractions() {
      if (!disposed && ownsBridge()) editorUi.cancelInspectorAppearanceInteractions();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (ownsBridge()) {
        try { editorUi.disconnectInspectorAppearance(); }
        finally { if (ownsBridge()) owners.delete(editorUi); }
      }
    },
  });
}

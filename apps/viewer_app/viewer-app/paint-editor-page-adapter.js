import { createPaintEditorEngine } from './paint-editor-engine.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import { createPaintEditorAuxiliaryPlan } from './paint-editor-auxiliary-plan.js';
import { createPaintEditorAuxiliaryInstaller } from './paint-editor-auxiliary-install.js';
import { paintEditorControlAllowed, paintEditorControlValue, paintEditorPureCommandAllowed } from './paint-editor-control-policy.js';

/** Page entrance to the shared picker. The actual mutable Page, its write epoch,
 * captured dependencies and native history receipts never enter Zustand. Native
 * history is adopted only after the silent auxiliary write is acknowledged.
 * Input Escape keeps accepted color previews; pointer cancellation restores only
 * the captured background fields through the same acknowledgement protocol. */
export function createPagePaintEditorAdapter(native) {
  for (const name of ['getContext', 'presentation', 'readUi', 'publish', 'version', 'installRecord', 'canSampleColor',
    'beginEdit', 'captureEdit', 'acceptEdit', 'rejectEdit', 'cancelEdit', 'releaseEdit', 'withWrite']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Page paint adapter requires ${name}`);
  }
  let targets, active = null, openingRevision = 0, openToken = null, disposed = false;
  const readSource = (...args) => targets.readSource(...args), readSlot = (...args) => targets.readSlot(...args);
  const dependencies = createInspectorPaintDependencies({ ...native, readPage: native.readPageRecord, readSource, readSlot });
  targets = createInspectorPaintTargets({ ...native, dependencies: dependencies.dependencies });
  const values = createPaintEditorValues(native), plan = createPaintEditorAuxiliaryPlan({ ...native, readSource, readSlot });
  const auxiliaryInstall = createPaintEditorAuxiliaryInstaller({ ...native, readSource, readSlot });
  const source = snapshot => snapshot.slots.length === 1 && snapshot.sources.find(entry => entry.owner === 'page'
    && entry.id === snapshot.context.pageId && entry.id === snapshot.slots[0].id);
  const sourceCurrent = snapshot => snapshot.sources.every(entry => {
    const live = readSource(entry.owner, entry.id, snapshot.context);
    return live?.record === entry.record && live.version === entry.version;
  });
  function project(snapshot, target, ui, options) {
    const prepared = dependencies.projectInput(snapshot, target, options);
    if (!prepared) return null;
    const view = createPaintEditorPresentation(native.presentation(prepared.resources)).read(prepared.input, ui);
    return view && options.isCurrent() ? Object.freeze({ ...view,
      color: Object.freeze({ ...view.color, eyedropper: view.color.eyedropper && native.canSampleColor() }) }) : null;
  }
  function install(snapshot, prepared, protocol, lifecycle) {
    if (lifecycle.handle && lifecycle.handle !== active) return false;
    const receipt = native.captureEdit(snapshot, prepared, lifecycle);
    if (!receipt || !protocol.isCurrent()) return false;
    let accepted = false;
    try {
      accepted = auxiliaryInstall(snapshot, prepared, protocol, lifecycle) === true
        && native.acceptEdit(receipt, prepared, lifecycle) === true;
      return accepted;
    } finally { if (!accepted) native.rejectEdit(receipt, prepared, lifecycle); }
  }
  const engine = createPaintEditorEngine({
    capture: { getContext: native.getContext, resolveTarget: targets.resolveTarget, readSource, readSlot,
      cloneRecord: native.cloneRecord, report: native.report,
      canUse(snapshot, intent) {
        if (snapshot.request.collection !== 'pageBackground' || snapshot.request.index !== 0
          || !source(snapshot) || snapshot.slots[0].owner !== 'page') return false;
        if (intent === 'inspect') return true;
        if (!snapshot.context.editable) return false;
        if (intent.kind === 'finish') return true;
        if (intent.kind === 'request') return intent.request === 'eyedropper' && native.canSampleColor();
        const view = project(snapshot, snapshot.request, native.readUi(), { isCurrent: () => sourceCurrent(snapshot) });
        if (!view) return false;
        if (['begin', 'preview'].includes(intent.kind)) return paintEditorControlAllowed(view, intent);
        return intent.kind === 'execute' && intent.command === 'swatch' && paintEditorPureCommandAllowed(view, intent);
      } },
    values, readUi: native.readUi, project,
    initialUi: () => ({ tab: 'custom', model: 'hex', activeGradientStop: 0, gradientStopColorOpen: null }),
    planRecords: () => null, planAuxiliary: plan, install,
    begin(snapshot, target, control, kind) {
      if (active) return null;
      const view = project(snapshot, target, native.readUi(), { isCurrent: () => sourceCurrent(snapshot) });
      const value = paintEditorControlValue(view, control);
      if (value == null) return null;
      const handle = native.beginEdit(snapshot, control, kind);
      if (!handle) return null;
      active = handle;return { handle, value: String(value) };
    },
    finish(snapshot, handle, reason, protocol) {
      if (active !== handle) return { status: 'rejected', accepted: false };
      const cancel = handle.kind === 'pointer' && ['cancel', 'pointer-cancel', 'escape'].includes(reason);
      const accepted = cancel ? native.cancelEdit(snapshot, handle, protocol, { readSource, readSlot }) === true
        : protocol.acceptUnchanged() === true;
      if (!accepted) return { status: 'rejected', accepted: false };
      active = null;native.releaseEdit(handle);
      return { status: cancel ? 'cancelled' : handle.wrote ? 'committed' : 'unchanged', accepted: true };
    },
    releaseGesture(handle) { if (active === handle) active = null;native.releaseEdit(handle); },
    publish: native.publish,
    async request(snapshot, target, request, operation) {
      if (request.kind !== 'eyedropper' || !native.canSampleColor() || !operation.isCurrent()) return null;
      const sampled = await native.sampleColor(operation);
      return operation.isCurrent() && typeof sampled?.sRGBHex === 'string' ? { color: sampled.sRGBHex } : null;
    },
    commitRequest(snapshot, target, request, result, protocol) {
      return native.withWrite(() => {
        if (request.kind !== 'eyedropper') return false;
        const prepared = plan(snapshot, paint => values.value(paint, { kind: 'field', field: 'hex' }, result.color,
          { collection: 'pageBackground' }), { isCurrent: protocol.isCurrent });
        return !!prepared && (prepared.changed ? install(snapshot, prepared, protocol,
          { kind: 'request', handle: null, request }) : protocol.acceptUnchanged());
      });
    },
    disposeRequest() {}, report: native.report,
  });
  return Object.freeze({ ...engine,
    interaction: () => active?.id || null,
    open(target) {
      const revision = ++openingRevision, context = native.getContext();
      if (disposed || target?.collection !== 'pageBackground' || target.index !== 0 || target.gradientStopIndex !== undefined
        || target.entrance && target.entrance !== 'paint' || !context.available || !context.editable) return null;
      if (openToken) engine.close(openToken, 'replace');
      if (disposed || revision !== openingRevision) return null;
      const token = engine.open(target);
      if (disposed || revision !== openingRevision) return null;
      openToken = token;return token;
    },
    close(token, reason) {
      const owned = openToken === token;
      if (owned) { openingRevision++;openToken = null; }
      engine.close(token, reason);
      if (owned && !openToken && !disposed) native.publish();
    },
    dispose() { disposed = true;openingRevision++;engine.dispose();openToken = null;active = null; },
  });
}

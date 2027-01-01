import { createRecordPaintEditorEngine } from './paint-editor-record-gesture.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import { paintEditorControlAllowed, paintEditorControlValue, paintEditorPureCommandAllowed } from './paint-editor-control-policy.js';
import { paintEditorRecordCollections } from './paint-editor-record-collections.js';

const scopeFields = ['scopeKey', 'documentId', 'actorKey', 'pageId', 'selectionKey', 'routeKey',
  'generation', 'permissionEpoch', 'editorEpoch'];
const scopeKey = scope => JSON.stringify(scopeFields.map(field => scope?.[field]));
const key = value => JSON.stringify([value.owner, value.id]);
const gradients = new Set(['GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND']);
const pureCommands = new Set(['paint-type', 'blend', 'swatch', 'gradient-add', 'gradient-remove',
  'gradient-reverse', 'gradient-rotate', 'media-mode', 'media-rotate', 'pattern-setting']);
let sequence = 0;

/** Ordinary/mixed Fill and Stroke entrance. Unmounted until native ports and
 * all remaining picker domains are wired. No current-selection lookup is used
 * after captureEntrance(target, sectionOperation).
 *
 * Common ports are createNativePaintEditorPorts' dependency/value/projector
 * ports. Record/history/preview ports are createPaintEditorRecordGestures' ports.
 * captureSelection(target,operation) returns {selection,isCurrent} from the
 * original section lease. captureEntrance validates it synchronously and keeps
 * ONE pending private source/slot lease. open requires target.captureToken and
 * consumes it exactly once. releaseEntrance discards an unconsumed handoff;
 * it never closes an already-open editor. entrance is pinned privately because
 * the general capture request intentionally omits UI entrance metadata.
 *
 * Dedicated commands are optional native createCommands({planRecords,install})
 * returning handlers[kind](snapshot,target,
 * command,protocol); they MUST acknowledge or acceptUnchanged themselves.
 * install is the SAME record gesture/history owner. Simple already-bound
 * commands may alternatively be supplied through native.commands.
 * Resource request/commitRequest/disposeRequest are likewise all-or-none.
 * Missing domains project disabled controls where the DTO has a capability;
 * navigation/Shader links still need native handlers before mounting. This is
 * explicit pending parity;
 * they never route to a successful placeholder. Host mounting is not claimed.
 */
export function createRecordPaintEditorAdapter(native) {
  const collections = paintEditorRecordCollections(native?.collections);
  for (const name of ['getContext', 'captureSelection', 'presentation', 'readUi', 'publishUi']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Record paint adapter requires ${name}`);
  }
  let pending = null, active = null, opening = null, disposed = false;
  const report = error => { try { native.report?.(error); } catch {} };
  const readerPorts = createInspectorPaintTargets({ ...native, dependencies: () => null });
  const readSource = (...args) => readerPorts.readSource(...args);
  const readSlot = (...args) => readerPorts.readSlot(...args);
  const sameContext = captured => {
    const current = native.getContext();
    return !disposed && current.available && current.editable === captured.editable && scopeKey(current) === scopeKey(captured);
  };
  function exact(lease) {
    return sameContext(lease.context) && lease.openingCurrent() && lease.resolved.guard?.() !== false
      && lease.resolved.sources.every(source => {
        const live = readSource(source.owner, source.id, lease.context);
        return live?.record === source.record && live.version === source.version;
      }) && lease.resolved.slots.every(slot => {
        const source = lease.resolved.sources.find(value => key(value) === key(slot));
        const live = readSlot(source, slot, lease.context);
        return live?.exists === slot.exists && live?.item === slot.item && live?.version === slot.version;
      }) && sameContext(lease.context);
  }
  function captureEntrance(target, operation) {
    pending = null;
    if (disposed || !collections.has(target?.collection)
      || !Number.isSafeInteger(target.index) || target.index < 0
      || target.collection === 'selectionColors' && (target.index !== 0 || typeof target.key !== 'string' || !target.key)
      || !['paint', 'apply-style'].includes(target.entrance || 'paint')
      || typeof operation?.isCurrent !== 'function' || !operation.isCurrent()) return null;
    const context = Object.freeze({ ...native.getContext() });
    if (!context.available) return null;
    try {
      const captured = native.captureSelection(target, operation);
      const selection = captured?.selection;
      if (!selection?.primary || !Array.isArray(selection.entries) || !selection.entries.length
        || typeof captured.isCurrent !== 'function' || !captured.isCurrent()
        || selection.entries.some(entry => entry.layerVirtual)
        || !operation.isCurrent() || !sameContext(context)) return null;
      // Copy descriptors, retaining canonical record references only privately.
      const entries = selection.entries.map(entry => Object.freeze({ ...entry }));
      const primary = entries.find(entry => entry.owner === selection.primary.owner
        && entry.sourceId === selection.primary.sourceId && entry.record === selection.primary.record);
      if (!primary) return null;
      const pinnedSelection = Object.freeze({ ...selection, entries: Object.freeze(entries), primary });
      const lease = { token: `paint-entrance:${++sequence}`, target: Object.freeze({ collection: target.collection,
        index: target.index, entrance: target.entrance || 'paint',
        ...(target.collection === 'selectionColors' ? { key: target.key } : {}) }), context,
      primary: Object.freeze({ owner: primary.owner, id: primary.sourceId }), dependencies: null, resolved: null,
      editable: context.editable && !entries.some(entry => entry.locked || entry.record?.locked),
      openingCurrent: () => captured.isCurrent() && operation.isCurrent() };
      const deps = createInspectorPaintDependencies({ ...native, readPage: native.readPageRecord, readSource, readSlot,
        capturePrimary: () => lease.primary });
      const targets = createInspectorPaintTargets({ ...native, dependencies: deps.dependencies,
        selectedInspectorSelectionModel: () => pinnedSelection });
      lease.dependencies = deps;
      lease.resolved = targets.resolveTarget(lease.target, context);
      if (!lease.resolved || !exact(lease) || !captured.isCurrent() || !operation.isCurrent()) return null;
      pending = lease;
      return lease.token;
    } catch (error) { report(error);return null; }
  }
  let commandHandlers = native.commands || {};
  if (Object.keys(commandHandlers).length && typeof native.commandAllowed !== 'function') {
    throw new TypeError('Record paint commands require commandAllowed');
  }
  const dedicated = kind => typeof commandHandlers[kind] === 'function';
  const resourcePorts = ['request', 'commitRequest', 'disposeRequest'].every(name => typeof native[name] === 'function');
  if (resourcePorts && typeof native.requestAllowed !== 'function') {
    throw new TypeError('Record paint resources require requestAllowed');
  }
  function project(snapshot, target, ui, options) {
    const lease = active;
    if (!lease) return null;
    const prepared = lease.dependencies.projectInput(snapshot, { ...target, entrance: lease.target.entrance },
      { ...options, ...(lease.target.collection === 'selectionColors' ? { selectionStyle: lease.resolved.selectionStyle } : {}) });
    if (!prepared) return null;
    prepared.input.editable = prepared.input.editable && lease.editable;
    const view = createPaintEditorPresentation(native.presentation(prepared.resources)).read(prepared.input, ui);
    if (!view || !options.isCurrent()) return null;
    // Preserve the real view but never advertise a native command we do not own.
    return Object.freeze({ ...view,
      create: Object.freeze({ ...view.create, enabled: view.create.enabled && dedicated('create-definition') }),
      color: Object.freeze({ ...view.color, eyedropper: view.color.eyedropper && resourcePorts
        && native.canSampleColor?.() === true }),
      contrast: Object.freeze({ ...view.contrast, autocorrect: view.contrast.autocorrect && dedicated('contrast-autocorrect') }),
      media: view.media && Object.freeze({ ...view.media, upload: view.media.upload && resourcePorts,
        makeImage: view.media.makeImage && dedicated('make-image') }),
      pattern: view.pattern && Object.freeze({ ...view.pattern, sourceEnabled: view.pattern.sourceEnabled && dedicated('pattern-pick-source') }),
      shader: Object.freeze({ ...view.shader, createVisible: view.shader.createVisible && dedicated('shader-action'),
        presets: Object.freeze(view.shader.presets.map(row => Object.freeze({ ...row, enabled: row.enabled && dedicated('shader-preset') }))) }),
      libraries: Object.freeze({ ...view.libraries,
        variableGroups: Object.freeze(view.libraries.variableGroups.map(group => Object.freeze({ ...group,
          rows: Object.freeze(group.rows.map(row => Object.freeze({ ...row, enabled: row.enabled && dedicated('library-selection')
            && (native.libraryVariableAllowed?.(prepared.resources, row) ?? true) }))) }))),
        styleRows: Object.freeze(view.libraries.styleRows.map(row => Object.freeze({ ...row,
          enabled: row.enabled && dedicated('library-selection') && (native.libraryStyleAllowed?.(prepared.resources, row) ?? true) }))),
      }),
    });
  }
  function currentSnapshot(snapshot) {
    return active && sameContext(snapshot.context) && snapshot.sources.every(source => {
      const live = readSource(source.owner, source.id, snapshot.context);
      return live?.record === source.record && live.version === source.version;
    });
  }
  function targetFor(snapshot, descriptor) {
    return { ...active.target, ...(Number.isInteger(descriptor.gradientStopIndex)
      ? { gradientStopIndex: descriptor.gradientStopIndex } : {}) };
  }
  function viewFor(snapshot, descriptor) {
    return project(snapshot, targetFor(snapshot, descriptor), native.readUi(), { isCurrent: () => !!currentSnapshot(snapshot) });
  }
  function canInspect(snapshot, intent) {
    if (!active || !collections.has(snapshot.request.collection)
      || intent?.kind !== 'execute' || intent.gradientStopIndex !== undefined
      || active.target.gradientStopIndex !== undefined || typeof native.canInspect !== 'function') return false;
    const view = viewFor(snapshot, intent);
    if (!view || !currentSnapshot(snapshot)) return false;
    const eligible = intent.command === 'select-tab'
      ? view.tabs.some(tab => tab.value === intent.tab && tab.enabled)
      : intent.command === 'open-definition' && intent.entryType === 'style' && dedicated(intent.command)
        && view.libraries.styleRows.some(row => row.id === intent.id && row.provider);
    return eligible && native.canInspect(snapshot, intent, view) === true && !!currentSnapshot(snapshot);
  }
  function canUse(snapshot, intent) {
    if (!active || !collections.has(snapshot.request.collection)) return false;
    if (intent === 'inspect') return true;
    if (!snapshot.context.editable || !active.editable) return false;
    if (intent.kind === 'finish') return true;
    if (intent.kind === 'request') return resourcePorts && native.requestAllowed?.(snapshot, intent) === true;
    const view = viewFor(snapshot, intent);
    if (!view) return false;
    if (intent.kind === 'begin' || intent.kind === 'preview') return paintEditorControlAllowed(view, intent);
    if (intent.kind !== 'execute') return false;
    if (intent.command === 'select-tab' || intent.command === 'gradient-select') return paintEditorPureCommandAllowed(view, intent);
    if (dedicated(intent.command)) return native.commandAllowed?.(snapshot, intent, view) === true;
    if (!pureCommands.has(intent.command)) return false;
    return paintEditorPureCommandAllowed(view, intent);
  }
  function initialValue(snapshot, target, control) {
    if (!control) return '';
    return paintEditorControlValue(viewFor(snapshot, control), control);
  }
  function stopIdentity(snapshot, index) {
    if (typeof native.readGradientStop === 'function') return native.readGradientStop(snapshot, index, active.primary);
    const slot = snapshot.slots.find(value => key(value) === key(active.primary)), paint = slot?.item;
    if (!paint || !gradients.has(String(paint.type).toUpperCase())) return null;
    const raw = (paint.gradientStops || paint.stops)?.[index], normalized = native.gradientStopsForPaint(paint)[index];
    return raw && normalized && Number(raw.position) === normalized.position && raw.color === normalized.color ? raw : null;
  }
  const engine = createRecordPaintEditorEngine({ native: { ...native, readSource, readSlot, initialValue,
    primary: () => active?.primary }, engine: {
    capture: { getContext: native.getContext, readSource, readSlot, cloneRecord: native.cloneRecord, canUse, canInspect,
      resolveTarget(request, context) {
        const lease = opening;
        return lease && lease.target.collection === request.collection && lease.target.index === request.index
          && scopeKey(context) === scopeKey(lease.context) && exact(lease) ? lease.resolved : null;
      }, report: native.report },
    values: createPaintEditorValues(native), readUi: native.readUi, project, readGradientStop: stopIdentity,
    ...(native.definition ? { definition: native.definition } : {}),
    ...(native.navigation ? { navigation: native.navigation } : {}),
    initialUi(snapshot, target) {
      const paint = snapshot.slots.find(slot => key(slot) === key(active.primary))?.item;
      return native.initialUi?.(snapshot, target, paint) || {};
    },
    ...(typeof native.createCommands === 'function' ? {
      createCommands(ports) {
        commandHandlers = { ...commandHandlers, ...native.createCommands({ ...ports,
          projectInput: (snapshot, target, options) => active?.dependencies.projectInput(snapshot,
            { ...target, entrance: active.target.entrance }, { ...options,
              ...(active.target.collection === 'selectionColors' ? { selectionStyle: active.resolved.selectionStyle } : {}) }) || null,
          transferDependencies: (snapshot, options) => active?.dependencies.transfer(snapshot, options) || null,
        }) };
        if (Object.keys(commandHandlers).length && typeof native.commandAllowed !== 'function') {
          throw new TypeError('Record paint commands require commandAllowed');
        }
        return commandHandlers;
      },
    } : { commands: commandHandlers }),
    ...(resourcePorts ? { request: native.request, commitRequest: native.commitRequest, disposeRequest: native.disposeRequest } : {}),
    report: native.report,
  } });
  return Object.freeze({ ...engine, captureEntrance,
    hasCurrentEntrance(collection, index) {
      return !!active && active.target.collection === collection && active.target.index === index
        && !!active.editorToken && engine.isCurrent(active.editorToken);
    },
    releaseEntrance(token) { if (pending?.token === token) pending = null; },
    open(target) {
      const lease = pending;pending = null;
      if (!lease || target?.captureToken !== lease.token || target.collection !== lease.target.collection
        || lease.target.collection === 'selectionColors' && target.key !== lease.target.key
        || target.index !== lease.target.index || (target.entrance || 'paint') !== lease.target.entrance || !exact(lease)) return null;
      active = lease;opening = lease;
      try {
        const token = engine.open({ ...lease.target, ...(target.gradientStopIndex === undefined ? {} : { gradientStopIndex: target.gradientStopIndex }) });
        if (!token) { if (active === lease) active = null;return null; }
        lease.editorToken = token;return token;
      } finally { if (opening === lease) opening = null; }
    },
    close(token, reason) { const lease = active;engine.close(token, reason);if (active === lease && lease?.editorToken === token) active = null; },
    dispose() { pending = null;engine.dispose();active = null;disposed = true; },
  });
}

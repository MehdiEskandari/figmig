import { createPaintEditorEngine } from './paint-editor-engine.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import { createPaintEditorAuxiliaryPlan } from './paint-editor-auxiliary-plan.js';
import { createPaintEditorAuxiliaryInstaller } from './paint-editor-auxiliary-install.js';
import { paintEditorControlAllowed, paintEditorControlValue, paintEditorPureCommandAllowed } from './paint-editor-control-policy.js';

const collection = 'designPencilStrokes';
const gradients = new Set(['GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND']);

/** Captured native Pencil paint STACK entrance to the shared picker. The backing
 * array, exact slot and complete definition/page dependencies are private native
 * identities. Accepted tool previews configure future drawing immediately;
 * Escape/retirement release resources and never create document history or undo
 * accepted preferences. Initialization is restricted to open-before-capture.
 *
 * This adapter is prepared before the UI cutover. Definition/navigation/media
 * namespaces must be supplied by their actual native owners before mounting;
 * missing commands are rejected and projected disabled, never delegated to an
 * unrelated current selection or reported as placeholder success.
 */
export function createPencilPaintEditorAdapter(native) {
  for (const name of ['getContext', 'initialize', 'presentation', 'readUi', 'publish', 'version', 'installRecord', 'variantForTarget']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Pencil paint adapter requires ${name}`);
  }
  let targets, activeTarget = null, openToken = null, disposed = false, openingRevision = 0;
  const readSource = (...args) => targets.readSource(...args), readSlot = (...args) => targets.readSlot(...args);
  const dependencies = createInspectorPaintDependencies({ ...native, readPage: native.readPageRecord, readSource, readSlot });
  targets = createInspectorPaintTargets({ ...native, dependencies: dependencies.dependencies });
  const values = createPaintEditorValues(native), plan = createPaintEditorAuxiliaryPlan({ ...native, readSource, readSlot });
  const install = createPaintEditorAuxiliaryInstaller({ ...native, readSource, readSlot });
  const handles = new Set();
  const sourceCurrent = snapshot => snapshot.sources.every(source => {
    const value = readSource(source.owner, source.id, snapshot.context);
    return value?.record === source.record && value.version === source.version;
  });
  const backing = snapshot => snapshot.slots.length === 1 && snapshot.sources.find(source =>
    source.owner === 'tool' && source.id === native.pencilToolId && source.id === snapshot.slots[0].id);
  function installPlan(snapshot, prepared, protocol, lifecycle) {
    if (lifecycle?.handle && !handles.has(lifecycle.handle)) return false;
    const accepted = install(snapshot, prepared, protocol, lifecycle);
    if (accepted && lifecycle?.handle) lifecycle.handle.wrote = true;
    return accepted;
  }
  const commands = native.createCommands?.({ readSource, readSlot, values, planAuxiliary: plan,
    install: installPlan, projectInput: dependencies.projectInput, transferDependencies: dependencies.transfer }) || {};
  if (Object.keys(commands).length && typeof native.commandAllowed !== 'function') throw new TypeError('Pencil paint commands require commandAllowed');
  const dedicated = kind => typeof commands[kind] === 'function';
  const resourcePorts = ['requestAllowed', 'request', 'commitRequest', 'disposeRequest'].every(name => typeof native[name] === 'function');
  function project(snapshot, target, ui, options) {
    const prepared = dependencies.projectInput(snapshot, target, options);
    if (!prepared) return null;
    const variant = target.gradientStopIndex === undefined
      ? native.variantForTarget(snapshot, target, prepared.resources) : prepared.input.variantOverride;
    if (!variant || typeof variant !== 'object' || !options.isCurrent()) return null;
    const view = createPaintEditorPresentation(native.presentation(prepared.resources)).read({ ...prepared.input,
      variantOverride: variant }, ui);
    if (!view || !options.isCurrent()) return null;
    return Object.freeze({ ...view,
      create: Object.freeze({ ...view.create, enabled: view.create.enabled && dedicated('create-definition') && !!native.definition }),
      color: Object.freeze({ ...view.color, eyedropper: view.color.eyedropper && resourcePorts && native.canSampleColor?.() === true }),
      contrast: Object.freeze({ ...view.contrast, autocorrect: view.contrast.autocorrect && dedicated('contrast-autocorrect') }),
      media: view.media && Object.freeze({ ...view.media, upload: view.media.upload && resourcePorts, makeImage: view.media.makeImage && dedicated('make-image') }),
      pattern: view.pattern && Object.freeze({ ...view.pattern, sourceEnabled: view.pattern.sourceEnabled && dedicated('pattern-pick-source') }),
      shader: Object.freeze({ ...view.shader, createVisible: view.shader.createVisible && dedicated('shader-action'),
        presets: Object.freeze(view.shader.presets.map(row => Object.freeze({ ...row, enabled: row.enabled && dedicated('shader-preset') }))) }),
      libraries: Object.freeze({ ...view.libraries,
        variableGroups: Object.freeze(view.libraries.variableGroups.map(group => Object.freeze({ ...group,
          rows: Object.freeze(group.rows.map(row => Object.freeze({ ...row, enabled: row.enabled && dedicated('library-selection') }))) }))),
        styleRows: Object.freeze(view.libraries.styleRows.map(row => Object.freeze({ ...row, enabled: row.enabled && dedicated('library-selection') }))),
      }),
    });
  }
  const viewFor = (snapshot, intent) => activeTarget && project(snapshot,
    { ...activeTarget, ...(intent.gradientStopIndex === undefined ? {} : { gradientStopIndex: intent.gradientStopIndex }) }, native.readUi(),
    { isCurrent: () => !disposed && sourceCurrent(snapshot) });
  function canUse(snapshot, intent) {
    if (!activeTarget || snapshot.request.collection !== collection || snapshot.request.index !== activeTarget.index || !Array.isArray(backing(snapshot)?.record)
      || snapshot.slots.length !== 1) return false;
    // A complete-stack library apply can deliberately remove the opening row.
    // Keep that exact acknowledged closure inspectable until the typed owner
    // consumes the terminal receipt; it still grants no missing-slot writes.
    if (intent === 'inspect') return true;
    if (!snapshot.slots[0].exists || !snapshot.context.editable) return false;
    if (intent.kind === 'finish') return true;
    if (intent.kind === 'request') return resourcePorts && native.requestAllowed(snapshot, intent) === true;
    const view = viewFor(snapshot, intent);if (!view) return false;
    if (['begin', 'preview'].includes(intent.kind)) return paintEditorControlAllowed(view, intent);
    if (intent.kind !== 'execute') return false;
    if (dedicated(intent.command)) return native.commandAllowed(snapshot, intent, view) === true;
    return paintEditorPureCommandAllowed(view, intent);
  }
  function stopIdentity(snapshot, index) {
    const paint = snapshot.slots[0]?.item;
    if (!paint || !gradients.has(String(paint.type).toUpperCase())) return null;
    const raw = (paint.gradientStops || paint.stops)?.[index], normalized = native.gradientStopsForPaint(paint)[index];
    return raw && normalized && Number(raw.position) === normalized.position && raw.color === normalized.color ? raw : null;
  }
  const engine = createPaintEditorEngine({
    capture: { getContext: native.getContext, resolveTarget: targets.resolveTarget, readSource, readSlot,
      cloneRecord: native.cloneRecord, canUse, report: native.report },
    values, readUi: native.readUi, project, readGradientStop: stopIdentity, commands,
    ...(native.definition ? { definition: native.definition } : {}),
    ...(native.navigation ? { navigation: native.navigation } : {}),
    initialUi(snapshot, target) { return { tab: native.initialTab?.(snapshot, target) || (['apply-style', 'pencil-variable'].includes(target.entrance) ? 'libraries' : 'custom'),
      model: 'hex', activeGradientStop: 0, gradientStopColorOpen: null }; },
    planRecords: () => null, planAuxiliary: plan, install: installPlan,
    begin(snapshot, target, control, kind) {
      const view = project(snapshot, { ...target,
        ...(control.gradientStopIndex === undefined ? {} : { gradientStopIndex: control.gradientStopIndex }) }, native.readUi(),
        { isCurrent: () => sourceCurrent(snapshot) });
      const value = paintEditorControlValue(view, control);if (value == null) return null;
      const handle = { wrote: false, kind, id: backing(snapshot)?.id };
      handles.add(handle);return { handle, value: String(value) };
    },
    finish(snapshot, handle, reason, protocol) {
      if (!handles.delete(handle) || handle.id !== backing(snapshot)?.id) return { status: 'rejected', accepted: false };
      return { status: ['cancel', 'pointer-cancel'].includes(reason) ? 'cancelled' : handle.wrote ? 'committed' : 'unchanged',
        accepted: protocol.acceptUnchanged() };
    },
    releaseGesture: handle => { handles.delete(handle); }, publish: native.publish,
    ...(resourcePorts ? { request: native.request, commitRequest: native.commitRequest, disposeRequest: native.disposeRequest } : {}),
    report: native.report,
  });
  return Object.freeze({ ...engine,
    open(target) {
      if (disposed || target?.collection !== collection || !Number.isSafeInteger(target.index) || target.index < 0
        || !['paint', 'apply-style', 'pencil-variable', 'pencil-detached'].includes(target.entrance || 'paint') || target.entrance === 'apply-style' && target.index !== 0) return null;
      const revision = ++openingRevision;
      const context = native.getContext();if (!context.available || !context.editable) return null;
      if (openToken) engine.close(openToken, 'replace');
      if (disposed || revision !== openingRevision) return null;
      openToken = null;activeTarget = null;
      native.initialize();
      if (disposed || revision !== openingRevision) return null;
      const pinned = Object.freeze({ ...target });activeTarget = pinned;
      const token = engine.open(pinned);
      if (disposed || revision !== openingRevision) return null;
      if (!token) { if (activeTarget === pinned) activeTarget = null;return null; }
      openToken = token;return token;
    },
    close(token, reason) {
      const owned = token === openToken, pinned = activeTarget;
      if (owned) openingRevision++;
      engine.close(token, reason);
      // Finishing a live field can synchronously publish and open a newer
      // entrance. Only the owner we actually closed may be cleared here.
      if (owned && openToken === token && activeTarget === pinned) {
        openToken = null;activeTarget = null;
        if (!disposed) native.publish();
      }
    },
    dispose() { disposed = true;openingRevision++;engine.dispose();openToken = null;activeTarget = null;handles.clear(); },
  });
}

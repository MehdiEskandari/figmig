import { createPaintEditorEngine } from './paint-editor-engine.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';
import { createPaintEditorValues } from './paint-editor-values.js';
import { createPaintEditorPresentation } from './paint-editor-presentation.js';
import { createPaintEditorAuxiliaryPlan } from './paint-editor-auxiliary-plan.js';
import { createPaintEditorAuxiliaryInstaller } from './paint-editor-auxiliary-install.js';

const fields = new Set(['hex', 'css', 'opacity', 'red', 'green', 'blue', 'hue', 'saturation', 'brightness', 'lightness']);
const gradients = new Set(['GRADIENT_LINEAR', 'GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND']);
const key = (owner, id) => JSON.stringify([owner, id]);

/** Draw entrance to the shared engine. No node history, gesture rollback or
 * second picker UI model: accepted previews are the canonical per-tool paint.
 * Native initialization occurs before capture, all subsequent reads use backing
 * drawToolPaints. Field Escape/blur commit previews; pointercancel retains ink.
 *
 * native supplies the existing target/dependency/color/auxiliary ports, plus:
 * initialize(): existing activeDrawPaint (only before capture);
 * presentation(resources): native presentation dependencies rebound to the
 * captured catalog/modes; readUi/publish are the single React store bridge;
 * sampleColor({signal}): actual EyeDropper result or null. EyeDropper absence is
 * projected disabled. version/installRecord are silent native auxiliary seams.
 * getContext must include file/page/tool/route/actor/permission retirement epochs.
 * Host owns anchors, focus, DOM events and observing native lifecycle ingresses.
 */
export function createDrawPaintEditorAdapter(native) {
  for (const name of ['getContext', 'initialize', 'presentation', 'readUi', 'publish', 'version', 'installRecord', 'canSampleColor']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Draw paint adapter requires ${name}`);
  }
  let targets, engine;
  const readSource = (...args) => targets.readSource(...args);
  const readSlot = (...args) => targets.readSlot(...args);
  const dependencies = createInspectorPaintDependencies({ ...native, readPage: native.readPageRecord, readSource, readSlot });
  targets = createInspectorPaintTargets({ ...native, dependencies: dependencies.dependencies });
  const values = createPaintEditorValues(native);
  const plan = createPaintEditorAuxiliaryPlan({ ...native, readSource, readSlot });
  const install = createPaintEditorAuxiliaryInstaller({ ...native, readSource, readSlot });
  const handles = new Set();
  const backing = snapshot => {
    const slot = snapshot.slots[0];
    return slot && snapshot.sources.find(source => source.owner === slot.owner && source.id === slot.id);
  };
  function project(snapshot, target, ui, options) {
    const prepared = dependencies.projectInput(snapshot, target, options);
    if (!prepared) return null;
    const view = createPaintEditorPresentation(native.presentation(prepared.resources)).read(prepared.input, ui);
    if (!view || !options.isCurrent()) return null;
    return native.canSampleColor() ? view : Object.freeze({ ...view,
      color: Object.freeze({ ...view.color, eyedropper: false }) });
  }
  function stopIdentity(snapshot, index) {
    const source = backing(snapshot), paint = source?.record;
    if (!paint || !gradients.has(String(paint.type).toUpperCase())) return null;
    // Tool paint is normalized by its existing owner before capture, so stored
    // stops already have the same order as native gradientStopsForPaint. Pin its
    // actual object, not the normalizer's new stop objects on every read.
    const stops = Array.isArray(paint.gradientStops) ? paint.gradientStops : paint.stops;
    const raw = stops?.[index], normalized = native.gradientStopsForPaint(paint)[index];
    if (!raw || !normalized || Number(raw.position) !== normalized.position || raw.color !== normalized.color) return null;
    return raw;
  }
  function canUse(snapshot, intent) {
    const source = backing(snapshot);
    if (snapshot.request.collection !== 'drawColor' || snapshot.slots.length !== 1 || source?.owner !== 'tool'
      || !['pen', 'brush', 'pencil'].includes(source.id)) return false;
    if (intent === 'inspect') return true;
    if (!snapshot.context.editable) return false;
    const paint = source.record, gradient = gradients.has(String(paint.type).toUpperCase());
    if (intent.kind === 'finish') return true;
    if (intent.kind === 'request') return intent.request === 'eyedropper' && native.canSampleColor();
    if (intent.kind === 'begin' || intent.kind === 'preview') {
      if (intent.control === 'field') return fields.has(intent.field);
      if (['spectrum', 'hue', 'alpha'].includes(intent.control)) return true;
      return gradient && (intent.control === 'gradient-stop' || intent.control === 'gradient-field'
        && ['position', 'color', 'opacity'].includes(intent.field));
    }
    if (intent.kind !== 'execute') return false;
    if (intent.command === 'select-tab') return ['custom', 'libraries'].includes(intent.tab);
    if (intent.command === 'swatch') return typeof intent.color === 'string';
    if (intent.command === 'paint-type') return gradient && gradients.has(intent.value);
    return gradient && ['gradient-select', 'gradient-add', 'gradient-remove', 'gradient-reverse', 'gradient-rotate'].includes(intent.command);
  }
  function begin(snapshot, target, control, kind) {
    const ui = native.readUi(), nested = control.gradientStopIndex ?? target.gradientStopIndex;
    const view = project(snapshot, nested === undefined ? target : { ...target, gradientStopIndex: nested }, ui,
      { isCurrent: () => native.getContext().available && sourceCurrent(snapshot) });
    if (!view) return null;
    let value = '';
    if (control.kind === 'field') {
      const map = { red: 'r', green: 'g', blue: 'b', hue: 'h', saturation: 's', brightness: 'b', lightness: 'l' };
      value = view.color.model.fields.find(field => field.key === (map[control.field] || control.field))?.value;
      if (value == null) return null;
    } else if (control.kind === 'gradient-field') {
      const stop = view.gradient?.stops[control.stopIndex];
      value = stop && ({ position: stop.positionLabel, color: stop.hex, opacity: stop.opacityLabel })[control.field];
      if (value == null) return null;
    }
    const handle = { wrote: false, kind, sourceKey: key(backing(snapshot).owner, backing(snapshot).id) };
    handles.add(handle);return { handle, value: String(value) };
  }
  function sourceCurrent(snapshot) {
    return snapshot.sources.every(source => {
      const current = readSource(source.owner, source.id, snapshot.context);
      return current?.record === source.record && current.version === source.version;
    });
  }
  function installPlan(snapshot, prepared, protocol, lifecycle) {
    if (lifecycle?.handle && !handles.has(lifecycle.handle)) return false;
    const accepted = install(snapshot, prepared, protocol, lifecycle);
    if (accepted && lifecycle?.handle) lifecycle.handle.wrote = true;
    return accepted;
  }
  engine = createPaintEditorEngine({
    capture: { getContext: native.getContext, resolveTarget: targets.resolveTarget, readSource, readSlot,
      cloneRecord: native.cloneRecord, canUse, report: native.report },
    values, readUi: native.readUi, project, readGradientStop: stopIdentity,
    initialUi(snapshot) { return { tab: gradients.has(String(backing(snapshot)?.record.type).toUpperCase()) ? 'libraries' : 'custom',
      model: 'hex', activeGradientStop: 0, gradientStopColorOpen: null }; },
    planRecords: () => null, planAuxiliary: plan, install: installPlan, begin,
    finish(snapshot, handle, reason, protocol) {
      if (!handles.delete(handle) || handle.sourceKey !== key(backing(snapshot)?.owner, backing(snapshot)?.id)) return { status: 'rejected', accepted: false };
      return { status: ['cancel', 'pointer-cancel'].includes(reason) ? 'cancelled' : handle.wrote ? 'committed' : 'unchanged',
        accepted: protocol.acceptUnchanged() };
    },
    releaseGesture(handle) { handles.delete(handle); },
    publish: native.publish,
    async request(snapshot, target, request, operation) {
      if (request.kind !== 'eyedropper' || !native.canSampleColor() || typeof native.sampleColor !== 'function'
        || !operation.isCurrent()) return null;
      const result = await native.sampleColor(operation);
      return operation.isCurrent() && typeof result?.sRGBHex === 'string' ? Object.freeze({ color: result.sRGBHex }) : null;
    },
    commitRequest(snapshot, target, request, prepared, protocol) {
      if (request.kind !== 'eyedropper') return false;
      const planned = plan(snapshot, paint => values.value(paint, { kind: 'field', field: 'hex' }, prepared.color,
        { collection: 'drawColor', gradientStopIndex: request.gradientStopIndex }), { isCurrent: protocol.isCurrent });
      return !!planned && (planned.changed ? installPlan(snapshot, planned, protocol, { kind: 'request', handle: null, request }) : protocol.acceptUnchanged());
    },
    disposeRequest() { /* EyeDropper returns scalar color; it owns no transferred resources. */ },
    report: native.report,
  });
  let openToken = null;
  return Object.freeze({ ...engine,
    open(target) {
      const context = native.getContext();
      if (target?.collection !== 'drawColor' || target.index !== 0 || !context.available || !context.editable) return null;
      native.initialize();
      const token = engine.open(target);
      if (token) openToken = token;
      return token;
    },
    close(token, reason) {
      const owned = openToken === token;
      if (owned) openToken = null;
      engine.close(token, reason);
      // An idle close has no gesture publication. The native toolbar still
      // needs its expanded state refreshed, without overriding a newer opener.
      if (owned && openToken === null) native.publish();
    },
    dispose() { openToken = null;engine.dispose();handles.clear(); },
  });
}

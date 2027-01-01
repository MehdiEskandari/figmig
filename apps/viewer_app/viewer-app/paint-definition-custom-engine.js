import { createPaintEditorAuxiliaryPlan } from './paint-editor-auxiliary-plan.js';

let sequence = 0;
const fields = { red: 'r', green: 'g', blue: 'b', hue: 'h', saturation: 's', brightness: 'b', lightness: 'l' };
const reject = () => ({ status: 'rejected', accepted: false });

/** PaintEditorEngine for the creation dialog's private Custom draft only.
 * The same definition lifecycle owns the draft; this adapter owns no UI model,
 * document history or live selection. Root injects the REAL values and scalar
 * projector over captured definition resources. Native auxiliary plan supplies
 * draft alpha/binding/stack policy, exactly as the old styleVariableDraft writer.
 *
 * native: {lifecycle, auxiliary (existing native helper ports), values,
 * readUi(token), project(privateDraft,ui), allowed(view,intent), report?}.
 * Optional request(privateDraft,request,{signal,isCurrent}) resolves an actual
 * native resource to a values-compatible {valid,nextPaint}; no resource request
 * is reported accepted without a guarded draft install. Optional acceptRequest
 * stages private media mappings around that exact synchronous draft install.
 * Optional command returns a native paint plan or an acknowledged no-write UI
 * result (for the existing hint/pattern arm); it never owns canonical UI state.
 * Async checkpoints pin
 * exact definition snapshot, draft, paint and revision before awaiting.
 *
 * captureCustom(definitionToken) belongs to lifecycle. open consumes that ticket
 * once. close releases only Custom; alias-close is a separate definition intent.
 * Native draft writes are immediate: field Escape/blur and pointer cancellation
 * retain acknowledged draft changes, while final definition Cancel discards the
 * whole draft. Those draft changes create no consumer/definition history.
 */
export function createPaintDefinitionCustomEngine(native) {
  const lifecycle = native.lifecycle;
  for (const name of ['consumeCustom', 'readCustom', 'applyCustom', 'releaseCustom', 'command']) {
    if (typeof lifecycle?.[name] !== 'function') throw new TypeError(`Definition Custom requires lifecycle.${name}`);
  }
  for (const name of ['readUi', 'project', 'allowed']) if (typeof native[name] !== 'function') throw new TypeError(`Definition Custom requires ${name}`);
  if (typeof native.values?.value !== 'function' || typeof native.values?.command !== 'function') throw new TypeError('Definition Custom requires native values');
  let active = null, gesture = null, disposed = false;
  const controllers = new Set();
  const abort = () => { for (const controller of controllers) controller.abort();controllers.clear(); };
  const read = token => active?.token === token ? lifecycle.readCustom(active.ticket) : null;
  function current(token, operation) {
    return !disposed && !!read(token) && (!operation || operation.editorToken === token && !operation.signal?.aborted && operation.isCurrent() === true) && !!read(token);
  }
  function retire(token) {
    if (active?.token !== token) return;
    const ticket = active.ticket;active = null;gesture = null;abort();lifecycle.releaseCustom(ticket);
  }
  const context = (ui, control = {}) => ({ collection: 'styleVariableDraft', model: ui?.model || 'hex',
    activeGradientStop: ui?.activeGradientStop || 0, gradientStopIndex: control.gradientStopIndex });
  function auxiliarySnapshot(token, draft) {
    return { request: { collection: 'styleVariableDraft', index: 0 }, context: draft.snapshot.context,
      sources: [{ owner: 'draft', id: token, record: draft.draft, version: draft.version }],
      slots: [{ owner: 'draft', id: token, collection: 'styleVariableDraft', index: 0, exists: true, item: draft.paint, version: draft.version }] };
  }
  const auxiliary = createPaintEditorAuxiliaryPlan({ ...native.auxiliary,
    readSource(_owner, id) { const value = read(id);return value && { record: value.draft, version: value.version }; },
    readSlot(source) { const value = read(source.id);return value && { exists: true, item: value.paint, version: value.version }; },
  });
  function view(token, intent = {}) {
    const before = read(token);if (!before) return null;
    const result = native.project(before, native.readUi(token), Number.isInteger(intent.gradientStopIndex) ? { gradientStopIndex: intent.gradientStopIndex } : {});
    return current(token) && read(token)?.version === before.version ? result : null;
  }
  function apply(token, outcome, operation) {
    if (!outcome?.valid || !outcome.nextPaint || !current(token, operation)) return false;
    const before = read(token), same = () => current(token, operation) && read(token)?.version === before.version && read(token)?.paint === before.paint;
    const plan = auxiliary(auxiliarySnapshot(token, before), () => outcome, { isCurrent: same });
    if (!plan || !same()) return false;
    if (!plan.changed) return current(token, operation);
    const ticket = active.ticket;
    if (!lifecycle.applyCustom(ticket, before, plan) || !current(token, operation)) return false;
    abort();return true;
  }
  function fieldValue(projection, control) {
    if (control.kind === 'field') {
      if (control.field === 'scale') return projection.media?.tileScale.visible ? String(projection.media.tileScale.value) : null;
      return projection.color?.model.fields.find(field => field.key === (fields[control.field] || control.field))?.value;
    }
    if (control.kind === 'gradient-field') {
      const stop = projection.gradient?.stops.find(row => row.index === control.stopIndex);
      return stop && ({ color: stop.hex, position: stop.positionLabel, opacity: stop.opacityLabel })[control.field];
    }
    if (control.kind === 'media-adjustment') {
      const field = projection.media?.adjustments.find(row => row.key === control.field);
      return field ? String(field.value) : null;
    }
    if (control.kind === 'pattern-field') return projection.pattern?.fields.find(row => row.key === control.field)?.value;
    return '';
  }
  const api = {
    open(target) {
      if (disposed || target?.collection !== 'styleVariableDraft' || target.index !== 0 || typeof target.captureToken !== 'string') return null;
      const ticket = lifecycle.consumeCustom(target.captureToken);if (!ticket) return null;
      if (active) retire(active.token);
      const token = `paint-definition-custom-editor:${++sequence}`;active = { token, ticket };
      return current(token) ? token : null;
    },
    isCurrent: token => current(token),
    read: (token, ui) => {
      const before = read(token);if (!before) return null;
      const result = native.project(before, ui);
      return current(token) && read(token)?.version === before.version ? result : null;
    },
    readNested(token, ui, gradientStopIndex) {
      const before = read(token);
      if (!before || !Number.isSafeInteger(gradientStopIndex) || gradientStopIndex < 0
        || !String(before.paint.type).startsWith('GRADIENT') || !native.auxiliary.gradientStopsForPaint(before.paint)[gradientStopIndex]) return null;
      const result = native.project(before, ui, { gradientStopIndex });
      return current(token) && read(token)?.version === before.version ? result : null;
    },
    close: token => retire(token),
    dispose() { disposed = true;if (active) retire(active.token);else abort(); },
    begin(token, control, kind, operation) {
      if (!['field', 'pointer'].includes(kind) || gesture || !current(token, operation)) return null;
      const projection = view(token, control);
      if (!projection || native.allowed(projection, { ...control, kind: 'control', control: control.kind }) !== true || !current(token, operation)) return null;
      const value = fieldValue(projection, control);
      if (value == null) return null;
      gesture = { token: `paint-definition-custom-gesture:${++sequence}`, editorToken: token, control: { ...control }, wrote: false };
      return { token: gesture.token, value: String(value) };
    },
    preview(token, interaction, value, operation) {
      if (gesture?.token !== interaction || gesture.editorToken !== token || !current(token, operation)) return { valid: false, accepted: false };
      const own = gesture, before = read(token), ui = native.readUi(token);
      const outcome = native.values.value(before.paint, own.control, value, context(ui, own.control));
      if (!current(token, operation)) return { valid: outcome?.valid === true, accepted: false };
      const accepted = apply(token, outcome, operation);
      if (!accepted || gesture !== own) return { valid: outcome?.valid === true, accepted: false };
      own.wrote ||= outcome.changed === true;
      if (Number.isInteger(outcome.activeGradientStop)) {
        const index = outcome.activeGradientStop;
        if (['gradient-field', 'gradient-stop'].includes(own.control.kind)) own.control = { ...own.control, stopIndex: index, ...(Number.isInteger(own.control.gradientStopIndex) ? { gradientStopIndex: index } : {}) };
        return { valid: true, accepted: true, ui: { activeGradientStop: index, ...(Number.isInteger(ui?.gradientStopColorOpen) ? { gradientStopColorOpen: index } : {}) }, control: { ...own.control } };
      }
      return { valid: true, accepted: true };
    },
    finish(token, interaction, _reason, operation) {
      if (gesture?.token !== interaction || gesture.editorToken !== token) return reject();
      const own = gesture;gesture = null;
      if (!current(token, operation)) return reject();
      return { status: own.wrote ? 'committed' : 'unchanged', accepted: true };
    },
    execute(token, command, operation) {
      if (gesture || !current(token, operation)) return false;
      const projection = view(token, command);
      if (!projection || native.allowed(projection, { ...command, command: command.kind }) !== true || !current(token, operation)) return false;
      if (command.kind === 'select-tab') {
        if (command.tab === 'custom') return { accepted: true, ui: { tab: 'custom' } };
        if (command.tab !== 'libraries') return false;
        const definitionToken = read(token).definitionToken;
        // Intentional destination: alias Libraries retires Custom, not definition.
        return lifecycle.command(definitionToken, { kind: 'alias-tab', tab: 'libraries' }).accepted === true;
      }
      if (command.kind === 'gradient-select') {
        return projection.gradient?.stops.some(stop => stop.index === command.stopIndex)
          ? { accepted: true, ui: { activeGradientStop: command.stopIndex } } : false;
      }
      const before = read(token), ui = native.readUi(token);
      const custom = native.command?.(before, command, operation);
      if (!current(token, operation)) return false;
      if (custom?.accepted === true) return custom;
      const outcome = custom || native.values.command(before.paint, command, context(ui, command));
      const accepted = apply(token, outcome, operation);
      return accepted && Number.isInteger(outcome.activeGradientStop)
        ? { accepted: true, ui: { activeGradientStop: outcome.activeGradientStop } } : accepted;
    },
    async request(token, request, operation) {
      if (gesture || typeof native.request !== 'function' || !current(token, operation)) return false;
      const projection = view(token, request);
      if (!projection || native.allowed(projection, { ...request, request: request.kind }) !== true || !current(token, operation)) return false;
      const before = read(token), controller = new AbortController();controllers.add(controller);
      const stop = () => controller.abort();operation.signal?.addEventListener('abort', stop, { once: true });
      const checkpoint = () => !controller.signal.aborted && current(token, operation)
        && read(token)?.snapshot === before.snapshot && read(token)?.draft === before.draft
        && read(token)?.paint === before.paint && read(token)?.version === before.version;
      try {
        const result = await native.request(before, request, { signal: controller.signal, isCurrent: checkpoint });
        if (!checkpoint()) return false;
        const install = () => checkpoint() && apply(token, result, operation);
        return native.acceptRequest ? native.acceptRequest(before, request, result, install) === true : install();
      } catch (error) { native.report?.(error);return false; }
      finally { controllers.delete(controller);operation.signal?.removeEventListener('abort', stop); }
    },
  };
  // Public native callbacks fail closed and release only this Custom lease;
  // the independent definition draft remains available after a bad resource.
  for (const name of ['isCurrent', 'read', 'readNested', 'begin', 'preview', 'finish', 'execute']) {
    const call = api[name];
    api[name] = (...args) => {
      try { return call(...args); }
      catch (error) {
        retire(args[0]);try { native.report?.(error); } catch {}
        return name === 'preview' ? { valid: false, accepted: false } : name === 'finish' ? reject()
          : ['isCurrent', 'execute'].includes(name) ? false : null;
      }
    };
  }
  return Object.freeze(api);
}

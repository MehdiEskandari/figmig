import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { createInspectorPaintRecordPlan } from './inspector-paint-record-plan.js';
import { createInspectorFillRecordPlan } from './inspector-fill-record-plan.js';
import { createPaintEditorRecordGestures } from './paint-editor-record-gesture.js';

const key = value => JSON.stringify([value.owner, value.id ?? value.sourceId]);
const frozen = value => {
  if (value === null || ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return Object.freeze(value.map(frozen));
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) throw new TypeError('Fill presentation must be JSON scalar data');
  return Object.freeze(Object.fromEntries(Object.entries(value).map(([name, item]) => [name, frozen(item)])));
};
const copyTarget = (value, collection) => value?.collection === collection && Number.isSafeInteger(value.sourceIndex) && value.sourceIndex >= 0
  ? Object.freeze({ collection, sourceIndex: value.sourceIndex }) : null;
const rejected = () => ({ status: 'rejected', accepted: false });
const released = () => ({ status: 'released', accepted: false });
const invalid = () => ({ accepted: false, valid: false });
const rowOf = (view, target) => view?.rows?.find(row => row.collection === target.collection && row.sourceIndex === target.sourceIndex);
const fieldAllowed = (view, target, field, kind) => {
  const row = rowOf(view, target);
  return !!row && (field === 'hex' ? kind === 'field' && row.hex.present && row.hex.enabled
    : field === 'opacity' && row.opacity.present && row.opacity.mode === 'input' && row.opacity.enabled
      && (kind !== 'scrub' || row.opacity.scrubbable));
};
function commandAllowed(view, command, collection) {
  if (!view?.visible) return false;
  if (command.kind === 'add') return command.collection === collection && view.header?.add && command.mode === view.header.addMode;
  if (command.kind === 'remove-style') return command.collection === collection && view.style?.remove;
  if (command.kind === 'export-visibility') return typeof command.checked === 'boolean' && view.exportVisibility?.enabled;
  if (command.kind === 'open-library') return command.collection === collection && (view.header?.openLibrary || view.style?.openLibrary);
  const target = copyTarget(command.target, collection), row = target && rowOf(view, target);
  if (!row) return false;
  if (command.kind === 'reorder') return row.controls.reorder && Number.isSafeInteger(command.toSourceIndex)
    && command.toSourceIndex >= 0 && command.toSourceIndex < view.rows.length;
  if (command.kind === 'bind-variable') return row.hex.enabled && typeof command.variableId === 'string' && !!command.variableId;
  return row.controls[({ 'open-editor': 'openEditor', 'toggle-visibility': 'toggleVisibility', remove: 'remove', 'detach-variable': 'detachVariable' })[command.kind]] === true;
}
let sequence = 0;

/** Collection-explicit native paint-row section engine. Fill retains its existing
 * wrapper. Stroke must supply planCollection with its actual geometry closure.
 *
 * captureSelection(context) returns the ORIGINAL native selection model; its
 * entries/primary retain owner, sourceId and canonical record. resolveSection
 * (selection, context) returns the complete sources/dependency closure + guard.
 * The guard checks selection/route epochs, not old node references: this lease
 * deliberately accepts its own acknowledged replacement records. readSource,
 * readSlot and cloneRecord are the shared native capture ports; canUse retains
 * native capabilities. Inspecting readonly sources remains allowed.
 *
 * A section-only collection[0] sentinel may be absent. Full source refs/versions guard
 * every row. Actual action slots are derived only from those pinned sources;
 * absent slots NEVER authorize value writes. willWrite remaps the sentinel from
 * the entire planned successor batch before the existing capture acknowledges.
 * No current-selection read, record/history clone owner or mutation lives here.
 *
 * project(snapshot, ui, selection) and autocomplete(snapshot,target,raw) return
 * detached JSON scalar DTOs. rowValues exposes initial/preview/commit/step pure
 * native policy. Existing record gesture/installer/history ports are required.
 * Optional planCommand(snapshot,command,{isCurrent,targets}) handles native
 * binding/detach/export plans through the SAME installer; missing ports reject.
 * capturePicker(picker,{selection,snapshot,operation}) hands the exact section
 * capture to the shared record adapter; releasePicker discards unused tickets.
 * selectionFor(token) is NATIVE ONLY and must not be bridged into React.
 */
export function createInspectorPaintSectionReactAdapter(native, { collection = 'fills' } = {}) {
  if (!['fills', 'strokes'].includes(collection)) throw new TypeError('Unsupported Inspector paint collection');
  const targetCopy = value => copyTarget(value, collection);
  for (const name of ['getContext', 'captureSelection', 'resolveSection', 'readSource', 'readSlot', 'cloneRecord',
    'canUse', 'project', 'autocomplete', 'capturePicker', 'releasePicker']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Fill adapter requires ${name}`);
  }
  for (const name of ['initial', 'preview', 'commit', 'step']) {
    if (typeof native.rowValues?.[name] !== 'function') throw new TypeError(`Fill adapter rowValues requires ${name}`);
  }
  let section = null, session = null, pendingConsume = null, busy = false, disposed = false;
  const report = error => { try { native.report?.(error); } catch {} };
  const records = createInspectorPaintRecordPlan({ ...native, missingPaint: undefined });
  const collectionPlan = native.planCollection || (collection === 'fills' ? createInspectorFillRecordPlan(native) : null);
  if (typeof collectionPlan !== 'function') throw new TypeError('Stroke rows require their captured geometry collection planner');
  const gestures = createPaintEditorRecordGestures({ ...native,
    primary: () => section?.primary,
    initialValue: () => '', // The row policy below owns precise value vs display label.
  });
  function releaseSession(reason) {
    const previous = session;session = null;
    if (previous) gestures.releaseGesture(previous.handle, reason);
  }
  const capture = createInspectorPaintCapture({ ...native,
    resolveTarget(_request, context) {
      const owner = section, resolved = owner && native.resolveSection(owner.selection, context);
      if (!resolved || !Array.isArray(resolved.sources)) return null;
      const sources = new Map(resolved.sources.map(source => [key(source), source]));
      const slots = owner.targets.map(target => {
        const source = sources.get(key(target));
        return source && { ...target, collection: collection, index: 0, ...native.readSlot(source, { ...target, collection: collection, index: 0 }, context) };
      });
      if (slots.some(slot => !slot)) return null;
      return { ...resolved, slots };
    },
    canUse(snapshot, intent, context) {
      const owner = section;
      if (!owner || native.canUse(snapshot, intent, context) !== true || section !== owner) return false;
      if (intent === 'inspect') owner.snapshot = snapshot;
      return true;
    },
    consume(snapshot, _intent, protocol) { return pendingConsume?.(snapshot, protocol) === true; },
    report,
  });
  function current(token) {
    const owner = section;
    if (!owner || owner.token !== token || disposed) return false;
    if (capture.isCurrent(token) && section === owner) return true;
    if (section === owner) { section = null;releaseSession('retire'); }
    return false;
  }
  function permitted(token, operation) {
    return operation?.sectionToken === token && !operation.signal?.aborted
      && operation.isCurrent?.() === true && current(token);
  }
  function selectionFor(token) {
    if (!current(token)) return null;
    const owner = section, sources = new Map(owner.snapshot.sources.map(source => [key(source), source]));
    const entries = owner.selection.entries.map(entry => {
      const record = sources.get(key(entry)).record;
      return Object.freeze({ ...entry, record, inspectorNode: entry.owner === 'local' ? native.projectLocal(record) : record });
    });
    const byKey = new Map(entries.map(entry => [key(entry), entry]));
    const selection = Object.freeze({ ...owner.selection, entries: Object.freeze(entries),
      ...(Array.isArray(owner.selection.rootEntries) ? { rootEntries: Object.freeze(owner.selection.rootEntries.map(entry => byKey.get(key(entry)))) } : {}),
      primary: byKey.get(key(owner.primary)) });
    return current(token) && section === owner ? selection : null;
  }
  function view(token, ui = { open: null, autocomplete: null }) {
    if (!current(token)) return null;
    const owner = section, selection = selectionFor(token);
    const result = native.project(owner.snapshot, ui, selection);
    return current(token) && section === owner && result ? frozen(result) : null;
  }
  function actionSnapshot(snapshot, target, requireExisting = true) {
    const sources = new Map(snapshot.sources.map(source => [key(source), source]));
    const slots = section.targets.map(entry => {
      const source = sources.get(key(entry)), descriptor = { ...entry, collection: target.collection, index: target.sourceIndex };
      return source && { ...descriptor, ...native.readSlot(source, descriptor, snapshot.context) };
    });
    if (slots.some(slot => !slot || requireExisting && !slot.exists)) return null;
    return Object.freeze({ ...snapshot, request: Object.freeze({ collection: target.collection, index: target.sourceIndex }), slots: Object.freeze(slots) });
  }
  function remapProtocol(snapshot, protocol, operation) {
    return Object.freeze({ ...protocol,
      isCurrent: () => !operation.signal?.aborted && protocol.isCurrent(),
      willWrite(plan) {
        const sources = new Map(plan.sources.map(source => [key(source), source]));
        const slots = snapshot.slots.map(slot => {
          const source = sources.get(key(slot));
          return source && { ...slot, ...native.readSlot(source, slot, snapshot.context) };
        });
        return slots.every(Boolean) && protocol.willWrite({ sources: plan.sources, slots });
      },
    });
  }
  function consume(token, intent, operation, run) {
    if (pendingConsume || !permitted(token, operation)) return false;
    const owner = section;
    pendingConsume = (snapshot, protocol) => run(snapshot, remapProtocol(snapshot, protocol, operation));
    let accepted;
    try { accepted = capture.consume(token, intent); } finally { pendingConsume = null; }
    if (!accepted) { current(token);return false; }
    gestures.publish();
    return section === owner && permitted(token, operation);
  }
  function run(callback, fallback) {
    if (busy || disposed) return fallback;
    busy = true;
    const owner = section;
    try { return callback(); }
    catch (error) {
      if (section === owner) { releaseSession('error');capture.release(owner?.token);section = null; }
      report(error);return fallback;
    } finally { busy = false; }
  }
  function matches(token, id, operation) {
    return session?.token === id && session.sectionToken === token && permitted(token, operation);
  }
  function applyValue(token, held, value, operation, method = 'preview', step = null) {
    const snapshot = actionSnapshot(section.snapshot, held.target);
    if (!snapshot) return invalid();
    const primary = snapshot.slots.find(slot => key(slot) === key(section.primary));
    const evaluate = paint => step ? native.rowValues.step(paint, held.field, held.draft, step.direction, step.shift)
      : native.rowValues[method](paint, held.field, held.kind, value);
    const result = evaluate(primary.item);
    if (!matches(token, held.token, operation)) return invalid();
    held.draft = result?.draft === undefined ? String(value) : result.draft;
    if (!result?.valid) return { accepted: true, valid: false, draft: held.draft };
    if (!result.nextPaint) return { accepted: true, valid: true, draft: held.draft };
    const accepted = consume(token, { kind: 'preview', field: held.field, collection: collection, index: held.target.sourceIndex }, operation, (captured, protocol) => {
      const action = actionSnapshot(captured, held.target);
      const plan = action && records(action, evaluate, { isCurrent: protocol.isCurrent });
      return !!plan && gestures.install(action, plan, protocol, { kind: 'preview', handle: held.handle });
    });
    return { accepted, valid: accepted, draft: held.draft };
  }
  function picker(token, descriptor, operation) {
    if (!permitted(token, operation)) return null;
    const command = descriptor.kind === 'editor' ? { kind: 'open-editor', target: descriptor.target }
      : descriptor.kind === 'library' ? { kind: 'open-library', collection: descriptor.collection } : null;
    if (!command || !commandAllowed(view(token), command, collection)) return null;
    const owner = section, selection = selectionFor(token);
    const ticket = native.capturePicker(descriptor, { selection, snapshot: owner.snapshot, operation });
    if (typeof ticket !== 'string' || !ticket) return null;
    if (!permitted(token, operation) || section !== owner) { native.releasePicker(ticket);return null; }
    return ticket;
  }
  return Object.freeze({
    capture() {
      return run(() => {
        if (section) { releaseSession('replace');capture.release(section.token);section = null; }
        const context = native.getContext();if (!context?.available) return null;
        const selection = native.captureSelection(context);
        if (!selection?.primary || !Array.isArray(selection.entries) || !selection.entries.length) return null;
        const entries = selection.entries.map(entry => Object.freeze({ ...entry }));
        const targets = entries.map(entry => ({ owner: entry.owner, id: entry.sourceId }));
        if (targets.some(target => !['document', 'local'].includes(target.owner) || typeof target.id !== 'string')
          || new Set(targets.map(key)).size !== targets.length) return null;
        const primary = targets.find(target => key(target) === key(selection.primary));
        if (!primary) return null;
        const owner = { token: null, selection: Object.freeze({ ...selection, entries: Object.freeze(entries) }), targets, primary, snapshot: null };
        section = owner;
        const token = capture.capture({ collection: collection, index: 0 });
        if (!token) { if (section === owner) section = null;return null; }
        owner.token = token;return token;
      }, null);
    },
    isCurrent: current,
    read: (token, ui) => run(() => view(token, ui), null),
    selectionFor,
    release(token) {
      if (section?.token !== token) return;
      releaseSession('release');capture.release(token);section = null;
    },
    begin(token, input, field, kind, operation) {
      return run(() => {
        const target = targetCopy(input);
        if (!target || session || !['field', 'scrub'].includes(kind) || !permitted(token, operation)
          || !fieldAllowed(view(token), target, field, kind)) return null;
        let started, initial;
        const accepted = consume(token, { kind: 'begin', collection: collection, index: target.sourceIndex, field, mode: kind }, operation, (snapshot, protocol) => {
          const action = actionSnapshot(snapshot, target);
          if (!action) return false;
          initial = native.rowValues.initial(action.slots.find(slot => key(slot) === key(section.primary)).item, field, kind);
          if (!['string', 'number'].includes(typeof initial) || typeof initial === 'number' && !Number.isFinite(initial)) return false;
          started = gestures.begin(action, action.request, { kind: 'field', field }, kind);
          return !!started && protocol.acceptUnchanged();
        });
        if (!accepted) { if (started) gestures.releaseGesture(started.handle, 'retire');return null; }
        session = { token: `${collection}-row:${++sequence}`, sectionToken: token, handle: started.handle, target, field, kind, draft: String(initial) };
        return { sessionToken: session.token, value: initial };
      }, null);
    },
    preview(token, id, value, operation) {
      return run(() => matches(token, id, operation) ? applyValue(token, session, value, operation) : invalid(), invalid());
    },
    step(token, id, direction, shift, operation) {
      return run(() => matches(token, id, operation) && session.field === 'opacity' && session.kind === 'field' && [-1, 1].includes(direction)
        ? applyValue(token, session, session.draft, operation, 'preview', { direction, shift: shift === true }) : invalid(), invalid());
    },
    finish(token, id, reason, operation) {
      return run(() => {
        if (session?.token !== id || session.sectionToken !== token) return released();
        const held = session;
        if (!permitted(token, operation)) { releaseSession('retire');return released(); }
        if (!['blur', 'enter', 'escape', 'step', 'pointer-up', 'pointer-cancel', 'cancel'].includes(reason)) return rejected();
        const cancel = ['cancel', 'pointer-cancel'].includes(reason) || held.field === 'hex' && reason === 'escape';
        if (!cancel && held.kind === 'field') {
          const result = applyValue(token, held, held.draft, operation, 'commit');
          if (!result.accepted || !matches(token, id, operation)) { releaseSession('retire');return released(); }
        }
        let completion;
        const accepted = consume(token, { kind: 'finish', reason: cancel ? 'cancel' : reason }, operation, (snapshot, protocol) => {
          const action = actionSnapshot(snapshot, held.target);
          completion = action && gestures.finish(action, held.handle, cancel ? 'cancel' : reason, protocol);
          return completion?.accepted === true;
        });
        if (session === held) session = null;
        return accepted ? completion : rejected();
      }, rejected());
    },
    execute(token, command, operation) {
      return run(() => {
        if (session || !permitted(token, operation) || !commandAllowed(view(token), command, collection)
          || ['open-editor', 'open-library'].includes(command.kind)) return false;
        if (command.kind === 'bind-variable' && !native.autocomplete(section.snapshot, command.target, '')?.variables
          .some(row => row.id === command.variableId && row.enabled)) return false;
        const intent = { kind: 'execute', command: command.kind }, owner = section;
        let plan;
        const accepted = consume(token, intent, operation, (snapshot, protocol) => {
          let installSnapshot = snapshot;
          plan = collectionPlan(snapshot, command, { isCurrent: protocol.isCurrent, targets: owner.targets });
          if (!plan && typeof native.planCommand === 'function') {
            installSnapshot = command.target ? actionSnapshot(snapshot, command.target) : snapshot;
            plan = installSnapshot && native.planCommand(installSnapshot, command, { isCurrent: protocol.isCurrent, targets: owner.targets });
          }
          return !!plan && gestures.install(installSnapshot, plan, protocol, { kind: 'command' });
        });
        if (!accepted) return false;
        const pickerToken = plan.openPicker && picker(token, { kind: 'editor', target: plan.openPicker }, operation);
        return pickerToken ? { accepted: true, pickerToken } : true;
      }, false);
    },
    autocomplete(token, target, raw, operation) {
      return run(() => permitted(token, operation) && targetCopy(target) && fieldAllowed(view(token), target, 'hex', 'field')
        ? (() => { const value = native.autocomplete(section.snapshot, target, raw);return permitted(token, operation) && value ? frozen(value) : null; })() : null, null);
    },
    capturePicker: (token, descriptor, operation) => run(() => picker(token, descriptor, operation), null),
    releasePicker: token => native.releasePicker(token),
    interaction: () => gestures.interaction(),
    dispose() { if (disposed) return;releaseSession('disconnect');capture.dispose();section = null;disposed = true;gestures.dispose(); },
  });
}

import { createInspectorStrokeRecordController } from './inspector-stroke-record-controller.js';

const key = (owner, id) => `${owner}:${id}`;
const fields = view => [...(view?.fields || []), ...(view?.settings?.fields || [])];
const choices = view => [...(view?.choices || []), ...(view?.individual ? [view.individual] : []),
  ...(view?.endpoints?.controls || []), ...(view?.settings?.choices || []), ...(view?.settings?.endpoints || [])];
const sameScope = (a, b) => a?.scopeKey === b?.scopeKey && a?.selectionKey === b?.selectionKey
  && a?.pageId === b?.pageId && a?.pageRevision === b?.pageRevision;
const failed = () => ({ status: 'rejected', accepted: false });
const invalid = () => ({ accepted: false, valid: false });
const freeze = value => {
  if (value === null || ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) throw new TypeError('Stroke projection must contain only JSON scalar data');
  return Object.freeze(Object.fromEntries(Object.entries(value).map(([name, item]) => [name, freeze(item)])));
};
let sequence = 0;

/** Concrete typed Stroke geometry bridge over the shared record controller.
 * captureSection(context) returns the original selection, targets (the complete
 * possible geometry closure) and a native dependency.isCurrent guard for page,
 * catalog, modes, route and permission epochs. read/project never reselect.
 * Captured parent records belong in targets, so accepted reflow can adopt them.
 * The independent dependency guard must not pin an old changed target reference.
 *
 * Numeric expressions, step units and formatting stay in native parse/step/
 * format ports; no DOM or mutation algorithms are duplicated here. Paint rows
 * use a separate shared Paint bridge supplied by the host and the same original
 * selectionFor ticket, never a fabricated Fill descriptor. Active Pen requires
 * an explicit draft adapter; captureSection must route that entrance separately.
 */
export function createInspectorStrokeReactAdapter(native) {
  for (const name of ['getContext', 'captureSection', 'readTarget', 'project', 'parse', 'stepValue', 'format']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Stroke adapter requires ${name}`);
  }
  let owner = null, session = null, busy = false, installing = false, disposed = false;
  const report = error => { try { native.report?.(error); } catch {} };
  function current(token) {
    const section = owner;
    if (!section || section.token !== token || disposed) return false;
    const context = native.getContext();
    if (!context?.available || !sameScope(section.context, context) || !section.dependency.isCurrent()) return false;
    for (const [id, accepted] of section.accepted) {
      const actual = native.readTarget(accepted.owner, accepted.id), planned = installing && section.pending?.get(id);
      if (actual?.record !== accepted.record || actual?.version !== accepted.version) {
        if (!planned || actual?.record !== planned.record) { section.retired = true;return false; }
      }
    }
    return !section.retired && owner === section && sameScope(section.context, native.getContext()) && section.dependency.isCurrent();
  }
  const permitted = (token, operation) => operation?.sectionToken === token && !operation.signal?.aborted
    && operation.isCurrent?.() === true && current(token);
  function selectionFor(token) {
    if (!current(token)) return null;
    const section = owner, entries = section.selection.entries.map(entry => ({ ...entry,
      record: section.accepted.get(key(entry.owner, entry.sourceId)).record }));
    const byKey = new Map(entries.map(entry => [entry.key, entry]));
    return { ...section.selection, entries, primary: byKey.get(section.selection.primary.key),
      ...(section.selection.rootEntries ? { rootEntries: section.selection.rootEntries.map(entry => byKey.get(entry.key)) } : {}) };
  }
  function view(token, ui = { open: null, settingsOpen: true, menu: null }) {
    const selection = selectionFor(token);if (!selection) return null;
    const section = owner, snapshot = native.project(selection, ui, section);
    return current(token) && owner === section && snapshot ? freeze(snapshot) : null;
  }
  const operationFor = (section, operation) => ({ ...section.context,
    isCurrent: () => permitted(section.token, operation) });
  const controller = createInspectorStrokeRecordController({ ...native,
    preparePlan(documents, locals, metadata) {
      const section = owner;
      return native.preparePlan(documents, locals, { ...metadata, willWrite(changes) {
        if (!section || owner !== section || !current(section.token) || section.pending) return false;
        if (!changes.every(change => section.accepted.get(key(change.owner, change.id))?.record === change.previousRecord)) return false;
        if (metadata.willWrite(changes) !== true) return false;
        section.pending = new Map(changes.map(change => [key(change.owner, change.id), change]));return true;
      } });
    },
    installPlan(plan, metadata) {
      const section = owner;installing = true;
      try { return native.installPlan(plan, { ...metadata, acknowledge(changes) {
        if (!section || owner !== section || !section.pending || metadata.acknowledge(changes) !== true) return false;
        const next = new Map(section.accepted);
        for (const change of changes) {
          const id = key(change.owner, change.id), planned = section.pending.get(id), actual = native.readTarget(change.owner, change.id);
          if (planned?.record !== change.record || planned.previousRecord !== change.previousRecord || actual?.record !== change.record) return false;
          next.set(id, { owner: change.owner, id: change.id, record: actual.record, version: actual.version });
        }
        if (changes.length !== section.pending.size) return false;
        section.accepted = next;section.pending = null;return current(section.token);
      } }); }
      finally { installing = false; }
    },
  });
  function invoke(action, fallback) {
    if (busy || disposed) return fallback;
    busy = true;
    try { return action(); }
    catch (error) { report(error);controller.cancel();if (owner) owner.retired = true;session = null;return fallback; }
    finally { busy = false; }
  }
  function update(held, value, operation, force = false) {
    if (!permitted(held.section, operation) || held !== session) return invalid();
    const descriptor = fields(view(held.section)).find(field => field.id === held.field);
    if (!descriptor?.enabled) return invalid();
    const parsed = native.parse(held.field, value, held.kind, descriptor);
    if (!permitted(held.section, operation) || held !== session) return invalid();
    held.draft = String(value);held.valid = parsed?.valid === true;
    if (!held.valid) return { accepted: true, valid: false, draft: held.draft };
    held.value = parsed.value;
    if (!force && held.kind === 'field' && !descriptor.live) return { accepted: true, valid: true, draft: held.draft };
    const accepted = controller.preview(held.token, parsed.value, operationFor(owner, operation));
    return { accepted, valid: accepted, draft: held.draft };
  }
  return Object.freeze({
    capture() {
      return invoke(() => {
        if (owner) { controller.cancel();owner = null;session = null; }
        const context = native.getContext();if (!context?.available) return null;
        const capture = native.captureSection(context);
        if (!capture?.selection?.primary || !capture.targets?.length || !capture.dependency?.isCurrent?.()
          || !sameScope(context, native.getContext())) return null;
        const accepted = new Map(capture.targets.map(target => [key(target.owner, target.id), target]));
        if (accepted.size !== capture.targets.length || capture.selection.entries.some(entry =>
          accepted.get(key(entry.owner, entry.sourceId))?.record !== entry.record)) return null;
        const section = { ...capture, token: `inspector-stroke-section:${++sequence}`, context, accepted, retired: false, pending: null };
        owner = section;return current(section.token) ? section.token : null;
      }, null);
    },
    isCurrent: current, read: (token, ui) => invoke(() => view(token, ui), null), selectionFor,
    release(token) {
      if (owner?.token !== token) return;
      controller.cancel();owner = null;session = null;
    },
    begin(token, field, kind, operation) {
      return invoke(() => {
        if (session || !['field', 'scrub'].includes(kind) || !permitted(token, operation)) return null;
        const descriptor = fields(view(token)).find(item => item.id === field);
        if (!descriptor?.enabled || kind === 'scrub' && !descriptor.scrubbable) return null;
        const captured = owner, selection = selectionFor(token);
        const id = controller.begin(selection, field, kind === 'scrub' ? 'scrub' : 'input', operationFor(captured, operation));
        if (!id || owner !== captured || !permitted(token, operation)) { controller.cancel();return null; }
        const value = kind === 'scrub' ? descriptor.value : descriptor.draft;
        session = { section: token, token: id, field, kind, value, draft: String(value), valid: true };
        return { sessionToken: id, value };
      }, null);
    },
    preview: (token, id, value, operation) => invoke(() => session?.section === token && session.token === id
      ? update(session, value, operation) : invalid(), invalid()),
    step(token, id, direction, modifiers, operation) {
      return invoke(() => {
        if (session?.section !== token || session.token !== id || !permitted(token, operation)) return invalid();
        const held = session, next = native.stepValue(held.field, held.draft, direction, modifiers);
        if (next == null || !permitted(token, operation) || session !== held) return invalid();
        return update(held, native.format(held.field, next), operation, true);
      }, invalid());
    },
    finish(token, id, reason, operation) {
      return invoke(() => {
        if (session?.section !== token || session.token !== id) return failed();
        const held = session, cancel = ['escape', 'cancel', 'pointer-cancel'].includes(reason) || !held.valid;
        if (!cancel && permitted(token, operation)) {
          const result = update(held, held.draft, operation, true);
          if (!result.accepted) { session = null;return controller.finish(id, 'cancel', operationFor(owner, operation)) || failed(); }
        }
        session = null;
        return controller.finish(id, cancel ? 'cancel' : 'commit', owner && operationFor(owner, operation)) || failed();
      }, failed());
    },
    execute(token, command, operation) {
      return invoke(() => {
        if (session || !permitted(token, operation)) return false;
        const snapshot = view(token);
        const allowed = command.kind === 'choice' ? choices(snapshot).some(choice => choice.id === command.id && choice.enabled
          && choice.options.some(option => option.value === command.value))
          : command.kind === 'swap-endpoints' ? snapshot?.endpoints?.enabled && snapshot.endpoints.swap
          : command.kind === 'flip-profile' && snapshot?.settings?.flipProfile.enabled;
        return !!allowed && controller.execute(selectionFor(token), command, operationFor(owner, operation));
      }, false);
    },
    interaction: controller.interaction,
    dispose() { controller.dispose();owner = null;session = null;disposed = true; },
  });
}

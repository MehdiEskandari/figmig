import { createDesignPencilStrokePreferences } from './design-pencil-stroke-preferences.js';

const rejected = Object.freeze({ status: 'rejected', accepted: false });
const sameTarget = (a, b) => a?.kind === b?.kind && a?.field === b?.field && a?.index === b?.index;
const settingsFields = view => [view?.weight, ...(view?.settings?.fields || [])].filter(Boolean);
const settingsChoices = view => [...(view?.settings?.choices || []), ...(view?.settings?.endpoints || [])];

/** Captured native Design Pencil entrance. The native tool configuration and
 * paint stack remain authoritative. Accepted live previews configure later
 * strokes immediately; Escape and retirement release the session, without
 * inventing a document Undo entry or rolling back accepted tool preferences.
 * Non-live settings install only at Enter/blur. Native installs are silent;
 * adopt the exact successor before publishing the Inspector/canvas.
 *
 * The shared native picker is a separately retained owner until its captured
 * tool-stack migration. Opening it is explicit and scoped, never a DOM-handler
 * call or HTML transport into the React section.
 */
export function createInspectorPencilReactAdapter(native) {
  for (const name of ['getContext', 'initialize', 'readSource', 'project', 'install', 'publish', 'openPicker', 'closePicker',
    'clonePaint', 'parseColor', 'detachPaint', 'clamp', 'roundMetric', 'normalizedDrawStrokeSize']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Pencil adapter requires ${name}`);
  }
  const preferences = createDesignPencilStrokePreferences(native), sections = new Map(), sessions = new Map();
  let sequence = 0;
  function current(section) {
    if (!section || sections.get(section.token) !== section) return false;
    const context = native.getContext();
    if (!context.available || Object.keys(section.context).some(key => section.context[key] !== context[key])) return false;
    const source = native.readSource();
    return source?.preferencesVersion === section.source.preferencesVersion
      && source.paints === section.source.paints && source.paintVersion === section.source.paintVersion;
  }
  const valid = (section, operation) => current(section) && operation?.sectionToken === section.token
    && !operation.signal?.aborted && operation.isCurrent() && current(section);
  function view(section, ui) { return current(section) ? native.project(ui) : null; }
  function descriptor(snapshot, target) {
    if (target?.kind === 'setting') return settingsFields(snapshot).find(field => field.id === target.field);
    if (target?.kind !== 'paint' || !['hex', 'opacity'].includes(target.field)) return null;
    const row = snapshot?.rows.find(row => row.index === target.index);
    if (!row || row.variableName) return null;
    return { enabled: snapshot.editable, live: true, draft: target.field === 'hex' ? row.hex : row.opacity };
  }
  function planned(section, target, raw) {
    if (target.kind === 'setting') return preferences.field(target.field, raw, section.source.preferences);
    const paint = section.source.paints[target.index];if (!paint) return null;
    let next, formatted;
    if (target.field === 'hex') {
      formatted = String(raw || '').replace(/[^0-9a-f]/gi, '').slice(0, 6).toUpperCase();
      if (!/^[0-9A-F]{6}$/.test(formatted)) return { invalid: true, formatted };
      next = { ...native.clonePaint(paint), color: native.parseColor(`#${formatted}`, paint.color || 'rgba(255,255,255,1)') };
    } else {
      const parsed = Number.parseFloat(String(raw || '').replace(/[^0-9+-.]/g, ''));
      if (!Number.isFinite(parsed)) return null;
      const opacity = native.clamp(parsed, 0, 100);
      formatted = String(native.roundMetric(opacity, 2));next = { ...native.clonePaint(paint), opacity: opacity / 100 };
    }
    return { paints: section.source.paints.map((paint, index) => native.clonePaint(index === target.index ? next : paint)), formatted };
  }
  function install(section, plan, operation) {
    if (!valid(section, operation) || !section.context.editable || plan?.invalid || plan?.readonly) return false;
    const successor = native.install(section.source, plan, () => valid(section, operation));
    if (!successor) return false;
    section.source = successor;
    if (!valid(section, operation)) return false;
    native.publish();return valid(section, operation);
  }
  function finish(token, id, reason, operation) {
    const session = sessions.get(id), section = sections.get(token);
    if (!session || session.section !== section) return rejected;
    sessions.delete(id);
    if (!valid(section, operation)) return { status: 'released', accepted: false };
    if (!['escape', 'cancel'].includes(reason) && !session.live && session.plan && !session.plan.invalid) {
      if (!install(section, session.plan, operation)) return rejected;
      session.wrote = true;
    }
    return { status: session.wrote ? 'committed' : 'unchanged', accepted: true };
  }
  return Object.freeze({
    capture() {
      const context = native.getContext();if (!context.available) return null;
      native.initialize();
      const source = native.readSource(), actual = native.getContext();
      if (!source?.paints?.length || Object.keys(context).some(key => actual[key] !== context[key])) return null;
      const token = `pencil-section:${++sequence}`;
      const section = { token, context: { ...actual }, source };sections.set(token, section);
      if (!current(section)) { sections.delete(token);return null; }
      return token;
    },
    isCurrent: token => current(sections.get(token)),
    read: (token, ui) => view(sections.get(token), ui),
    begin(token, target, operation) {
      const section = sections.get(token);if (!valid(section, operation) || !section.context.editable) return null;
      const field = descriptor(view(section, {}), target);if (!field?.enabled) return null;
      const id = `pencil-field:${++sequence}`;
      sessions.set(id, { section, target: { ...target }, live: target.field === 'strokeWeight' || field.live === true,
        plan: null, wrote: false });
      return { sessionToken: id, value: String(field.draft) };
    },
    preview(token, id, target, raw, operation) {
      const section = sections.get(token), session = sessions.get(id);
      if (session?.section !== section || !sameTarget(session.target, target) || !valid(section, operation)) return { accepted: false, valid: false };
      const plan = planned(section, target, raw);session.plan = plan;
      if (!plan || plan.invalid || plan.readonly) return { accepted: false, valid: false, ...(plan?.formatted === undefined ? {} : { draft: plan.formatted }) };
      if (!session.live) return { accepted: true, valid: true };
      const accepted = install(section, plan, operation);session.wrote ||= accepted;
      return { accepted, valid: accepted, ...(target.field === 'hex' ? { draft: plan.formatted } : {}) };
    },
    finish,
    execute(token, command, operation) {
      const section = sections.get(token);if (!valid(section, operation) || !section.context.editable) return false;
      const snapshot = view(section, {});if (!snapshot) return false;
      let plan;
      if (command.kind === 'choice' || command.kind === 'flip-profile') {
        if (command.kind === 'choice' && !settingsChoices(snapshot).some(choice => choice.id === command.id && choice.enabled
          && choice.options.some(option => option.value === command.value))) return false;
        if (command.kind === 'flip-profile' && !snapshot.settings?.flipProfile.enabled) return false;
        const patch = preferences.choice(command.kind === 'choice' ? command.id : 'flip-stroke-width-profile', command.value, section.source.preferences);
        plan = patch && { patch };
      } else if (command.kind === 'cap') {
        const patch = preferences.choice('set-pencil-cap', command.value, section.source.preferences);plan = patch && { patch };
      } else if (command.kind === 'add') {
        plan = { paints: [{ type: 'SOLID', visible: true, opacity: .2, blendMode: 'NORMAL', color: 'rgba(0,0,0,1)' },
          ...section.source.paints.map(paint => native.clonePaint(paint))] };
      } else if (['remove', 'visibility', 'detach'].includes(command.kind)) {
        const paint = section.source.paints[command.index];
        if (!paint || command.kind === 'remove' && section.source.paints.length <= 1) return false;
        if (command.kind === 'remove') plan = { paints: section.source.paints.filter((_, index) => index !== command.index).map(paint => native.clonePaint(paint)) };
        else {
          if (command.kind === 'detach' && !snapshot.rows.find(row => row.index === command.index)?.variableName) return false;
          const next = command.kind === 'detach' ? native.detachPaint(native.clonePaint(paint)) : { ...native.clonePaint(paint), visible: paint.visible === false };
          plan = { paints: section.source.paints.map((paint, index) => native.clonePaint(index === command.index ? next : paint)) };
        }
      }
      if (!plan) return false;
      if (['add', 'remove', 'detach'].includes(command.kind)) native.closePicker();
      return install(section, plan, operation);
    },
    openPicker(token, request, operation) {
      const section = sections.get(token), snapshot = view(section, {});
      if (!valid(section, operation) || !snapshot?.editable || !section.source.paints[request.index]) return false;
      return native.openPicker(request, operation) === true && valid(section, operation);
    },
    closePicker(token, operation) {
      const section = sections.get(token);if (!valid(section, operation)) return false;
      native.closePicker();return valid(section, operation);
    },
    release(token) {
      const section = sections.get(token);sections.delete(token);
      for (const [id, session] of sessions) if (session.section === section) sessions.delete(id);
    },
    interaction: () => sessions.size ? [...sessions.keys()][0] : null,
    dispose() { sections.clear();sessions.clear(); },
  });
}

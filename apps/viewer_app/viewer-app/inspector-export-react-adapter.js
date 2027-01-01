import { planInspectorExportCommand, restoreInspectorExportSettings } from './inspector-export-command-plan.js';

/** Native records, source versions and history receipts stay private. A scoped
 * UI token can adopt a successor only inside the canonical writer's ACK. */
export function createInspectorExportReactAdapter(native) {
  for (const name of ['getContext', 'readSource', 'project', 'normalize', 'beforeMutation', 'prepare', 'install', 'finish',
    'parse', 'step', 'scrub', 'run', 'mountPreview', 'placeMenu', 'closeTransient']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Export adapter requires ${name}`);
  }
  const sections = new Map();let sequence = 0, interaction = null, gesture = null;
  function sameSource(a, b) {
    return a?.targets?.length === b?.targets?.length && a.targets.every((target, index) => {
      const other = b.targets[index];return target.owner === other.owner && target.id === other.id
        && target.record === other.record && target.version === other.version && target.settingsKey === other.settingsKey;
    });
  }
  function current(section) {
    if (!section || section.retired || sections.get(section.token) !== section) return false;
    try {
      const context = native.getContext();
      if (context.available && Object.keys(section.context).every(key => Object.is(context[key], section.context[key]))
        && sameSource(section.source, native.readSource())) return true;
    } catch { /* A broken or unavailable source retires the capture permanently. */ }
    section.retired = true;return false;
  }
  const valid = (section, operation) => current(section) && operation?.sectionToken === section.token
    && !operation.signal?.aborted && operation.isCurrent() && current(section);
  function protocol(section, operation, id) {
    return { interactionId: id, isCurrent: () => valid(section, operation),
      acknowledge(source) {
        if (sections.get(section.token) !== section || section.retired || operation.signal?.aborted || !source) return false;
        const previous = section.source;section.source = source;
        if (valid(section, operation)) return true;
        section.source = previous;return false;
      } };
  }
  function apply(section, command, operation, phase, ticket) {
    if (!valid(section, operation) || !section.context.editable) return { accepted: false, ticket };
    const replacements = planInspectorExportCommand(section.source, command, native.normalize);
    if (!replacements) return { accepted: false, ticket };
    if (replacements.every((target, index) => target.record === section.source.targets[index].record)) return { accepted: true, ticket };
    const metadata = protocol(section, operation, interaction);
    if (!native.beforeMutation(metadata) || !metadata.isCurrent()) return { accepted: false, ticket };
    const prepared = ticket || native.prepare(section.source, metadata);
    if (!prepared || !metadata.isCurrent()) return { accepted: false, ticket };
    return { accepted: native.install(section.source, replacements, { ...metadata, phase, ticket: prepared }) === true, ticket: prepared };
  }
  return Object.freeze({
    capture() {
      const context = native.getContext();if (!context.available) return null;
      const source = native.readSource();if (!source?.targets?.length) return null;
      const token = `export-section:${++sequence}`, section = { token, context: { ...context }, source, retired: false };
      sections.set(token, section);if (!current(section)) { sections.delete(token);return null; }return token;
    },
    isCurrent: token => current(sections.get(token)),
    read(token, ui) { const section = sections.get(token);return current(section) ? native.project(section.source, ui) : null; },
    execute(token, command, operation) {
      const section = sections.get(token);if (interaction || gesture || !valid(section, operation)) return false;
      interaction = `export-command:${++sequence}`;
      try { return apply(section, command, operation, 'commit', null).accepted; }
      finally { interaction = null; }
    },
    begin(token, target, operation) {
      const section = sections.get(token);
      if (interaction || gesture || !valid(section, operation) || !section.context.editable
        || !Number.isInteger(target?.index) || target.index < 0 || !['suffix', 'constraintValue'].includes(target.field)
        || section.source.mixed || !section.source.targets.every(entry => entry.record.exportSettings?.[target.index])) return null;
      const setting = native.normalize(section.source.targets[0].record.exportSettings[target.index]);
      if (target.field === 'constraintValue' && ['SVG', 'PDF'].includes(setting.format)) return null;
      const id = `export-gesture:${++sequence}`, metadata = protocol(section, operation, id);
      if (!native.beforeMutation(metadata) || !metadata.isCurrent()) return null;
      gesture = { id, token, target: { ...target }, original: section.source, ticket: null };interaction = id;return id;
    },
    preview(token, id, value, operation) {
      const section = sections.get(token);
      if (gesture?.id !== id || gesture.token !== token || !valid(section, operation)) return false;
      const result = apply(section, { kind: 'field', ...gesture.target, value }, operation, 'preview', gesture.ticket);
      gesture.ticket = result.ticket;return result.accepted;
    },
    finish(token, id, phase, operation) {
      const captured = gesture, section = sections.get(token);
      if (!captured || captured.id !== id || captured.token !== token) return false;
      try {
        if (!valid(section, operation)) { if (captured.ticket) native.finish(captured.ticket, section?.source, 'retire', null);return false; }
        const metadata = protocol(section, operation, id);
        if (phase === 'cancel' && captured.ticket) {
          const replacements = restoreInspectorExportSettings(section.source, captured.original);
          if (!replacements || !native.install(section.source, replacements, { ...metadata, phase: 'cancel', ticket: captured.ticket })) return false;
        }
        return !captured.ticket || native.finish(captured.ticket, section.source, phase, metadata) === true;
      } finally { if (gesture === captured) { gesture = null;interaction = null; } }
    },
    parse(token, value, operation) { return valid(sections.get(token), operation) ? native.parse(value) : null; },
    step(token, target, value, direction, shift, operation) {
      const section = sections.get(token);return valid(section, operation) ? native.step(section.source, target, value, direction, shift) : null;
    },
    scrub(token, target, base, delta, modifiers, operation) {
      const section = sections.get(token);return valid(section, operation) ? native.scrub(section.source, target, base, delta, modifiers) : null;
    },
    run(token, operation) {
      const section = sections.get(token);return valid(section, operation) ? native.run(section.source, operation) : Promise.resolve(false);
    },
    mountPreview(token, element, operation) {
      const section = sections.get(token);return valid(section, operation) ? native.mountPreview(section.source, element, operation) : null;
    },
    placeMenu(token, menu, rect, operation) {
      const section = sections.get(token);return valid(section, operation) ? native.placeMenu(section.source, menu, rect) : null;
    },
    closeTransient(token, operation) { return valid(sections.get(token), operation) && native.closeTransient(operation); },
    release(token) {
      if (gesture?.token === token) { if (gesture.ticket) native.finish(gesture.ticket, sections.get(token)?.source, 'retire', null);gesture = null;interaction = null; }
      sections.delete(token);
    },
    interaction: () => interaction,
    dispose() { if (gesture?.ticket) native.finish(gesture.ticket, sections.get(gesture.token)?.source, 'retire', null);sections.clear();gesture = null;interaction = null; },
  });
}

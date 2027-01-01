import { GUIDE_NUMERIC_FIELDS, GUIDE_OWNED_FIELDS } from './inspector-guides-native-commands.js';

export function createInspectorGuidesReactAdapter(native) {
  for (const name of ['getContext', 'readSource', 'project', 'prepare', 'beforeMutation', 'install', 'finish', 'parse', 'placeMenu', 'openNative']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Guides adapter requires ${name}`);
  }
  const sections = new Map();let sequence = 0, gesture = null, interaction = null, variableCreation = null;
  function closeVariableCreation(token, id) {
    if (variableCreation?.token !== token || variableCreation.id !== id) return;
    native.closeVariableCreation?.(id);variableCreation = null;
  }
  const sameSource = (left, right) => !!right && left.resourceKey === right.resourceKey
    && left.targets.length === right.targets.length && left.targets.every((entry, index) => {
      const next = right.targets[index];return entry.owner === next.owner && entry.id === next.id
        && entry.record === next.record && entry.version === next.version && entry.guidesKey === next.guidesKey;
    });
  function current(section) {
    if (!section || section.retired || sections.get(section.token) !== section) return false;
    const context = native.getContext();
    if (context.available && Object.keys(section.context).every(key => Object.is(section.context[key], context[key]))) {
      const source = native.readSource();
      if (sameSource(section.source, source)) return true;
      if (source && native.adoptColorSource?.(section.source, source) === true) {
        section.source = source;return true;
      }
    }
    section.retired = true;return false;
  }
  const valid = (section, operation) => current(section) && operation?.sectionToken === section.token
    && !operation.signal?.aborted && operation.isCurrent() && current(section);
  function protocol(section, operation) {
    return { interactionId: interaction, isCurrent: () => valid(section, operation), acknowledge(source) {
      if (!source || section.retired || sections.get(section.token) !== section || operation.signal.aborted) return false;
      const previous = section.source;section.source = source;
      if (valid(section, operation)) return true;section.source = previous;return false;
    } };
  }
  function apply(section, command, operation, phase, ticket) {
    if (!valid(section, operation) || !section.context.editable) return { accepted: false, ticket };
    const change = native.commands.record(command, section.source.resources);if (!change) return { accepted: false, ticket };
    if (command.kind === 'apply-style' && !section.source.canApplyStyle) return { accepted: false, ticket };
    const replacements = section.source.targets.map(target => {
      const model = change(target.model);if (!model) return null;
      if (model === target.model) return { ...target, record: target.record };
      const record = { ...target.record };
      for (const field of GUIDE_OWNED_FIELDS) {
        if (Object.hasOwn(model, field)) record[field] = model[field];else delete record[field];
      }
      return { ...target, record };
    });
    if (replacements.some(target => !target)) return { accepted: false, ticket };
    const metadata = protocol(section, operation);
    if (!native.beforeMutation(metadata) || !metadata.isCurrent()) return { accepted: false, ticket };
    const prepared = ticket || native.prepare(section.source, metadata);
    if (!prepared || !metadata.isCurrent()) return { accepted: false, ticket };
    return { accepted: native.install(section.source, replacements, { ...metadata, command, phase, ticket: prepared }) === true, ticket: prepared };
  }
  return Object.freeze({
    capture() {
      const context = native.getContext(), source = context.available && native.readSource();if (!source?.targets?.length) return null;
      const token = `guides-section:${++sequence}`, section = { token, context: { ...context }, source, retired: false };
      sections.set(token, section);if (!current(section)) { sections.delete(token);return null; }return token;
    },
    isCurrent: token => current(sections.get(token)),
    read(token) { const section = sections.get(token);return current(section) ? native.project(section.source) : null; },
    execute(token, command, operation) {
      const section = sections.get(token);if (interaction || gesture || !valid(section, operation)) return false;
      interaction = `guides-command:${++sequence}`;
      try { return apply(section, command, operation, 'commit', null).accepted; } finally { interaction = null; }
    },
    begin(token, target, operation) {
      const section = sections.get(token);
      if (interaction || gesture || !valid(section, operation) || !section.context.editable || !Number.isInteger(target?.index)
        || target.index < 0 || ![...GUIDE_NUMERIC_FIELDS, 'hex'].includes(target.field)
        || !section.source.targets.every(entry => entry.model.layoutGrids?.[target.index])) return null;
      interaction = `guides-gesture:${++sequence}`;
      const metadata = protocol(section, operation);
      if (!native.beforeMutation(metadata) || !metadata.isCurrent()) { interaction = null;return null; }
      gesture = { id: interaction, token, target: { ...target }, ticket: null };return gesture.id;
    },
    preview(token, id, value, operation) {
      const section = sections.get(token);if (gesture?.id !== id || gesture.token !== token || !valid(section, operation)) return false;
      const result = apply(section, { kind: gesture.target.field === 'hex' ? 'hex' : 'field', ...gesture.target, value }, operation, 'preview', gesture.ticket);
      gesture.ticket = result.ticket;return result.accepted;
    },
    finish(token, id, phase, operation) {
      const captured = gesture, section = sections.get(token);if (!captured || captured.id !== id || captured.token !== token) return false;
      try {
        if (!valid(section, operation)) { if (captured.ticket) native.finish(captured.ticket, section?.source, 'retire', null);return false; }
        return !captured.ticket || native.finish(captured.ticket, section.source, phase, protocol(section, operation)) === true;
      } finally { if (gesture === captured) { gesture = null;interaction = null; } }
    },
    parse(token, target, value, operation) { return valid(sections.get(token), operation) ? native.parse(target, value) : null; },
    placeMenu(token, menu, rect, operation) { const section = sections.get(token);return valid(section, operation) ? native.placeMenu(section.source, menu, rect) : null; },
    openNative(token, kind, index, field, anchor, operation) { const section = sections.get(token);return valid(section, operation)
      && native.openNative(section.source, kind, index, field, anchor, operation) === true; },
    openVariableCreation(token, index, field, operation) {
      const section = sections.get(token);
      if (interaction || gesture || !valid(section, operation) || !section.context.editable
        || !['size', 'margin', 'gutter'].includes(field)) return null;
      if (variableCreation) closeVariableCreation(variableCreation.token, variableCreation.id);
      const result = native.openVariableCreation?.(section.source, index, field, operation);
      if (!result?.id || !valid(section, operation)) { if (result?.id) native.closeVariableCreation?.(result.id);return null; }
      variableCreation = { token, id: result.id };return result;
    },
    isVariableCreationCurrent(token, id, operation) {
      return variableCreation?.token === token && variableCreation.id === id && valid(sections.get(token), operation)
        && native.isVariableCreationCurrent?.(id) === true;
    },
    commitVariableCreation(token, id, draft, operation) {
      const section = sections.get(token);
      if (interaction || gesture || variableCreation?.token !== token || variableCreation.id !== id
        || !valid(section, operation) || !section.context.editable || native.isVariableCreationCurrent?.(id) !== true)
        return { accepted: false, error: 'retired' };
      interaction = `guides-number-create:${++sequence}`;
      try { return native.commitVariableCreation?.(id, draft, protocol(section, operation)) || { accepted: false, error: 'retired' }; }
      finally { interaction = null; }
    },
    closeVariableCreation,
    release(token) {
      const held = gesture;
      try { if (held?.token === token && held.ticket) native.finish(held.ticket, sections.get(token)?.source, 'retire', null); }
      finally { if (variableCreation?.token === token) closeVariableCreation(token, variableCreation.id);
        if (held?.token === token && gesture === held) { gesture = null;interaction = null; }sections.delete(token); }
    },
    interaction: () => interaction,
    dispose() { const held = gesture;
      try { if (held?.ticket) native.finish(held.ticket, sections.get(held.token)?.source, 'retire', null); }
      finally { if (variableCreation) closeVariableCreation(variableCreation.token, variableCreation.id);
        sections.clear();gesture = null;interaction = null; }
    },
  });
}

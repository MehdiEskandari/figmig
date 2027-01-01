import { EFFECT_NUMERIC_FIELDS } from './inspector-effects-native-commands.js';
import { documentRecordsEquivalent } from '../core/document-records.js';

/** UI receives immutable scalar projections and opaque tokens only. Canonical
 * records, derived models, versions and history receipts remain native. */
export function createInspectorEffectsReactAdapter(native) {
  for (const name of ['getContext', 'readSource', 'project', 'beforeMutation', 'prepare', 'install', 'finish',
    'parse', 'step', 'placeMenu', 'openNative', 'closeTransient']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Effects adapter requires ${name}`);
  }
  if (typeof native.commands?.record !== 'function') throw new TypeError('Effects adapter requires native command policies');
  const sections = new Map();let sequence = 0, interaction = null, gesture = null, commandIndex = null;
  const sameSource = (a, b) => a?.targets?.length === b?.targets?.length && a.targets.every((target, index) => {
    const next = b.targets[index];return target.owner === next.owner && target.id === next.id
      && target.record === next.record && target.version === next.version && target.effectsKey === next.effectsKey;
  });
  function current(section) {
    if (!section || section.retired || sections.get(section.token) !== section) return false;
    try {
      const context = native.getContext();
      if (context.available && Object.keys(section.context).every(key => Object.is(section.context[key], context[key]))
        && sameSource(section.source, native.readSource())) return true;
    } catch { /* A broken capture cannot be revived by returning to its old IDs. */ }
    section.retired = true;return false;
  }
  const valid = (section, operation) => current(section) && operation?.sectionToken === section.token
    && !operation.signal?.aborted && operation.isCurrent() && current(section);
  function protocol(section, operation, id) {
    return { interactionId: id, isCurrent: () => valid(section, operation), acknowledge(source) {
      if (!source || section.retired || sections.get(section.token) !== section || operation.signal?.aborted) return false;
      const previous = section.source;section.source = source;
      if (valid(section, operation)) return true;section.source = previous;return false;
    } };
  }
  function apply(section, command, operation, phase, ticket) {
    if (!valid(section, operation) || !section.context.editable) return { accepted: false, ticket };
    const styleChild = section.source.styleName && native.allowStyleChild?.(section.source, command) === true;
    if (section.source.styleName && !styleChild && !['detach-style', 'remove-style'].includes(command?.kind)) return { accepted: false, ticket };
    if (section.source.mixedNumericOnly && ['remove', 'visibility', 'reorder'].includes(command?.kind)) return { accepted: false, ticket };
    const mutate = native.commands.record(command);if (!mutate) return { accepted: false, ticket };
    const replacements = section.source.targets.map(target => {
      const model = mutate(target.model);if (!model) return null;
      if (model === target.model) return { ...target, record: target.record };
      if (styleChild && documentRecordsEquivalent(model.effects, target.model.effects)) return { ...target, record: target.record };
      const record = { ...target.record };
      for (const field of ['effects', 'effectStyleRef', 'effectStyleName']) {
        if (Object.hasOwn(model, field)) record[field] = model[field];else delete record[field];
      }
      if (styleChild) { record.effectStyleRef = null;record.effectStyleName = ''; }
      return { ...target, record };
    });
    if (replacements.some(target => !target)) return { accepted: false, ticket };
    const metadata = protocol(section, operation, interaction);
    if (!native.beforeMutation(metadata) || !metadata.isCurrent()) return { accepted: false, ticket };
    const prepared = ticket || native.prepare(section.source, metadata);
    if (!prepared || !metadata.isCurrent()) return { accepted: false, ticket };
    return { accepted: native.install(section.source, replacements, { ...metadata, phase, ticket: prepared }) === true, ticket: prepared };
  }
  return Object.freeze({
    capture() {
      const context = native.getContext(), source = context.available && native.readSource();
      if (!source?.targets?.length) return null;
      const token = `effects-section:${++sequence}`, section = { token, context: { ...context }, source, retired: false };
      sections.set(token, section);if (!current(section)) { sections.delete(token);return null; }return token;
    },
    isCurrent: token => current(sections.get(token)),
    read(token) { const section = sections.get(token);return current(section) ? native.project(section.source) : null; },
    canInspectMenu(token, menu) {
      const section = sections.get(token);return current(section) && !!section.source.rows[menu?.index]
        && (!section.source.styleName || menu.anchor === 'effect-style-create' && native.allowStyleChild?.(section.source, menu) === true);
    },
    canRetainMenu(previousToken, nextToken, menu) {
      const previous = sections.get(previousToken), next = sections.get(nextToken);
      if (!previous || !next || previous === next || !current(next)
        || Object.keys(previous.context).some(key => !Object.is(previous.context[key], next.context[key]))) return false;
      return native.canRetainMenu?.(previous.source, next.source, menu) === true && current(next);
    },
    hasColorEditor(token, index) { return current(sections.get(token)) && native.hasColorEditor?.(index) === true; },
    execute(token, command, operation) {
      const section = sections.get(token);if (interaction || gesture || !valid(section, operation)) return false;
      interaction = `effects-command:${++sequence}`;
      commandIndex = Number.isInteger(command?.index) ? command.index : null;
      try { return apply(section, command, operation, 'commit', null).accepted; } finally { interaction = null;commandIndex = null; }
    },
    begin(token, target, operation) {
      const section = sections.get(token);
      if (interaction || gesture || !valid(section, operation) || !section.context.editable
        || section.source.styleName && native.allowStyleChild?.(section.source, target) !== true
        || !Number.isInteger(target?.index) || target.index < 0 || ![...EFFECT_NUMERIC_FIELDS, 'hex', 'opacity'].includes(target.field)
        || !section.source.targets.every(entry => (entry.model.effects || []).filter(Boolean)[target.index])) return null;
      const id = `effects-gesture:${++sequence}`, metadata = protocol(section, operation, id);
      if (!native.beforeMutation(metadata) || !metadata.isCurrent()) return null;
      gesture = { id, token, target: { ...target }, ticket: null };interaction = id;return id;
    },
    preview(token, id, value, operation) {
      const section = sections.get(token);
      if (gesture?.id !== id || gesture.token !== token || !valid(section, operation)) return false;
      const kind = ['hex', 'opacity'].includes(gesture.target.field) ? gesture.target.field : 'field';
      const result = apply(section, { kind, ...gesture.target, value }, operation, 'preview', gesture.ticket);
      gesture.ticket = result.ticket;return result.accepted;
    },
    finish(token, id, phase, operation) {
      const captured = gesture, section = sections.get(token);
      if (!captured || captured.id !== id || captured.token !== token) return false;
      try {
        if (!valid(section, operation)) { if (captured.ticket) native.finish(captured.ticket, section?.source, 'retire', null);return false; }
        return !captured.ticket || native.finish(captured.ticket, section.source, phase, protocol(section, operation, id)) === true;
      } finally { if (gesture === captured) { gesture = null;interaction = null; } }
    },
    parse(token, target, value, operation) { return valid(sections.get(token), operation) ? native.parse(target, value) : null; },
    step(token, target, value, direction, shift, operation) { return valid(sections.get(token), operation) ? native.step(target, value, direction, shift) : null; },
    placeMenu(token, menu, rect, operation) { const section = sections.get(token);return valid(section, operation) ? native.placeMenu(section.source, menu, rect) : null; },
    shaderAction(token, action, operation) {
      const section = sections.get(token);
      return valid(section, operation) && section.context.editable && ['agents', 'upgrade'].includes(action)
        && native.shaderAction?.(action) === true && valid(section, operation);
    },
    openNative(token, kind, index, anchor, operation) { const section = sections.get(token);return valid(section, operation) && native.openNative(section.source, kind, index, anchor, operation) === true; },
    closeTransient(token, operation) { return valid(sections.get(token), operation) && native.closeTransient(operation) === true; },
    release(token) {
      const captured = gesture;
      try { if (captured?.token === token && captured.ticket) native.finish(captured.ticket, sections.get(token)?.source, 'retire', null); }
      finally { if (captured?.token === token && gesture === captured) { gesture = null;interaction = null; }sections.delete(token); }
    },
    interaction: () => interaction,
    ownsIndex: index => !!interaction && (gesture?.target.index === index || commandIndex === index),
    dispose() {
      const captured = gesture;
      try { if (captured?.ticket) native.finish(captured.ticket, sections.get(captured.token)?.source, 'retire', null); }
      finally { sections.clear();if (gesture === captured) { gesture = null;interaction = null; } }
    },
  });
}

import { createVariableIdentityMap } from '../data/variable-resolver.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';
import { documentRecordsEquivalent } from '../core/document-records.js';

const key = value => JSON.stringify([value?.owner, value?.id]);
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const versioned = value => typeof value === 'string' && !!value || Number.isSafeInteger(value) && value >= 0;
const fields = collection => collection === 'strokes'
  ? ['strokes', 'strokeStyleRef', 'strokeStyleName'] : ['fills', 'fillStyleRef', 'fillStyleName'];

function consumers(resources) {
  const result = resources?.selectionColorConsumers;
  return Array.isArray(result) && result.length && result.every(consumer =>
    ['document', 'local'].includes(consumer.owner) && typeof consumer.id === 'string'
    && consumer.modes instanceof Map && Array.isArray(consumer.collections) && consumer.collections.length
    && consumer.collections.every(collection => ['fills', 'strokes'].includes(collection))) ? result : null;
}

/** Capability checks use only the picker lease's private captured resources.
 * They never read current selection, the legacy picker scope or global modes. */
export function selectionColorVariableAllowed(resources, variable, native) {
  if (!variable || variable.isSoftDeleted === true || native.variableResolvedType(variable) !== 'COLOR') return false;
  const targets = consumers(resources);if (!targets) return false;
  const scopes = new Set((variable.scopes || variable.variableScopes || []).map(value => String(value).toUpperCase()));
  for (const { modes, type, collections } of targets) {
    if (!resources.variableResolver.resolveColor(variable.id, modes)) return false;
    if (!scopes.size || scopes.has('ALL_SCOPES')) continue;
    const frame = ['FRAME', 'GROUP', 'SYMBOL', 'INSTANCE', 'COMPONENT', 'COMPONENT_SET', 'SECTION'].includes(type);
    for (const collection of collections) {
      if (collection === 'strokes' ? !scopes.has('STROKE')
        : !scopes.has('ALL_FILLS') && !scopes.has(type === 'TEXT' ? 'TEXT_FILL' : frame ? 'FRAME_FILL' : 'SHAPE_FILL')) return false;
    }
  }
  return true;
}

export function selectionColorStyleAllowed(resources, style) {
  if (!style || style.isSoftDeleted === true || style.styleType !== 'FILL'
    || !Array.isArray(style.fills) || !style.fills.length || style.fills.some(paint => !object(paint))
    || style.catalogOnly === true && style.applicationStatus !== 'ready') return false;
  const targets = consumers(resources);if (!targets) return false;
  for (const { modes } of targets) {
    for (const paint of style.fills) {
      const id = paintColorVariableId(paint);
      if (id && !resources.variableResolver.resolveColor(id, modes)) return false;
    }
  }
  return true;
}

/** Complete native palette plans. Library Style replaces every captured
 * consumer's owned Fill/Stroke stack (including local objects); Style detach
 * materializes those stacks. Variable bind/detach resolves ALL consumers before
 * constructing a plan. Installation, history, versions and ACK stay in the
 * existing record gesture owner. No successful UI action is fabricated here. */
export function createSelectionColorDefinitionPlan(native) {
  for (const name of ['readSource', 'readSlot', 'planRecords', 'prepared', 'canEdit', 'paintStylePatch',
    'styleRefMatchesNode', 'projectLocal', 'localObjectFromInspectorDraft', 'clonePaint',
    'readPaintCollection', 'variableResolvedType', 'defaultPaintForType']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Selection Color definitions require ${name}`);
  }
  let busy = false;
  return function plan(snapshot, command, { isCurrent, targets } = {}) {
    if (busy) return null;
    busy = true;
    try {
      const style = command?.kind === 'library-selection' && command.entryType === 'style';
      const bind = command?.kind === 'library-selection' && command.entryType === 'variable';
      const detach = command?.kind === 'detach-variable', detachStyle = command?.kind === 'detach-style';
      const { request, context, sources, slots, originals } = snapshot || {};
      if (!(style || bind || detach || detachStyle) || request?.collection !== 'selectionColors'
        || request.index !== 0 || typeof request.key !== 'string' || !request.key
        || !context?.available || !context.editable || !context.pageId
        || typeof isCurrent !== 'function' || !isCurrent() || !Array.isArray(sources) || !sources.length
        || !Array.isArray(slots) || !slots.length || !Array.isArray(originals)
        || !Array.isArray(targets) || !targets.length) return null;
      const bySource = new Map(), byOriginal = new Map(), targetKeys = new Set(), slotKeys = new Set(), groups = new Map();
      for (const source of sources) {
        if (!object(source?.record) || typeof source.id !== 'string' || !source.id || !versioned(source.version)
          || bySource.has(key(source)) || ['document', 'local'].includes(source.owner)
            && (source.record.id !== source.id || source.record.pageId !== context.pageId)) return null;
        bySource.set(key(source), source);
      }
      for (const original of originals) {
        if (!object(original?.record) || !bySource.has(key(original)) || byOriginal.has(key(original))) return null;
        byOriginal.set(key(original), original);
      }
      if (byOriginal.size !== bySource.size) return null;
      for (const target of targets) {
        if (!['document', 'local'].includes(target?.owner) || !bySource.has(key(target)) || targetKeys.has(key(target))) return null;
        targetKeys.add(key(target));
      }
      for (const slot of slots) {
        const identity = JSON.stringify([slot?.owner, slot?.id, slot?.collection, slot?.index]);
        if (!targetKeys.has(key(slot)) || !['fills', 'strokes'].includes(slot.collection)
          || !Number.isSafeInteger(slot.index) || slot.index < 0 || !versioned(slot.version)
          || typeof slot.exists !== 'boolean' || (slot.exists ? !object(slot.item) : slot.item !== null)
          || slotKeys.has(identity)) return null;
        slotKeys.add(identity);
        const groupKey = JSON.stringify([slot.owner, slot.id, slot.collection]);
        if (!groups.has(groupKey)) groups.set(groupKey, { source: bySource.get(key(slot)), collection: slot.collection });
      }
      if ([...targetKeys].some(identity => !slots.some(slot => key(slot) === identity))) return null;
      const current = () => isCurrent() === true && sources.every(source => {
        const live = native.readSource(source.owner, source.id, context);
        return live?.record === source.record && live.version === source.version;
      }) && slots.every(slot => {
        const live = native.readSlot(bySource.get(key(slot)), slot, context);
        return live?.version === slot.version && live.exists === slot.exists && live.item === slot.item;
      }) && isCurrent() === true;
      if (!current()) return null;
      const prepared = native.prepared(snapshot), resources = prepared?.resources;
      if (typeof resources?.selectionStyle !== 'boolean' || !current()
        || targets.some(target => native.canEdit(bySource.get(key(target)), command, context) !== true)) return null;
      const variables = createVariableIdentityMap(sources.filter(source => source.owner === 'variable').map(source => source.record));
      const definition = style ? bySource.get(key({ owner: 'style', id: command.id }))?.record : bind ? variables.get(command.id) : null;
      if (style && !selectionColorStyleAllowed(resources, definition)
        || bind && !selectionColorVariableAllowed(resources, definition, native)) return null;
      if (bind || detach) {
        const colors = new Map();
        // Resolve every slot before the shared record planner can invoke any
        // mutation callback. One palette variable row has one color per consumer;
        // reject an inconsistent cohort instead of guessing a concrete slot from
        // its scalar Selection Colors callback descriptor.
        for (const slot of slots) {
          if (!slot.exists) {
            if (resources.selectionStyle && slot.index > 0) continue;
            return null;
          }
          const variable = bind ? definition : variables.get(paintColorVariableId(slot.item));
          const source = bySource.get(key(slot)), modes = resources.modesForSource(source);
          const color = variable && modes && resources.variableResolver.resolveColor(variable.id, modes);
          if (!color || !current()) return null;
          if (colors.has(key(slot)) && colors.get(key(slot)) !== color) return null;
          colors.set(key(slot), color);
        }
        if (targets.some(target => !colors.has(key(target)))) return null;
        const result = native.planRecords(snapshot, (paint, target) => {
          const color = colors.get(key(target));
          if (!color || !current()) return { valid: false };
          if (bind && paintColorVariableId(paint) === definition.id) return { valid: true, nextPaint: paint };
          const solid = bind && String(paint.type || 'SOLID').toUpperCase() !== 'SOLID'
            ? native.defaultPaintForType('SOLID', paint) : paint;
          const nextPaint = paintWithoutColorVariableBinding(solid, color);
          return { valid: true, nextPaint: bind ? { ...nextPaint, colorVariableId: definition.id } : nextPaint };
        }, { isCurrent: current, authoredPaint: true, selectionStyle: resources.selectionStyle });
        return result && current() ? result : null;
      }
      const nextBySource = new Map(), owned = new Map();
      for (const { source, collection } of groups.values()) {
        const identity = key(source), before = nextBySource.get(identity) || source.record;
        const node = source.owner === 'local' ? native.projectLocal(before) : before;
        if (!node || !current()) return null;
        const ownedFields = owned.get(identity) || new Set();for (const field of fields(collection)) ownedFields.add(field);
        let next;
        if (style) next = native.styleRefMatchesNode(node[fields(collection)[1]], definition) ? before
          : { ...before, ...native.paintStylePatch(definition, collection) };
        else {
          const stack = native.readPaintCollection(node, collection);
          if (!Array.isArray(stack)) return null;
          next = nodeWithDetachedPaintStyle(before, collection, native.clonePaint(stack));
        }
        if (!object(next) || !Array.isArray(next[collection]) || !current()) return null;
        nextBySource.set(identity, next);owned.set(identity, ownedFields);
      }
      const documentRecords = new Map(), localRecords = new Map(), changes = [], touchedSlots = [];
      for (const [identity, draft] of nextBySource) {
        const source = bySource.get(identity);let next = draft;
        if (source.owner === 'local') {
          const projected = native.projectLocal(source.record);
          if (projected?.sourceLocalObjectId !== source.id || projected.pageId !== context.pageId) return null;
          const minimal = { id: projected.id, sourceLocalObjectId: source.id, pageId: context.pageId };
          for (const field of owned.get(identity)) if (Object.hasOwn(draft, field)) minimal[field] = native.clonePaint(draft[field]);
          const converted = native.localObjectFromInspectorDraft(source.record, minimal);
          if (converted?.id !== source.id || converted.pageId !== context.pageId || !current()) return null;
          next = { ...source.record };
          for (const field of owned.get(identity)) {
            if (Object.hasOwn(converted, field)) next[field] = converted[field];else delete next[field];
            if (Array.isArray(next[field])) next[field] = next[field].map((paint, index) =>
              documentRecordsEquivalent(paint, source.record[field]?.[index]) ? source.record[field][index] : paint);
          }
        }
        if (documentRecordsEquivalent(next, source.record)) next = source.record;
        else changes.push(Object.freeze({ owner: source.owner, id: source.id, previousRecord: source.record, record: next }));
        (source.owner === 'local' ? localRecords : documentRecords).set(source.id, next);
        for (const collection of new Set(slots.filter(slot => key(slot) === identity).map(slot => slot.collection))) {
          const before = source.record[collection] || [], after = next[collection] || [];
          for (let index = 0; index < Math.max(before.length, after.length); index++) if (before[index] !== after[index]) {
            touchedSlots.push(Object.freeze({ owner: source.owner, id: source.id, collection, index,
              previousExists: index < before.length, previousItem: before[index] ?? null,
              exists: index < after.length, item: after[index] ?? null }));
          }
        }
      }
      return current() ? Object.freeze({ documentRecords, localRecords, changes: Object.freeze(changes),
        touchedSlots: Object.freeze(touchedSlots), changed: changes.length > 0 }) : null;
    } finally { busy = false; }
  };
}

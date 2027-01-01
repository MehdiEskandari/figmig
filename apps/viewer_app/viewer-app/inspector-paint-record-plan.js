import { documentRecordsEquivalent } from '../core/document-records.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';

const owners = new Set(['document', 'local']);
const sourceOwners = new Set(['document', 'local', 'page', 'tool', 'draft', 'style', 'variable']);
const collections = new Set(['fills', 'strokes', 'effects', 'layoutGrids']);
const keyOf = value => JSON.stringify([value?.owner, value?.id]);
const slotKey = value => JSON.stringify([value.owner, value.id, value.collection, value.index]);
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const versioned = value => typeof value === 'string' && value.length > 0 || Number.isSafeInteger(value) && value >= 0;
const styleFields = collection => collection === 'strokes' ? ['strokeStyleRef', 'strokeStyleName'] : ['fillStyleRef', 'fillStyleName'];

/** Private native record planning only. No installation, history, publication,
 * source-version allocation, reflow, current-selection lookup or UI DTOs.
 *
 * plan(snapshot, mutatePaint, {isCurrent, authoredPaint?, selectionStyle?})
 * consumes the capture's complete accepted source/slot closure. mutatePaint
 * receives a detached per-target paint and scalar {owner,id,collection,index},
 * returning paint-editor-values' {valid,nextPaint,activeGradientStop?}. Its
 * `changed` flag is not an authority: native record equivalence decides no-op.
 * Selection Colors callbacks also receive paintCollection, the concrete Fill
 * or Stroke domain behind their shared collection alias. Native commands must
 * use that field when joining results back to complete captured paint slots.
 * selectionStyle is REQUIRED for Selection Colors; pin the original native
 * scope.entry.styleId decision at capture. Never resolve a new selection here.
 *
 * Dependencies: readSource/readSlot from inspector-paint-targets; clonePaint,
 * projectLocal (inspectorNodeForLocalObject), localObjectFromInspectorDraft,
 * rgbaParts/rgbaFromParts/clamp, effectTypeValue/effectDefaultColorForType/
 * normalizeEffectRecord, normalizeLayoutGuide, selectionColorStyleReplacementPaint.
 * Optional missingPaint(slot,source,context) is an explicit native authorization
 * and template for a captured absent fills/strokes[0], not an inferred default.
 *
 * Maps contain complete records for SLOT owners, including unchanged refs;
 * dependency sources are only guards. changes and touchedSlots contain actual
 * changes only. No successor versions are fabricated: installer must allocate
 * them, declare exact sources/slots, silently install, then acknowledge the
 * complete capture BEFORE publication. Styled-stack replacement also reports
 * captured higher-index tombstones. The capture/transaction owns rollback.
 *
 * Effects use each target's own pseudo paint (the old mixed writer reused the
 * primary effect's metadata). Guides normalize only the target slot (the old
 * writer normalized unrelated guides too). These bounded footprint corrections
 * deliberately are not byte-for-byte parity with those native defects.
 */
export function createInspectorPaintRecordPlan(native) {
  for (const name of ['readSource', 'readSlot', 'clonePaint', 'projectLocal', 'localObjectFromInspectorDraft',
    'rgbaParts', 'rgbaFromParts', 'clamp', 'effectTypeValue', 'effectDefaultColorForType',
    'normalizeEffectRecord', 'normalizeLayoutGuide', 'selectionColorStyleReplacementPaint']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint record plan requires ${name}`);
  }
  let busy = false;
  return function plan(snapshot, mutatePaint, options = {}) {
    if (busy) return null;
    busy = true;
    try {
      const { request, context, sources, slots, originals } = snapshot || {};
      const { isCurrent, authoredPaint = false, selectionStyle } = options;
      const selection = request?.collection === 'selectionColors';
      if ((!collections.has(request?.collection) && !selection) || typeof mutatePaint !== 'function'
        || typeof isCurrent !== 'function' || isCurrent() !== true || !context?.available || !context.editable
        || !context.pageId || !Number.isSafeInteger(request.index) || request.index < 0
        || typeof authoredPaint !== 'boolean' || (selection && (typeof selectionStyle !== 'boolean' || request.index !== 0 || !request.key))
        || !Array.isArray(sources) || !sources.length || !Array.isArray(slots) || !slots.length
        || !Array.isArray(originals)) return null;
      const bySource = new Map(), byOriginal = new Map(), bySlot = new Map(), groups = new Map();
      for (const source of sources) {
        if (!source?.record || typeof source.record !== 'object' || !sourceOwners.has(source.owner)
          || !versioned(source.version) || typeof source.id !== 'string' || !source.id
          || bySource.has(keyOf(source)) || owners.has(source.owner) && (source.record.id !== source.id || source.record.pageId !== context.pageId)) return null;
        bySource.set(keyOf(source), source);
      }
      for (const original of originals) {
        if (!bySource.has(keyOf(original)) || byOriginal.has(keyOf(original)) || !original?.record || typeof original.record !== 'object'
          || owners.has(original.owner) && (original.record.id !== original.id || original.record.pageId !== context.pageId)) return null;
        byOriginal.set(keyOf(original), original.record);
      }
      if (byOriginal.size !== bySource.size) return null;
      for (const slot of slots) {
        const source = bySource.get(keyOf(slot));
        if (!slot || !source || !owners.has(slot.owner) || !collections.has(slot.collection)
          || !Number.isSafeInteger(slot.index) || slot.index < 0 || typeof slot.exists !== 'boolean' || !versioned(slot.version)
          || (slot.exists ? !object(slot.item) : slot.item !== null) || bySlot.has(slotKey(slot))
          || (selection ? !['fills', 'strokes'].includes(slot.collection)
            : slot.collection !== request.collection || slot.index !== request.index)) return null;
        bySlot.set(slotKey(slot), slot);
        const groupKey = JSON.stringify([slot.owner, slot.id, slot.collection]);
        if (!groups.has(groupKey)) groups.set(groupKey, { source, collection: slot.collection, slots: [] });
        groups.get(groupKey).slots.push(slot);
      }
      function current() {
        if (isCurrent() !== true) return false;
        for (const source of sources) {
          const live = native.readSource(source.owner, source.id, context);
          if (live?.record !== source.record || live?.version !== source.version
            || live.owner !== undefined && live.owner !== source.owner || live.id !== undefined && live.id !== source.id) return false;
        }
        for (const slot of slots) {
          const live = native.readSlot(bySource.get(keyOf(slot)), slot, context);
          if (live?.exists !== slot.exists || !Object.is(live?.item, slot.item) || live?.version !== slot.version
            || ['owner', 'id', 'collection', 'index'].some(key => live[key] !== undefined && live[key] !== slot[key])) return false;
        }
        return isCurrent() === true;
      }
      if (!current()) return null;
      const nextBySource = new Map(), ownedBySource = new Map(), slotResults = [];
      function mutate(paint, slot, collection = slot.collection) {
        const detached = native.clonePaint(paint);
        if (!object(detached) || detached === paint || !current()) return null;
        const result = mutatePaint(detached, Object.freeze({ owner: slot.owner, id: slot.id, collection, index: slot.index,
          ...(selection ? { paintCollection: slot.collection } : {}) }));
        if (!current() || result?.valid !== true || !object(result.nextPaint) || typeof result.then === 'function'
          || result.activeGradientStop !== undefined && (!Number.isSafeInteger(result.activeGradientStop) || result.activeGradientStop < 0)) return null;
        if (result.activeGradientStop !== undefined) slotResults.push(Object.freeze({ owner: slot.owner, id: slot.id,
          collection: slot.collection, index: slot.index, activeGradientStop: result.activeGradientStop }));
        return documentRecordsEquivalent(paint, result.nextPaint) ? paint : result.nextPaint;
      }
      function editSelection(paint, slot) {
        const solid = !authoredPaint && String(paint.type || 'SOLID').toUpperCase() === 'SOLID';
        const parts = solid ? native.rgbaParts(paint.color) : null;
        const normalized = solid ? { ...paint, color: native.rgbaFromParts({ ...parts, a: 1 }), opacity: parts.a * (paint.opacity ?? 1) } : paint;
        const next = mutate(normalized, slot, 'selectionColors');
        if (!next) return null;
        if (documentRecordsEquivalent(next, normalized)) return paint;
        if (!authoredPaint && paintColorVariableId(paint) && paintColorVariableId(next)) {
          return next.color !== normalized.color || next.opacity !== normalized.opacity
            ? paintWithoutColorVariableBinding(next) : { ...next, color: paint.color, opacity: paint.opacity };
        }
        return next;
      }
      for (const group of groups.values()) {
        const { source, collection } = group, key = keyOf(source), record = nextBySource.get(key) || source.record;
        const previous = record[collection];
        if (previous != null && !Array.isArray(previous)) return null;
        let paints = Array.isArray(previous) ? [...previous] : [];
        if (selection && selectionStyle) {
          const original = byOriginal.get(key), stack = original[collection];
          if (!Array.isArray(stack) || !stack.length || paints.length > stack.length || group.slots.length !== stack.length
            || stack.some((paint, index) => !object(paint) || !group.slots.some(slot => slot.index === index))) return null;
          const slot = group.slots.find(slot => slot.index === 0), reference = record[styleFields(collection)[0]];
          const paint = reference ? native.selectionColorStyleReplacementPaint() : paints[0];
          if (!object(paint)) return null;
          const next = editSelection(paint, slot);if (!next) return null;
          paints = [next];
        } else {
          for (const slot of group.slots) {
            let paint = slot.item;
            if (!slot.exists) {
              if (selection || !['fills', 'strokes'].includes(collection) || slot.index !== 0 || paints.length
                || typeof native.missingPaint !== 'function') return null;
              paint = native.missingPaint(slot, source, context);
              if (!object(paint) || !current()) return null;
            }
            let next;
            if (selection) next = editSelection(paint, slot);
            else if (collection === 'effects') {
              const effect = native.normalizeEffectRecord(native.clonePaint(paint));
              const rgba = native.rgbaParts(effect.color || native.effectDefaultColorForType(native.effectTypeValue(effect)));
              const pseudo = { ...effect, type: 'SOLID', color: native.rgbaFromParts({ ...rgba, a: 1 }), opacity: native.clamp(rgba.a ?? 1, 0, 1) };
              const changed = mutate(pseudo, slot);
              if (!changed || changed.type !== 'SOLID') return null;
              if (documentRecordsEquivalent(changed, pseudo)) next = paint;
              else {
                const color = native.rgbaParts(changed.color || pseudo.color, pseudo.color);
                // Absent binding fields on an explicit color edit mean detach.
                // Merging the bound original would silently resurrect them.
                next = { ...paintWithoutColorVariableBinding(effect), ...changed, type: native.effectTypeValue(effect),
                  color: native.rgbaFromParts({ ...color, a: native.clamp(changed.opacity ?? pseudo.opacity, 0, 1) }) };
                delete next.opacity;
                next = native.normalizeEffectRecord(next, next.type);
              }
            } else if (collection === 'layoutGrids') {
              const guide = native.normalizeLayoutGuide(native.clonePaint(paint));
              next = mutate(guide, slot);
              if (!next || next.type !== guide.type || next.pattern !== guide.pattern) return null;
              next = documentRecordsEquivalent(guide, next) ? paint : native.normalizeLayoutGuide(next);
            } else next = mutate(paint, slot);
            if (!next) return null;
            paints[slot.index] = documentRecordsEquivalent(paint, next) && slot.exists ? paint : next;
          }
        }
        if (!current()) return null;
        let next = { ...record, [collection]: paints };
        const owned = ownedBySource.get(key) || new Set();owned.add(collection);
        if (['fills', 'strokes'].includes(collection)) {
          if (!selection || selectionStyle || !documentRecordsEquivalent(previous, paints)) next = nodeWithDetachedPaintStyle(record, collection, paints);
          for (const field of styleFields(collection)) if (Object.hasOwn(next, field)) owned.add(field);
        } else if (collection === 'effects' && !documentRecordsEquivalent(previous, paints) && (record.effectStyleRef || record.effectStyleName)) {
          next.effectStyleRef = null;next.effectStyleName = '';owned.add('effectStyleRef');owned.add('effectStyleName');
        } else if (collection === 'layoutGrids' && !documentRecordsEquivalent(previous, paints)) {
          next.gridStyleRef = null;next.gridStyleName = '';owned.add('gridStyleRef');owned.add('gridStyleName');
        }
        nextBySource.set(key, next);ownedBySource.set(key, owned);
      }
      const documentRecords = new Map(), localRecords = new Map(), changes = [], touchedSlots = [];
      for (const [key, draft] of nextBySource) {
        const source = bySource.get(key);let next = draft;
        if (source.owner === 'local') {
          const projected = native.projectLocal(source.record);
          if (projected?.sourceLocalObjectId !== source.id || projected.pageId !== context.pageId || !current()) return null;
          const minimal = { id: projected.id, sourceLocalObjectId: source.id, pageId: context.pageId };
          const owned = ownedBySource.get(key);
          for (const field of owned) if (Object.hasOwn(draft, field)) minimal[field] = native.clonePaint(draft[field]);
          const converted = native.localObjectFromInspectorDraft(source.record, minimal);
          if (converted?.id !== source.id || converted.pageId !== context.pageId || !current()) return null;
          next = { ...source.record };
          for (const field of owned) {
            if (Object.hasOwn(converted, field)) next[field] = converted[field];else delete next[field];
            if (Array.isArray(next[field])) next[field] = next[field].map((item, index) =>
              documentRecordsEquivalent(item, source.record[field]?.[index]) ? source.record[field][index] : item);
          }
        }
        if (next.id !== source.id || next.pageId !== context.pageId) return null;
        if (documentRecordsEquivalent(next, source.record)) next = source.record;
        else changes.push(Object.freeze({ owner: source.owner, id: source.id, previousRecord: source.record, record: next }));
        (source.owner === 'local' ? localRecords : documentRecords).set(source.id, next);
        for (const slot of slots.filter(slot => keyOf(slot) === key)) {
          const item = next[slot.collection]?.[slot.index] ?? null, exists = item !== null;
          if (exists !== slot.exists || item !== slot.item) touchedSlots.push(Object.freeze({ owner: slot.owner, id: slot.id,
            collection: slot.collection, index: slot.index, previousExists: slot.exists, previousItem: slot.item, exists, item }));
        }
      }
      if (!current()) return null;
      return Object.freeze({ documentRecords, localRecords, changes: Object.freeze(changes),
        touchedSlots: Object.freeze(touchedSlots), slotResults: Object.freeze(slotResults), changed: changes.length > 0 });
    } finally { busy = false; }
  };
}

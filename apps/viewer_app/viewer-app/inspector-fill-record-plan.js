import { documentRecordsEquivalent } from '../core/document-records.js';
import { mixedInspectorPaintStack } from './mixed-inspector-selection-utils.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';
import { frameSupportsBackgroundVisibleInExports } from '../inspector/fill-section.js';

const key = value => JSON.stringify([value?.owner, value?.id]);
const nodeOwners = new Set(['document', 'local']);
const sourceOwners = new Set([...nodeOwners, 'page', 'tool', 'draft', 'style', 'variable']);
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const versioned = value => typeof value === 'string' && value.length > 0 || Number.isSafeInteger(value) && value >= 0;
const defaultFill = () => ({ type: 'SOLID', visible: true, opacity: 1,
  blendMode: 'NORMAL', color: 'rgba(110,126,181,1)' });

/** Pure collection-changing Fill plans. No selection reads, writes, history,
 * version allocation, publication, picker opening or DOM state.
 *
 * plan(snapshot, command, {isCurrent, targets}) consumes the private captured
 * context/sources plus the ORIGINAL section targets, [{owner,id}]. Dependency
 * sources are checked but are never inferred to be mutation targets. Native
 * canEdit(source,command,context) validates the current capability/route; the
 * caller owns scope retirement and page/actor/permission epochs.
 *
 * Sources/slots must remain canonical through every injected helper. Existing
 * slots are checked if supplied; a collection command does not fabricate a
 * projected paint as a backing slot. Complete source refs/versions fence all
 * collection positions, including absent/empty stacks. Installation must
 * separately declare the exact successor sources/slots and acknowledge the
 * entire batch before any subscriber runs.
 *
 * Commands: fills add(append|replace), remove, reorder, toggle-visibility and
 * remove-style, plus export-visibility({checked:boolean}) on one eligible FRAME.
 * Export visibility owns only raw backgroundVisible (including local frames);
 * it does not convert/normalize paints or detach a style. Other direct edits detach linked Fill identity; remove-style also
 * empties the stack. No unused detach-only action is invented. Stroke is
 * intentionally rejected: its structural mutations can require native reflow.
 * Row value/binding plans remain in the shared paint record planner.
 *
 * Native deps: readSource/readSlot, canEdit, projectLocal,
 * localObjectFromInspectorDraft, clonePaint and reorderArray. Local conversion
 * is limited to owned Fill fields; normalized shape defaults/geometry never
 * leak into a color-only mutation. openPicker is a scalar post-ACK hint only.
 * Explicit empty Fill stacks are authored removal, including local targets.
 * Keep that intent if an older converter still substitutes default grey; native
 * restore normalization must also preserve [] for persistence to stay correct.
 */
export function createInspectorFillRecordPlan(native) {
  for (const name of ['readSource', 'readSlot', 'canEdit', 'projectLocal',
    'localObjectFromInspectorDraft', 'clonePaint', 'reorderArray']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Fill record plan requires ${name}`);
  }
  let busy = false;
  return function plan(snapshot, command, { isCurrent, targets } = {}) {
    if (busy) return null;
    busy = true;
    try {
      const { context, sources, slots = [] } = snapshot || {};
      if (!object(command) || !context?.available || !context.editable || !context.pageId
        || typeof isCurrent !== 'function' || isCurrent() !== true
        || !Array.isArray(sources) || !sources.length || !Array.isArray(slots)
        || !Array.isArray(targets) || !targets.length) return null;
      const rowCommand = ['remove', 'reorder', 'toggle-visibility'].includes(command.kind);
      const exportCommand = command.kind === 'export-visibility';
      if ((!rowCommand && !exportCommand && !['add', 'remove-style'].includes(command.kind))
        || !exportCommand && (rowCommand ? command.target?.collection : command.collection) !== 'fills'
        || exportCommand && (typeof command.checked !== 'boolean' || targets.length !== 1)
        || rowCommand && (!Number.isSafeInteger(command.target?.sourceIndex) || command.target.sourceIndex < 0)
        || command.kind === 'reorder' && (!Number.isSafeInteger(command.toSourceIndex) || command.toSourceIndex < 0)
        || command.kind === 'add' && !['append', 'replace'].includes(command.mode)) return null;
      const bySource = new Map(), targetKeys = new Set(), slotKeys = new Set();
      for (const source of sources) {
        if (!sourceOwners.has(source?.owner) || typeof source.id !== 'string' || !source.id
          || !source.record || typeof source.record !== 'object' || !versioned(source.version)
          || bySource.has(key(source)) || nodeOwners.has(source.owner)
            && (source.record.id !== source.id || source.record.pageId !== context.pageId)) return null;
        bySource.set(key(source), source);
      }
      for (const target of targets) {
        if (!nodeOwners.has(target?.owner) || typeof target.id !== 'string' || !target.id
          || !bySource.has(key(target)) || targetKeys.has(key(target))) return null;
        targetKeys.add(key(target));
      }
      for (const slot of slots) {
        const slotKey = JSON.stringify([slot?.owner, slot?.id, slot?.collection, slot?.index]);
        if (!bySource.has(key(slot)) || typeof slot.collection !== 'string'
          || !Number.isSafeInteger(slot.index) || slot.index < 0 || !versioned(slot.version)
          || typeof slot.exists !== 'boolean' || (slot.exists ? slot.item == null : slot.item !== null)
          || slotKeys.has(slotKey)) return null;
        slotKeys.add(slotKey);
      }
      function current() {
        if (isCurrent() !== true) return false;
        for (const source of sources) {
          const live = native.readSource(source.owner, source.id, context);
          if (live?.record !== source.record || live?.version !== source.version
            || live.owner !== undefined && live.owner !== source.owner || live.id !== undefined && live.id !== source.id) return false;
        }
        for (const slot of slots) {
          const live = native.readSlot(bySource.get(key(slot)), slot, context);
          if (live?.exists !== slot.exists || !Object.is(live?.item, slot.item) || live?.version !== slot.version
            || ['owner', 'id', 'collection', 'index'].some(field => live[field] !== undefined && live[field] !== slot[field])) return false;
        }
        return isCurrent() === true;
      }
      if (!current()) return null;
      if (exportCommand) {
        const source = bySource.get(key(targets[0]));
        if (native.canEdit(source, command, context) !== true || !current()) return null;
        const node = source.owner === 'local' ? native.projectLocal(source.record) : source.record;
        if (!node || node.pageId !== context.pageId || source.owner === 'local' && node.sourceLocalObjectId !== source.id
          || !frameSupportsBackgroundVisibleInExports(node) || !current()) return null;
        // The old checkbox authors an explicit boolean. Copy raw native data so
        // local converter defaults and paint/style metadata never enter this edit.
        const changed = source.record.backgroundVisible !== command.checked;
        const next = changed ? { ...source.record, backgroundVisible: command.checked } : source.record;
        const documentRecords = new Map(), localRecords = new Map();
        (source.owner === 'local' ? localRecords : documentRecords).set(source.id, next);
        const changes = changed ? [Object.freeze({ owner: source.owner, id: source.id, previousRecord: source.record, record: next })] : [];
        const slotResults = slots.filter(slot => key(slot) === key(source)).map(slot => Object.freeze({
          owner: slot.owner, id: slot.id, collection: slot.collection, index: slot.index, exists: slot.exists, item: slot.item }));
        return current() ? Object.freeze({ documentRecords, localRecords, changes: Object.freeze(changes),
          touchedSlots: Object.freeze([]), slotResults: Object.freeze(slotResults), changed }) : null;
      }
      const entries = [];
      for (const target of targets) {
        const source = bySource.get(key(target));
        if (native.canEdit(source, command, context) !== true || !current()) return null;
        if (source.record.fills != null && !Array.isArray(source.record.fills)) return null;
        const node = source.owner === 'local' ? native.projectLocal(source.record) : source.record;
        if (!node || node.pageId !== context.pageId || source.owner === 'local' && node.sourceLocalObjectId !== source.id
          || node.fills != null && !Array.isArray(node.fills) || !current()) return null;
        const paints = node.fills || [];
        if (paints.some(paint => !object(paint))) return null;
        entries.push({ source, node, paints });
      }
      const aggregate = mixedInspectorPaintStack(entries.map(entry => entry.paints));
      if (aggregate.kind === 'unsupported') return null;
      const mixed = entries.length > 1 && aggregate.kind === 'mixed';
      // The actual mixed Fill surface has replacement, not primary-only rows.
      if (command.kind === 'add' && (command.mode === 'replace') !== mixed || rowCommand && mixed) return null;
      const documentRecords = new Map(), localRecords = new Map(), changes = [], touchedSlots = [], slotResults = [];
      for (const { source, node, paints } of entries) {
        let nextPaints = paints.slice();
        const index = command.target?.sourceIndex;
        if (rowCommand && (index >= paints.length || command.kind === 'reorder' && command.toSourceIndex >= paints.length)) return null;
        if (command.kind === 'reorder' && command.toSourceIndex === index) {
          // Native reorder returns before detach/history when the index is unchanged.
          (source.owner === 'local' ? localRecords : documentRecords).set(source.id, source.record);
          continue;
        }
        if (command.kind === 'add') nextPaints = command.mode === 'replace' ? [defaultFill()] : [...paints, defaultFill()];
        else if (command.kind === 'remove') nextPaints.splice(index, 1);
        else if (command.kind === 'remove-style') nextPaints = [];
        else if (command.kind === 'toggle-visibility') nextPaints[index] = { ...paints[index], visible: paints[index].visible === false };
        else nextPaints = native.reorderArray(nextPaints, index, command.toSourceIndex);
        if (!Array.isArray(nextPaints) || nextPaints.some(paint => !object(paint)) || !current()) return null;
        // The projection may synthesize empty style fields. Authored source
        // presence owns detach metadata; projection owns only editable paints.
        const draft = nodeWithDetachedPaintStyle(source.record, 'fills', nextPaints);
        const fields = ['fills', ...['fillStyleRef', 'fillStyleName'].filter(field => Object.hasOwn(draft, field))];
        let next = source.record;
        if (source.owner === 'local') {
          const minimal = { id: node.id, sourceLocalObjectId: source.id, pageId: context.pageId };
          for (const field of fields) minimal[field] = native.clonePaint(draft[field]);
          if (!current()) return null;
          const converted = native.localObjectFromInspectorDraft(source.record, minimal);
          if (converted?.id !== source.id || converted.pageId !== context.pageId || !current()) return null;
          next = { ...source.record };
          for (const field of fields) {
            if (Object.hasOwn(converted, field)) next[field] = converted[field];else delete next[field];
          }
          if (draft.fills.length === 0) next.fills = [];
        } else next = { ...source.record, ...Object.fromEntries(fields.map(field => [field, draft[field]])) };
        if (!Array.isArray(next.fills) || next.fills.some(paint => !object(paint))) return null;
        // Follow the original row through the actual splice/reorder. Matching by
        // value alone aliases equal paints, or reuses an existing slot's identity
        // for a newly appended paint. Local projection/conversion can clone the
        // rows, so restore only the corresponding unchanged authored backing.
        next.fills = next.fills.map((paint, index) => {
          const originalIndex = paints.indexOf(nextPaints[index]);
          const original = source.record.fills?.[originalIndex];
          return original && documentRecordsEquivalent(original, paint) ? original : paint;
        });
        if (documentRecordsEquivalent(next, source.record)) next = source.record;
        else changes.push(Object.freeze({ owner: source.owner, id: source.id, previousRecord: source.record, record: next }));
        (source.owner === 'local' ? localRecords : documentRecords).set(source.id, next);
        const before = source.record.fills || [], after = next.fills || [];
        for (let index = 0; index < Math.max(before.length, after.length); index++) {
          if (Object.is(before[index], after[index])) continue;
          touchedSlots.push(Object.freeze({ owner: source.owner, id: source.id, collection: 'fills', index,
            previousExists: index < before.length, previousItem: before[index] ?? null,
            exists: index < after.length, item: after[index] ?? null }));
        }
        for (const slot of slots.filter(slot => key(slot) === key(source))) {
          const item = slot.collection === 'fills' ? next.fills?.[slot.index] ?? null : slot.item;
          slotResults.push(Object.freeze({ owner: slot.owner, id: slot.id, collection: slot.collection, index: slot.index,
            exists: item !== null, item }));
        }
      }
      if (!current()) return null;
      return Object.freeze({ documentRecords, localRecords, changes: Object.freeze(changes),
        touchedSlots: Object.freeze(touchedSlots), slotResults: Object.freeze(slotResults), changed: changes.length > 0,
        ...(changes.length && command.kind === 'add' && command.mode === 'replace'
          ? { openPicker: Object.freeze({ collection: 'fills', sourceIndex: 0 }) } : {}) });
    } finally { busy = false; }
  };
}

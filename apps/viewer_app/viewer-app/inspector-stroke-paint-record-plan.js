import { documentRecordsEquivalent } from '../core/document-records.js';
import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';

const key = value => `${value.owner}:${value.id ?? value.sourceId}`;

/** Native Stroke collection mutations include geometry: first Add authors a
 * minimum weight, and Add/Remove/visibility can reflow stroke-including parents.
 * The complete original source closure must already be present in snapshot;
 * recordPlan.capture validates the native hierarchy but may not expand that
 * authorization. Shared Paint install/history then owns the exact full batch.
 * No Fill descriptor substitution, live selection lookup or scalar-only patch.
 */
export function createInspectorStrokePaintRecordPlan(native) {
  for (const name of ['readSource', 'projectTarget', 'readPaintCollection', 'reorderArray', 'canEdit', 'strokeAncestorConsumes', 'primary']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Stroke paint plan requires ${name}`);
  }
  if (!native.records?.capture || !native.records?.plan) throw new TypeError('Stroke paint plan requires captured geometry planner');
  return (snapshot, command, { targets, isCurrent } = {}) => {
    if (!snapshot?.context?.editable || !Array.isArray(snapshot.sources) || !Array.isArray(targets) || !targets.length
      || typeof isCurrent !== 'function' || !isCurrent()) return null;
    const row = ['remove', 'reorder', 'toggle-visibility'].includes(command?.kind);
    if ((row ? command.target?.collection : command?.collection) !== 'strokes'
      || !row && !['add', 'remove-style'].includes(command.kind)
      || command.kind === 'add' && command.mode !== 'append'
      || row && (!Number.isSafeInteger(command.target.sourceIndex) || command.target.sourceIndex < 0)
      || command.kind === 'reorder' && (!Number.isSafeInteger(command.toSourceIndex) || command.toSourceIndex < 0)) return null;
    const sources = new Map(snapshot.sources.map(source => [key(source), source]));
    if (sources.size !== snapshot.sources.length || new Set(targets.map(key)).size !== targets.length) return null;
    const current = () => isCurrent() && snapshot.sources.every(source => {
      const live = native.readSource(source.owner, source.id, snapshot.context);
      return live?.record === source.record && live.version === source.version;
    }) && isCurrent();
    if (!current()) return null;
    const entries = targets.map(target => {
      const source = sources.get(key(target));
      if (!source || !['document', 'local'].includes(source.owner) || native.canEdit(source, command, snapshot.context) !== true) return null;
      const inspectorNode = native.projectTarget(source.owner, source.record);
      return inspectorNode && { owner: source.owner, sourceId: source.id, key: key(source),
        pageId: source.record.pageId, record: source.record, inspectorNode, locked: false, layerVirtual: false };
    });
    if (entries.some(entry => !entry) || !current()) return null;
    const originalPrimary = native.primary(snapshot);
    const primary = entries.find(entry => key(entry) === key(originalPrimary || {}));
    if (!primary) return null;
    const selection = { entries, rootEntries: entries, primary, isMulti: entries.length > 1 };
    const reflow = command.kind !== 'reorder' && entries.some(entry => native.strokeAncestorConsumes(entry.inspectorNode, 'stroke') === true);
    const mutation = {
      reflow, ownedFields: ['strokes', 'strokeStyleRef', 'strokeStyleName', ...(command.kind === 'add' ? ['strokeWeight'] : [])],
      options: { kind: 'appearance', historyLabel: 'change stroke' },
      mutate(node) {
        const paints = native.readPaintCollection(node, 'strokes');
        if (!Array.isArray(paints) || row && (!paints[command.target.sourceIndex]
          || command.kind === 'reorder' && !paints[command.toSourceIndex])) return null;
        const before = node.strokes || [], index = command.target?.sourceIndex;
        let next = paints.slice();
        if (command.kind === 'add') next.push({ type: 'SOLID', visible: true, opacity: 1, blendMode: 'NORMAL', color: 'rgba(0,0,0,1)' });
        else if (command.kind === 'remove-style') next = [];
        else if (command.kind === 'remove') next.splice(index, 1);
        else if (command.kind === 'toggle-visibility') next[index] = { ...next[index], visible: next[index].visible === false };
        else {
          if (index === command.toSourceIndex) return node;
          next = native.reorderArray(next, index, command.toSourceIndex);
        }
        // Preserve actual unmodified paint identities, including equal-valued
        // paints at distinct source indices. Native collection reads may clone.
        next = next.map(paint => {
          const oldIndex = paints.indexOf(paint), previous = before[oldIndex];
          return previous && documentRecordsEquivalent(previous, paint) ? previous : paint;
        });
        return { ...nodeWithDetachedPaintStyle(node, 'strokes', next),
          ...(command.kind === 'add' && !paints.length ? { strokeWeight: Math.max(Number(node.strokeWeight) || 0, 1) } : {}) };
      },
    };
    const captured = native.records.capture(selection, mutation, { isCurrent: current });
    if (!captured || captured.targets.some(target => {
      const source = sources.get(key(target));return source?.record !== target.record || source.version !== target.version;
    })) return null;
    const result = native.records.plan(captured, mutation, { isCurrent: current });
    if (!result || !current()) return null;
    const changes = [], touchedSlots = [], slotResults = [];
    for (const [owner, records] of [['document', result.documentRecords], ['local', result.localRecords]]) for (const [id, record] of records) {
      const source = sources.get(key({ owner, id }));if (!source) return null;
      if (!documentRecordsEquivalent(source.record, record)) changes.push({ owner, id, previousRecord: source.record, record });
      else records.set(id, source.record);
      const before = source.record.strokes || [], after = record.strokes || [];
      for (let index = 0; index < Math.max(before.length, after.length); index++) if (before[index] !== after[index]) touchedSlots.push({
        owner, id, collection: 'strokes', index, previousExists: index < before.length, previousItem: before[index] ?? null,
        exists: index < after.length, item: after[index] ?? null,
      });
    }
    for (const slot of snapshot.slots || []) {
      const record = (slot.owner === 'document' ? result.documentRecords : result.localRecords).get(slot.id)
        || sources.get(key(slot))?.record;
      if (!record) return null;
      const item = record[slot.collection]?.[slot.index] ?? null;
      slotResults.push({ ...slot, item, exists: item !== null });
    }
    return current() ? { ...result, changes, touchedSlots, slotResults, changed: changes.length > 0 } : null;
  };
}

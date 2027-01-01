import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';
import { createPaintDefinitionCreateCapture } from './paint-definition-create-capture.js';
import { createVariableDefinition } from '../data/variable-lifecycle.js';
import { layoutGuideWithNumberBinding } from '../data/layout-guide-variable-bindings.js';

const fields = new Set(['size', 'margin', 'gutter']);
const key = value => JSON.stringify([value.owner, value.id]);
let sequence = 0;

/** Guide Number creation transfers canonical consumers, ancestors and catalogs
 * once. Only form scalars leave this owner; the native definition transaction
 * owns the complete definition/consumer/history/persistence batch. */
export function createInspectorGuidesVariableCreate(native) {
  const readers = createInspectorPaintTargets({ ...native, dependencies: () => null });
  const capture = createPaintDefinitionCreateCapture({ ...native,
    readSource: readers.readSource,
    readSlot: (slot, context) => readers.readSlot(readers.readSource(slot.owner, slot.id, context), slot, context),
    readDependency: (kind, id) => kind === 'page' ? native.readPageRecord(id)
      : kind === 'collection' ? native.readCollection(id) : native.readRecord('document', id),
    canEdit: (source, snapshot) => native.canEdit(source, { kind: 'create-definition' }, snapshot.context),
  });
  const transaction = native.createTransaction(capture);
  let active = null, disposed = false;
  const current = id => !disposed && active?.id === id && capture.current(active.snapshot);
  const writable = collection => native.collectionWritable(collection) && collection.modes?.length
    && !collection.catalogOnly && !collection.isSoftDeleted && !collection.readOnly;
  const definitions = snapshot => ({ collections: snapshot.catalog.collections.map(row => row.record),
    variables: snapshot.catalog.variables.map(row => row.record) });
  function close(id) {
    if (active?.id !== id) return;
    capture.release(active.snapshot);active = null;
  }
  return Object.freeze({
    open(source, index, field, operation) {
      if (disposed || transaction.interaction() || !fields.has(field) || !Number.isSafeInteger(index) || index < 0
        || !source?.rows?.[index] || !operation?.isCurrent()) return null;
      if (active) close(active.id);
      const context = Object.freeze({ ...native.getContext() });
      if (!context.available || !context.editable) return null;
      const selection = native.selectedInspectorSelectionModel();
      if (!selection?.primary || selection.entries.length !== source.targets.length
        || selection.entries.some(entry => entry.layerVirtual || entry.locked || !source.targets.some(target =>
          target.owner === entry.owner && target.id === entry.sourceId && target.record === entry.record))) return null;
      const primary = { owner: selection.primary.owner, id: selection.primary.sourceId };
      const request = { collection: 'layoutGrids', index };
      const dependencies = createInspectorPaintDependencies({ ...native, readPage: native.readPageRecord,
        readSource: readers.readSource, readSlot: readers.readSlot, capturePrimary: () => primary });
      const targets = createInspectorPaintTargets({ ...native, dependencies: dependencies.dependencies,
        selectedInspectorSelectionModel: () => selection });
      const resolved = targets.resolveTarget(request, context);
      if (!resolved || !resolved.slots.every(slot => slot.exists) || !operation.isCurrent()
        || !native.contextCurrent(context)) return null;
      const base = Object.freeze({ request, context, sources: resolved.sources, slots: resolved.slots });
      const transfer = dependencies.transfer(base, { isCurrent: operation.isCurrent });
      if (!transfer) return null;
      const slot = base.slots.find(slot => key(slot) === key(primary));
      const ticket = capture.capture(base, { ...transfer, primary: slot,
        targets: transfer.targets.map(target => ({ ...target, usages: [{ collection: 'layoutGrids', index }] })) },
      { isCurrent: operation.isCurrent });
      const snapshot = ticket && capture.consumeEntrance(ticket);
      if (!snapshot) return null;
      const state = definitions(snapshot), collections = state.collections.filter(writable);
      const collection = native.preferredCollection(collections) || collections[0];
      if (!collection) { capture.release(snapshot);native.hint('Create a collection before creating this variable.', 1800);return null; }
      const baseName = native.variableLabel(field), names = new Set(state.variables
        .filter(row => row.collectionId === collection.id).map(row => String(row.name || '').trim().toLowerCase()));
      let name = baseName, suffix = 2;
      while (names.has(name.toLowerCase())) name = `${baseName} ${suffix++}`;
      active = { id: `guide-number-create:${++sequence}`, snapshot, index, field };
      return Object.freeze({ id: active.id, index, field, collectionId: collection.id, name,
        value: String((source.resolvedRows?.[index] || source.rows[index])[field]), collections: Object.freeze(collections.map(row =>
          Object.freeze({ id: row.id, name: row.name || 'Variables' }))) });
    },
    isCurrent: current,
    commit(id, draft, acknowledge) {
      if (!current(id) || transaction.interaction()) return { accepted: false, error: 'retired' };
      const held = active, state = definitions(held.snapshot);
      const collection = state.collections.find(row => row.id === draft.collectionId);
      if (!collection || !writable(collection)) return { accepted: false, error: 'collection' };
      const name = String(draft.name || '').trim();
      if (!name) return { accepted: false, error: 'name' };
      if (state.variables.some(row => row.collectionId === collection.id
        && String(row.name || '').trim().toLowerCase() === name.toLowerCase())) return { accepted: false, error: 'duplicate' };
      const value = native.parseNumber(String(draft.value ?? ''));
      if (!Number.isFinite(value)) return { accepted: false, error: 'value' };
      const created = createVariableDefinition(state, collection.id, { id: native.nextVariableId(), name,
        resolvedType: 'FLOAT', isPublishable: true, values: collection.modes.map(mode =>
          ({ modeId: String(mode.id), value: { numberValue: value } })) });
      if (!created.variable || !current(id)) return { accepted: false, error: 'retired' };
      const documentRecords = new Map(), localRecords = new Map();
      for (const target of held.snapshot.targets) {
        const source = held.snapshot.sources.find(row => key(row) === key(target));
        const node = target.owner === 'local' ? native.projectLocal(source.record) : source.record;
        const guide = node.layoutGrids?.[held.index];
        if (!guide) return { accepted: false, error: 'binding' };
        const bound = layoutGuideWithNumberBinding(guide, held.field, created.variable.id);
        if (!bound) return { accepted: false, error: 'binding' };
        const next = { ...node, gridStyleRef: null, gridStyleName: '', layoutGrids: node.layoutGrids.map((row, index) =>
          index === held.index ? bound : row) };
        const record = target.owner === 'local' ? native.localObjectFromInspectorDraft(source.record, next, source.record)
          : { ...source.record, layoutGrids: next.layoutGrids, gridStyleRef: null, gridStyleName: '' };
        if (!record || !current(id)) return { accepted: false, error: 'retired' };
        (target.owner === 'local' ? localRecords : documentRecords).set(target.id, record);
      }
      const result = transaction.commit(held.snapshot, { documentRecords, localRecords,
        definition: { kind: 'variable', state: created.state }, historyLabel: 'create layout guide variable' }, {
        acknowledge(snapshot) {
          if (active !== held) return false;
          held.snapshot = snapshot;return acknowledge() === true;
        },
      });
      if (!result.accepted) return { accepted: false, error: 'retired' };
      return { accepted: true, error: null };
    },
    close, interaction: transaction.interaction,
    dispose() { disposed = true;if (active) close(active.id);transaction.dispose();capture.dispose(); },
  });
}

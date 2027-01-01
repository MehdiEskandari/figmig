import { createInspectorStrokePenLease } from './inspector-stroke-pen-lease.js';
import { INSPECTOR_STROKE_RECORD_FIELDS } from './inspector-stroke-local-record.js';

const changedFields = (previous, next) => INSPECTOR_STROKE_RECORD_FIELDS.filter(field =>
  Object.hasOwn(previous, field) !== Object.hasOwn(next, field) || JSON.stringify(previous[field]) !== JSON.stringify(next[field]));
const key = value => `${value.owner}:${value.id}`;

/** A native companion for the shared Stroke row/picker entrances. Capture the
 * exact draft only when the record gesture prepares its first write. Mirror
 * only changed Stroke fields after silent installation and before batch ACK;
 * native history, records and paint capture remain the transaction owners.
 * Definition creation uses an independent one-shot companion from the same
 * captured consumer snapshot rather than borrowing the picker gesture. */
export function createInspectorStrokePenPaintPorts(native, draftPorts) {
  if (typeof draftPorts?.present !== 'function') throw new TypeError('Pen Stroke paint requires native draft presentation');
  const capture = createInspectorStrokePenLease(draftPorts);
  let held = null;
  function captureStrokePen(snapshot) {
    const draft = draftPorts.getDraft();
    if (draft?.tool !== 'pen' || draft.freehand === true) return null;
    if (snapshot?.request?.collection !== 'strokes' || !Array.isArray(snapshot.slots) || !Array.isArray(snapshot.sources)) return false;
    const targets = [...new Map(snapshot.slots.map(slot => [key(slot), slot])).values()];
    if (!targets.some(target => target.owner === 'local' && target.id === draft.localObjectId)) return null;
    if (targets.length !== 1 || targets[0].owner !== 'local' || targets[0].id !== draft.localObjectId) return false;
    const source = snapshot.sources.find(source => key(source) === key(targets[0]));
    if (!source) return false;
    const entry = { owner: source.owner, sourceId: source.id, record: source.record,
      locked: source.record.locked === true, layerVirtual: false };
    return capture({ primary: entry, entries: [entry] }) || false;
  }
  const mirror = (lease, plan, phase) => {
    const change = plan.changes.find(change => change.owner === 'local' && change.id === lease.sourceId);
    return !change || lease.mirror(change.record, changedFields(change.previousRecord, change.record), { rollback: phase === 'cancel' });
  };
  const matching = metadata => held?.interactionId === metadata.interactionId ? held : null;
  const release = owner => { if (held === owner) held = null;owner?.lease.release(); };
  return Object.freeze({ ...native, captureStrokePen,
    mirrorStrokePen: mirror,
    presentStrokePen: lease => lease.isCurrent() && draftPorts.present(lease.draft) === true && lease.isCurrent(),
    beginPreview(snapshot, metadata) {
      const lease = captureStrokePen(snapshot);if (lease === false) return false;
      if (held) release(held);
      const owner = lease && { interactionId: metadata.interactionId, lease };
      if (owner) held = owner;
      const current = () => metadata.isCurrent() && (!owner || held === owner && lease.isCurrent());
      try {
        const accepted = current() && native.beginPreview(snapshot, { ...metadata, isCurrent: current }) === true && current();
        if (!accepted && owner) release(owner);
        return accepted;
      } catch (error) { if (owner) release(owner);throw error; }
    },
    install(plan, metadata) {
      const owner = matching(metadata);if (!owner) return native.install(plan, metadata);
      const current = () => held === owner && owner.lease.isCurrent() && metadata.isCurrent();
      if (!current()) return false;
      let mirrored = false;
      return native.install(plan, { ...metadata, isCurrent: current,
        beforeAcknowledge() {
          metadata.beforeAcknowledge?.();
          if (current()) mirrored = mirror(owner.lease, plan, metadata.phase);
        },
        acknowledge(changes) { return mirrored && current() && metadata.acknowledge(changes) === true && current(); },
      });
    },
    present(plan, metadata) {
      const owner = matching(metadata);
      const current = () => metadata.isCurrent() && (!owner || held === owner && owner.lease.isCurrent());
      return current() && native.present(plan, { ...metadata, isCurrent: current }) === true && current()
        && (!owner || draftPorts.present(owner.lease.draft) === true && current());
    },
    finishPreview(metadata) {
      const owner = matching(metadata);
      const current = () => metadata.isCurrent() && (!owner || held === owner && owner.lease.isCurrent());
      const accepted = current() && native.finishPreview({ ...metadata, isCurrent: current }) === true && current();
      if (accepted && owner) release(owner);
      return accepted;
    },
    releasePreview(metadata) {
      const owner = matching(metadata);
      try { return native.releasePreview(metadata); }
      finally { if (owner) release(owner); }
    },
  });
}

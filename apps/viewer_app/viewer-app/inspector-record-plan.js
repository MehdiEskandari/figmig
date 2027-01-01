import { planInspectorPositionLocalRecords } from './inspector-position-local-plan.js';

/** Pure existing-record plan shared by Inspector sections. Validate requested
 * identities before filtering no-ops: a missing sibling rejects the whole
 * batch instead of silently shrinking the transaction's mutation footprint. */
export function planInspectorRecords(documentRecords, localRecords, {
  currentLocalRecords, readDocument, normalizeLocal, equivalent,
}) {
  if (!(documentRecords instanceof Map) || !(localRecords instanceof Map)) return null;
  const documentChanges = [];
  for (const [id, record] of documentRecords) {
    const previousRecord = readDocument(id);
    if (!id || !previousRecord || !record || record.id !== id
      || record.pageId !== previousRecord.pageId) return null;
    if (!equivalent(previousRecord, record)) {
      documentChanges.push(Object.freeze({ owner: 'document', id, previousRecord, record }));
    }
  }
  const localPlan = planInspectorPositionLocalRecords(currentLocalRecords,
    Array.from(localRecords, ([id, record]) => ({ id, record })), {
      normalizeRecord: normalizeLocal, equivalent,
    });
  if (!localPlan) return null;
  return Object.freeze({ documentChanges: Object.freeze(documentChanges), localPlan,
    changes: Object.freeze([...documentChanges, ...localPlan.changes]) });
}

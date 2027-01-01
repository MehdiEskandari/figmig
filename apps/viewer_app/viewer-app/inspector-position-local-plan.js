/**
 * Normalize local Position drafts before transaction preflight. The native
 * installer must assign these exact records without normalizing them again.
 * No record, selection, history, cache or persistence is mutated here.
 */
export function planInspectorPositionLocalRecords(currentRecords, entries, {
  normalizeRecord,
  equivalent,
}) {
  if (!Array.isArray(currentRecords) || !Array.isArray(entries)
    || typeof normalizeRecord !== 'function' || typeof equivalent !== 'function') return null;
  const current = new Map();
  for (const record of currentRecords) {
    if (!record?.id || current.has(record.id)) return null;
    current.set(record.id, record);
  }
  const replacements = new Map(), changes = [], seen = new Set();
  for (const entry of entries) {
    const id = entry?.id, draft = entry?.record, previousRecord = current.get(id);
    if (!previousRecord || !draft || draft.id !== id || draft.pageId !== previousRecord.pageId
      || seen.has(id)) return null;
    seen.add(id);
    if (equivalent(previousRecord, draft)) continue;
    const record = normalizeRecord(draft);
    if (!record || record.id !== id || record.pageId !== previousRecord.pageId) return null;
    if (equivalent(previousRecord, record)) continue;
    replacements.set(id, record);
    changes.push(Object.freeze({ owner: 'local', id, previousRecord, record }));
  }
  return Object.freeze({
    records: Object.freeze(currentRecords.map(record => replacements.get(record.id) || record)),
    changes: Object.freeze(changes),
  });
}

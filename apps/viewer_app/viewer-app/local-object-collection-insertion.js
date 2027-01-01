function localObjectTargetId(entry) {
  const record = entry?.object || entry?.record || null;
  return String(
    entry?.localObjectId
      || entry?.objectId
      || entry?.targetId
      || record?.id
      || '',
  ).trim();
}

function invalidPlan(reason) {
  return Object.freeze({
    valid: false,
    reason,
    records: Object.freeze([]),
    changes: Object.freeze([]),
    insertedTargetIds: Object.freeze([]),
  });
}

export function planLocalObjectCollectionInsertions(
  currentRecords = [],
  entries = [],
  recordsEquivalent = Object.is,
) {
  const records = Array.isArray(currentRecords) ? currentRecords : [];
  const candidates = Array.isArray(entries) ? entries : [];
  if (!candidates.length) {
    return invalidPlan('missing-entries');
  }
  const currentById = new Map();
  for (const record of records) {
    const targetId = String(record?.id || '').trim();
    if (!targetId || currentById.has(targetId)) {
      return invalidPlan('invalid-current-records');
    }
    currentById.set(targetId, record);
  }
  const replacementById = new Map();
  const insertionsByAnchorId = new Map();
  const candidateById = new Map();
  const insertedTargetIds = [];
  for (const entry of candidates) {
    const record = entry?.object || entry?.record || null;
    const targetId = localObjectTargetId(entry);
    if (
      !targetId
      || !record
      || String(record.id || '').trim() !== targetId
      || candidateById.has(targetId)
    ) {
      return invalidPlan('invalid-entry');
    }
    candidateById.set(targetId, record);
    if (currentById.has(targetId)) {
      replacementById.set(targetId, record);
      continue;
    }
    const insertAfterId = String(entry?.insertAfterId || '').trim();
    if (!insertAfterId || !currentById.has(insertAfterId)) {
      return invalidPlan('invalid-insertion-anchor');
    }
    const anchoredInsertions = insertionsByAnchorId.get(insertAfterId) || [];
    anchoredInsertions.push(record);
    insertionsByAnchorId.set(insertAfterId, anchoredInsertions);
    insertedTargetIds.push(targetId);
  }
  const nextRecords = [];
  for (const currentRecord of records) {
    const targetId = String(currentRecord.id).trim();
    const replacement = replacementById.get(targetId);
    nextRecords.push(
      replacement && !recordsEquivalent(currentRecord, replacement)
        ? replacement
        : currentRecord,
    );
    nextRecords.push(...(insertionsByAnchorId.get(targetId) || []));
  }
  const changes = [...candidateById].map(([targetId, record]) => ({
    owner: 'local',
    targetId,
    previousRecord: currentById.get(targetId) || null,
    record,
  })).filter((change) => (
    !change.previousRecord
    || !recordsEquivalent(change.previousRecord, change.record)
  ));
  return Object.freeze({
    valid: true,
    reason: '',
    records: Object.freeze(nextRecords),
    changes: Object.freeze(changes.map((change) => Object.freeze(change))),
    insertedTargetIds: Object.freeze(insertedTargetIds),
  });
}

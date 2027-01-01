function cloneValue(value) {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value));
}

export function isLegacyEmptyDetachedInstance(record, baseline) {
  return !!(
    record
    && baseline
    && String(record.id || '') === String(baseline.id || '')
    && String(record.type || '').toUpperCase() === 'FRAME'
    && String(record.kind || '').toUpperCase() === 'INSTANCE'
    && !String(record.symbolId || '')
    && Math.max(Number(record.childCount) || 0, 0) === 0
    && String(baseline.type || '').toUpperCase() === 'INSTANCE'
    && !!String(baseline.symbolId || '')
  );
}

export function repairLegacyEmptyDetachedInstance(record, baseline) {
  if (!isLegacyEmptyDetachedInstance(record, baseline)) {
    return record;
  }
  return {
    ...record,
    type: 'INSTANCE',
    kind: 'INSTANCE',
    symbolId: baseline.symbolId,
    componentPropAssignments: cloneValue(
      record.componentPropAssignments
      ?? baseline.componentPropAssignments
      ?? [],
    ),
    instanceOverrides: cloneValue(
      record.instanceOverrides
      ?? baseline.instanceOverrides
      ?? [],
    ),
    instanceDerived: cloneValue(
      record.instanceDerived
      ?? baseline.instanceDerived
      ?? [],
    ),
    instanceDerivedData: cloneValue(
      record.instanceDerivedData
      ?? baseline.instanceDerivedData
      ?? null,
    ),
  };
}

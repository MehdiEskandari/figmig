const AUTO_LAYOUT_NUMBER_BINDING_FIELDS = new Set([
  'STACK_SPACING',
  'STACK_COUNTER_SPACING',
  'GRID_COLUMN_GAP',
  'GRID_ROW_GAP',
  'STACK_PADDING_TOP',
  'STACK_PADDING_RIGHT',
  'STACK_PADDING_BOTTOM',
  'STACK_PADDING_LEFT',
  'WIDTH',
  'HEIGHT',
  'MIN_WIDTH',
  'MAX_WIDTH',
  'MIN_HEIGHT',
  'MAX_HEIGHT',
]);

export function variableModeEntriesWithOverride(entries, setId, modeId) {
  const normalizedSetId = String(setId || '');
  const normalizedModeId = String(modeId || '');
  const remaining = (Array.isArray(entries) ? entries : [])
    .filter((entry) => String(entry?.setId || '') !== normalizedSetId);
  if (!normalizedSetId || normalizedModeId === 'INHERIT') {
    return remaining;
  }
  return [...remaining, {
    setId: normalizedSetId,
    modeId: normalizedModeId,
  }];
}

export function variableModeOverrideRequiresAutoLayoutReflow(node) {
  return (Array.isArray(node?.variableBindings) ? node.variableBindings : [])
    .some((binding) => AUTO_LAYOUT_NUMBER_BINDING_FIELDS.has(
      String(binding?.field || '').trim().toUpperCase(),
    ));
}

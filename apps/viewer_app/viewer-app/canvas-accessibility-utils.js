function normalizedCanvasSelectionKind(value) {
  const kind = String(value || '').trim().toLowerCase();
  return kind === 'doc' || kind === 'local' || kind === 'page'
    ? kind
    : '';
}

export function canvasSelectionAccessibilitySemantics({
  targetKind = '',
  selectionEntries = [],
  zoomPercent = 100,
} = {}) {
  const kind = normalizedCanvasSelectionKind(targetKind);
  const selectionCount = kind === 'doc' || kind === 'local'
    ? (Array.isArray(selectionEntries) ? selectionEntries.length : 0)
    : 0;
  const selectionSummary = selectionCount
    ? `${selectionCount} ${selectionCount === 1 ? 'item' : 'items'} selected`
    : '';
  const targetSummary = selectionSummary || (kind === 'page' ? 'Page selected' : '');

  return {
    selectionCount,
    selectionSummary,
    applicationLabel: targetSummary
      ? `Figmig Design, ${targetSummary}`
      : 'Figmig Design',
    statusMessage: targetSummary
      ? `${targetSummary}. Zoom ${zoomPercent}%.`
      : `Canvas selected. Zoom ${zoomPercent}%.`,
  };
}

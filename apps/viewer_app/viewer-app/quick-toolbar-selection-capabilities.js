function normalizedSelectionEntries(entries) {
  return Array.isArray(entries)
    ? entries.filter((entry) => entry && (entry.owner === 'document' || entry.owner === 'local'))
    : [];
}

export function quickToolbarSelectionCapabilities(entries = []) {
  const roots = normalizedSelectionEntries(entries);
  const hasSelection = roots.length > 0;
  const hasOnlyConcreteEntries = hasSelection && roots.every((entry) => entry.layerVirtual !== true);
  const geometryEligible = hasOnlyConcreteEntries && roots.every((entry) => (
    entry.visible !== false
    && entry.locked !== true
    && entry.movable === true
  ));
  const singleDocumentTransform = geometryEligible
    && roots.length === 1
    && roots[0].owner === 'document';
  const allPositionIndependent = geometryEligible && roots.every((entry) => (
    entry.positionIndependent === true
  ));

  return {
    hasSelection,
    toggleVisibility: hasSelection,
    toggleLock: hasOnlyConcreteEntries,
    flip: singleDocumentTransform,
    rotate: singleDocumentTransform,
    align: roots.length === 1
      ? singleDocumentTransform
      : allPositionIndependent,
    distribute: roots.length >= 3 && allPositionIndependent,
  };
}

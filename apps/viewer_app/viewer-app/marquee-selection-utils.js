export function marqueeSelectionModifierIntent({
  shiftKey = false,
  primaryModifier = false,
} = {}) {
  return {
    deepSelect: primaryModifier === true,
    toggleSelection: shiftKey === true,
  };
}

export function marqueeCandidatesAtSelectionDepth(candidates, {
  deepSelect = false,
} = {}) {
  const entries = Array.isArray(candidates) ? candidates : [];
  if (deepSelect) {
    return entries.slice();
  }
  return entries.filter((entry) => entry?.topLevel === true);
}

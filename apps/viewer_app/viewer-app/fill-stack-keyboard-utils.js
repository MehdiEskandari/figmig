const FILL_STACK_REORDER_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
]);

export function fillStackKeyboardReorderIntent(
  displaySourceIndices,
  fromSourceIndex,
  key,
) {
  if (
    !FILL_STACK_REORDER_KEYS.has(key)
    || !Number.isInteger(fromSourceIndex)
  ) {
    return null;
  }
  const display = (Array.isArray(displaySourceIndices) ? displaySourceIndices : [])
    .filter((index) => Number.isInteger(index));
  const fromDisplayIndex = display.indexOf(fromSourceIndex);
  if (fromDisplayIndex < 0 || display.length < 2) {
    return null;
  }
  const targetDisplayIndex = key === 'Home'
    ? 0
    : key === 'End'
      ? display.length - 1
      : fromDisplayIndex + (key === 'ArrowUp' ? -1 : 1);
  if (
    targetDisplayIndex < 0
    || targetDisplayIndex >= display.length
    || targetDisplayIndex === fromDisplayIndex
  ) {
    return null;
  }
  return {
    targetSourceIndex: display[targetDisplayIndex],
    placement: targetDisplayIndex < fromDisplayIndex ? 'before' : 'after',
  };
}

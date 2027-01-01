export function strokeInspectorRadioRovingIndex(options = {}) {
  const count = Math.max(0, Number.parseInt(options.count, 10) || 0);
  if (!count) {
    return -1;
  }
  const currentIndex = Number.isInteger(options.currentIndex)
    && options.currentIndex >= 0
    && options.currentIndex < count
    ? options.currentIndex
    : 0;
  if (options.key === 'Home') {
    return 0;
  }
  if (options.key === 'End') {
    return count - 1;
  }
  if (options.key === 'ArrowLeft' || options.key === 'ArrowUp') {
    return (currentIndex - 1 + count) % count;
  }
  if (options.key === 'ArrowRight' || options.key === 'ArrowDown') {
    return (currentIndex + 1) % count;
  }
  return currentIndex;
}

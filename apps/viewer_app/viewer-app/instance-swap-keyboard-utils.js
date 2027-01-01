export function instanceSwapRovingIndex(options = {}) {
  const count = Math.max(0, Number.parseInt(options.count, 10) || 0);
  if (!count) {
    return -1;
  }
  const currentIndex = Number.isInteger(options.currentIndex)
    && options.currentIndex >= 0
    && options.currentIndex < count
    ? options.currentIndex
    : -1;
  if (options.key === 'Home') {
    return 0;
  }
  if (options.key === 'End') {
    return count - 1;
  }
  if (options.key === 'ArrowUp') {
    return currentIndex < 0 ? count - 1 : (currentIndex - 1 + count) % count;
  }
  if (options.key === 'ArrowDown') {
    return currentIndex < 0 ? 0 : (currentIndex + 1) % count;
  }
  return currentIndex;
}

export function instanceSwapSearchMatches(name, query) {
  const normalizedQuery = String(query || '').trim().toLocaleLowerCase();
  if (!normalizedQuery) {
    return true;
  }
  return String(name || '').toLocaleLowerCase().includes(normalizedQuery);
}

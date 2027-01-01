export function autoLayoutFlowRovingIndex(key, currentIndex, itemCount) {
  const count = Math.max(Number.parseInt(itemCount, 10) || 0, 0);
  if (!count) {
    return null;
  }
  const current = Math.max(
    0,
    Math.min(Number.parseInt(currentIndex, 10) || 0, count - 1),
  );
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return count - 1;
  }
  if (key === 'ArrowLeft' || key === 'ArrowUp') {
    return (current - 1 + count) % count;
  }
  if (key === 'ArrowRight' || key === 'ArrowDown') {
    return (current + 1) % count;
  }
  return null;
}

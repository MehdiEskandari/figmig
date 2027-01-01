/** Shared picker placement, independent of legacy Inspector markup/state. */
export function layoutGuideVariablePickerPosition(anchor, width, height, viewport) {
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  return {
    left: clamp(anchor.right - width + 148, 12, Math.max(12, viewport.width - width - 12)),
    top: clamp(anchor.top - 8, 12, Math.max(12, viewport.height - height - 8)),
  };
}

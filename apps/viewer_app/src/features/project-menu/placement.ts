interface Rect { left: number; right: number; top: number; bottom: number }
interface Size { width: number; height: number }
export function projectMenuPlacement(anchor: Rect, panel: Size, viewport: Size, child = false) {
  const left = child ? anchor.right + 1 + panel.width <= viewport.width - 8 ? anchor.right + 1 : anchor.left - panel.width - 1 : anchor.left;
  const top = child ? anchor.top - 4 : anchor.bottom + 4;
  return { left: Math.max(8, Math.min(left, Math.max(8, viewport.width - panel.width - 8))), top: Math.max(8, Math.min(top, Math.max(8, viewport.height - panel.height - 8))) };
}

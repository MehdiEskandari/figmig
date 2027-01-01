interface AnchorRect { left: number; right: number; top: number; bottom: number }
interface PanelSize { width: number; height: number }
export function mainMenuPlacement(anchor: AnchorRect, panel: PanelSize, viewport: PanelSize, gap: number, child = false) {
  const preferredLeft = child
    ? anchor.right + gap + panel.width <= viewport.width - 8 ? anchor.right + gap : anchor.left - panel.width - gap
    : anchor.left;
  const preferredTop = child ? anchor.top - 8 : anchor.bottom + gap;
  return {
    left: Math.max(8, Math.min(preferredLeft, Math.max(8, viewport.width - panel.width - 8))),
    top: Math.max(8, Math.min(preferredTop, Math.max(8, viewport.height - panel.height - 8))),
  };
}

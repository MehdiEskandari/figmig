/** Choose the existing native placement policy from the captured entrance and
 * current scalar picker presentation. This never reads document selection.
 * The React host retains drag coordinates and performs viewport clamping. */
export function createInspectorPaintPlacement(native, target, anchorRect) {
  const menuId = `${target.collection}-${target.index}`;
  const entrance = target.entrance;
  const rect = Object.freeze({ left: anchorRect.left, right: anchorRect.right,
    top: anchorRect.top, bottom: anchorRect.bottom, width: anchorRect.width, height: anchorRect.height });
  return (_token, snapshot) => {
    const { width, height } = snapshot.metrics;
    if (entrance === 'apply-style' || target.collection === 'designPencilStrokes') return native.inspectorSideColorPickerPopoverPosition(menuId, width, height);
    if (snapshot.libraries.activeVariableId) return native.inspectorVariableColorPickerPopoverPosition(menuId, width, height);
    if (snapshot.media) return native.mediaColorPickerPopoverPosition(menuId, rect, width, height);
    return native.colorPickerPopoverPosition(menuId, rect, width, height);
  };
}

// The hit target extends beyond the grip. Track the displacement from the press
// in world space so the first move cannot teleport the grip to the cursor.
export function resizeGrip(record, handle, press, endpoint = null) {
  const matrix = record.affineTransformOwned === true ? record.absoluteTransform : null;
  const width = matrix ? record.localWidth ?? record.width : record.width;
  const height = matrix ? record.localHeight ?? record.height : record.height;
  const u = handle.includes('w') ? 0 : handle.includes('e') ? 1 : 0.5;
  const v = handle.includes('n') ? 0 : handle.includes('s') ? 1 : 0.5;
  const x = (Number(width) || 0) * u;
  const y = (Number(height) || 0) * v;
  return {
    pressX: press.worldX,
    pressY: press.worldY,
    worldX: endpoint?.x ?? (matrix
      ? matrix.m02 + matrix.m00 * x + matrix.m01 * y
      : (Number(record.x) || 0) + x),
    worldY: endpoint?.y ?? (matrix
      ? matrix.m12 + matrix.m10 * x + matrix.m11 * y
      : (Number(record.y) || 0) + y),
    projected: !!matrix && (matrix.m01 !== 0 || matrix.m10 !== 0 || matrix.m00 < 0 || matrix.m11 < 0),
  };
}

export function resizeGripPoint(grip, point) {
  return {
    ...point,
    worldX: grip.worldX + (point.worldX - grip.pressX),
    worldY: grip.worldY + (point.worldY - grip.pressY),
  };
}

// Keep the press transform stable during a resize. Only a camera change
// (including edge auto-pan) requires a fresh client-to-world projection.
export function resizePointerPosition(gesture, event, camera, project) {
  const { grip, pressCamera } = gesture;
  if (pressCamera.scale > 0 && pressCamera.scale === camera.scale
    && pressCamera.panX === camera.panX && pressCamera.panY === camera.panY) {
    return {
      worldX: grip.worldX + (event.clientX - gesture.startClientX) / camera.scale,
      worldY: grip.worldY + (event.clientY - gesture.startClientY) / camera.scale,
    };
  }
  return resizeGripPoint(grip, project(event.clientX, event.clientY));
}

// Pointerup can carry the last displacement or a modifier change without
// another pointermove. Skip replay of an already presented sample.
export function transformPointerSample(event) {
  const { clientX, clientY, shiftKey, altKey, ctrlKey, metaKey } = event;
  return { clientX, clientY, shiftKey, altKey, ctrlKey, metaKey };
}

export function transformReleaseNeedsUpdate(gesture, event) {
  if (!Number.isFinite(event?.clientX) || !Number.isFinite(event?.clientY)) return false;
  if (!gesture.lastPointer) {
    return gesture.startClientX !== event.clientX || gesture.startClientY !== event.clientY;
  }
  return Object.keys(gesture.lastPointer).some(key => gesture.lastPointer[key] !== event[key]);
}

// Constraints emit only changes relative to the original snapshot. If a
// modifier or a direction change drops a child, undo its previous preview.
export function reconcileResizeChildren(resize, entries) {
  const snapshots = resize.multiResize ? resize.resizeBranchSnapshots : resize.constraintResizeBranchSnapshots;
  const changed = new Set(entries.map(entry => entry.nodeId));
  for (const nodeId of resize.previewChildIds || []) {
    if (!changed.has(nodeId) && snapshots?.has(nodeId)) {
      entries.push({ nodeId, node: snapshots.get(nodeId) });
    }
  }
  resize.previewChildIds = changed;
  return entries;
}

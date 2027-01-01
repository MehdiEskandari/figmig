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

// A pending scene redraw can shift the painted root between samples. Project
// from the original press until an actual camera change (e.g. edge auto-pan).
export function dragPointerPosition(gesture, event, camera, project) {
  const { pressCamera } = gesture;
  if (pressCamera?.scale > 0 && pressCamera.scale === camera.scale
    && pressCamera.panX === camera.panX && pressCamera.panY === camera.panY) {
    return {
      worldX: gesture.startX + (event.clientX - gesture.startClientX) / camera.scale,
      worldY: gesture.startY + (event.clientY - gesture.startClientY) / camera.scale,
    };
  }
  return project(event.clientX, event.clientY);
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

// Layer moves are absolute samples. Keep the threshold-crossing move synchronous,
// then paint only the latest coordinates and modifiers before each frame.
export function createLayerDragInput({
  state, stage, update, autoPan, finish, cancel, capture, releaseCapture, frames = window,
}) {
  let owner = null;
  let latest = null;
  let frame = null;
  const current = () => state.nodeDrag || state.localDrag;

  function release(pointerId = null) {
    if (!owner || (pointerId !== null && pointerId !== owner.pointerId)) return;
    const drag = owner;
    owner = null;
    latest = null;
    if (frame !== null) frames.cancelAnimationFrame(frame);
    frame = null;
    releaseCapture(stage, drag.pointerId);
  }

  function move(event) {
    const drag = current();
    if (owner && owner !== drag) release();
    if (!drag || drag.pointerId !== event.pointerId) return false;
    const pointerId = drag.pointerId;
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      // A release outside the window may arrive only as the next hover.
      // Commit the last pressed sample, never the unrelated hover location.
      const last = latest || drag.lastPointer;
      if (drag.active && last) finish({ ...last, pointerId, type: 'pointerup' });
      else cancel(event);
      return true;
    }
    if (!owner) {
      autoPan(event);
      update(event);
      // Capturing on press would retarget clicks and double clicks.
      if (drag.active && current() === drag) {
        owner = drag;
        capture(stage, pointerId);
      }
      return true;
    }
    latest = { ...transformPointerSample(event), pointerId };
    if (state.interactionEdgeAutoPan && autoPan(latest)) {
      // The camera's own frame will reproject the latest sample after panning.
      return true;
    }
    if (frame === null) {
      frame = frames.requestAnimationFrame(() => {
        if (owner !== drag) return;
        frame = null;
        if (current() !== drag) return release();
        if (stage.isConnected === false) return cancel({ pointerId });
        autoPan(latest);
        update(latest);
      });
    }
    return true;
  }

  function lostCapture(event) {
    if (owner && event.pointerId === owner.pointerId
      && (event.target === stage || stage.isConnected === false)) {
      if (current() === owner) cancel(event);
      else release();
    }
  }

  return { move, release, lostCapture };
}

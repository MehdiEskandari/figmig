const DEFAULT_LONG_PRESS_MS = 550;
const DEFAULT_MOVE_THRESHOLD_PX = 8;

function pointFromEvent(event) {
  return {
    x: Number(event?.clientX) || 0,
    y: Number(event?.clientY) || 0,
  };
}

function midpoint(left, right) {
  return {
    x: (left.x + right.x) / 2,
    y: (left.y + right.y) / 2,
  };
}

function distance(left, right) {
  return Math.hypot(right.x - left.x, right.y - left.y);
}

export function createTouchViewportGestureController({
  viewport,
  isEligibleTarget = () => true,
  onPan,
  onPinch,
  onLongPress,
  onGestureEnd,
  longPressMs = DEFAULT_LONG_PRESS_MS,
  moveThresholdPx = DEFAULT_MOVE_THRESHOLD_PX,
  setTimeoutFn = (callback, delay) => setTimeout(callback, delay),
  clearTimeoutFn = (timer) => clearTimeout(timer),
} = {}) {
  const pointers = new Map();
  let gesture = null;
  let longPressTimer = null;
  let attached = false;

  function clearLongPressTimer() {
    if (longPressTimer !== null) {
      clearTimeoutFn(longPressTimer);
      longPressTimer = null;
    }
  }

  function stopTouchEvent(event) {
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
  }

  function scheduleLongPress() {
    clearLongPressTimer();
    if (!gesture || pointers.size !== 1 || gesture.pinched || gesture.moved) return;
    longPressTimer = setTimeoutFn(() => {
      longPressTimer = null;
      if (!gesture || pointers.size !== 1 || gesture.pinched || gesture.moved) return;
      const pointer = Array.from(pointers.values())[0];
      gesture.longPressed = true;
      onLongPress?.({
        clientX: pointer.x,
        clientY: pointer.y,
        pointerId: pointer.pointerId,
      });
    }, Math.max(Number(longPressMs) || 0, 0));
  }

  function handlePointerDown(event) {
    if (
      event?.pointerType !== 'touch'
      || (Number(event.button) || 0) !== 0
      || !isEligibleTarget(event)
    ) {
      return false;
    }
    const point = pointFromEvent(event);
    const pointer = {
      pointerId: event.pointerId,
      startX: point.x,
      startY: point.y,
      x: point.x,
      y: point.y,
    };
    pointers.set(event.pointerId, pointer);
    if (!gesture) {
      gesture = {
        moved: false,
        pinched: false,
        longPressed: false,
        totalPanX: 0,
        totalPanY: 0,
      };
      scheduleLongPress();
    } else if (pointers.size >= 2) {
      gesture.pinched = true;
      clearLongPressTimer();
    }
    try {
      viewport?.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is optional in synthetic and older touch runtimes.
    }
    stopTouchEvent(event);
    return true;
  }

  function handlePointerMove(event) {
    const pointer = pointers.get(event?.pointerId);
    if (!pointer || !gesture) return false;
    const previous = { x: pointer.x, y: pointer.y };
    const nextPoint = pointFromEvent(event);
    pointer.x = nextPoint.x;
    pointer.y = nextPoint.y;
    if (previous.x === pointer.x && previous.y === pointer.y) {
      stopTouchEvent(event);
      return true;
    }

    if (pointers.size >= 2) {
      const [first, second] = pointers.values();
      if (pointer !== first && pointer !== second) {
        stopTouchEvent(event);
        return true;
      }
      const other = pointer === first ? second : first;
      const previousCenter = midpoint(previous, other);
      const currentCenter = midpoint(pointer, other);
      const previousDistance = distance(previous, other);
      const currentDistance = distance(pointer, other);
      const factor = previousDistance > 0 ? currentDistance / previousDistance : 1;
      const panX = currentCenter.x - previousCenter.x;
      const panY = currentCenter.y - previousCenter.y;
      gesture.pinched = true;
      gesture.moved = true;
      gesture.totalPanX += panX;
      gesture.totalPanY += panY;
      clearLongPressTimer();
      if (Number.isFinite(factor) && factor > 0) {
        onPinch?.({
          centerX: currentCenter.x,
          centerY: currentCenter.y,
          factor,
          panX,
          panY,
          pointerCount: pointers.size,
        });
      }
      stopTouchEvent(event);
      return true;
    }

    const travelX = pointer.x - pointer.startX;
    const travelY = pointer.y - pointer.startY;
    const travel = Math.hypot(travelX, travelY);
    if (!gesture.moved && travel < Math.max(Number(moveThresholdPx) || 0, 0)) {
      stopTouchEvent(event);
      return true;
    }
    const panX = gesture.moved ? pointer.x - previous.x : travelX;
    const panY = gesture.moved ? pointer.y - previous.y : travelY;
    gesture.moved = true;
    gesture.totalPanX += panX;
    gesture.totalPanY += panY;
    clearLongPressTimer();
    onPan?.({
      panX,
      panY,
      clientX: pointer.x,
      clientY: pointer.y,
    });
    stopTouchEvent(event);
    return true;
  }

  function finishPointer(event, cancelled = false) {
    if (!pointers.has(event?.pointerId) || !gesture) return false;
    const pointer = pointers.get(event.pointerId);
    if (!cancelled && !gesture.longPressed
      && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)
      && (event.clientX !== pointer.x || event.clientY !== pointer.y)) {
      handlePointerMove(event);
    }
    pointers.delete(event.pointerId);
    try {
      viewport?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture may already have been released by the browser.
    }
    clearLongPressTimer();
    stopTouchEvent(event);
    if (pointers.size > 0) {
      const remaining = Array.from(pointers.values())[0];
      remaining.startX = remaining.x;
      remaining.startY = remaining.y;
      return true;
    }
    const completed = {
      moved: gesture.moved,
      pinched: gesture.pinched,
      longPressed: gesture.longPressed,
      cancelled,
      totalPanX: gesture.totalPanX,
      totalPanY: gesture.totalPanY,
    };
    gesture = null;
    onGestureEnd?.(completed);
    return true;
  }

  function handlePointerUp(event) {
    return finishPointer(event, false);
  }

  function handlePointerCancel(event) {
    return finishPointer(event, true);
  }

  function attach() {
    if (attached || !viewport?.addEventListener) return false;
    attached = true;
    const options = { capture: true, passive: false };
    viewport.addEventListener('pointerdown', handlePointerDown, options);
    viewport.addEventListener('pointermove', handlePointerMove, options);
    viewport.addEventListener('pointerup', handlePointerUp, options);
    viewport.addEventListener('pointercancel', handlePointerCancel, options);
    return true;
  }

  function cancel() {
    clearLongPressTimer();
    gesture = null;
    for (const id of pointers.keys()) {
      try {
        viewport?.releasePointerCapture?.(id);
      } catch {
        // A blur may already have released capture.
      }
    }
    pointers.clear();
  }

  function destroy() {
    cancel();
    if (!attached || !viewport?.removeEventListener) return;
    attached = false;
    const options = { capture: true };
    viewport.removeEventListener('pointerdown', handlePointerDown, options);
    viewport.removeEventListener('pointermove', handlePointerMove, options);
    viewport.removeEventListener('pointerup', handlePointerUp, options);
    viewport.removeEventListener('pointercancel', handlePointerCancel, options);
  }

  function snapshot() {
    return {
      attached,
      pointerCount: pointers.size,
      active: !!gesture,
      moved: !!gesture?.moved,
      pinched: !!gesture?.pinched,
      longPressed: !!gesture?.longPressed,
      totalPanX: Number(gesture?.totalPanX) || 0,
      totalPanY: Number(gesture?.totalPanY) || 0,
    };
  }

  return {
    attach,
    cancel,
    destroy,
    snapshot,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
  };
}

const DEFAULT_HEADER_HEIGHT = 40;
const DEFAULT_EDGE_MARGIN = 16;
const DEFAULT_MIN_VISIBLE_WIDTH = 40;
const DEFAULT_DRAG_THRESHOLD = 3;

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function prototypeInlinePreviewDragBounds({
  viewportWidth = 0,
  viewportHeight = 0,
  width = 0,
  headerHeight = DEFAULT_HEADER_HEIGHT,
  edgeMargin = DEFAULT_EDGE_MARGIN,
  minVisibleWidth = DEFAULT_MIN_VISIBLE_WIDTH,
} = {}) {
  const safeViewportWidth = Math.max(finiteNumber(viewportWidth), 0);
  const safeViewportHeight = Math.max(finiteNumber(viewportHeight), 0);
  const safeWidth = Math.max(finiteNumber(width), 0);
  const safeHeaderHeight = Math.max(finiteNumber(headerHeight), 0);
  const safeEdgeMargin = Math.max(finiteNumber(edgeMargin), 0);
  const safeMinVisibleWidth = Math.min(
    Math.max(finiteNumber(minVisibleWidth), 0),
    safeWidth,
  );
  return {
    minLeft: Math.min(safeMinVisibleWidth - safeWidth, 0),
    maxLeft: Math.max(safeViewportWidth - safeMinVisibleWidth, 0),
    minTop: 0,
    maxTop: Math.max(
      safeViewportHeight - safeHeaderHeight - safeEdgeMargin - 1,
      0,
    ),
  };
}

export function prototypeInlinePreviewBoundPosition(position, dimensions = {}) {
  const bounds = prototypeInlinePreviewDragBounds(dimensions);
  return {
    left: clamp(finiteNumber(position?.left), bounds.minLeft, bounds.maxLeft),
    top: clamp(finiteNumber(position?.top), bounds.minTop, bounds.maxTop),
  };
}

export function prototypeInlinePreviewDragStart({
  pointerId,
  button = 0,
  isPrimary = true,
  clientX = 0,
  clientY = 0,
  left = 0,
  top = 0,
} = {}) {
  const normalizedPointerId = Number(pointerId);
  if (
    isPrimary === false
    || Number(button) !== 0
    || !Number.isFinite(normalizedPointerId)
  ) {
    return null;
  }
  const startLeft = finiteNumber(left);
  const startTop = finiteNumber(top);
  return {
    pointerId: normalizedPointerId,
    startClientX: finiteNumber(clientX),
    startClientY: finiteNumber(clientY),
    startLeft,
    startTop,
    left: startLeft,
    top: startTop,
    moved: false,
  };
}

export function prototypeInlinePreviewDragUpdate(
  session,
  {
    pointerId,
    clientX = 0,
    clientY = 0,
  } = {},
  dimensions = {},
) {
  if (!session || Number(pointerId) !== session.pointerId) {
    return {
      handled: false,
      changed: false,
      moved: session?.moved === true,
      position: session
        ? { left: session.left, top: session.top }
        : null,
      session,
    };
  }
  const deltaX = finiteNumber(clientX) - session.startClientX;
  const deltaY = finiteNumber(clientY) - session.startClientY;
  const threshold = Math.max(
    finiteNumber(dimensions.dragThreshold, DEFAULT_DRAG_THRESHOLD),
    0,
  );
  const moved = session.moved === true
    || ((deltaX * deltaX) + (deltaY * deltaY)) >= (threshold * threshold);
  if (!moved) {
    return {
      handled: true,
      changed: false,
      moved: false,
      position: { left: session.left, top: session.top },
      session,
    };
  }
  const position = prototypeInlinePreviewBoundPosition({
    left: session.startLeft + deltaX,
    top: session.startTop + deltaY,
  }, dimensions);
  const changed = position.left !== session.left || position.top !== session.top;
  return {
    handled: true,
    changed,
    moved: true,
    position,
    session: {
      ...session,
      ...position,
      moved: true,
    },
  };
}

export function prototypeInlinePreviewDragEnd(session, pointerId) {
  if (!session || Number(pointerId) !== session.pointerId) {
    return {
      handled: false,
      moved: session?.moved === true,
      position: session
        ? { left: session.left, top: session.top }
        : null,
    };
  }
  return {
    handled: true,
    moved: session.moved === true,
    position: {
      left: session.left,
      top: session.top,
    },
  };
}

export function prototypeInlinePreviewDragCancel(session, pointerId = null) {
  if (
    !session
    || (
      pointerId !== null
      && pointerId !== undefined
      && Number(pointerId) !== session.pointerId
    )
  ) {
    return {
      handled: false,
      moved: session?.moved === true,
      position: session
        ? { left: session.left, top: session.top }
        : null,
    };
  }
  return {
    handled: true,
    moved: session.moved === true,
    position: {
      left: session.startLeft,
      top: session.startTop,
    },
  };
}

export function createPrototypeInlinePreviewDragController({
  dialog = null,
  handle = null,
  windowRef = globalThis.window,
  documentRef = globalThis.document,
  excludeSelector = '[data-prototype-inline-preview-drag-exclude="true"]',
} = {}) {
  if (
    !dialog
    || !handle
    || !windowRef?.addEventListener
    || !documentRef?.addEventListener
  ) {
    return null;
  }

  let dragSession = null;
  let position = null;
  let suppressNextClick = false;
  let suppressClickTimer = 0;

  const dimensions = () => {
    const rect = dialog.getBoundingClientRect();
    return {
      viewportWidth: windowRef.innerWidth,
      viewportHeight: windowRef.innerHeight,
      width: rect.width,
    };
  };

  const applyPosition = (nextPosition) => {
    const bounded = prototypeInlinePreviewBoundPosition(
      nextPosition,
      dimensions(),
    );
    position = bounded;
    dialog.style.left = `${bounded.left}px`;
    dialog.style.top = `${bounded.top}px`;
    return bounded;
  };

  const cancelDrag = (pointerId = null) => {
    const result = prototypeInlinePreviewDragCancel(dragSession, pointerId);
    if (!result.handled) {
      return false;
    }
    dragSession = null;
    applyPosition(result.position);
    dialog.classList.remove('is-dragging');
    return true;
  };

  const onPointerDown = (event) => {
    if (dialog.hidden === true) {
      return;
    }
    if (event.target?.closest?.(excludeSelector)) {
      return;
    }
    const rect = dialog.getBoundingClientRect();
    dragSession = prototypeInlinePreviewDragStart({
      pointerId: event.pointerId,
      button: event.button,
      isPrimary: event.isPrimary,
      clientX: event.clientX,
      clientY: event.clientY,
      left: rect.left,
      top: rect.top,
    });
  };

  const onPointerMove = (event) => {
    if (!dragSession) {
      return;
    }
    const result = prototypeInlinePreviewDragUpdate(
      dragSession,
      event,
      dimensions(),
    );
    if (!result.handled) {
      return;
    }
    dragSession = result.session;
    if (!result.moved) {
      return;
    }
    if (result.changed) {
      applyPosition(result.position);
    }
    dialog.classList.add('is-dragging');
    event.preventDefault?.();
  };

  const onPointerUp = (event) => {
    const result = prototypeInlinePreviewDragEnd(
      dragSession,
      event.pointerId,
    );
    if (!result.handled) {
      return;
    }
    dragSession = null;
    dialog.classList.remove('is-dragging');
    if (!result.moved) {
      return;
    }
    applyPosition(result.position);
    suppressNextClick = true;
    if (suppressClickTimer) {
      windowRef.clearTimeout?.(suppressClickTimer);
    }
    suppressClickTimer = windowRef.setTimeout?.(() => {
      suppressNextClick = false;
      suppressClickTimer = 0;
    }, 0) || 0;
    event.preventDefault?.();
  };

  const onPointerCancel = (event) => {
    cancelDrag(event.pointerId);
  };

  const onClick = (event) => {
    if (!suppressNextClick || !handle.contains(event.target)) {
      return;
    }
    suppressNextClick = false;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      cancelDrag();
    }
  };

  const onResize = () => {
    if (position) {
      applyPosition(position);
    }
  };

  const onBlur = () => {
    cancelDrag();
  };

  handle.addEventListener('pointerdown', onPointerDown);
  windowRef.addEventListener('pointermove', onPointerMove, true);
  windowRef.addEventListener('pointerup', onPointerUp, true);
  windowRef.addEventListener('pointercancel', onPointerCancel, true);
  windowRef.addEventListener('blur', onBlur);
  windowRef.addEventListener('resize', onResize);
  documentRef.addEventListener('click', onClick, true);
  documentRef.addEventListener('keydown', onKeyDown, true);

  return {
    cancel: cancelDrag,
    getPosition: () => (
      position ? { ...position } : null
    ),
    destroy() {
      handle.removeEventListener('pointerdown', onPointerDown);
      windowRef.removeEventListener('pointermove', onPointerMove, true);
      windowRef.removeEventListener('pointerup', onPointerUp, true);
      windowRef.removeEventListener('pointercancel', onPointerCancel, true);
      windowRef.removeEventListener('blur', onBlur);
      windowRef.removeEventListener('resize', onResize);
      documentRef.removeEventListener('click', onClick, true);
      documentRef.removeEventListener('keydown', onKeyDown, true);
      if (suppressClickTimer) {
        windowRef.clearTimeout?.(suppressClickTimer);
      }
      dragSession = null;
      dialog.classList.remove('is-dragging');
    },
  };
}

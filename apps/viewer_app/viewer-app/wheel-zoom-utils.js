const DEFAULT_WHEEL_LINE_PX = 16;
const DEFAULT_WHEEL_PAGE_PX = 800;
// Pinch packets are continuous deltas. Keep their exponential mapping
// event-split invariant; explicitly modified wheel input uses its own curve.
export const FIGMIG_TRACKPAD_ZOOM_EXPONENT_PER_PX = 0.012;
const KEYBOARD_WHEEL_LINEAR_DELTA_LIMIT = 30;
const KEYBOARD_WHEEL_ZOOM_BASE = 0.995;
const MIN_WHEEL_ZOOM_FACTOR = 0.125;
const MAX_WHEEL_ZOOM_FACTOR = 8;

export function wheelDeltaPixels(deltaY, options = {}) {
  const value = Number(deltaY);
  if (!Number.isFinite(value) || value === 0) {
    return 0;
  }
  const deltaMode = Number(options.deltaMode) || 0;
  if (deltaMode === 1) {
    const linePx = Number(options.linePx);
    return value * (Number.isFinite(linePx) && linePx > 0 ? linePx : DEFAULT_WHEEL_LINE_PX);
  }
  if (deltaMode === 2) {
    const pagePx = Number(options.pagePx);
    return value * (Number.isFinite(pagePx) && pagePx > 0 ? pagePx : DEFAULT_WHEEL_PAGE_PX);
  }
  return value;
}

export function wheelPanDeltas(event, options = {}) {
  const deltaMode = Number(event?.deltaMode) || 0;
  const linePx = Number(options.linePx);
  return {
    x: wheelDeltaPixels(event?.deltaX, {
      deltaMode,
      linePx,
      pagePx: options.pageWidth,
    }),
    y: wheelDeltaPixels(event?.deltaY, {
      deltaMode,
      linePx,
      pagePx: options.pageHeight,
    }),
  };
}

export function figmaWheelZoomFactor(deltaY, options = {}) {
  const deltaPx = wheelDeltaPixels(deltaY, options);
  if (!deltaPx) {
    return 1;
  }
  // A fast macOS mouse wheel can deliver hundreds of accelerated pixels in
  // one event. The pinch curve turned those into 5x-8x camera jumps. The live
  // Figma Cmd+wheel trace matches a linear small-delta region followed by a
  // cube-root compression, with the same sign-symmetric exponential base.
  const keyboardWheel = options.keyboardZoom === true || Number(options.deltaMode) > 0;
  const wheelMagnitude = keyboardWheel
    ? Math.min(Math.abs(deltaPx), Math.cbrt(
        Math.abs(deltaPx) * KEYBOARD_WHEEL_LINEAR_DELTA_LIMIT ** 2,
      ))
    : 0;
  const factor = keyboardWheel
    ? KEYBOARD_WHEEL_ZOOM_BASE ** (Math.sign(deltaPx) * wheelMagnitude)
    : Math.exp(-deltaPx * FIGMIG_TRACKPAD_ZOOM_EXPONENT_PER_PX);
  return Math.min(MAX_WHEEL_ZOOM_FACTOR, Math.max(MIN_WHEEL_ZOOM_FACTOR, factor));
}

export function wheelGestureRequestsZoom(event, trackedModifierActive = false) {
  const hasLiveModifierState = typeof event?.getModifierState === 'function';
  let liveModifierActive = false;
  if (hasLiveModifierState) {
    liveModifierActive = event.getModifierState('Control') || event.getModifierState('Meta');
  }
  return !!(
    event?.ctrlKey ||
    event?.metaKey ||
    liveModifierActive ||
    (!hasLiveModifierState && trackedModifierActive)
  );
}

// Accumulate CSS-pixel deltas until paint. A command that replaces the camera
// (fit, page switch, restore) supersedes any motion from the previous view.
export function createViewportPanQueue(state, onPan, frames = window) {
  let pending = null;
  let frame = null;

  function current() {
    return pending && pending.pageId === state.pageId
      && pending.scale === state.viewport.scale
      && pending.panX === state.viewport.panX && pending.panY === state.viewport.panY;
  }

  function cancel() {
    if (frame !== null) frames.cancelAnimationFrame(frame);
    frame = null;
    pending = null;
  }

  function flush(inFrame = false) {
    const delta = current() ? pending : null;
    cancel();
    if (!delta || (!delta.x && !delta.y)) return;
    onPan(delta.x, delta.y, {
      deferSceneRefresh: true,
      sceneRefreshDelayMs: 90,
      navigationAnimationFrame: inFrame,
    });
  }

  function enqueue(x, y) {
    if ((!x && !y) || !Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!current()) {
      const { scale, panX, panY } = state.viewport;
      pending = { pageId: state.pageId, scale, panX, panY, x: 0, y: 0 };
    }
    pending.x += x;
    pending.y += y;
    if (frame === null) {
      frame = frames.requestAnimationFrame(() => {
        frame = null;
        flush(true);
      });
    }
  }

  return { enqueue, flush, cancel };
}

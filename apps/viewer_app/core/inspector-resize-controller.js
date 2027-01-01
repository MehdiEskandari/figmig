/** Numeric native layout boundary. React owns pointer, key, focus and capture. */
export function createInspectorResizeController({
  state, el, normalizedInspectorWidth, applyAsideLayout, canvasChromeInsets,
  preserveViewportScreenPosition, persistSidebarUiPrefs, renderCanvas,
  canResize = () => !state.uiMinimized,
  requestFrame = callback => window.requestAnimationFrame(callback),
  cancelFrame = id => window.cancelAnimationFrame(id),
}) {
  let pendingFrame = null, pendingContext = null, disposed = false;
  const current = context => !disposed && context?.isCurrent?.() === true;
  const stageRect = () => {
    const value = el.sceneStage?.getBoundingClientRect();
    return value ? { left: value.left, top: value.top } : null;
  };
  const clearPending = () => {
    if (pendingFrame !== null) cancelFrame(pendingFrame);
    pendingFrame = null; pendingContext = null;
  };
  const schedule = context => {
    pendingContext = context;
    if (pendingFrame !== null) return;
    pendingFrame = requestFrame(() => {
      const owner = pendingContext; pendingFrame = null; pendingContext = null;
      if (current(owner)) renderCanvas(false);
    });
  };
  return Object.freeze({
    resize(value, phase = 'preview', context) {
      if (!Number.isFinite(value) || !['preview', 'commit', 'cancel'].includes(phase) || !current(context)
        || !el.appRoot || !el.sceneStage || phase !== 'cancel' && !canResize()) return false;
      const width = normalizedInspectorWidth(value, state.sidebarWidth);
      if (!Number.isFinite(width) || !current(context)) return false;
      const beforeRect = stageRect(), beforeInsets = { ...canvasChromeInsets() };
      if (!current(context)) return false;
      if (phase !== 'preview') clearPending();
      state.inspectorWidth = width;
      // Native terminal clamp still reconciles both asides with current bounds.
      applyAsideLayout({ clampState: phase !== 'preview' });
      if (!current(context)) return false;
      const afterRect = stageRect(), afterInsets = { ...canvasChromeInsets() };
      if (!current(context)) return false;
      preserveViewportScreenPosition(beforeRect, afterRect, beforeInsets, afterInsets);
      if (!current(context)) return false;
      if (phase === 'preview') schedule(context);
      else {
        persistSidebarUiPrefs();
        if (current(context)) renderCanvas(false);
      }
      return true;
    },
    dispose() { disposed = true; clearPending(); },
  });
}

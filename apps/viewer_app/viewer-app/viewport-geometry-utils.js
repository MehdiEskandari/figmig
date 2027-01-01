export function createViewportGeometryUtils({
  el,
  canvasChromeInsets,
  nowProvider = () => performance.now(),
}) {
  let cachedSceneStageRect = null;

  function sceneStageRectCached(maxAgeMs = 120) {
    const now = nowProvider();
    if (
      cachedSceneStageRect &&
      now - cachedSceneStageRect.time <= maxAgeMs &&
      cachedSceneStageRect.width > 0 &&
      cachedSceneStageRect.height > 0
    ) {
      return cachedSceneStageRect;
    }

    const rect = el.sceneStage.getBoundingClientRect();
    cachedSceneStageRect = {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      time: now,
    };
    return cachedSceneStageRect;
  }

  function invalidateSceneStageRectCache() {
    cachedSceneStageRect = null;
  }

  function sceneStageCenter() {
    const rect = sceneStageRectCached(80);
    const insets = canvasChromeInsets();
    return {
      x: rect.left + insets.left + (Math.max(rect.width - insets.left - insets.right, 1) / 2),
      y: rect.top + insets.top + (Math.max(rect.height - insets.top - insets.bottom, 1) / 2),
    };
  }

  return {
    sceneStageRectCached,
    sceneStageCenter,
    invalidateSceneStageRectCache,
  };
}

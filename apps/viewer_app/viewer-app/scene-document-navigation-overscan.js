export const SCENE_DOCUMENT_NAVIGATION_OVERSCAN_MARGIN = 384;
export const SCENE_DOCUMENT_NAVIGATION_OVERSCAN_STEP = 32;
export const SCENE_DOCUMENT_NAVIGATION_MAX_BACKING_PIXELS = 16 * 1024 * 1024;
// The retained Canvas2D surface is only a latency bridge during a live zoom.
// Re-crop from the source raster before compositor scaling drifts far enough
// to soften text and one-pixel strokes. The smaller rebase margin keeps those
// sharpness refreshes comfortably below the normal pan-overscan pixel cost.
export const SCENE_DOCUMENT_INTERACTIVE_ZOOM_OVERSCAN_MARGIN = 96;
export const SCENE_DOCUMENT_INTERACTIVE_ZOOM_MAX_SCALE_DRIFT = 0.025;

export function sceneDocumentNavigationRasterDpr({ width, height, dpr = 1, overscanMargin = 0, supersample = false }) {
  const nativeDpr = Math.max(Number(dpr) || 1, 1);
  if (!supersample) return nativeDpr;
  const pixels = (Math.max(Number(width) || 1, 1) + overscanMargin * 2)
    * (Math.max(Number(height) || 1, 1) + overscanMargin * 2);
  // Keep a small amount of future zoom resolution, within the existing canvas
  // memory ceiling. This amortizes expensive SVG replays across pinch packets.
  return Math.max(nativeDpr, Math.min(nativeDpr * 2,
    Math.floor(Math.sqrt(SCENE_DOCUMENT_NAVIGATION_MAX_BACKING_PIXELS / pixels) * 1024) / 1024));
}

export function sceneDocumentNavigationOverscanMargin({
  width,
  height,
  dpr,
  desiredMargin = SCENE_DOCUMENT_NAVIGATION_OVERSCAN_MARGIN,
  marginStep = SCENE_DOCUMENT_NAVIGATION_OVERSCAN_STEP,
  maxBackingPixels = SCENE_DOCUMENT_NAVIGATION_MAX_BACKING_PIXELS,
}) {
  const safeWidth = Math.max(Number(width) || 0, 0);
  const safeHeight = Math.max(Number(height) || 0, 0);
  const safeDpr = Math.max(Number(dpr) || 1, 1);
  const safeStep = Math.max(Number(marginStep) || 1, 1);
  const safePixelBudget = Math.max(Number(maxBackingPixels) || 0, 0);
  let margin = Math.max(Number(desiredMargin) || 0, 0);
  while (
    margin > 0
    && (safeWidth + margin * 2) * (safeHeight + margin * 2) * safeDpr * safeDpr > safePixelBudget
  ) {
    margin = Math.max(margin - safeStep, 0);
  }
  return margin;
}

export function sceneDocumentNavigationCompositeTransform({
  currentPanX,
  currentPanY,
  drawnPanX,
  drawnPanY,
  currentScale,
  drawnScale,
  canvasOriginX = 0,
  canvasOriginY = 0,
}) {
  const safeDrawnScale = Math.max(Number(drawnScale) || 0, 0.0001);
  const safeCurrentScale = Math.max(Number(currentScale) || 0, 0.0001);
  const scaleRatio = safeCurrentScale / safeDrawnScale;
  return {
    scaleRatio,
    translateX: (
      (Number(currentPanX) || 0)
      - (Number(drawnPanX) || 0) * scaleRatio
      + (Number(canvasOriginX) || 0) * (scaleRatio - 1)
    ),
    translateY: (
      (Number(currentPanY) || 0)
      - (Number(drawnPanY) || 0) * scaleRatio
      + (Number(canvasOriginY) || 0) * (scaleRatio - 1)
    ),
  };
}

export function sceneDocumentNavigationScaleRatioPreservesQuality(
  scaleRatio,
  maxScaleDrift = SCENE_DOCUMENT_INTERACTIVE_ZOOM_MAX_SCALE_DRIFT,
) {
  const safeScaleRatio = Number(scaleRatio);
  const safeMaxScaleDrift = Math.max(Number(maxScaleDrift) || 0, 0);
  if (!(safeScaleRatio > 0) || !Number.isFinite(safeScaleRatio)) {
    return false;
  }
  const maximumRatio = 1 + safeMaxScaleDrift;
  const minimumRatio = 1 / maximumRatio;
  return safeScaleRatio >= minimumRatio && safeScaleRatio <= maximumRatio;
}

export function sceneDocumentNavigationCanvasCoversViewport({
  canvasOriginX,
  canvasOriginY,
  canvasCssWidth,
  canvasCssHeight,
  translateX,
  translateY,
  scaleRatio,
  viewportWidth,
  viewportHeight,
  tolerance = 0.5,
}) {
  const safeScaleRatio = Number(scaleRatio);
  const safeCanvasWidth = Math.max(Number(canvasCssWidth) || 0, 0);
  const safeCanvasHeight = Math.max(Number(canvasCssHeight) || 0, 0);
  const safeViewportWidth = Math.max(Number(viewportWidth) || 0, 0);
  const safeViewportHeight = Math.max(Number(viewportHeight) || 0, 0);
  const safeTolerance = Math.max(Number(tolerance) || 0, 0);
  if (!(safeScaleRatio > 0) || safeCanvasWidth <= 0 || safeCanvasHeight <= 0) {
    return false;
  }
  const transformedLeft = (Number(canvasOriginX) || 0) + (Number(translateX) || 0);
  const transformedTop = (Number(canvasOriginY) || 0) + (Number(translateY) || 0);
  const transformedRight = transformedLeft + safeCanvasWidth * safeScaleRatio;
  const transformedBottom = transformedTop + safeCanvasHeight * safeScaleRatio;
  return (
    transformedLeft <= safeTolerance
    && transformedTop <= safeTolerance
    && transformedRight >= safeViewportWidth - safeTolerance
    && transformedBottom >= safeViewportHeight - safeTolerance
  );
}

export const SCENE_DOCUMENT_CANVAS_COLOR_SPACE = 'display-p3';

const DEFAULT_WIDE_GAMUT_CONTEXT_OPTIONS = Object.freeze({
  colorSpace: SCENE_DOCUMENT_CANVAS_COLOR_SPACE,
});
const contextByCanvas = new WeakMap();

function cacheContext(canvas, context, requestedColorSpace) {
  contextByCanvas.set(canvas, context);
  try {
    const attributes = typeof context.getContextAttributes === 'function'
      ? context.getContextAttributes()
      : null;
    if (canvas.dataset) {
      canvas.dataset.figmigRequestedColorSpace = requestedColorSpace;
      if (attributes?.colorSpace) {
        canvas.dataset.figmigActualColorSpace = String(attributes.colorSpace);
      }
    }
  } catch (_) {
    // Context attributes are diagnostic only; rendering must still proceed.
  }
  return context;
}

export function sceneDocumentCanvas2dContext(canvas, options) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    return null;
  }
  const cached = contextByCanvas.get(canvas);
  if (cached) {
    return cached;
  }
  try {
    const wideGamutContext = canvas.getContext(
      '2d',
      options
        ? { ...options, colorSpace: SCENE_DOCUMENT_CANVAS_COLOR_SPACE }
        : DEFAULT_WIDE_GAMUT_CONTEXT_OPTIONS,
    );
    if (wideGamutContext) {
      return cacheContext(canvas, wideGamutContext, SCENE_DOCUMENT_CANVAS_COLOR_SPACE);
    }
  } catch (_) {
    // Older Canvas2D implementations reject the colorSpace option.
  }
  try {
    const fallbackContext = options
      ? canvas.getContext('2d', options)
      : canvas.getContext('2d');
    if (fallbackContext) {
      return cacheContext(canvas, fallbackContext, 'srgb');
    }
    return fallbackContext;
  } catch (_) {
    return null;
  }
}

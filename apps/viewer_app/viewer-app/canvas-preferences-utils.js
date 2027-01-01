export const CANVAS_PREFERENCE_STORAGE_KEY = 'figmig.canvas-preferences.v1';

export const CANVAS_PREFERENCE_DEFAULTS = Object.freeze({
  snapToGeometry: true,
  snapToObjects: true,
  snapToPixelGrid: true,
  highlightLayersOnHover: true,
  showDimensionsOnObjects: true,
  flipObjectsWhileResizing: true,
  showRulers: false,
});

const CANVAS_PREFERENCE_ACTION_KEYS = Object.freeze({
  'preferences.toggle-snap-geometry': 'snapToGeometry',
  'preferences.toggle-snap-objects': 'snapToObjects',
  'preferences.toggle-snap-pixel-grid': 'snapToPixelGrid',
  'preferences.toggle-highlight-layers-on-hover': 'highlightLayersOnHover',
  'preferences.toggle-show-dimensions': 'showDimensionsOnObjects',
  'preferences.toggle-flip-objects-while-resizing': 'flipObjectsWhileResizing',
});

export function canvasPreferenceKeyForAction(action) {
  return CANVAS_PREFERENCE_ACTION_KEYS[String(action || '')] || '';
}

export function normalizedCanvasPreferences(value = {}, fallback = CANVAS_PREFERENCE_DEFAULTS) {
  const source = value && typeof value === 'object' ? value : {};
  const fallbackSource = fallback && typeof fallback === 'object'
    ? fallback
    : CANVAS_PREFERENCE_DEFAULTS;
  return Object.fromEntries(
    Object.keys(CANVAS_PREFERENCE_DEFAULTS).map((key) => [
      key,
      typeof source[key] === 'boolean'
        ? source[key]
        : typeof fallbackSource[key] === 'boolean'
          ? fallbackSource[key]
          : CANVAS_PREFERENCE_DEFAULTS[key],
    ]),
  );
}

export function restoreCanvasPreferences(storage, state) {
  const fallback = normalizedCanvasPreferences(state);
  let restored = fallback;
  try {
    const raw = storage?.getItem?.(CANVAS_PREFERENCE_STORAGE_KEY);
    if (raw) {
      restored = normalizedCanvasPreferences(JSON.parse(raw), fallback);
    }
  } catch (_error) {
    restored = fallback;
  }
  if (state && typeof state === 'object') {
    Object.assign(state, restored);
  }
  return restored;
}

export function persistCanvasPreferences(storage, state) {
  const preferences = normalizedCanvasPreferences(state);
  try {
    storage?.setItem?.(CANVAS_PREFERENCE_STORAGE_KEY, JSON.stringify(preferences));
    return true;
  } catch (_error) {
    return false;
  }
}

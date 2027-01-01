export const PROTOTYPE_ACCESSIBILITY_STORAGE_KEY = 'figmig:prototype-accessibility:v1';

export const PROTOTYPE_ACCESSIBILITY_DEFAULTS = Object.freeze({
  screenReaders: false,
  underlineLinks: false,
  simplifyActionsFocus: false,
  enhancedContrast: false,
  ignoreTextFieldShortcuts: false,
  rotateLayersShortcut: false,
  autoFollowSpotlight: true,
});

export const PROTOTYPE_ACCESSIBILITY_KEYS = Object.freeze(
  Object.keys(PROTOTYPE_ACCESSIBILITY_DEFAULTS),
);

export function normalizePrototypeAccessibilitySettings(value = {}) {
  const source = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(
    PROTOTYPE_ACCESSIBILITY_KEYS.map((key) => [
      key,
      typeof source[key] === 'boolean'
        ? source[key]
        : PROTOTYPE_ACCESSIBILITY_DEFAULTS[key],
    ]),
  );
}

export function readPrototypeAccessibilitySettings(storage) {
  if (!storage || typeof storage.getItem !== 'function') {
    return normalizePrototypeAccessibilitySettings();
  }
  try {
    const serialized = storage.getItem(PROTOTYPE_ACCESSIBILITY_STORAGE_KEY);
    return normalizePrototypeAccessibilitySettings(
      serialized ? JSON.parse(serialized) : null,
    );
  } catch {
    return normalizePrototypeAccessibilitySettings();
  }
}

export function writePrototypeAccessibilitySettings(storage, settings) {
  const normalized = normalizePrototypeAccessibilitySettings(settings);
  if (!storage || typeof storage.setItem !== 'function') {
    return normalized;
  }
  try {
    storage.setItem(
      PROTOTYPE_ACCESSIBILITY_STORAGE_KEY,
      JSON.stringify(normalized),
    );
  } catch {
    // Browser privacy modes may expose storage while rejecting writes.
  }
  return normalized;
}

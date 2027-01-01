import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  PROTOTYPE_ACCESSIBILITY_DEFAULTS,
  PROTOTYPE_ACCESSIBILITY_STORAGE_KEY,
  normalizePrototypeAccessibilitySettings,
  readPrototypeAccessibilitySettings,
  writePrototypeAccessibilitySettings,
} from './prototype-accessibility-settings.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function memoryStorage(initialValue = null) {
  let value = initialValue;
  return {
    getItem(key) {
      assert.equal(key, PROTOTYPE_ACCESSIBILITY_STORAGE_KEY);
      return value;
    },
    setItem(key, nextValue) {
      assert.equal(key, PROTOTYPE_ACCESSIBILITY_STORAGE_KEY);
      value = nextValue;
    },
    value: () => value,
  };
}

test('prototype accessibility settings preserve the seven Figma defaults', () => {
  assert.deepEqual(normalizePrototypeAccessibilitySettings(), {
    ...PROTOTYPE_ACCESSIBILITY_DEFAULTS,
  });
  assert.equal(PROTOTYPE_ACCESSIBILITY_DEFAULTS.autoFollowSpotlight, true);
  assert.equal(PROTOTYPE_ACCESSIBILITY_DEFAULTS.screenReaders, false);
});

test('prototype accessibility settings accept only authored booleans', () => {
  assert.deepEqual(
    normalizePrototypeAccessibilitySettings({
      underlineLinks: true,
      enhancedContrast: 1,
      autoFollowSpotlight: false,
      ignored: true,
    }),
    {
      ...PROTOTYPE_ACCESSIBILITY_DEFAULTS,
      underlineLinks: true,
      autoFollowSpotlight: false,
    },
  );
});

test('prototype accessibility settings survive storage and malformed values', () => {
  const storage = memoryStorage();
  const written = writePrototypeAccessibilitySettings(storage, {
    ...PROTOTYPE_ACCESSIBILITY_DEFAULTS,
    ignoreTextFieldShortcuts: true,
  });
  assert.equal(written.ignoreTextFieldShortcuts, true);
  assert.deepEqual(readPrototypeAccessibilitySettings(storage), written);

  const malformed = memoryStorage('{');
  assert.deepEqual(
    readPrototypeAccessibilitySettings(malformed),
    PROTOTYPE_ACCESSIBILITY_DEFAULTS,
  );
});

test('disabled support exposes Figma’s visually hidden Present status', () => {
  assert.match(
    viewerSource,
    /prototypePlaybackScreenreaderStatus\.hidden = !\(\s*state\.prototypePlaybackActive\s*&& settings\.screenReaders !== true\s*\)/,
  );
  assert.match(
    viewerSource,
    /Screenreader support is currently disabled\. To enable it, use the Accessibility settings from the Options menu\./,
  );
});

import assert from 'node:assert/strict';
import test from 'node:test';

import { COLOR_MODELS, colorModelLabelForValue } from './color-model-data.js';

test('color model data includes Figma format options', () => {
  assert.deepEqual(COLOR_MODELS, [
    ['hex', 'Hex'],
    ['rgb', 'RGB'],
    ['css', 'CSS'],
    ['hsl', 'HSL'],
    ['hsb', 'HSB'],
  ]);
});

test('color model helper resolves labels with fallback', () => {
  assert.equal(colorModelLabelForValue('rgb'), 'RGB');
  assert.equal(colorModelLabelForValue('unknown'), 'Hex');
  assert.equal(colorModelLabelForValue(null), 'Hex');
});

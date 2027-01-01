import assert from 'node:assert/strict';
import test from 'node:test';

import { textureSourceFlipY } from './renderer.js';

test('texture uploads preserve top-down DOM image rows by default', () => {
  assert.equal(textureSourceFlipY(null), false);
  assert.equal(textureSourceFlipY({}), false);
  assert.equal(textureSourceFlipY({ flipY: false }), false);
});

test('texture uploads flip only when a source explicitly requests it', () => {
  assert.equal(textureSourceFlipY({ flipY: true }), true);
});

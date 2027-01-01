import assert from 'node:assert/strict';
import test from 'node:test';

import { createSignedDistanceFieldImageUtils } from './sdf-image-utils.js';

const { buildSdfImageData } = createSignedDistanceFieldImageUtils();
let filledAlphaReference = null;

test('buildSdfImageData renders filled alpha mask as opaque white', () => {
  const image = buildSdfImageData(new Uint8ClampedArray([255, 255, 255, 255]), 2, 2, 10);
  if (globalThis.ImageData) {
    assert.ok(image instanceof ImageData);
  } else {
    assert.equal(typeof image.data, 'object');
  }
  assert.equal(image.width, 2);
  assert.equal(image.height, 2);
  const alpha = [];
  for (let i = 3; i < image.data.length; i += 4) {
    alpha.push(image.data[i]);
    assert.equal(image.data[i - 3], 255);
    assert.equal(image.data[i - 2], 255);
    assert.equal(image.data[i - 1], 255);
    assert.ok(image.data[i] > 0, 'opaque mask should produce positive alpha');
  }
  assert.ok(new Set(alpha).size === 1, 'filled mask should produce uniform alpha output');
  filledAlphaReference = alpha[0];
});

test('buildSdfImageData handles empty alpha mask as transparent', () => {
  const image = buildSdfImageData(new Uint8ClampedArray([0, 0, 0, 0]), 2, 2, 10);
  if (globalThis.ImageData) {
    assert.ok(image instanceof ImageData);
  } else {
    assert.equal(typeof image.data, 'object');
  }
  const alpha = [];
  for (let i = 3; i < image.data.length; i += 4) {
    alpha.push(image.data[i]);
    assert.equal(image.data[i - 3], 255);
    assert.equal(image.data[i - 2], 255);
    assert.equal(image.data[i - 1], 255);
    assert.ok(image.data[i] >= 0 && image.data[i] <= 255, 'alpha should stay within byte range');
    assert.ok(image.data[i] < filledAlphaReference, 'empty mask should produce lower alpha than fully filled mask');
  }
  assert.ok(new Set(alpha).size === 1, 'empty mask should produce uniform alpha output');
});

test('buildSdfImageData rejects non-matching mask length', () => {
  const image = buildSdfImageData(new Uint8ClampedArray([255]), 2, 2, 10);
  assert.equal(image, null);
});

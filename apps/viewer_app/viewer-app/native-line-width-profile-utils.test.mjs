import assert from 'node:assert/strict';
import test from 'node:test';

import {
  nativeLineWidthProfileFactor,
  nativeLineWidthProfileOutlinePoints,
  normalizedNativeLineWidthProfile,
} from './native-line-width-profile-utils.js';

test('Figma native line width profiles retain their measured endpoint and peak widths', () => {
  assert.equal(normalizedNativeLineWidthProfile('quarter_taper'), 'QUARTER_TAPER');
  assert.equal(normalizedNativeLineWidthProfile('unknown'), 'UNIFORM');
  assert.equal(nativeLineWidthProfileFactor('WEDGE', 0), 1);
  assert.equal(nativeLineWidthProfileFactor('WEDGE', 1), 0);
  assert.equal(nativeLineWidthProfileFactor('TAPER', 1), 0.30000000000000004);
  assert.equal(nativeLineWidthProfileFactor('QUARTER_TAPER', 0), 0.2);
  assert.equal(nativeLineWidthProfileFactor('QUARTER_TAPER', 0.25), 1);
  assert.equal(nativeLineWidthProfileFactor('QUARTER_TAPER', 1), 0.30000000000000004);
  assert.equal(nativeLineWidthProfileFactor('EYE', 0), 0);
  assert.equal(nativeLineWidthProfileFactor('EYE', 0.5), 1);
  assert.ok(nativeLineWidthProfileFactor('EYE', 1) < 0.000001);
  assert.equal(nativeLineWidthProfileFactor('MIRRORED_TAPER', 0), 0.3);
  assert.equal(nativeLineWidthProfileFactor('MIRRORED_TAPER', 0.5), 1);
});

test('width profile outline follows diagonal line normals and reverses under Flip', () => {
  const metrics = {
    localStartX: 0,
    localStartY: 0,
    localEndX: 100,
    localEndY: 0,
  };
  const taper = nativeLineWidthProfileOutlinePoints(metrics, 20, 'TAPER', false, 4);
  const flipped = nativeLineWidthProfileOutlinePoints(metrics, 20, 'TAPER', true, 4);

  assert.deepEqual(taper[0], { x: 0, y: 10 });
  assert.ok(Math.abs(taper[4].y - 3) < 0.000001);
  assert.ok(Math.abs(flipped[0].y - 3) < 0.000001);
  assert.deepEqual(flipped[4], { x: 100, y: 10 });
  assert.equal(taper.length, 10);
});

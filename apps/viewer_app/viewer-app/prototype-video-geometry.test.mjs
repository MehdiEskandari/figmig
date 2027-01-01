import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cssAffineMatrixFromPoints,
  prototypeVideoElementLayout,
} from './prototype-video-geometry.js';

test('video crop layout preserves Figma normalized transform semantics', () => {
  assert.deepEqual(
    prototypeVideoElementLayout({
      type: 'VIDEO',
      imageScaleMode: 'CROP',
      transform: { m00: 0.5, m01: 0, m02: 0.125, m10: 0, m11: 0.8, m12: -0.1 },
    }, 400, 240),
    {
      mode: 'CROP',
      objectFit: 'fill',
      left: -100,
      top: 30,
      width: 800,
      height: 300,
    },
  );
  assert.equal(prototypeVideoElementLayout({ imageScaleMode: 'FIT' }, 400, 240).objectFit, 'contain');
  assert.equal(prototypeVideoElementLayout({ imageScaleMode: 'FILL' }, 400, 240).objectFit, 'cover');
});

test('video crop layout preserves the full affine transform for quarter turns and flips', () => {
  assert.deepEqual(
    prototypeVideoElementLayout({
      type: 'VIDEO',
      imageScaleMode: 'CROP',
      transform: { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 },
    }, 400, 240),
    {
      mode: 'CROP',
      objectFit: 'fill',
      left: 0,
      top: 0,
      width: 400,
      height: 240,
      transform: 'matrix(0,0.6,-1.6666666666666667,0,400,0)',
      transformOrigin: '0 0',
    },
  );
  assert.deepEqual(
    prototypeVideoElementLayout({
      type: 'VIDEO',
      imageScaleMode: 'STRETCH',
      transform: { m00: -1, m01: 0, m02: 1, m10: 0, m11: 1, m12: 0 },
    }, 120, 80),
    {
      mode: 'STRETCH',
      objectFit: 'fill',
      left: 0,
      top: 0,
      width: 120,
      height: 80,
      transform: 'matrix(-1,0,0,1,120,0)',
      transformOrigin: '0 0',
    },
  );
});

test('non-crop video rotation follows the shared scene visual direction', () => {
  assert.deepEqual(
    prototypeVideoElementLayout({
      type: 'VIDEO',
      imageScaleMode: 'FIT',
      rotation: 90,
    }, 400, 240),
    {
      mode: 'FIT',
      objectFit: 'contain',
      left: 0,
      top: 0,
      width: 400,
      height: 240,
      transform: 'rotate(-90deg)',
      transformOrigin: '50% 50%',
    },
  );
});

test('nested affine video placement derives one CSS matrix from the transformed local box', () => {
  const matrix = cssAffineMatrixFromPoints({
    topLeft: { x: 150, y: 80 },
    topRight: { x: 323.2050807569, y: 180 },
    bottomLeft: { x: 90, y: 183.9230484541 },
    width: 200,
    height: 120,
  });
  assert.ok(Math.abs(matrix[0] - 0.8660254038) < 1e-9);
  assert.ok(Math.abs(matrix[1] - 0.5) < 1e-9);
  assert.ok(Math.abs(matrix[2] + 0.5) < 1e-9);
  assert.ok(Math.abs(matrix[3] - 0.8660254038) < 1e-9);
  assert.deepEqual(matrix.slice(4), [150, 80]);
});

test('degenerate decoded dimensions remain finite and invertible for DOM placement', () => {
  const matrix = cssAffineMatrixFromPoints({
    topLeft: { x: 4, y: 8 },
    topRight: { x: 5, y: 8 },
    bottomLeft: { x: 4, y: 9 },
    width: 0,
    height: 0,
  });
  assert.equal(matrix.every(Number.isFinite), true);
  const layout = prototypeVideoElementLayout({
    imageScaleMode: 'CROP',
    transform: { m00: 0, m11: 0 },
  }, 0, 0);
  assert.equal(Object.values(layout).filter((value) => typeof value === 'number').every(Number.isFinite), true);
});

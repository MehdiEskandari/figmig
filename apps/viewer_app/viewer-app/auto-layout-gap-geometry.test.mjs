import assert from 'node:assert/strict';
import test from 'node:test';

import { autoLayoutGapGeometry } from './auto-layout-gap-geometry.js';

const selectedRect = { x: 0, y: 0, width: 300, height: 300 };

test('zero vertical gap keeps an eight-pixel pointer target at every zoom', () => {
  const geometry = autoLayoutGapGeometry({
    mode: 'VERTICAL',
    previousRect: { x: 20, y: 20, width: 100, height: 80 },
    nextRect: { x: 40, y: 100, width: 120, height: 60 },
    selectedRect,
    viewportScale: 0.4,
  });

  assert.deepEqual(geometry.hitRect, {
    x: 20,
    y: 90,
    width: 140,
    height: 20,
  });
  assert.deepEqual(geometry.visualRect, {
    x: 20,
    y: 98.75,
    width: 140,
    height: 2.5,
  });
  assert.equal(geometry.hitRect.height * 0.4, 8);
  assert.equal(geometry.visualRect.height * 0.4, 1);
});

test('positive gap preserves authored visual geometry and expands only a tiny target', () => {
  const geometry = autoLayoutGapGeometry({
    mode: 'VERTICAL',
    previousRect: { x: 10, y: 10, width: 80, height: 40 },
    nextRect: { x: 20, y: 74, width: 100, height: 40 },
    selectedRect,
    viewportScale: 2,
  });

  assert.equal(geometry.signedGap, 24);
  assert.deepEqual(geometry.hitRect, geometry.visualRect);
  assert.deepEqual(geometry.visualRect, {
    x: 10,
    y: 50,
    width: 110,
    height: 24,
  });
});

test('negative spacing remains reachable without stealing the whole overlap', () => {
  const geometry = autoLayoutGapGeometry({
    mode: 'VERTICAL',
    previousRect: { x: 10, y: 10, width: 80, height: 50 },
    nextRect: { x: 20, y: 40, width: 100, height: 50 },
    selectedRect,
    viewportScale: 1,
  });

  assert.equal(geometry.signedGap, -20);
  assert.deepEqual(geometry.hitRect, {
    x: 10,
    y: 46,
    width: 110,
    height: 8,
  });
  assert.deepEqual(geometry.visualRect, {
    x: 10,
    y: 49.5,
    width: 110,
    height: 1,
  });
});

test('horizontal gap targets are clipped to the selected frame', () => {
  const geometry = autoLayoutGapGeometry({
    mode: 'HORIZONTAL',
    previousRect: { x: -10, y: -20, width: 60, height: 120 },
    nextRect: { x: 50, y: 40, width: 80, height: 120 },
    selectedRect: { x: 0, y: 0, width: 100, height: 100 },
    viewportScale: 1,
  });

  assert.deepEqual(geometry.hitRect, {
    x: 46,
    y: 0,
    width: 8,
    height: 100,
  });
  assert.deepEqual(geometry.visualRect, {
    x: 49.5,
    y: 0,
    width: 1,
    height: 100,
  });
});

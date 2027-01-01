import assert from 'node:assert/strict';
import test from 'node:test';

import { devModeMeasurementsBetweenRects } from './dev-mode-measurement.js';

test('measures the horizontal gap between adjacent layers', () => {
  assert.deepEqual(
    devModeMeasurementsBetweenRects(
      { x: 10, y: 20, width: 100, height: 40 },
      { x: 134, y: 28, width: 60, height: 20 },
    ),
    [{ axis: 'x', start: 110, end: 134, cross: 38, value: 24, kind: 'gap' }],
  );
});
test('measures both axes for diagonally separated layers', () => {
  const measurements = devModeMeasurementsBetweenRects(
    { x: 0, y: 0, width: 20, height: 20 },
    { x: 30, y: 45, width: 10, height: 10 },
  );
  assert.deepEqual(measurements.map(({ axis, value }) => ({ axis, value })), [
    { axis: 'x', value: 10 },
    { axis: 'y', value: 25 },
  ]);
});

test('measures edge insets for nested and overlapping layers', () => {
  const measurements = devModeMeasurementsBetweenRects(
    { x: 0, y: 0, width: 200, height: 120 },
    { x: 16, y: 24, width: 168, height: 72 },
  );
  assert.deepEqual(measurements.map(({ axis, value, kind }) => ({ axis, value, kind })), [
    { axis: 'x', value: 16, kind: 'edge' },
    { axis: 'x', value: 16, kind: 'edge' },
    { axis: 'y', value: 24, kind: 'edge' },
    { axis: 'y', value: 24, kind: 'edge' },
  ]);
});

test('accepts w and h aliases and ignores zero-length matches', () => {
  assert.deepEqual(
    devModeMeasurementsBetweenRects(
      { x: 0, y: 0, w: 10, h: 10 },
      { x: 10, y: 0, w: 10, h: 10 },
    ),
    [],
  );
});

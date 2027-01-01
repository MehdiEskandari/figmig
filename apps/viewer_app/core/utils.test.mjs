import assert from 'node:assert/strict';
import test from 'node:test';

import { snapToDevicePixel } from './utils.js';

test('snapToDevicePixel aligns centered camera coordinates to physical pixels', () => {
  assert.equal(snapToDevicePixel(-2803.5, 1), -2803);
  assert.equal(snapToDevicePixel(10.49, 1), 10);
  assert.equal(snapToDevicePixel(10.5, 1), 11);
  assert.equal(snapToDevicePixel(10.24, 2), 10);
  assert.equal(snapToDevicePixel(10.26, 2), 10.5);
});

test('snapToDevicePixel falls back safely for invalid inputs', () => {
  assert.equal(snapToDevicePixel(Number.NaN, 2), 0);
  assert.equal(snapToDevicePixel(10.6, 0), 11);
  assert.equal(snapToDevicePixel(10.6, Number.NaN), 11);
});

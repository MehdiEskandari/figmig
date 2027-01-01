import assert from 'node:assert/strict';
import test from 'node:test';

import {
  decodedCornerRadiiValues,
  smoothedRectPathData,
  smoothedRectPathSegmentCount,
} from './corner-smoothing-geometry.js';

test('keeps omitted decoded independent corners square instead of borrowing present values', () => {
  assert.deepEqual(decodedCornerRadiiValues({
    id: '126:5489',
    cornerRadii: {
      topLeft: 13,
      topRight: 13,
    },
    cornerRadius: 13,
  }), {
    topLeft: 13,
    topRight: 13,
    bottomRight: 0,
    bottomLeft: 0,
  });

  assert.deepEqual(decodedCornerRadiiValues({ cornerRadius: 16 }), {
    topLeft: 16,
    topRight: 16,
    bottomRight: 16,
    bottomLeft: 16,
  });
});

test('matches the decoded Figma iOS smoothing path exactly', () => {
  const actual = smoothedRectPathData({
    width: 60,
    height: 60,
    cornerRadii: {
      topLeft: 13,
      topRight: 13,
      bottomRight: 13,
      bottomLeft: 13,
    },
    cornerSmoothing: 0.6,
  });

  assert.equal(actual, 'M 0 20.8 C 0 13.52 0 9.88 1.42 7.1 C 2.66 4.65 4.65 2.66 7.1 1.42 C 9.88 0 13.52 0 20.8 0 L 39.2 0 C 46.48 0 50.12 0 52.9 1.42 C 55.35 2.66 57.34 4.65 58.58 7.1 C 60 9.88 60 13.52 60 20.8 L 60 39.2 C 60 46.48 60 50.12 58.58 52.9 C 57.34 55.35 55.35 57.34 52.9 58.58 C 50.12 60 46.48 60 39.2 60 L 20.8 60 C 13.52 60 9.88 60 7.1 58.58 C 4.65 57.34 2.66 55.35 1.42 52.9 C 0 50.12 0 46.48 0 39.2 L 0 20.8 Z');
  assert.equal(smoothedRectPathSegmentCount({ topLeft: 13, topRight: 13, bottomRight: 13, bottomLeft: 13 }), 18);
});

test('reduces smoothing before adjacent corner budgets overlap', () => {
  const path = smoothedRectPathData({
    x: 10,
    y: 20,
    width: 60,
    height: 40,
    cornerRadii: {
      topLeft: 30,
      topRight: 30,
      bottomRight: 4,
      bottomLeft: 4,
    },
    cornerSmoothing: 1,
  });

  assert.match(path, /^M 10 50 /);
  assert.ok(!path.includes('NaN'));
  assert.ok(!path.includes('Infinity'));
  assert.match(path, / L 40 20 /);
  assert.match(path, / Z$/);
});

test('keeps square corners square while smoothing the remaining corners', () => {
  const path = smoothedRectPathData({
    width: 100,
    height: 80,
    cornerRadii: {
      topLeft: 0,
      topRight: 12,
      bottomRight: 18,
      bottomLeft: 0,
    },
    cornerSmoothing: 0.6,
  });

  assert.match(path, /^M 0 0 L /);
  assert.match(path, / L 0 80 L 0 0 Z$/);
  assert.equal(smoothedRectPathSegmentCount({ topRight: 12, bottomRight: 18 }), 10);
});

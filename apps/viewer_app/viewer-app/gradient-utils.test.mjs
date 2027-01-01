import assert from 'node:assert/strict';
import test from 'node:test';

import {
  gradientSpacePointAt,
  invertGradientTransformForPaint,
  linearGradientProjectionAttrs,
  nonLinearGradientProjectionAt,
} from './gradient-utils.js';

function projectionAt(attrs, x, y) {
  const dx = attrs.x2 - attrs.x1;
  const dy = attrs.y2 - attrs.y1;
  return (((x - attrs.x1) * dx) + ((y - attrs.y1) * dy)) / ((dx * dx) + (dy * dy));
}

test('linear gradient projection preserves the decoded affine first row', () => {
  const paint = {
    transform: {
      m00: 0.88,
      m01: 0.13,
      m02: -0.01,
      m10: -0.12,
      m11: 0.13,
      m12: 0.49,
    },
  };
  const attrs = linearGradientProjectionAttrs(paint);
  for (const [x, y] of [[0, 0], [0.5, 0.5], [1, 0], [0, 1], [1, 1]]) {
    const expected = (paint.transform.m00 * x) + (paint.transform.m01 * y) + paint.transform.m02;
    assert.ok(Math.abs(projectionAt(attrs, x, y) - expected) < 1e-12);
  }
});

test('projection remains compatible with transforms authored from handles', () => {
  const attrs = linearGradientProjectionAttrs({
    transform: {
      m00: 5 / 3,
      m01: 0,
      m02: -1 / 3,
      m10: 0,
      m11: 5 / 3,
      m12: -1 / 3,
    },
  });
  assert.ok(Math.abs(projectionAt(attrs, 0.2, 0.5)) < 1e-12);
  assert.ok(Math.abs(projectionAt(attrs, 0.8, 0.5) - 1) < 1e-12);
});

test('iOS Spectrum fixture keeps its decoded vertical interpolation plane', () => {
  const paint = {
    type: 'GRADIENT_LINEAR',
    stops: [
      { position: 0, color: 'rgba(255, 21, 0, 1)' },
      { position: 0.19, color: 'rgba(255, 255, 0, 0.56)' },
      { position: 0.37, color: 'rgba(0, 255, 0, 1)' },
      { position: 0.51, color: 'rgba(100, 255, 255, 1)' },
      { position: 0.69, color: 'rgba(0, 0, 255, 1)' },
      { position: 0.84, color: 'rgba(255, 0, 255, 1)' },
      { position: 1, color: 'rgba(255, 0, 0, 1)' },
    ],
    transform: {
      m00: 0,
      m01: 1,
      m02: 0,
      m10: -1,
      m11: 0,
      m12: 1.001458,
    },
  };
  assert.deepEqual(paint.stops.map((stop) => stop.position), [0, 0.19, 0.37, 0.51, 0.69, 0.84, 1]);
  const attrs = linearGradientProjectionAttrs(paint);
  assert.equal(Math.abs(attrs.x1), 0);
  assert.equal(Math.abs(attrs.y1), 0);
  assert.equal(attrs.x2, 0);
  assert.equal(attrs.y2, 1);
  assert.equal(projectionAt(attrs, 0.5, 0), 0);
  assert.equal(projectionAt(attrs, 0.5, 1), 1);
});

test('missing and degenerate transforms retain the default horizontal gradient', () => {
  assert.deepEqual(linearGradientProjectionAttrs(null), { x1: 0, y1: 0.5, x2: 1, y2: 0.5 });
  assert.deepEqual(
    linearGradientProjectionAttrs({ transform: { m00: 0, m01: 0, m02: 3 } }),
    { x1: 0, y1: 0.5, x2: 1, y2: 0.5 },
  );
});

test('radial projection preserves the complete decoded affine including shear', () => {
  const paint = {
    type: 'GRADIENT_RADIAL',
    transform: {
      m00: 0.247726,
      m01: 0.125804,
      m02: 0.494029,
      m10: -0.130555,
      m11: 0.116881,
      m12: 0.497697,
    },
  };
  for (const [x, y] of [[0, 0], [0.5, 0.5], [1, 0], [0, 1], [1, 1]]) {
    const gradientPoint = gradientSpacePointAt(paint, x, y);
    const expected = 2 * Math.hypot(gradientPoint.x - 0.5, gradientPoint.y - 0.5);
    assert.ok(Math.abs(nonLinearGradientProjectionAt(paint, x, y) - expected) < 1e-12);
  }
});

test('inverse gradient transform round-trips canonical radial coordinates', () => {
  const paint = {
    transform: {
      m00: 0.247726,
      m01: 0.125804,
      m02: 0.494029,
      m10: -0.130555,
      m11: 0.116881,
      m12: 0.497697,
    },
  };
  const inverse = invertGradientTransformForPaint(paint);
  assert.ok(inverse);
  for (const [x, y] of [[0.5, 0.5], [1, 0.5], [0.5, 1]]) {
    const objectPoint = {
      x: (inverse.m00 * x) + (inverse.m01 * y) + inverse.m02,
      y: (inverse.m10 * x) + (inverse.m11 * y) + inverse.m12,
    };
    const roundTrip = gradientSpacePointAt(paint, objectPoint.x, objectPoint.y);
    assert.ok(Math.abs(roundTrip.x - x) < 1e-12);
    assert.ok(Math.abs(roundTrip.y - y) < 1e-12);
  }
});

test('angular and diamond projections use transformed gradient-space axes', () => {
  const transform = { m00: 1, m01: 0.5, m02: 0, m10: 0.25, m11: 1, m12: 0 };
  assert.ok(Math.abs(nonLinearGradientProjectionAt({ type: 'GRADIENT_DIAMOND', transform }, 0.5, 0.5) - 0.75) < 1e-12);
  const angular = nonLinearGradientProjectionAt({ type: 'GRADIENT_ANGULAR', transform }, 1, 0.5);
  assert.ok(angular > 0 && angular < 0.25);
});

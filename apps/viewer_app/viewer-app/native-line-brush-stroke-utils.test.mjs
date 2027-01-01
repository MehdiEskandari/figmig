import assert from 'node:assert/strict';
import test from 'node:test';

import { nativeLineBrushStrokeGeometry } from './native-line-brush-stroke-utils.js';

const metrics = {
  localStartX: 0,
  localStartY: 0,
  localEndX: 200,
  localEndY: 0,
};

test('Stretch brushes produce bounded deterministic rough outlines', () => {
  const first = nativeLineBrushStrokeGeometry(metrics, 20, { brush: 'Heist', seedKey: 'line-1' });
  const second = nativeLineBrushStrokeGeometry(metrics, 20, { brush: 'Heist', seedKey: 'line-1' });

  assert.deepEqual(first, second);
  assert.ok(first.outlinePoints.length >= 66);
  assert.equal(first.dots.length, 0);
  assert.ok(Math.max(...first.outlinePoints.map((point) => Math.abs(point.y))) < 13);
});

test('Scatter brushes cap particle count and preserve preset-specific core behavior', () => {
  const bubblegum = nativeLineBrushStrokeGeometry(metrics, 20, { brush: 'Bubblegum', seedKey: 'line-1' });
  const witchHouse = nativeLineBrushStrokeGeometry(metrics, 20, { brush: 'Witch house', seedKey: 'line-1' });

  assert.ok(bubblegum.dots.length >= 90 && bubblegum.dots.length <= 520);
  assert.equal(bubblegum.coreOutlinePoints.length, 0);
  assert.equal(witchHouse.coreOutlinePoints.length, 4);
  assert.ok(witchHouse.dots.every((dot) => dot.radius > 0));
});

test('Brush direction reverses deterministic texture assignment without changing bounds ownership', () => {
  const forward = nativeLineBrushStrokeGeometry(metrics, 20, { brush: 'Grindhouse', seedKey: 'line-1', direction: 'FORWARD' });
  const reverse = nativeLineBrushStrokeGeometry(metrics, 20, { brush: 'Grindhouse', seedKey: 'line-1', direction: 'REVERSE' });

  assert.notDeepEqual(forward.outlinePoints, reverse.outlinePoints);
  assert.equal(forward.outlinePoints.length, reverse.outlinePoints.length);
});

test('Scatter fields control density, jitter, wiggle, and stamp angle deterministically', () => {
  const compact = nativeLineBrushStrokeGeometry(metrics, 20, {
    brush: 'Witch house',
    seedKey: 'line-1',
    gap: 10,
    wiggle: 0,
    sizeJitter: 0,
    angularJitter: 0,
    rotation: 0,
  });
  const loose = nativeLineBrushStrokeGeometry(metrics, 20, {
    brush: 'Witch house',
    seedKey: 'line-1',
    gap: 100,
    wiggle: 80,
    sizeJitter: 75,
    angularJitter: 120,
    rotation: 45,
  });

  assert.ok(compact.dots.length > loose.dots.length);
  assert.ok(loose.dots.some((dot) => Math.abs(dot.rotation - 45) > 1));
  assert.ok(loose.dots.some((dot) => Math.abs(dot.radiusX - dot.radiusY) > 0.01));
  assert.notDeepEqual(compact.dots, loose.dots);
});

test('Scatter field bounds mirror Figma tool defaults', () => {
  const geometry = (options) => nativeLineBrushStrokeGeometry(metrics, 20, {
    brush: 'Bubblegum',
    seedKey: 'line-bounds',
    ...options,
  });

  assert.deepEqual(geometry({ gap: 0 }), geometry({ gap: 25 }));
  assert.deepEqual(geometry({ sizeJitter: 1000 }), geometry({ sizeJitter: 300 }));
  assert.deepEqual(geometry({ angularJitter: -180 }), geometry({ angularJitter: 180 }));
  assert.notDeepEqual(geometry({ wiggle: 100 }), geometry({ wiggle: 1000 }));
});

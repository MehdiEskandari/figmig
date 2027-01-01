import assert from 'node:assert/strict';
import test from 'node:test';

import { nativeLineDynamicStrokeOutlinePoints } from './native-line-dynamic-stroke-utils.js';

const horizontalMetrics = {
  localStartX: 0,
  localStartY: 0,
  localEndX: 100,
  localEndY: 0,
};

test('zero Dynamic wiggle remains a uniform Figma-width outline', () => {
  const points = nativeLineDynamicStrokeOutlinePoints(horizontalMetrics, 20, {
    frequency: 75,
    wiggle: 0,
    smoothen: 50,
    sampleCount: 16,
  });
  const top = points.slice(0, 17);
  const bottom = points.slice(17);

  assert.ok(top.every((point) => point.y === 10));
  assert.ok(bottom.every((point) => point.y === -10));
});

test('Dynamic frequency changes cycle density while Wiggle owns displacement amplitude', () => {
  const lowFrequency = nativeLineDynamicStrokeOutlinePoints(horizontalMetrics, 20, {
    frequency: 25,
    wiggle: 100,
    smoothen: 100,
    sampleCount: 128,
  });
  const highFrequency = nativeLineDynamicStrokeOutlinePoints(horizontalMetrics, 20, {
    frequency: 100,
    wiggle: 100,
    smoothen: 100,
    sampleCount: 128,
  });
  const signChanges = (points) => points.slice(1, 129).reduce((count, point, index) => {
    const previous = points[index];
    const previousCenter = previous.y - 10;
    const center = point.y - 10;
    return count + (previousCenter * center < 0 ? 1 : 0);
  }, 0);

  assert.ok(signChanges(lowFrequency) > signChanges(highFrequency));
  assert.ok(Math.max(...lowFrequency.slice(0, 129).map((point) => point.y)) <= 20.000001);
  assert.ok(Math.min(...lowFrequency.slice(0, 129).map((point) => point.y)) >= -0.000001);
});

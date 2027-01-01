import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyPolygonSelectionRgba,
  applyPromptOperationsRgba,
  normalizeSelectionPath,
  parseImageEditPrompt,
  removeBackgroundRgba,
  sharpenRgba,
  traceImageToVectorPaths,
} from './image-toolbar-operations.js';

function pixelGrid(width, height, color = [255, 255, 255, 255]) {
  return new Uint8ClampedArray(Array.from({ length: width * height }, () => color).flat());
}

test('remove background clears edge-connected background but preserves a contrasting subject', () => {
  const pixels = pixelGrid(5, 5);
  const center = ((2 * 5) + 2) * 4;
  pixels.set([20, 30, 40, 255], center);
  const result = removeBackgroundRgba(pixels, 5, 5, { tolerance: 20, feather: 0 });
  assert.equal(result[3], 0);
  assert.equal(result[center + 3], 255);
});

test('polygon erase and isolate produce complementary alpha masks', () => {
  const pixels = pixelGrid(4, 4, [40, 80, 120, 255]);
  const polygon = [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 1 }];
  const erased = applyPolygonSelectionRgba(pixels, 4, 4, polygon, 'erase');
  const isolated = applyPolygonSelectionRgba(pixels, 4, 4, polygon, 'isolate');
  assert.equal(erased[3], 0);
  assert.equal(erased[((0 * 4 + 3) * 4) + 3], 255);
  assert.equal(isolated[3], 255);
  assert.equal(isolated[((0 * 4 + 3) * 4) + 3], 0);
});

test('prompt parser maps natural editing language to real pixel operations', () => {
  const operations = parseImageEditPrompt('Make it warmer, brighter, more vivid and sharper');
  assert.deepEqual(operations.map((operation) => operation.type), [
    'brightness',
    'saturation',
    'temperature',
    'sharpen',
  ]);
  const result = applyPromptOperationsRgba(new Uint8ClampedArray([50, 60, 70, 255]), 1, 1, operations);
  assert.ok(result[0] > 50);
  assert.equal(result[3], 255);
});

test('unknown non-empty prompt still performs deterministic auto enhancement', () => {
  assert.deepEqual(parseImageEditPrompt('make this photo feel editorial'), [{ type: 'auto-enhance', amount: 1 }]);
});

test('sharpen preserves dimensions and alpha', () => {
  const pixels = pixelGrid(3, 3, [100, 100, 100, 255]);
  pixels.set([180, 180, 180, 255], ((1 * 3 + 1) * 4));
  const result = sharpenRgba(pixels, 3, 3, 0.5);
  assert.equal(result.length, pixels.length);
  assert.equal(result[((1 * 3 + 1) * 4) + 3], 255);
  assert.ok(result[(1 * 3 + 1) * 4] >= 180);
});

test('vector trace returns editable painted SVG paths in all recolor modes', () => {
  const pixels = new Uint8ClampedArray([
    255, 0, 0, 255, 0, 255, 0, 255,
    0, 0, 255, 255, 255, 255, 255, 255,
  ]);
  for (const mode of ['full-color', 'grayscale', 'black-white']) {
    const trace = traceImageToVectorPaths(pixels, 2, 2, { mode, gridWidth: 8, colorCount: 4 });
    assert.ok(trace.vectorPaths.length >= 2);
    assert.ok(trace.vectorPaths.every((path) => path.svgPath.includes('M') && path.paint?.type === 'SOLID'));
    assert.equal(trace.fills[0].type, 'SOLID');
  }
});

test('vector trace honors the requested palette size', () => {
  const pixels = new Uint8ClampedArray(Array.from({ length: 64 }, (_value, index) => [
    (index * 31) % 256,
    (index * 67) % 256,
    (index * 113) % 256,
    255,
  ]).flat());
  const trace = traceImageToVectorPaths(pixels, 8, 8, {
    mode: 'full-color',
    gridWidth: 16,
    colorCount: 5,
  });
  assert.ok(trace.vectorPaths.length > 1);
  assert.ok(trace.vectorPaths.length <= 5);
});

test('selection path normalization maps world lasso points into the image', () => {
  assert.deepEqual(normalizeSelectionPath([
    { x: 10, y: 20 },
    { x: 60, y: 70 },
  ], { x: 10, y: 20, w: 100, h: 100 }), [
    { x: 0, y: 0 },
    { x: 0.5, y: 0.5 },
  ]);
});

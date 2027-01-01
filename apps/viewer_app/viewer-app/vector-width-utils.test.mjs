import assert from 'node:assert/strict';
import test from 'node:test';

import {
  normalizeVectorWidthControls,
  variableWidthOutlineContours,
  variableWidthOutlinePoints,
  vectorPointNormalAt,
  vectorPolygonPathData,
} from './vector-width-utils.js';

test('vector width geometry projects a point and perpendicular normal', () => {
  const geometry = vectorPointNormalAt([{ x: 0, y: 0 }, { x: 100, y: 0 }], false, 0, 0.4);
  assert.deepEqual(geometry, {
    x: 40,
    y: 0,
    tangentX: 1,
    tangentY: 0,
    normalX: 0,
    normalY: 1,
  });
});

test('closed vector width control creates a symmetric persisted outline', () => {
  const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 80 }];
  const contours = variableWidthOutlineContours(points, true, 1, [{ segmentIndex: 0, t: 0.5, width: 20 }]);
  const outline = variableWidthOutlinePoints(points, true, 1, [{ segmentIndex: 0, t: 0.5, width: 20 }]);
  assert.equal(contours.left.length, 4);
  assert.equal(contours.right.length, 4);
  assert.equal(outline.length, 8);
  assert.ok(Math.hypot(
    contours.left[0].x - contours.right[0].x,
    contours.left[0].y - contours.right[0].y,
  ) < 3);
  assert.ok(Math.max(...outline.map((point) => point.y)) > 80);
  assert.ok(Math.min(...outline.map((point) => point.y)) < 0);
  assert.ok(Math.max(...outline.map((point) => point.x)) > 100);
  assert.ok(Math.min(...outline.map((point) => point.x)) < 0);
  assert.ok(Math.hypot(
    contours.left[2].x - contours.right[2].x,
    contours.left[2].y - contours.right[2].y,
  ) > 25);
  assert.match(vectorPolygonPathData(outline), /^M .+ Z$/);
});

test('vector width controls clamp topology and usable values', () => {
  assert.deepEqual(normalizeVectorWidthControls([
    { segmentIndex: 9, t: -1, width: 0 },
  ], 3), [{ segmentIndex: 2, t: 0.001, width: 0.1, side: 1 }]);
  assert.deepEqual(normalizeVectorWidthControls([
    { segmentIndex: 1, t: 0.5, width: 20, side: -1 },
  ], 3), [{ segmentIndex: 1, t: 0.5, width: 20, side: -1 }]);
});

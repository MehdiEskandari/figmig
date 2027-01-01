import assert from 'node:assert/strict';
import test from 'node:test';

import {
  NATIVE_SHAPE_CLICK_SIZE,
  nativeCountableShapeKind,
  nativeCountableShapePatch,
  nativeShapeClickCreationRect,
  nativeStarRatioPatch,
  nativeStarRatioValue,
} from './native-shape-tool-utils.js';

test('click-only Frame, Slice, Rectangle, and Ellipse create a centered 100 by 100 box', () => {
  for (const kind of ['frame', 'slice', 'rectangle', 'ellipse']) {
    assert.deepEqual(nativeShapeClickCreationRect({
      kind,
      anchorX: 769,
      anchorY: -419,
      startClientX: 700,
      startClientY: 500,
      endClientX: 700,
      endClientY: 500,
      dragThreshold: 3,
    }), {
      startX: 719,
      startY: -469,
      endX: 819,
      endY: -369,
      width: NATIVE_SHAPE_CLICK_SIZE,
      height: NATIVE_SHAPE_CLICK_SIZE,
    });
  }
});

test('click-only Section is a drag-only no-op', () => {
  assert.equal(nativeShapeClickCreationRect({
    kind: 'section',
    anchorX: 769,
    anchorY: -419,
    startClientX: 700,
    startClientY: 500,
    endClientX: 700,
    endClientY: 500,
    dragThreshold: 3,
  }), null);
});

test('drag gestures retain their authored geometry', () => {
  assert.equal(nativeShapeClickCreationRect({
    kind: 'rectangle', anchorX: 100, anchorY: 100,
    startClientX: 10, startClientY: 10, endClientX: 13, endClientY: 10,
    dragThreshold: 3,
  }), null);
});

test('incomplete pointer evidence never fabricates click geometry', () => {
  assert.equal(nativeShapeClickCreationRect({
    kind: 'ellipse', anchorX: 100, anchorY: 100,
    startClientX: 10, startClientY: 10, dragThreshold: 3,
  }), null);
});

test('polygon and star Count mutations update every renderer alias through one patch', () => {
  const polygon = nativeCountableShapePatch({ type: 'POLYGON', pointCount: 3 }, 6);
  assert.equal(nativeCountableShapeKind(polygon), 'polygon');
  assert.deepEqual({
    appearanceCount: polygon.appearanceCount,
    count: polygon.count,
    pointCount: polygon.pointCount,
    polygonSides: polygon.polygonSides,
    sides: polygon.sides,
  }, {
    appearanceCount: 6,
    count: 6,
    pointCount: 6,
    polygonSides: 6,
    sides: 6,
  });

  const star = nativeCountableShapePatch({ type: 'STAR', pointCount: 5 }, 8);
  assert.equal(nativeCountableShapeKind(star), 'star');
  assert.equal(star.starPointCount, 8);
  assert.equal(star.pointCount, 8);
  assert.equal(nativeCountableShapePatch({ type: 'RECTANGLE' }, 6), null);
});

test('star Ratio mutations normalize percentage input through every renderer alias', () => {
  const star = nativeStarRatioPatch({ type: 'STAR', innerRatio: 0.382 }, 70);
  assert.equal(nativeStarRatioValue(star), 0.7);
  assert.deepEqual({
    innerRatio: star.innerRatio,
    starInnerRatio: star.starInnerRatio,
    ratio: star.ratio,
  }, {
    innerRatio: 0.7,
    starInnerRatio: 0.7,
    ratio: 0.7,
  });
  assert.equal(nativeStarRatioValue({ type: 'STAR' }), 0.382);
  assert.equal(nativeStarRatioPatch({ type: 'RECTANGLE' }, 70), null);
});

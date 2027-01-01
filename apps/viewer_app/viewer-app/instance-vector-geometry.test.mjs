import assert from 'node:assert/strict';
import test from 'node:test';

import {
  composeInstanceDerivedAffine,
  composeInstanceLocalLayoutAffine,
  instanceAffineBounds,
  instanceDerivedFillReplacesSourceStroke,
  instanceDerivedVectorLocalOffset,
  instanceDerivedVectorLocalTransform,
  instanceDerivedVectorUnscaledBoxSize,
  instanceDerivedVectorViewSize,
  instanceMaterializedStrokeWeight,
} from './instance-vector-geometry.js';

test('derived paths retain their already-resized instance coordinate space', () => {
  const viewSize = instanceDerivedVectorViewSize(
    { localWidth: 9.64, localHeight: 9.64 },
    { width: 8.04, height: 8.04 },
    { width: 8.04, height: 8.04 },
  );

  assert.deepEqual(viewSize, { width: 8.04, height: 8.04 });
});

test('an outer width override scales the derived path instead of changing its viewBox', () => {
  const viewSize = instanceDerivedVectorViewSize(
    { localWidth: 9.64, localHeight: 9.64 },
    { width: 10, height: 10 },
    { width: 8.04, height: 8.04 },
  );

  assert.deepEqual(viewSize, { width: 8.04, height: 8.04 });
});

test('missing derived dimensions preserve the master path coordinate space', () => {
  const viewSize = instanceDerivedVectorViewSize(
    { localWidth: 15, localHeight: 9.64 },
    { width: 12.5, height: 8.04 },
    { vectorPaths: [{ svgPath: 'M 0 0' }] },
  );

  assert.deepEqual(viewSize, { width: 15, height: 9.64 });
});

test('a transformed derived vector without dimensions keeps its decoded fixed-size box', () => {
  const boxSize = instanceDerivedVectorUnscaledBoxSize(
    { localWidth: 24, localHeight: 24 },
    { width: 32.2, height: 34 },
    {
      transform: { m00: 1, m01: 0, m02: 403.857, m10: 0, m11: 1, m12: 299 },
      vectorPaths: [{ svgPath: 'M 0 0 H 24 V 24 H 0 Z' }],
      strokeVectorPaths: [{ svgPath: 'M -3 -3 H 27 V 27 H -3 Z' }],
    },
  );

  assert.deepEqual(boxSize, { width: 24, height: 24 });
});

test('an origin-derived vector without an identity transform keeps its decoded fixed-size box', () => {
  const boxSize = instanceDerivedVectorUnscaledBoxSize(
    { localWidth: 24, localHeight: 24 },
    { width: 32.2, height: 34 },
    {
      vectorPaths: [{ svgPath: 'M 0 0 H 24 V 24 H 0 Z' }],
      strokeVectorPaths: [{ svgPath: 'M -3 -3 H 27 V 27 H -3 Z' }],
    },
  );

  assert.deepEqual(boxSize, { width: 24, height: 24 });
});

test('origin-derived vector placement preserves the master-local offset', () => {
  assert.deepEqual(
    instanceDerivedVectorLocalOffset(
      { x: 610, y: 1866 },
      { x: 610, y: 1866 },
      { vectorPaths: [{ svgPath: 'M 0 0 H 24 V 24 H 0 Z' }] },
    ),
    { x: 0, y: 0 },
  );
  assert.deepEqual(
    instanceDerivedVectorLocalOffset(
      { x: 623, y: 1878 },
      { x: 610, y: 1866 },
      { width: 403, height: 299, vectorPaths: [{ svgPath: 'M 0 0 H 403 V 299 H 0 Z' }] },
    ),
    { x: 13, y: 12 },
  );
  assert.equal(
    instanceDerivedVectorLocalOffset(
      { x: 904.857178, y: 1866 },
      { x: 610, y: 1866 },
      {
        transform: { m00: 1, m01: 0, m02: 403.857178, m10: 0, m11: 1, m12: 0 },
        vectorPaths: [{ svgPath: 'M 0 0 H 24 V 24 H 0 Z' }],
      },
    ),
    null,
  );
});

test('an omitted unchanged transform preserves the master-local rotation', () => {
  assert.deepEqual(
    instanceDerivedVectorLocalTransform(
      {
        x: 3931,
        y: 1093,
        localTransform: {
          m00: 0,
          m01: -1,
          m02: 38.279053,
          m10: 1,
          m11: 0,
          m12: 11,
        },
      },
      { x: 3920, y: 1082 },
      {
        vectorPaths: [{ svgPath: 'M 12.25 2.41 L 24.06 18.05 L 4.61 18.05 Z' }],
      },
    ),
    {
      m00: 0,
      m01: -1,
      m02: 38.279053,
      m10: 1,
      m11: 0,
      m12: 11,
    },
  );
});

test('an explicit derived-vector dimension still owns that box axis', () => {
  const boxSize = instanceDerivedVectorUnscaledBoxSize(
    { localWidth: 24, localHeight: 24 },
    { width: 32.2, height: 34 },
    {
      transform: { m00: 1, m01: 0, m02: 403.857, m10: 0, m11: 1, m12: 299 },
      vectorPaths: [{ svgPath: 'M 0 0 H 24 V 24 H 0 Z' }],
    },
    { hasExplicitWidth: true },
  );

  assert.deepEqual(boxSize, { width: null, height: 24 });
});

test('derived stroke geometry keeps its final decoded stroke weight', () => {
  const strokeWeight = instanceMaterializedStrokeWeight({
    clone: { virtualSymbolRoot: false },
    targetNode: { strokeWeight: 3 },
    overrideEntry: { strokeWeight: 0.69 },
    derivedEntry: {
      strokeWeight: 3,
      strokeVectorPaths: [{ svgPath: 'M -3 -3 L 55 -3 L 55 55 L -3 55 Z' }],
    },
  });

  assert.equal(strokeWeight, 3);
});

test('a materialized instance root keeps the target record stroke weight', () => {
  const strokeWeight = instanceMaterializedStrokeWeight({
    clone: { virtualSymbolRoot: true },
    targetNode: { strokeWeight: 3 },
    overrideEntry: { strokeWeight: 0.69 },
    derivedEntry: null,
  });

  assert.equal(strokeWeight, 3);
});

test('ordinary instance overrides retain precedence without decoded stroke geometry', () => {
  const strokeWeight = instanceMaterializedStrokeWeight({
    clone: { virtualSymbolRoot: false },
    targetNode: { strokeWeight: 3 },
    overrideEntry: { strokeWeight: 0.69 },
    derivedEntry: { strokeWeight: 3 },
  });

  assert.equal(strokeWeight, 0.69);
});

test('derived fill geometry replaces a stroke-only component glyph', () => {
  assert.equal(instanceDerivedFillReplacesSourceStroke({
    source: {
      fills: [],
      strokes: [{ type: 'SOLID', color: 'rgba(0, 0, 0, 1)', opacity: 1 }],
    },
    overrideEntry: {
      fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 1 }],
    },
    derivedEntry: {
      vectorPaths: [{ svgPath: 'M 0 0 L 17.5 0 L 8.75 15 Z' }],
    },
  }), true);
});

test('ordinary fill recoloring does not erase decoded stroke geometry', () => {
  assert.equal(instanceDerivedFillReplacesSourceStroke({
    source: {
      fills: [],
      strokes: [{ type: 'SOLID', color: 'rgba(0, 0, 0, 1)', opacity: 1 }],
    },
    overrideEntry: {
      fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 1 }],
    },
    derivedEntry: {
      vectorPaths: [{ svgPath: 'M 0 0 L 17.5 0 L 8.75 15 Z' }],
      strokeVectorPaths: [{ svgPath: 'M -1 -1 L 18.5 -1 L 8.75 16 Z' }],
    },
  }), false);
});

test('derived reflections compose in the final instance coordinate space', () => {
  const matrix = composeInstanceDerivedAffine(
    { m00: 1, m01: 0, m02: 676, m10: 0, m11: 1, m12: 256 },
    {
      m00: -1,
      m01: 0,
      m02: 164.666656,
      m10: 0,
      m11: -1,
      m12: 164.666656,
    },
  );

  assert.deepEqual(matrix, {
    m00: -1,
    m01: 0,
    m02: 840.666656,
    m10: 0,
    m11: -1,
    m12: 420.666656,
  });
  assert.deepEqual(instanceAffineBounds(matrix, 52, 52), {
    x: 788.666656,
    y: 368.666656,
    width: 52,
    height: 52,
  });
});

test('derived affine composition preserves a rotated parent', () => {
  const matrix = composeInstanceDerivedAffine(
    { m00: 0, m01: -1, m02: 500, m10: 1, m11: 0, m12: 100 },
    { m00: 1, m01: 0, m02: 40, m10: 0, m11: 1, m12: 20 },
  );

  assert.deepEqual(matrix, {
    m00: 0,
    m01: -1,
    m02: 480,
    m10: 1,
    m11: 0,
    m12: 140,
  });
});

test('Auto Layout collapse preserves a resized child scale and its authored row offset', () => {
  const matrix = composeInstanceLocalLayoutAffine(
    { m00: 1, m01: 0, m02: 1020.5, m10: 0, m11: 1, m12: 1806 },
    { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 44 },
    {
      placementScaleX: 1,
      placementScaleY: 1,
      contentScaleX: 1,
      contentScaleY: 1,
    },
  );

  assert.deepEqual(matrix, {
    m00: 1,
    m01: 0,
    m02: 1020.5,
    m10: 0,
    m11: 1,
    m12: 1850,
  });
  assert.deepEqual(instanceAffineBounds(matrix, 244, 44), {
    x: 1020.5,
    y: 1850,
    width: 244,
    height: 44,
  });
});

test('nested playback layout snapshots discard the stale outer-scale offset before expanding descendants', () => {
  const buttonMatrix = composeInstanceLocalLayoutAffine(
    { m00: 1, m01: 0, m02: 6108, m10: 0, m11: 1, m12: 4160 },
    { m00: 1, m01: 0, m02: 101, m10: 0, m11: 1, m12: 123 },
    {
      placementScaleX: 1,
      placementScaleY: 1,
      contentScaleX: 1,
      contentScaleY: 1,
    },
  );
  const textMatrix = composeInstanceLocalLayoutAffine(
    buttonMatrix,
    { m00: 1, m01: 0, m02: 12, m10: 0, m11: 1, m12: 12 },
    {
      placementScaleX: 1,
      placementScaleY: 1,
      contentScaleX: 1,
      contentScaleY: 1,
    },
  );

  assert.deepEqual(buttonMatrix, {
    m00: 1,
    m01: 0,
    m02: 6209,
    m10: 0,
    m11: 1,
    m12: 4283,
  });
  assert.deepEqual(textMatrix, {
    m00: 1,
    m01: 0,
    m02: 6221,
    m10: 0,
    m11: 1,
    m12: 4295,
  });
});

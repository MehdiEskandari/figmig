import assert from 'node:assert/strict';
import test from 'node:test';

import { createSceneDocumentTransformUtils } from './scene-document-transform-utils.js';

function roundMetric(value) {
  return Number.isFinite(value) ? Number(value.toFixed(3)) : value;
}

function createTestUtils() {
  const vectorPathBoundsCache = new Map();
  return createSceneDocumentTransformUtils({
    hasVectorData(node) {
      return !!(node?.vectorPaths?.length);
    },
    nodeHasVisibleFill(node) {
      return (node?.fills || []).length > 0;
    },
    vectorPathTokens(pathData) {
      return String(pathData || '').match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [];
    },
    vectorPathBoundsCache,
    roundMetric,
    normalizedCornerRadiiForSize(width, height, radii = {}) {
      return {
        topLeft: Math.max(radii.topLeft || 0, 0),
        topRight: Math.max(radii.topRight || 0, 0),
        bottomRight: Math.max(radii.bottomRight || 0, 0),
        bottomLeft: Math.max(radii.bottomLeft || 0, 0),
      };
    },
    escapeHtml: (value) => String(value),
  });
}

test('sceneDocumentNodeUsesDecodedLocalSize tracks rotation-compatible dimensions', () => {
  const {
    sceneDocumentNodeUsesDecodedLocalSize,
    sceneDocumentNodeLocalWidth,
    sceneDocumentNodeLocalHeight,
  } = createTestUtils();

  const node = {
    rotation: 90,
    localWidth: 100,
    localHeight: 50,
    width: 50,
    height: 100,
    fills: [{ type: 'IMAGE' }],
    vectorPaths: [{ svgPath: 'M 0 0 L 10 0 L 10 10 L 0 10 Z' }],
  };

  assert.equal(sceneDocumentNodeUsesDecodedLocalSize(node), true);
  assert.equal(sceneDocumentNodeLocalWidth(node), 100);
  assert.equal(sceneDocumentNodeLocalHeight(node), 50);
});

test('video fills retain decoded local dimensions through rotated and affine placement', () => {
  const {
    sceneDocumentNodeUsesDecodedLocalSize,
    sceneDocumentNodeLocalWidth,
    sceneDocumentNodeLocalHeight,
  } = createTestUtils();
  const rotatedVideo = {
    rotation: 90,
    localWidth: 960,
    localHeight: 506,
    width: 506,
    height: 960,
    fills: [{ type: 'VIDEO' }],
  };
  assert.equal(sceneDocumentNodeUsesDecodedLocalSize(rotatedVideo), true);
  assert.equal(sceneDocumentNodeLocalWidth(rotatedVideo), 960);
  assert.equal(sceneDocumentNodeLocalHeight(rotatedVideo), 506);

  const affineVideo = {
    affineTransformOwned: true,
    absoluteTransform: { m00: 0.8, m01: -0.3, m02: 40, m10: 0.3, m11: 0.8, m12: 60 },
    localWidth: 640,
    localHeight: 360,
    fills: [{ type: 'VIDEO' }],
  };
  assert.equal(sceneDocumentNodeUsesDecodedLocalSize(affineVideo), true);
  assert.equal(sceneDocumentNodeLocalWidth(affineVideo), 640);
  assert.equal(sceneDocumentNodeLocalHeight(affineVideo), 360);
});

test('sceneDocumentNodeRenderOrigin uses default origin when no decoded local size', () => {
  const { sceneDocumentNodeRenderOrigin } = createTestUtils();
  const node = { x: 12, y: 18, rotation: 0, width: 40, height: 20 };
  assert.deepEqual(sceneDocumentNodeRenderOrigin(node), { x: 12, y: 18 });
});

test('rotated decoded text keeps its visible-box origin and exposes its full affine transform', () => {
  const {
    sceneDocumentNodeRenderOrigin,
    sceneDocumentNodeDecodedTextAffineTransform,
  } = createTestUtils();
  const brailleLabel = {
    type: 'TEXT',
    x: 1888,
    y: 6510,
    width: 41,
    height: 34,
    localWidth: 41,
    localHeight: 34,
    rotation: 90,
    absoluteTransform: {
      m00: 0,
      m01: -1,
      m02: 1929,
      m10: 1,
      m11: 0,
      m12: 6510,
    },
  };

  const renderOrigin = sceneDocumentNodeRenderOrigin(brailleLabel);
  assert.deepEqual(renderOrigin, { x: 1888, y: 6510 });
  assert.deepEqual(
    sceneDocumentNodeDecodedTextAffineTransform(brailleLabel),
    brailleLabel.absoluteTransform,
  );
  assert.deepEqual(
    sceneDocumentNodeDecodedTextAffineTransform({
      ...brailleLabel,
      rotation: 45,
    }),
    null,
  );
});

test('rotated degenerate lines pivot from their authored origin', () => {
  const { sceneDocumentNodeRotationCenter } = createTestUtils();
  assert.deepEqual(
    sceneDocumentNodeRotationCenter(
      { x: 9839, y: 3264, width: 0, height: 97, rotation: 90 },
      { x: 9839, y: 3264 },
      1,
      97,
    ),
    { x: 9839, y: 3264 },
  );
  assert.deepEqual(
    sceneDocumentNodeRotationCenter(
      { x: 9839, y: 3472, width: 0, height: 65, rotation: -90 },
      { x: 9839, y: 3472 },
      1,
      65,
    ),
    { x: 9871.5, y: 3504.5 },
  );
});

test('sceneDocumentCssTransformForNode includes flip and rotation', () => {
  const { sceneDocumentCssTransformForNode } = createTestUtils();
  assert.equal(
    sceneDocumentCssTransformForNode({ rotation: 45, flipHorizontal: true, flipVertical: true }, 10, 20),
    'transform:rotate(-45deg) scale(-1, -1);',
  );
  assert.equal(
    sceneDocumentCssTransformForNode(
      { flipVertical: true },
      10,
      20,
      { compensateFlip: true },
    ),
    'transform:translate(0px, 20px) scale(1, -1);',
  );
  assert.equal(
    sceneDocumentCssTransformForNode(
      { rotation: 45, flipHorizontal: true, flipVertical: true },
      10,
      20,
      { compensateFlip: true },
    ),
    'transform:rotate(-45deg) translate(10px, 20px) scale(-1, -1);',
  );
});

test('CSS flip compensation remaps world clip sides into pre-transform local sides', () => {
  const {
    sceneDocumentCssFlipInsets,
    sceneDocumentCssFlipCornerRadii,
  } = createTestUtils();
  const sides = { top: 1, right: 2, bottom: 3, left: 4 };

  assert.deepEqual(
    sceneDocumentCssFlipInsets({ flipVertical: true }, sides),
    { top: 3, right: 2, bottom: 1, left: 4 },
  );
  assert.deepEqual(
    sceneDocumentCssFlipInsets({ flipHorizontal: true, flipVertical: true }, sides),
    { top: 3, right: 4, bottom: 1, left: 2 },
  );
  assert.deepEqual(
    sceneDocumentCssFlipCornerRadii(
      { flipHorizontal: true, flipVertical: true },
      { topLeft: 1, topRight: 2, bottomRight: 3, bottomLeft: 4 },
    ),
    { topLeft: 3, topRight: 4, bottomRight: 1, bottomLeft: 2 },
  );
});

test('sceneDocumentBackdropBorderRadiusCss normalizes ellipse and rect radius inputs', () => {
  const { sceneDocumentBackdropBorderRadiusCss } = createTestUtils();
  assert.equal(sceneDocumentBackdropBorderRadiusCss('ellipse', 10, 20, 8), '50%');
  assert.equal(
    sceneDocumentBackdropBorderRadiusCss('rect', 10, 20, { topLeft: 1, topRight: 2, bottomRight: 3, bottomLeft: 4 }),
    '1px 2px 3px 4px',
  );
});

test('sceneDocumentBackgroundBlurMarkup is empty when no effects present', () => {
  const { sceneDocumentBackgroundBlurMarkup } = createTestUtils();
  const markup = sceneDocumentBackgroundBlurMarkup({ effects: [] }, 'rect', 10, 20, 0);
  assert.equal(markup, '');
});

test('sceneDocumentBackgroundBlurMarkup converts decoded radius to CSS Gaussian sigma', () => {
  const { sceneDocumentBackgroundBlurMarkup } = createTestUtils();
  const markup = sceneDocumentBackgroundBlurMarkup({
    effects: [{ type: 'BACKGROUND_BLUR', radius: 80, visible: true }],
  }, 'ellipse', 50, 50, 100);

  assert.match(markup, /border-radius:50%/);
  assert.match(markup, /backdrop-filter:blur\(20px\)/);
  assert.match(markup, /-webkit-backdrop-filter:blur\(20px\)/);
});

test('foreground blur aliases to layer blur and reserves unclipped effect bounds', () => {
  const { visibleLayerBlurEffects, layerBlurEffectOutsets } = createTestUtils();
  const node = {
    effects: [
      { type: 'BACKGROUND_BLUR', radius: 4, visible: true },
      { type: 'FOREGROUND_BLUR', radius: 32, visible: true },
      { type: 'LAYER_BLUR', radius: 12, visible: false },
    ],
  };

  assert.deepEqual(visibleLayerBlurEffects(node), [node.effects[1]]);
  assert.deepEqual(layerBlurEffectOutsets(node), {
    top: 64,
    right: 64,
    bottom: 64,
    left: 64,
  });
});

test('combinedOutsets and strokeAlignmentOutsets expand values by alignment', () => {
  const { combinedOutsets, strokeAlignmentOutsets } = createTestUtils();
  assert.deepEqual(
    combinedOutsets(
      { top: 1, right: 2, bottom: 3, left: 4 },
      { top: 0.5, right: 0, bottom: 8, left: -1 },
    ),
    { top: 1, right: 2, bottom: 8, left: 4 },
  );
  assert.deepEqual(strokeAlignmentOutsets({ strokeAlign: 'INSIDE' }, { top: 8, right: 10, bottom: 12, left: 14 }), {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  });
  assert.deepEqual(strokeAlignmentOutsets({ strokeAlign: 'OUTSIDE' }, { top: 8, right: 10, bottom: 12, left: 14 }), {
    top: 8,
    right: 10,
    bottom: 12,
    left: 14,
  });
  assert.deepEqual(strokeAlignmentOutsets({ strokeAlign: 'CENTER' }, { top: 8, right: 10, bottom: 12, left: 14 }), {
    top: 4,
    right: 5,
    bottom: 6,
    left: 7,
  });
});

test('decoded outside stroke contours exclude the vector interior', () => {
  const { decodedOutsideStrokeNeedsInteriorMask } = createTestUtils();
  const node = {
    strokeAlign: 'OUTSIDE',
    vectorPaths: [{ svgPath: 'M 0 0 H 100 V 100 H 0 Z' }],
    strokeVectorPaths: [{ svgPath: 'M -3 -3 H 103 V 103 H -3 Z' }],
  };

  assert.equal(decodedOutsideStrokeNeedsInteriorMask(node), true);
  assert.equal(
    decodedOutsideStrokeNeedsInteriorMask({ ...node, strokeAlign: 'CENTER' }),
    false,
  );
  assert.equal(
    decodedOutsideStrokeNeedsInteriorMask({ ...node, vectorPaths: [] }),
    false,
  );
});

test('vector path bounds helpers and stroke inflation share path tokenization', () => {
  const {
    svgPathsApproxBounds,
    strokeVectorPathsAreInflated,
  } = createTestUtils();

  const paths = [
    { svgPath: 'M 0 0 L 10 0 L 10 20 L 0 20 Z' },
    { svgPath: 'M 20 30 L 30 30 L 30 40 L 20 40 Z' },
  ];
  const bounds = svgPathsApproxBounds(paths);
  assert.deepEqual(bounds, { x: 0, y: 0, width: 30, height: 40 });

  const streamingBounds = svgPathsApproxBounds([
    { svgPath: 'M -1e1 2 L 3.5 -4 C 8 9 12 -6 15 5 Q -100 -100 100 100 Z' },
  ]);
  assert.deepEqual(streamingBounds, { x: -10, y: -6, width: 25, height: 15 });

  const inflated = strokeVectorPathsAreInflated(
    {
      fills: [{ type: 'SOLID' }],
      vectorPaths: [{ svgPath: 'M 0 0 L 10 0 L 10 10 L 0 10 Z' }],
      strokeVectorPaths: [{ svgPath: 'M -4 0 L 14 0 L 14 10 L -4 10 Z' }],
      strokeAlign: 'INSIDE',
      strokeWeight: 2,
    },
    [{ svgPath: 'M -4 0 L 14 0 L 14 10 L -4 10 Z' }],
  );
  assert.equal(inflated, true);

  const hiddenFillInflated = strokeVectorPathsAreInflated(
    {
      fills: [],
      vectorPaths: [{ svgPath: 'M 0 0 L 624 0 L 624 421 L 0 421 Z' }],
      strokeVectorPaths: [{ svgPath: 'M -3 -3 L 627 -3 L 627 424 L -3 424 Z' }],
      strokeAlign: 'INSIDE',
      strokeWeight: 3,
    },
    [{ svgPath: 'M -3 -3 L 627 -3 L 627 424 L -3 424 Z' }],
  );
  assert.equal(hiddenFillInflated, true);

  const openStrokeGeometry = strokeVectorPathsAreInflated(
    {
      fills: [],
      vectorPaths: [{ svgPath: 'M 0 0 L 624 421' }],
      strokeVectorPaths: [{ svgPath: 'M -3 -3 L 627 424' }],
      strokeAlign: 'INSIDE',
      strokeWeight: 3,
    },
    [{ svgPath: 'M -3 -3 L 627 424' }],
  );
  assert.equal(openStrokeGeometry, false);
});

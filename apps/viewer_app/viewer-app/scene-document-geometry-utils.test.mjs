import assert from 'node:assert/strict';
import test from 'node:test';

import { createSceneDocumentGeometryUtils } from './scene-document-geometry-utils.js';

function sceneGraphNodeById() {
  const nodes = new Map([
    ['root', { id: 'root', flipVertical: true, x: 100, y: 50 }],
    ['mid', { id: 'mid', parentId: 'root', flipHorizontal: true, x: 200, y: 150 }],
    ['leaf', { id: 'leaf', parentId: 'mid', rotation: 0, x: 10, y: 20 }],
  ]);
  return {
    get: (id) => nodes.get(id) || null,
  };
}

function simpleRoundMetric(value) {
  return Number.isFinite(value) ? Number(value.toFixed(3)) : value;
}

function sceneDocumentNodeCenter(node) {
  if (!node) {
    return null;
  }
  return { x: node.x || 0, y: node.y || 0 };
}

function sceneDocumentNodeRenderOrigin(node) {
  return { x: node?.x || 0, y: node?.y || 0 };
}

function sceneDocumentVisualRotation(rotation) {
  return -(Number(rotation) || 0);
}

function roundedRectPathData() {
  return 'M0 0';
}

function normalizedCornerRadiiForSize() {
  return { topLeft: 1, topRight: 2, bottomRight: 3, bottomLeft: 4 };
}

function figmaCornerRadiiValues() {
  return { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };
}

function clipRectFromNode(node) {
  if (!node) {
    return null;
  }
  return { x: node.x || 0, y: node.y || 0, width: 100, height: 80 };
}

function visibleRectForNode(node) {
  if (!node) {
    return null;
  }
  return { x: (node.x || 0) + 10, y: (node.y || 0) + 12, width: 50, height: 20 };
}

function effectiveClipRects(node) {
  if (node?.id === 'leaf') {
    return [{ shapeKind: 'rect', x: 10, y: 20, width: 30, height: 40, cornerRadii: { topLeft: 0, topRight: 1, bottomRight: 0, bottomLeft: 1 } }];
  }
  return [];
}

function intersectRects(left, right) {
  const x = Math.max(left.x || 0, right.x || 0);
  const y = Math.max(left.y || 0, right.y || 0);
  const rightX = Math.min((left.x || 0) + (left.width || 0), (right.x || 0) + (right.width || 0));
  const rightY = Math.min((left.y || 0) + (left.height || 0), (right.y || 0) + (right.height || 0));
  return { x, y, width: Math.max(rightX - x, 0), height: Math.max(rightY - y, 0) };
}

function sceneOffsetX(value) {
  return value;
}

function sceneOffsetY(value) {
  return value;
}

function escapeHtml(value) {
  return String(value);
}

function svgFillRule(rule) {
  return rule || 'nonzero';
}

function visibleBackgroundBlurEffects() {
  return [];
}

function createUtils(overrides = {}) {
  return createSceneDocumentGeometryUtils({
    nodeById: sceneGraphNodeById(),
    sceneDocumentNodeCenter,
    sceneDocumentVisualRotation,
    sceneDocumentNodeRenderOrigin,
    roundMetric: simpleRoundMetric,
    sceneOffsetX,
    sceneOffsetY,
    clipRectFromNode,
    visibleRectForNode,
    effectiveClipRects,
    intersectRects,
    normalizedCornerRadiiForSize,
    figmaCornerRadiiValues,
    roundedRectPathData,
    escapeHtml,
    svgFillRule,
    visibleBackgroundBlurEffects,
    ...overrides,
  });
}

test('sceneDocumentTransformedAncestorChain keeps root-first transform order', () => {
  const { sceneDocumentTransformedAncestorChain } = createUtils();
  const chain = sceneDocumentTransformedAncestorChain({ id: 'leaf', parentId: 'mid' });
  assert.equal(chain.length, 2);
  assert.equal(chain[0].node.id, 'root');
  assert.equal(chain[1].node.id, 'mid');
});

test('decoded absolute placement prevents a second ancestor transform', () => {
  const { sceneDocumentInheritedWorldRect, sceneDocumentTransformedAncestorChain } = createUtils({
    nodeById: {
      get: (id) => id === 'rotated-parent'
        ? { id, rotation: 90, x: 100, y: 100 }
        : null,
    },
  });
  const child = {
    id: 'flattened-child',
    parentId: 'rotated-parent',
    x: 891,
    y: 354.526,
    width: 73,
    height: 1,
    rotation: 0,
    absoluteTransform: {
      m00: 1,
      m01: 0,
      m02: 891,
      m10: 0,
      m11: 1,
      m12: 354.526,
    },
  };
  const rect = { x: 891, y: 343.336, width: 74.65, height: 22.38 };
  assert.deepEqual(sceneDocumentTransformedAncestorChain(child), []);
  assert.deepEqual(sceneDocumentInheritedWorldRect(child, rect), rect);
});

test('plain scene-graph bounds preserve clip-rect coercion without shape metadata', () => {
  const { sceneDocumentPlainWorldBounds } = createUtils();
  assert.deepEqual(
    sceneDocumentPlainWorldBounds({ x: 10.1236, y: -2.3456, width: 40.5555, height: 20.4444 }),
    { x: 10.124, y: -2.346, width: 40.556, height: 20.444 },
  );
  assert.deepEqual(
    sceneDocumentPlainWorldBounds({ x: 0, y: 0, width: -4, height: 8 }),
    { x: 0, y: 0, width: 0.01, height: 8 },
  );
  assert.equal(sceneDocumentPlainWorldBounds({ width: 0, height: 8 }), null);
  assert.equal(sceneDocumentPlainWorldBounds({ width: 8, height: 0 }), null);
});

test('applySceneDocumentAncestorTransformToPoint flips and rotates when configured', () => {
  const { applySceneDocumentAncestorTransformToPoint } = createUtils();
  const point = applySceneDocumentAncestorTransformToPoint({ x: 1, y: 2 }, { id: 'leaf', parentId: 'mid' });
  // mid and root both have flips, giving deterministic output in fixture coordinates.
  assert.equal(point.x, 399);
  assert.equal(point.y, 98);
});

test('sceneDocumentLocalClipRect respects visibleRect and fullRect', () => {
  const { sceneDocumentLocalClipRect } = createUtils();
  const clipRect = sceneDocumentLocalClipRect({ id: 'leaf', parentId: 'mid', x: 10, y: 20 });
  assert.deepEqual(clipRect, { x: 10, y: 12, width: 50, height: 20 });
});

test('an unclipped affine node must not reuse its projected world bounds as a local SVG clip', () => {
  // Captured after the native multi-selection Width scrub. The 717px path
  // projected to a 699.33px AABB, which incorrectly cut off its right edge.
  const projected = { x: 232.73, y: 95.93, width: 699.33, height: 371.34 };
  const { sceneDocumentLocalClipRect } = createUtils({
    clipRectFromNode: () => projected,
    visibleRectForNode: () => projected,
    effectiveClipRects: () => [],
  });
  const node = {
    id: 'resized', width: 717, height: 100, localWidth: 717, localHeight: 100,
    affineTransformOwned: true,
    absoluteTransform: { m00: 0.921049, m01: 0.389445, m02: 232.726073, m10: -0.389445, m11: 0.921049, m12: 375.164649 },
  };
  assert.equal(sceneDocumentLocalClipRect(node), null);
  // A malformed matrix still uses the existing fallback geometry contract.
  assert.deepEqual(sceneDocumentLocalClipRect({ ...node, absoluteTransform: null }), {
    x: 0, y: 0, width: projected.width, height: projected.height,
  });
});

test('sceneDocumentProjectedWorldRect includes the node own rotation', () => {
  const { sceneDocumentProjectedWorldRect } = createUtils({
    nodeById: new Map(),
    sceneDocumentNodeCenter: (node) => ({
      x: node.x + node.width / 2,
      y: node.y + node.height / 2,
    }),
  });
  const node = { x: 10, y: 20, width: 100, height: 50, rotation: 90 };
  assert.deepEqual(
    sceneDocumentProjectedWorldRect(node, { x: 10, y: 20, width: 100, height: 50 }),
    { x: 35, y: -5, width: 50, height: 100 },
  );
});

test('sceneDocumentProjectedWorldPoints preserves the rotated carrier corners', () => {
  const { sceneDocumentProjectedWorldPoints } = createUtils({
    sceneDocumentNodeCenter: () => ({ x: 20, y: 10 }),
  });
  assert.deepEqual(
    sceneDocumentProjectedWorldPoints(
      { id: 'rotated', rotation: 90 },
      { x: 0, y: 0, width: 40, height: 20 },
    ),
    [
      { x: 10, y: 30 },
      { x: 10, y: -10 },
      { x: 30, y: -10 },
      { x: 30, y: 30 },
    ],
  );
});

test('sceneDocumentProjectedWorldPoints can stop before ancestor transforms for parent-space bounds', () => {
  const { sceneDocumentProjectedWorldPoints } = createUtils();
  const rect = { x: 10, y: 20, width: 30, height: 40 };
  assert.deepEqual(
    sceneDocumentProjectedWorldPoints(
      { id: 'leaf', parentId: 'mid', rotation: 0 },
      rect,
      { applyAncestorTransform: false },
    ),
    [
      { x: 10, y: 20 },
      { x: 40, y: 20 },
      { x: 40, y: 60 },
      { x: 10, y: 60 },
    ],
  );
  assert.notDeepEqual(
    sceneDocumentProjectedWorldPoints({ id: 'leaf', parentId: 'mid', rotation: 0 }, rect),
    sceneDocumentProjectedWorldPoints(
      { id: 'leaf', parentId: 'mid', rotation: 0 },
      rect,
      { applyAncestorTransform: false },
    ),
  );
});

test('sceneDocumentProjectedWorldRect can preserve bounds that already own rotation', () => {
  const { sceneDocumentProjectedWorldRect } = createUtils({ nodeById: new Map() });
  const rect = { x: 4, y: 8, width: 30, height: 2 };
  assert.deepEqual(
    sceneDocumentProjectedWorldRect({ x: 4, y: 8, rotation: 35 }, rect, { applyOwnTransform: false }),
    rect,
  );
});

test('sceneDocumentAffineRectWorldBounds projects the Frame-interactions play polygon exactly once', () => {
  const { sceneDocumentAffineRectWorldBounds } = createUtils({ nodeById: new Map() });
  assert.deepEqual(
    sceneDocumentAffineRectWorldBounds(
      {
        m00: 0,
        m01: -1,
        m02: 3467,
        m10: 1,
        m11: 0,
        m12: 173,
      },
      { x: 0, y: 0, width: 134.42, height: 134.42 },
    ),
    { x: 3332.58, y: 173, width: 134.42, height: 134.42 },
  );
});

test('sceneDocumentClipPathMarkup can emit rounded rect clips', () => {
  const { sceneDocumentClipPathMarkup } = createUtils();
  const clipShape = {
    shapeKind: 'rect',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    cornerRadii: { topLeft: 1, topRight: 1, bottomRight: 1, bottomLeft: 1 },
  };
  const markup = sceneDocumentClipPathMarkup('clip-id', clipShape);
  assert.equal(markup.includes('clip-id'), true);
  assert.equal(markup.includes('path d="M0 0"'), true);
});

test('sceneDocumentAncestorClipShape prefers the nearest nested rounded clip', () => {
  const { sceneDocumentAncestorClipShape } = createUtils({
    effectiveClipRects: () => [
      {
        shapeKind: 'rect',
        x: 100,
        y: 100,
        width: 805,
        height: 545,
        cornerRadii: { topLeft: 28, topRight: 28, bottomRight: 28, bottomLeft: 28 },
      },
      {
        shapeKind: 'rect',
        x: 118,
        y: 118,
        width: 571,
        height: 359,
        cornerRadii: { topLeft: 18, topRight: 18, bottomRight: 18, bottomLeft: 18 },
      },
    ],
  });

  assert.deepEqual(
    sceneDocumentAncestorClipShape({ id: 'nested-video', x: 118, y: 118 }),
    {
      shapeKind: 'rect',
      x: 0,
      y: 0,
      width: 571,
      height: 359,
      cornerRadii: { topLeft: 18, topRight: 18, bottomRight: 18, bottomLeft: 18 },
      pathData: '',
      pathWindingRule: 'NONZERO',
      pathMatrix: null,
    },
  );
});

test('sceneDocumentShapeMarkupAt generates ellipse markup', () => {
  const { sceneDocumentShapeMarkupAt } = createUtils();
  const markup = sceneDocumentShapeMarkupAt('ellipse', 0, 0, 10, 20, 0, ' fill="red"');
  assert.equal(markup.includes('<ellipse'), true);
  assert.equal(markup.includes('fill="red"'), true);
});

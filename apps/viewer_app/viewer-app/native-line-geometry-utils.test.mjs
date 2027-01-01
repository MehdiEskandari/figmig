import assert from 'node:assert/strict';
import test from 'node:test';

import {
  flipNativeLineRecord,
  isFigmaNativeLineNode,
  nativeLineConstrainedEndpoint,
  nativeLineCreationParentId,
  nativeLineDraftEndpoints,
  nativeLineGeometryFromEndpoints,
  nativeLineLocalMetrics,
  nativeLinePointHit,
  rotateNativeLineRecord,
  nativeLineWorldBounds,
  nativeLineWorldEndpoints,
} from './native-line-geometry-utils.js';

test('line creation promotes through nested Auto Layout containers', () => {
  const nodes = new Map([
    ['cover', { id: 'cover', parentId: 'page', layoutMode: 'NONE' }],
    ['benefits', { id: 'benefits', parentId: 'cover', layoutMode: 'VERTICAL' }],
    ['row', { id: 'row', parentId: 'benefits', layoutMode: 'HORIZONTAL' }],
    ['plain-frame', { id: 'plain-frame', parentId: 'cover', layoutMode: 'NONE' }],
  ]);
  const options = {
    pageId: 'page',
    nodeById: nodes,
    isAutoLayout: (node) => node.layoutMode === 'HORIZONTAL' || node.layoutMode === 'VERTICAL',
  };

  assert.equal(nativeLineCreationParentId('row', options), 'cover');
  assert.equal(nativeLineCreationParentId('plain-frame', options), 'plain-frame');
  assert.equal(nativeLineCreationParentId('page', options), 'page');
});

test('Shift projects the raw gesture onto the nearest 45-degree direction', () => {
  const endpoint = nativeLineConstrainedEndpoint(0, 0, 150, 80);
  const geometry = nativeLineGeometryFromEndpoints(0, 0, endpoint.x, endpoint.y);

  assert.deepEqual(endpoint, { x: 115, y: 115 });
  assert.equal(geometry.width, 162.63456);
  assert.equal(geometry.rotation, -45);
});

test('Alt mirrors the resolved line around its pointer-down anchor', () => {
  assert.deepEqual(nativeLineDraftEndpoints(769, -425, 919, -345, { fromCenter: true }), {
    start: { x: 619, y: -505 },
    end: { x: 919, y: -345 },
  });
  assert.deepEqual(nativeLineDraftEndpoints(0, 0, 150, 80, { keepAspect: true, fromCenter: true }), {
    start: { x: -115, y: -115 },
    end: { x: 115, y: 115 },
  });
});

test('diagonal gesture becomes start position, length, zero height, and signed rotation', () => {
  const geometry = nativeLineGeometryFromEndpoints(554, 46, 758.2, 154.9);

  assert.equal(geometry.x, 554);
  assert.equal(geometry.y, 46);
  assert.equal(geometry.height, 0);
  assert.ok(Math.abs(geometry.width - 231.423529) < 0.001);
  assert.ok(Math.abs(geometry.rotation - -28.071031) < 0.001);
  assert.deepEqual(
    [geometry.localStartX, geometry.localStartY, geometry.localEndX, geometry.localEndY],
    [0, 0, geometry.width, 0],
  );
});

test('native line endpoints round-trip through Figma rotation semantics', () => {
  const geometry = nativeLineGeometryFromEndpoints(10, 20, -30, 50);
  const node = { type: 'LINE', nativeToolKind: 'line', ...geometry };
  const endpoints = nativeLineWorldEndpoints(node);

  assert.deepEqual(endpoints.start, { x: 10, y: 20 });
  assert.ok(Math.abs(endpoints.end.x - -30) < 0.001);
  assert.ok(Math.abs(endpoints.end.y - 50) < 0.001);
  assert.deepEqual(nativeLineLocalMetrics(node), { x1: 0, y1: 0, x2: geometry.width, y2: 0 });
});

test('native line quarter turns preserve the segment center and use Figma signed rotation', () => {
  const source = {
    type: 'LINE',
    nativeToolKind: 'line',
    ...nativeLineGeometryFromEndpoints(0, 0, 150, 50),
  };
  const rotated = rotateNativeLineRecord(source, source.rotation - 90);
  const endpoints = nativeLineWorldEndpoints(rotated);

  assert.ok(Math.abs(rotated.x - 100) < 0.001);
  assert.ok(Math.abs(rotated.y - -50) < 0.001);
  assert.ok(Math.abs(rotated.rotation - -108.434949) < 0.001);
  assert.ok(Math.abs((endpoints.start.x + endpoints.end.x) * 0.5 - 75) < 0.001);
  assert.ok(Math.abs((endpoints.start.y + endpoints.end.y) * 0.5 - 25) < 0.001);
});

test('native line world-axis flips preserve bounds and expose Figma rotation values', () => {
  const source = {
    type: 'LINE',
    nativeToolKind: 'line',
    ...nativeLineGeometryFromEndpoints(0, 0, 150, 50),
  };
  const horizontal = flipNativeLineRecord(source, 'horizontal');
  const vertical = flipNativeLineRecord(source, 'vertical');

  assert.deepEqual(
    { x: horizontal.x, y: horizontal.y, rotation: horizontal.rotation },
    { x: 150, y: 0, rotation: -161.565051 },
  );
  assert.deepEqual(
    { x: vertical.x, y: vertical.y, rotation: vertical.rotation },
    { x: 0, y: 50, rotation: 18.434949 },
  );
  const restored = flipNativeLineRecord(horizontal, 'horizontal');
  assert.ok(Math.abs(restored.x - source.x) < 0.001);
  assert.ok(Math.abs(restored.y - source.y) < 0.001);
  assert.ok(Math.abs(restored.rotation - source.rotation) < 0.001);
  assert.equal(restored.flipHorizontal, false);
  assert.equal(restored.flipVertical, false);
});

test('native arrows use the same zero-height geometry and world endpoint pipeline', () => {
  const geometry = nativeLineGeometryFromEndpoints(950, 590, 1130, 650);
  const node = { type: 'LINE', nativeToolKind: 'arrow', ...geometry };

  assert.equal(isFigmaNativeLineNode(node), true);
  assert.equal(geometry.height, 0);
  assert.ok(Math.abs(geometry.width - 189.73666) < 0.001);
  assert.ok(Math.abs(geometry.rotation - -18.434949) < 0.001);
  assert.deepEqual(nativeLineLocalMetrics(node), { x1: 0, y1: 0, x2: geometry.width, y2: 0 });
  const endpoints = nativeLineWorldEndpoints(node);
  assert.deepEqual(endpoints.start, { x: 950, y: 590 });
  assert.ok(Math.abs(endpoints.end.x - 1130) < 0.001);
  assert.ok(Math.abs(endpoints.end.y - 650) < 0.001);
});

test('imported LINE records without native tool metadata retain the native edit pipeline', () => {
  const imported = {
    type: 'LINE',
    x: 1843,
    y: 679,
    width: 170,
    height: 0,
    rotation: 0,
  };

  assert.equal(isFigmaNativeLineNode(imported), true);
  assert.deepEqual(nativeLineLocalMetrics(imported), { x1: 0, y1: 0, x2: 170, y2: 0 });
  assert.deepEqual(nativeLineWorldEndpoints(imported), {
    start: { x: 1843, y: 679 },
    end: { x: 2013, y: 679 },
  });
  assert.equal(isFigmaNativeLineNode({ ...imported, nativeToolKind: 'rectangle' }), false);
});

test('inspector height moves a native arrow local endpoint without changing its rotation', () => {
  const node = {
    type: 'LINE',
    nativeToolKind: 'arrow',
    x: 950,
    y: 590,
    width: 189.73666,
    height: 10,
    rotation: -18.434949,
  };
  const radians = -node.rotation * Math.PI / 180;
  const endpoints = nativeLineWorldEndpoints(node);

  assert.deepEqual(nativeLineLocalMetrics(node), { x1: 0, y1: 0, x2: node.width, y2: 10 });
  assert.deepEqual(endpoints.start, { x: 950, y: 590 });
  assert.ok(Math.abs(endpoints.end.x - (950 + (Math.cos(radians) * node.width) - (Math.sin(radians) * 10))) < 0.001);
  assert.ok(Math.abs(endpoints.end.y - (590 + (Math.sin(radians) * node.width) + (Math.cos(radians) * 10))) < 0.001);
});

test('native line bounds and hit testing follow the segment rather than its full AABB', () => {
  const node = {
    type: 'LINE',
    nativeToolKind: 'line',
    ...nativeLineGeometryFromEndpoints(10, 20, 110, 70),
  };
  const bounds = nativeLineWorldBounds(node, 2);

  assert.deepEqual(bounds, { x: 9, y: 19, width: 102, height: 52 });
  assert.equal(nativeLinePointHit(node, 60, 45, 1), true);
  assert.equal(nativeLinePointHit(node, 60, 65, 1), false);
  assert.equal(isFigmaNativeLineNode({ ...node, nativeToolKind: 'arrow' }), true);
});

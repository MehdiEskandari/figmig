import assert from 'node:assert/strict';
import test from 'node:test';

import { resizeSelectionRootRecords } from './multi-selection-transform-utils.js';

const roundMetric = (value) => Math.round(value * 1000) / 1000;

const fixtureNodes = [
  {
    id: '1340:17064',
    name: 'Messages',
    type: 'INSTANCE',
    parentId: '1340:19374',
    x: 667.43,
    y: 3326.38,
    width: 437.05,
    height: 871.4,
    localWidth: 393,
    localHeight: 852,
    rotation: 3,
    absoluteTransform: {
      m00: 0.99863,
      m01: -0.052336,
      m02: 712.021342,
      m10: 0.052336,
      m11: 0.99863,
      m12: 3326.381968,
    },
  },
  {
    id: '1340:17065',
    name: 'SegmentedPicker',
    type: 'INSTANCE',
    parentId: '1340:19374',
    x: 1281.94,
    y: 932.02,
    width: 344.2,
    height: 49.91,
    localWidth: 343,
    localHeight: 32,
    rotation: 3,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizingMode: 'FIXED',
    absoluteTransform: {
      m00: 0.99863,
      m01: -0.052336,
      m02: 1283.616133,
      m10: 0.052336,
      m11: 0.99863,
      m12: 932.015652,
    },
  },
];

const autoLayoutFixtureNodes = [
  {
    id: '1340:17078',
    name: '_ShareActionRowMenu',
    type: 'INSTANCE',
    parentId: '1340:17077',
    x: 2093.45,
    y: 1223.32,
    width: 389.53,
    height: 211.62,
    localWidth: 380,
    localHeight: 192,
    rotation: 3,
    layoutMode: 'VERTICAL',
    constraints: { horizontal: 'STRETCH' },
    absoluteTransform: {
      m00: 0.99863,
      m01: -0.052336,
      m02: 2103.493828,
      m10: 0.052336,
      m11: 0.99863,
      m12: 1223.323957,
    },
  },
  {
    id: '1340:17079',
    name: 'LockScreen',
    type: 'INSTANCE',
    parentId: '1340:17077',
    x: 2047.18,
    y: 1447.02,
    width: 437.05,
    height: 871.4,
    localWidth: 393,
    localHeight: 852,
    rotation: 3,
    absoluteTransform: {
      m00: 0.99863,
      m01: -0.052336,
      m02: 2091.770574,
      m10: 0.052336,
      m11: 0.99863,
      m12: 1447.016968,
    },
  },
];

function affineCorners(record) {
  const matrix = record.absoluteTransform;
  const width = record.localWidth;
  const height = record.localHeight;
  return [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => ({
    x: (matrix.m00 * x) + (matrix.m01 * y) + matrix.m02,
    y: (matrix.m10 * x) + (matrix.m11 * y) + matrix.m12,
  }));
}

function mappedCorner(point, before, after) {
  return {
    x: after.x + ((point.x - before.x) * after.width / before.width),
    y: after.y + ((point.y - before.y) * after.height / before.height),
  };
}

function assertPointClose(actual, expected, message) {
  assert.ok(Math.abs(actual.x - expected.x) < 0.002, `${message} x: ${actual.x} vs ${expected.x}`);
  assert.ok(Math.abs(actual.y - expected.y) < 0.002, `${message} y: ${actual.y} vs ${expected.y}`);
}

test('iOS Rotation multi-resize maps decoded affine corners through the shared selection union', () => {
  const before = { x: 667.43, y: 932.02, width: 958.71, height: 3265.76 };
  const after = { x: 600, y: 900, width: 1200, height: 2500 };
  const snapshots = new Map(fixtureNodes.map((node) => [node.id, structuredClone(node)]));
  const entries = resizeSelectionRootRecords(
    snapshots,
    fixtureNodes.map((node) => node.id),
    before,
    after,
    { minSize: 0.01, roundMetric },
  );

  assert.equal(entries.length, 2);
  entries.forEach(({ nodeId, node }) => {
    const source = snapshots.get(nodeId);
    assert.equal(node.affineTransformOwned, true);
    affineCorners(node).forEach((corner, index) => {
      assertPointClose(
        corner,
        mappedCorner(affineCorners(source)[index], before, after),
        `${nodeId} corner ${index}`,
      );
    });
    assert.deepEqual(node.constraints, source.constraints);
    assert.equal(node.layoutMode, source.layoutMode);
    assert.equal(node.primaryAxisSizingMode, source.primaryAxisSizingMode);
  });
});

test('iOS rotated Auto Layout peers retain mixed constraint metadata through the same affine owner', () => {
  const before = { x: 2047.18, y: 1223.32, width: 437.05, height: 1095.1 };
  const after = { x: 2000, y: 1200, width: 500, height: 1000 };
  const snapshots = new Map(autoLayoutFixtureNodes.map((node) => [node.id, structuredClone(node)]));
  const entries = resizeSelectionRootRecords(
    snapshots,
    autoLayoutFixtureNodes.map((node) => node.id),
    before,
    after,
    { minSize: 0.01, roundMetric },
  );

  entries.forEach(({ nodeId, node }) => {
    const source = snapshots.get(nodeId);
    assert.deepEqual(node.constraints, source.constraints);
    assert.equal(node.layoutMode, source.layoutMode);
    affineCorners(node).forEach((corner, index) => {
      assertPointClose(
        corner,
        mappedCorner(affineCorners(source)[index], before, after),
        `${nodeId} corner ${index}`,
      );
    });
  });
});

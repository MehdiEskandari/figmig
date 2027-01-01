import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import {
  flipSelectionRootRecords,
  resizeDocumentBranchRecords,
  resizeSelectionRootRecords,
  rotateSelectionRootRecords,
} from './multi-selection-transform-utils.js';

const roundMetric = (value) => Math.round(Number(value) * 1000) / 1000;

function ordinaryRecord(index) {
  const column = index % 250;
  const row = Math.floor(index / 250);
  const type = ['RECTANGLE', 'TEXT', 'FRAME', 'LINE'][index % 4];
  const x = column * 18;
  const y = row * 16;
  const width = 10 + (index % 7);
  const height = 8 + (index % 5);
  return {
    id: `root-${index}`,
    type,
    x,
    y,
    width,
    height,
    strokeWeight: 1 + (index % 3),
    fontSize: type === 'TEXT' ? 12 + (index % 4) : undefined,
    rotation: (index % 9) * 3,
    ...(type === 'LINE' ? {
      x1: x,
      y1: y,
      x2: x + width,
      y2: y + height,
    } : {}),
  };
}

function affineRecord(index, parentId) {
  const angle = ((index % 17) - 8) * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const width = 24 + (index % 11);
  const height = 18 + (index % 7);
  const x = 20 + (index % 320) * 5;
  const y = 30 + Math.floor(index / 320) * 4;
  return {
    id: `nested-${index}`,
    parentId,
    type: index % 5 === 0 ? 'TEXT' : 'RECTANGLE',
    x,
    y,
    width,
    height,
    localWidth: width,
    localHeight: height,
    rotation: ((angle * 180) / Math.PI + 360) % 360,
    affineTransformOwned: true,
    absoluteTransform: {
      m00: cos,
      m01: -sin,
      m02: x,
      m10: sin,
      m11: cos,
      m12: y,
    },
    strokeWeight: 2,
    fontSize: index % 5 === 0 ? 14 : undefined,
  };
}

function finiteGeometry(record) {
  const direct = [
    record.x,
    record.y,
    record.width,
    record.height,
    record.rotation,
  ].filter((value) => typeof value !== 'undefined');
  const matrix = record.absoluteTransform
    ? Object.values(record.absoluteTransform)
    : [];
  return [...direct, ...matrix].every((value) => Number.isFinite(Number(value)));
}

test('large mixed selection resize, rotation, and flip remain finite and bounded', () => {
  const count = 20_000;
  const records = Array.from({ length: count }, (_value, index) => ordinaryRecord(index));
  const snapshots = new Map(records.map((record) => [record.id, record]));
  const ids = records.map((record) => record.id);
  const before = { x: 0, y: 0, width: 4500, height: 1280 };
  const after = { x: -120, y: 80, width: 6750, height: 960 };

  const startedAt = performance.now();
  const resized = resizeSelectionRootRecords(snapshots, ids, before, after, {
    minSize: 0.01,
    roundMetric,
  });
  const rotated = rotateSelectionRootRecords(
    new Map(resized.map(({ nodeId, node }) => [nodeId, node])),
    ids,
    { x: after.x + after.width / 2, y: after.y + after.height / 2 },
    37.5,
    { roundMetric },
  );
  const flipped = flipSelectionRootRecords(
    new Map(rotated.map(({ nodeId, node }) => [nodeId, node])),
    ids,
    after,
    'horizontal',
    { minSize: 0.01, roundMetric },
  );
  const elapsedMs = performance.now() - startedAt;

  assert.equal(resized.length, count);
  assert.equal(rotated.length, count);
  assert.equal(flipped.length, count);
  assert.ok(resized.every(({ node }) => finiteGeometry(node)));
  assert.ok(rotated.every(({ node }) => finiteGeometry(node)));
  assert.ok(flipped.every(({ node }) => finiteGeometry(node)));
  assert.equal(resized[12_345].node.strokeWeight, records[12_345].strokeWeight);
  assert.equal(resized[12_345].node.fontSize, records[12_345].fontSize);
  assert.ok(
    elapsedMs < 4_000,
    `20,000-root resize/rotate/flip qualification exceeded 4s (${elapsedMs.toFixed(1)}ms)`,
  );
});

test('deep mixed affine branch resize preserves all records and style ownership', () => {
  const root = {
    id: 'stress-root',
    type: 'GROUP',
    x: 10,
    y: 20,
    width: 1800,
    height: 1200,
  };
  const snapshots = new Map([[root.id, root]]);
  let parentId = root.id;
  const count = 15_000;
  for (let index = 0; index < count; index += 1) {
    const record = affineRecord(index, parentId);
    snapshots.set(record.id, record);
    // Make one path 1,500 levels deep while retaining broad mixed siblings.
    if (index < 1500) parentId = record.id;
  }

  const startedAt = performance.now();
  const entries = resizeDocumentBranchRecords(
    snapshots,
    root,
    { ...root, x: -250, y: 90, width: 2700, height: 720 },
    { minSize: 0.01, roundMetric },
  );
  const elapsedMs = performance.now() - startedAt;

  assert.equal(entries.length, count + 1);
  assert.ok(entries.every(({ node }) => finiteGeometry(node)));
  const sampled = entries.find(({ nodeId }) => nodeId === 'nested-12345')?.node;
  assert.ok(sampled?.affineTransformOwned);
  assert.equal(sampled.strokeWeight, 2);
  assert.equal(sampled.fontSize, 14);
  assert.ok(sampled.width > 0);
  assert.ok(sampled.height > 0);
  assert.ok(
    elapsedMs < 4_000,
    `15,000-node affine branch qualification exceeded 4s (${elapsedMs.toFixed(1)}ms)`,
  );
});

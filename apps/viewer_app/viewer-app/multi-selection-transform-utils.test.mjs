import assert from 'node:assert/strict';
import test from 'node:test';

import {
  affineSelectionLabelDirections,
  flipAffineRecord,
  flipOrthogonalRecord,
  flipSelectionRootRecords,
  materializeAxisAlignedResizeFlips,
  resizeAffineRecordDimensions,
  resizeAffineRecordFromWorldPoint,
  resizeDocumentBranchRecords,
  resizeSelectionRootRecords,
  rotateAffineRecord,
  rotationHandleForScreenQuad,
  rotateSelectionRootRecords,
  snapAspectResizeRecordToPixelGrid,
  storedRotationDeltaFromPointerAngles,
} from './multi-selection-transform-utils.js';

const displayRotation = (record) => {
  const stored = Number(record?.rotation) || 0;
  const signed = ((stored + 180) % 360 + 360) % 360 - 180;
  return Math.round(-signed * 1000) / 1000;
};

test('materializing legacy flips preserves every painted corner and keeps unsupported records untouched', () => {
  const base = { type: 'RECTANGLE', x: -326, y: -391, width: 101, height: 36, rotation: 0 };
  for (const flipHorizontal of [false, true]) {
    for (const flipVertical of [false, true]) {
      const source = { ...base, flipHorizontal, flipVertical };
      const snapshot = JSON.stringify(source);
      const next = materializeAxisAlignedResizeFlips(source);
      assert.equal(JSON.stringify(source), snapshot);
      if (!flipHorizontal && !flipVertical) {
        assert.equal(next, source);
        continue;
      }
      assert.equal(displayRotation(next) + 0, flipHorizontal ? 180 : 0);
      const m = next.absoluteTransform;
      for (const [x, y] of [[0, 0], [101, 0], [101, 36], [0, 36]]) {
        assert.equal(m.m00 * x + m.m01 * y + m.m02, base.x + (flipHorizontal ? 101 - x : x));
        assert.equal(m.m10 * x + m.m11 * y + m.m12, base.y + (flipVertical ? 36 - y : y));
      }
      assert.equal(materializeAxisAlignedResizeFlips(next), next, 'never bake an owned matrix twice');
      const rotated = rotateAffineRecord(next, 270);
      const rm = rotated.absoluteTransform;
      assert.ok(Math.abs(rm.m02 + rm.m00 * 50.5 + rm.m01 * 18 - (base.x + 50.5)) < 0.00001);
      assert.ok(Math.abs(rm.m12 + rm.m10 * 50.5 + rm.m11 * 18 - (base.y + 18)) < 0.00001);
      assert.equal(Math.sign(rm.m00 * rm.m11 - rm.m01 * rm.m10), flipHorizontal !== flipVertical ? -1 : 1);
    }
  }
  for (const unsupported of [
    { ...base, rotation: 30 }, { ...base, type: 'LINE' }, { ...base, width: 0 },
    { ...base, rotation: NaN }, { ...base, x: Infinity }, { ...base, affineTransformOwned: true },
  ]) {
    unsupported.flipHorizontal = true;
    assert.equal(materializeAxisAlignedResizeFlips(unsupported), unsupported);
  }
});

test('pixel snapping rounds locked corner dimensions without moving the opposite anchor', () => {
  const before = { x: -225, y: -355, width: 300, height: 52, rotation: 0 };
  for (const handle of ['nw', 'ne', 'se', 'sw']) {
    for (const crossed of [false, true]) {
      const rightFixed = handle.includes('w') !== crossed;
      const bottomFixed = handle.includes('n') !== crossed;
      const anchorX = before.x + (handle.includes('w') ? before.width : 0);
      const anchorY = before.y + (handle.includes('n') ? before.height : 0);
      const after = { ...before, width: 507.69, height: 88,
        x: anchorX - (rightFixed ? 507.69 : 0), y: anchorY - (bottomFixed ? 88 : 0),
        flipHorizontal: crossed, flipVertical: crossed };
      const result = snapAspectResizeRecordToPixelGrid(before, after, handle, { enabled: true });
      assert.equal(result.width, 508);
      assert.equal(result.height, 88);
      assert.ok(Math.abs(result.x + (rightFixed ? result.width : 0) - anchorX) < 0.0001);
      assert.ok(Math.abs(result.y + (bottomFixed ? result.height : 0) - anchorY) < 0.0001);
      assert.equal(snapAspectResizeRecordToPixelGrid(before, after, handle, { enabled: false }), after);
    }
  }
  const affine = { ...before, localWidth: 300, localHeight: 52, affineTransformOwned: true,
    absoluteTransform: { m00: 1, m01: 0, m02: -225, m10: 0, m11: 1, m12: -355 } };
  for (const handle of ['nw', 'ne', 'se', 'sw']) {
    const after = resizeAffineRecordFromWorldPoint(affine, handle, {
      worldX: -225 + (handle.includes('w') ? 451 : -151),
      worldY: -355 + (handle.includes('n') ? 140 : -88),
    }, { keepAspect: true });
    const result = snapAspectResizeRecordToPixelGrid(affine, after, handle, { enabled: true });
    assert.equal(result.width, 508);
    assert.equal(result.localWidth, 508);
    const m = result.absoluteTransform;
    const fixedX = m.m02 + m.m00 * (handle.includes('w') ? result.width : 0);
    const fixedY = m.m12 + m.m11 * (handle.includes('n') ? result.height : 0);
    assert.ok(Math.abs(fixedX - (-225 + (handle.includes('w') ? 300 : 0))) < 0.0001);
    assert.ok(Math.abs(fixedY - (-355 + (handle.includes('n') ? 52 : 0))) < 0.0001);
  }
});

test('pixel snapping leaves rotated, centered, side-handle and disabled geometry exact', () => {
  const source = crossingFixture();
  const after = resizeAffineRecordFromWorldPoint(source, 'se', projectLocalPoint(source, 151, 88), { keepAspect: true });
  assert.equal(snapAspectResizeRecordToPixelGrid(source, after, 'se', { enabled: true }), after);
  const ordinary = { x: 0, y: 0, width: 507.69, height: 88, rotation: 0 };
  assert.equal(snapAspectResizeRecordToPixelGrid(ordinary, ordinary, 'se', { enabled: true, fromCenter: true }), ordinary);
  assert.equal(snapAspectResizeRecordToPixelGrid(ordinary, ordinary, 'e', { enabled: true }), ordinary);
});

test('crossed affine labels cancel reflection and retain a downward-facing carrier', () => {
  for (const angle of [-165, -90, -15, 0, 15, 90, 165]) {
    const radians = angle * Math.PI / 180;
    for (const reflectedX of [-1, 1]) {
      for (const reflectedY of [-1, 1]) {
        const matrix = {
          m00: Math.cos(radians) * reflectedX, m10: Math.sin(radians) * reflectedX,
          m01: -Math.sin(radians) * reflectedY, m11: Math.cos(radians) * reflectedY,
          m02: 100, m12: 200,
        };
        const { x, y } = affineSelectionLabelDirections(matrix);
        const a = matrix.m00 * x, b = matrix.m10 * x;
        const c = matrix.m01 * y, d = matrix.m11 * y;
        assert.ok(a >= -0.000001, `${angle}: label reads rightward`);
        assert.ok(d >= -0.000001, `${angle}: label normal faces down`);
        assert.ok((a * d) - (b * c) > 0.999999, `${angle}: label is not mirrored`);
      }
    }
  }
  assert.deepEqual(affineSelectionLabelDirections(null), { x: 1, y: 1 });
  assert.deepEqual(affineSelectionLabelDirections({ m00: 1, m01: 1, m02: 0, m10: 1, m11: 1, m12: 0 }), { x: 1, y: 1 });
});

test('world-axis flips preserve affine bounds and expose Figma rotation values', () => {
  const source = {
    id: 'affine-flip',
    type: 'RECTANGLE',
    x: 644.47,
    y: 134.251,
    width: 200,
    height: 79.373,
    localWidth: 200,
    localHeight: 79.373,
    rotation: 330,
    affineTransformOwned: true,
    absoluteTransform: {
      m00: 0.866025,
      m01: 0.891042,
      m02: 644.47015,
      m10: -0.5,
      m11: 0.453921,
      m12: 234.250636,
    },
  };
  const horizontal = flipAffineRecord(source, 'horizontal', { roundMetric });
  const vertical = flipAffineRecord(source, 'vertical', { roundMetric });

  assert.deepEqual(
    { x: horizontal.x, y: horizontal.y, width: horizontal.width, height: horizontal.height, rotation: displayRotation(horizontal) },
    { x: source.x, y: source.y, width: source.width, height: source.height, rotation: 150 },
  );
  assert.deepEqual(
    { x: vertical.x, y: vertical.y, width: vertical.width, height: vertical.height, rotation: displayRotation(vertical) },
    { x: source.x, y: source.y, width: source.width, height: source.height, rotation: -30 },
  );
  const restored = flipAffineRecord(horizontal, 'horizontal', { roundMetric });
  assert.deepEqual(restored.absoluteTransform, source.absoluteTransform);
  assert.equal(restored.flipHorizontal, false);
  assert.equal(restored.flipVertical, false);
});

test('world-axis flips decompose ordinary rotation without changing its centered box', () => {
  const source = { id: 'rect', x: 15, y: -40, width: 145, height: 140, rotation: 330 };
  const horizontal = flipOrthogonalRecord(source, 'horizontal', { roundMetric });
  const vertical = flipOrthogonalRecord(source, 'vertical', { roundMetric });

  assert.equal(displayRotation(horizontal), 150);
  assert.equal(displayRotation(vertical), -30);
  assert.equal(horizontal.flipVertical, true);
  assert.equal(vertical.flipVertical, true);
  assert.deepEqual(flipOrthogonalRecord(horizontal, 'horizontal', { roundMetric }), {
    ...source,
    flipHorizontal: false,
    flipVertical: false,
  });
});

test('multi-selection flip reflects ordinary roots around the shared union center', () => {
  const snapshots = new Map([
    ['left', { id: 'left', x: 10, y: 40, width: 20, height: 20, rotation: 0 }],
    ['right', { id: 'right', x: 70, y: 40, width: 20, height: 20, rotation: 0 }],
  ]);
  const flipped = flipSelectionRootRecords(
    snapshots,
    ['left', 'right'],
    { x: 10, y: 40, width: 80, height: 20 },
    'horizontal',
    { roundMetric },
  );

  assert.deepEqual(flipped.map(({ node }) => ({
    id: node.id,
    x: node.x,
    y: node.y,
    rotation: displayRotation(node),
    flipVertical: node.flipVertical,
  })), [
    { id: 'left', x: 70, y: 40, rotation: 180, flipVertical: true },
    { id: 'right', x: 10, y: 40, rotation: 180, flipVertical: true },
  ]);

  const restoredSnapshots = new Map(flipped.map(({ nodeId, node }) => [nodeId, node]));
  const restored = flipSelectionRootRecords(
    restoredSnapshots,
    ['left', 'right'],
    { x: 10, y: 40, width: 80, height: 20 },
    'horizontal',
    { roundMetric },
  );
  assert.deepEqual(restored.map(({ node }) => node), [
    { ...snapshots.get('left'), flipHorizontal: false, flipVertical: false },
    { ...snapshots.get('right'), flipHorizontal: false, flipVertical: false },
  ]);
});

test('multi-selection flip translates an affine root after reflecting its basis', () => {
  const affine = {
    id: 'affine',
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    localWidth: 100,
    localHeight: 50,
    rotation: 330,
    affineTransformOwned: true,
    absoluteTransform: {
      m00: 0.866025,
      m01: 0.75,
      m02: 10,
      m10: -0.5,
      m11: 0.661438,
      m12: 70,
    },
  };
  const sibling = { id: 'sibling', x: 200, y: 40, width: 40, height: 40, rotation: 0 };
  const snapshots = new Map([[affine.id, affine], [sibling.id, sibling]]);
  const selectionBounds = { x: 10, y: 20, width: 230, height: 90 };
  const entries = flipSelectionRootRecords(
    snapshots,
    [affine.id, sibling.id],
    selectionBounds,
    'horizontal',
    { roundMetric },
  );
  const nextAffine = entries[0].node;
  const sourceCenterX = affine.absoluteTransform.m02
    + (affine.absoluteTransform.m00 * affine.localWidth * 0.5)
    + (affine.absoluteTransform.m01 * affine.localHeight * 0.5);
  const nextCenterX = nextAffine.absoluteTransform.m02
    + (nextAffine.absoluteTransform.m00 * nextAffine.localWidth * 0.5)
    + (nextAffine.absoluteTransform.m01 * nextAffine.localHeight * 0.5);

  assert.equal(roundMetric(nextCenterX), roundMetric((2 * 125) - sourceCenterX));
  assert.equal(displayRotation(nextAffine), 150);
  assert.equal(entries[1].node.x, 10);
});

test('rotation hit testing follows projected quad corners instead of its empty AABB corners', () => {
  const quad = [
    { x: 804.37, y: 472.47 },
    { x: 1024.9, y: 345.73 },
    { x: 1095.09, y: 381.23 },
    { x: 874.57, y: 507.97 },
  ];
  const options = { minDistance: 10, hitRadius: 18 };

  assert.equal(rotationHandleForScreenQuad({ x: 1034, y: 336 }, quad, options), 'ne');
  assert.equal(rotationHandleForScreenQuad({ x: 1105, y: 336 }, quad, options), null);
  assert.equal(rotationHandleForScreenQuad({ x: 1000, y: 380 }, quad, options), null);
});

const roundMetric = (value) => Math.round(value * 1000) / 1000;
const normalizeRotation = (value) => ((value % 360) + 360) % 360;

test('pointer rotation follows the visible drag direction across the angle seam', () => {
  assert.equal(storedRotationDeltaFromPointerAngles(0, 90), -90);
  assert.equal(storedRotationDeltaFromPointerAngles(0, -90), 90);
  assert.equal(storedRotationDeltaFromPointerAngles(179, -179), -2);
  assert.equal(storedRotationDeltaFromPointerAngles(-179, 179), 2);
});

test('multi-selection resize maps each root through the union without scaling style metrics', () => {
  const snapshots = new Map([
    ['left', { id: 'left', x: 0, y: 10, width: 20, height: 30, strokeWeight: 4, fontSize: 18 }],
    ['right', { id: 'right', x: 60, y: 20, width: 40, height: 20, strokeWeight: 2, fontSize: 12 }],
  ]);
  const entries = resizeSelectionRootRecords(
    snapshots,
    ['left', 'right'],
    { x: 0, y: 10, width: 100, height: 30 },
    { x: -20, y: 5, width: 200, height: 60 },
    { minSize: 0.01, roundMetric },
  );

  assert.deepEqual(entries.map(({ node }) => ({
    id: node.id,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    strokeWeight: node.strokeWeight,
    fontSize: node.fontSize,
  })), [
    { id: 'left', x: -20, y: 5, width: 40, height: 60, strokeWeight: 4, fontSize: 18 },
    { id: 'right', x: 100, y: 25, width: 80, height: 40, strokeWeight: 2, fontSize: 12 },
  ]);
});

test('group resize maps the complete descendant branch through the group bounds without scaling styles', () => {
  const snapshots = new Map([
    ['group', { id: 'group', type: 'GROUP', x: 10, y: 20, width: 180, height: 60 }],
    ['rect', { id: 'rect', parentId: 'group', x: 10, y: 20, width: 80, height: 60, strokeWeight: 4 }],
    ['ellipse', { id: 'ellipse', parentId: 'group', x: 130, y: 20, width: 60, height: 60, cornerRadius: 30 }],
    ['nested', { id: 'nested', parentId: 'ellipse', x: 145, y: 35, width: 15, height: 20, fontSize: 12 }],
  ]);
  const entries = resizeDocumentBranchRecords(
    snapshots,
    snapshots.get('group'),
    { ...snapshots.get('group'), width: 360 },
    { minSize: 0.01, roundMetric },
  );

  assert.deepEqual(entries.map(({ node }) => ({
    id: node.id,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    strokeWeight: node.strokeWeight,
    cornerRadius: node.cornerRadius,
    fontSize: node.fontSize,
  })), [
    { id: 'group', x: 10, y: 20, width: 360, height: 60, strokeWeight: undefined, cornerRadius: undefined, fontSize: undefined },
    { id: 'rect', x: 10, y: 20, width: 160, height: 60, strokeWeight: 4, cornerRadius: undefined, fontSize: undefined },
    { id: 'ellipse', x: 250, y: 20, width: 120, height: 60, strokeWeight: undefined, cornerRadius: 30, fontSize: undefined },
    { id: 'nested', x: 280, y: 35, width: 30, height: 20, strokeWeight: undefined, cornerRadius: undefined, fontSize: 12 },
  ]);
});

test('nonuniform Group resize preserves Figma affine geometry for a rotated child', () => {
  const group = { id: 'group', type: 'GROUP', x: 640.36, y: 164.02, width: 189.64, height: 91.96 };
  const rectangle = {
    id: 'rectangle',
    type: 'RECTANGLE',
    parentId: 'group',
    x: 650,
    y: 180,
    width: 80,
    height: 60,
    // Stale decoded/local metrics must not override the current inspector box.
    localWidth: 160,
    localHeight: 120,
    rotation: 330,
    cornerRadius: 12,
  };
  const entries = resizeDocumentBranchRecords(
    new Map([[group.id, group], [rectangle.id, rectangle]]),
    group,
    { ...group, width: 379.28 },
    { minSize: 0.01, roundMetric },
  );
  const resized = entries.find((entry) => entry.nodeId === rectangle.id)?.node;

  assert.deepEqual({
    x: resized.x,
    y: resized.y,
    width: resized.width,
    height: resized.height,
    rotation: resized.rotation,
    cornerRadius: resized.cornerRadius,
    affineTransformOwned: resized.affineTransformOwned,
    affineWorldWidth: resized.affineWorldWidth,
    affineWorldHeight: resized.affineWorldHeight,
  }, {
    x: 640.358,
    y: 164.019,
    width: 144.222,
    height: 79.373,
    rotation: 343.898,
    cornerRadius: 12,
    affineTransformOwned: true,
    affineWorldWidth: 198.564,
    affineWorldHeight: 91.962,
  });
  assert.deepEqual(resized.absoluteTransform, {
    m00: 0.960769,
    m01: 0.755929,
    m02: 640.357968,
    m10: -0.27735,
    m11: 0.654654,
    m12: 204.019238,
  });

  const inspectorResized = resizeAffineRecordDimensions(
    resized,
    { width: 200, height: resized.height },
    { minSize: 0.01, roundMetric },
  );
  assert.deepEqual({
    x: inspectorResized.x,
    y: inspectorResized.y,
    width: inspectorResized.width,
    height: inspectorResized.height,
    localWidth: inspectorResized.localWidth,
    localHeight: inspectorResized.localHeight,
    rotation: inspectorResized.rotation,
    affineWorldWidth: inspectorResized.affineWorldWidth,
    affineWorldHeight: inspectorResized.affineWorldHeight,
  }, {
    x: 640.358,
    y: 148.549,
    width: 200,
    height: 79.373,
    localWidth: 200,
    localHeight: 79.373,
    rotation: 343.898,
    affineWorldWidth: 252.154,
    affineWorldHeight: 107.432,
  });

  const eastHandle = resizeAffineRecordFromWorldPoint(
    resized,
    'e',
    {
      worldX: resized.absoluteTransform.m02 + (resized.absoluteTransform.m00 * 200),
      worldY: resized.absoluteTransform.m12 + (resized.absoluteTransform.m10 * 200),
    },
    { minSize: 0.01, roundMetric },
  );
  assert.deepEqual({
    x: eastHandle.x,
    y: eastHandle.y,
    width: eastHandle.width,
    height: eastHandle.height,
    matrix: eastHandle.absoluteTransform,
  }, {
    x: inspectorResized.x,
    y: inspectorResized.y,
    width: inspectorResized.width,
    height: inspectorResized.height,
    matrix: inspectorResized.absoluteTransform,
  });

  const rotated = rotateAffineRecord(
    inspectorResized,
    330,
    { minSize: 0.01, roundMetric },
  );
  assert.deepEqual({
    x: rotated.x,
    y: rotated.y,
    width: rotated.width,
    height: rotated.height,
    rotation: rotated.rotation,
    affineWorldWidth: rotated.affineWorldWidth,
    affineWorldHeight: rotated.affineWorldHeight,
    matrix: rotated.absoluteTransform,
  }, {
    x: 644.47,
    y: 134.251,
    width: 200,
    height: 79.373,
    rotation: 330,
    affineWorldWidth: 243.93,
    affineWorldHeight: 136.029,
    matrix: {
      m00: 0.866025,
      m01: 0.891042,
      m02: 644.47015,
      m10: -0.5,
      m11: 0.453921,
      m12: 234.250636,
    },
  });
});

function crossingFixture() {
  const angle = Math.PI / 12;
  return {
    id: 'crossing', type: 'RECTANGLE', nativeToolKind: 'rectangle',
    affineTransformOwned: true, width: 300, height: 52, localWidth: 300, localHeight: 52, rotation: 345,
    absoluteTransform: { m00: Math.cos(angle), m01: Math.sin(angle), m02: -226.618169116,
      m10: -Math.sin(angle), m11: Math.cos(angle), m12: -315.291214718 },
  };
}

function projectLocalPoint(record, x, y) {
  const m = record.absoluteTransform;
  return { worldX: m.m00 * x + m.m01 * y + m.m02, worldY: m.m10 * x + m.m11 * y + m.m12 };
}

test('aspect-locked affine corners use the larger requested scale while shrinking or expanding', () => {
  const source = crossingFixture();
  for (const [requestedWidth, requestedHeight, expectedWidth, expectedHeight] of [
    [151, 11, 151, 26.17],
    [151, 88, 507.69, 88],
  ]) {
    for (const handle of ['nw', 'ne', 'se', 'sw']) {
      const x = handle.includes('w') ? 300 - requestedWidth : requestedWidth;
      const y = handle.includes('n') ? 52 - requestedHeight : requestedHeight;
      const fixedX = handle.includes('w') ? 300 : 0;
      const fixedY = handle.includes('n') ? 52 : 0;
      const fixedBefore = projectLocalPoint(source, fixedX, fixedY);
      const result = resizeAffineRecordFromWorldPoint(source, handle, projectLocalPoint(source, x, y), {
        keepAspect: true, minSize: 1, roundMetric: (value) => Math.round(value * 100) / 100,
      });
      assert.equal(result.width, expectedWidth, `${handle} width`);
      assert.equal(result.height, expectedHeight, `${handle} height`);
      const fixedAfter = projectLocalPoint(result, handle.includes('w') ? result.width : 0, handle.includes('n') ? result.height : 0);
      assert.ok(Math.hypot(fixedAfter.worldX - fixedBefore.worldX, fixedAfter.worldY - fixedBefore.worldY) < 0.01, `${handle} opposite anchor`);
    }
  }
});

test('crossing the opposite affine edge mirrors the span instead of clamping it', () => {
  const source = crossingFixture();
  const before = structuredClone(source);
  const result = resizeAffineRecordFromWorldPoint(source, 'e', projectLocalPoint(source, -98.13, 26), { minSize: 1, roundMetric });
  assert.equal(result.width, 98.13);
  assert.equal(result.height, 52);
  assert.equal(result.rotation, 165);
  assert.ok(result.absoluteTransform.m00 < 0);
  assert.equal(result.absoluteTransform.m12, Math.round(source.absoluteTransform.m12 * 1e6) / 1e6);
  assert.deepEqual(source, before);
});

test('all affine corner and edge crossings preserve their opposite anchors', () => {
  const source = crossingFixture();
  for (const [handle, pointer, rect] of [
    ['e', [-100, 26], [0, 0, -100, 52]], ['w', [400, 26], [400, 0, 300, 52]],
    ['s', [150, -40], [0, 0, 300, -40]], ['n', [150, 92], [0, 92, 300, 52]],
    ['se', [-100, -40], [0, 0, -100, -40]], ['sw', [400, -40], [400, 0, 300, -40]],
    ['ne', [-100, 92], [0, 92, -100, 52]], ['nw', [400, 92], [400, 92, 300, 52]],
  ]) {
    const result = resizeAffineRecordFromWorldPoint(source, handle, projectLocalPoint(source, ...pointer), { minSize: 1, roundMetric });
    const [left, top, right, bottom] = rect;
    const expected = [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => projectLocalPoint(source, x, y));
    const actual = [[0, 0], [result.width, 0], [result.width, result.height], [0, result.height]].map(([x, y]) => projectLocalPoint(result, x, y));
    actual.forEach((point, index) => {
      assert.ok(Math.abs(point.worldX - expected[index].worldX) < 0.002, `${handle}/${index} x anchor`);
      assert.ok(Math.abs(point.worldY - expected[index].worldY) < 0.002, `${handle}/${index} y anchor`);
    });
  }
});

test('crossing with aspect lock keeps positive dimensions and the opposite side anchor', () => {
  const source = crossingFixture();
  const result = resizeAffineRecordFromWorldPoint(source, 'w', projectLocalPoint(source, 450, 26), { minSize: 1, keepAspect: true, roundMetric });
  assert.equal(result.width, 150);
  assert.equal(result.height, 26);
  const expected = projectLocalPoint(source, 300, 26);
  const anchor = projectLocalPoint(result, result.width, result.height / 2);
  assert.ok(Math.abs(anchor.worldX - expected.worldX) < 0.002);
  assert.ok(Math.abs(anchor.worldY - expected.worldY) < 0.002);
});

test('multi-selection rotation preserves affine basis geometry and moves its center around the union', () => {
  const affine = {
    id: 'affine',
    type: 'RECTANGLE',
    x: 10,
    y: 10,
    width: 100,
    height: 50,
    localWidth: 100,
    localHeight: 50,
    rotation: 330,
    affineTransformOwned: true,
    absoluteTransform: {
      m00: 0.866025,
      m01: 0.75,
      m02: 10,
      m10: -0.5,
      m11: 0.661438,
      m12: 60,
    },
  };
  const sourceCenter = {
    x: affine.absoluteTransform.m02 + affine.absoluteTransform.m00 * 50 + affine.absoluteTransform.m01 * 25,
    y: affine.absoluteTransform.m12 + affine.absoluteTransform.m10 * 50 + affine.absoluteTransform.m11 * 25,
  };
  const [entry] = rotateSelectionRootRecords(
    new Map([[affine.id, affine]]),
    [affine.id],
    { x: 200, y: 150 },
    30,
    { roundMetric, normalizeRotation },
  );
  const matrix = entry.node.absoluteTransform;
  const nextCenter = {
    x: matrix.m02 + matrix.m00 * 50 + matrix.m01 * 25,
    y: matrix.m12 + matrix.m10 * 50 + matrix.m11 * 25,
  };
  assert.deepEqual({
    x: roundMetric(nextCenter.x),
    y: roundMetric(nextCenter.y),
  }, {
    x: roundMetric(200 + (sourceCenter.x - 200) * Math.cos(-Math.PI / 6) - (sourceCenter.y - 150) * Math.sin(-Math.PI / 6)),
    y: roundMetric(200 * 0 + 150 + (sourceCenter.x - 200) * Math.sin(-Math.PI / 6) + (sourceCenter.y - 150) * Math.cos(-Math.PI / 6)),
  });
  assert.equal(entry.node.rotation, 0);
  assert.equal(entry.node.affineTransformOwned, true);
});

test('positive multi-selection rotation moves roots counterclockwise around the union center', () => {
  const snapshots = new Map([
    ['right', { id: 'right', x: 70, y: 40, width: 20, height: 20, rotation: 15 }],
    ['left', { id: 'left', x: 10, y: 40, width: 20, height: 20, rotation: 350 }],
  ]);
  const entries = rotateSelectionRootRecords(
    snapshots,
    ['right', 'left'],
    { x: 50, y: 50 },
    90,
    { roundMetric, normalizeRotation },
  );

  assert.deepEqual(entries.map(({ node }) => ({ id: node.id, x: node.x, y: node.y, rotation: node.rotation })), [
    { id: 'right', x: 40, y: 10, rotation: 105 },
    { id: 'left', x: 40, y: 70, rotation: 80 },
  ]);
});

test('negative multi-selection rotation follows the clockwise Figma direction', () => {
  const snapshots = new Map([
    ['right', { id: 'right', x: 70, y: 40, width: 20, height: 20, rotation: 0 }],
  ]);
  const [entry] = rotateSelectionRootRecords(
    snapshots,
    ['right'],
    { x: 50, y: 50 },
    -90,
    { roundMetric, normalizeRotation },
  );
  assert.deepEqual(
    { x: entry.node.x, y: entry.node.y, rotation: entry.node.rotation },
    { x: 40, y: 70, rotation: 270 },
  );
});

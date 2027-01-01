import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  editableAffineGeometry,
  flipAffineRecord,
  rotateAffineRecord,
  rotateSelectionRootRecords,
  storedRotationDeltaFromPointerAngles,
} from './multi-selection-transform-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

const roundMetric = (value) => Math.round(value * 1000) / 1000;
const normalizeRotation = (value) => ((value % 360) + 360) % 360;

const rotatedIosNodes = [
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

function affineCenter(record) {
  const matrix = record.absoluteTransform;
  return {
    x: matrix.m02
      + (matrix.m00 * record.localWidth * 0.5)
      + (matrix.m01 * record.localHeight * 0.5),
    y: matrix.m12
      + (matrix.m10 * record.localWidth * 0.5)
      + (matrix.m11 * record.localHeight * 0.5),
  };
}

function assertClose(actual, expected, message, tolerance = 0.002) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);
}

test('iOS pristine rotated nodes expose their bounds-validated decoded affine for editing', () => {
  rotatedIosNodes.forEach((node) => {
    const geometry = editableAffineGeometry(node);
    assert.ok(geometry, `${node.id} should retain its decoded affine owner`);
    assert.deepEqual(geometry.matrix, node.absoluteTransform);
    assert.equal(geometry.width, node.localWidth);
    assert.equal(geometry.height, node.localHeight);

    assert.equal(
      editableAffineGeometry({ ...node, x: node.x + 8 }),
      null,
      `${node.id} must reject a stale matrix after its AABB changes`,
    );
  });
});

test('deep-linked nested rotation centers from the inherited selection rect, not its local container rect', () => {
  const centerSelection = viewerSource.slice(
    viewerSource.indexOf('function centerNodeInViewport(node)'),
    viewerSource.indexOf('function setHoveredNode(nextNodeId)'),
  );
  assert.match(centerSelection, /rectInSceneSpace\(selectionChromeRectForNode\(node\), sceneBounds\)/);
  assert.doesNotMatch(centerSelection, /rectInSceneSpace\(displayRectForNode\(node\), sceneBounds\)/);

  const initialLocationRender = viewerSource.slice(
    viewerSource.indexOf('const restoredNodeSelection = !!('),
    viewerSource.indexOf('if (prototypeFlowStartup && !prototypePlaybackReloadRestored)'),
  );
  assert.match(initialLocationRender, /restoreSelectionCamera: restoredNodeSelection/);
  assert.match(initialLocationRender, /preserveViewportCamera: viewportCameraRestored && !restoredNodeSelection/);
});

test('iOS pristine rotated nodes rotate their matrix around the visible center and survive reload', () => {
  rotatedIosNodes.forEach((node) => {
    const sourceCenter = affineCenter(node);
    const rotated = rotateAffineRecord(node, 18, { roundMetric });

    assert.equal(rotated.affineTransformOwned, true);
    assert.notDeepEqual(rotated.absoluteTransform, node.absoluteTransform);
    assertClose(rotated.rotation, 18, `${node.id} stored rotation`);
    assertClose(affineCenter(rotated).x, sourceCenter.x, `${node.id} center x`);
    assertClose(affineCenter(rotated).y, sourceCenter.y, `${node.id} center y`);
    assert.deepEqual(rotated.constraints, node.constraints);
    assert.equal(rotated.layoutMode, node.layoutMode);

    const reloaded = JSON.parse(JSON.stringify(rotated));
    assert.deepEqual(editableAffineGeometry(reloaded)?.matrix, rotated.absoluteTransform);
  });
});

test('iOS decoded affine flip is reversible without losing Auto Layout metadata', () => {
  rotatedIosNodes.forEach((node) => {
    const flipped = flipAffineRecord(node, 'horizontal', { roundMetric });
    const restored = flipAffineRecord(flipped, 'horizontal', { roundMetric });

    assert.equal(flipped.affineTransformOwned, true);
    assert.notDeepEqual(flipped.absoluteTransform, node.absoluteTransform);
    assert.deepEqual(restored.absoluteTransform, node.absoluteTransform);
    assert.deepEqual(restored.constraints, node.constraints);
    assert.equal(restored.layoutMode, node.layoutMode);
    assert.equal(restored.flipHorizontal, false);
    assert.equal(restored.flipVertical, false);
  });
});

test('iOS decoded affine roots rotate around one shared union pivot', () => {
  const snapshots = new Map(rotatedIosNodes.map((node) => [node.id, structuredClone(node)]));
  const center = { x: 1500, y: 2200 };
  const delta = 15;
  const radians = (-delta * Math.PI) / 180;
  const entries = rotateSelectionRootRecords(
    snapshots,
    rotatedIosNodes.map((node) => node.id),
    center,
    delta,
    { roundMetric, normalizeRotation },
  );

  assert.equal(entries.length, rotatedIosNodes.length);
  entries.forEach(({ nodeId, node }) => {
    const source = snapshots.get(nodeId);
    const sourceCenter = affineCenter(source);
    const expectedCenter = {
      x: center.x
        + ((sourceCenter.x - center.x) * Math.cos(radians))
        - ((sourceCenter.y - center.y) * Math.sin(radians)),
      y: center.y
        + ((sourceCenter.x - center.x) * Math.sin(radians))
        + ((sourceCenter.y - center.y) * Math.cos(radians)),
    };
    assertClose(affineCenter(node).x, expectedCenter.x, `${nodeId} shared-center x`);
    assertClose(affineCenter(node).y, expectedCenter.y, `${nodeId} shared-center y`);
    assertClose(node.rotation, 18, `${nodeId} shared stored rotation`);
  });
});

test('rotation pointer delta and Shift snapping preserve Figma stored-angle direction', () => {
  const rawDelta = storedRotationDeltaFromPointerAngles(0, -22);
  const snap = 15;
  assert.equal(rawDelta, 22);
  assert.equal(Math.round(rawDelta / snap) * snap, 15);
  assert.equal(storedRotationDeltaFromPointerAngles(179, -179), -2);
});

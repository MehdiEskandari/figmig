import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canvasNodeAlwaysSnapsToPixelGrid,
  snapAlignmentMatchesFinalGeometry,
  snapMoveDeltaToPixelGrid,
  snapPointToPixelGrid,
  snapVectorPointDeltaToGeometry,
  vectorPointInspectorCoordinates,
} from './canvas-snapping-utils.js';

test('pixel-grid snapping is preference-owned while frames and components remain forced', () => {
  assert.deepEqual(
    snapMoveDeltaToPixelGrid({ x: 10.25, y: 20.75 }, 1.2, 2.2),
    { dx: 1.2, dy: 2.2, snappedX: false, snappedY: false },
  );
  assert.deepEqual(
    snapMoveDeltaToPixelGrid(
      { x: 10.25, y: 20.75 },
      1.2,
      2.2,
      { enabled: true },
    ),
    { dx: 0.75, dy: 2.25, snappedX: true, snappedY: true },
  );
  assert.deepEqual(
    snapMoveDeltaToPixelGrid(
      { x: 10.25, y: 20.75 },
      1.2,
      2.2,
      { enabled: true, blockX: true },
    ),
    { dx: 1.2, dy: 2.25, snappedX: false, snappedY: true },
  );
  assert.equal(canvasNodeAlwaysSnapsToPixelGrid({ type: 'FRAME' }), true);
  assert.equal(canvasNodeAlwaysSnapsToPixelGrid('SECTION'), true);
  assert.equal(canvasNodeAlwaysSnapsToPixelGrid({ type: 'COMPONENT_SET' }), true);
  assert.equal(canvasNodeAlwaysSnapsToPixelGrid({ type: 'RECTANGLE' }), false);
  assert.deepEqual(
    snapPointToPixelGrid({ x: 1.45, y: 9.51 }, { enabled: false, force: true }),
    { x: 1, y: 10, snappedX: true, snappedY: true },
  );
});

test('geometry snapping aligns axes independently and emits matching smart guides', () => {
  const result = snapVectorPointDeltaToGeometry(
    { x: 10, y: 10 },
    4.6,
    9.7,
    [
      { id: 'b', x: 15, y: 80 },
      { id: 'a', x: 60, y: 20 },
    ],
    { enabled: true, threshold: 0.5 },
  );
  assert.deepEqual(result, {
    dx: 5,
    dy: 10,
    snappedX: true,
    snappedY: true,
    guides: [
      { axis: 'x', value: 15, start: 19.7, end: 80 },
      { axis: 'y', value: 20, start: 15, end: 60 },
    ],
  });
});

test('smart guides only survive when the committed geometry reaches the alignment', () => {
  assert.equal(snapAlignmentMatchesFinalGeometry({ delta: 0 }), true);
  assert.equal(snapAlignmentMatchesFinalGeometry({ delta: -0.00005 }), true);
  assert.equal(snapAlignmentMatchesFinalGeometry({ delta: 2.98 }), false);
  assert.equal(snapAlignmentMatchesFinalGeometry(null), false);
});

test('geometry snapping obeys its preference and the Control temporary override', () => {
  const args = [
    { x: 10, y: 10 },
    4.8,
    0,
    [{ id: 'candidate', x: 15, y: 10 }],
  ];
  assert.deepEqual(
    snapVectorPointDeltaToGeometry(...args, { enabled: false, threshold: 1 }),
    { dx: 4.8, dy: 0, guides: [], snappedX: false, snappedY: false },
  );
  assert.deepEqual(
    snapVectorPointDeltaToGeometry(...args, {
      enabled: true,
      temporaryDisabled: true,
      threshold: 1,
    }),
    { dx: 4.8, dy: 0, guides: [], snappedX: false, snappedY: false },
  );
});

test('vector point inspector world coordinates match the geometry snap guides', () => {
  const node = { x: 4661, y: 804 };
  const snapped = snapVectorPointDeltaToGeometry(
    { x: 4661, y: 804 },
    371.2,
    232.2,
    [{ id: 'opposite-anchor', x: 5034, y: 1038 }],
    { enabled: true, threshold: 2 },
  );
  const localPoint = {
    x: snapped.dx,
    y: snapped.dy,
  };
  const inspector = vectorPointInspectorCoordinates(node, [localPoint]);
  assert.deepEqual(inspector, { x: 5034, y: 1038 });
  assert.equal(
    inspector.x,
    snapped.guides.find((guide) => guide.axis === 'x')?.value,
  );
  assert.equal(
    inspector.y,
    snapped.guides.find((guide) => guide.axis === 'y')?.value,
  );
});

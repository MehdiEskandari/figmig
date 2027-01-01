import test from 'node:test';
import assert from 'node:assert/strict';

import {
  bendEditableVectorSegment,
  closestEditableVectorSegmentAmount,
  cutEditableVectorSegment,
  deleteEditableVectorAnchors,
  editableVectorAnchorHandleIndices,
  editableVectorAnchorModel,
  insertEditableVectorAnchor,
  joinEditableVectorSelection,
  mirroredEditableVectorHandleMoves,
  visibleEditableVectorPointIndices,
} from './document-vector-point-operations.js';

function lineGeometry() {
  return {
    closed: false,
    segments: [
      { command: 'M', end: { x: 0, y: 0 } },
      { command: 'L', start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
      { command: 'L', start: { x: 100, y: 0 }, end: { x: 100, y: 100 } },
    ],
    handles: [
      { kind: 'anchor', segmentIndex: 0, pointKey: 'end', x: 0, y: 0 },
      { kind: 'anchor', segmentIndex: 1, pointKey: 'end', x: 100, y: 0 },
      { kind: 'anchor', segmentIndex: 2, pointKey: 'end', x: 100, y: 100 },
    ],
  };
}

function curveGeometry() {
  return {
    closed: false,
    segments: [
      { command: 'M', end: { x: 0, y: 0 } },
      { command: 'C', start: { x: 0, y: 0 }, control1: { x: 30, y: 0 }, control2: { x: 70, y: 100 }, end: { x: 100, y: 100 } },
      { command: 'C', start: { x: 100, y: 100 }, control1: { x: 130, y: 100 }, control2: { x: 170, y: 0 }, end: { x: 200, y: 0 } },
    ],
    handles: [
      { kind: 'anchor', segmentIndex: 0, pointKey: 'end', x: 0, y: 0 },
      { kind: 'control-in', segmentIndex: 1, pointKey: 'control1', x: 30, y: 0 },
      { kind: 'control-out', segmentIndex: 1, pointKey: 'control2', x: 70, y: 100 },
      { kind: 'anchor', segmentIndex: 1, pointKey: 'end', x: 100, y: 100 },
      { kind: 'control-in', segmentIndex: 2, pointKey: 'control1', x: 130, y: 100 },
      { kind: 'control-out', segmentIndex: 2, pointKey: 'control2', x: 170, y: 0 },
      { kind: 'anchor', segmentIndex: 2, pointKey: 'end', x: 200, y: 0 },
    ],
  };
}

function compoundCurveGeometry() {
  return {
    closed: true,
    compound: true,
    segments: [
      { command: 'M', end: { x: 0, y: 0 } },
      { command: 'C', start: { x: 0, y: 0 }, control1: { x: 3, y: -3 }, control2: { x: 7, y: -3 }, end: { x: 10, y: 0 } },
      { command: 'Z' },
      { command: 'M', end: { x: 20, y: 0 } },
      { command: 'C', start: { x: 20, y: 0 }, control1: { x: 23, y: 3 }, control2: { x: 27, y: 3 }, end: { x: 30, y: 0 } },
      { command: 'Z' },
    ],
    handles: [
      { kind: 'anchor', segmentIndex: 0, pointKey: 'end', x: 0, y: 0 },
      { kind: 'control-in', segmentIndex: 1, pointKey: 'control1', x: 3, y: -3 },
      { kind: 'control-out', segmentIndex: 1, pointKey: 'control2', x: 7, y: -3 },
      { kind: 'anchor', segmentIndex: 1, pointKey: 'end', x: 10, y: 0 },
      { kind: 'anchor', segmentIndex: 3, pointKey: 'end', x: 20, y: 0 },
      { kind: 'control-in', segmentIndex: 4, pointKey: 'control1', x: 23, y: 3 },
      { kind: 'control-out', segmentIndex: 4, pointKey: 'control2', x: 27, y: 3 },
      { kind: 'anchor', segmentIndex: 4, pointKey: 'end', x: 30, y: 0 },
    ],
  };
}

test('anchor model keeps handle ownership and anchor indices stable', () => {
  const model = editableVectorAnchorModel(curveGeometry());
  assert.equal(model.anchors.length, 3);
  assert.equal(model.handleToAnchor.get(2), 1);
  assert.equal(model.handleToAnchor.get(4), 1);
  assert.deepEqual(editableVectorAnchorHandleIndices(curveGeometry()), [0, 3, 6]);
});

test('point chrome keeps all anchors visible but scopes bezier controls to selected anchors', () => {
  const geometry = curveGeometry();
  assert.deepEqual(
    [...visibleEditableVectorPointIndices(geometry, [])],
    [0, 3, 6],
  );
  assert.deepEqual(
    [...visibleEditableVectorPointIndices(geometry, [0])],
    [0, 1, 3, 6],
  );
  assert.deepEqual(
    [...visibleEditableVectorPointIndices(geometry, [3])],
    [0, 2, 3, 4, 6],
  );
  assert.deepEqual(
    [...visibleEditableVectorPointIndices(geometry, [4])],
    [0, 2, 3, 4, 6],
  );
});

test('compound path selection cannot leak controls from a different subpath', () => {
  const geometry = compoundCurveGeometry();
  assert.deepEqual(
    [...visibleEditableVectorPointIndices(geometry, [0])],
    [0, 1, 3, 4, 7],
  );
  assert.deepEqual(
    [...visibleEditableVectorPointIndices(geometry, [4])],
    [0, 3, 4, 5, 7],
  );
});

test('inserting on a straight segment creates a selected midpoint anchor', () => {
  const result = insertEditableVectorAnchor(lineGeometry(), 1, 0.25);
  assert.equal(result.selectedAnchorOrdinal, 1);
  assert.match(result.path, /^M 0 0 L 25 0 L 100 0 L 100 100$/);
});

test('inserting on a cubic uses de Casteljau splitting', () => {
  const result = insertEditableVectorAnchor(curveGeometry(), 1, 0.5);
  assert.equal(result.selectedAnchorOrdinal, 1);
  assert.match(result.path, /C 15 0 32\.5 25 50 50 C 67\.5 75 85 100 100 100/);
});

test('delete reconnects while delete-and-heal retains surrounding curve handles', () => {
  const plain = deleteEditableVectorAnchors(curveGeometry(), [3]);
  const healed = deleteEditableVectorAnchors(curveGeometry(), [3], { heal: true });
  assert.match(plain.path, /^M 0 0 L 200 0$/);
  assert.match(healed.path, /^M 0 0 C 30 0 170 0 200 0$/);
});

test('delete refuses to leave an invalid path', () => {
  assert.equal(deleteEditableVectorAnchors(lineGeometry(), [0, 1]), null);
});

test('mirrored handle moves preserve angle or angle and length', () => {
  const geometry = curveGeometry();
  const angle = mirroredEditableVectorHandleMoves(geometry, 4, { x: 100, y: 140 }, 'ANGLE');
  assert.equal(angle.get(4).localY, 140);
  assert.ok(Math.abs(angle.get(2).localX - 100) < 0.001);
  assert.ok(Math.abs(angle.get(2).localY - 70) < 0.001);
  const exact = mirroredEditableVectorHandleMoves(geometry, 4, { x: 100, y: 140 }, 'ANGLE_AND_LENGTH');
  assert.ok(Math.abs(exact.get(2).localY - 60) < 0.001);
});

test('closest segment amount follows the pointer instead of forcing the midpoint', () => {
  const amount = closestEditableVectorSegmentAmount(lineGeometry(), 1, { x: 82, y: 6 });
  assert.ok(amount > 0.75 && amount < 0.9);
});

test('bend inserts a smooth anchor and follows the dragged point', () => {
  const result = bendEditableVectorSegment(lineGeometry(), 1, 0.5, { x: 50, y: 30 });
  assert.equal(result.selectedAnchorOrdinal, 1);
  assert.deepEqual(result.point, { x: 50, y: 30 });
  assert.match(result.path, /^M 0 0 C 0 0 27\.5 30 50 30 C 72\.5 30 100 0 100 0 L 100 100$/);
});

test('cut splits an open path into two valid paths at the chosen amount', () => {
  const result = cutEditableVectorSegment(lineGeometry(), 1, 0.25);
  assert.equal(result.topology, 'split-open-path');
  assert.deepEqual(result.paths, ['M 0 0 L 25 0', 'M 25 0 L 100 0 L 100 100']);
});

test('cut opens a closed contour at the new cut point', () => {
  const closed = lineGeometry();
  closed.closed = true;
  closed.segments.push({ command: 'L', start: { x: 100, y: 100 }, end: { x: 0, y: 0 } }, { command: 'Z' });
  closed.handles.push({ kind: 'anchor', segmentIndex: 3, pointKey: 'end', x: 0, y: 0 });
  const result = cutEditableVectorSegment(closed, 1, 0.5);
  assert.equal(result.topology, 'open-closed-contour');
  assert.match(result.paths[0], /^M 50 0 L 100 0 L 100 100 L 0 0 L 50 0$/);
  assert.deepEqual(result.selectedAnchorOrdinals, [0, 4]);
});

test('join closes one open path only when both endpoints are selected', () => {
  const joined = joinEditableVectorSelection(lineGeometry(), [0, 2]);
  assert.match(joined.path, /^M 0 0 L 100 0 L 100 100 Z$/);
  assert.equal(joinEditableVectorSelection(lineGeometry(), [0, 1]), null);
  const closed = lineGeometry();
  closed.closed = true;
  assert.equal(joinEditableVectorSelection(closed, [0, 2]), null);
});

test('smooth join creates cubic seam handles at both open endpoints', () => {
  const joined = joinEditableVectorSelection(lineGeometry(), [0, 2], { smooth: true });
  assert.match(joined.path, /C /);
  assert.ok(joined.anchors[0].controlIn);
  assert.ok(joined.anchors.at(-1).controlOut);
});

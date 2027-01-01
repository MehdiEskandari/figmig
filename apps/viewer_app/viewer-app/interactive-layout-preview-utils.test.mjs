import assert from 'node:assert/strict';
import test from 'node:test';

import {
  interactiveLayoutPreviewGeometryDeltas,
  interactiveLayoutPreviewRecordChangesAreGeometryOnly,
  translatedLayoutPreviewTransform,
} from './interactive-layout-preview-utils.js';

const equivalent = (left, right) => JSON.stringify(left) === JSON.stringify(right);

test('accepts cloned paint records only when their values remain equal', () => {
  const previousRecord = {
    id: 'frame',
    x: 10,
    y: 20,
    height: 100,
    itemSpacing: 8,
    layoutSizingVertical: 'HUG',
    fills: [{ type: 'SOLID', color: '#fff' }],
  };
  assert.equal(interactiveLayoutPreviewRecordChangesAreGeometryOnly([{
    previousRecord,
    record: {
      ...previousRecord,
      y: 22,
      height: 102,
      itemSpacing: 10,
      layoutSizingVertical: 'FIXED',
      fills: [{ type: 'SOLID', color: '#fff' }],
    },
  }], equivalent), true);
  assert.equal(interactiveLayoutPreviewRecordChangesAreGeometryOnly([{
    previousRecord,
    record: {
      ...previousRecord,
      y: 22,
      fills: [{ type: 'SOLID', color: '#000' }],
    },
  }], equivalent), false);
});

test('fails closed for structure changes and bounds excessive resize fanout', () => {
  const previous = [
    { id: 'root', x: 0, y: 0, width: 100, height: 100 },
    { id: 'child', x: 10, y: 10, width: 20, height: 20 },
  ];
  assert.equal(interactiveLayoutPreviewGeometryDeltas(previous, [previous[0]]), null);
  assert.equal(interactiveLayoutPreviewGeometryDeltas(previous, [
    { ...previous[0], height: 110 },
    { ...previous[1], height: 21 },
  ], { maxResizedNodes: 1 }), null);
});

test('returns exact move deltas and the bounded resized node list', () => {
  const result = interactiveLayoutPreviewGeometryDeltas([
    { id: 'root', x: 0, y: 0, width: 100, height: 100 },
    { id: 'child', x: 10, y: 10, width: 20, height: 20 },
  ], [
    { id: 'root', x: 0, y: 0, width: 100, height: 104 },
    { id: 'child', x: 10, y: 14, width: 20, height: 20 },
  ]);
  assert.deepEqual(result.resizedIds, ['root']);
  assert.deepEqual(result.entries.map(({ id, dx, dy, resized }) => ({ id, dx, dy, resized })), [
    { id: 'root', dx: 0, dy: 0, resized: true },
    { id: 'child', dx: 0, dy: 4, resized: false },
  ]);
});

test('translates only the simple SVG wrapper transform contract', () => {
  assert.equal(translatedLayoutPreviewTransform('translate(32 86)', 0, 4), 'translate(32 90)');
  assert.equal(translatedLayoutPreviewTransform('translate(32, 86)', -2.5, 0.25), 'translate(29.5 86.25)');
  assert.equal(translatedLayoutPreviewTransform('matrix(1 0 0 1 32 86)', 0, 4), '');
});

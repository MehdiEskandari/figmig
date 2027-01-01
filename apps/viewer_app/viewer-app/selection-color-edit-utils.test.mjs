import test from 'node:test';
import assert from 'node:assert/strict';
import { selectionColorDirectUsages, applySelectionColorPaintMutation } from './selection-color-edit-utils.js';

const paint = (color, opacity = 1) => ({ type: 'SOLID', color, opacity, visible: true, blendMode: 'NORMAL' });
const usage = (nodeId, collection = 'fills', paintIndex = 0, owner = 'document') => ({ owner, nodeId, collection, paintIndex });

test('a color shared across fills and strokes edits only its actual slots and detaches only changed collections', () => {
  const a = { id: 'a', width: 100, fills: [paint('#123456'), paint('#654321')], strokes: [paint('#123456')], fillStyleRef: 'fill-style', strokeStyleRef: 'stroke-style' };
  const before = structuredClone(a);
  const usages = [usage('a'), usage('a', 'strokes'), usage('b')];
  const next = applySelectionColorPaintMutation(a, 'document', 'a', usages, (p) => ({ ...p, color: '#ABCDEF' }));
  assert.equal(next.fills[0].color, '#ABCDEF');
  assert.equal(next.fills[1], a.fills[1]);
  assert.equal(next.strokes[0].color, '#ABCDEF');
  assert.equal(next.fillStyleRef, null);
  assert.equal(next.strokeStyleRef, null);
  assert.equal(next.width, 100);
  assert.deepEqual(a, before);
});

test('a same-id local record and a non-consumer document record cannot be recolored', () => {
  const node = { id: 'a', fills: [paint('#123456')], strokes: [paint('#654321')], strokeStyleRef: 'stroke' };
  const usages = [usage('a')];
  assert.equal(applySelectionColorPaintMutation(node, 'local', 'a', usages, (p) => ({ ...p, opacity: .4 })), node);
  assert.equal(applySelectionColorPaintMutation(node, 'document', 'b', usages, (p) => ({ ...p, opacity: .4 })), node);
  const next = applySelectionColorPaintMutation(node, 'document', 'a', usages, (p) => ({ ...p, opacity: .4 }));
  assert.equal(next.fills[0].opacity, .4);
  assert.equal(next.strokes, node.strokes);
  assert.equal(next.strokeStyleRef, 'stroke');
});

test('equal edits and absent slots stay no-ops without detaching styles or growing stacks', () => {
  const node = { id: 'a', fills: [paint('#123456')], fillStyleRef: 'style' };
  assert.equal(applySelectionColorPaintMutation(node, 'document', 'a', [usage('a')], (p) => p), node);
  assert.equal(applySelectionColorPaintMutation(node, 'document', 'a', [usage('a', 'fills', 2)], (p) => ({ ...p, opacity: .4 })), node);
});

test('a virtual instance occurrence makes the entire direct writer ineligible, including a shared concrete master', () => {
  assert.deepEqual(selectionColorDirectUsages({ usages: [usage('a'), { ...usage('master'), virtual: true }] }), []);
  assert.deepEqual(selectionColorDirectUsages({ usages: [{ ...usage('a'), collection: '__proto__' }] }), []);
  assert.deepEqual(selectionColorDirectUsages({ usages: [usage('a'), usage('a')] }), [usage('a')]);
  const node = { id: 'master', fills: [paint('#123456')] };
  assert.equal(applySelectionColorPaintMutation(node, 'document', 'master', [{ ...usage('master'), virtual: true }], (p) => ({ ...p, opacity: .4 })), node);
});

test('a traversal-truncated palette cannot admit a partial edit of the visible consumers', () => {
  assert.deepEqual(selectionColorDirectUsages({ incompleteScope: true, usages: [usage('a')] }), []);
});

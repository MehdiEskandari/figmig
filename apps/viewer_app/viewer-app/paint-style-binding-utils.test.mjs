import assert from 'node:assert/strict';
import test from 'node:test';

import { nodeWithDetachedPaintStyle } from './paint-style-binding-utils.js';

test('direct Fill and Stroke edits preserve paints while clearing only their linked style identity', () => {
  const node = {
    id: 'consumer',
    fillStyleRef: { nodeId: 'fill-style' },
    fillStyleName: 'Surface/Default',
    strokeStyleRef: { nodeId: 'stroke-style' },
    strokeStyleName: 'Border/Default',
    fills: [{ type: 'SOLID', color: 'rgba(1, 2, 3, 1)' }],
    strokes: [{ type: 'SOLID', color: 'rgba(4, 5, 6, 1)' }],
  };
  const editedFills = [{ type: 'SOLID', color: 'rgba(7, 8, 9, 1)' }];
  const fillDetached = nodeWithDetachedPaintStyle(node, 'fills', editedFills);

  assert.equal(fillDetached.fillStyleRef, null);
  assert.equal(fillDetached.fillStyleName, '');
  assert.equal(fillDetached.strokeStyleRef, node.strokeStyleRef);
  assert.equal(fillDetached.strokeStyleName, node.strokeStyleName);
  assert.equal(fillDetached.fills, editedFills);

  const editedStrokes = [{ type: 'SOLID', color: 'rgba(10, 11, 12, 1)' }];
  const strokeDetached = nodeWithDetachedPaintStyle(fillDetached, 'strokes', editedStrokes);
  assert.equal(strokeDetached.strokeStyleRef, null);
  assert.equal(strokeDetached.strokeStyleName, '');
  assert.equal(strokeDetached.strokes, editedStrokes);
});

test('unlinked paint edits do not add empty style metadata', () => {
  const node = { id: 'plain', fills: [] };
  const edited = nodeWithDetachedPaintStyle(node, 'fills', [{
    type: 'SOLID',
    color: 'rgba(255, 255, 255, 1)',
  }]);

  assert.equal(Object.hasOwn(edited, 'fillStyleRef'), false);
  assert.equal(Object.hasOwn(edited, 'fillStyleName'), false);
});

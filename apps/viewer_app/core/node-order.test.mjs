import assert from 'node:assert/strict';
import test from 'node:test';

import { createNodeOrderUtils } from './node-order.js';

test('node order utils compare by parent-relative path and fallback coordinates', () => {
  const nodeById = new Map([
    ['page', { id: 'page', parentId: null, pageId: 'page', index: 0 }],
    ['root', { id: 'root', parentId: 'page', pageId: 'page', index: 0 }],
    ['left', { id: 'left', parentId: 'root', pageId: 'page', index: 0 }],
    ['right', { id: 'right', parentId: 'root', pageId: 'page', index: 1 }],
    ['deep', { id: 'deep', parentId: 'right', pageId: 'page', index: 0, y: 16, x: 4 }],
    ['virtual', { id: 'virtual', pageId: 'page', virtualOrderPath: ['idx:00000000', 'idx:00000001'] }],
  ]);

  const { compareNodeTreeOrder, orderPathForNode, comparePositionValue, renderOrderComparatorWithAncestorPriority } = createNodeOrderUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
  });
  const left = nodeById.get('left');
  const right = nodeById.get('right');
  const deep = nodeById.get('deep');
  const root = nodeById.get('root');
  const virtual = nodeById.get('virtual');

  assert.equal(compareNodeTreeOrder(left, right) < 0, true);
  assert.equal(compareNodeTreeOrder(right, deep) < 0, true);
  assert.equal(comparePositionValue('a', 'b'), -1);
  assert.equal(comparePositionValue(undefined, 'x'), 1);
  assert.deepEqual(orderPathForNode(virtual), ['idx:00000000', 'idx:00000001']);

  const byRenderOrder = renderOrderComparatorWithAncestorPriority(nodeById);
  assert.equal(byRenderOrder(deep, root), 1);
  assert.equal(byRenderOrder(left, deep), -1);
  assert.equal(compareNodeTreeOrder(deep, deep), 0);
});

test('node order utils respect virtual root fallback path and ancestor relationship', () => {
  const fallback = new Map([
    ['fallback-root', { id: 'fallback-root', parentId: 'ghost' }],
    ['ghost', { id: 'ghost', parentId: null }],
  ]);
  const getNodeById = (nodeId) => fallback.get(nodeId);
  const { renderOrderComparatorWithAncestorPriority } = createNodeOrderUtils({ getNodeById });
  const comparator = renderOrderComparatorWithAncestorPriority(fallback);
  assert.equal(comparator(
    fallback.get('fallback-root'),
    fallback.get('ghost'),
  ) > 0, true);
});

test('render order reverses sibling subtrees under one configured paint parent', () => {
  const nodes = new Map([
    ['page', { id: 'page', parentId: null, pageId: 'page', index: 0 }],
    ['frame', { id: 'frame', parentId: 'page', pageId: 'page', index: 0, reverse: true }],
    ['first', { id: 'first', parentId: 'frame', pageId: 'page', index: 0 }],
    ['first-child', { id: 'first-child', parentId: 'first', pageId: 'page', index: 0 }],
    ['last', { id: 'last', parentId: 'frame', pageId: 'page', index: 1 }],
    ['last-child', { id: 'last-child', parentId: 'last', pageId: 'page', index: 0 }],
  ]);
  const { renderOrderComparatorWithAncestorPriority } = createNodeOrderUtils({
    getNodeById: (id) => nodes.get(id),
  });
  const comparator = renderOrderComparatorWithAncestorPriority(nodes, {
    reverseChildrenForNode: (node) => node.reverse === true,
  });

  assert.equal(comparator(nodes.get('first'), nodes.get('last')) > 0, true);
  assert.equal(comparator(nodes.get('first-child'), nodes.get('last-child')) > 0, true);
  assert.equal(comparator(nodes.get('first'), nodes.get('first-child')) < 0, true);
});

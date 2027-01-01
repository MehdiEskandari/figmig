import assert from 'node:assert/strict';
import test from 'node:test';

import { createNodeDepthUtils } from './node-depth.js';

test('node depth utility uses page boundaries to stop recursion', () => {
  const nodeById = new Map([
    ['page', { id: 'page', parentId: null, pageId: 'page' }],
    ['container', { id: 'container', parentId: 'page', pageId: 'page' }],
    ['child', { id: 'child', parentId: 'container', pageId: 'page' }],
    ['grandchild', { id: 'grandchild', parentId: 'child', pageId: 'page' }],
    ['orphan', { id: 'orphan', parentId: 'missing-parent', pageId: 'page' }],
  ]);

  const { nodeDepth } = createNodeDepthUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
  });

  assert.equal(nodeDepth('page'), 0);
  assert.equal(nodeDepth('container'), 0);
  assert.equal(nodeDepth('child'), 1);
  assert.equal(nodeDepth('grandchild'), 2);
  assert.equal(nodeDepth('orphan'), 1);
});

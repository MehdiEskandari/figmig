import assert from 'node:assert/strict';
import test from 'node:test';

import { nativeFrameCreationParentId } from './native-frame-creation-utils.js';

const nodes = new Map([
  ['cover', { id: 'cover', parentId: 'page', layoutMode: 'NONE' }],
  ['title', { id: 'title', parentId: 'cover', layoutMode: 'VERTICAL' }],
  ['variables', { id: 'variables', parentId: 'title', layoutMode: 'HORIZONTAL' }],
  ['icon', { id: 'icon', parentId: 'variables', layoutMode: 'NONE' }],
]);
const options = {
  nodeById: nodes,
  pageId: 'page',
  isAutoLayout: (node) => ['VERTICAL', 'HORIZONTAL'].includes(node?.layoutMode),
};

test('Frame gesture resolves to the shared outer Auto Layout container', () => {
  assert.equal(nativeFrameCreationParentId('variables', 'cover', options), 'title');
  assert.equal(nativeFrameCreationParentId('icon', 'title', options), 'title');
});

test('Frame gesture stays in the inner Auto Layout when its extent fits there', () => {
  assert.equal(nativeFrameCreationParentId('icon', 'variables', options), 'variables');
});

test('Frame gesture falls back to its extent owner outside Auto Layout', () => {
  assert.equal(nativeFrameCreationParentId('cover', 'cover', options), 'cover');
  assert.equal(nativeFrameCreationParentId('page', 'page', options), 'page');
});

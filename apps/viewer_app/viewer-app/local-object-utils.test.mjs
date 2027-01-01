import assert from 'node:assert/strict';
import test from 'node:test';

import './parent-resolution-utils.test.mjs';
import './native-node-default-utils.test.mjs';

import { createLocalObjectUtils } from './local-object-utils.js';

function createUtils(overrides = {}) {
  const setLocalObjectsCalls = [];
  const state = {
    localObjects: [
      { id: 'local-root', pageId: 'page-a', kind: 'frame', width: 100, height: 100 },
      { id: 'local-child', pageId: 'page-a', kind: 'rectangle', parentId: 'local-root', width: 40, height: 40 },
      { id: 'local-grand', pageId: 'page-a', kind: 'ellipse', parentId: 'local-child', width: 10, height: 10 },
      { id: 'local-sibling', pageId: 'page-a', kind: 'line', width: 20, height: 20 },
      { id: 'other', pageId: 'page-b', kind: 'frame', width: 10, height: 10 },
    ],
    ...overrides.state,
  };

  const nodeById = new Map([
    ['doc-root', { id: 'doc-root', pageId: 'page-a', visible: true, locked: false, parentId: 'doc-page' }],
    ['doc-page', { id: 'doc-page', pageId: 'page-a', visible: false, locked: true }],
  ]);

  const depthById = new Map([
    ['doc-page', 0],
    ['doc-root', 1],
  ]);

  const setLocalObjects = (nextLocalObjects) => {
    state.localObjects = nextLocalObjects;
    setLocalObjectsCalls.push(nextLocalObjects);
  };

  const utils = createLocalObjectUtils({
    state,
    nodeById,
    setLocalObjects,
    nodeDepth: (id) => depthById.get(id) || 0,
    layerTreeLocalId: (id) => `layer-local:${id}`,
    currentPage: () => ({ id: 'page-a' }),
    ...overrides.createUtils,
  });

  return {
    state,
    nodeById,
    depthById,
    setLocalObjectsCalls,
    ...utils,
  };
}

test('sanitizeLocalObjectParentId trims whitespace and excludes self links', () => {
  const { sanitizeLocalObjectParentId } = createUtils();
  assert.equal(sanitizeLocalObjectParentId('  parent-id  ', 'object'), 'parent-id');
  assert.equal(sanitizeLocalObjectParentId(' object ', 'object'), null);
  assert.equal(sanitizeLocalObjectParentId('', 'object'), null);
});

test('local object lookup helpers find by id and page', () => {
  const { localObjectForId, localObjectLookupForPage } = createUtils();
  assert.equal(localObjectForId('local-child').id, 'local-child');
  assert.equal(localObjectForId('missing'), null);
  assert.deepEqual(
    [...localObjectLookupForPage('page-a').keys()].sort(),
    ['local-child', 'local-grand', 'local-root', 'local-sibling'].sort(),
  );
});

test('localObjectBranchIds and removeLocalObjectBranch handle descendant chains', () => {
  const { localObjectBranchIds, removeLocalObjectBranch, state } = createUtils();
  const branch = localObjectBranchIds('local-root');
  assert.deepEqual(branch.sort(), ['local-root', 'local-child', 'local-grand'].sort());
  const removed = removeLocalObjectBranch('local-child');
  assert.equal(removed, true);
  assert.equal(state.localObjects.some((item) => item.id === 'local-child'), false);
  assert.equal(state.localObjects.some((item) => item.id === 'local-grand'), false);
});

test('effective visibility respects local and document ancestors', () => {
  const { localObjectForId, localObjectEffectivelyVisible, localObjectEffectivelyLocked, localObjectSelectableForMove } = createUtils({
    state: {
      localObjects: [
        { id: 'child-hidden', pageId: 'page-a', parentId: 'doc-root', visible: true },
        { id: 'child-locked', pageId: 'page-a', parentId: 'doc-root', locked: true },
        { id: 'ancestor-locked', pageId: 'page-a', parentId: 'local-parent', locked: true },
        { id: 'local-parent', pageId: 'page-a', parentId: 'doc-root', locked: false },
      ],
    },
  });

  const hiddenByDoc = localObjectForId('child-hidden');
  assert.equal(localObjectEffectivelyVisible(hiddenByDoc), false);
  const lockedByLocal = localObjectForId('child-locked');
  assert.equal(localObjectEffectivelyLocked(lockedByLocal), true);
  const lockedByAncestor = localObjectForId('ancestor-locked');
  assert.equal(localObjectEffectivelyLocked(lockedByAncestor), true);
  assert.equal(localObjectSelectableForMove(lockedByAncestor), false);
});

test('localObjectContainerDepth includes local and document ancestors', () => {
  const { localObjectForId, localObjectContainerDepth } = createUtils({
    state: {
      localObjects: [
        { id: 'a', pageId: 'page-a', kind: 'frame', parentId: 'doc-root' },
        { id: 'b', pageId: 'page-a', kind: 'rectangle', parentId: 'a' },
      ],
    },
  });

  assert.equal(localObjectContainerDepth(localObjectForId('b')), 3);
});

test('resolvedLocalObjectLayerParentId prioritizes local layer parent ids', () => {
  const { resolvedLocalObjectLayerParentId, localObjectForId } = createUtils({
    state: {
      localObjects: [
        { id: 'local-frame', pageId: 'page-a', kind: 'frame', parentId: 'doc-root' },
        { id: 'local-child', pageId: 'page-a', kind: 'rectangle', parentId: 'local-frame' },
        { id: 'local-doc-parent', pageId: 'page-a', kind: 'rectangle', parentId: 'doc-root' },
      ],
      // include a doc root so parent lookup resolves
    },
  });
  const localChild = localObjectForId('local-child');
  const localDocChild = localObjectForId('local-doc-parent');

  assert.equal(resolvedLocalObjectLayerParentId(localChild), 'layer-local:local-frame');
  assert.equal(resolvedLocalObjectLayerParentId(localDocChild), null);
});

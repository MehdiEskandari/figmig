import assert from 'node:assert/strict';
import test from 'node:test';

import { createVisibilityLockUtils } from './visibility-lock-utils.js';

test('user-visible pages are filtered and sorted by page order helper', () => {
  const pages = [
    { id: 'page-2', name: 'B' },
    { id: 'page-1', name: 'A' },
    { id: 'page-3', name: 'C' },
  ];
  const visibleMap = new Map([
    ['page-2', { id: 'page-2', visible: false }],
    ['page-3', { id: 'page-3', visible: true }],
  ]);

  const { isUserVisiblePage, userVisiblePages } = createVisibilityLockUtils({
    getNodeById: (nodeId) => visibleMap.get(nodeId),
    getPages: () => pages,
    sortPagesLikeFigma: (input) => [...input].sort((left, right) => (
      String(left?.name || '').localeCompare(String(right?.name || ''))
    )),
  });

  assert.equal(isUserVisiblePage({ id: 'page-1' }), true);
  assert.equal(isUserVisiblePage({ id: 'page-2' }), false);
  assert.deepEqual(
    userVisiblePages().map((page) => page.id),
    ['page-1', 'page-3'],
  );
});

test('page metadata can hide a page even while its canvas record remains visible', () => {
  const pages = [
    { id: 'page-visible', name: 'Visible' },
    { id: 'page-hidden', name: 'Hidden', visible: false },
  ];
  const pageNodes = new Map([
    ['page-visible', { id: 'page-visible', visible: true }],
    ['page-hidden', { id: 'page-hidden', visible: true }],
  ]);
  const { isUserVisiblePage, userVisiblePages } = createVisibilityLockUtils({
    getNodeById: (nodeId) => pageNodes.get(nodeId),
    getPages: () => pages,
  });

  assert.equal(isUserVisiblePage(pages[0]), true);
  assert.equal(isUserVisiblePage(pages[1]), false);
  assert.deepEqual(userVisiblePages().map((page) => page.id), ['page-visible']);
});

test('user-visible page ordering resolves decoded positions from page nodes', () => {
  const pages = [
    { id: 'templates', name: '📱 Templates' },
    { id: 'thumbnail', name: '🖼 File Thumbnail' },
    { id: 'support', name: '🙏 Support This Project' },
  ];
  const pageNodes = new Map([
    ['templates', { id: 'templates', visible: true, parentPosition: '~ k' }],
    ['thumbnail', { id: 'thumbnail', visible: true, parentPosition: '~ 1' }],
    ['support', { id: 'support', visible: true, parentPosition: '~ C' }],
  ]);
  const { userVisiblePages } = createVisibilityLockUtils({
    getNodeById: (nodeId) => pageNodes.get(nodeId),
    getPages: () => pages,
    sortPagesLikeFigma: (input, options) => [...input].sort((left, right) => {
      const leftPosition = String(options.resolvePagePosition(left));
      const rightPosition = String(options.resolvePagePosition(right));
      return leftPosition < rightPosition ? -1 : leftPosition > rightPosition ? 1 : 0;
    }),
  });

  const sorted = userVisiblePages();
  assert.deepEqual(sorted.map((page) => page.id), ['thumbnail', 'support', 'templates']);
  assert.equal(sorted[0], pages[1]);
});

test('visibility state resolves variable bindings and inherited ancestor visibility', () => {
  const nodeMap = new Map([
    ['parent', { id: 'parent', parentId: null, visible: false }],
    ['child', { id: 'child', parentId: 'parent', visible: true }],
    ['master', { id: 'master', parentId: null, visible: false }],
  ]);

  const { nodeWithResolvedVisibility, nodeVisibilityState, nodeEffectivelyVisible, nodeLockState } = createVisibilityLockUtils({
    getNodeById: (nodeId) => nodeMap.get(nodeId),
    resolveNodeVariablePaints: (node) => {
      if (!node?.variableBindings?.length) {
        return node;
      }
      return { ...node, visible: false };
    },
  });

  const variableNode = { id: 'child-variable', visible: true, variableBindings: [{ field: 'VISIBLE' }] };
  assert.equal(nodeWithResolvedVisibility(variableNode).visible, false);
  assert.equal(nodeVisibilityState(variableNode).effectiveVisible, false);

  const hiddenFromParent = nodeVisibilityState(nodeMap.get('child'));
  assert.equal(hiddenFromParent.effectiveVisible, false);
  assert.equal(hiddenFromParent.hiddenAncestorId, 'parent');
  const instanceGhost = { id: 'instance-ghost', parentId: null, originInstanceId: 'master' };
  assert.equal(nodeVisibilityState(instanceGhost).effectiveVisible, false);
  assert.equal(nodeVisibilityState(instanceGhost).hiddenAncestorId, 'master');
  assert.equal(nodeEffectivelyVisible(nodeMap.get('child')), false);
  assert.equal(nodeLockState(nodeMap.get('child')).effectiveLocked, false);
});

test('lock state is inherited from ancestors and resolves owner defaults for missing instances', () => {
  const nodeMap = new Map([
    ['parent', { id: 'parent', parentId: null, locked: true }],
    ['child', { id: 'child', parentId: 'parent', locked: false }],
    ['master', { id: 'master', parentId: null, locked: true }],
  ]);

  const { nodeLockState, nodeEffectivelyLocked } = createVisibilityLockUtils({
    getNodeById: (nodeId) => nodeMap.get(nodeId),
  });

  const inheritedFromParent = nodeLockState(nodeMap.get('child'));
  assert.equal(inheritedFromParent.effectiveLocked, true);
  assert.equal(inheritedFromParent.lockedAncestorId, 'parent');
  const instanceGhost = { id: 'instance-ghost', parentId: null, originInstanceId: 'master' };
  assert.equal(nodeEffectivelyLocked(instanceGhost), true);
  assert.equal(nodeEffectivelyLocked(nodeMap.get('parent')), true);
});

test('layer node state resolves ancestors from override lookup and defaults to direct settings', () => {
  const root = { id: 'root', parentId: null, visible: false, locked: false };
  const child = { id: 'child', parentId: 'root', visible: true, locked: false };
  const fallbackMap = new Map();

  const utils = createVisibilityLockUtils({
    getNodeById: (nodeId) => {
      if (nodeId === 'root') return null;
      return { id: nodeId, parentId: 'root', visible: true, locked: false };
    },
    getPages: () => [],
  });

  assert.equal(utils.layerNodeVisibilityState(child, fallbackMap).effectiveVisible, true);
  assert.equal(utils.layerNodeLockState(child, new Map([['root', root]])).effectiveLocked, false);
  assert.equal(utils.layerNodeVisibilityState(child, new Map([['root', root]])).effectiveVisible, false);
  assert.equal(utils.layerNodeVisibilityState(child, new Map([['root', root]])).hiddenAncestorId, 'root');
});

test('layer visibility resolves variable-bound direct and ancestor state', () => {
  const variableParent = {
    id: 'variable-parent',
    parentId: null,
    visible: true,
    variableBindings: [{ field: 'VISIBLE' }],
  };
  const variableChild = {
    id: 'variable-child',
    parentId: 'variable-parent',
    visible: true,
    variableBindings: [{ field: 'VISIBLE' }],
  };
  const lookup = new Map([
    [variableParent.id, variableParent],
    [variableChild.id, variableChild],
  ]);
  const utils = createVisibilityLockUtils({
    getNodeById: (nodeId) => lookup.get(nodeId) || null,
    resolveNodeVariablePaints: (node) => ({
      ...node,
      visible: false,
    }),
  });

  const direct = utils.layerNodeVisibilityState(variableChild, lookup);
  assert.equal(direct.directVisible, false);
  assert.equal(direct.hiddenAncestorId, 'variable-child');

  const inherited = utils.layerNodeVisibilityState({
    ...variableChild,
    variableBindings: [],
  }, lookup);
  assert.equal(inherited.directVisible, true);
  assert.equal(inherited.inheritedVisible, false);
  assert.equal(inherited.hiddenAncestorId, 'variable-parent');
});

test('imported and local layer records share inherited visibility and lock semantics', () => {
  const importedParent = { id: 'doc-parent', parentId: null, visible: false, locked: true };
  const importedChild = { id: 'doc-child', parentId: 'doc-parent', visible: true, locked: false };
  const importedLookup = new Map([
    [importedParent.id, importedParent],
    [importedChild.id, importedChild],
  ]);
  const localParent = { id: 'local-parent', parentId: null, visible: false, locked: true };
  const localChild = { id: 'local-child', parentId: 'local-parent', visible: true, locked: false };
  const localLookup = new Map([
    [localParent.id, localParent],
    [localChild.id, localChild],
  ]);
  const utils = createVisibilityLockUtils({
    getNodeById: (nodeId) => importedLookup.get(nodeId) || null,
  });

  const importedVisibility = utils.nodeVisibilityState(importedChild);
  const localVisibility = utils.layerNodeVisibilityState(localChild, localLookup);
  assert.equal(importedVisibility.effectiveVisible, false);
  assert.equal(localVisibility.effectiveVisible, false);
  assert.equal(importedVisibility.hiddenAncestorId, 'doc-parent');
  assert.equal(localVisibility.hiddenAncestorId, 'local-parent');

  const importedLock = utils.nodeLockState(importedChild);
  const localLock = utils.layerNodeLockState(localChild, localLookup);
  assert.equal(importedLock.effectiveLocked, true);
  assert.equal(localLock.effectiveLocked, true);
  assert.equal(importedLock.lockedAncestorId, 'doc-parent');
  assert.equal(localLock.lockedAncestorId, 'local-parent');

  assert.equal(utils.layerNodeVisibilityState({ ...localChild, visible: false }, localLookup).hiddenAncestorId, 'local-child');
  assert.equal(utils.layerNodeLockState({ ...localChild, locked: true }, localLookup).lockedAncestorId, 'local-child');
});

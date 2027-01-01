import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createNodeOrderUtils } from '../core/node-order.js';
import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';
import {
  layerDisclosureStateForStorage,
  readLayerDisclosureState,
  sanitizedLayerDisclosureIds,
} from './layer-disclosure-state.js';
import { layerTreeSceneOrderFromPageRoots } from './layer-tree-order-utils.js';
import { createSceneHierarchyModel } from './scene-hierarchy-model.js';

const fixtureUrl = new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
);
const manifest = JSON.parse(await readFile(fixtureUrl, 'utf8'));
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const { compareNodeTreeOrder } = createNodeOrderUtils({
  getNodeById: (nodeId) => nodeById.get(nodeId) || null,
});

function videosPageHierarchy(pageId) {
  const page = manifest.pages.find((entry) => entry.id === pageId);
  assert.ok(page, `Videos page ${pageId} is present`);
  const documentById = new Map(
    manifest.nodes
      .filter((node) => node?.pageId === page.id)
      .map((node) => [node.id, node]),
  );
  const documentChildrenByParent = new Map();
  for (const node of documentById.values()) {
    const parentId = node.parentId || page.id;
    if (!documentChildrenByParent.has(parentId)) {
      documentChildrenByParent.set(parentId, []);
    }
    documentChildrenByParent.get(parentId).push(node.id);
  }
  for (const ids of documentChildrenByParent.values()) {
    ids.sort((left, right) => (
      compareNodeTreeOrder(documentById.get(left), documentById.get(right))
    ));
  }
  return {
    page,
    hierarchy: createSceneHierarchyModel({
      pageId: page.id,
      documentById,
      documentChildrenByParent,
      rootDocumentIds: layerTreeSceneOrderFromPageRoots(page.topLevelIds),
    }),
  };
}

test('Videos Layers keeps decoded root and nested sibling display order', () => {
  const { page, hierarchy } = videosPageHierarchy('1307:1976');

  assert.equal(page.name, '⏯ Do more with video');
  assert.equal(page.topLevelIds.length, 30);
  assert.deepEqual(page.topLevelIds.slice(0, 3), [
    '1307:2362',
    '1307:2343',
    '1307:2326',
  ]);
  assert.deepEqual(
    hierarchy.displayChildKeys().slice(0, 3),
    page.topLevelIds.slice(0, 3).map((id) => `document:${id}`),
  );

  const resourceFrameKey = 'document:1307:2362';
  assert.equal(hierarchy.entry(resourceFrameKey)?.record.name, 'Video in prototypes');
  assert.deepEqual(hierarchy.displayChildKeys(resourceFrameKey), [
    'document:1307:2363',
    'document:1615:2913',
  ]);
  assert.deepEqual(
    hierarchy.displayChildKeys(resourceFrameKey).map((key) => hierarchy.entry(key)?.record.name),
    ['Copy', 'illustration'],
  );
});

test('Videos hidden-page and locked-row metadata remain distinct Layers states', () => {
  const visibility = createVisibilityLockUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId) || null,
    getPages: () => manifest.pages,
  });
  const hiddenPage = nodeById.get('0:2');
  const hiddenLockedRow = nodeById.get('0:69');
  const lockedCopy = nodeById.get('1307:2363');

  assert.deepEqual({
    pageName: hiddenPage?.name,
    visible: hiddenPage?.visible,
    locked: hiddenPage?.locked,
  }, {
    pageName: 'Internal Only Canvas',
    visible: false,
    locked: false,
  });
  assert.equal(
    visibility.userVisiblePages().some((page) => page.id === hiddenPage.id),
    false,
  );
  assert.deepEqual(visibility.nodeVisibilityState(hiddenLockedRow), {
    directVisible: false,
    inheritedVisible: true,
    effectiveVisible: false,
    hiddenAncestorId: '0:69',
  });
  assert.deepEqual(visibility.nodeLockState(hiddenLockedRow), {
    directLocked: true,
    inheritedLocked: false,
    effectiveLocked: true,
    lockedAncestorId: '0:69',
  });
  assert.equal(visibility.nodeLockState(lockedCopy).directLocked, true);
});

test('Videos nested disclosure state is page-scoped and preserves valid document, virtual, and local rows', () => {
  const pageId = '1307:1976';
  const nestedFrameId = '1307:2362';
  const nestedLockedRowId = '1307:2363';
  const virtualRowId = 'layer-virtual:1307:2362:copy:1307:2363';
  const localRowId = 'layer-local:fixture-pen';
  const validIds = new Set([
    ...manifest.nodes
      .filter((node) => node?.pageId === pageId)
      .map((node) => node.id),
    virtualRowId,
    localRowId,
  ]);

  const sanitized = sanitizedLayerDisclosureIds(
    pageId,
    [
      nestedFrameId,
      nestedLockedRowId,
      virtualRowId,
      localRowId,
      'stale-node-id',
      nestedFrameId,
    ],
    validIds,
  );

  assert.deepEqual(Array.from(sanitized), [
    pageId,
    nestedFrameId,
    nestedLockedRowId,
    virtualRowId,
    localRowId,
  ]);
  assert.equal(nodeById.get(nestedLockedRowId)?.locked, true);
  assert.equal(sanitized.has('stale-node-id'), false);
});

test('Videos disclosure reload drops missing pages and serializes each page independently', () => {
  const firstPageId = '1307:1976';
  const secondPageId = manifest.pages.find((page) => (
    page?.id && page.id !== firstPageId && page.visible !== false
  ))?.id;
  assert.ok(secondPageId, 'Videos includes another visible page for page-scoped disclosure');

  const restored = readLayerDisclosureState({
    version: 1,
    pages: {
      [firstPageId]: ['1307:2362', 'stale-node-id'],
      [secondPageId]: ['0:69'],
      'removed-page': ['removed-node'],
    },
  }, new Set([firstPageId, secondPageId]));

  assert.deepEqual(Array.from(restored.keys()), [firstPageId, secondPageId]);
  assert.deepEqual(Array.from(restored.get(firstPageId)), ['1307:2362', 'stale-node-id']);
  assert.equal(restored.has('removed-page'), false);

  const serialized = layerDisclosureStateForStorage(
    new Map([
      [secondPageId, new Set(['second-child', secondPageId])],
      [firstPageId, new Set(['1307:2362', firstPageId])],
      ['removed-page', new Set(['removed-node'])],
    ]),
    new Set([firstPageId, secondPageId]),
  );
  assert.deepEqual(Object.keys(serialized.pages), [firstPageId, secondPageId].sort());
  assert.deepEqual(serialized.pages[firstPageId], [firstPageId, '1307:2362'].sort());
  assert.deepEqual(serialized.pages[secondPageId], [secondPageId, 'second-child'].sort());
  assert.equal(Object.hasOwn(serialized.pages, 'removed-page'), false);
});

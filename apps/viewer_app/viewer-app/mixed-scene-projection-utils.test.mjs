import assert from 'node:assert/strict';
import test from 'node:test';

import { createSceneHierarchyModel } from './scene-hierarchy-model.js';
import {
  intersectSceneRects,
  projectMixedSceneHierarchy,
} from './mixed-scene-projection-utils.js';

function hierarchy({ documents, children, roots, locals = [] }) {
  return createSceneHierarchyModel({
    pageId: 'page',
    documentById: new Map(documents.map((record) => [record.id, record])),
    documentChildrenByParent: new Map(children),
    rootDocumentIds: roots,
    localObjects: locals,
  });
}

function documentScene(id, suffix = '') {
  return { id: `render:${id}${suffix}`, sourceId: id, worldBounds: { x: 0, y: 0, width: 10, height: 10 } };
}

function localAdapter(record) {
  return {
    id: `render:local:${record.id}`,
    sourceOwner: 'local',
    sourceLocalObjectId: record.id,
    worldBounds: record.worldBounds || { x: 0, y: 0, width: 10, height: 10 },
    visibleWorldBounds: record.worldBounds || { x: 0, y: 0, width: 10, height: 10 },
  };
}

test('alternating document and local siblings occupy exact hierarchy paint slots', () => {
  const model = hierarchy({
    documents: [
      { id: 'frame', parentId: 'page' },
      { id: 'doc-a', parentId: 'frame', parentPosition: 'idx:00000000' },
      { id: 'doc-b', parentId: 'frame', parentPosition: 'idx:00000002' },
    ],
    children: [['page', ['frame']], ['frame', ['doc-a', 'doc-b']]],
    roots: ['frame'],
    locals: [
      { id: 'local-a', pageId: 'page', parentId: 'frame', parentOwner: 'document', parentPosition: 'idx:00000001' },
      { id: 'local-b', pageId: 'page', parentId: 'frame', parentOwner: 'document', parentPosition: 'idx:00000003' },
    ],
  });
  const result = projectMixedSceneHierarchy({
    hierarchyModel: model,
    documentSceneNodes: [documentScene('frame'), documentScene('doc-a'), documentScene('doc-b')],
    adaptLocalRecord: localAdapter,
    documentAnchorId: (sceneNode) => sceneNode.sourceId,
  });

  assert.deepEqual(result.sceneNodes.map((node) => node.id), [
    'render:frame',
    'render:doc-a',
    'render:local:local-a',
    'render:doc-b',
    'render:local:local-b',
  ]);
  assert.deepEqual(result.sceneNodes.map((node) => node.sortOrder), [0, 1, 2, 3, 4]);
  assert.deepEqual([...result.committedLocalIds], ['local-a', 'local-b']);
});

test('paint child ordering reverses mixed sibling subtrees without mutating hierarchy order', () => {
  const model = hierarchy({
    documents: [
      { id: 'frame', parentId: 'page', layoutMode: 'VERTICAL', itemReverseZIndex: true },
      { id: 'doc-first', parentId: 'frame', parentPosition: 'idx:00000000' },
      { id: 'doc-last', parentId: 'frame', parentPosition: 'idx:00000002' },
      { id: 'nested', parentId: 'doc-last', parentPosition: 'idx:00000000' },
    ],
    children: [
      ['page', ['frame']],
      ['frame', ['doc-first', 'doc-last']],
      ['doc-last', ['nested']],
    ],
    roots: ['frame'],
    locals: [
      { id: 'local-middle', pageId: 'page', parentId: 'frame', parentOwner: 'document', parentPosition: 'idx:00000001' },
    ],
  });
  const result = projectMixedSceneHierarchy({
    hierarchyModel: model,
    documentSceneNodes: [
      documentScene('frame'), documentScene('doc-first'), documentScene('doc-last'), documentScene('nested'),
    ],
    adaptLocalRecord: localAdapter,
    documentAnchorId: (sceneNode) => sceneNode.sourceId,
    paintChildKeys: (entry, childKeys) => (
      entry.record?.itemReverseZIndex === true ? childKeys.slice().reverse() : childKeys
    ),
  });

  assert.deepEqual(result.sceneNodes.map((node) => node.id), [
    'render:frame',
    'render:doc-last',
    'render:nested',
    'render:local:local-middle',
    'render:doc-first',
  ]);
  assert.deepEqual(model.childKeys('document:frame'), [
    'document:doc-first', 'local:local-middle', 'document:doc-last',
  ]);
});

test('owner-qualified hierarchy keeps colliding document and local raw ids distinct', () => {
  const model = hierarchy({
    documents: [{ id: 'same', parentId: 'page', parentPosition: 0 }],
    children: [['page', ['same']]],
    roots: ['same'],
    locals: [{ id: 'same', pageId: 'page', parentPosition: 1 }],
  });
  const result = projectMixedSceneHierarchy({
    hierarchyModel: model,
    documentSceneNodes: [documentScene('same')],
    adaptLocalRecord: localAdapter,
    documentAnchorId: (sceneNode) => sceneNode.sourceId,
  });

  assert.deepEqual(result.sceneNodes.map((node) => node.id), ['render:same', 'render:local:same']);
  assert.deepEqual([...result.committedLocalIds], ['same']);
});

test('nested locals inherit intersected document and local ancestor clips', () => {
  const model = hierarchy({
    documents: [{ id: 'frame', parentId: 'page' }],
    children: [['page', ['frame']]],
    roots: ['frame'],
    locals: [
      {
        id: 'local-frame', pageId: 'page', parentId: 'frame', parentOwner: 'document',
        worldBounds: { x: 20, y: 20, width: 80, height: 80 }, clipsContent: true,
      },
      {
        id: 'child', pageId: 'page', parentId: 'local-frame', parentOwner: 'local',
        worldBounds: { x: 0, y: 0, width: 200, height: 200 },
      },
    ],
  });
  const result = projectMixedSceneHierarchy({
    hierarchyModel: model,
    documentSceneNodes: [documentScene('frame')],
    adaptLocalRecord: localAdapter,
    documentAnchorId: (sceneNode) => sceneNode.sourceId,
    clipRectForEntry: (entry) => {
      if (entry.owner === 'document' && entry.id === 'frame') return { x: 10, y: 10, width: 100, height: 100 };
      if (entry.owner === 'local' && entry.record.clipsContent) return entry.record.worldBounds;
      return null;
    },
  });

  const child = result.sceneNodes.find((node) => node.sourceLocalObjectId === 'child');
  assert.deepEqual(child.visibleWorldBounds, { x: 20, y: 20, width: 80, height: 80 });
  assert.deepEqual(intersectSceneRects(
    { x: 0, y: 0, width: 5, height: 5 },
    { x: 10, y: 10, width: 5, height: 5 },
  ), null);
});

test('virtual document scenes stay grouped in their original order', () => {
  const model = hierarchy({
    documents: [{ id: 'instance', parentId: 'page', parentPosition: 0 }],
    children: [['page', ['instance']]],
    roots: ['instance'],
    locals: [{ id: 'after', pageId: 'page', parentPosition: 1 }],
  });
  const result = projectMixedSceneHierarchy({
    hierarchyModel: model,
    documentSceneNodes: [
      { ...documentScene('virtual-a'), sourceNode: { originInstanceId: 'instance' } },
      { ...documentScene('virtual-b'), sourceNode: { originInstanceId: 'instance' } },
    ],
    adaptLocalRecord: localAdapter,
    documentAnchorId: (sceneNode) => sceneNode.sourceNode.originInstanceId,
  });

  assert.deepEqual(result.sceneNodes.map((node) => node.id), [
    'render:virtual-a', 'render:virtual-b', 'render:local:after',
  ]);
});

test('unclaimed document scenes append in original order with contiguous sort order', () => {
  const model = hierarchy({
    documents: [{ id: 'known', parentId: 'page' }],
    children: [['page', ['known']]],
    roots: ['known'],
  });
  const result = projectMixedSceneHierarchy({
    hierarchyModel: model,
    documentSceneNodes: [documentScene('orphan-a'), documentScene('known'), documentScene('orphan-b')],
    adaptLocalRecord: localAdapter,
    documentAnchorId: (sceneNode) => sceneNode.sourceId,
  });

  assert.deepEqual(result.sceneNodes.map((node) => node.id), [
    'render:known', 'render:orphan-a', 'render:orphan-b',
  ]);
  assert.deepEqual(result.sceneNodes.map((node) => node.sortOrder), [0, 1, 2]);
});

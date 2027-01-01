import assert from 'node:assert/strict';
import test from 'node:test';

import { createClipboardController } from './clipboard-controller.js';

const VIEWER_CLIPBOARD_KEY = '_figma_clipboard';
const VIEWER_CLIPBOARD_VERSION = '1';
const VIEWER_PASTE_OFFSET_PX = 16;

test('buildClipboardPayloadFromSelection excludes PAGE nodes and deduplicates subtree nodes', () => {
  const page = { id: 'p1', type: 'PAGE' };
  const nodeById = new Map([
    ['p1', page],
    ['f1', { id: 'f1', parentId: 'p1', type: 'FRAME', x: 1, y: 2 }],
    ['r1', { id: 'r1', parentId: 'f1', type: 'RECTANGLE', x: 3, y: 4 }],
    ['r2', { id: 'r2', parentId: 'f1', type: 'RECTANGLE', x: 5, y: 6 }],
    ['page-root', { id: 'page-root', type: 'PAGE' }],
  ]);
  const childrenById = new Map([
    ['p1', ['page-root', 'f1']],
    ['f1', ['r1', 'r2']],
  ]);
  const pageNodeIds = new Map();

  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => 'local-001',
    syncNodeRecord: () => {},
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: () => {},
    currentPage: () => page,
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: () => {},
    selectedDocumentCommandIds: () => ['f1', 'page-root', 'r1'],
    documentCommandRootIdsForSelection: (ids) => ids,
    clipboardDocumentKey: () => 'document-a',
    VIEWER_CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION,
    VIEWER_PASTE_OFFSET_PX,
  });

  const payload = controller.buildClipboardPayloadFromSelection();
  assert.ok(payload);
  assert.deepEqual(payload?.nodes?.map((entry) => entry.id).sort(), ['f1', 'r1', 'r2'].sort());
  assert.equal(payload?.root_ids?.includes('page-root'), false);
  assert.equal(payload.version, VIEWER_CLIPBOARD_VERSION);
  assert.equal(payload.source_document_key, 'document-a');
});

test('pasteClipboardPayload remaps ids and rewrites hierarchy for regular nodes', () => {
  const page = { id: 'p1', type: 'PAGE' };
  const sourceNodes = [
    {
      id: 'f1',
      type: 'FRAME',
      parentId: 'p1',
      pageId: 'p1',
      x: 10,
      y: 12,
      absoluteTransform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 12 },
      localTransform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 12 },
      children: ['r1', 'r2'],
    },
    {
      id: 'r1',
      type: 'RECTANGLE',
      parentId: 'f1',
      pageId: 'p1',
      x: 11,
      y: 14,
      absoluteTransform: { m00: 1, m01: 0, m02: 11, m10: 0, m11: 1, m12: 14 },
      localTransform: { m00: 1, m01: 0, m02: 1, m10: 0, m11: 1, m12: 2 },
    },
    {
      id: 'r2',
      type: 'RECTANGLE',
      parentId: 'f1',
      pageId: 'p1',
      x: 13,
      y: 16,
      absoluteTransform: { m00: 1, m01: 0, m02: 13, m10: 0, m11: 1, m12: 16 },
      localTransform: { m00: 1, m01: 0, m02: 3, m10: 0, m11: 1, m12: 4 },
    },
  ];
  const nodeById = new Map(sourceNodes.map((entry) => [entry.id, entry]));
  const childrenById = new Map([
    ['p1', ['f1']],
    ['f1', ['r1', 'r2']],
  ]);
  const pageNodeIds = new Map([
    ['p1', ['f1']],
  ]);
  const syncedIds = [];
  const createdIds = [];
  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `new-${createdIds.push(1)}`,
    syncNodeRecord: (id, node) => {
      syncedIds.push(id);
      nodeById.set(id, node);
    },
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: () => {},
    currentPage: () => page,
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: () => {},
    selectedDocumentCommandIds: () => ['f1'],
    documentCommandRootIdsForSelection: (ids) => ids,
    VIEWER_CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION,
    VIEWER_PASTE_OFFSET_PX,
  });

  const payload = {
    [VIEWER_CLIPBOARD_KEY]: '1',
    version: VIEWER_CLIPBOARD_VERSION,
    nodes: sourceNodes,
    root_ids: ['f1'],
  };
  const result = controller.pasteClipboardPayload(payload);
  assert.equal(result.ok, true);
  assert.equal(result.count, 3);
  assert.equal(result.rootCount, 1);
  assert.equal(syncedIds.length, 3);
  assert.equal(new Set(syncedIds).size, 3);
  assert.equal(syncedIds.every((id) => id !== 'f1'), true);
  assert.deepEqual(
    [nodeById.get('new-1').x, nodeById.get('new-1').y],
    [10, 12],
  );
  assert.deepEqual(
    [nodeById.get('new-2').x, nodeById.get('new-2').y],
    [11, 14],
  );
  assert.deepEqual(
    [
      nodeById.get('new-2').absoluteTransform.m02,
      nodeById.get('new-2').absoluteTransform.m12,
    ],
    [11, 14],
  );
  assert.deepEqual(nodeById.get('new-2').localTransform, sourceNodes[1].localTransform);
  assert.deepEqual(
    [
      nodeById.get('new-1').localTransform.m02,
      nodeById.get('new-1').localTransform.m12,
    ],
    [10, 12],
  );
});

test('pasteClipboardPayload supports instance-only clipboard payloads', () => {
  const page = { id: 'p1', type: 'PAGE' };
  const sourceNode = { id: 'comp1', type: 'SYMBOL', parentId: 'p1', pageId: 'p1' };
  const nodeById = new Map([['comp1', sourceNode]]);
  const childrenById = new Map();
  const pageNodeIds = new Map([
    ['p1', ['comp1']],
  ]);
  const normalizeCalls = [];
  let normalizedId = null;

  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => 'x',
    syncNodeRecord: () => {},
    normalizeSiblingOrder: (id) => normalizeCalls.push(id),
    canCreateInstanceFromNode: (node) => !!node && node.type === 'SYMBOL',
    cloneComponentBranchForInstance: (sourceId, targetPageId) => {
      if (sourceId === 'comp1' && targetPageId === 'p1') {
        normalizedId = sourceId;
        return 'inst1';
      }
      return null;
    },
    finalizeInsertedDocumentSelection: () => {},
    currentPage: () => page,
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: () => {},
    selectedDocumentCommandIds: () => ['comp1'],
    documentCommandRootIdsForSelection: (ids) => ids,
    VIEWER_CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION,
    VIEWER_PASTE_OFFSET_PX,
  });

  const result = controller.pasteClipboardPayload({
    [VIEWER_CLIPBOARD_KEY]: '1',
    version: VIEWER_CLIPBOARD_VERSION,
    nodes: [{ ...sourceNode }],
    root_ids: ['comp1'],
  });

  assert.equal(result.ok, true);
  assert.equal(result.count, 1);
  assert.equal(result.rootCount, 1);
  assert.equal(normalizedId, 'comp1');
  assert.equal(normalizeCalls.includes('p1'), true);
});

test('pasting a selected component and its instance remaps the internal symbol link together', () => {
  const page = { id: 'p1', type: 'PAGE' };
  const nodeById = new Map();
  const childrenById = new Map([['p1', []]]);
  const pageNodeIds = new Map([['p1', []]]);
  let sequence = 0;
  const selected = [];
  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `linked-${++sequence}`,
    syncNodeRecord: (id, node) => nodeById.set(id, node),
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: (ids) => selected.push(...ids),
    currentPage: () => page,
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
    selectedDocumentCommandIds: () => [],
    documentCommandRootIdsForSelection: (ids) => ids,
    clipboardDocumentKey: () => 'destination',
    VIEWER_CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION,
    VIEWER_PASTE_OFFSET_PX,
  });
  const result = controller.pasteClipboardPayload({
    [VIEWER_CLIPBOARD_KEY]: '1',
    version: VIEWER_CLIPBOARD_VERSION,
    source_document_key: 'source',
    nodes: [
      { id: 'master', type: 'SYMBOL', parentId: 'source-page', pageId: 'source-page' },
      {
        id: 'instance',
        type: 'INSTANCE',
        parentId: 'source-page',
        pageId: 'source-page',
        symbolId: 'master',
        instanceOverrides: [{ path: ['master'], pathKey: 'master' }],
      },
    ],
    root_ids: ['master', 'instance'],
  });
  assert.deepEqual(result, { ok: true, count: 2, rootCount: 2 });
  assert.equal(selected.length, 2);
  const pastedMaster = nodeById.get(selected[0]);
  const pastedInstance = nodeById.get(selected[1]);
  assert.equal(pastedMaster.type, 'SYMBOL');
  assert.equal(pastedInstance.symbolId, pastedMaster.id);
  assert.deepEqual(pastedInstance.instanceOverrides[0].path, [pastedMaster.id]);
  assert.equal(pastedInstance.instanceOverrides[0].pathKey, pastedMaster.id);
});

test('paste over selection matches target coordinates and inserts as its sibling above it', () => {
  const page = { id: 'p1', type: 'PAGE' };
  const source = { id: 'source', type: 'RECTANGLE', parentId: 'p1', pageId: 'p1', x: 10, y: 20 };
  const target = { id: 'target', type: 'FRAME', parentId: 'p1', pageId: 'p1', x: 140, y: 260 };
  const nodeById = new Map([
    [source.id, source],
    [target.id, target],
  ]);
  const childrenById = new Map([
    ['p1', ['source', 'target']],
  ]);
  const pageNodeIds = new Map([
    ['p1', ['source', 'target']],
  ]);
  let nextId = 0;
  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `pasted-${++nextId}`,
    syncNodeRecord: (id, node) => nodeById.set(id, node),
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: () => {},
    currentPage: () => page,
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: () => {},
    selectedDocumentCommandIds: () => ['target'],
    documentCommandRootIdsForSelection: (ids) => ids,
    VIEWER_CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION,
    VIEWER_PASTE_OFFSET_PX,
  });

  const result = controller.pasteClipboardPayload({
    [VIEWER_CLIPBOARD_KEY]: '1',
    version: VIEWER_CLIPBOARD_VERSION,
    nodes: [{ ...source }],
    root_ids: ['source'],
  }, { mode: 'over-selection' });

  assert.equal(result.ok, true);
  assert.equal(nodeById.get('pasted-1').parentId, 'p1');
  assert.equal(nodeById.get('pasted-1').x, target.x);
  assert.equal(nodeById.get('pasted-1').y, target.y);
  assert.deepEqual(childrenById.get('p1'), ['source', 'pasted-1', 'target']);
});

test('same-document cut reuses the complete absent branch id set', () => {
  const page = { id: 'p2', type: 'PAGE' };
  const nodeById = new Map();
  const childrenById = new Map([['p2', []]]);
  const pageNodeIds = new Map([['p2', []]]);
  let nextId = 0;
  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `remapped-${++nextId}`,
    syncNodeRecord: (id, node) => nodeById.set(id, node),
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: () => {},
    currentPage: () => page,
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: () => {},
    selectedDocumentCommandIds: () => [],
    documentCommandRootIdsForSelection: (ids) => ids,
    clipboardDocumentKey: () => 'document-a',
    VIEWER_CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION,
    VIEWER_PASTE_OFFSET_PX,
  });

  const result = controller.pasteClipboardPayload({
    [VIEWER_CLIPBOARD_KEY]: '1',
    version: VIEWER_CLIPBOARD_VERSION,
    operation: 'cut',
    source_document_key: 'document-a',
    nodes: [
      { id: 'master', type: 'SYMBOL', parentId: 'p1', pageId: 'p1', x: 10, y: 20 },
      { id: 'child', type: 'RECTANGLE', parentId: 'master', pageId: 'p1', x: 12, y: 23 },
    ],
    root_ids: ['master'],
  });

  assert.equal(result.ok, true);
  assert.equal(nodeById.has('master'), true);
  assert.equal(nodeById.has('child'), true);
  assert.equal(nodeById.get('master').pageId, 'p2');
  assert.equal(nodeById.get('child').parentId, 'master');
  assert.equal(nextId, 0);
});

test('copy, foreign cut, or one branch collision remaps every id', () => {
  function pasteWith({ operation, sourceDocumentKey, existingIds = [] }) {
    const page = { id: 'p2', type: 'PAGE' };
    const nodeById = new Map(existingIds.map((id) => [id, { id, pageId: 'p2' }]));
    const childrenById = new Map([['p2', existingIds.slice()]]);
    const pageNodeIds = new Map([['p2', existingIds.slice()]]);
    let nextId = 0;
    const controller = createClipboardController({
      nodeById,
      childrenById,
      pageNodeIds,
      createLocalNodeId: () => `remapped-${++nextId}`,
      syncNodeRecord: (id, node) => nodeById.set(id, node),
      normalizeSiblingOrder: () => {},
      canCreateInstanceFromNode: () => false,
      cloneComponentBranchForInstance: () => null,
      finalizeInsertedDocumentSelection: () => {},
      currentPage: () => page,
      withLocalHistorySuppressed: (fn) => fn(),
      pushLocalHistorySnapshot: () => {},
      selectedDocumentCommandIds: () => [],
      documentCommandRootIdsForSelection: (ids) => ids,
      clipboardDocumentKey: () => 'document-a',
      VIEWER_CLIPBOARD_KEY,
      VIEWER_CLIPBOARD_VERSION,
      VIEWER_PASTE_OFFSET_PX,
    });
    const result = controller.pasteClipboardPayload({
      [VIEWER_CLIPBOARD_KEY]: '1',
      version: VIEWER_CLIPBOARD_VERSION,
      operation,
      source_document_key: sourceDocumentKey,
      nodes: [
        { id: 'master', type: 'SYMBOL', parentId: 'p1', pageId: 'p1' },
        { id: 'child', type: 'RECTANGLE', parentId: 'master', pageId: 'p1' },
      ],
      root_ids: ['master'],
    });
    return { result, nodeById, nextId };
  }

  for (const scenario of [
    { operation: 'copy', sourceDocumentKey: 'document-a' },
    { operation: 'cut', sourceDocumentKey: 'document-b' },
    { operation: 'cut', sourceDocumentKey: 'document-a', existingIds: ['child'] },
  ]) {
    const { result, nodeById, nextId } = pasteWith(scenario);
    assert.equal(result.ok, true);
    assert.equal(nodeById.has('master'), false);
    assert.equal(nodeById.has('remapped-1'), true);
    assert.equal(nodeById.has('remapped-2'), true);
    assert.equal(nodeById.get('remapped-2').parentId, 'remapped-1');
    assert.equal(nextId, 2);
  }
});

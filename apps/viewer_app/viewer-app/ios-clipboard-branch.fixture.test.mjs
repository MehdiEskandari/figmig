import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createClipboardCommandController } from './clipboard-command-controller.js';
import { createClipboardController } from './clipboard-controller.js';
import { parseViewerClipboardPayloadText } from './paste-upload-controller.js';
import {
  documentDuplicateBranchOffset,
  documentDuplicateSelectionOffset,
  documentDuplicateSiblingOrder,
  documentRecordReparentedToParent,
  documentRecordReparentedToPage,
  duplicatedDocumentPrimaryRootId,
  TOP_LEVEL_FRAME_DUPLICATE_GAP_PX,
  translatedDocumentDuplicateRecord,
} from './document-duplicate-placement.js';
import {
  computeAutoLayoutReflow,
  resolveAutoLayoutSpec,
} from './auto-layout-reflow-utils.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const clipboardCommandSource = await readFile(
  new URL('./clipboard-command-controller.js', import.meta.url),
  'utf8',
);
const selectionSource = await readFile(
  new URL('./selection-state-utils.js', import.meta.url),
  'utf8',
);
const sourceNodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const sourceChildrenById = new Map();
for (const node of manifest.nodes) {
  const siblings = sourceChildrenById.get(node.parentId) || [];
  siblings.push(node.id);
  sourceChildrenById.set(node.parentId, siblings);
}

const SOURCE_ROOT_ID = '1:20245';
const SECOND_SOURCE_ROOT_ID = '1:20258';
const PASTE_OFFSET = 20;

function collectSourceBranch(rootId) {
  const branch = [];
  const queue = [rootId];
  while (queue.length) {
    const nodeId = queue.shift();
    const node = sourceNodeById.get(nodeId);
    assert.ok(node, `missing source node ${nodeId}`);
    branch.push(node);
    queue.push(...(sourceChildrenById.get(nodeId) || []));
  }
  return branch;
}

function translatedMetric(value, delta) {
  return (Number(value) || 0) + delta;
}

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return source.slice(start, end);
}

function fixtureDocumentCommandRootIds(ids) {
  const uniqueIds = [...new Set((ids || []).filter((id) => sourceNodeById.has(id)))];
  const selectedSet = new Set(uniqueIds);
  return uniqueIds.filter((id) => {
    let cursor = sourceNodeById.get(id);
    while (cursor?.parentId) {
      if (selectedSet.has(cursor.parentId)) {
        return false;
      }
      cursor = sourceNodeById.get(cursor.parentId);
    }
    return true;
  });
}

test('real iOS Metric item paste keeps the complete decoded branch in place', () => {
  const sourceBranch = collectSourceBranch(SOURCE_ROOT_ID);
  const sourceSnapshot = structuredClone(sourceBranch);
  assert.equal(sourceBranch.length, 13);
  assert.deepEqual(
    [
      sourceBranch[0].name,
      sourceBranch[0].type,
      sourceBranch[0].pageId,
      sourceBranch[0].parentId,
    ],
    ['Metric item', 'FRAME', '0:1', '1:20243'],
  );

  const nodeById = new Map(sourceNodeById);
  const childrenById = new Map(
    [...sourceChildrenById].map(([id, childIds]) => [id, childIds.slice()]),
  );
  const pageNodeIds = new Map(manifest.pages.map((page) => [
    page.id,
    manifest.nodes.filter((node) => node.pageId === page.id).map((node) => node.id),
  ]));
  const inserted = new Map();
  const historyLabels = [];
  const finalizedSelections = [];
  let generatedId = 0;
  let suppressedTransactions = 0;

  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `clipboard-fixture-copy-${++generatedId}`,
    syncNodeRecord: (id, node) => {
      inserted.set(id, node);
      nodeById.set(id, node);
    },
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: (ids, options) => {
      finalizedSelections.push({ ids: ids.slice(), options: { ...options } });
    },
    currentPage: () => manifest.pages.find((page) => page.id === '0:1'),
    withLocalHistorySuppressed: (fn) => {
      suppressedTransactions += 1;
      return fn();
    },
    pushLocalHistorySnapshot: (label) => historyLabels.push(label),
    selectedDocumentCommandIds: () => [SOURCE_ROOT_ID],
    documentCommandRootIdsForSelection: (ids) => ids,
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
    VIEWER_CLIPBOARD_VERSION: '1',
    VIEWER_PASTE_OFFSET_PX: PASTE_OFFSET,
  });

  const payload = controller.buildClipboardPayloadFromSelection();
  assert.equal(payload.nodes.length, sourceBranch.length);
  assert.deepEqual(payload.root_ids, [SOURCE_ROOT_ID]);

  const result = controller.pasteClipboardPayload(payload);
  assert.deepEqual(result, { ok: true, count: 13, rootCount: 1 });
  assert.deepEqual(historyLabels, ['paste selection']);
  assert.equal(suppressedTransactions, 1);
  assert.equal(inserted.size, 13);
  assert.equal(new Set(inserted.keys()).size, 13);
  assert.deepEqual(finalizedSelections, [{
    ids: ['clipboard-fixture-copy-1'],
    options: { scroll: true },
  }]);

  const copiedBySourceId = new Map(
    sourceBranch.map((source, index) => [source.id, inserted.get(`clipboard-fixture-copy-${index + 1}`)]),
  );
  for (const source of sourceBranch) {
    const copy = copiedBySourceId.get(source.id);
    assert.ok(copy, `missing copy for ${source.id}`);
    assert.notEqual(copy.id, source.id);
    assert.equal(copy.pageId, '0:1');
    assert.equal(copy.x, source.x, `${source.id} x`);
    assert.equal(copy.y, source.y, `${source.id} y`);
    assert.equal(
      copy.absoluteTransform?.m02,
      source.absoluteTransform?.m02,
      `${source.id} absoluteTransform.m02`,
    );
    assert.equal(
      copy.absoluteTransform?.m12,
      source.absoluteTransform?.m12,
      `${source.id} absoluteTransform.m12`,
    );
    if (source.id === SOURCE_ROOT_ID) {
      assert.equal(copy.parentId, source.parentId);
      assert.equal(
        copy.localTransform?.m02,
        source.localTransform?.m02,
      );
      assert.equal(
        copy.localTransform?.m12,
        source.localTransform?.m12,
      );
    } else {
      assert.equal(copy.parentId, copiedBySourceId.get(source.parentId)?.id);
      assert.deepEqual(copy.localTransform, source.localTransform);
    }
  }

  const reloadedCopies = JSON.parse(JSON.stringify([...inserted.values()]));
  assert.equal(reloadedCopies.length, 13);
  assert.equal(reloadedCopies[0].x, sourceBranch[0].x);
  assert.equal(reloadedCopies[1].x, sourceBranch[1].x);
  assert.deepEqual(sourceBranch, sourceSnapshot, 'copy/paste must not mutate the fixture branch');
});

test('multi-item copy/paste preserves root order, spacing, and collapses nested selections', () => {
  const firstBranch = collectSourceBranch(SOURCE_ROOT_ID);
  const secondBranch = collectSourceBranch(SECOND_SOURCE_ROOT_ID);
  const nestedId = firstBranch[1].id;
  const sourceSnapshots = new Map(
    [...firstBranch, ...secondBranch].map((node) => [node.id, structuredClone(node)]),
  );
  assert.equal(firstBranch.length, 13);
  assert.equal(secondBranch.length, 13);
  assert.deepEqual(
    [sourceNodeById.get(SOURCE_ROOT_ID)?.y, sourceNodeById.get(SECOND_SOURCE_ROOT_ID)?.y],
    [507, 613],
  );

  const nodeById = new Map(sourceNodeById);
  const childrenById = new Map(
    [...sourceChildrenById].map(([id, childIds]) => [id, childIds.slice()]),
  );
  const pageNodeIds = new Map(manifest.pages.map((page) => [
    page.id,
    manifest.nodes.filter((node) => node.pageId === page.id).map((node) => node.id),
  ]));
  const inserted = new Map();
  const finalizedSelections = [];
  const normalizedParents = [];
  let generatedId = 0;

  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `clipboard-multi-copy-${++generatedId}`,
    syncNodeRecord: (id, node) => {
      inserted.set(id, node);
      nodeById.set(id, node);
    },
    normalizeSiblingOrder: (id) => normalizedParents.push(id),
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: (ids, options) => {
      finalizedSelections.push({ ids: ids.slice(), options: { ...options } });
    },
    currentPage: () => manifest.pages.find((page) => page.id === '0:1'),
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: () => {},
    selectedDocumentCommandIds: () => [SOURCE_ROOT_ID, nestedId, SECOND_SOURCE_ROOT_ID],
    documentCommandRootIdsForSelection: fixtureDocumentCommandRootIds,
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
    VIEWER_CLIPBOARD_VERSION: '1',
    VIEWER_PASTE_OFFSET_PX: PASTE_OFFSET,
  });

  const payload = controller.buildClipboardPayloadFromSelection();
  assert.deepEqual(payload.root_ids, [SOURCE_ROOT_ID, SECOND_SOURCE_ROOT_ID]);
  assert.equal(payload.nodes.length, 26);
  assert.equal(payload.nodes.filter((node) => node.id === nestedId).length, 1);
  assert.deepEqual(
    payload.nodes.slice(0, 2).map((node) => node.id),
    [SOURCE_ROOT_ID, firstBranch[1].id],
    'payload keeps copied root and subtree order',
  );
  assert.equal(payload.nodes[13].id, SECOND_SOURCE_ROOT_ID);

  const result = controller.pasteClipboardPayload(payload);
  assert.deepEqual(result, { ok: true, count: 26, rootCount: 2 });
  assert.deepEqual(finalizedSelections, [{
    ids: ['clipboard-multi-copy-1', 'clipboard-multi-copy-14'],
    options: { scroll: true },
  }]);
  const firstCopy = inserted.get('clipboard-multi-copy-1');
  const secondCopy = inserted.get('clipboard-multi-copy-14');
  assert.equal(firstCopy.parentId, sourceNodeById.get(SOURCE_ROOT_ID).parentId);
  assert.equal(secondCopy.parentId, sourceNodeById.get(SECOND_SOURCE_ROOT_ID).parentId);
  assert.equal(firstCopy.x, sourceNodeById.get(SOURCE_ROOT_ID).x);
  assert.equal(secondCopy.x, sourceNodeById.get(SECOND_SOURCE_ROOT_ID).x);
  assert.equal(firstCopy.y, sourceNodeById.get(SOURCE_ROOT_ID).y);
  assert.equal(secondCopy.y, sourceNodeById.get(SECOND_SOURCE_ROOT_ID).y);
  assert.equal(
    secondCopy.y - firstCopy.y,
    sourceNodeById.get(SECOND_SOURCE_ROOT_ID).y - sourceNodeById.get(SOURCE_ROOT_ID).y,
    'multi-paste must preserve the roots’ vertical spacing',
  );
  assert.deepEqual(
    childrenById.get(firstCopy.parentId).slice(-2),
    [firstCopy.id, secondCopy.id],
    'Layers inserts copied roots in clipboard order',
  );
  assert.ok(normalizedParents.includes(firstCopy.parentId));
  for (const [sourceId, snapshot] of sourceSnapshots) {
    assert.deepEqual(sourceNodeById.get(sourceId), snapshot, `source ${sourceId} must stay unchanged`);
  }

  const rootSelection = sourceBetween(
    viewerSource,
    'function documentCommandRootIdsForSelection',
    'function documentNodeMovableForCommand',
  );
  assert.match(rootSelection, /const uniqueIds = \[\.\.\.new Set/);
  assert.match(rootSelection, /if \(selectedSet\.has\(cursor\.parentId\)\) \{\s*return false;/);
});

test('cut/paste across iOS pages reparents the root transform into destination page space', async () => {
  const sourceBranch = collectSourceBranch(SOURCE_ROOT_ID);
  const nodeById = new Map(sourceNodeById);
  const childrenById = new Map(
    [...sourceChildrenById].map(([id, childIds]) => [id, childIds.slice()]),
  );
  const pageNodeIds = new Map(manifest.pages.map((page) => [
    page.id,
    manifest.nodes.filter((node) => node.pageId === page.id).map((node) => node.id),
  ]));
  const historyLabels = [];
  const selections = [];
  let currentPageId = '0:1';
  let generatedId = 0;
  let clipboardText = '';

  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `cut-cross-page-${++generatedId}`,
    syncNodeRecord: (id, node) => nodeById.set(id, node),
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: (ids) => selections.push(ids.slice()),
    currentPage: () => manifest.pages.find((page) => page.id === currentPageId),
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: (label) => historyLabels.push(label),
    selectedDocumentCommandIds: () => [SOURCE_ROOT_ID],
    documentCommandRootIdsForSelection: fixtureDocumentCommandRootIds,
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
    VIEWER_CLIPBOARD_VERSION: '1',
    VIEWER_PASTE_OFFSET_PX: PASTE_OFFSET,
  });
  const commandController = createClipboardCommandController({
    buildClipboardPayloadFromSelection: controller.buildClipboardPayloadFromSelection,
    copyTextToClipboard: async (text) => {
      clipboardText = text;
      return true;
    },
    flashToolHint: () => {},
    nodeById,
    state: {
      selectedId: SOURCE_ROOT_ID,
      selectedLayerTreeId: SOURCE_ROOT_ID,
      structuralErasers: [],
    },
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: (rootId) => {
      for (const node of collectSourceBranch(rootId)) {
        nodeById.delete(node.id);
        pageNodeIds.set(node.pageId, (pageNodeIds.get(node.pageId) || []).filter((id) => id !== node.id));
      }
      const parentId = sourceNodeById.get(rootId)?.parentId;
      childrenById.set(parentId, (childrenById.get(parentId) || []).filter((id) => id !== rootId));
    },
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: (label) => historyLabels.push(label),
  });

  assert.equal(commandController.copySelectionCommand({ cut: true }), true);
  await Promise.resolve();
  assert.equal(nodeById.has(SOURCE_ROOT_ID), false);
  assert.ok(clipboardText);

  currentPageId = '0:2';
  const result = controller.pasteClipboardPayload(JSON.parse(clipboardText));
  assert.deepEqual(result, { ok: true, count: 13, rootCount: 1 });
  assert.deepEqual(historyLabels, ['cut selection', 'paste selection']);
  assert.deepEqual(selections, [['cut-cross-page-1']]);
  assert.equal(pageNodeIds.get('0:1').includes(SOURCE_ROOT_ID), false);
  assert.equal(
    pageNodeIds.get('0:2').filter((id) => id.startsWith('cut-cross-page-')).length,
    13,
  );

  const source = sourceNodeById.get(SOURCE_ROOT_ID);
  const pasted = nodeById.get('cut-cross-page-1');
  assert.equal(pasted.parentId, '0:2');
  assert.equal(pasted.pageId, '0:2');
  assert.equal(pasted.x, source.x);
  assert.equal(pasted.y, source.y);
  assert.equal(pasted.absoluteTransform.m02, source.absoluteTransform.m02);
  assert.equal(pasted.absoluteTransform.m12, source.absoluteTransform.m12);
  assert.equal(
    pasted.localTransform.m02,
    pasted.absoluteTransform.m02,
    'page-root local X must be rebased from the former nested parent',
  );
  assert.equal(
    pasted.localTransform.m12,
    pasted.absoluteTransform.m12,
    'page-root local Y must be rebased from the former nested parent',
  );
  sourceBranch.forEach((sourceNode, index) => {
    const copy = nodeById.get(`cut-cross-page-${index + 1}`);
    assert.equal(copy.pageId, '0:2', `${sourceNode.id} target page`);
    assert.equal(copy.x, sourceNode.x, `${sourceNode.id} x`);
    assert.equal(copy.y, sourceNode.y, `${sourceNode.id} y`);
    assert.equal(
      copy.absoluteTransform?.m02,
      sourceNode.absoluteTransform?.m02,
      `${sourceNode.id} absolute X`,
    );
    assert.equal(
      copy.absoluteTransform?.m12,
      sourceNode.absoluteTransform?.m12,
      `${sourceNode.id} absolute Y`,
    );
    if (index > 0) {
      assert.deepEqual(copy.localTransform, sourceNode.localTransform, `${sourceNode.id} local transform`);
    }
  });

  const reloaded = JSON.parse(JSON.stringify(pasted));
  assert.equal(reloaded.parentId, '0:2');
  assert.deepEqual(reloaded.localTransform, pasted.localTransform);
});

test('cross-page Paste over selection re-ingests stale reload clipboard and matches the target frame', async () => {
  const sourceBranch = collectSourceBranch(SOURCE_ROOT_ID);
  const target = sourceNodeById.get('1:60');
  const targetParent = sourceNodeById.get(target?.parentId);
  assert.deepEqual(
    [target?.name, target?.type, target?.pageId, targetParent?.id],
    ['Ring outer', 'FRAME', '0:2', '1:59'],
  );

  const nodeById = new Map(sourceNodeById);
  const childrenById = new Map(
    [...sourceChildrenById].map(([id, childIds]) => [id, childIds.slice()]),
  );
  const pageNodeIds = new Map(manifest.pages.map((page) => [
    page.id,
    manifest.nodes.filter((node) => node.pageId === page.id).map((node) => node.id),
  ]));
  const historyLabels = [];
  const selections = [];
  let generatedId = 0;
  let clipboardReadCount = 0;
  let pasteResult = null;

  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `paste-over-cross-page-${++generatedId}`,
    syncNodeRecord: (id, node) => nodeById.set(id, node),
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: (ids, options) => {
      selections.push({ ids: ids.slice(), options: { ...options } });
    },
    currentPage: () => manifest.pages.find((page) => page.id === '0:2'),
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: (label) => historyLabels.push(label),
    selectedDocumentCommandIds: () => [target.id],
    documentCommandRootIdsForSelection: fixtureDocumentCommandRootIds,
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
    VIEWER_CLIPBOARD_VERSION: '1',
    VIEWER_PASTE_OFFSET_PX: PASTE_OFFSET,
  });

  const payload = {
    _figma_clipboard: '1',
    version: '1',
    nodes: structuredClone(sourceBranch),
    root_ids: [SOURCE_ROOT_ID],
  };
  const commandController = createClipboardCommandController({
    buildClipboardPayloadFromSelection: () => null,
    copyTextToClipboard: async () => false,
    flashToolHint: () => {},
    nodeById,
    state: {
      selectedId: target.id,
      selectedLayerTreeId: target.id,
      structuralErasers: [],
      copiedSelectionPayload: null,
    },
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: () => {},
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: () => {},
    getCachedClipboardPayload: () => null,
    readTextFromClipboard: async () => {
      clipboardReadCount += 1;
      return JSON.stringify(payload);
    },
    parseClipboardPayloadText: (rawText) => (
      parseViewerClipboardPayloadText(rawText, '_figma_clipboard')
    ),
    pasteClipboardPayload: (...args) => {
      pasteResult = controller.pasteClipboardPayload(...args);
      return pasteResult;
    },
  });

  assert.equal(commandController.pasteOverSelectionCommand(), true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(clipboardReadCount, 1);
  assert.deepEqual(pasteResult, { ok: true, count: 13, rootCount: 1 });
  assert.deepEqual(historyLabels, ['paste over selection']);
  assert.deepEqual(selections, [{
    ids: ['paste-over-cross-page-1'],
    options: { scroll: true },
  }]);

  const pastedRoot = nodeById.get('paste-over-cross-page-1');
  assert.equal(pastedRoot.parentId, target.parentId, 'Paste over selection must create a sibling');
  assert.equal(pastedRoot.pageId, target.pageId);
  assert.equal(pastedRoot.x, target.x);
  assert.equal(pastedRoot.y, target.y);
  assert.equal(pastedRoot.absoluteTransform.m02, target.absoluteTransform.m02);
  assert.equal(pastedRoot.absoluteTransform.m12, target.absoluteTransform.m12);
  assert.equal(pastedRoot.localTransform.m02, target.localTransform.m02);
  assert.equal(pastedRoot.localTransform.m12, target.localTransform.m12);

  const dx = target.x - sourceBranch[0].x;
  const dy = target.y - sourceBranch[0].y;
  sourceBranch.forEach((sourceNode, index) => {
    const copy = nodeById.get(`paste-over-cross-page-${index + 1}`);
    assert.equal(copy.pageId, target.pageId, `${sourceNode.id} target page`);
    assert.equal(copy.x, translatedMetric(sourceNode.x, dx), `${sourceNode.id} x`);
    assert.equal(copy.y, translatedMetric(sourceNode.y, dy), `${sourceNode.id} y`);
    if (index > 0) {
      assert.deepEqual(copy.localTransform, sourceNode.localTransform, `${sourceNode.id} local transform`);
    }
  });
  const targetSiblings = childrenById.get(target.parentId);
  assert.equal(
    targetSiblings[targetSiblings.indexOf(target.id) + 1],
    pastedRoot.id,
    'Layers must place the pasted sibling directly above the selected frame',
  );

  const reloaded = JSON.parse(JSON.stringify(pastedRoot));
  assert.deepEqual(reloaded.localTransform, target.localTransform);
});

test('Paste over selection derives local geometry through the target parent affine transform', () => {
  const parent = {
    id: 'rotated-parent',
    x: 100,
    y: 200,
    absoluteTransform: {
      m00: 0,
      m01: -1,
      m02: 100,
      m10: 1,
      m11: 0,
      m12: 200,
    },
  };
  const record = documentRecordReparentedToParent({
    id: 'pasted-root',
    parentId: parent.id,
    pageId: 'page-2',
    x: 88,
    y: 208,
    localTransform: {
      m00: 1,
      m01: 0,
      m02: 0,
      m10: 0,
      m11: 1,
      m12: 0,
    },
    absoluteTransform: {
      m00: 0,
      m01: -1,
      m02: 88,
      m10: 1,
      m11: 0,
      m12: 208,
    },
  }, {
    pageId: 'page-2',
    sourceParentId: 'old-parent',
    parent,
  });
  assert.deepEqual(record.localTransform, {
    m00: 1,
    m01: 0,
    m02: 8,
    m10: 0,
    m11: 1,
    m12: 12,
  });
});

test('cross-page component copy creates an instance with one coherent page-space transform', () => {
  const source = sourceNodeById.get('1:155');
  assert.deepEqual(
    [
      source?.name,
      source?.type,
      source?.parentId,
      source?.pageId,
      source?.x,
      source?.y,
      source?.localTransform?.m02,
      source?.localTransform?.m12,
    ],
    ['Size=xl', 'SYMBOL', '1:150', '0:2', 870, 636, 132, 16],
  );

  let instance = {
    ...structuredClone(source),
    id: 'cross-page-instance',
    parentId: '0:1',
    pageId: '0:1',
    type: 'INSTANCE',
    symbolId: source.id,
    visible: true,
    locked: false,
  };
  instance = translatedDocumentDuplicateRecord(instance, {
    x: PASTE_OFFSET,
    y: PASTE_OFFSET,
  });
  instance = documentRecordReparentedToPage(instance, {
    pageId: '0:1',
    sourceParentId: source.parentId,
  });

  assert.equal(instance.x, 890);
  assert.equal(instance.y, 656);
  assert.equal(instance.absoluteTransform.m02, 890);
  assert.equal(instance.absoluteTransform.m12, 656);
  assert.deepEqual(instance.localTransform, instance.absoluteTransform);
  assert.equal(instance.type, 'INSTANCE');
  assert.equal(instance.symbolId, '1:155');
  assert.equal(instance.visible, true);
  assert.equal(instance.locked, false);

  const cloneInstance = sourceBetween(
    viewerSource,
    'function cloneComponentBranchForInstance',
    'function createComponentInstanceFromNode',
  );
  assert.match(cloneInstance, /translatedDocumentDuplicateRecord\(clone, offset,/);
  assert.match(cloneInstance, /documentRecordReparentedToPage\(clone,/);
  assert.match(cloneInstance, /clone\.type = 'INSTANCE'/);
  assert.match(cloneInstance, /clone\.symbolId = sourceId/);
  assert.match(cloneInstance, /clone\.visible = clone\.visible !== false/);
  assert.match(cloneInstance, /clone\.locked = false/);
});

test('cut/paste main component across pages preserves master identity and instance links', async () => {
  const masterId = '1:125';
  const sourceBranch = collectSourceBranch(masterId);
  const linkedInstances = manifest.nodes.filter((node) => (
    node.type === 'INSTANCE' && node.symbolId === masterId
  ));
  assert.deepEqual(
    [sourceNodeById.get(masterId)?.name, sourceNodeById.get(masterId)?.type, linkedInstances.length],
    ['dots-vertical', 'SYMBOL', 4],
  );

  const nodeById = new Map(sourceNodeById);
  const childrenById = new Map(
    [...sourceChildrenById].map(([id, childIds]) => [id, childIds.slice()]),
  );
  const pageNodeIds = new Map(manifest.pages.map((page) => [
    page.id,
    manifest.nodes.filter((node) => node.pageId === page.id).map((node) => node.id),
  ]));
  const historyLabels = [];
  let currentPageId = '0:2';
  let clipboardText = '';
  let generatedId = 0;
  let deleteOptions = null;

  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `new-master-${++generatedId}`,
    syncNodeRecord: (id, node) => nodeById.set(id, node),
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: (node) => node?.type === 'SYMBOL',
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: () => {},
    currentPage: () => manifest.pages.find((page) => page.id === currentPageId),
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: (label) => historyLabels.push(label),
    selectedDocumentCommandIds: () => [masterId],
    documentCommandRootIdsForSelection: fixtureDocumentCommandRootIds,
    clipboardDocumentKey: () => 'ios-fixture-document',
    VIEWER_CLIPBOARD_KEY: '_figma_clipboard',
    VIEWER_CLIPBOARD_VERSION: '1',
    VIEWER_PASTE_OFFSET_PX: PASTE_OFFSET,
  });
  const commandController = createClipboardCommandController({
    buildClipboardPayloadFromSelection: controller.buildClipboardPayloadFromSelection,
    copyTextToClipboard: async (text) => {
      clipboardText = text;
      return true;
    },
    flashToolHint: () => {},
    nodeById,
    state: {
      selectedId: masterId,
      selectedLayerTreeId: masterId,
      structuralErasers: [],
    },
    captureStructuralEraserForBranch: () => null,
    deleteNodeBranch: (rootId, options) => {
      deleteOptions = options;
      for (const node of sourceBranch) {
        nodeById.delete(node.id);
      }
      childrenById.set(
        sourceNodeById.get(rootId).parentId,
        (childrenById.get(sourceNodeById.get(rootId).parentId) || []).filter((id) => id !== rootId),
      );
    },
    scheduleStructuralEraserClear: () => {},
    structuralMutationFinalize: () => {},
    withLocalHistorySuppressed: (fn) => fn(),
    pushLocalHistorySnapshot: (label) => historyLabels.push(label),
  });

  assert.equal(commandController.copySelectionCommand({ cut: true }), true);
  await Promise.resolve();
  const payload = JSON.parse(clipboardText);
  assert.equal(payload.operation, 'cut');
  assert.equal(payload.source_document_key, 'ios-fixture-document');
  assert.deepEqual(deleteOptions, { preserveComponentInstances: true });
  assert.equal(nodeById.has(masterId), false);

  currentPageId = '0:1';
  const result = controller.pasteClipboardPayload(payload);
  assert.equal(result.ok, true);
  assert.equal(nodeById.has(masterId), true, 'same-file cut/paste must restore the master ID');
  assert.equal(nodeById.get(masterId).type, 'SYMBOL');
  assert.equal(nodeById.get(masterId).pageId, '0:1');
  assert.equal(nodeById.get(masterId).parentId, '0:1');
  linkedInstances.forEach((instance) => {
    assert.equal(nodeById.get(instance.id)?.symbolId, masterId, `${instance.id} remains linked`);
  });
  assert.deepEqual(historyLabels, ['cut selection', 'paste selection']);
});

test('locked, hidden, and existing-instance duplicate constraints stay command-owner specific', () => {
  const lockedHidden = sourceNodeById.get('1:3');
  const hiddenInstance = sourceNodeById.get('1:1964');
  assert.deepEqual(
    [lockedHidden?.name, lockedHidden?.locked, lockedHidden?.visible],
    ['Grid', true, false],
  );
  assert.deepEqual(
    [
      hiddenInstance?.name,
      hiddenInstance?.type,
      hiddenInstance?.locked,
      hiddenInstance?.visible,
      hiddenInstance?.symbolId,
    ],
    ['_Y-axis line', 'INSTANCE', false, false, '1:1954'],
  );

  const lockedHiddenCopy = translatedDocumentDuplicateRecord(
    structuredClone(lockedHidden),
    { x: 0, y: 0 },
  );
  const hiddenInstanceCopy = translatedDocumentDuplicateRecord(
    structuredClone(hiddenInstance),
    { x: 0, y: 0 },
  );
  assert.equal(lockedHiddenCopy.locked, true);
  assert.equal(lockedHiddenCopy.visible, false);
  assert.equal(hiddenInstanceCopy.type, 'INSTANCE');
  assert.equal(hiddenInstanceCopy.symbolId, hiddenInstance.symbolId);
  assert.equal(hiddenInstanceCopy.visible, false);

  const commandEligibility = sourceBetween(
    viewerSource,
    'function documentNodeCommandEligible',
    'function documentCommandRootIdsForSelection',
  );
  assert.doesNotMatch(commandEligibility, /nodeEffectivelyLocked|nodeEffectivelyVisible/);
  const movableEligibility = sourceBetween(
    viewerSource,
    'function documentNodeSelectableForMove',
    'function moveToolDirectSelectionRequested',
  );
  assert.match(movableEligibility, /nodeEffectivelyVisible\(node\) && !nodeEffectivelyLocked\(node\)/);
  const duplicateBranch = sourceBetween(
    viewerSource,
    'function duplicateNodeBranch',
    'function transformWithTranslatedOrigin',
  );
  assert.match(duplicateBranch, /JSON\.parse\(JSON\.stringify\(source\)\)/);
  assert.match(duplicateBranch, /translatedDocumentDuplicateRecord\(clone, offset,/);
  assert.doesNotMatch(duplicateBranch, /clone\.visible =|clone\.locked =|clone\.symbolId =/);
  const instanceEligibility = sourceBetween(
    viewerSource,
    'function canCreateInstanceFromNode',
    'function canDetachComponentInstanceNode',
  );
  assert.match(instanceEligibility, /isComponentMasterNode\(node\)/);
  assert.doesNotMatch(instanceEligibility, /isComponentInstanceNode\(node\)/);
});

test('clipboard publication updates selection, Layers, realtime, persistence, and history restore owners', () => {
  const syncRecord = sourceBetween(
    viewerSource,
    'function syncNodeRecord(nodeId, nextNode)',
    'function applyMixedAutoLayoutEntries',
  );
  assert.match(syncRecord, /mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/);

  const finalize = sourceBetween(
    viewerSource,
    'function finalizeInsertedDocumentSelection(nextIds, options = {})',
    'function activateAltDuplicateNodeDrag',
  );
  assert.match(finalize, /setDocumentCommandSelection\(nextIds,/);
  assert.match(finalize, /persistLocalScene\(\)/);
  assert.match(finalize, /renderCanvas\(false,/);

  const mixedSelection = sourceBetween(
    selectionSource,
    'function setMixedSceneCommandSelection(treeIds, options = {})',
    'function toggleMixedSceneCommandSelection',
  );
  assert.match(mixedSelection, /renderSidebar: options\.renderSidebar !== false/);

  const restore = sourceBetween(
    viewerSource,
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory',
  );
  assert.match(restore, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(restore, /persistLocalScene\(\)/);
  assert.match(restore, /renderSidebarPanel\(\)/);
  assert.match(restore, /renderCanvas\(false,/);

  const undoRedo = sourceBetween(
    viewerSource,
    'function undoLocalHistory()',
    'function restoreDocumentVectorEditContextBeforeUndo',
  );
  assert.match(undoRedo, /function undoLocalHistory\([\s\S]*?restoreLocalHistorySnapshot\(previous\)/);
  assert.match(undoRedo, /function redoLocalHistory\([\s\S]*?restoreLocalHistorySnapshot\(next\)/);
});

test('copy, cut, and nested duplicate retain one structural transaction and branch selection contract', () => {
  const cut = sourceBetween(
    clipboardCommandSource,
    'function copySelectionCommand({ cut = false } = {})',
    'return {',
  );
  const clipboardWriteIndex = cut.indexOf('copyPayload().then');
  const historyIndex = cut.indexOf("pushLocalHistorySnapshot('cut selection')");
  const deleteIndex = cut.indexOf('deleteNodeBranch(rootId, {');
  assert.ok(clipboardWriteIndex >= 0);
  assert.ok(historyIndex > clipboardWriteIndex);
  assert.ok(deleteIndex > historyIndex);
  assert.match(cut, /deleteNodeBranch\(rootId, \{\s*preserveComponentInstances: true,\s*\}\)/);
  assert.match(cut, /structuralMutationFinalize\(state\.selectedId,/);

  const duplicateBranch = sourceBetween(
    viewerSource,
    'function duplicateNodeBranch(',
    'function transformWithTranslatedOrigin',
  );
  assert.match(duplicateBranch, /idMap\.set\(nodeId, nextId\)/);
  assert.match(duplicateBranch, /duplicatedDocumentBranchDraftMap\(idMap\)\.set\(clone\.id, clone\)/);
  assert.match(duplicateBranch, /duplicateNodeBranch\(childId, clone\.id, idMap, offset, false, false\)/);
  assert.match(duplicateBranch, /rewriteDuplicatedDocumentBranchReferences\(idMap\)/);

  const duplicateCommand = sourceBetween(
    viewerSource,
    'function duplicateDocumentSelectionCommand()',
    'function openTextLinkEditorCommand',
  );
  assert.match(duplicateCommand, /pushLocalHistorySnapshot\('duplicate selection'\)/);
  assert.match(duplicateCommand, /offset: \{ x: 0, y: 0 \}/);
  assert.match(duplicateCommand, /setMixedSceneCommandSelection\(nextTreeIds,/);
  assert.match(duplicateCommand, /renderSidebar: true/);
  assert.match(duplicateCommand, /fullCanvas: true/);
  assert.match(duplicateCommand, /persistLocalScene\(\)/);
});

test('top-level iOS frame duplicate uses the right-side placement path while nested duplicates stay in place', () => {
  const topLevelFrame = sourceNodeById.get('1:20649');
  const nestedFrame = sourceNodeById.get(SOURCE_ROOT_ID);
  assert.deepEqual(
    [
      topLevelFrame?.name,
      topLevelFrame?.type,
      topLevelFrame?.parentId,
      topLevelFrame?.pageId,
      topLevelFrame?.x,
      topLevelFrame?.width,
    ],
    ['Clinician View-Data Log', 'FRAME', '0:1', '0:1', 3099, 1440],
  );
  assert.equal(nestedFrame?.parentId === nestedFrame?.pageId, false);

  const topLevelOffset = documentDuplicateBranchOffset(topLevelFrame, {
    offset: { x: 0, y: 0 },
    placeTopLevelFrameToRight: true,
  });
  assert.deepEqual(topLevelOffset, {
    x: topLevelFrame.width + TOP_LEVEL_FRAME_DUPLICATE_GAP_PX,
    y: 0,
  });
  assert.deepEqual(
    documentDuplicateBranchOffset(nestedFrame, {
      offset: { x: 0, y: 0 },
      placeTopLevelFrameToRight: true,
    }),
    { x: 0, y: 0 },
  );
  const movedTopLevel = translatedDocumentDuplicateRecord(topLevelFrame, topLevelOffset, {
    translateLocalTransform: true,
  });
  assert.equal(movedTopLevel.x, 4579);
  assert.equal(movedTopLevel.y, topLevelFrame.y);
  assert.equal(
    movedTopLevel.absoluteTransform.m02,
    topLevelFrame.absoluteTransform.m02 + topLevelOffset.x,
  );
  const topLevelChild = sourceNodeById.get(sourceChildrenById.get(topLevelFrame.id)?.[0]);
  const movedChild = translatedDocumentDuplicateRecord(topLevelChild, topLevelOffset);
  assert.equal(movedChild.x, topLevelChild.x + topLevelOffset.x);
  assert.equal(movedChild.y, topLevelChild.y);
  assert.equal(
    movedChild.absoluteTransform.m02,
    topLevelChild.absoluteTransform.m02 + topLevelOffset.x,
  );
  assert.deepEqual(movedChild.localTransform, topLevelChild.localTransform);
  assert.equal(topLevelFrame.x, 3099, 'duplicate placement must not mutate the fixture source');

  const duplicateRoots = sourceBetween(
    viewerSource,
    'function duplicateDocumentRootIds(rootIds, options = {})',
    'function localObjectRootIdsForSelection',
  );
  assert.match(duplicateRoots, /placeTopLevelFrameToRight: options\.placeTopLevelFrameToRight === true/);

  const duplicateCommand = sourceBetween(
    viewerSource,
    'function duplicateDocumentSelectionCommand()',
    'function openTextLinkEditorCommand',
  );
  assert.match(duplicateCommand, /placeTopLevelFrameToRight: true/);

  const contextDuplicate = sourceBetween(
    viewerSource,
    "contextAction === 'duplicate-layer'",
    "contextAction === 'delete-layer'",
  );
  assert.match(contextDuplicate, /placeTopLevelFrameToRight: true/);
});

test('multi-frame duplicate preserves the exact spacing between unequal iOS roots', () => {
  const clinician = sourceNodeById.get('1:20649');
  const patient = sourceNodeById.get('1:20378');
  assert.deepEqual(
    [clinician?.name, clinician?.x, clinician?.width, patient?.name, patient?.x, patient?.width],
    ['Clinician View-Data Log', 3099, 1440, 'Patient View-Appointments', 1069, 390],
  );

  const selectionOffset = documentDuplicateSelectionOffset([clinician, patient], {
    offset: { x: 0, y: 0 },
    placeTopLevelFrameToRight: true,
  });
  const selectionWidth = Math.max(
    clinician.x + clinician.width,
    patient.x + patient.width,
  ) - Math.min(clinician.x, patient.x);
  const expectedSharedOffset = selectionWidth + TOP_LEVEL_FRAME_DUPLICATE_GAP_PX;

  assert.deepEqual(selectionOffset, { x: expectedSharedOffset, y: 0 });
  assert.equal(
    (patient.x + selectionOffset.x) - (clinician.x + selectionOffset.x),
    patient.x - clinician.x,
    'duplicate must preserve the selected roots’ original spacing',
  );

  const duplicateRoots = sourceBetween(
    viewerSource,
    'function duplicateDocumentRootIds(rootIds, options = {})',
    'function localObjectRootIdsForSelection',
  );
  assert.match(duplicateRoots, /documentDuplicateSelectionOffset\(/);
});

test('iOS Auto Layout duplicate inserts after each source and reflows in sibling order', () => {
  const parent = structuredClone(sourceNodeById.get('1:20243'));
  const source = structuredClone(sourceNodeById.get('1:20245'));
  const following = structuredClone(sourceNodeById.get('1:20258'));
  const leading = structuredClone(sourceNodeById.get('1:20244'));
  assert.deepEqual(
    [
      parent?.name,
      parent?.layoutMode,
      leading?.name,
      source?.name,
      following?.name,
      source?.y,
      following?.y,
    ],
    ['Frame 188', 'VERTICAL', 'Text', 'Metric item', 'Metric item', 507, 613],
  );

  const duplicate = {
    ...structuredClone(source),
    id: 'duplicate:1:20245',
    name: `${source.name} Copy`,
  };
  const appendedOrder = [leading.id, source.id, following.id, duplicate.id];
  const ordered = documentDuplicateSiblingOrder(
    appendedOrder,
    new Map([[source.id, duplicate.id]]),
  );
  assert.deepEqual(
    ordered,
    [leading.id, source.id, duplicate.id, following.id],
  );

  const records = new Map([
    [parent.id, parent],
    [leading.id, leading],
    [source.id, source],
    [following.id, following],
    [duplicate.id, duplicate],
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: parent.id,
    rootDraft: parent,
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === parent.id ? ordered : [],
    resolveLayout: (record) => resolveAutoLayoutSpec(record),
    isVisible: (record) => record?.visible !== false,
    includeAncestors: false,
    clone: structuredClone,
    round: (value) => Math.round(value * 100) / 100,
  });
  assert.deepEqual(
    [
      result.drafts.get(source.id).y,
      result.drafts.get(duplicate.id).y,
      result.drafts.get(following.id).y,
    ],
    [507, 613, 719],
  );

  const duplicateRoots = sourceBetween(
    viewerSource,
    'function duplicateDocumentRootIds(rootIds, options = {})',
    'function localObjectRootIdsForSelection',
  );
  assert.match(duplicateRoots, /documentDuplicateSiblingOrder\(/);
  assert.match(duplicateRoots, /normalizeSiblingOrder\(parentId\)/);
  assert.match(
    duplicateRoots,
    /applyMixedAutoLayoutEntries\(autoLayoutReflowEntriesForDraft\(cloneNodeRecord\(parent\),/,
  );

  const horizontalParent = sourceNodeById.get('1:20288');
  const horizontalChildren = sourceChildrenById.get(horizontalParent.id);
  assert.deepEqual(
    [horizontalParent.name, horizontalParent.layoutMode, horizontalChildren],
    [
      'Frame 1',
      'HORIZONTAL',
      ['1:20289', '1:20292', '1:20295', '1:20298', '1:20301'],
    ],
  );
  assert.deepEqual(
    documentDuplicateSiblingOrder(
      [...horizontalChildren, 'duplicate:1:20298', 'duplicate:1:20292'],
      new Map([
        ['1:20298', 'duplicate:1:20298'],
        ['1:20292', 'duplicate:1:20292'],
      ]),
    ),
    [
      '1:20289',
      '1:20292',
      'duplicate:1:20292',
      '1:20295',
      '1:20298',
      'duplicate:1:20298',
      '1:20301',
    ],
    'multi-selection duplicates must follow source sibling order, not selection order',
  );
});

test('document duplicate translates only root-local geometry while preserving descendant coordinates', () => {
  const duplicateRoots = sourceBetween(
    viewerSource,
    'function duplicateDocumentRootIds(rootIds, options = {})',
    'function localObjectRootIdsForSelection',
  );
  assert.match(
    duplicateRoots,
    /duplicateNodeBranch\(rootId, null, duplicateIdMap, branchOffset, false, true\)/,
  );

  const duplicateBranch = sourceBetween(
    viewerSource,
    'function duplicateNodeBranch(',
    'function transformWithTranslatedOrigin',
  );
  assert.match(duplicateBranch, /translateBranchRoot = isBranchRoot/);
  assert.match(duplicateBranch, /translateLocalTransform: translateBranchRoot/);
  assert.match(
    duplicateBranch,
    /duplicateNodeBranch\(childId, clone\.id, idMap, offset, false, false\)/,
  );
});

test('multi-selection Alt-drag keeps the dragged root as the active duplicate', () => {
  const sourceIds = ['1:20649', '1:20378'];
  const duplicateIds = ['copy-clinician', 'copy-patient'];
  assert.equal(
    duplicatedDocumentPrimaryRootId(sourceIds, duplicateIds, '1:20378'),
    'copy-patient',
  );
  assert.equal(
    duplicatedDocumentPrimaryRootId(sourceIds, duplicateIds, 'missing'),
    'copy-clinician',
  );

  const altDuplicate = sourceBetween(
    viewerSource,
    'function activateAltDuplicateNodeDrag',
    'function rollbackAltDuplicateNodeDrag',
  );
  assert.match(
    altDuplicate,
    /duplicatedDocumentPrimaryRootId\(rootIds, nextIds, dragState\.nodeId\)/,
  );
  assert.match(
    altDuplicate,
    /finalizeInsertedDocumentSelection\(nextIds, \{\s+scroll: false,\s+persist: false,\s+\}\)/,
  );
  assert.match(altDuplicate, /dragState\.dragRootIds = nextIds\.slice\(\)/);
  assert.match(altDuplicate, /dragState\.altDuplicateHistoryCursor = historyCursor/);

  const rollback = sourceBetween(
    viewerSource,
    'function rollbackAltDuplicateNodeDrag',
    'function cancelNodeDrag',
  );
  assert.match(rollback, /restoreLocalHistorySnapshot\(snapshot, \{ persist: false \}\)/);
  assert.match(rollback, /restoreLocalHistoryCursor\(cursor\)/);
  assert.match(rollback, /setDocumentCommandSelection\(restoreSelectionIds, \{ scroll: false \}\)/);
  assert.match(
    rollback,
    /function restoreAltDuplicateNodeDragToOriginal\(dragState\)[\s\S]*dragState\.nodeId = dragState\.originalNodeId/,
  );
  assert.match(rollback, /dragState\.branchSnapshots = dragState\.originalBranchSnapshots/);
  assert.match(rollback, /dragState\.altDuplicateCreated = false/);

  const update = sourceBetween(
    viewerSource,
    'function updateNodeDrag',
    'function finishNodeDrag',
  );
  assert.match(update, /altDuplicateRequested = event\.altKey === true/);
  assert.match(
    update,
    /!state\.nodeDrag\.altDuplicateRequested && state\.nodeDrag\.altDuplicateCreated[\s\S]*restoreAltDuplicateNodeDragToOriginal/,
  );

  const finish = sourceBetween(
    viewerSource,
    'function finishNodeDrag',
    'function constrainedLineEndpoint',
  );
  assert.match(finish, /moveNodeBranchSnapshotsWithGroupFits\(/);
  assert.match(
    finish,
    /if \(!dragState\.altDuplicateCreated\) \{[\s\S]*pushDocumentNodeChangesHistorySnapshot\('node branch', historyChanges/,
  );
  assert.match(finish, /syncNodeBranchRecordsFast\(\s*branchEntries,/);
  assert.match(
    finish,
    /if \(!fastCommit\) \{\s*syncNodeBranchRecords\(branchEntries, \{\s*history: false,/,
    'the fallback must not add a second history entry after the explicit branch checkpoint',
  );
  assert.match(finish, /renderInspector\(\)/);
  assert.match(finish, /renderQuickToolbar\(\)/);
  assert.match(
    finish,
    /dragState\.altDuplicateCreated && event\?\.altKey !== true[\s\S]*restoreAltDuplicateNodeDragToOriginal\(dragState\)/,
    'releasing Option before pointer-up must move the original rather than commit the duplicate',
  );

  const keyboardMap = sourceBetween(
    viewerSource,
    'function shortcutCommandForKeydown(event)',
    'function handleEditorShortcutKeydown(event)',
  );
  assert.match(
    keyboardMap,
    /primary && !event\.altKey && !event\.shiftKey && key === 'd'[\s\S]*return 'selection\.duplicate'/,
  );
  const keyboardDispatch = sourceBetween(
    viewerSource,
    "case 'selection.duplicate':",
    "case 'selection.nudge-left':",
  );
  assert.match(keyboardDispatch, /duplicateDocumentSelectionCommand\(\)/);
});

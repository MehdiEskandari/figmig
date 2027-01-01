import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createClipboardController } from './clipboard-controller.js';

const MANIFEST_PATH = new URL(
  '../../converter_app/jobs/f6f675a92cb34e6c8e8f40519e638ec6/manifest.json',
  import.meta.url,
);
const SOURCE_ROOT_ID = '1310:14354';
const SOURCE_MASTER_ID = '151:5289';
const SOURCE_STYLE_IDS = ['5:1838', '5:1840'];
const SOURCE_IMAGE_REF = 'ce51c99c935f742c3b69d9723f7b80fac7d96617';
const CLIPBOARD_KEY = '_figma_clipboard';

function hierarchyForNodes(nodes) {
  const childrenById = new Map();
  for (const node of nodes) {
    const parentId = node.parentId || '__root__';
    const childIds = childrenById.get(parentId) || [];
    childIds.push(node.id);
    childrenById.set(parentId, childIds);
  }
  return childrenById;
}

function styleRefId(value) {
  if (typeof value === 'string') return value;
  return value?.nodeId || value?.assetId || '';
}

function createSourceController(manifest) {
  const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
  const childrenById = hierarchyForNodes(manifest.nodes);
  const pageNodeIds = new Map(manifest.pages.map((page) => [
    page.id,
    manifest.nodes.filter((node) => node.pageId === page.id).map((node) => node.id),
  ]));
  return createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => 'unused',
    syncNodeRecord: () => {},
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: () => {},
    currentPage: () => manifest.pages.find((page) => page.id === '1002:6666'),
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
    selectedDocumentCommandIds: () => [SOURCE_ROOT_ID],
    documentCommandRootIdsForSelection: (ids) => ids,
    clipboardDocumentKey: () => 'ios-source-document',
    clipboardImageUrlForRef: (imageRef) => manifest.imageMap?.[imageRef] || '',
    clipboardStyleNodeForRef: (styleRef) => nodeById.get(styleRef) || null,
    VIEWER_CLIPBOARD_KEY: CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION: '1',
    VIEWER_PASTE_OFFSET_PX: 16,
  });
}

test('real iOS instance clipboard preserves cross-document component, style, and image dependencies', { skip: !hasFixture(new URL('../../converter_app/jobs/f6f675a92cb34e6c8e8f40519e638ec6/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const payload = createSourceController(manifest).buildClipboardPayloadFromSelection();
  assert.deepEqual(payload.root_ids, [SOURCE_ROOT_ID]);
  assert.equal(payload.nodes.length, 1, 'the decoded instance has no owned child records');
  assert.equal(payload.nodes[0].symbolId, SOURCE_MASTER_ID);
  assert.equal(payload.dependencies.component_root_ids[0], SOURCE_MASTER_ID);
  assert.equal(payload.dependencies.component_root_ids.includes('1147:10367'), true);
  assert.equal(payload.dependencies.components.length, 34);
  SOURCE_STYLE_IDS.forEach((styleId) => {
    assert.equal(payload.dependencies.styles.some((style) => style.id === styleId), true);
  });
  assert.equal(payload.dependencies.styles.length, 11);
  assert.match(
    payload.dependencies.image_map[SOURCE_IMAGE_REF],
    /\/jobs\/f6f675a92cb34e6c8e8f40519e638ec6\/assets\/images\//,
  );

  const targetPage = { id: 'target-page', type: 'PAGE' };
  const nodeById = new Map();
  const childrenById = new Map([[targetPage.id, []]]);
  const pageNodeIds = new Map([[targetPage.id, []]]);
  const historySnapshots = [];
  const realtimePublishedIds = [];
  const selectedIds = [];
  const registeredStyleIds = [];
  let sequence = 0;
  const destination = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `cross-doc-${++sequence}`,
    syncNodeRecord: (id, node) => {
      realtimePublishedIds.push(id);
      nodeById.set(id, node);
    },
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: (ids) => selectedIds.push(...ids),
    currentPage: () => targetPage,
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: (label) => historySnapshots.push({
      label,
      nodes: JSON.parse(JSON.stringify(Array.from(nodeById.values()))),
    }),
    selectedDocumentCommandIds: () => [],
    documentCommandRootIdsForSelection: (ids) => ids,
    clipboardDocumentKey: () => 'target-document',
    registerClipboardDependencyNode: (node) => {
      if (node.styleType) registeredStyleIds.push(node.id);
    },
    VIEWER_CLIPBOARD_KEY: CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION: '1',
    VIEWER_PASTE_OFFSET_PX: 16,
  });

  const result = destination.pasteClipboardPayload(payload);
  assert.deepEqual(result, {
    ok: true,
    count: 1,
    rootCount: 1,
    dependencyCount: 45,
  });
  assert.equal(historySnapshots.length, 1);
  assert.equal(historySnapshots[0].label, 'paste selection');
  assert.equal(selectedIds.length, 1);
  assert.equal(realtimePublishedIds.length, 46, 'one root plus every dependency publishes once');
  assert.equal(new Set(realtimePublishedIds).size, 46);
  assert.equal(registeredStyleIds.length, 11);
  assert.deepEqual(pageNodeIds.get(targetPage.id), selectedIds);

  const pasted = nodeById.get(selectedIds[0]);
  assert.notEqual(pasted.symbolId, SOURCE_MASTER_ID);
  assert.equal(nodeById.get(pasted.symbolId)?.type, 'SYMBOL');
  assert.equal(nodeById.get(pasted.symbolId)?.clipboardDependency, true);

  const pastedStyleRefs = pasted.instanceOverrides
    .map((override) => styleRefId(override.fillStyleRef))
    .filter(Boolean);
  assert.equal(pastedStyleRefs.length, 2);
  pastedStyleRefs.forEach((styleId) => {
    assert.equal(nodeById.get(styleId)?.styleType, 'FILL');
    assert.equal(nodeById.get(styleId)?.clipboardDependency, true);
  });
  const pastedImagePaint = pasted.instanceOverrides
    .flatMap((override) => override.fills || [])
    .find((paint) => paint.imageRef === SOURCE_IMAGE_REF);
  assert.match(pastedImagePaint.imageUrl, /\/jobs\/f6f675a92cb34e6c8e8f40519e638ec6\/assets\/images\//);

  const afterPaste = JSON.parse(JSON.stringify(Array.from(nodeById.values())));
  nodeById.clear();
  historySnapshots[0].nodes.forEach((node) => nodeById.set(node.id, node));
  assert.equal(nodeById.size, 0, 'undo snapshot removes pasted root and dependencies together');
  afterPaste.forEach((node) => nodeById.set(node.id, node));
  const reloaded = JSON.parse(JSON.stringify(Array.from(nodeById.values())));
  const reloadedById = new Map(reloaded.map((node) => [node.id, node]));
  const reloadedPaste = reloadedById.get(pasted.id);
  assert.equal(reloadedById.get(reloadedPaste.symbolId)?.type, 'SYMBOL');
  pastedStyleRefs.forEach((styleId) => assert.equal(reloadedById.get(styleId)?.styleType, 'FILL'));
  assert.equal(
    reloadedPaste.instanceOverrides
      .flatMap((override) => override.fills || [])
      .find((paint) => paint.imageRef === SOURCE_IMAGE_REF)
      .imageUrl,
    pastedImagePaint.imageUrl,
  );
});

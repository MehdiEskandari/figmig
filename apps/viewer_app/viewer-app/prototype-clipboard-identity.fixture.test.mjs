import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createClipboardController } from './clipboard-controller.js';
import { rewriteClipboardNodeReferences } from './clipboard-dependencies.js';

const MANIFEST_PATH = new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
);
const VIEWER_SOURCE_PATH = new URL('../viewer-app.js', import.meta.url);
const CLIPBOARD_KEY = '_figma_clipboard';
const INTERNAL_FLOW_ROOT_ID = '927:4072';
const EXTERNAL_NAVIGATION_ROOT_ID = '1045:2265';
const EXTERNAL_NAVIGATION_DESTINATION_ID = '1045:2261';
const COMPONENT_INSTANCE_FRAME_ID = '524:1753';
const COMPONENT_INSTANCE_ID = '524:1748';
const COMPONENT_SOURCE_VARIANT_ID = '451:2372';
const COMPONENT_DESTINATION_VARIANT_ID = '451:2394';
const COMPONENT_SET_ID = '451:2371';

function childrenByIdFor(nodes) {
  const childrenById = new Map();
  for (const node of nodes) {
    const children = childrenById.get(node.parentId) || [];
    children.push(node.id);
    childrenById.set(node.parentId, children);
  }
  return childrenById;
}

function collectNodeSubtree(nodeById, childrenById, rootId) {
  const nodes = [];
  const queue = [rootId];
  const seen = new Set();
  while (queue.length) {
    const nodeId = queue.shift();
    if (!nodeId || seen.has(nodeId)) continue;
    seen.add(nodeId);
    const node = nodeById.get(nodeId);
    if (!node) continue;
    nodes.push(node);
    queue.push(...(childrenById.get(nodeId) || []));
  }
  return nodes;
}

function sourceBetween(source, start, end) {
  const startIndex = source.indexOf(start);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return source.slice(startIndex, endIndex);
}

function createSourceController(manifest, selectedRootId, documentKey = 'videos-source') {
  const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
  const childrenById = childrenByIdFor(manifest.nodes);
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
    currentPage: () => manifest.pages.find((page) => page.id === nodeById.get(selectedRootId)?.pageId),
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: () => {},
    selectedDocumentCommandIds: () => [selectedRootId],
    documentCommandRootIdsForSelection: (ids) => ids,
    clipboardDocumentKey: () => documentKey,
    VIEWER_CLIPBOARD_KEY: CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION: '1',
    VIEWER_PASTE_OFFSET_PX: 16,
  });
}

function createDestinationController({
  documentKey = 'videos-source',
  initialNodes = [],
  currentPageId = 'target-page',
} = {}) {
  const page = { id: currentPageId, type: 'PAGE', topLevelIds: [] };
  const nodeById = new Map(initialNodes.map((node) => [node.id, structuredClone(node)]));
  const childrenById = childrenByIdFor(initialNodes);
  childrenById.set(page.id, childrenById.get(page.id) || []);
  const pageNodeIds = new Map([[page.id, initialNodes.map((node) => node.id)]]);
  const history = [];
  const selections = [];
  const publishedIds = [];
  let sequence = 0;
  const controller = createClipboardController({
    nodeById,
    childrenById,
    pageNodeIds,
    createLocalNodeId: () => `prototype-copy-${++sequence}`,
    syncNodeRecord: (id, node) => {
      publishedIds.push(id);
      nodeById.set(id, node);
    },
    normalizeSiblingOrder: () => {},
    canCreateInstanceFromNode: () => false,
    cloneComponentBranchForInstance: () => null,
    finalizeInsertedDocumentSelection: (ids) => selections.push(ids.slice()),
    currentPage: () => page,
    withLocalHistorySuppressed: (callback) => callback(),
    pushLocalHistorySnapshot: (label) => history.push({
      label,
      nodes: structuredClone(Array.from(nodeById.values())),
    }),
    selectedDocumentCommandIds: () => [],
    documentCommandRootIdsForSelection: (ids) => ids,
    clipboardDocumentKey: () => documentKey,
    registerClipboardDependencyNode: () => {},
    VIEWER_CLIPBOARD_KEY: CLIPBOARD_KEY,
    VIEWER_CLIPBOARD_VERSION: '1',
    VIEWER_PASTE_OFFSET_PX: 16,
  });
  return {
    controller,
    nodeById,
    childrenById,
    pageNodeIds,
    history,
    selections,
    publishedIds,
    page,
    sequence: () => sequence,
  };
}

function prototypeActions(nodes) {
  return nodes.flatMap((node) => (
    (node.prototypeInteractions || []).flatMap((interaction) => (
      (interaction.actions || []).map((action) => ({ node, interaction, action }))
    ))
  ));
}

test('real flow copy remaps every internal destination and preserves flow metadata through undo, redo, and reload', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const sourceById = new Map(manifest.nodes.map((node) => [node.id, node]));
  const sourceChildrenById = childrenByIdFor(manifest.nodes);
  const sourceBranch = collectNodeSubtree(
    sourceById,
    sourceChildrenById,
    INTERNAL_FLOW_ROOT_ID,
  );
  const sourceActions = prototypeActions(sourceBranch);
  assert.deepEqual(sourceById.get(INTERNAL_FLOW_ROOT_ID).prototypeStartingPoint, {
    name: 'Gallery',
    position: '!',
  });
  assert.equal(sourceActions.length, 4);
  assert.equal(sourceActions.every(({ action }) => action.navigationType === 'SCROLL_TO'), true);
  assert.equal(
    sourceActions.every(({ action }) => sourceBranch.some((node) => node.id === action.destinationId)),
    true,
  );

  const payload = createSourceController(manifest, INTERNAL_FLOW_ROOT_ID)
    .buildClipboardPayloadFromSelection();
  const destination = createDestinationController();
  const result = destination.controller.pasteClipboardPayload(payload);
  assert.deepEqual(result, { ok: true, count: sourceBranch.length, rootCount: 1 });
  assert.deepEqual(destination.history.map((entry) => entry.label), ['paste selection']);
  const pastedRootId = destination.selections[0][0];
  const pastedBranch = collectNodeSubtree(
    destination.nodeById,
    destination.childrenById,
    pastedRootId,
  );
  const pastedIds = new Set(pastedBranch.map((node) => node.id));
  const pastedActions = prototypeActions(pastedBranch);
  assert.deepEqual(
    destination.nodeById.get(pastedRootId).prototypeStartingPoint,
    sourceById.get(INTERNAL_FLOW_ROOT_ID).prototypeStartingPoint,
  );
  assert.equal(pastedActions.length, 4);
  assert.equal(
    pastedActions.every(({ action }) => pastedIds.has(action.destinationId)),
    true,
    'every internal flow wire must resolve inside the pasted branch',
  );
  assert.equal(
    pastedActions.every(({ action }) => !sourceById.has(action.destinationId)),
    true,
    'no pasted internal wire may retain a decoded source ID',
  );

  const afterPaste = structuredClone(Array.from(destination.nodeById.values()));
  destination.nodeById.clear();
  destination.history[0].nodes.forEach((node) => destination.nodeById.set(node.id, node));
  assert.equal(destination.nodeById.has(pastedRootId), false, 'undo removes the pasted branch');
  afterPaste.forEach((node) => destination.nodeById.set(node.id, node));
  const reloaded = structuredClone(Array.from(destination.nodeById.values()));
  const reloadedById = new Map(reloaded.map((node) => [node.id, node]));
  const reloadedActions = prototypeActions(reloaded);
  assert.deepEqual(reloadedById.get(pastedRootId).prototypeStartingPoint, {
    name: 'Gallery',
    position: '!',
  });
  assert.equal(reloadedActions.every(({ action }) => reloadedById.has(action.destinationId)), true);
});

test('real external navigation survives copy and same-document cut without becoming a stale remap', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const sourceById = new Map(manifest.nodes.map((node) => [node.id, node]));
  const sourceChildrenById = childrenByIdFor(manifest.nodes);
  const sourceBranch = collectNodeSubtree(
    sourceById,
    sourceChildrenById,
    EXTERNAL_NAVIGATION_ROOT_ID,
  );
  const sourceActions = prototypeActions(sourceBranch);
  assert.equal(sourceActions.length, 1);
  assert.equal(sourceActions[0].action.navigationType, 'NAVIGATE');
  assert.equal(sourceActions[0].action.destinationId, EXTERNAL_NAVIGATION_DESTINATION_ID);
  assert.equal(sourceBranch.some((node) => node.id === EXTERNAL_NAVIGATION_DESTINATION_ID), false);

  const copyPayload = createSourceController(manifest, EXTERNAL_NAVIGATION_ROOT_ID)
    .buildClipboardPayloadFromSelection();
  const externalDestination = sourceById.get(EXTERNAL_NAVIGATION_DESTINATION_ID);
  const copyDestination = createDestinationController({
    initialNodes: [{ ...externalDestination, parentId: 'target-page', pageId: 'target-page' }],
  });
  const copied = copyDestination.controller.pasteClipboardPayload(copyPayload);
  assert.equal(copied.ok, true);
  const copiedBranch = collectNodeSubtree(
    copyDestination.nodeById,
    copyDestination.childrenById,
    copyDestination.selections[0][0],
  );
  assert.equal(
    prototypeActions(copiedBranch)[0].action.destinationId,
    EXTERNAL_NAVIGATION_DESTINATION_ID,
  );

  const cutPayload = structuredClone(copyPayload);
  cutPayload.operation = 'cut';
  const cutDestination = createDestinationController();
  const cutResult = cutDestination.controller.pasteClipboardPayload(cutPayload);
  assert.equal(cutResult.ok, true);
  assert.equal(cutDestination.sequence(), 0, 'same-document cut must reuse the absent branch IDs');
  assert.equal(cutDestination.nodeById.has(EXTERNAL_NAVIGATION_ROOT_ID), true);
  assert.equal(
    prototypeActions(Array.from(cutDestination.nodeById.values()))[0].action.destinationId,
    EXTERNAL_NAVIGATION_DESTINATION_ID,
  );
});

test('real Change-to instance packages its component set and remaps the destination variant cross-document', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const sourceById = new Map(manifest.nodes.map((node) => [node.id, node]));
  const instance = sourceById.get(COMPONENT_INSTANCE_ID);
  assert.equal(instance.parentId, COMPONENT_INSTANCE_FRAME_ID);
  assert.equal(instance.symbolId, COMPONENT_SOURCE_VARIANT_ID);
  assert.equal(
    prototypeActions([instance])[0].action.destinationId,
    COMPONENT_DESTINATION_VARIANT_ID,
  );
  assert.equal(sourceById.get(COMPONENT_DESTINATION_VARIANT_ID).parentId, COMPONENT_SET_ID);

  const payload = createSourceController(manifest, COMPONENT_INSTANCE_FRAME_ID)
    .buildClipboardPayloadFromSelection();
  assert.equal(
    payload.dependencies.components.some((node) => node.id === COMPONENT_SET_ID),
    true,
    'component-state dependency closure must include the owning component set',
  );
  assert.equal(
    payload.dependencies.components.some((node) => node.id === COMPONENT_DESTINATION_VARIANT_ID),
    true,
    'component-state dependency closure must include the Change-to destination variant',
  );

  const destination = createDestinationController({ documentKey: 'foreign-document' });
  const result = destination.controller.pasteClipboardPayload(payload);
  assert.equal(result.ok, true);
  assert.deepEqual(destination.history.map((entry) => entry.label), ['paste selection']);
  assert.equal(
    new Set(destination.publishedIds).size,
    destination.publishedIds.length,
    'each pasted or dependency record must publish once with final references',
  );
  const pastedRoot = destination.nodeById.get(destination.selections[0][0]);
  const pastedInstance = collectNodeSubtree(
    destination.nodeById,
    destination.childrenById,
    pastedRoot.id,
  ).find((node) => node.name === instance.name && node.type === 'INSTANCE');
  const pastedAction = prototypeActions([pastedInstance])[0].action;
  assert.notEqual(pastedInstance.symbolId, COMPONENT_SOURCE_VARIANT_ID);
  assert.notEqual(pastedAction.destinationId, COMPONENT_DESTINATION_VARIANT_ID);
  const pastedSourceVariant = destination.nodeById.get(pastedInstance.symbolId);
  const pastedDestinationVariant = destination.nodeById.get(pastedAction.destinationId);
  assert.equal(pastedSourceVariant.type, 'SYMBOL');
  assert.equal(pastedDestinationVariant.type, 'SYMBOL');
  assert.equal(pastedSourceVariant.parentId, pastedDestinationVariant.parentId);
  assert.equal(destination.nodeById.get(pastedSourceVariant.parentId)?.clipboardDependency, true);

  const afterPaste = structuredClone(Array.from(destination.nodeById.values()));
  destination.nodeById.clear();
  destination.history[0].nodes.forEach((node) => destination.nodeById.set(node.id, node));
  assert.equal(destination.nodeById.has(pastedRoot.id), false, 'undo removes root and dependencies');
  afterPaste.forEach((node) => destination.nodeById.set(node.id, node));
  const reloaded = structuredClone(Array.from(destination.nodeById.values()));
  const reloadedById = new Map(reloaded.map((node) => [node.id, node]));
  const reloadedInstance = reloadedById.get(pastedInstance.id);
  const reloadedAction = prototypeActions([reloadedInstance])[0].action;
  assert.equal(reloadedById.get(reloadedInstance.symbolId)?.type, 'SYMBOL');
  assert.equal(reloadedById.get(reloadedAction.destinationId)?.type, 'SYMBOL');
  assert.equal(
    reloadedById.get(reloadedInstance.symbolId)?.parentId,
    reloadedById.get(reloadedAction.destinationId)?.parentId,
  );
});

test('real duplicate runtime remaps internal flow and component-state wires in one final publication', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const viewerSource = fs.readFileSync(VIEWER_SOURCE_PATH, 'utf8');
  const duplicateRuntimeSource = sourceBetween(
    viewerSource,
    'const duplicatedDocumentBranchDrafts',
    'function transformWithTranslatedOrigin',
  );

  function duplicateFixtureBranch(rootId) {
    const nodeById = new Map(manifest.nodes.map((node) => [node.id, structuredClone(node)]));
    const childrenById = childrenByIdFor(manifest.nodes);
    const pageNodeIds = new Map(manifest.pages.map((page) => [
      page.id,
      manifest.nodes.filter((node) => node.pageId === page.id).map((node) => node.id),
    ]));
    const publishedIds = [];
    const duplicateRuntime = new Function(
      'nodeById',
      'childrenById',
      'pageNodeIds',
      'nodeKind',
      'translatedDocumentDuplicateRecord',
      'rewriteClipboardNodeReferences',
      'syncNodeRecord',
      `${duplicateRuntimeSource}; return { duplicateNodeBranch };`,
    )(
      nodeById,
      childrenById,
      pageNodeIds,
      (node) => node?.type || 'Layer',
      (record) => record,
      rewriteClipboardNodeReferences,
      (id, node) => {
        publishedIds.push(id);
        nodeById.set(id, node);
      },
    );
    const idMap = new Map();
    const nextRootId = duplicateRuntime.duplicateNodeBranch(rootId, null, idMap, null, true);
    return { nodeById, childrenById, publishedIds, idMap, nextRootId };
  }

  const flowDuplicate = duplicateFixtureBranch(INTERNAL_FLOW_ROOT_ID);
  const duplicatedFlow = collectNodeSubtree(
    flowDuplicate.nodeById,
    flowDuplicate.childrenById,
    flowDuplicate.nextRootId,
  );
  assert.equal(flowDuplicate.publishedIds.length, flowDuplicate.idMap.size);
  assert.equal(new Set(flowDuplicate.publishedIds).size, flowDuplicate.idMap.size);
  assert.deepEqual(
    flowDuplicate.nodeById.get(flowDuplicate.nextRootId).prototypeStartingPoint,
    { name: 'Gallery', position: '!' },
  );
  const sourceById = new Map(manifest.nodes.map((node) => [node.id, node]));
  const sourceChildrenById = childrenByIdFor(manifest.nodes);
  const originalFlow = collectNodeSubtree(
    sourceById,
    sourceChildrenById,
    INTERNAL_FLOW_ROOT_ID,
  );
  prototypeActions(originalFlow).forEach(({ node, action }) => {
    const clonedSource = flowDuplicate.nodeById.get(flowDuplicate.idMap.get(node.id));
    const clonedAction = prototypeActions([clonedSource])[0].action;
    assert.equal(clonedAction.destinationId, flowDuplicate.idMap.get(action.destinationId));
  });

  const externalDuplicate = duplicateFixtureBranch(EXTERNAL_NAVIGATION_ROOT_ID);
  assert.equal(
    prototypeActions(collectNodeSubtree(
      externalDuplicate.nodeById,
      externalDuplicate.childrenById,
      externalDuplicate.nextRootId,
    ))[0].action.destinationId,
    EXTERNAL_NAVIGATION_DESTINATION_ID,
  );

  const componentDuplicate = duplicateFixtureBranch('446:2034');
  const duplicatedComponentSet = collectNodeSubtree(
    componentDuplicate.nodeById,
    componentDuplicate.childrenById,
    componentDuplicate.nextRootId,
  );
  const componentActions = prototypeActions(duplicatedComponentSet);
  assert.equal(componentActions.length, 6);
  componentActions.forEach(({ action }) => {
    assert.equal(new Set(componentDuplicate.idMap.values()).has(action.destinationId), true);
  });
  assert.deepEqual(
    componentDuplicate.nodeById.get(componentDuplicate.idMap.get('446:2035'))
      .prototypeStartingPoint,
    { name: 'Flow 1', position: '!' },
  );
  assert.equal(
    manifest.nodes.find((node) => node.id === '1018:2630')
      .prototypeInteractions[0].actions[0].destinationId,
    '446:2091',
    'duplicate must not mutate the imported fixture source',
  );
});

test('duplicate and Paste-to-replace publish remapped prototype references only after a complete branch map exists', () => {
  const viewerSource = fs.readFileSync(VIEWER_SOURCE_PATH, 'utf8');
  const duplicateBranch = sourceBetween(
    viewerSource,
    'function duplicateNodeBranch',
    'function transformWithTranslatedOrigin',
  );
  assert.match(duplicateBranch, /rewriteDuplicatedDocumentBranchReferences\(idMap\)/);

  const duplicateRoots = sourceBetween(
    viewerSource,
    'function duplicateDocumentRootIds(rootIds, options = {})',
    'function localObjectRootIdsForSelection',
  );
  assert.match(duplicateRoots, /const duplicateIdMap = new Map\(\)/);
  assert.match(
    duplicateRoots,
    /duplicateNodeBranch\(rootId, null, duplicateIdMap, branchOffset, false, true\)/,
  );
  assert.match(duplicateRoots, /rewriteDuplicatedDocumentBranchReferences\(duplicateIdMap\)/);

  const pasteToReplace = sourceBetween(
    viewerSource,
    'function pasteToReplaceSelectionCommand',
    'function pasteSelectionAnimationCommand',
  );
  assert.match(
    pasteToReplace,
    /rewriteClipboardNodeReferences\(clone, idMap\)/,
    'Paste-to-replace must rewrite internal prototype destinations into its new branch',
  );

  const duplicateCommand = sourceBetween(
    viewerSource,
    'function duplicateDocumentSelectionCommand()',
    'function openTextLinkEditorCommand',
  );
  assert.match(duplicateCommand, /pushLocalHistorySnapshot\('duplicate selection'\)/);
  const restore = sourceBetween(
    viewerSource,
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory',
  );
  assert.match(restore, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(restore, /persistLocalScene\(\)/);
  assert.match(restore, /renderSidebarPanel\(\)/);
  assert.match(restore, /renderCanvas\(false,/);
});

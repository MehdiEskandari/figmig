import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createSceneHierarchyModel,
  reparentMixedHierarchyKey,
} from './scene-hierarchy-model.js';

const fixtureUrl = new URL(
  '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json',
  import.meta.url,
);
const manifest = JSON.parse(await readFile(fixtureUrl, 'utf8'));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function iosTemplatesHierarchy() {
  const page = manifest.pages.find((entry) => entry.id === '1002:6666');
  assert.ok(page, 'iOS Templates page fixture is present');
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
  return createSceneHierarchyModel({
    pageId: page.id,
    documentById,
    documentChildrenByParent,
    rootDocumentIds: page.topLevelIds,
  });
}

test('iOS LockScreen widget variants reorder in decoded vertical Auto Layout flow order', () => {
  const hierarchy = iosTemplatesHierarchy();
  const parentKey = 'document:1324:17960';
  const weatherKey = 'document:1324:17939';
  const activityKey = 'document:1324:18007';
  const clockKey = 'document:1324:18024';

  assert.equal(hierarchy.entry(parentKey)?.record.name, '_LockScreen-widget');
  assert.equal(hierarchy.entry(parentKey)?.record.layoutMode, 'VERTICAL');
  assert.deepEqual(hierarchy.displayChildKeys(parentKey), [
    weatherKey,
    activityKey,
    clockKey,
  ]);

  const reordered = reparentMixedHierarchyKey(hierarchy, activityKey, parentKey, 0);
  assert.equal(reordered.changed, true);
  assert.deepEqual(reordered.displayChildKeys(parentKey), [
    activityKey,
    weatherKey,
    clockKey,
  ]);
  assert.deepEqual(reordered.childKeys(parentKey), reordered.displayChildKeys(parentKey));
  assert.equal(reordered.entry(activityKey)?.parentKey, parentKey);
  assert.equal(reordered.entry(activityKey)?.record.parentPosition, 'idx:00000000');
  assert.equal(reordered.entry(weatherKey)?.record.parentPosition, 'idx:00000001');
  assert.equal(reordered.entry(clockKey)?.record.parentPosition, 'idx:00000002');
});

test('iOS hierarchy evidence pins the instance restriction and nested component source', () => {
  const hierarchy = iosTemplatesHierarchy();
  const instance = hierarchy.entry('document:36:6687')?.record;
  const activity = hierarchy.entry('document:1324:18007')?.record;
  const outerRing = hierarchy.entry('document:1324:17995')?.record;

  assert.deepEqual({
    name: instance?.name,
    type: instance?.type,
    symbolId: instance?.symbolId,
    childCount: instance?.childCount,
  }, {
    name: '_Component Type',
    type: 'INSTANCE',
    symbolId: '10:2320',
    childCount: 0,
  });
  assert.equal(activity?.type, 'SYMBOL');
  assert.equal(outerRing?.parentId, activity?.id);
});

test('Layers reparent commits one history transaction, reflows Auto Layout, and rejects instance parents', () => {
  const reparent = sourceBetween(
    'function reparentLayerNodes(layerNodeIds, targetParentKey, displayIndex, primaryLayerNodeId = null)',
    'function structuralMutationFinalize(selectedId, options = {})',
  );

  assert.match(reparent, /targetLocked \|\|\s*\(targetEntry\?\.owner === 'document' && isComponentInstanceNode\(targetEntry\.record\)\)/);
  assert.match(reparent, /pushLocalHistorySnapshot\('reorder layer', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(reparent, /applyMixedHierarchyMutationRecords\(mutation, page, affectedParentKeys\)/);
  assert.match(reparent, /affectedParentKeys\.forEach\(\(parentKey\) => \{/);
  assert.match(reparent, /parent && autoLayoutInfo\(parent\)/);
  assert.match(reparent, /autoLayoutReflowEntriesForDraft\(cloneNodeRecord\(parent\), \{\s*includeAncestors: true,/);
  assert.match(reparent, /finalizeMixedHierarchyMutationSelection\(sourceKeys, targetParentKey, page, primarySourceKey\)/);
});

test('hierarchy finalization publishes Layers, Inspector, and Canvas from one selection snapshot', () => {
  const finalize = sourceBetween(
    'function finalizeMixedHierarchyMutationSelection(sourceKeyOrKeys, targetParentKey, page, primarySourceKey = null)',
    'function reparentLayerNodes(layerNodeIds, targetParentKey, displayIndex, primaryLayerNodeId = null)',
  );

  assert.match(finalize, /const previousSelectionState = captureInspectorSelectionState\(\)/);
  assert.match(finalize, /setMixedSceneCommandSelection\(sourceLayerIds, \{[\s\S]*render: false,[\s\S]*syncSurfaces: false,/);
  assert.match(finalize, /persistLocalScene\(\);\s*syncSelectionSurfaces\(\{/);
  assert.match(finalize, /previousSelectionState,[\s\S]*layerTree: activeTree,[\s\S]*renderSidebar: true,[\s\S]*forceInspector: true,[\s\S]*fullCanvas: true,/);
  assert.doesNotMatch(finalize, /\brenderSidebarPanel\(\)/);
  assert.doesNotMatch(finalize, /\brenderInspector\(\)/);
  assert.doesNotMatch(finalize, /\brenderQuickToolbar\(\)/);
  assert.doesNotMatch(finalize, /\brenderCanvas\(/);
});

test('layers-structure history snapshots retain full hierarchy, page, selection, and camera for undo/redo/reload', () => {
  const historySnapshot = sourceBetween(
    'function createLocalHistorySnapshot(label = \'\', options = {})',
    'function createDocumentVectorPointHistorySnapshot(label = \'\', options = {})',
  );
  const restore = sourceBetween(
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );
  const undoRedo = sourceBetween(
    'function undoLocalHistory()',
    'function restoreDocumentVectorEditContextBeforeUndo()',
  );

  assert.match(historySnapshot, /nodes: cloneHistoryValue\(nodes\)/);
  assert.match(historySnapshot, /pages: cloneHistoryValue\(data\.pages \|\| \[\]\)/);
  assert.match(historySnapshot, /selectedLayerTreeIds:/);
  assert.match(historySnapshot, /pageId: state\.pageId \|\| null/);
  assert.match(historySnapshot, /viewportCamera: pageViewportCameraSnapshot\(state\.pageId, state\.viewport\)/);
  assert.match(historySnapshot, /historyDomain: options\.historyDomain \|\| null/);
  assert.match(restore, /nodes\.splice\(0, nodes\.length, \.\.\.cloneHistoryValue\(snapshot\.nodes \|\| \[\]\)\)/);
  assert.match(restore, /rebuildNodeCollections\(\)/);
  assert.match(restore, /applyPageViewportCameraSnapshot\(/);
  assert.match(restore, /syncViewerLocationFromCurrentSelection\(\)/);
  assert.match(restore, /persistLocalScene\(\)/);
  assert.match(undoRedo, /localHistory\.redo\.push\(/);
  assert.match(undoRedo, /return restoreLocalHistorySnapshot\(previous\)/);
  assert.match(undoRedo, /localHistory\.undo\.push\(/);
  assert.match(undoRedo, /return restoreLocalHistorySnapshot\(next\)/);
});

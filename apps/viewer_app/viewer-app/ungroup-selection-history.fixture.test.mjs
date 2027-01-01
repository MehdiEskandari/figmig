import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createSceneHierarchyModel,
  promoteMixedHierarchyChildren,
} from './scene-hierarchy-model.js';

const fixtureUrl = new URL(
  '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json',
  import.meta.url,
);
const fixture = JSON.parse(await readFile(fixtureUrl, 'utf8'));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const selectionSource = await readFile(new URL('./selection-state-utils.js', import.meta.url), 'utf8');

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return source.slice(start, end);
}

function fixtureHierarchy(source = fixture) {
  const page = source.pages.find((entry) => entry.id === '5:54');
  assert.ok(page, 'decoded Components page is present');
  const documentById = new Map(
    source.nodes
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

test('decoded Dot group Ungroup preserves geometry and replaces its exact sibling slot', () => {
  const hierarchy = fixtureHierarchy();
  const groupKey = 'document:5:1250';
  const parentKey = 'document:5:1248';
  const ellipseKey = 'document:5:1251';
  const textKey = 'document:5:1252';
  const beforeGeometry = [ellipseKey, textKey].map((key) => {
    const record = hierarchy.entry(key)?.record;
    return {
      id: record?.id,
      x: record?.x,
      y: record?.y,
      width: record?.width,
      height: record?.height,
      rotation: record?.rotation,
    };
  });

  assert.deepEqual(hierarchy.childKeys(groupKey), [ellipseKey, textKey]);
  assert.deepEqual(hierarchy.displayChildKeys(groupKey), [textKey, ellipseKey]);
  assert.equal(hierarchy.childKeys(parentKey)[0], groupKey);

  const ungrouped = promoteMixedHierarchyChildren(hierarchy, groupKey);
  assert.equal(ungrouped.changed, true);
  assert.deepEqual(ungrouped.removedKeys, [groupKey]);
  assert.deepEqual(ungrouped.childKeys(parentKey).slice(0, 3), [
    ellipseKey,
    textKey,
    'document:5:1253',
  ]);
  assert.deepEqual(ungrouped.displayChildKeys(parentKey).slice(-2), [textKey, ellipseKey]);
  assert.equal(ungrouped.entry(ellipseKey)?.record.parentId, '5:1248');
  assert.equal(ungrouped.entry(textKey)?.record.parentId, '5:1248');
  assert.deepEqual([ellipseKey, textKey].map((key) => {
    const record = ungrouped.entry(key)?.record;
    return {
      id: record?.id,
      x: record?.x,
      y: record?.y,
      width: record?.width,
      height: record?.height,
      rotation: record?.rotation,
    };
  }), beforeGeometry);
});

test('decoded Ungroup topology survives commit, undo, redo, and persisted reload reconstruction', () => {
  const hierarchy = fixtureHierarchy();
  const groupKey = 'document:5:1250';
  const parentKey = 'document:5:1248';
  const promotedKeys = ['document:5:1251', 'document:5:1252'];
  const ungrouped = promoteMixedHierarchyChildren(hierarchy, groupKey);
  const persistedFixture = JSON.parse(JSON.stringify({
    ...fixture,
    nodes: fixture.nodes.flatMap((node) => {
      const key = `document:${node.id}`;
      if (ungrouped.removedKeys.includes(key)) {
        return [];
      }
      return ungrouped.changedKeys.includes(key)
        ? [ungrouped.entry(key).record]
        : [node];
    }),
  }));

  const committed = fixtureHierarchy(persistedFixture);
  assert.equal(committed.entry(groupKey), null);
  assert.deepEqual(committed.childKeys(parentKey).slice(0, 2), promotedKeys);

  const undone = fixtureHierarchy(JSON.parse(JSON.stringify(fixture)));
  assert.ok(undone.entry(groupKey));
  assert.deepEqual(undone.childKeys(groupKey), promotedKeys);
  assert.equal(undone.childKeys(parentKey)[0], groupKey);

  const redone = fixtureHierarchy(JSON.parse(JSON.stringify(persistedFixture)));
  assert.equal(redone.entry(groupKey), null);
  assert.deepEqual(redone.childKeys(parentKey).slice(0, 2), promotedKeys);
  assert.deepEqual(redone.displayChildKeys(parentKey).slice(-2), promotedKeys.slice().reverse());
});

test('Ungroup and layers-history finalizers publish one selection snapshot to all five surfaces', () => {
  const ungroup = sourceBetween(
    viewerSource,
    'function ungroupLayerSelections(layerNodeIds, primaryLayerNodeId = null)',
    'function ungroupLayerSelection(layerNodeId)',
  );
  const mutation = sourceBetween(
    viewerSource,
    'function applyMixedHierarchyMutationRecords(mutation, page, affectedParentKeys = [], options = {})',
    'function finalizeMixedHierarchyMutationSelection(sourceKeyOrKeys, targetParentKey, page, primarySourceKey = null)',
  );
  const finalize = sourceBetween(
    viewerSource,
    'function finalizeMixedHierarchyMutationSelection(sourceKeyOrKeys, targetParentKey, page, primarySourceKey = null)',
    'function reparentLayerNodes(layerNodeIds, targetParentKey, displayIndex, primaryLayerNodeId = null)',
  );
  const restore = sourceBetween(
    viewerSource,
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );
  const syncSurfaces = sourceBetween(
    selectionSource,
    'function syncSelectionSurfaces(options = {})',
    'function focusLocalObjectSelection(objectId, options = {})',
  );
  const inspector = sourceBetween(
    viewerSource,
    'function designMultiSelectionPanelMarkup(selection)',
    'function designAutoLayoutSectionMarkup(node)',
  );

  assert.match(ungroup, /pushLocalHistorySnapshot\('ungroup', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(ungroup, /finalizeMixedHierarchyMutationSelection\(promotedKeys, affectedParentKeys\[0\] \|\| '', page, preferredKey\)/);
  assert.equal(ungroup.match(/pushLocalHistorySnapshot\('ungroup'/g)?.length, 1);
  assert.ok(
    ungroup.indexOf('if (!mutation.changed)') < ungroup.indexOf("pushLocalHistorySnapshot('ungroup'"),
    'a no-op exits before the single history transaction',
  );
  assert.equal(mutation.match(/mirrorNodeMutationBatchToRealtime\(/g)?.length, 1);
  assert.match(finalize, /setMixedSceneCommandSelection\(sourceLayerIds, \{[\s\S]*render: false,[\s\S]*syncSurfaces: false,/);
  assert.match(finalize, /const primaryLayerId = layerTreeIdForSceneKey\(primarySourceKey \|\| sourceKeys\[0\] \|\| ''\)/);
  assert.match(finalize, /persistLocalScene\(\);\s*syncSelectionSurfaces\(\{/);
  assert.doesNotMatch(finalize, /\.focus\(|focusCanvasApplication/);
  assert.match(restore, /samePageLayersHistoryRestore[\s\S]*layerTreeCacheByPageId\.clear\(\);[\s\S]*const activeTree = buildLayerTreeForPage\(currentPage\(\)\);[\s\S]*syncSelectionSurfaces\(\{/);
  assert.match(restore, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(syncSurfaces, /renderSidebarPanel\(\)/);
  assert.match(syncSurfaces, /syncLocalSelectionDom\(layerTree\)/);
  assert.match(syncSurfaces, /renderQuickToolbar\(\)/);
  assert.match(syncSurfaces, /renderInspector\(\)/);
  assert.match(syncSurfaces, /renderCanvas\(false, canvasOptions\)/);
  assert.match(syncSurfaces, /syncCanvasApplicationAccessibility\?\.\(\)/);
  assert.match(inspector, /const vectorSelectionCount = \(selection\?\.entries \|\| \[\]\)\.length > 1/);
  assert.match(inspector, /mixedSelectionFrameHeaderMarkup\(aggregate, \{[\s\S]*selectionCount: selection.entries.length,[\s\S]*hideActions: vectorSelectionCount > 1/);
});

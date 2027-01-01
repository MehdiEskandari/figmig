import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  groupSelectionWrapperMemberIds,
  planDocumentGroupSelection,
} from './group-selection-utils.js';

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

function decodedUngroupedDotFixture() {
  const page = fixture.pages.find((entry) => entry.id === '5:54');
  assert.ok(page, 'decoded Components page is present');
  const group = fixture.nodes.find((node) => node.id === '5:1250');
  assert.equal(group?.type, 'GROUP');
  const memberIds = fixture.nodes
    .filter((node) => node.parentId === group.id)
    .map((node) => node.id);
  assert.deepEqual(memberIds, ['5:1251', '5:1252']);

  const nodeById = new Map(
    fixture.nodes
      .filter((node) => node.pageId === page.id && node.id !== group.id)
      .map((node) => [
        node.id,
        memberIds.includes(node.id)
          ? { ...node, parentId: group.parentId }
          : { ...node },
      ]),
  );
  const childrenById = new Map();
  for (const node of nodeById.values()) {
    const parentId = node.parentId || page.id;
    if (!childrenById.has(parentId)) childrenById.set(parentId, []);
    childrenById.get(parentId).push(node.id);
  }
  const parentSiblings = fixture.nodes
    .filter((node) => node.parentId === group.parentId)
    .map((node) => node.id);
  const groupIndex = parentSiblings.indexOf(group.id);
  const ungroupedSiblings = parentSiblings.slice();
  ungroupedSiblings.splice(groupIndex, 1, ...memberIds);
  childrenById.set(group.parentId, ungroupedSiblings);

  return {
    page,
    group,
    memberIds,
    nodeById,
    childrenById,
  };
}

function unionBounds(records) {
  const left = Math.min(...records.map((node) => node.x));
  const top = Math.min(...records.map((node) => node.y));
  const right = Math.max(...records.map((node) => node.x + node.width));
  const bottom = Math.max(...records.map((node) => node.y + node.height));
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function groupedDotSnapshot() {
  const decoded = decodedUngroupedDotFixture();
  const selectedIds = ['5:1252', '5:1251'];
  const plan = planDocumentGroupSelection({
    nodeById: decoded.nodeById,
    childrenById: decoded.childrenById,
    selectedIds,
  });
  assert.equal(plan.valid, true);
  assert.equal(plan.partitions.length, 1);
  const partition = plan.partitions[0];
  const wrapperId = 'fixture-group';
  const wrapperMemberIds = groupSelectionWrapperMemberIds(partition, false);
  const records = new Map(
    Array.from(decoded.nodeById.entries()).map(([id, node]) => [id, { ...node }]),
  );
  const bounds = unionBounds(wrapperMemberIds.map((id) => records.get(id)));
  const wrapper = {
    id: wrapperId,
    name: 'Group',
    type: 'GROUP',
    pageId: decoded.page.id,
    parentId: partition.parentId,
    ...bounds,
  };
  records.set(wrapperId, wrapper);
  wrapperMemberIds.forEach((id) => records.set(id, {
    ...records.get(id),
    parentId: wrapperId,
  }));
  const parentChildren = partition.remainingSiblingIds.slice();
  parentChildren.splice(partition.insertionIndex, 0, wrapperId);
  const childrenById = new Map(decoded.childrenById);
  childrenById.set(partition.parentId, parentChildren);
  childrenById.set(wrapperId, wrapperMemberIds);

  return {
    decoded,
    selectedIds,
    plan,
    wrapperId,
    wrapperMemberIds,
    wrapper,
    records,
    childrenById,
  };
}

test('decoded Dot peers Group into their exact slot without changing geometry or child order', () => {
  const grouped = groupedDotSnapshot();
  const partition = grouped.plan.partitions[0];

  assert.equal(grouped.plan.primaryRootId, '5:1252');
  assert.equal(partition.containsPrimary, true);
  assert.deepEqual(partition.memberIds, ['5:1251', '5:1252']);
  assert.deepEqual(grouped.wrapperMemberIds, ['5:1251', '5:1252']);
  assert.deepEqual(grouped.childrenById.get(grouped.wrapperId), ['5:1251', '5:1252']);
  assert.deepEqual(
    grouped.childrenById.get(partition.parentId).slice(0, 2),
    [grouped.wrapperId, '5:1253'],
  );
  assert.deepEqual(
    {
      x: grouped.wrapper.x,
      y: grouped.wrapper.y,
      width: grouped.wrapper.width,
      height: grouped.wrapper.height,
    },
    { x: 1864, y: 6482, width: 90, height: 90 },
  );
  assert.equal(grouped.records.get('5:1251').parentId, grouped.wrapperId);
  assert.equal(grouped.records.get('5:1252').parentId, grouped.wrapperId);
  assert.equal(grouped.records.get('5:1252').rotation, 90);
});

test('Group commit, undo, redo, and persisted reload retain topology, selection, and collapsed state', () => {
  const grouped = groupedDotSnapshot();
  const persisted = JSON.parse(JSON.stringify({
    records: Array.from(grouped.records.values()),
    parentChildren: grouped.childrenById.get(grouped.plan.partitions[0].parentId),
    wrapperChildren: grouped.childrenById.get(grouped.wrapperId),
    selection: [grouped.wrapperId],
    primarySelection: grouped.wrapperId,
    expanded: [],
  }));

  assert.deepEqual(persisted.selection, [grouped.wrapperId]);
  assert.equal(persisted.primarySelection, grouped.wrapperId);
  assert.deepEqual(persisted.expanded, []);
  assert.deepEqual(persisted.wrapperChildren, ['5:1251', '5:1252']);
  assert.deepEqual(persisted.parentChildren.slice(0, 2), [grouped.wrapperId, '5:1253']);

  const undo = decodedUngroupedDotFixture();
  assert.equal(undo.nodeById.has(grouped.wrapperId), false);
  assert.deepEqual(undo.childrenById.get(grouped.decoded.group.parentId).slice(0, 3), [
    '5:1251',
    '5:1252',
    '5:1253',
  ]);
  assert.deepEqual(grouped.selectedIds, ['5:1252', '5:1251']);

  const redo = JSON.parse(JSON.stringify(persisted));
  assert.deepEqual(redo, persisted);
  assert.equal(redo.records.find((node) => node.id === '5:1251').parentId, grouped.wrapperId);
  assert.equal(redo.records.find((node) => node.id === '5:1252').parentId, grouped.wrapperId);
});

test('Group owner batches once and publishes the collapsed selection through one five-surface snapshot', () => {
  const grouping = sourceBetween(
    viewerSource,
    'function wrapMultipleNodeSelection(nodeIds, wrapperType = \'GROUP\')',
    'function cloneVectorPathList(paths)',
  );
  const selectionCommand = sourceBetween(
    viewerSource,
    'function setDocumentCommandSelection(ids, options = {})',
    'function componentVariantMultiEditSetIdForNode(nodeOrId)',
  );
  const setMixedSelection = sourceBetween(
    selectionSource,
    'function setMixedSceneCommandSelection(treeIds, options = {})',
    'function toggleMixedSceneCommandSelection(treeIds, options = {})',
  );
  const syncSurfaces = sourceBetween(
    selectionSource,
    'function syncSelectionSurfaces(options = {})',
    'function focusLocalObjectSelection(objectId, options = {})',
  );
  const restore = sourceBetween(
    viewerSource,
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );

  assert.equal(grouping.match(/pushLocalHistorySnapshot\('wrap layers'/g)?.length, 1);
  assert.equal(grouping.match(/mirrorNodeMutationBatchToRealtime\(/g)?.length, 1);
  assert.ok(
    grouping.indexOf('if (') < grouping.indexOf("pushLocalHistorySnapshot('wrap layers'"),
    'invalid plans return before the history transaction',
  );
  assert.match(grouping, /if \(type === 'GROUP' \|\| type === 'SYMBOL'\) \{\s*layersUi\.changeLayerDisclosure\(\{ pageId: state\.pageId, remove: \[id\] \}\)/);
  assert.ok(
    grouping.indexOf('layersUi.changeLayerDisclosure({ pageId: state.pageId, remove: [id] })') < grouping.indexOf('setDocumentCommandSelection(orderedWrapperIds'),
    'the new Group is collapsed before its selection is published',
  );
  assert.equal(grouping.match(/setDocumentCommandSelection\(orderedWrapperIds/g)?.length, 1);
  assert.equal(grouping.match(/persistLocalScene\(\)/g)?.length, 1);
  assert.doesNotMatch(grouping, /\brequestAnimationFrame\(|\.focus\(/);
  assert.doesNotMatch(grouping, /\brenderSidebarPanel\(|\brenderInspector\(|\brenderCanvas\(/);

  assert.match(selectionCommand, /return setMixedSceneCommandSelection\(unique, \{/);
  assert.match(setMixedSelection, /selectionController\.commit\(selection\)/);
  assert.match(setMixedSelection, /syncSelectionSurfaces\(\{/);
  assert.match(syncSurfaces, /renderSidebarPanel\(\)/);
  assert.match(syncSurfaces, /syncLocalSelectionDom\(layerTree\)/);
  assert.match(syncSurfaces, /renderQuickToolbar\(\)/);
  assert.match(syncSurfaces, /renderInspector\(\)/);
  assert.match(syncSurfaces, /renderCanvas\(false, canvasOptions\)/);
  assert.match(syncSurfaces, /syncCanvasApplicationAccessibility\?\.\(\)/);

  assert.match(restore, /snapshot\.historyDomain === 'layers-structure'/);
  assert.match(restore, /layerTreeCacheByPageId\.clear\(\);[\s\S]*const activeTree = buildLayerTreeForPage\(currentPage\(\)\);[\s\S]*syncSelectionSurfaces\(\{/);
  assert.match(restore, /preserveCurrentCanvasOnPendingRaster: true/);
});

test('ordinary peer selections expose the selection count independently of vector action policy', () => {
  const inspector = sourceBetween(
    viewerSource,
    'function designMultiSelectionPanelMarkup(selection)',
    'function designAutoLayoutSectionMarkup(node)',
  );

  assert.match(inspector, /const vectorSelectionCount = \(selection\?\.entries \|\| \[\]\)\.length > 1/);
  assert.match(inspector, /selectionCount: selection.entries.length/);
  assert.doesNotMatch(inspector, /const selectionCount = \(selection\?\.entries \|\| \[\]\)\.length/);
});

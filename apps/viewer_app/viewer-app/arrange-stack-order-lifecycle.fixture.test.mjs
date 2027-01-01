import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  arrangeMixedHierarchyKeys,
  bringMixedHierarchyToFront,
  createSceneHierarchyModel,
  sendMixedHierarchyToBack,
} from './scene-hierarchy-model.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const menuDataSource = readFileSync(new URL('./menu-data.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
), 'utf8'));
const iosManifest = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));

function sourceBetween(source, start, end) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source start: ${start}`);
  assert.notEqual(endIndex, -1, `missing source end: ${end}`);
  return source.slice(startIndex, endIndex);
}

function manifestNodes(manifest) {
  return Array.isArray(manifest.nodes) ? manifest.nodes : Object.values(manifest.nodes || {});
}

function nodesById(manifest) {
  return new Map(manifestNodes(manifest).map((node) => [String(node.id), node]));
}

function fixtureHierarchy(manifest, pageId, parentIds) {
  const allNodes = manifestNodes(manifest);
  const allById = nodesById(manifest);
  const documentNodes = [];
  const childrenByParent = new Map([[pageId, parentIds.slice()]]);
  parentIds.forEach((parentId) => {
    const parent = allById.get(parentId);
    assert.ok(parent, `missing fixture parent ${parentId}`);
    const children = allNodes.filter((node) => String(node.parentId) === parentId);
    assert.ok(children.length > 1, `fixture parent ${parentId} needs siblings`);
    documentNodes.push(parent, ...children);
    childrenByParent.set(parentId, children.map((node) => String(node.id)));
  });
  return createSceneHierarchyModel({
    pageId,
    documentNodes,
    documentChildrenByParent: childrenByParent,
    rootDocumentIds: parentIds,
  });
}

test('real Videos and iOS records cover normal, locked, hidden, instance, and Auto Layout stacks', () => {
  const videosById = nodesById(videosManifest);
  const iosById = nodesById(iosManifest);

  assert.deepEqual(
    ['208:1941', '208:1942', '702:2208', '824:3992', '824:3993', '824:3994']
      .map((id) => videosById.get(id)?.parentId),
    Array(6).fill('208:1940'),
  );
  assert.equal(videosById.get('208:1942')?.locked, true);
  assert.equal(videosById.get('208:1941')?.type, 'INSTANCE');

  assert.equal(iosById.get('8:880')?.type, 'SYMBOL');
  assert.equal(iosById.get('1149:8681')?.parentId, '8:880');
  assert.equal(iosById.get('1149:8681')?.visible, false);
  assert.equal(iosById.get('1713:16186')?.type, 'INSTANCE');
  assert.equal(iosById.get('1713:16186')?.visible, false);

  assert.equal(iosById.get('5:45')?.layoutMode, 'VERTICAL');
  assert.equal(iosById.get('5:46')?.parentId, '5:45');
  assert.equal(iosById.get('5:46')?.type, 'INSTANCE');
});

test('real sibling records preserve multi-selection order and parent boundaries for all Arrange modes', () => {
  const model = fixtureHierarchy(videosManifest, '32:1267', ['208:1940', '372:1826']);
  const normalParent = 'document:208:1940';
  const componentParent = 'document:372:1826';
  const normalBefore = model.childKeys(normalParent);
  const componentBefore = model.childKeys(componentParent);
  const normalSelection = ['document:208:1941', 'document:824:3993'];
  const componentSelection = ['document:403:1981'];

  const front = arrangeMixedHierarchyKeys(
    model,
    [...normalSelection, ...componentSelection],
    'bring-to-front',
  );
  assert.deepEqual(front.childKeys(normalParent).slice(-2), normalSelection);
  assert.equal(front.childKeys(componentParent).at(-1), componentSelection[0]);
  assert.deepEqual(
    front.childKeys(normalParent).filter((key) => normalSelection.includes(key)),
    normalSelection,
  );

  const back = arrangeMixedHierarchyKeys(
    model,
    [...normalSelection, ...componentSelection],
    'send-to-back',
  );
  assert.deepEqual(back.childKeys(normalParent).slice(0, 2), normalSelection);
  assert.equal(back.childKeys(componentParent)[0], componentSelection[0]);

  const forward = arrangeMixedHierarchyKeys(model, ['document:702:2208'], 'bring-forward');
  assert.equal(
    forward.childKeys(normalParent).indexOf('document:702:2208'),
    normalBefore.indexOf('document:702:2208') + 1,
  );
  const backward = arrangeMixedHierarchyKeys(model, ['document:824:3992'], 'send-backward');
  assert.equal(
    backward.childKeys(normalParent).indexOf('document:824:3992'),
    normalBefore.indexOf('document:824:3992') - 1,
  );
  assert.deepEqual(model.childKeys(normalParent), normalBefore);
  assert.deepEqual(model.childKeys(componentParent), componentBefore);
});

test('real Auto Layout siblings reorder in flow order without crossing their parent', () => {
  const model = fixtureHierarchy(iosManifest, '0:1', ['5:45']);
  const parentKey = 'document:5:45';
  const before = model.childKeys(parentKey);
  assert.deepEqual(model.displayChildKeys(parentKey), before);

  const front = bringMixedHierarchyToFront(model, ['document:5:46']);
  const back = sendMixedHierarchyToBack(model, ['document:5:46']);
  assert.equal(front.childKeys(parentKey).at(-1), 'document:5:46');
  assert.equal(back.childKeys(parentKey)[0], 'document:5:46');
  assert.equal(front.entry('document:5:46')?.parentKey, parentKey);
  assert.equal(back.entry('document:5:46')?.parentKey, parentKey);
});

test('Canvas and Layers context menus expose Figma current front/back Arrange surface', () => {
  const helper = sourceBetween(
    viewerSource,
    'function arrangeContextMenuItems(',
    'function layerContextMenuItems(',
  );
  const documentMenu = sourceBetween(
    viewerSource,
    'function layerContextMenuItems(',
    'function localLayerContextMenuItems(',
  );
  const localMenu = sourceBetween(
    viewerSource,
    'function localLayerContextMenuItems(',
    'function layerContextMenuItemsForTreeNode(',
  );

  assert.match(helper, /'bring-to-front'[\s\S]*'send-to-back'/);
  assert.doesNotMatch(helper, /'bring-forward'|'send-backward'/);
  assert.equal((helper.match(/canArrangeSelectionMode\(/g) || []).length, 0);
  assert.equal((helper.match(/disabled \}/g) || []).length, 2);
  assert.match(helper, /ariaKeyshortcuts: ']'/);
  assert.match(helper, /ariaKeyshortcuts: '\['/);
  assert.match(documentMenu, /arrangeContextMenuItems\(node\.id, \{ disabled: disableStructural \}\)/);
  assert.match(localMenu, /\.\.\.arrangeContextMenuItems\(layerNodeId\)/);
});

test('menu labels, shortcut resolver, and archived live mappings agree on bracket ownership', () => {
  assert.match(menuDataSource, /label: 'Bring to front', shortcut: ']'/);
  assert.match(menuDataSource, /label: 'Bring forward', shortcut: '⌘]'/);
  assert.match(menuDataSource, /label: 'Send backward', shortcut: '⌘\['/);
  assert.match(menuDataSource, /label: 'Send to back', shortcut: '\['/);

  const resolver = sourceBetween(
    viewerSource,
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(',
  );
  assert.match(resolver, /primary[\s\S]*BracketRight'\) return 'arrange\.bring-forward'/);
  assert.match(resolver, /primary[\s\S]*BracketLeft'\) return 'arrange\.send-backward'/);
  assert.match(resolver, /noPrimary[\s\S]*BracketRight'\) return 'arrange\.bring-to-front'/);
  assert.match(resolver, /noPrimary[\s\S]*BracketLeft'\) return 'arrange\.send-to-back'/);
});

test('Arrange opens one history mutation only after a change and republishes persistence and all selection surfaces', () => {
  const arrange = sourceBetween(
    viewerSource,
    'function arrangeSelectionCommand(mode)',
    'function createComponentSelectionCommand()',
  );
  const finalize = sourceBetween(
    viewerSource,
    'function finalizeMixedHierarchyMutationSelection(',
    'function reparentLayerNodes(',
  );
  const apply = sourceBetween(
    viewerSource,
    'function applyMixedHierarchyMutationRecords(',
    'function finalizeMixedHierarchyMutationSelection(',
  );

  assert.ok(
    arrange.indexOf('if (!mutation.changed) return false;')
      < arrange.indexOf("pushLocalHistorySnapshot('arrange layers'"),
  );
  assert.equal((arrange.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.match(arrange, /historyDomain: 'layers-structure'/);
  assert.match(arrange, /applyMixedHierarchyMutationRecords\(mutation, page, affectedParentKeys\)/);
  assert.match(arrange, /autoLayoutReflowEntriesForDraft/);
  assert.match(arrange, /finalizeMixedHierarchyMutationSelection\(/);
  assert.match(apply, /mirrorNodeMutationBatchToRealtime\(realtimeEntries, previousNodesById\)/);
  assert.match(finalize, /persistLocalScene\(\)/);
  assert.match(finalize, /syncSelectionSurfaces\(\{/);
  assert.match(finalize, /renderSidebar: true/);
  assert.match(finalize, /forceInspector: true/);
  assert.match(finalize, /fullCanvas: true/);
});

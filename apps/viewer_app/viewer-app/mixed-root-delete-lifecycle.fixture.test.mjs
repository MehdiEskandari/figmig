import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createSceneHierarchyModel,
  deleteMixedHierarchyBranches,
} from './scene-hierarchy-model.js';

const manifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const shortcutSource = readFileSync(new URL('./selection-shortcut-utils.js', import.meta.url), 'utf8');

function sourceBetween(source, startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return source.slice(start, end);
}

test('real iOS tab instance exposes a visible virtual child that Delete must hide, not remove', () => {
  const instance = nodeById.get('8:1981');
  const master = nodeById.get(instance.symbolId);
  const visibleMasterChild = manifest.nodes.find((node) => (
    node.parentId === master.id && node.id === '8:882'
  ));

  assert.deepEqual(
    {
      instanceType: instance.type,
      instanceParentId: instance.parentId,
      masterId: master.id,
      masterType: master.type,
      childType: visibleMasterChild.type,
      childVisible: visibleMasterChild.visible,
    },
    {
      instanceType: 'INSTANCE',
      instanceParentId: '8:1980',
      masterId: '8:880',
      masterType: 'SYMBOL',
      childType: 'TEXT',
      childVisible: true,
    },
  );
});

test('mixed document/local delete removes roots atomically and dedupes a selected descendant', () => {
  const parent = nodeById.get('8:1980');
  const first = nodeById.get('8:1981');
  const second = nodeById.get('8:1982');
  const documents = new Map([
    [parent.id, parent],
    [first.id, first],
    [second.id, second],
  ]);
  const hierarchy = createSceneHierarchyModel({
    pageId: parent.pageId,
    documentById: documents,
    documentChildrenByParent: new Map([
      [parent.pageId, [parent.id]],
      [parent.id, [first.id, second.id]],
    ]),
    rootDocumentIds: [parent.id],
    localObjects: [
      {
        id: 'fixture-local-root',
        kind: 'rectangle',
        pageId: parent.pageId,
        parentId: parent.id,
        parentOwner: 'document',
        parentPosition: 'idx:00000002',
      },
      {
        id: 'fixture-local-child',
        kind: 'ellipse',
        pageId: parent.pageId,
        parentId: 'fixture-local-root',
        parentOwner: 'local',
      },
    ],
  });
  const result = deleteMixedHierarchyBranches(hierarchy, [
    `document:${first.id}`,
    'local:fixture-local-root',
    'local:fixture-local-child',
  ]);

  assert.deepEqual(result.removedKeys, [
    `document:${first.id}`,
    'local:fixture-local-root',
    'local:fixture-local-child',
  ]);
  assert.deepEqual(result.childKeys(`document:${parent.id}`), [`document:${second.id}`]);
  assert.equal(result.entry('local:fixture-local-root'), null);
  assert.equal(result.entry('local:fixture-local-child'), null);
});

test('mixed delete routes virtual instance descendants to one override draft', () => {
  const owner = sourceBetween(
    viewerSource,
    'function mixedSelectionDeleteRootEntries(',
    'function deleteDocumentSelectionCommand()',
  );

  assert.match(owner, /mixedSelectionDeleteRootEntries\(selectedEntries, layerTree\)/);
  assert.match(owner, /layerTree\?\.byId\?\.get\(entry\?\.treeId\)\?\.parentId/);
  assert.match(owner, /layerNode\?\.layerVirtual/);
  assert.match(owner, /layerNode\.visible === false/);
  assert.match(owner, /updateInstanceOverrideEntry/);
  assert.match(owner, /visible: sourceVisible \? false : null/);
  assert.match(owner, /structuralEntries = rootEntries\.filter/);
  assert.match(owner, /virtualOwnerDrafts\.forEach\(\(draft, ownerId\)/);
  assert.match(owner, /nodeById\.has\(virtualEntries\[0\]\?\.targetId\)/);
  assert.ok(
    owner.indexOf('nodeEffectivelyLocked(node)')
      < owner.indexOf("layerTree?.byId?.get(entry.treeId)?.layerVirtual"),
    'the owning instance lock must reject the virtual override before mutation',
  );
});

test('mixed delete owns one history, realtime batch, persistence, and same-frame publication', () => {
  const owner = sourceBetween(
    viewerSource,
    'function deleteMixedSelectionCommand()',
    'function deleteDocumentSelectionCommand()',
  );

  assert.equal((owner.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.match(owner, /withRealtimeNodeMirrorSuppressed/);
  assert.match(owner, /withLocalHistorySuppressed/);
  assert.equal((owner.match(/mirrorNodeMutationBatchToRealtime\(/g) || []).length, 1);
  assert.match(owner, /replaceLocalObjectsState\(nextLocalObjects, \{ persist: false \}\)/);
  assert.match(owner, /applyMixedAutoLayoutEntries\(reflowEntries, \{ persistLocalEntries: false \}\)/);
  assert.match(owner, /structuralMutationFinalize\(fallbackDocumentId, \{[\s\S]*render: false/);
  assert.match(owner, /syncSelectionSurfaces\(\{[\s\S]*renderSidebar: true,[\s\S]*forceInspector: true,[\s\S]*fullCanvas: true/);
  assert.doesNotMatch(owner, /centerCamera|fitCamera|state\.viewport\s*=/);
});

test('Delete and Backspace remain gated from editable, text, vector, and Escape owners', () => {
  const handler = sourceBetween(
    viewerSource,
    'function handleEditorShortcutKeydown(event)',
    'let viewportZoomModifierActive = false',
  );
  const command = sourceBetween(
    viewerSource,
    'function shortcutCommandForKeydown(event)',
    'function handleEditorShortcutKeydown(event)',
  );

  assert.match(shortcutSource, /viewerKeyboardIsTextInputTarget\(target\) \|\| viewerKeyboardHasTextEditingMode\(\)/);
  assert.match(handler, /if \(viewerShortcutEditableTarget\(event\.target\)/);
  assert.match(handler, /if \(event\.defaultPrevented && !drawerFeedback\)/);
  assert.match(command, /if \(unmodifiedEscape && vectorEditActive\)/);
  assert.match(command, /vector\.delete-heal-points' : 'vector\.delete-points'/);
  assert.ok(
    command.indexOf("if (event.key === 'Escape'")
      < command.indexOf("return 'selection.delete'"),
    'Escape ownership must resolve before root deletion',
  );
  assert.match(command, /\(event\.key === 'Backspace' \|\| event\.key === 'Delete'\)[\s\S]*return 'selection\.delete'/);
});

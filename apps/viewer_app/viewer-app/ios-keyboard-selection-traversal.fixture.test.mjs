import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createNodeOrderUtils } from '../core/node-order.js';
import { layerTreeDisplayOrderForParent } from './layer-tree-order-utils.js';
import { siblingSelectionTarget } from './selection-shortcut-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('iOS nested canvas Tab traversal follows the Layers outline order', () => {
  const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
  const parent = nodeById.get('1:59');
  const { compareNodeTreeOrder } = createNodeOrderUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
  });
  const sceneOrder = manifest.nodes
    .filter((node) => node.parentId === parent.id)
    .sort(compareNodeTreeOrder)
    .map((node) => node.id);
  const layerOutlineOrder = layerTreeDisplayOrderForParent(sceneOrder, parent);

  assert.equal(parent.name, 'Size=md');
  assert.equal(parent.pageId, '0:2');
  assert.deepEqual(sceneOrder, ['1:60', '1:63', '1:66', '1:69']);
  assert.deepEqual(layerOutlineOrder, ['1:69', '1:66', '1:63', '1:60']);
  assert.equal(siblingSelectionTarget(['1:69'], layerOutlineOrder, 1), '1:66');
  assert.equal(siblingSelectionTarget(['1:66'], layerOutlineOrder, -1), '1:69');
});

test('canvas sibling traversal filters unavailable layers before using shared display order', () => {
  const siblingCommand = sourceBetween(
    'function selectSiblingCommand(offset)',
    'function frameSelectionCommand()',
  );

  assert.match(siblingCommand, /const parent = nodeById\.get\(selected\.parentId\) \|\| null/);
  assert.match(siblingCommand, /const siblingIds = displayLayerOrder\(/);
  assert.match(siblingCommand, /nodeEffectivelyVisible\(sibling\)/);
  assert.match(siblingCommand, /!nodeEffectivelyLocked\(sibling\)/);
  assert.match(siblingCommand, /siblingSelectionTarget\([\s\S]*siblingIds,[\s\S]*offset/);
  assert.match(siblingCommand, /setDocumentCommandSelection\(\[nextId\], \{[\s\S]*scroll: true,[\s\S]*center: false,[\s\S]*forceInspector: true/);
  assert.doesNotMatch(siblingCommand, /pushLocalHistorySnapshot|persistLocalScene|syncNodeRecord|writeSharedRecord/);
});

test('Tab traversal remains canvas-focused and leaves editable and modal focus ownership alone', () => {
  const shortcutMap = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(commandId, event = null)',
  );
  const shortcutHandler = sourceBetween(
    'function handleEditorShortcutKeydown(event)',
    'document.addEventListener(\'keydown\', updateViewportZoomModifier',
  );

  assert.match(shortcutMap, /event\.key === 'Tab' && viewerShortcutCanvasApplicationTarget\(event\.target\)[\s\S]*return 'selection\.select-next-sibling'/);
  assert.match(shortcutMap, /event\.key === 'Tab' && viewerShortcutCanvasApplicationTarget\(event\.target\)[\s\S]*event\.shiftKey[\s\S]*return 'selection\.select-previous-sibling'/);
  assert.match(shortcutHandler, /viewerShortcutEditableTarget\(event\.target\)[\s\S]*return/);
  assert.match(shortcutHandler, /event\.defaultPrevented[\s\S]*return/);
});

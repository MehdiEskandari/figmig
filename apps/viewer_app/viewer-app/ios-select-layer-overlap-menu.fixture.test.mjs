import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { normalizeCanvasSelectLayerCandidates } from './canvas-context-menu-utils.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const selectionSource = fs.readFileSync(new URL('./selection-state-utils.js', import.meta.url), 'utf8');
const manifest = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014da0/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function functionSource(source, name, nextName) {
  const start = source.indexOf(`function ${name}`);
  assert.notEqual(start, -1, `${name} must exist`);
  const end = source.indexOf(`function ${nextName}`, start);
  assert.notEqual(end, -1, `${nextName} must exist after ${name}`);
  return source.slice(start, end);
}

test('Select Layer audit locks a real overlapping iOS wallpaper, mask, and title stack', () => {
  const nodes = ['1319:26239', '1319:26240', '1319:26241', '1319:26244']
    .map((id) => manifest.nodes.find((node) => node.id === id));
  assert.deepEqual(nodes.map((node) => [node?.id, node?.name, node?.type, node?.parentId]), [
    ['1319:26239', 'iOS 16', 'FRAME', '1319:26168'],
    ['1319:26240', 'iOS 16 Wallpaper', 'INSTANCE', '1319:26239'],
    ['1319:26241', 'Mask', 'BOOLEAN_OPERATION', '1319:26239'],
    ['1319:26244', 'iOS 16', 'TEXT', '1319:26239'],
  ]);
  assert.ok(nodes.slice(1).every((node) => node.pageId === '1002:6668'));
});

test('menu normalization preserves front-to-back mixed order and locked labels while filtering hidden duplicates', () => {
  assert.deepEqual(normalizeCanvasSelectLayerCandidates([
    { id: 'local:front', name: 'Local note', visible: true, locked: false },
    { id: 'document:1319:26244', name: 'iOS 16', visible: true, locked: false },
    { id: 'document:locked', name: 'Mask', visible: true, locked: true },
    { id: 'document:hidden', name: 'Hidden', visible: false, locked: false },
    { id: 'local:front', name: 'Duplicate', visible: true, locked: false },
  ]), [
    { id: 'local:front', label: 'Local note', locked: false },
    { id: 'document:1319:26244', label: 'iOS 16', locked: false },
    { id: 'document:locked', label: 'Mask', locked: true },
  ]);
});

test('inventory reuses hit order but materializes local and document owners and excludes virtual or hidden entries', () => {
  const inventory = functionSource(
    viewerSource,
    'canvasSelectLayerCandidatesAtWorldPoint',
    'inspectorSelectionActionMenuItems',
  );
  assert.match(inventory, /documentHitCandidatesAtWorldPoint\(worldX, worldY, page\)/);
  assert.match(inventory, /\.filter\(\(entry\) => !isVirtualSelectionCandidate\(entry\)\)/);
  assert.match(inventory, /entry\?\.sourceOwner === 'local'/);
  assert.match(inventory, /localObjectEffectivelyVisible\(object, localLookup\)/);
  assert.match(inventory, /localObjectEffectivelyLocked\(object, localLookup\)/);
  assert.match(inventory, /nodeEffectivelyVisible\(node\)/);
  assert.match(inventory, /nodeEffectivelyLocked\(node\)/);
  assert.doesNotMatch(inventory, /documentSelectionCandidateIdsAtWorldPoint/);
});

test('submenu replacement and Shift toggle share one mixed document-local selection publication', () => {
  const clickStart = viewerSource.indexOf("el.contextSubmenu?.addEventListener('click'");
  const clickEnd = viewerSource.indexOf("el.contextNestedSubmenu?.addEventListener('click'", clickStart);
  const click = viewerSource.slice(clickStart, clickEnd);
  assert.match(click, /canvasSelectLayerCandidates\.find\(\(entry\) => entry\.key === id\)/);
  assert.match(click, /event\.shiftKey[\s\S]*toggleMixedSceneCommandSelection/);
  assert.match(click, /setMixedSceneCommandSelection/);
  assert.match(click, /allowNonMovable: true/);
  assert.doesNotMatch(click, /history|persist|realtime/i);

  const setMixed = functionSource(
    selectionSource,
    'setMixedSceneCommandSelection',
    'toggleMixedSceneCommandSelection',
  );
  const sync = functionSource(
    selectionSource,
    'syncSelectionSurfaces',
    'focusLocalObjectSelection',
  );
  assert.match(setMixed, /selectionController\.commit\(selection\)/);
  assert.match(setMixed, /syncSelectionSurfaces\(/);
  assert.match(sync, /updateLayerSelectionDom/);
  assert.match(sync, /renderInspector/);
  assert.match(sync, /refreshSelectionChromeFast/);
  assert.match(sync, /syncCanvasApplicationAccessibility/);
});

test('Select Layer keyboard path enters the submenu, roves, returns left, and Escape restores Canvas focus', () => {
  const mainStart = viewerSource.indexOf("el.contextMenu?.addEventListener('keydown'");
  const mainEnd = viewerSource.indexOf("el.contextSubmenu?.addEventListener('keydown'", mainStart);
  const main = viewerSource.slice(mainStart, mainEnd);
  const subStart = mainEnd;
  const subEnd = viewerSource.indexOf("el.contextNestedSubmenu?.addEventListener('keydown'", subStart);
  const submenu = viewerSource.slice(subStart, subEnd);

  assert.match(main, /\['ArrowRight', 'Enter', ' '\]/);
  assert.match(main, /maybeOpenContextSubmenu\(document\.activeElement\)/);
  assert.match(main, /focusContextMenuItem\(el\.contextSubmenu, 'Home'\)/);
  assert.match(submenu, /event\.key === 'ArrowLeft'/);
  assert.match(submenu, /trigger\?\.focus/);
  assert.match(submenu, /focusContextMenuItem\(el\.contextSubmenu, event\.key\)/);
  assert.match(submenu, /closeContextMenu\(\{ restoreFocus: true \}\)/);
});

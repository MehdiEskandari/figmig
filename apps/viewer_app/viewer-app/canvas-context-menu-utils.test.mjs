import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createContextMenuNativeOwner } from './context-menu-native-owner.js';
import { renderContextMenuRoot } from './context-menu-test-support.mjs';

import {
  CANVAS_CONTEXT_MENU_TARGET,
  normalizeCanvasSelectLayerCandidates,
  resolveCanvasContextMenuTarget,
} from './canvas-context-menu-utils.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const iosManifest = JSON.parse(fs.readFileSync(path.resolve(
  here,
  '..',
  '..',
  'converter_app',
  'jobs',
  'ios16-nested-props-20260728',
  'manifest.json',
), 'utf8'));

function functionSource(name) {
  const marker = viewerSource.includes(`async function ${name}(`) ? `async function ${name}(` : `function ${name}(`;
  const start = viewerSource.indexOf(marker);
  assert.notEqual(start, -1, `${name} must exist`);
  const boundary = /\n    (?:async )?function /.exec(viewerSource.slice(start + marker.length));
  assert.ok(boundary, `${name} boundary must exist`);
  return viewerSource.slice(start, start + marker.length + boundary.index);
}

test('ordinary right-click distinguishes the current selection from blank canvas', () => {
  assert.deepEqual(resolveCanvasContextMenuTarget({
    button: 2,
    selectedNodeId: '1136:10747',
  }), {
    kind: CANVAS_CONTEXT_MENU_TARGET.SELECTION,
    nodeId: '1136:10747',
  });
  assert.deepEqual(resolveCanvasContextMenuTarget({
    button: 2,
    selectedNodeId: '',
  }), {
    kind: CANVAS_CONTEXT_MENU_TARGET.CANVAS,
    nodeId: '',
  });
});

test('editable and primary-button context events preserve native behavior', () => {
  assert.equal(resolveCanvasContextMenuTarget({
    button: 2,
    editableTarget: true,
    selectedNodeId: '1136:10747',
  }).kind, CANVAS_CONTEXT_MENU_TARGET.NATIVE);
  assert.equal(resolveCanvasContextMenuTarget({
    button: 0,
    selectedNodeId: '1136:10747',
  }).kind, CANVAS_CONTEXT_MENU_TARGET.NATIVE);
});

test('modified right-click keeps the existing direct-selection contract isolated', () => {
  assert.deepEqual(resolveCanvasContextMenuTarget({
    button: 2,
    primaryModifier: true,
    moveToolReady: true,
    directNodeId: '1136:10747',
  }), {
    kind: CANVAS_CONTEXT_MENU_TARGET.DIRECT_SELECTION,
    nodeId: '1136:10747',
  });
  assert.equal(resolveCanvasContextMenuTarget({
    button: 2,
    primaryModifier: true,
    moveToolReady: false,
    directNodeId: '1136:10747',
  }).kind, CANVAS_CONTEXT_MENU_TARGET.NONE);
  assert.equal(resolveCanvasContextMenuTarget({
    button: 2,
    primaryModifier: true,
    moveToolReady: true,
    directNodeId: '',
  }).kind, CANVAS_CONTEXT_MENU_TARGET.NONE);
});

test('Select layer keeps the real visible locked iOS Blur node while excluding hidden candidates', () => {
  const lockedBlur = iosManifest.nodes.find((node) => node.id === '403:6367');
  assert.ok(lockedBlur, 'iOS fixture must retain locked Blur node 403:6367');
  assert.equal(lockedBlur.name, 'Blur');
  assert.equal(lockedBlur.type, 'ROUNDED_RECTANGLE');
  assert.equal(lockedBlur.pageId, '1002:6666');
  assert.equal(lockedBlur.visible, true);
  assert.equal(lockedBlur.locked, true);

  assert.deepEqual(normalizeCanvasSelectLayerCandidates([
    lockedBlur,
    { id: 'hidden:1', name: 'Hidden layer', visible: false, locked: false },
    { ...lockedBlur },
    { id: 'behind:1', name: 'Behind', type: 'FRAME', visible: true, locked: false },
  ]), [
    { id: '403:6367', label: 'Blur', locked: true },
    { id: 'behind:1', label: 'Behind', locked: false },
  ]);
});

const { outputFiles } = await build({
  stdin: {
    contents: "export { createEditorContextMenuStore } from './src/features/context-menu/store'; export { handleEditorContextMenuKeydown } from './src/features/context-menu/policy';",
    resolveDir: path.resolve(here, '..'),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createEditorContextMenuStore, handleEditorContextMenuKeydown } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`,
);
function native(name, dependencies = {}) {
  return Function(...Object.keys(dependencies), `${functionSource(name)}; return ${name};`)(...Object.values(dependencies));
}
const selectItems = native('selectLayerContextMenuItems', { normalizeCanvasSelectLayerCandidates });
const canvasItems = native('canvasCollaborationContextMenuItems', {
  viewerShortcutIsMacPlatform: () => true, selectLayerContextMenuItems: selectItems,
  contextMenuShortcut: (...keys) => keys,
});
function menuHarness({ rootItems, childItems = () => [], execute = () => true } = {}) {
  const scope = { scopeKey: 'canvas-fixture', pageId: 'page', ownerKey: 'selection', available: true };
  const store = createEditorContextMenuStore(), calls = [];
  const owner = createContextMenuNativeOwner({
    getContext: () => scope, rootItems, childItems, execute,
    canExecute: () => true, focusCanvas: () => calls.push('canvas-focus'),
    editorUi: {
      connectEditorContextMenu: engine => store.getState().connect(engine),
      openEditorContextMenu: request => store.getState().open(request),
      closeEditorContextMenu: options => store.getState().close(options?.restoreFocus),
      publishEditorContextMenu: () => store.getState().publish(),
      isEditorContextMenuOpen: () => store.getState().isOpen(),
    },
  });
  return { owner, store, scope, calls, state: () => store.getState() };
}
const anchor = { left: 30, right: 140, top: 40, bottom: 64, width: 110, height: 24 };

test('actual canvas listener opens selected and empty menus through scoped ownership with canvas return focus', () => {
  const node = { id: 'node', pageId: 'page' }, candidates = [{ id: 'document:node', treeId: 'node', name: 'Node' }];
  const selectedItems = () => [{ action: 'copy-layer', id: node.id, label: 'Copy' }];
  const h = menuHarness({ rootItems: owner => owner.kind === 'canvas' ? canvasItems(owner.candidates) : selectedItems() });
  let selected = null, listener;
  const state = { activeTool: 'move', activeMoveTool: 'move', selectedId: null };
  const commentsCarrier = { id: 'editor-comments-carrier' };
  const commentsEventOwnsTarget = native('commentsEventOwnsTarget', { commentsCarrier });
  const dependencies = {
    state, commentsEventOwnsTarget, el: { sceneStage: { addEventListener: (_, callback) => { listener = callback; } } },
    selectedNodeDragCandidateAtClientPoint: () => selected,
    exactDocumentSelectionIdAtClientPoint: () => node.id,
    resolveCanvasContextMenuTarget, CANVAS_CONTEXT_MENU_TARGET,
    scenePointFromClient: () => ({ worldX: 5, worldY: 10 }),
    canvasSelectLayerCandidatesAtWorldPoint: () => candidates, nodeById: new Map([[node.id, node]]),
    layerContextMenuItems: selectedItems, canvasCollaborationContextMenuItems: canvasItems,
    openContextMenu: (...args) => h.owner.open(...args), navigateSelection() { throw Error('Unmodified right click cannot select'); },
  };
  const start = viewerSource.indexOf("el.sceneStage.addEventListener('contextmenu'");
  const end = viewerSource.indexOf("\n    el.sceneStage.addEventListener('click'", start);
  assert.ok(start >= 0 && end > start);
  Function(...Object.keys(dependencies), viewerSource.slice(start, end))(...Object.values(dependencies));
  for (const target of [null, node]) {
    selected = target;
    listener({ button: 2, clientX: 50, clientY: 80, target: { closest: () => null }, preventDefault() {}, stopPropagation() {} });
    assert.equal(h.state().request.returnFocusTarget, 'canvas-application');
    assert.equal(h.state().request.focusFirstItem, true);
    assert.equal(h.state().surfaces[0].focusKey, 'root:0');
    assert.equal(h.state().request.items[0].action, target ? 'copy-layer' : 'select-layer-menu');
    assert.equal(h.state().request.surfaceClass, target ? '' : 'context-menu--canvas-collaboration');
  }
  h.owner.close();
  for (const attached of [true, false]) {
    const target = { closest: selector => attached && selector === '#editor-comments-carrier' ? commentsCarrier : null };
    const event = { button: 2, target, clientX: 50, clientY: 80,
      composedPath: () => [target, commentsCarrier],
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    listener(event);
    assert.equal(h.state().request, null, 'A Comments target, including one removed by React during dispatch, never opens a canvas menu');
    assert.equal(event.prevented, undefined);
    assert.equal(event.stopped, undefined);
  }
  h.state().disconnect();
});

test('actual item generators preserve structural capability, virtual ownership, blank-canvas order and lock labels', () => {
  const node = { id: 'node', pageId: 'page', type: 'RECTANGLE' };
  let allowed = false, pages = [{ id: 'page' }];
  const falseFunctions = ['isComponentSetNode', 'isVariantNode', 'autoLayoutInfo', 'ungroupTargetNode',
    'canCreateComponentFromNode', 'canCreateInstanceFromNode', 'canDetachComponentInstanceNode',
    'componentInstanceHasResettableOverrides', 'canSetNodeAsThumbnail', 'isBooleanGroupNode',
    'canCreateBooleanOperation', 'nodeEffectivelyLocked'];
  const dependencies = Object.fromEntries(falseFunctions.map(name => [name, () => false]));
  Object.assign(dependencies, {
    userVisiblePages: () => pages, selectedDocumentNodeIds: () => [node.id],
    canUseNodeAsMask: () => allowed, canFlattenNodeSelection: () => allowed, canOutlineStrokeNodeSelection: () => allowed,
    autoLayoutCommandCapability: () => ({ allowed: false }), autoLayoutLooseSelectionPlan: () => ({ valid: false }),
    nodeById: new Map([[node.id, node]]), childrenById: new Map(), selectLayerContextMenuItems: selectItems,
    arrangeContextMenuItems: () => [], contextMenuShortcut: (...keys) => keys,
  });
  const items = native('layerContextMenuItems', dependencies);
  const disabled = list => Object.fromEntries(list.filter(item => item.action).map(item => [item.action, item.disabled === true]));
  for (const action of ['move-to-page', 'flatten-selection', 'outline-stroke', 'mask-selection']) assert.equal(disabled(items(node))[action], true);
  allowed = true; pages.push({ id: 'other' });
  for (const action of ['move-to-page', 'flatten-selection', 'outline-stroke', 'mask-selection']) {
    assert.equal(disabled(items(node))[action], false, action);
    assert.equal(disabled(items(node, { virtual: true }))[action], true, `virtual ${action}`);
  }
  const blank = canvasItems([{ id: 'locked', name: 'Blur', locked: true }]);
  assert.deepEqual(blank.filter(item => item.label).map(item => item.label), ['Select layer', 'Show/Hide UI', 'Show/Hide comments', 'Cursor chat', 'Actions…']);
  assert.equal(blank.filter(item => item.role === 'menuitemcheckbox').length, 4);
  assert.ok(!canvasItems().some(item => item.action === 'select-layer-menu'));
  assert.deepEqual(selectItems([{ id: 'locked', name: 'Blur', locked: true }])[0], {
    action: 'select-context-layer', id: 'locked', label: 'Blur', ariaLabel: 'Blur, locked', icon: 'lock', iconSpace: true,
  });
});

test('actual mixed hit projection excludes virtual, hidden and other-page nodes while retaining locked document and local identities', () => {
  const blur = iosManifest.nodes.find(node => node.id === '403:6367'), local = { id: 'same', label: 'Local', kind: 'rectangle' };
  const page = { id: blur.pageId }, map = new Map([[blur.id, blur], ['hidden', { id: 'hidden', pageId: page.id, visible: false }], ['other', { id: 'other', pageId: 'other' }]]);
  const project = native('canvasSelectLayerCandidatesAtWorldPoint', {
    currentPage: () => page, localObjectLookupForPage: () => new Map([[local.id, local]]),
    documentHitCandidatesAtWorldPoint: () => [
      { selectionTargetId: blur.id }, { sourceOwner: 'local', localObjectId: local.id },
      { selectionTargetId: 'hidden' }, { selectionTargetId: 'other' }, { selectionTargetId: blur.id, virtual: true },
    ],
    isVirtualSelectionCandidate: entry => entry.virtual === true, localObjectForId: () => local,
    localObjectEffectivelyVisible: () => true, localObjectEffectivelyLocked: () => true,
    nodeById: map, nodeEffectivelyVisible: node => node.visible !== false, nodeEffectivelyLocked: node => node.locked,
    layerTreeLocalId: id => `tree-local:${id}`, localObjectKindLabel: kind => kind,
  });
  const result = project(10, 20);
  assert.deepEqual(result.map(item => [item.id, item.treeId, item.locked]), [[`document:${blur.id}`, blur.id, true], ['local:same', 'tree-local:same', true]]);
});

test('actual Move to page generator renders divider pages as separators and omits the current page', () => {
  const pages = [{ id: 'current', name: 'Current' }, { id: 'divider', name: '—', divider: true }, { id: 'target', name: 'Destination' }];
  const items = native('moveToPageContextMenuItems', {
    nodeById: new Map([['node', { id: 'node', pageId: 'current' }]]),
    userVisiblePages: () => pages, isFigmaPageDivider: page => page.divider === true,
  });
  assert.deepEqual(items('node'), [{ type: 'divider' }, { action: 'move-node-to-page', id: 'node', targetPageId: 'target', label: 'Destination' }]);
  const html = renderContextMenuRoot(items('node'));
  assert.match(html, /role="separator"/); assert.match(html, /data-context-target-page="target"/); assert.doesNotMatch(html, /Current/);
});

test('real React accessibility and keyboard policy rove past disabled actions, consume activation once and restore canvas on Escape', async () => {
  const items = [{ action: 'disabled', label: 'Unavailable', disabled: true }, { type: 'divider' }, { action: 'copy-layer', label: 'Copy', id: 'node' }, { action: 'last', label: 'Locked', ariaLabel: 'Locked layer', id: 'node' }];
  const commands = [], h = menuHarness({ rootItems: () => items, execute: command => commands.push(command.item.action) });
  const open = () => h.owner.open(20, 30, items, { nativeRoot: { kind: 'document', id: 'node' }, focusFirstItem: true, returnFocusTarget: 'canvas-application' });
  const key = value => {
    const event = { key: value, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    handleEditorContextMenuKeydown(event, 0, false, {
      close: restore => h.state().close(restore), back() {}, move: direction => h.state().move(0, direction), enter() {},
      activate: () => h.state().activate(0, h.state().surfaces[0].focusKey),
    });
    assert.equal(event.stopped, true); return event;
  };
  open(); assert.equal(h.state().surfaces[0].focusKey, 'root:2');
  assert.equal(await h.state().activate(0, 'root:0'), false); assert.deepEqual(commands, []);
  key('ArrowUp'); assert.equal(h.state().surfaces[0].focusKey, 'root:3');
  key('Home'); assert.equal(h.state().surfaces[0].focusKey, 'root:2');
  key('End'); assert.equal(h.state().surfaces[0].focusKey, 'root:3');
  assert.equal(key('Escape').prevented, true); assert.equal(h.state().request, null);
  assert.equal(h.state().applyRestore(h.state().restore.sequence), true); assert.deepEqual(h.calls, ['canvas-focus']);
  open(); assert.equal(key('Enter').prevented, true); assert.equal(await h.state().activate(0, 'root:2'), false);
  assert.deepEqual(commands, ['copy-layer']); await Promise.resolve();
  const html = renderContextMenuRoot(items, { focusFirstItem: true });
  assert.match(html, /tabindex="-1"[^>]*data-context-action="disabled"[^>]*aria-disabled="true"/);
  assert.match(html, /tabindex="0"[^>]*data-context-action="copy-layer"/);
  assert.match(html, /aria-label="Locked layer"/); h.state().disconnect();
});

test('actual Select layer submenu consumes request-local document/local candidates and preserves Shift mixed selection and focus', async () => {
  const selections = [];
  const execute = native('executeSubmenuContextMenuCommand', {
    setMixedSceneCommandSelection: (ids, options) => selections.push({ type: 'replace', ids, options }),
    toggleMixedSceneCommandSelection: (ids, options) => selections.push({ type: 'toggle', ids, options }),
  });
  const candidates = [{ key: 'document:same', id: 'document:same', treeId: 'same', name: 'Document' }, { key: 'local:same', id: 'local:same', treeId: 'tree-local:same', name: 'Local', locked: true }];
  const h = menuHarness({ rootItems: owner => canvasItems(owner.candidates), childItems: (_, __, owner) => selectItems(owner.candidates), execute });
  for (const [index, shiftKey] of [[0, false], [1, true]]) {
    h.owner.open(20, 30, canvasItems(candidates), { nativeRoot: { kind: 'canvas', candidates }, returnFocusTarget: 'canvas-application' });
    assert.equal(h.state().enter(0, 'root:0', anchor, true), true);
    const item = h.state().surfaces[1].items[index];
    assert.equal(await h.state().activate(1, item.key, { shiftKey }), true);
    assert.equal(h.state().request, null); assert.equal(h.state().applyRestore(h.state().restore.sequence), true);
  }
  assert.deepEqual(selections.map(value => [value.type, value.ids, value.options.allowNonMovable]), [['replace', ['same'], true], ['toggle', ['tree-local:same'], true]]);
  assert.deepEqual(h.calls, ['canvas-focus', 'canvas-focus']); h.state().disconnect();
});

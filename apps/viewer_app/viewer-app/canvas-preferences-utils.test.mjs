import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  CANVAS_PREFERENCE_DEFAULTS,
  CANVAS_PREFERENCE_STORAGE_KEY,
  canvasPreferenceKeyForAction,
  normalizedCanvasPreferences,
  persistCanvasPreferences,
  restoreCanvasPreferences,
} from './canvas-preferences-utils.js';
import { createInitialState } from '../state/create-state.js';
import { SIDEBAR_MAIN_SUBMENUS } from './menu-data.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

test('geometry, object, pixel, hover-highlight, dimension, resize-flip, and ruler preferences have independent defaults and actions', () => {
  assert.deepEqual(normalizedCanvasPreferences(), CANVAS_PREFERENCE_DEFAULTS);
  assert.equal(canvasPreferenceKeyForAction('preferences.toggle-snap-geometry'), 'snapToGeometry');
  assert.equal(canvasPreferenceKeyForAction('preferences.toggle-snap-objects'), 'snapToObjects');
  assert.equal(canvasPreferenceKeyForAction('preferences.toggle-snap-pixel-grid'), 'snapToPixelGrid');
  assert.equal(canvasPreferenceKeyForAction('preferences.toggle-highlight-layers-on-hover'), 'highlightLayersOnHover');
  assert.equal(canvasPreferenceKeyForAction('preferences.toggle-show-dimensions'), 'showDimensionsOnObjects');
  assert.equal(canvasPreferenceKeyForAction('preferences.toggle-flip-objects-while-resizing'), 'flipObjectsWhileResizing');

  const state = createInitialState({ pages: [{ id: 'p1' }] }, [], () => [{ id: 'p1' }]);
  assert.deepEqual(normalizedCanvasPreferences(state), CANVAS_PREFERENCE_DEFAULTS);
});

test('each canvas preference persists and restores without changing its peers', () => {
  const storage = memoryStorage();
  const state = {
    snapToGeometry: false,
    snapToObjects: true,
    snapToPixelGrid: false,
    highlightLayersOnHover: false,
    showDimensionsOnObjects: true,
    flipObjectsWhileResizing: false,
    showRulers: true,
  };
  assert.equal(persistCanvasPreferences(storage, state), true);
  assert.deepEqual(JSON.parse(storage.getItem(CANVAS_PREFERENCE_STORAGE_KEY)), state);

  const restoredState = {
    snapToGeometry: true,
    snapToObjects: false,
    snapToPixelGrid: true,
    highlightLayersOnHover: true,
    showDimensionsOnObjects: false,
    flipObjectsWhileResizing: true,
    showRulers: false,
  };
  assert.deepEqual(restoreCanvasPreferences(storage, restoredState), state);
  assert.deepEqual(restoredState, state);

  for (const key of Object.keys(CANVAS_PREFERENCE_DEFAULTS)) {
    const isolated = { ...CANVAS_PREFERENCE_DEFAULTS, [key]: false };
    persistCanvasPreferences(storage, isolated);
    assert.deepEqual(restoreCanvasPreferences(storage, {}), isolated, `${key} must restore independently`);
  }
});

test('Preferences menu gives all six live Figma switches distinct action gates', () => {
  const preferences = SIDEBAR_MAIN_SUBMENUS.preferences.items.filter((item) => item && item !== 'separator');
  const actionsByLabel = Object.fromEntries(preferences.map((item) => [item.label, item.action || '']));
  assert.equal(actionsByLabel['Snap to geometry'], 'preferences.toggle-snap-geometry');
  assert.equal(actionsByLabel['Snap to objects'], 'preferences.toggle-snap-objects');
  assert.equal(actionsByLabel['Snap to pixel grid'], 'preferences.toggle-snap-pixel-grid');
  assert.equal(actionsByLabel['Highlight layers on hover'], 'preferences.toggle-highlight-layers-on-hover');
  assert.equal(actionsByLabel['Show dimensions on objects'], 'preferences.toggle-show-dimensions');
  assert.equal(actionsByLabel['Flip objects while resizing'], 'preferences.toggle-flip-objects-while-resizing');
  assert.equal(new Set([
    actionsByLabel['Snap to geometry'],
    actionsByLabel['Snap to objects'],
    actionsByLabel['Snap to pixel grid'],
    actionsByLabel['Highlight layers on hover'],
    actionsByLabel['Show dimensions on objects'],
    actionsByLabel['Flip objects while resizing'],
  ]).size, 6);
});

test('object, pixel-grid, geometry, dimension, and resize-flip behavior consume their corresponding booleans', async () => {
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const snapStart = viewerSource.indexOf('function snapMoveDeltaForRect(');
  const snapEnd = viewerSource.indexOf('function resizeSnapAxesForHandle(', snapStart);
  assert.notEqual(snapStart, -1);
  assert.notEqual(snapEnd, -1);
  const snapSource = viewerSource.slice(snapStart, snapEnd);
  assert.match(snapSource, /state\.snapToObjects !== false/);
  assert.match(snapSource, /state\.snapToPixelGrid !== false/);
  assert.doesNotMatch(snapSource, /state\.snapToGeometry === false/);

  const geometrySnapStart = viewerSource.indexOf('function updateDocumentVectorPointDrag(');
  const geometrySnapEnd = viewerSource.indexOf('function cancelDocumentVectorPointDrag(', geometrySnapStart);
  assert.notEqual(geometrySnapStart, -1);
  assert.notEqual(geometrySnapEnd, -1);
  const geometrySnapSource = viewerSource.slice(geometrySnapStart, geometrySnapEnd);
  assert.match(geometrySnapSource, /state\.snapToGeometry !== false/);
  assert.match(geometrySnapSource, /temporaryDisabled: event\.ctrlKey === true/);
  assert.match(geometrySnapSource, /syncSelectedNodeFast\(/);
  assert.match(geometrySnapSource, /source: 'canvas-vector-point'/);
  assert.match(geometrySnapSource, /kind: 'vector'/);
  assert.match(geometrySnapSource, /interactionId: drag\.interactionId/);
  assert.match(geometrySnapSource, /phase: 'update'/);
  assert.doesNotMatch(geometrySnapSource, /state\.snapToObjects/);
  assert.doesNotMatch(geometrySnapSource, /state\.snapToPixelGrid/);

  for (const functionName of [
    'localFrameSizePillMarkup',
    'localLineSizePillMarkup',
    'localVectorSizePillMarkup',
    'localSelectionSizePillMarkup',
  ]) {
    const start = viewerSource.indexOf(`function ${functionName}(`);
    const end = viewerSource.indexOf('\n    function ', start + 1);
    assert.notEqual(start, -1, `missing ${functionName}`);
    assert.notEqual(end, -1, `missing end of ${functionName}`);
    const functionSource = viewerSource.slice(start, end);
    assert.match(functionSource, /state\.showDimensionsOnObjects === false/);
    assert.doesNotMatch(functionSource, /state\.snapTo(?:Geometry|Objects|PixelGrid) === false/);
  }

  assert.match(viewerSource, /selectionBadge: state\.showDimensionsOnObjects !== false/);
  assert.match(viewerSource, /sceneChromeSnapshot\.selectionBadge = state\.showDimensionsOnObjects !== false/);
  assert.match(viewerSource, /badgeText: \([\s\S]*state\.showDimensionsOnObjects === false[\s\S]*selectedDocumentPeerSelectionSizeText/);
  assert.match(
    viewerSource,
    /const allowFlip = modifiers\.flipObjectsWhileResizing \?\? state\.flipObjectsWhileResizing !== false/,
  );
  const actionStart = viewerSource.indexOf('function runSidebarMainItemAction(');
  const actionEnd = viewerSource.indexOf('\n    function ', actionStart + 1);
  const actionSource = viewerSource.slice(actionStart, actionEnd);
  for (const action of [
    'preferences.toggle-snap-geometry',
    'preferences.toggle-snap-objects',
    'preferences.toggle-snap-pixel-grid',
    'preferences.toggle-show-dimensions',
    'preferences.toggle-flip-objects-while-resizing',
  ]) {
    assert.match(actionSource, new RegExp(`case '${action.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}'`));
  }
  assert.match(actionSource, /persistCanvasPreferences\(window\.localStorage, state\)/);
});

test('Layers hover publication consumes and clears the dedicated preference', async () => {
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  assert.match(
    viewerSource,
    /el\.sidebarNativePanel\.addEventListener\('pointerover',[\s\S]*state\.highlightLayersOnHover === false[\s\S]*setHoveredNode\(null\)/,
  );

  const actionStart = viewerSource.indexOf('function runSidebarMainItemAction(');
  const actionEnd = viewerSource.indexOf('\n    function ', actionStart + 1);
  const actionSource = viewerSource.slice(actionStart, actionEnd);
  assert.match(actionSource, /case 'preferences\.toggle-highlight-layers-on-hover'/);
  assert.match(actionSource, /persistCanvasPreferences\(window\.localStorage, state\)/);
  assert.match(
    actionSource,
    /preferenceKey === 'highlightLayersOnHover'[\s\S]*state\.highlightLayersOnHover === false[\s\S]*setHoveredNode\(null\)/,
  );
});

test('the registered iOS Apple Pay root is a positive Layers-hover target', { skip: !hasFixture(new URL('../../converter_app/jobs/ios16-nested-props-20260728/manifest.json', import.meta.url)) && 'Optional local design not imported' }, async () => {
  const manifest = JSON.parse(await readFile(
    new URL('../../converter_app/jobs/ios16-nested-props-20260728/manifest.json', import.meta.url),
    'utf8',
  ));
  const applePay = manifest.nodes.find((node) => node.id === '74:2920');
  assert.ok(applePay);
  assert.equal(applePay.name, 'Apple Pay');
  assert.equal(applePay.type, 'FRAME');
  assert.equal(applePay.pageId, '1002:6666');
  assert.notEqual(applePay.visible, false);
});

test('document vector anchor hit shapes are explicit while the editor carrier remains click-through', async () => {
  const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const vectorToolbarSource = await readFile(
    new URL('./vector-edit-toolbar-utils.js', import.meta.url),
    'utf8',
  );
  assert.match(
    viewerCss,
    /\.document-vector-editor-root\s*\{[\s\S]*?pointer-events:\s*none;/,
  );
  assert.match(
    viewerCss,
    /\.document-vector-editor-root\s*>\s*svg\s*\{[\s\S]*?pointer-events:\s*none;/,
  );
  assert.match(
    viewerCss,
    /\.local-object-pen-point-hit\s*\{[\s\S]*?pointer-events:\s*all;/,
  );
  const renderStart = viewerSource.indexOf('function renderDocumentVectorEditorMarkup(');
  const renderEnd = viewerSource.indexOf('\n    function ', renderStart + 1);
  assert.notEqual(renderStart, -1);
  assert.notEqual(renderEnd, -1);
  const renderSource = viewerSource.slice(renderStart, renderEnd);
  assert.match(renderSource, /const node = activeDocumentVectorEditNode\(\);/);
  assert.match(renderSource, /!geometry/);
  assert.match(renderSource, /return '';/);
  assert.match(
    vectorToolbarSource,
    /if \(!state\.vectorEditNodeId \|\| state\.vectorEditNodeId !== state\.selectedId\) \{\s*return null;/,
  );
});

test('full history snapshots preserve the incremental document persistence scope', async () => {
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const createStart = viewerSource.indexOf('function createLocalHistorySnapshot(');
  const createEnd = viewerSource.indexOf('\n    function ', createStart + 1);
  const restoreStart = viewerSource.indexOf('function restoreLocalHistorySnapshot(');
  const restoreEnd = viewerSource.indexOf('\n    function undoLocalHistory(', restoreStart);
  assert.notEqual(createStart, -1);
  assert.notEqual(createEnd, -1);
  assert.notEqual(restoreStart, -1);
  assert.notEqual(restoreEnd, -1);
  assert.match(
    viewerSource.slice(createStart, createEnd),
    /persistedDocumentChangedNodeIds:\s*Array\.from\(persistedDocumentChangedNodeIds\)/,
  );
  const restoreSource = viewerSource.slice(restoreStart, restoreEnd);
  assert.match(restoreSource, /restorePersistedDocumentChangeTracker\(snapshot\)/);
  assert.doesNotMatch(restoreSource, /rebuildPersistedDocumentChangeTracker\(\)/);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const selectionControllerSource = fs.readFileSync(
  path.resolve(here, '..', 'state', 'selection-controller.js'),
  'utf8',
);

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf(`function ${nextName}`, start + name.length);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('Pages switching remembers only valid document selections per page', () => {
  const remember = functionSource(
    'rememberCurrentPageSelectionForSwitch',
    'restorablePageSelectionSnapshot',
  );
  const restore = functionSource(
    'restorablePageSelectionSnapshot',
    'switchToPage',
  );

  assert.match(remember, /selectionController\.snapshot\(\)/);
  assert.match(remember, /snapshot\.targetKind === 'doc'/);
  assert.match(remember, /selectedNode\?\.pageId !== pageId/);
  assert.match(remember, /pageSelectionSnapshotByPageId\.set\(pageId, snapshot\)/);
  assert.match(restore, /selectedNode\?\.pageId !== pageId/);
  assert.match(restore, /pageSelectionSnapshotByPageId\.delete\(pageId\)/);
});

test('Pages switching restores the owning page camera without forcing a refit', () => {
  const rememberCamera = functionSource(
    'rememberCurrentPageCameraForSwitch',
    'rememberCurrentPageSelectionForSwitch',
  );
  const switchPage = functionSource('switchToPage', 'createPageCommand');

  assert.match(rememberCamera, /pageViewportCameraByPageId/);
  assert.match(rememberCamera, /rememberPageViewportCamera\(/);
  assert.match(switchPage, /rememberCurrentPageCameraForSwitch\(\)/);
  assert.match(
    switchPage,
    /const restoredViewportCamera = restorePageViewportCamera\(\s*pageViewportCameraByPageId,\s*page\.id,\s*state\.viewport/,
  );
  assert.match(
    switchPage,
    /render\(!restoredViewportCamera, \{\s*preserveViewportCamera: restoredViewportCamera/,
  );
});

test('active page clicks are no-ops and revisits restore the page selection URL owner', () => {
  const switchPage = functionSource('switchToPage', 'createPageCommand');

  assert.match(switchPage, /if \(!pageChanged\) \{\s*return true;\s*\}/);
  assert.match(switchPage, /rememberCurrentPageSelectionForSwitch\(\)/);
  assert.match(switchPage, /const restoredSelection = restorablePageSelectionSnapshot\(page\.id\)/);
  assert.match(
    switchPage,
    /targetKind: 'doc',\s*selectedId: restoredSelection\.selectedId,\s*selectedLayerTreeId: restoredSelection\.selectedLayerTreeId,\s*selectedLayerTreeIds: restoredSelection\.selectedLayerTreeIds/,
  );
  assert.match(switchPage, /else \{\s*selectionController\.commit\(\{ targetKind: 'page' \}\);/);
});

test('page selection owns the page record and round-trips through the hash on reload', () => {
  const syncLocation = functionSource(
    'syncViewerLocationFromSelection',
    'syncViewerLocationFromCurrentSelection',
  );
  const applyLocation = functionSource(
    'applyViewerLocationState',
    'setFileName',
  );
  const bootstrapStart = viewerSource.indexOf('state.persistenceKey = buildPersistenceKey();');
  const bootstrapEnd = viewerSource.indexOf('// Inspector modules', bootstrapStart);
  const bootstrap = viewerSource.slice(bootstrapStart, bootstrapEnd);

  assert.match(
    selectionControllerSource,
    /} else \{\s*selectedId = hasOwn\(selection, 'selectedId'\)[\s\S]*: normalizeId\(state\.pageId\);/,
  );
  assert.match(selectionControllerSource, /const selectedLayerTreeId = targetKind === 'page'\s*\?\s*null/);
  assert.match(syncLocation, /params\.set\('page', viewerLocationIdForUrl\(pageId\)\)/);
  assert.match(syncLocation, /snapshot\.targetKind === 'doc'[\s\S]*params\.set\('selection'/);
  assert.match(syncLocation, /else \{\s*params\.delete\('selection'\);/);
  assert.match(syncLocation, /window\.history\.replaceState/);
  assert.match(
    applyLocation,
    /selectionController\.commit\(\{\s*targetKind: 'page',\s*selectedId: nextPageId/,
  );
  assert.ok(bootstrapStart >= 0 && bootstrapEnd > bootstrapStart);
  assert.ok(
    bootstrap.indexOf('restoreLocalScene();')
      < bootstrap.indexOf('applyViewerLocationState({'),
  );
  assert.match(
    viewerSource,
    /window\.addEventListener\('hashchange', \(\) => \{\s*applyViewerLocationState\(\{/,
  );
  assert.match(applyLocation, /const pageChanged = previousPageId !== nextPageId/);
  assert.match(applyLocation, /rememberCurrentPageCameraForSwitch\(\)/);
  assert.match(
    applyLocation,
    /nextSelectedId === nextPageId[\s\S]*restorePageViewportCamera\(\s*pageViewportCameraByPageId,\s*nextPageId/,
  );
  assert.match(
    applyLocation,
    /preserveViewportCamera: restoredPageViewportCamera/,
  );
});

test('undo and redo restore the page/selection pair and realign the hash', () => {
  const create = functionSource('createLocalHistorySnapshot', 'createDocumentVectorPointHistorySnapshot');
  const restore = functionSource('restoreLocalHistorySnapshot', 'undoLocalHistory');
  const undo = functionSource('undoLocalHistory', 'redoLocalHistory');
  const redo = functionSource('redoLocalHistory', 'restoreDocumentVectorEditContextBeforeUndo');

  assert.match(
    restore,
    /pageById\.has\(snapshot\.pageId\)\s*&& isUserVisiblePage\(pageById\.get\(snapshot\.pageId\)\)/,
  );
  assert.match(
    restore,
    /restoredSelectedNode\?\.pageId === state\.pageId\s*\|\| restoredSelectedPage\?\.id === state\.pageId/,
  );
  assert.match(
    restore,
    /snapshot\.selectedLayerTreeIds\.filter\(\(id\) => restoredHistoryLayerTree\.byId\.has\(id\)\)/,
  );
  assert.match(create, /viewportCamera: pageViewportCameraSnapshot\(state\.pageId, state\.viewport\)/);
  assert.match(
    restore,
    /applyPageViewportCameraSnapshot\(\s*snapshot\.viewportCamera,\s*state\.pageId,\s*state\.viewport/,
  );
  assert.match(
    restore,
    /restorePageViewportCamera\(\s*pageViewportCameraByPageId,\s*state\.pageId,\s*state\.viewport/,
  );
  assert.match(restore, /syncViewerLocationFromCurrentSelection\(\)/);
  assert.match(undo, /return restoreLocalHistorySnapshot\(previous\)/);
  assert.match(redo, /return restoreLocalHistorySnapshot\(next\)/);
});

test('deleting the active first page switches to the next surviving visible page', () => {
  const deletePage = functionSource('deletePageCommand', 'normalizeSiblingOrder');

  assert.match(
    deletePage,
    /const fallbackPage = visiblePages\[pageIndex - 1\]\s*\|\|\s*visiblePages\[pageIndex \+ 1\]/,
  );
  assert.doesNotMatch(
    deletePage,
    /visiblePages\[Math\.max\(0, pageIndex - 1\)\]/,
  );
  assert.match(
    deletePage,
    /switchToPage\(fallbackPage\?\.id \|\| userVisiblePages\(\)\[0\]\?\.id/,
  );
  assert.match(
    deletePage,
    /const restoredFallbackViewportCamera = \(\s*state\.viewport\.pageId === state\.pageId\s*&& pageViewportCameraByPageId\.has\(state\.pageId\)/,
  );
  assert.match(
    deletePage,
    /render\(!restoredFallbackViewportCamera, \{\s*preserveViewportCamera: restoredFallbackViewportCamera/,
  );
});

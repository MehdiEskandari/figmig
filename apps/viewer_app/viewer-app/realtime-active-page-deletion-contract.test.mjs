import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parseAst } from 'rolldown/parseAst';

import { createSelectionController } from '../state/selection-controller.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function functionSource(name) {
  let found;
  function visit(node) {
    if (!node || typeof node !== 'object' || found) return;
    if (node.type === 'FunctionDeclaration' && node.id?.name === name) {
      found = viewerSource.slice(node.start, node.end);
      return;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(parseAst(viewerSource));
  assert.ok(found, `missing function: ${name}`);
  return found;
}

test('active-page realtime deletion commits one coherent page-selection snapshot', () => {
  const applyPageSource = sourceBetween(
    'function applyRealtimePageEntry(pageId, value)',
    'function sortPagesBySortIndex()',
  );
  const state = {
    pageId: 'page-deleted',
    selectedId: 'document-on-deleted-page',
    activeLocalObjectId: 'local-on-deleted-page',
    selectedLayerTreeId: 'local-local-on-deleted-page',
    selectedLayerTreeIds: [
      'document-on-deleted-page',
      'local-local-on-deleted-page',
    ],
    layerSelectionAnchorId: 'document-on-deleted-page',
    layerKeyboardNavigationActive: true,
    pendingScrollNodeId: 'document-on-deleted-page',
    pendingCenterNodeId: 'document-on-deleted-page',
    hoveredId: 'document-on-deleted-page',
    activeCommentId: 'comment-on-deleted-page',
  };
  const publications = [];
  const lifecycle = [];
  const selectionController = createSelectionController(state, {
    onCommit(result) {
      lifecycle.push(['selection', state.pageId]);
      publications.push(result.after);
    },
  });
  const data = {
    pages: [
      { id: 'page-deleted', name: 'Deleted page' },
      { id: 'page-next', name: 'Next page' },
    ],
  };
  const pageById = new Map(data.pages.map((page) => [page.id, page]));
  const childrenById = new Map(data.pages.map((page) => [page.id, []]));
  const applyRealtimePageEntry = Function(
    'data',
    'pageById',
    'childrenById',
    'state',
    'selectionController',
    'initialPageById',
    'initialPageIds',
    'clonePageForRealtime',
    'pageNodeIds',
    'window',
    'layersUi',
    `"use strict"; ${applyPageSource}; return applyRealtimePageEntry;`,
  )(
    data,
    pageById,
    childrenById,
    state,
    selectionController,
    new Map(),
    [],
    (page) => ({ ...page }),
    new Map(),
    { FigmigEditorUI: { cancelInspectorFrameInteractions() {
      lifecycle.push(['cancel-inspector', state.pageId, pageById.has(state.pageId)]);
    } } },
    { pruneLayerDisclosurePages(ids) { lifecycle.push(['prune-disclosure', ids]); } },
  );

  assert.equal(applyRealtimePageEntry('page-deleted', null), true);
  assert.deepEqual(data.pages.map((page) => page.id), ['page-next']);
  assert.equal(pageById.has('page-deleted'), false);
  assert.equal(childrenById.has('page-deleted'), false);
  assert.equal(state.pageId, 'page-next');
  assert.deepEqual(lifecycle, [
    ['cancel-inspector', 'page-deleted', true],
    ['prune-disclosure', ['page-next']],
    ['selection', 'page-next'],
  ]);

  assert.equal(publications.length, 1);
  assert.deepEqual(publications[0], {
    targetKind: 'page',
    selectedId: 'page-next',
    activeLocalObjectId: null,
    selectedLayerTreeId: null,
    selectedLayerTreeIds: [],
    layerSelectionAnchorId: null,
    layerKeyboardNavigationActive: false,
    pendingScrollNodeId: null,
    pendingCenterNodeId: null,
    hoveredId: null,
    activeCommentId: null,
  });
  assert.equal(
    canvasSelectionAccessibilitySemantics({
      targetKind: publications[0].targetKind,
      zoomPercent: 100,
    }).statusMessage,
    'Page selected. Zoom 100%.',
  );
});

test('realtime active-page tombstone routes the first remaining page through the controller', () => {
  const applyPage = sourceBetween(
    'function applyRealtimePageEntry(pageId, value)',
    'function sortPagesBySortIndex()',
  );
  const deletionBranch = applyPage.slice(
    applyPage.indexOf('if (value === null'),
    applyPage.indexOf('// Upsert.'),
  );

  assert.match(deletionBranch, /pages\.splice\(existingIndex, 1\)/);
  assert.match(deletionBranch, /const nextPageId = pages\[0\]\?\.id \|\| null/);
  assert.match(deletionBranch, /state\.pageId = nextPageId/);
  assert.match(
    deletionBranch,
    /selectionController\.commit\(\{\s*targetKind: 'page',\s*selectedId: nextPageId,\s*\}\)/,
  );
  assert.doesNotMatch(deletionBranch, /state\.selectedId\s*=/);
});

test('the realtime observer publishes URL, status, Layers, canvas, and inspector in one turn', () => {
  const selectionCommit = sourceBetween(
    'const selectionController = createSelectionController(state, {',
    'const performanceAuditBeaconEnabled',
  );
  const realtimeBinding = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const realtimePageRender = sourceBetween(
    'function renderAfterRealtimePageMutation(previousPageId)',
    'function applyRealtimeNodeSnapshot(nodesMap)',
  );
  const renderAll = functionSource('render');
  const renderCanvas = sourceBetween(
    'function renderCanvas(forceFit = false, options = {})',
    'function render(forceFit = false, canvasOptions = {})',
  );

  assert.match(
    selectionCommit,
    /if \(!bootstrapSelectionCommit\) \{\s*syncViewerLocationFromSelection\(result\);\s*\}\s*if \(!bootstrapSelectionCommit\) \{\s*syncCanvasApplicationAccessibilityTarget\(\{ announce: true \}\);\s*\}/,
  );
  assert.match(
    realtimeBinding,
    /rt\.pages\.observeDeep\([\s\S]*applyRealtimePageEntry\(key, next\)[\s\S]*renderAfterRealtimePageMutation\(previousPageId\)/,
  );
  assert.match(realtimePageRender, /if \(activePageChanged\) \{\s*render\(true\);\s*return;/);
  assert.doesNotMatch(realtimePageRender, /requestAnimationFrame|setTimeout/);
  assert.match(renderAll, /renderSidebarPanel\(\)[\s\S]*renderCanvas\(forceFit, canvasOptions\)/);
  assert.match(
    renderCanvas,
    /if \(!shouldSkipInspectorForCanvasRender\(options\)\) \{\s*renderInspector\(\)/,
  );
});

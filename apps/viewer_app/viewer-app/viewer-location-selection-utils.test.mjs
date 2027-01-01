import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createSelectionController } from '../state/selection-controller.js';

import {
  normalizeViewerLocationId,
  readViewerLayerTreeSelection,
  resolveViewerLayerTreeSelection,
  syncViewerLayerTreeSelection,
  viewerLocationIdForUrl,
} from './viewer-location-selection-utils.js';

const ownerId = '527:2602';
const virtualLayerId = 'layer-virtual:527:2602:999:3032:999:3032';

test('only numeric Figma node paths translate separators; internal and opaque identities round-trip unchanged', () => {
  for (const [input, normalized, encoded] of [
    ['5-291', '5:291', '5-291'],
    ['5:291', '5:291', '5-291'],
    ['I527-2602;999-3032', 'I527:2602;999:3032', 'I527-2602;999-3032'],
    ['I527:2602;999:3032', 'I527:2602;999:3032', 'I527-2602;999-3032'],
    ['local-page-muaqp6i5-25w8', 'local-page-muaqp6i5-25w8', 'local-page-muaqp6i5-25w8'],
    ['local-node-muaqp6i5-25w8', 'local-node-muaqp6i5-25w8', 'local-node-muaqp6i5-25w8'],
    ['qa-paint-creation-20260921-frame', 'qa-paint-creation-20260921-frame', 'qa-paint-creation-20260921-frame'],
    ['custom:section-one', 'custom:section-one', 'custom:section-one'],
    ['019fa513-6992-7262-983b-773f3ff6dea3', '019fa513-6992-7262-983b-773f3ff6dea3', '019fa513-6992-7262-983b-773f3ff6dea3'],
    ['', '', ''],
  ]) {
    assert.equal(normalizeViewerLocationId(input), normalized, input);
    assert.equal(viewerLocationIdForUrl(normalized), encoded, input);
    const params = new URLSearchParams({ selection: viewerLocationIdForUrl(normalized) });
    assert.equal(normalizeViewerLocationId(new URLSearchParams(params.toString()).get('selection')), normalized);
  }
});

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function locationRuntime() {
  const start = viewerSource.indexOf('    function normalizedViewerLocationId(value)');
  const end = viewerSource.indexOf('    function setFileName(', start);
  assert.ok(start > 0 && end > start);
  const state = { pageId: '0:1', viewport: {}, selectedId: '0:1' };
  const pages = [
    { id: '0:1' },
    { id: 'local-page-muaqp6i5-25w8' },
    { id: 'qa-paint-creation-20260921' },
    { id: 'hidden-page', hidden: true },
  ];
  const pageById = new Map(pages.map(p => [p.id, p]));
  const nodeById = new Map([
    ['5:291', { id: '5:291', pageId: '0:1' }],
    ['qa-paint-creation-20260921-frame', { id: 'qa-paint-creation-20260921-frame', pageId: 'qa-paint-creation-20260921' }],
    ['custom:section-one', { id: 'custom:section-one', pageId: 'local-page-muaqp6i5-25w8' }],
  ]);
  const transitions = [];
  const window = { FigmigEditorUI: { cancelInspectorFrameInteractions: () => transitions.push('cancel-frame') }, location: new URL('http://localhost/design/'), history: {}, setTimeout, clearTimeout };
  window.history.replaceState = (_state, _unused, url) => { window.location = new URL(url, window.location); };
  const selectionController = createSelectionController(state);
  const context = vm.createContext({
    state, pageById, nodeById, window, URLSearchParams, selectionController,
    normalizeViewerLocationId, viewerLocationIdForUrl, readViewerLayerTreeSelection,
    resolveViewerLayerTreeSelection, syncViewerLayerTreeSelection,
    bootstrapAuditDetailed: false, initialRenderCompleted: true,
    cancelInspectorSessionsBeforeTransition() { transitions.push('cancel-sessions'); return true; },
    isUserVisiblePage: page => !page.hidden,
    rememberCurrentPageCameraForSwitch() {}, clearSelectionHitCycle() {}, seedExpanded() {},
    rememberSingleTextSelection() {}, pageViewportCameraByPageId: new Map(),
    restorePageViewportCamera: () => false,
  });
  vm.runInContext(viewerSource.slice(start, end), context);
  return { state, pageById, nodeById, window, selectionController, context, transitions };
}

test('the actual route owner restores opaque imported nodes and newly created page links', () => {
  const f = locationRuntime();
  f.window.location.hash = '#page=qa-paint-creation-20260921&selection=qa-paint-creation-20260921-frame';
  assert.equal(f.context.applyViewerLocationState({ center: false }), true);
  assert.deepEqual(f.transitions, ['cancel-sessions', 'cancel-frame']);
  assert.equal(f.state.pageId, 'qa-paint-creation-20260921');
  assert.equal(f.state.selectedId, 'qa-paint-creation-20260921-frame');
  assert.deepEqual(f.state.selectedLayerTreeIds, ['qa-paint-creation-20260921-frame']);
  f.window.location.hash = '#page=local-page-muaqp6i5-25w8';
  assert.equal(f.context.applyViewerLocationState({ center: false }), true);
  assert.equal(f.state.pageId, 'local-page-muaqp6i5-25w8');
  assert.equal(f.state.selectedId, f.state.pageId);
  assert.deepEqual(f.state.selectedLayerTreeIds, []);
});

test('the actual route keeps numeric Figma links and exact known hyphen IDs distinct', () => {
  const f = locationRuntime();
  f.window.location.search = '?node-id=5-291';
  assert.equal(f.context.applyViewerLocationState({ center: false }), true);
  assert.equal(f.state.selectedId, '5:291');
  f.nodeById.set('5-291', { id: '5-291', pageId: 'local-page-muaqp6i5-25w8' });
  assert.equal(f.context.applyViewerLocationState({ center: false }), true);
  assert.equal(f.state.selectedId, '5-291', 'an exact record takes precedence over URL shorthand');
  assert.equal(f.state.pageId, 'local-page-muaqp6i5-25w8');
});

test('selection-to-URL publication preserves opaque punctuation for a later fresh route', () => {
  const f = locationRuntime();
  f.state.pageId = 'local-page-muaqp6i5-25w8';
  const result = f.selectionController.commit({ targetKind: 'doc', selectedId: 'custom:section-one' });
  f.context.syncViewerLocationFromSelection(result);
  assert.equal(new URLSearchParams(f.window.location.hash.slice(1)).get('selection'), 'custom:section-one');
  f.selectionController.commit({ targetKind: 'page' });
  f.state.pageId = '0:1';
  assert.equal(f.context.applyViewerLocationState({ center: false }), true);
  assert.equal(f.state.selectedId, 'custom:section-one');
  assert.equal(f.state.pageId, 'local-page-muaqp6i5-25w8');
});

test('missing or hidden pages cannot replace the actual selection through a link', () => {
  const f = locationRuntime();
  for (const page of ['missing-page', 'hidden-page']) {
    f.window.location.hash = `#page=${page}`;
    assert.equal(f.context.applyViewerLocationState({ center: false }), false);
    assert.equal(f.state.pageId, '0:1');
    assert.equal(f.state.selectedId, '0:1');
  }
});

test('unhydrated internal node IDs keep their exact spelling until their later route restore', () => {
  const f = locationRuntime();
  f.window.location.hash = '#page=local-page-muaqp6i5-25w8&selection=local-node-later-one';
  assert.equal(f.context.applyViewerLocationState({ center: false }), true);
  assert.equal(vm.runInContext('pendingViewerLocationSelectionId', f.context), 'local-node-later-one');
  f.nodeById.set('local-node-later-one', { id: 'local-node-later-one', pageId: 'local-page-muaqp6i5-25w8' });
  assert.equal(f.context.applyViewerLocationState({ center: false }), true);
  assert.equal(f.state.selectedId, 'local-node-later-one');
  assert.equal(f.state.pendingScrollNodeId, 'local-node-later-one');
  assert.equal(vm.runInContext('pendingViewerLocationSelectionId', f.context), '');
});

test('virtual layer selection round-trips through the viewer hash without changing its owner', () => {
  const params = new URLSearchParams('page=32-1264&selection=527-2602');
  syncViewerLayerTreeSelection(params, {
    targetKind: 'doc',
    selectedId: ownerId,
    selectedLayerTreeId: virtualLayerId,
  });

  const restoredId = readViewerLayerTreeSelection(new URLSearchParams(params.toString()));
  assert.equal(restoredId, virtualLayerId);
  assert.equal(
    resolveViewerLayerTreeSelection({
      requestedLayerTreeId: restoredId,
      selectedId: ownerId,
      layerTree: {
        byId: new Map([[
          virtualLayerId,
          {
            id: virtualLayerId,
            layerSelectionTargetId: ownerId,
            layerVirtual: true,
          },
        ]]),
      },
    }),
    virtualLayerId,
  );
});

test('stale or cross-owner layer ids fall back to the document selection', () => {
  const layerTree = {
    byId: new Map([[
      virtualLayerId,
      {
        id: virtualLayerId,
        layerSelectionTargetId: 'another:owner',
        layerVirtual: true,
      },
    ]]),
  };

  assert.equal(
    resolveViewerLayerTreeSelection({
      layerTree,
      requestedLayerTreeId: virtualLayerId,
      selectedId: ownerId,
    }),
    ownerId,
  );
  assert.equal(
    resolveViewerLayerTreeSelection({
      layerTree,
      requestedLayerTreeId: 'layer-virtual:missing',
      selectedId: ownerId,
    }),
    ownerId,
  );
});

test('ordinary document, page, and local selections remove virtual layer state', () => {
  for (const selection of [
    { targetKind: 'doc', selectedId: ownerId, selectedLayerTreeId: ownerId },
    { targetKind: 'page', selectedId: '32:1264', selectedLayerTreeId: '32:1264' },
    { targetKind: 'local', selectedId: '', selectedLayerTreeId: 'layer-local:shape-1' },
  ]) {
    const params = new URLSearchParams(`layer=${encodeURIComponent(virtualLayerId)}`);
    syncViewerLayerTreeSelection(params, selection);
    assert.equal(params.has('layer'), false);
  }
});

test('route changes stop before switching pages when inspector cancellation fails', () => {
  const f = locationRuntime();
  f.context.cancelInspectorSessionsBeforeTransition = () => false;
  f.window.location.hash = '#page=qa-paint-creation-20260921&selection=qa-paint-creation-20260921-frame';
  assert.equal(f.context.applyViewerLocationState({ center: false }), false);
  assert.equal(f.state.pageId, '0:1');
  assert.equal(f.state.selectedId, '0:1');
  assert.deepEqual(f.transitions, []);
});

test('matching reload history retains the requested layer reveal without recentering the camera', () => {
  const f = locationRuntime();
  f.window.location.hash = '#page=0-1&selection=5-291';
  assert.equal(f.context.applyViewerLocationState({ center: true }), true);
  assert.equal(f.state.pendingScrollNodeId, '5:291');
  Object.assign(f.context, {
    layerTreeCacheByPageId: new Map(),
    buildLayerTreeForPage: () => ({ byId: f.nodeById }),
    currentPage: () => f.pageById.get(f.state.pageId),
  });
  for (const selectedLayerTreeId of ['5:291', 'retired-virtual-id', null]) {
    f.context.pendingLocalHistoryReloadSelection = { pageId: '0:1', selectedId: '5:291', selectedLayerTreeId };
    assert.equal(f.context.applyPendingLocalHistoryReloadSelection(), true);
    assert.equal(f.state.pendingScrollNodeId, '5:291');
    assert.equal(f.state.pendingCenterNodeId, null);
  }
  f.context.pendingLocalHistoryReloadSelection = { pageId: '0:1', selectedId: 'another-node' };
  assert.equal(f.context.applyPendingLocalHistoryReloadSelection(), false);
  assert.equal(f.state.pendingScrollNodeId, '5:291');
});

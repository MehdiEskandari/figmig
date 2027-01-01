import assert from 'node:assert/strict';
import test from 'node:test';

import { createDocumentRenderModeUtils } from './document-render-mode-utils.js';

function createHarness(overrides = {}) {
  const {
    query = '',
    storageEntries = [],
    includeRenderCanvas = true,
    extraCallbacks = {},
  } = overrides;
  const storage = new Map(storageEntries);
  const clearState = {
    clearSceneDocumentFullGpuWarmup: 0,
    clearSceneDocumentVectorCommandCaches: 0,
    clearRenderDeriveCaches: 0,
    clearSceneDocumentPartialGpuCache: 0,
    clearSceneDocumentPartialTextWarmup: 0,
    clearSceneDocumentTileDeferredBackfill: 0,
    clearSceneDocumentTileImageCache: 0,
  };
  const state = {
    mode: 'raster',
    useDocumentTiles: false,
    useGpuDocumentScene: false,
    usePartialGpuDocumentScene: false,
  };
  const renderCanvasCalls = [];
  const queryParams = new URLSearchParams(query);
  const utils = createDocumentRenderModeUtils({
    storageKey: 'viewer-doc-render-mode',
    getSearchParams: () => queryParams,
    storageGetItem: (key) => storage.get(key) || null,
    storageSetItem: (key, value) => {
      storage.set(key, value);
    },
    setDocumentRenderMode: (value) => {
      state.mode = value;
    },
    setUseDocumentTiles: (value) => {
      state.useDocumentTiles = value;
    },
    setUseGpuDocumentScene: (value) => {
      state.useGpuDocumentScene = value;
    },
    setUsePartialGpuDocumentScene: (value) => {
      state.usePartialGpuDocumentScene = value;
    },
    clearSceneDocumentFullGpuWarmup: () => {
      clearState.clearSceneDocumentFullGpuWarmup += 1;
    },
    clearSceneDocumentVectorCommandCaches: () => {
      clearState.clearSceneDocumentVectorCommandCaches += 1;
    },
    clearRenderDeriveCaches: () => {
      clearState.clearRenderDeriveCaches += 1;
    },
    clearSceneDocumentPartialGpuCache: () => {
      clearState.clearSceneDocumentPartialGpuCache += 1;
    },
    clearSceneDocumentPartialTextWarmup: () => {
      clearState.clearSceneDocumentPartialTextWarmup += 1;
    },
    clearSceneDocumentTileDeferredBackfill: () => {
      clearState.clearSceneDocumentTileDeferredBackfill += 1;
    },
    clearSceneDocumentTileImageCache: () => {
      clearState.clearSceneDocumentTileImageCache += 1;
    },
    renderCanvas: includeRenderCanvas ? (...args) => {
      renderCanvasCalls.push(args);
    } : null,
    ...extraCallbacks,
  });
  return { utils, storage, state, clearState, renderCanvasCalls, queryParams };
}

test('normalizes render mode aliases and defaults', () => {
  const { utils } = createHarness();
  assert.equal(utils.normalizeDocumentRenderMode('gpu'), 'gpu');
  assert.equal(utils.normalizeDocumentRenderMode('tiles'), 'tiles');
  assert.equal(utils.normalizeDocumentRenderMode('wasm'), 'gpu');
  assert.equal(utils.normalizeDocumentRenderMode('SAFE'), 'raster');
  assert.equal(utils.normalizeDocumentRenderMode('unknown'), '');
});

test('initial render mode prefers query param over storage', () => {
  const storageEntries = [['viewer-doc-render-mode', 'gpu']];
  const { utils } = createHarness({
    query: 'render=tiles',
    storageEntries,
  });
  assert.equal(utils.initialDocumentRenderMode(), 'tiles');
});

test('initial render mode falls back to storage then raster default', () => {
  const { storage, utils } = createHarness({
    storageEntries: [['viewer-doc-render-mode', 'gpu']],
  });
  assert.equal(utils.initialDocumentRenderMode(), 'gpu');

  storage.set('viewer-doc-render-mode', 'unsupported');
  assert.equal(utils.initialDocumentRenderMode(), 'raster');
});

test('applyDocumentRenderMode updates flags, persists, and clears caches', () => {
  const { storage, state, clearState, renderCanvasCalls, utils } = createHarness();
  const next = utils.applyDocumentRenderMode('tiles');
  assert.equal(next, 'tiles');
  assert.equal(state.mode, 'tiles');
  assert.equal(state.useDocumentTiles, true);
  assert.equal(state.useGpuDocumentScene, false);
  assert.equal(state.usePartialGpuDocumentScene, true);
  assert.equal(storage.get('viewer-doc-render-mode'), 'tiles');
  assert.deepEqual(clearState, {
    clearSceneDocumentFullGpuWarmup: 1,
    clearSceneDocumentVectorCommandCaches: 1,
    clearRenderDeriveCaches: 1,
    clearSceneDocumentPartialGpuCache: 1,
    clearSceneDocumentPartialTextWarmup: 1,
    clearSceneDocumentTileDeferredBackfill: 1,
    clearSceneDocumentTileImageCache: 1,
  });
  assert.equal(renderCanvasCalls.length, 1);
  assert.deepEqual(renderCanvasCalls[0], [false]);
});

test('applyDocumentRenderMode can suppress persistence and rerender', () => {
  const { storage, state, clearState, renderCanvasCalls, utils } = createHarness();
  utils.applyDocumentRenderMode('gpu', { clear: false, persist: false, render: false });
  assert.equal(storage.size, 0);
  assert.equal(state.mode, 'gpu');
  assert.equal(state.useDocumentTiles, true);
  assert.equal(state.useGpuDocumentScene, true);
  assert.equal(state.usePartialGpuDocumentScene, true);
  assert.deepEqual(clearState, {
    clearSceneDocumentFullGpuWarmup: 0,
    clearSceneDocumentVectorCommandCaches: 0,
    clearRenderDeriveCaches: 0,
    clearSceneDocumentPartialGpuCache: 0,
    clearSceneDocumentPartialTextWarmup: 0,
    clearSceneDocumentTileDeferredBackfill: 0,
    clearSceneDocumentTileImageCache: 0,
  });
  assert.equal(renderCanvasCalls.length, 0);
});

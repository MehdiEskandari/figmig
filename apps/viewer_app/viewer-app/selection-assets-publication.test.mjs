import assert from 'node:assert/strict';
import test from 'node:test';
import { createSelectionStateUtils } from './selection-state-utils.js';

// Exercise the actual surface publisher without importing unrelated source/CSS
// contracts. Existing selection-state-utils.test.mjs retains that broader suite.
function createUtils(overrides = {}) {
  const state = { pageId: 'page', sidebarMode: 'file', sidebarTab: 'layers', selectedLayerTreeIds: [], selectedId: null };
  const layerTree = { byId: new Map() };
  const syncCalls = [];
  const utils = createSelectionStateUtils({
    state, el: {}, currentPage: () => ({ id: 'page' }), buildLayerTreeForPage: () => layerTree,
    renderSidebarPanel: () => syncCalls.push('renderSidebarPanel'),
    updateLayerSelectionDom: () => syncCalls.push('updateLayerSelectionDom'),
    renderQuickToolbar: () => syncCalls.push('renderQuickToolbar'),
    renderInspector: () => syncCalls.push('renderInspector'),
    refreshSelectionChromeFast: () => true, renderCanvas() {},
    ...overrides,
  });
  return { state, syncCalls, syncSelectionSurfaces: utils.syncSelectionSurfaces };
}

test('selection patches notify adjacent sidebar owners only outside the existing Layers and Draw path', () => {
  let publications = 0;
  const harness = createUtils({ publishAdjacentSidebarSelection: () => { publications += 1; } });
  harness.state.sidebarMode = 'draw';
  harness.syncSelectionSurfaces({ skipCanvas: true });
  assert.equal(publications, 0);
  assert.ok(harness.syncCalls.includes('updateLayerSelectionDom'));

  harness.state.sidebarMode = 'file';
  harness.state.sidebarTab = 'components';
  harness.state.pendingScrollNodeId = 'doc-2';
  harness.syncCalls.length = 0;
  harness.syncSelectionSurfaces({ skipCanvas: true });
  assert.equal(publications, 1);
  assert.ok(!harness.syncCalls.includes('updateLayerSelectionDom'));
  assert.ok(!harness.syncCalls.includes('renderSidebarPanel'));
  assert.equal(harness.state.pendingScrollNodeId, 'doc-2');

  harness.syncSelectionSurfaces({ patchSidebar: false, skipCanvas: true });
  harness.syncSelectionSurfaces({ renderSidebar: true, skipCanvas: true });
  assert.equal(publications, 1);
  assert.equal(harness.syncCalls.filter(call => call === 'renderSidebarPanel').length, 1);
  const legacy = createUtils();
  legacy.state.sidebarTab = 'components';
  assert.equal(legacy.syncSelectionSurfaces({ skipCanvas: true }), true);
});

test('native selection publication updates the actual Components store without rebuilding metadata or consuming reveal', async () => {
  const { build } = await import('esbuild');
  const { fileURLToPath } = await import('node:url');
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/features/assets/store.ts', import.meta.url))],
    bundle: true, write: false, platform: 'node', format: 'esm',
  });
  const { createAssetsStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
  const store = createAssetsStore();
  const context = { scopeKey: 'document', pageId: 'page', mode: 'components', componentQuery: '', catalogRevision: 1, editable: true };
  let projections = 0;
  let acknowledgements = 0;
  const harness = createUtils({ publishAdjacentSidebarSelection: () => {
    if (context.mode !== 'none') store.getState().publishSelection();
  } });
  harness.state.sidebarTab = 'components';
  harness.state.selectedId = 'doc-1';
  const makeRow = id => ({ id, kind: 'variant', name: id, pageName: 'Page', entryVersion: id, sourceId: id,
    sourceVersion: id, canInsert: true, variantCount: 0, properties: [], parentSetId: 'family', expanded: false, summary: '', chips: [] });
  store.getState().connect({
    context: () => context,
    project: () => { projections += 1; return { validSetIds: ['family'], libraries: [], results: [],
      sections: [{ label: 'Local components', count: 2, rows: [makeRow('doc-1'), makeRow('doc-2')] }],
      localCount: 1, variableCount: 0, familyCount: 1, variantCount: 2, totalComponents: 2 }; },
    selection: () => ({ selectedId: harness.state.selectedId, parentSetId: 'family', ancestorIds: ['family'], revealId: harness.state.pendingScrollNodeId || '' }),
    details: () => null, sourceVersion: id => id, run: () => true, published() {}, focusCanvas() {},
    revealConsumed: id => { acknowledgements += 1; if (harness.state.pendingScrollNodeId === id) harness.state.pendingScrollNodeId = null; },
  });
  const initialProjection = store.getState().projection;
  const initialRow = initialProjection.sections[0].rows[0];
  const initialCount = projections;
  harness.state.selectedId = 'doc-2';
  harness.state.pendingScrollNodeId = 'doc-2';
  harness.syncSelectionSurfaces({ skipCanvas: true });
  assert.equal(store.getState().selection.selectedId, 'doc-2');
  assert.equal(store.getState().projection, initialProjection);
  assert.equal(store.getState().projection.sections[0].rows[0], initialRow);
  assert.equal(projections, initialCount);
  assert.equal(harness.state.pendingScrollNodeId, 'doc-2');
  assert.equal(acknowledgements, 0);
  const reveal = store.getState().reveal;
  assert.equal(reveal.id, 'doc-2');
  harness.syncSelectionSurfaces({ skipCanvas: true });
  assert.equal(store.getState().reveal, reveal);
  assert.equal(store.getState().focus.target, 'none');
  assert.ok(!harness.syncCalls.includes('renderSidebarPanel'));
  assert.ok(!harness.syncCalls.includes('updateLayerSelectionDom'));
  store.getState().consumeReveal(reveal.sequence);
  assert.equal(acknowledgements, 1);
  assert.equal(harness.state.pendingScrollNodeId, null);
  store.getState().disconnect();
});

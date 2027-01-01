import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { concreteSingleDocumentSelectionId } from './selection-shortcut-utils.js';
import { canvasSelectionAccessibilitySemantics } from './canvas-accessibility-utils.js';
import { installInactiveInspectorPrototypeHarness, installCanvasPrototypeFlowsHarness } from './inspector-session-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function lift(name, c) {
  const start = source.indexOf(`    function ${name}(`);
  const end = source.indexOf('\n    function ', start + 10);
  assert.ok(start >= 0 && end > start, name);
  vm.runInContext(source.slice(start, end), c);
}
function cacheHarness() {
  const nodes = [{ id: 'a', type: 'TEXT', opacity: 1 }, { id: 'b', type: 'RECTANGLE', opacity: 1 }];
  const owners = nodes.map(sourceNode => ({ sourceNode, sourceId: sourceNode.id }));
  const c = {
    Map, WeakMap, state: { pageId: 'page' }, documentContentRevision: 1,
    nodeById: new Map(nodes.map(n => [n.id, n])),
    renderDeriveCache: { documentSceneNodeById: new Map(owners.map(o => [o.sourceId, [o]])) },
    sceneDocumentFontState: { revision: 1 },
    CONST: { INCREMENTAL_DERIVE_CONTAINER_TYPES: new Set(['FRAME', 'GROUP', 'COMPONENT', 'INSTANCE']) },
    realtimeIngressMarkupCachePreserveLastStats: null,
    renderSceneDocumentNodeMarkupCache: { pageId: 'page', contentRevision: 1, fontRevision: 1, entries: new WeakMap(), scopeContexts: new WeakMap(), entryCount: 0, byteLength: 0 },
    clearSceneDocumentTileDeferredBackfill() {}, clearSceneDocumentTileImageCache() {}, clearSceneDocumentNodeImageCache() {},
    vectorWrapperShapeKindNodeCache: new WeakMap(),
    sceneDocumentPreviewOwnerMarkup: (_, markup) => markup,
    renderSceneDocumentNode: owner => `<text id="${owner.sourceId}" opacity="${owner.sourceNode.opacity}"/>`,
  };
  for (const name of ['depthCache', 'orderPathCache', 'overridePathCache', 'instanceDataCache', 'vectorWrapperShapeKindCache', 'symbolDefaultComponentPropsCache', 'symbolVariantTextCache', 'layerTreeCacheByPageId', 'orderedVisiblePageDocumentNodesCache']) c[name] = new Map();
  vm.createContext(c);
  for (const name of ['realtimeIngressCanPreserveNodeMarkupCache', 'clearDerivedNodeCaches', 'renderCachedOrFreshSceneDocumentNodeMarkup', 'cacheSceneDocumentNodeMarkup']) lift(name, c);
  const render = (cache = c.renderSceneDocumentNodeMarkupCache) => {
    const audit = { nodeMarkupCacheHitCount: 0, nodeMarkupCacheMissCount: 0 };
    const markup = owners.map(o => c.renderCachedOrFreshSceneDocumentNodeMarkup(o, o.sourceNode, {}, false, new Set(), new Set(), null, audit, cache)).join('');
    return { markup, audit };
  };
  return { c, owners, render };
}

test('leaf edit and undo retain unchanged markup and equal a fresh render', () => {
  const { c, owners, render } = cacheHarness();
  const initial = render().markup;
  const cache = c.renderSceneDocumentNodeMarkupCache;
  for (const opacity of [0.5, 1]) {
    const next = { ...c.nodeById.get('a'), opacity };
    c.nodeById.set('a', next);
    c.clearDerivedNodeCaches({ preserveRasterAssets: true, preserveNodeMarkupCacheForIds: ['a'] });
    assert.equal(c.renderSceneDocumentNodeMarkupCache, cache);
    owners[0].sourceNode = next;
    const result = render();
    assert.equal(result.audit.nodeMarkupCacheHitCount, 1);
    assert.equal(result.audit.nodeMarkupCacheMissCount, 1);
    assert.equal(result.markup, render(null).markup);
  }
  assert.equal(render().markup, initial);
});

test('unsafe container, virtual, duplicate, stale-font and missing owners invalidate completely', () => {
  const cases = [
    c => { c.nodeById.get('a').type = 'FRAME'; },
    c => { c.nodeById.get('a').originInstanceId = 'instance'; },
    c => { c.renderDeriveCache.documentSceneNodeById.set('a', [{}, {}]); },
    c => { c.sceneDocumentFontState.revision++; },
    c => { c.nodeById.delete('a'); },
    c => { c.state.pageId = 'other'; },
  ];
  for (const mutate of cases) {
    const { c } = cacheHarness(); mutate(c);
    c.clearDerivedNodeCaches({ preserveRasterAssets: true, preserveNodeMarkupCacheForIds: ['a'] });
    assert.equal(c.renderSceneDocumentNodeMarkupCache, null);
  }
});

function accessibilityHarness() {
  const attrs = new Map();
  const target = { dataset: {}, hasAttribute: key => attrs.has(key), getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value), removeAttribute: key => attrs.delete(key) };
  const status = { dataset: {}, textContent: '' };
  const c = {
    Map, state: { selectedId: 'a', selectedLayerTreeId: 'a', selectedLayerTreeIds: ['a'] },
    nodeById: new Map([['a', { id: 'a', pageId: 'page' }]]),
    currentPage: () => ({ id: 'page' }), currentZoomPercent: () => 83,
    targetKind: 'doc', selectionController: { snapshot: () => ({ targetKind: c.targetKind }) },
    concreteSingleDocumentSelectionId, canvasSelectionAccessibilitySemantics,
    ensureCanvasApplicationAccessibilityTargets: () => ({ target, status }),
    buildLayerTreeForPage: () => { throw Error('full tree on concrete selection'); },
    selectedMixedSceneEntries: () => { throw Error('full selection resolution on concrete selection'); },
  };
  vm.createContext(c); lift('syncCanvasApplicationAccessibilityTarget', c);
  return { c, attrs, status };
}

test('single selection accessibility updates zoom without rebuilding the layer tree', () => {
  const { c, attrs, status } = accessibilityHarness();
  c.syncCanvasApplicationAccessibilityTarget({ announce: true });
  assert.equal(attrs.get('aria-label'), 'Figmig Design, 1 item selected');
  assert.equal(status.textContent, '1 item selected. Zoom 83%.');
  c.currentZoomPercent = () => 150;
  c.syncCanvasApplicationAccessibilityTarget({ announce: true });
  assert.equal(status.textContent, '1 item selected. Zoom 150%.');
});

test('virtual and mixed selections retain canonical resolver and page selection keeps its semantics', () => {
  for (const kind of ['doc', 'local']) {
    const { c, attrs } = accessibilityHarness();
    c.targetKind = kind; c.state.selectedLayerTreeIds = ['virtual', 'b'];
    let resolved = 0;
    c.buildLayerTreeForPage = () => ({});
    c.selectedMixedSceneEntries = () => { resolved++; return [{}, {}]; };
    c.syncCanvasApplicationAccessibilityTarget({ announce: true });
    assert.equal(resolved, 1);
    assert.equal(attrs.get('aria-label'), 'Figmig Design, 2 items selected');
  }
  const { c, attrs } = accessibilityHarness(); c.targetKind = 'page';
  c.syncCanvasApplicationAccessibilityTarget({ announce: true });
  assert.equal(attrs.get('aria-label'), 'Figmig Design, Page selected');
});

test('compact history invalidates inspector markup after live input changed its DOM value', () => {
  const c = {
    Map, state: { pageId: 'page', selectedId: 'a', selectedLayerTreeIds: ['a'] },
    localHistory: { applying: false }, nodeById: new Map([['a', { id: 'a', opacity: 0.99 }]]), pageById: new Map([['page', {}]]),
    cloneNodeRecord: n => ({ ...n }), applyNodeStyleRefs: n => n,
    currentPage: () => ({ id: 'page' }), pageBounds: () => null,
    syncNodeBranchRecordsFast: entries => { for (const e of entries) c.nodeById.set(e.nodeId, e.node); return true; },
    reconcilePrototypeInteractionStateAfterHistoryRestore() {}, syncViewerLocationFromCurrentSelection() {}, persistLocalScene() {},
    // The last generated HTML still says 100%, while live input has set 99%.
    cachedOpacity: 1, inputOpacity: 0.99, invalidated: false,
    initializeInspectorModules: () => ({ core: { invalidateInspector: () => { c.invalidated = true; } } }),
    renderInspector: () => {
      const opacity = c.nodeById.get('a').opacity;
      if (c.invalidated || c.cachedOpacity !== opacity) c.inputOpacity = opacity;
      c.cachedOpacity = opacity; c.invalidated = false;
    },
    renderQuickToolbar() {}, renderCanvas() {},
  };
  installInactiveInspectorPrototypeHarness(c);
  installCanvasPrototypeFlowsHarness(c);
  vm.createContext(c); lift('restoreDocumentNodeChangesHistorySnapshot', c);
  const snapshot = { pageId: 'page', selectedId: 'a', changes: [{ nodeId: 'a', before: { id: 'a', opacity: 1 }, after: { id: 'a', opacity: 0.99 } }] };
  assert.equal(c.restoreDocumentNodeChangesHistorySnapshot(snapshot), true);
  assert.equal(c.inputOpacity, 1);
  assert.equal(c.localHistory.applying, false);
  assert.equal(c.restoreDocumentNodeChangesHistorySnapshot({ ...snapshot, applyRecords: 'after' }), true);
  assert.equal(c.inputOpacity, 0.99);
});

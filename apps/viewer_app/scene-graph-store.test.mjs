import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function loadSceneGraph() {
  const context = vm.createContext({ globalThis: {} });
  vm.runInContext(readFileSync(new URL('./scene-graph.js', import.meta.url), 'utf8'), context);
  return context.globalThis.FigmaViewerSceneGraph;
}

test('active scene graph exports the createStore bridge consumed by the viewer', () => {
  const api = loadSceneGraph();
  assert.equal(typeof api.createStore, 'function');
  assert.equal(typeof api.createSceneGraph, 'function');
});

test('loading audit brackets scene graph indexing and attributes hot sync phases', () => {
  const source = readFileSync(new URL('./scene-graph.js', import.meta.url), 'utf8');
  const indexStart = source.indexOf('loadingAuditMark?.("sceneGraphSourceIndexStartedAt")');
  const indexEnd = source.indexOf('loadingAuditMark?.("sceneGraphSourceIndexReturnedAt")');
  assert.ok(indexStart >= 0 && indexStart < indexEnd);
  assert.match(source, /sceneGraphBoundsDuration/);
  assert.match(source, /sceneGraphAncestorDuration/);
  assert.match(source, /sceneGraphPublishDuration/);
});

test('store view uses paint order for hits and clips only through clipping ancestors', () => {
  const api = loadSceneGraph();
  const store = api.createStore({
    clipRectFromSource: (node) => node.bounds,
    visibleRectFromSource: (node) => node.bounds,
    renderClassForSource: () => 'paintedBox',
  });
  const view = store.syncPage({
    page: { id: 'page' },
    pageBounds: { x: 0, y: 0, width: 500, height: 500 },
    documentNodes: [
      { id: 'back', bounds: { x: 0, y: 0, width: 200, height: 200 } },
      { id: 'clip', bounds: { x: 20, y: 20, width: 80, height: 80 }, clipsContent: true },
      { id: 'front', parentId: 'clip', bounds: { x: 0, y: 0, width: 200, height: 200 } },
    ],
  });

  assert.equal(view.hitTestDocumentPoint(50, 50).sourceId, 'front');
  assert.equal(view.hitTestDocumentPoint(150, 150).sourceId, 'back');
  assert.equal(typeof view.frameLabelEntries, 'function');
  assert.equal(typeof view.summary, 'function');
  assert.equal(view.summary().documentNodeCount, 3);
  assert.deepEqual(
    JSON.parse(JSON.stringify(view.documentNodeForSourceId('front').visibleWorldBounds)),
    { x: 20, y: 20, width: 80, height: 80 },
  );
});

test('non-clipping ancestors do not trim descendant hit bounds', () => {
  const api = loadSceneGraph();
  const view = api.createStore({
    clipRectFromSource: (node) => node.bounds,
    visibleRectFromSource: (node) => node.bounds,
  }).syncPage({
    page: { id: 'page' },
    documentNodes: [
      { id: 'frame', bounds: { x: 20, y: 20, width: 80, height: 80 }, clipsContent: false },
      { id: 'child', parentId: 'frame', bounds: { x: 0, y: 0, width: 200, height: 200 } },
    ],
  });
  assert.equal(view.hitTestDocumentPoint(150, 150).sourceId, 'child');
});

test('store reuses exact precomputed bounds while preserving ancestor clipping', () => {
  const api = loadSceneGraph();
  let visibleCalls = 0;
  const view = api.createStore({
    clipRectFromSource: (node) => node.bounds,
    visibleRectFromSource: (node) => {
      visibleCalls += 1;
      return node.bounds;
    },
  }).syncPage({
    page: { id: 'page' },
    documentNodes: [
      { id: 'clip', bounds: { x: 20, y: 20, width: 80, height: 80 }, clipsContent: true },
      { id: 'child', parentId: 'clip', bounds: { x: 0, y: 0, width: 200, height: 200 } },
    ],
    documentSceneNodes: [
      {
        sourceId: 'child',
        sceneGraphWorldBounds: { x: 0, y: 0, width: 200, height: 200 },
        sceneGraphVisibleWorldBounds: { x: 20, y: 20, width: 80, height: 80 },
      },
    ],
  });
  assert.equal(visibleCalls, 1);
  assert.deepEqual(
    JSON.parse(JSON.stringify(view.documentNodeForSourceId('child').visibleWorldBounds)),
    { x: 20, y: 20, width: 80, height: 80 },
  );
});

test('store patches one exact leaf without rebuilding the immutable page index', () => {
  const api = loadSceneGraph();
  const store = api.createStore({
    clipRectFromSource: (node) => node.bounds,
    visibleRectFromSource: (node) => node.bounds,
    renderClassForSource: (node) => node.renderClass || 'paintedBox',
  });
  const view = store.syncPage({
    page: { id: 'page' },
    documentNodes: [
      { id: 'back', bounds: { x: 0, y: 0, width: 20, height: 20 } },
      { id: 'leaf', bounds: { x: 30, y: 0, width: 20, height: 20 } },
    ],
  });
  const nextLeaf = {
    id: 'leaf',
    bounds: { x: 80, y: 10, width: 25, height: 30 },
    renderClass: 'text',
  };
  const patched = store.patchDocumentNodes({
    pageId: 'page',
    entries: [{
      source: nextLeaf,
      sceneNode: {
        worldBounds: nextLeaf.bounds,
        visibleWorldBounds: nextLeaf.bounds,
      },
    }],
  });

  assert.equal(patched, view);
  assert.equal(store.currentView(), view);
  assert.equal(view.hitTestDocumentPoint(35, 5), null);
  assert.equal(view.hitTestDocumentPoint(90, 20).sourceId, 'leaf');
  assert.equal(view.documentNodeForSourceId('leaf').source, nextLeaf);
  assert.equal(view.documentNodeForSourceId('leaf').renderClass, 'text');
  assert.deepEqual(
    JSON.parse(JSON.stringify(view.documentNodeForSourceId('leaf').visibleWorldBounds)),
    { x: 80, y: 10, width: 25, height: 30 },
  );
  assert.equal(store.patchDocumentNodes({ pageId: 'other', entries: [] }), null);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { installInactiveInspectorPrototypeHarness, installCanvasPrototypeFlowsHarness } from './inspector-session-test-support.mjs';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { adaptCommittedLocalObjectToDocumentSceneNode, COMMITTED_LOCAL_DOCUMENT_SCENE_KINDS } from './local-document-scene-adapter.js';
import { createSceneHierarchyModel, parseSceneNodeKey } from './scene-hierarchy-model.js';
import { projectMixedSceneHierarchy } from './mixed-scene-projection-utils.js';

// Execute the native compact history dispatcher/restorer, mixed scene projection,
// invalidators and the exact full-raster markup cache branch. Markup generation is
// an observed serialization port: this proves current paint reaches that owner,
// not browser pixels (the mounted Fill pixel gate supplies that separate proof).
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const declarations = new Map();
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) declarations.set(node.id.name, node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const native = (name, env) => {
  const node = declarations.get(name);assert.ok(node, name);
  return Function('env', `with(env){return (${source.slice(node.start, node.end)});}`)(env);
};
const render = declarations.get('renderCanvas');
const key = render.body.body.find(node => node.type === 'VariableDeclaration'
  && node.declarations.some(declaration => declaration.id.name === 'documentMarkupKey'));
const cache = render.body.body.find(node => node.type === 'IfStatement'
  && source.slice(node.start, node.end).startsWith('if (sceneDocumentTileSnapshot) {\n        documentMarkup ='));
assert.ok(key && cache, 'actual full-raster cache branch');
const cacheBody = `${source.slice(key.start, key.end)}\nlet documentMarkup;\n${source.slice(cache.start, cache.end)}\nreturn {key:documentMarkupKey,markup:documentMarkup};`;
const noop = () => {};
const clone = value => structuredClone(value);
const rect = item => ({ x: item.x, y: item.y, width: item.width, height: item.height });

function harness() {
  const page = { id: 'page', topLevelIds: ['frame'] };
  const frame = { id: 'frame', pageId: page.id, type: 'FRAME', x: 30, y: 30, width: 500, height: 400,
    fills: [{ type: 'SOLID', color: '#353B48', opacity: 1 }] };
  const doc = { id: 'document', pageId: page.id, parentId: frame.id, type: 'RECTANGLE', x: 40, y: 40,
    width: 100, height: 80, fills: [{ type: 'SOLID', color: '#68A0C8', opacity: 1 }] };
  const state = { pageId: page.id, activeTool: 'move', activeMoveTool: 'move', activeLocalObjectId: 'local',
    selectedLayerTreeId: 'local:local', selectedLayerTreeIds: ['local:local'], localObjects: [] };
  const env = { state, page, pageById: new Map([[page.id, page]]), nodeById: new Map([[frame.id, frame], [doc.id, doc]]),
    childrenById: new Map([[page.id, [frame.id]], [frame.id, [doc.id]]]),
    localHistory: { undo: [], redo: [], applying: false }, cloneHistoryValue: clone,
    layerTreeCacheByPageId: new Map([[page.id, 'old layers']]), sceneGraphView: { stale: true },
    documentContentRevision: 4, localScenePaintPreviewIds: new Set(['local']), localScenePaintPreviewReleaseAfter: 123,
    committedLocalScenePaintIds: new Set(), COMMITTED_LOCAL_DOCUMENT_SCENE_KINDS,
    renderSceneDocumentNodeMarkupCache: { stale: true }, renderDocumentMarkupCache: null,
    clearSceneDocumentTileDeferredBackfill: noop,
    clearSceneDocumentTileImageCache: () => assert.fail('ready raster assets must remain available during handoff'),
    clearSceneDocumentNodeImageCache: () => assert.fail('ready raster assets must remain available during handoff'),
    depthCache: new Map(), orderPathCache: new Map(), overridePathCache: new Map(), instanceDataCache: new Map(),
    vectorWrapperShapeKindCache: new Map(), vectorWrapperShapeKindNodeCache: new WeakMap(),
    symbolDefaultComponentPropsCache: new Map(), symbolVariantTextCache: new Map(), orderedVisiblePageDocumentNodesCache: new Map(),
    currentPage: () => page, worldRectForItem: rect, createSceneHierarchyModel, parseSceneNodeKey, projectMixedSceneHierarchy,
    adaptCommittedLocalObjectToDocumentSceneNode, pageUsesReverseAutoLayoutStacking: () => false,
    localObjectLookupForPage: () => new Map(state.localObjects.map(item => [item.id, item])),
    layerTreeSceneOrderFromPageRoots: ids => ids, autoLayoutPaintChildKeys: (_item, keys) => keys,
    localObjectEffectivelyVisible: item => item.visible !== false,
    childClipRectFromNode: rect,
    renderSidebarPanel: noop, renderInspector: noop, renderQuickToolbar: noop,
    cancelInspectorSessionsBeforeTransition: () => true, clearPaintMutationRefresh: noop, closeFillHexAutocomplete: noop,
    endPaintMutationPreview: noop, endInspectorMutationPreview: noop,
    window: { FigmigEditorUI: { cancelInspectorFrameInteractions: noop }, FigmaViewerLoadingAuditDetailed: false },
    prototypeScrollMarkupRevision: 0, fullPagePaint: false, suppressFullPagePreview: false, editingDocumentTextNodeId: null,
    renderOverlayRoot: null, documentMarkupExcludeSig: '', domTextOverlaySig: '', documentMarkupCullKey: 'full',
    sceneDocumentFontState: { revision: 0 }, sceneDocumentResolvedAssetRevision: 0,
    sceneDocumentTileSnapshot: null, backdropBlendCanvasPaintNodeIds: new Set(),
    domOwnedTextNodeIds: new Set(), partialDocumentGpuPromotedReady: false, bounds: rect(frame), selectedTrailIds: new Set(), hoveredTrailIds: new Set(),
  };
  installInactiveInspectorPrototypeHarness(env);
  installCanvasPrototypeFlowsHarness(env);
  const records = createLocalObjectRecordUtils({ state, pageById: env.pageById, currentPage: env.currentPage,
    sanitizeLocalObjectParentId: id => id, worldRectForItem: rect, currentPageBackgroundColor: () => '#FFFFFF',
    rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }) });
  Object.assign(env, records);
  const local = records.normalizeLocalObjectRecord({ id: 'local', kind: 'rectangle', pageId: page.id,
    parentId: frame.id, parentOwner: 'document', x: 200, y: 200, width: 130, height: 100,
    fills: clone(doc.fills), strokes: [], metadata: { keep: ['local'] } });
  state.localObjects = [local];
  const events = [], outputs = [], inputs = [];
  env.persistLocalScene = () => events.push({ kind: 'persist', revision: env.documentContentRevision, graph: env.sceneGraphView });
  env.renderSceneDocumentMarkup = (_page, _bounds, _root, scenes) => {
    inputs.push(scenes);
    return JSON.stringify(scenes.map(scene => ({ id: scene.sourceId, fills: scene.sourceNode.fills })));
  };
  for (const name of ['createLocalObjectsHistorySnapshot', 'restoreLocalObjectsHistorySnapshot', 'restoreLocalHistorySnapshot',
    'undoLocalHistory', 'redoLocalHistory', 'clearDerivedNodeCaches', 'invalidateImmediateLocalObjectBranchCaches',
    'projectPageRenderableMixedSceneNodes']) env[name] = native(name, env);
  const cachedMarkup = Function('env', `with(env){${cacheBody}}`);
  env.renderCanvas = (_force, options) => {
    assert.equal(options?.preserveCurrentCanvasOnPendingRaster, true);
    const docScenes = [frame, doc].map((node, index) => ({ id: `scene:${node.id}`, sourceId: node.id,
      sourceNode: node, sortOrder: index, worldBounds: rect(node), visibleWorldBounds: rect(node) }));
    env.baseDocumentSceneNodes = env.projectPageRenderableMixedSceneNodes(page, docScenes);
    outputs.push(cachedMarkup(env));
  };
  const paint = () => env.renderCanvas(false, { preserveCurrentCanvasOnPendingRaster: true });
  return { env, state, local, frame, doc, events, outputs, inputs, paint };
}

test('compact local Undo/Redo after reload rebuilds raster input for restored, removed and restored-again Fill', () => {
  const h = harness(), snapshot = h.env.createLocalObjectsHistorySnapshot('remove Fill');
  // Reload begins with the authored empty stack and a valid raster of that state.
  h.state.localObjects = h.env.normalizeLocalObjectsCollection(JSON.parse(JSON.stringify([{ ...h.local, fills: [] }])));
  h.env.localHistory.undo = JSON.parse(JSON.stringify([snapshot]));h.paint();
  assert.deepEqual(JSON.parse(h.outputs.at(-1).markup).find(node => node.id === 'local:local').fills, []);
  const documentBefore = clone([h.frame, h.doc]);
  for (const [action, fills] of [['undoLocalHistory', h.local.fills], ['redoLocalHistory', []], ['undoLocalHistory', h.local.fills]]) {
    const inputCount = h.inputs.length, revision = h.env.documentContentRevision;
    assert.equal(h.env[action](), true);
    assert.deepEqual(h.state.localObjects[0], { ...h.local, fills });
    assert.deepEqual(JSON.parse(h.outputs.at(-1).markup).find(node => node.id === 'local:local').fills, fills,
      `${action}: full-raster cache must not keep the previous empty/painted local record`);
    assert.equal(h.inputs.length, inputCount + 1, 'same-size paint-only restore re-enters the actual markup owner');
    assert.equal(h.env.documentContentRevision, revision + 1);
    assert.equal(h.env.sceneGraphView, null);
    assert.equal(h.env.renderSceneDocumentNodeMarkupCache, null);
    assert.deepEqual([h.frame, h.doc], documentBefore, 'document records remain untouched');
    assert.equal(h.env.localHistory.applying, false);
    assert.equal(h.events.at(-1).revision, revision + 1, 'invalidation precedes persistence/subscribers');
  }
  assert.equal(h.env.localHistory.undo.length, 0);assert.equal(h.env.localHistory.redo.length, 1);
});

test('render:false compact restore invalidates before returning and later renders current local paint', () => {
  const h = harness(), snapshot = h.env.createLocalObjectsHistorySnapshot('filled');
  h.state.localObjects = [{ ...h.local, fills: [] }];h.paint();
  const revision = h.env.documentContentRevision;
  assert.equal(h.env.restoreLocalHistorySnapshot(snapshot, { render: false, persist: false }), true);
  assert.equal(h.env.documentContentRevision, revision + 1);
  assert.equal(h.env.sceneGraphView, null);assert.equal(h.env.layerTreeCacheByPageId.size, 0);
  assert.equal(h.outputs.length, 1);assert.equal(h.events.length, 0);
  h.paint();
  assert.deepEqual(JSON.parse(h.outputs.at(-1).markup).find(node => node.id === 'local:local').fills, h.local.fills);
});

test('missing compact snapshot does not invalidate caches, persist or render', () => {
  const h = harness(), revision = h.env.documentContentRevision, graph = h.env.sceneGraphView;
  assert.equal(h.env.restoreLocalObjectsHistorySnapshot(null), false);
  assert.equal(h.env.documentContentRevision, revision);assert.equal(h.env.sceneGraphView, graph);
  assert.equal(h.inputs.length, 0);assert.equal(h.events.length, 0);
});

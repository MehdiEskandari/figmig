import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { adaptCommittedLocalObjectToDocumentSceneNode } from './local-document-scene-adapter.js';

// An optional saved source is only for reproducing the pre-fix failure. The
// normal suite always executes the currently installed native functions.
const source = readFileSync(process.env.FIGMIG_REALTIME_PREVIEW_TEST_SOURCE
  || new URL('../viewer-app.js', import.meta.url), 'utf8');
const names = new Set([
  'renderRealtimeIngressPreviewLayer', 'renderDocumentNodePreviewMarkup',
  'renderSceneDocumentSvgMarkup', 'renderPreviewBranchSourceBackdrop',
  'documentPreviewSourceCoverSceneNodes', 'buildBranchDocumentPreviewSceneNodes',
  'refreshBranchDocumentPreviewSceneNodeGeometry', 'sceneNodeBelongsToPreviewBranch',
  'documentSceneNodesFromIndex', 'unionDocumentSceneNodeWorldRects',
  'sceneNodeSortOrder', 'intersectRects',
]);
const declarations = new Map();
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && names.has(node.id?.name)) {
    declarations.set(node.id.name, source.slice(node.start, node.end));
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const normalized = value => value && ({
  x: value.x, y: value.y, w: value.w ?? value.width, h: value.h ?? value.height,
});
const rect = node => node && ({ x: node.x, y: node.y, width: node.width, height: node.height });

function harness() {
  const page = { id: 'page-1' };
  const parent = { id: 'frame', pageId: page.id, type: 'FRAME', x: 30, y: 30,
    width: 640, height: 410, fills: [{ type: 'SOLID', color: '#353B48', opacity: 1 }] };
  const previous = { id: 'solid', parentId: parent.id, pageId: page.id, type: 'RECTANGLE',
    x: 220, y: 60, width: 140, height: 95,
    fills: [{ type: 'SOLID', color: '#68A0C8', opacity: 1 }] };
  const record = { ...previous, fills: [{ ...previous.fills[0], opacity: 0.61 }] };
  const localBefore = { id: 'local', parentId: parent.id, parentOwner: 'document',
    pageId: page.id, kind: 'rectangle', type: 'RECTANGLE', x: 440, y: 255,
    width: 130, height: 100, fills: [{ type: 'SOLID', color: '#68A0C8', opacity: 1 }] };
  const local = { ...localBefore, fills: [{ ...localBefore.fills[0], opacity: 0.61 }] };
  const state = { pageId: page.id, selectedId: record.id, localObjects: [local],
    viewport: { scale: 1.33 }, documentNodePreview: null };
  const nodeById = new Map([[parent.id, parent], [record.id, record]]);
  const scene = (node, sortOrder) => ({ id: node.id, sourceId: node.id, sourceNode: node,
    sortOrder, renderClass: 'paintedBox', worldBounds: rect(node), visibleWorldBounds: rect(node) });
  const localScene = adaptCommittedLocalObjectToDocumentSceneNode(localBefore, {
    pageId: page.id, parentOwner: 'document', sortOrder: 2, resolveWorldBounds: rect,
  });
  const scenes = [scene(parent, 0), scene(previous, 1), localScene];
  const inserted = [], painted = [];
  const board = {
    querySelector: () => null,
    appendChild: node => inserted.push(node),
    insertBefore: node => inserted.push(node),
  };
  // DOM insertion and leaf SVG serialization are observation ports. Clipping,
  // bounds, source/branch selection, native preview composition and the local
  // scene adapter all execute real production code; these are not pixel tests.
  const document = {
    querySelector: selector => {
      assert.equal(selector, '#scene-root .scene-board');
      return board;
    },
    getElementById: () => null,
    createElement: tag => {
      assert.equal(tag, 'template');
      return {
        content: { children: [] },
        set innerHTML(markup) {
          this.content.children = [{ markup, matches: selector => (
            selector === '.document-node-preview-root--realtime-ingress'
            && markup.includes('document-node-preview-root--realtime-ingress')
          ) }];
        },
      };
    },
  };
  const env = {
    state, document, performance, nodeById, currentDocumentSceneNodes: scenes,
    currentDocumentSceneNodeById: null, renderDeriveCache: null, documentContentRevision: 4,
    realtimeIngressPreviewLastStats: null, realtimeIngressPreviewState: null,
    cachedRenderHostSourceSnapshot: {}, cachedRenderHostSnapshots: {}, cachedSceneStageHtml: 'old',
    currentPage: () => page, collectBranchNodeIds: id => [id],
    branchPreviewRequiresFullDocument: () => false,
    normalizedRenderRect: normalized, normalizedInteractionRect: normalized,
    documentSceneNodeWorldRect: node => node.worldBounds,
    sceneNodeEffectiveVisibleBounds: node => node.visibleWorldBounds,
    unionRenderRects: values => {
      const rects = values.filter(Boolean).map(normalized);
      const x = Math.min(...rects.map(item => item.x));
      const y = Math.min(...rects.map(item => item.y));
      return { x, y, w: Math.max(...rects.map(item => item.x + item.w)) - x,
        h: Math.max(...rects.map(item => item.y + item.h)) - y };
    },
    roundMetric: (value, digits = 2) => Number(value.toFixed(digits)),
    visibleRectForNode: rect, displayRectForNode: rect, nodeRenderableWorldRect: rect,
    documentRenderClass: () => 'paintedBox', clipRectFromNode: () => null,
    sceneDocumentInheritedWorldRect: (_node, bounds) => bounds,
    pageBounds: () => ({ x: 0, y: 0, w: 720, h: 490 }),
    sceneSourceNodeById: id => scenes.find(item => item.sourceId === id)?.sourceNode || null,
    localObjectForId: id => state.localObjects.find(item => item.id === id) || null,
    worldRectForItem: rect, adaptCommittedLocalObjectToDocumentSceneNode,
    buildPageRenderableDocumentSceneNodes: () => { throw Error('Use the retained scene between canonical renders'); },
    layoutPreviewBackdropColor: () => '#353B48', currentPageBackgroundColor: () => '#fff',
    escapeHtml: value => value, refreshSceneDocumentFonts: () => {},
    documentNodePreviewEraserRect: (_preview, bounds) => bounds,
    collectDocumentDomTextOverlaySceneNodes: () => [],
    renderSceneDocumentNodeMarkup: (bounds, nodes) => nodes.map(item => {
      painted.push(item);
      const node = item.sourceNode, paint = node.fills[0];
      return `<svg data-node-id="${node.id}" x="${node.x - bounds.x}" y="${node.y - bounds.y}" width="${node.width}" height="${node.height}" overflow="visible"><rect width="${node.width}" height="${node.height}" fill="${paint.color}" opacity="${paint.opacity}"/></svg>`;
    }).join(''),
    embeddedSceneDocumentMarkup: markup => markup, sceneDocumentFontStyleMarkup: () => '',
    sanitizeSvgId: value => value, sceneDocumentRasterMarkupSignature: () => 'fixture-bounds',
    sceneOffsetX: (x, bounds) => x - bounds.x, sceneOffsetY: (y, bounds) => y - bounds.y,
    documentNodePreviewTransformValue: () => '', renderInspectorBatchSelectionChrome: () => '',
    removeRealtimeIngressPreviewDom: () => inserted.splice(0),
  };
  for (const name of names) {
    assert.ok(declarations.has(name), `Installed ${name} must exist`);
    env[name] = Function('env', `with(env) { return (${declarations.get(name)}); }`)(env);
  }
  const snapshot = { owner: 'local', source: 'inspector-selection-paints', kind: 'appearance',
    derived: { presentationEntries: [
      { owner: 'document', targetId: record.id, previousRecord: previous, record },
      { owner: 'local', targetId: local.id, previousRecord: localBefore, record: local },
    ] } };
  return { env, snapshot, inserted, painted, parent, record, local, localBefore, localScene, scenes };
}

test('installed mixed paint patch clips its full parent paint to the bounded replacement rectangle', () => {
  const h = harness();
  assert.equal(h.env.renderRealtimeIngressPreviewLayer(h.snapshot), true);
  const markup = h.inserted[0].markup;
  const bounds = h.env.realtimeIngressPreviewLastStats.patchRect;
  assert.ok(bounds.w < 142 && bounds.h < 97, 'Only the changed document footprint belongs to this patch');
  assert.ok(h.parent.width > bounds.w && h.parent.height > bounds.h);
  assert.deepEqual(h.painted.map(item => item.sourceNode.id), ['frame', 'solid']);
  assert.match(markup, /<clipPath id="scene-doc-root-clip-fixture-bounds"><rect x="0" y="0" width="141\.5" height="96\.5"><\/rect><\/clipPath>/);
  assert.match(markup, /<g clip-path="url\(#scene-doc-root-clip-fixture-bounds\)">[\s\S]*data-node-id="frame"[\s\S]*data-node-id="solid"[\s\S]*<\/g>/,
    'The surrounding opaque frame and edited node must share the actual SVG clipping group');
  assert.equal(h.env.realtimeIngressPreviewState.contentRevision, 4);
  assert.deepEqual(h.env.realtimeIngressPreviewState.nodeIds, ['solid']);
});

test('generic preview markup retains its existing overflow policy unless its bounded caller requests clipping', () => {
  const h = harness();
  const markup = h.env.renderDocumentNodePreviewMarkup(
    { x: 0, y: 0, w: 720, h: 490 }, [h.scenes[0]], new Set(), new Set(),
    { eraseBase: false }, { previewBounds: { x: 220, y: 60, w: 140, h: 95 }, includeDomTextOverlay: false },
  );
  assert.doesNotMatch(markup, /<clipPath|clip-path=/);
  assert.match(markup, /data-node-id="frame"/);
});

test('foreign-page or missing document owners cannot replace an existing mixed paint patch', () => {
  const h = harness();
  h.snapshot.derived.presentationEntries[0].record = { ...h.record, pageId: 'other-page' };
  assert.equal(h.env.renderRealtimeIngressPreviewLayer(h.snapshot), false);
  assert.deepEqual(h.inserted, []);
  assert.equal(h.env.realtimeIngressPreviewLastStats.reason, 'no-current-page-records');
});

test('native live scene refresh already provides canonical local paint without mutating retained scene ownership', () => {
  const h = harness();
  const refreshed = h.env.refreshBranchDocumentPreviewSceneNodeGeometry(h.localScene);
  assert.equal(refreshed.sourceNode.fills[0].opacity, 0.61);
  assert.equal(h.localScene.sourceNode.fills[0].opacity, 1, 'Prior raster scene remains an immutable reference');
  assert.equal(refreshed.id, h.localScene.id);
  assert.equal(refreshed.sortOrder, h.localScene.sortOrder);
  assert.equal(refreshed.sourceLocalObjectId, h.local.id);
  assert.equal(refreshed.parentOwner, 'document');
  assert.deepEqual(refreshed.worldBounds, h.localScene.worldBounds);
  assert.deepEqual(h.localBefore.fills, [{ type: 'SOLID', color: '#68A0C8', opacity: 1 }]);
});

function canvasSubscriber(h, { scenePainted = true, localPreview = false } = {}) {
  let callback;
  const draws = [], localSync = [];
  Object.assign(h.env, {
    immediateLocalPresentation: { subscribe(surface, handler) {
      assert.equal(surface, 'canvas');
      callback = handler;
    } },
    committedLocalScenePaintIds: new Set(scenePainted ? [h.local.id] : []),
    localScenePaintPreviewIds: new Set(localPreview ? [h.local.id] : []),
    syncLocalObjectsDom: ids => { localSync.push(ids); return true; },
    syncInspectorDimensionPreviewSceneBounds: () => {},
    renderCanvas: (forceFit, options) => draws.push({ forceFit, options }),
  });
  const start = source.indexOf("immediateLocalPresentation.subscribe('canvas',");
  const end = source.indexOf("immediateLocalPresentation.subscribe('selection',", start);
  assert.ok(start >= 0 && end > start, 'Installed canvas publication subscriber');
  Function('env', `with(env) { ${source.slice(start, end)} }`)(h.env);
  return { run: callback, draws, localSync };
}

test('mixed paint publication refreshes the canonical scene when a changed local owner is scene-painted', () => {
  const h = harness();
  const subscriber = canvasSubscriber(h);
  assert.equal(subscriber.run(h.snapshot), true);
  assert.deepEqual(subscriber.localSync, [['local']]);
  assert.equal(h.inserted.length, 1, 'The bounded document patch remains the immediate document owner');
  assert.equal(subscriber.draws.length, 1,
    'Updating transparent local DOM cannot replace scene-painted local pixels; rebuild canonical mixed scene');
  assert.deepEqual(subscriber.draws[0], {
    forceFit: false,
    options: { skipInspector: true, preserveSceneDocumentRaster: true,
      preservePendingSceneDocumentRaster: true, preserveCurrentCanvasOnPendingRaster: true },
  });
});

test('mixed paint publication preserves the fast path for an independently painted local preview or DOM owner', () => {
  for (const options of [{ scenePainted: false }, { scenePainted: true, localPreview: true }]) {
    const h = harness();
    const subscriber = canvasSubscriber(h, options);
    assert.equal(subscriber.run(h.snapshot), true);
    assert.deepEqual(subscriber.localSync, [['local']]);
    assert.equal(h.inserted.length, 1);
    assert.deepEqual(subscriber.draws, [], 'No full render when the acknowledged local DOM already owns paint');
  }
});

test('non-paint Inspector batch sources retain their existing bounded preview fast path', () => {
  for (const source of ['inspector-selection-dimensions', 'inspector-selection-spacing', 'inspector-selection-arrange']) {
    const h = harness();
    h.snapshot.source = source;
    const subscriber = canvasSubscriber(h);
    assert.equal(subscriber.run(h.snapshot), true);
    assert.deepEqual(subscriber.localSync, [['local']]);
    assert.equal(h.inserted.length, 1);
    assert.deepEqual(subscriber.draws, [], source);
  }
});

test('unavailable mixed document patch requests exactly one preserved canonical render', () => {
  const h = harness();
  h.env.renderRealtimeIngressPreviewLayer = () => false;
  const subscriber = canvasSubscriber(h);
  assert.equal(subscriber.run(h.snapshot), true);
  assert.equal(subscriber.draws.length, 1, 'Local scene paint and unavailable patch must not double-render');
  assert.equal(subscriber.draws[0].options.preserveCurrentCanvasOnPendingRaster, true);
});

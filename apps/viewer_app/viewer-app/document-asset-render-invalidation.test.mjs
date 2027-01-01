import test from 'node:test';
import assert from 'node:assert/strict';
import { installedNative, installedRegistration } from './inspector-appearance-native-test-support.mjs';
import { createDocumentAssetResolver } from './document-asset-resolver.js';
import { createSceneCoordinateUtils } from './scene-coordinate-utils.js';
import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';

const documentId = '00000000-0000-4000-8000-000000000f71';
const assetUrl = `http://127.0.0.1:49872/assets/${documentId}/${'a'.repeat(64)}.png`;
const paint = { type: 'IMAGE', visible: true, opacity: 1, imageRef: 'local-asset-test', imageUrl: assetUrl };

// Run the installed central registration, its REAL resolver and existing camera
// math. Native caches/scheduler are observed sinks; no browser paint is claimed.
function harness(options = {}) {
  const raw = { id: 'image-node', pageId: options.sourcePage || 'page-a', parentId: 'parent', visible: true,
    fills: [paint], x: 125, y: 215, width: 10, height: 10, ...options.node };
  const nodeById = new Map([[raw.id, raw], ['parent', { id: 'parent', visible: options.parentVisible !== false }]]);
  const sceneNode = { sourceId: raw.id, sourceNode: raw, visibleWorldBounds: { x: 125, y: 215, width: 10, height: 10 }, ...options.sceneNode };
  const effects = [], mathCalls = [], requests = [];
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const state = { pageId: 'page-a', viewport: { scale: 2, panX: -40, panY: -20 } };
  const bounds = { x: 100, y: 200, width: 500, height: 500 };
  const env = { data: { imageMap: { 'local-asset-test': assetUrl } }, viewerContext: { documentId }, nodeById, state,
    sceneDocumentSnapshot: { pageId: 'page-a', bounds, markup: '<svg><g data-node-id="other-node"></g></svg>', ...options.snapshot },
    el: { sceneStage: { getBoundingClientRect: () => ({ left: 37, top: 61, width: 200, height: 160 }) } },
    currentDocumentSceneNodes: new Proxy([], { get() { assert.fail('Resolver completion must not scan the whole scene'); } }),
    renderDocumentMarkupCache: {}, renderSceneDocumentNodeMarkupCache: {}, embeddedSceneDocumentMarkupCache: {},
    sceneDocumentResolvedAssetRevision: 0,
    clearSceneDocumentRasterCache: () => effects.push('raster-cache'),
    resetSceneDocumentRasterImage: value => effects.push(['reset-raster', value]),
    clearSceneDocumentPartialGpuCache: () => effects.push('partial-gpu-cache'),
    scheduleSceneDocumentAssetRefresh: value => effects.push(['schedule', value]),
    window: { FigmaViewerApi: { apiFetch(url, init) { requests.push({ url, body: JSON.parse(init.body) });return pending; } } },
    sceneSourceNodeById: id => nodeById.get(id),
    createDocumentAssetResolver: options => createDocumentAssetResolver({ ...options,
      eventTarget: null, visibilityTarget: null, setTimeoutFn: () => 0, clearTimeoutFn() {} }),
  };
  const coordinates = createSceneCoordinateUtils({ state, nodeById, roundMetric: value => value,
    canvasMathHost: () => null, canvasChromeInsets: () => ({ left: 0, top: 0, right: 0, bottom: 0 }),
    displayRectForNode: node => node, clipRectFromNode: node => node, CANVAS_VIEWPORT_CULL_PADDING_PX: 500 });
  Object.assign(env, coordinates, createVisibilityLockUtils({ getNodeById: id => nodeById.get(id),
    getPages: () => [], sortPagesLikeFigma: value => value, resolveNodeVariablePaints: node => node }));
  env.worldViewportRect = (...args) => { mathCalls.push(args);return coordinates.worldViewportRect(...args); };
  for (const name of ['sceneNodeEffectiveVisibleBounds', 'sceneDocumentSourceEffectivelyVisible',
    'appendDocumentSceneNodeToIndex', 'buildDocumentSceneNodeOwnerIndex']) env[name] = installedNative(name, env);
  env.currentDocumentSceneNodeById = env.buildDocumentSceneNodeOwnerIndex(options.unrepresented ? [] : [sceneNode]);
  const resolver = env.documentAssetResolver = installedRegistration('documentAssetResolver', env);
  const href = installedNative('sceneDocumentImageHref', env);
  resolver.registerNode(raw);
  return { env, raw, resolver, effects, mathCalls, requests, href,
    async complete() {
      resolve({ ok: true, json: async () => ({ assets: [{ asset_url: assetUrl, download_url: assetUrl }] }) });
      await resolver.whenIdle();resolver.destroy();
    } };
}

function rebuilt(h) {
  assert.deepEqual(h.effects, ['raster-cache', ['reset-raster', { preserveCurrentImage: true, preservePendingLoad: false }],
    'partial-gpu-cache', ['schedule', { requiresMarkupRebuild: true }]]);
  assert.equal(h.env.renderDocumentMarkupCache, null);
  assert.equal(h.env.renderSceneDocumentNodeMarkupCache, null);
  assert.equal(h.env.sceneDocumentResolvedAssetRevision, 1);
}

test('new unresolved sole IMAGE omitted from markup rebuilds after its canonical URL resolves', async () => {
  const h = harness();
  assert.equal(h.href(paint), '', 'Unresolved document asset intentionally emits no image markup');
  await h.complete();
  assert.equal(h.href(paint), assetUrl);
  assert.equal(h.resolver.snapshot().pendingCount, 0);
  rebuilt(h);
  assert.equal(h.mathCalls[0][2], 0, 'Use current visible viewport, not normal prefetch padding');
  assert.deepEqual(h.env.worldViewportRect(...h.mathCalls[0]), { x: 120, y: 210, width: 100, height: 80 });
});

test('a current tile snapshot with empty whole-page markup still owns visible omitted images', async () => {
  const h = harness({ snapshot: { markup: '' } });await h.complete();rebuilt(h);
});

for (const [name, options] of [
  ['offscreen source', { sceneNode: { visibleWorldBounds: { x: 221, y: 215, width: 10, height: 10 } } }],
  ['explicitly hidden source', { node: { visible: false } }],
  ['inherited hidden source', { parentVisible: false }],
  ['fully clipped source', { sceneNode: { visibleWorldBounds: null } }],
  ['unrepresented source', { unrepresented: true }],
  ['other page without a current scene owner', { sourcePage: 'page-b', unrepresented: true }],
]) test(`${name} cannot schedule a current-canvas rebuild just because an asset resolves`, async () => {
  const h = harness(options);await h.complete();assert.deepEqual(h.effects, []);
  assert.equal(h.env.sceneDocumentResolvedAssetRevision, 0);
});

for (const snapshot of [null, { pageId: 'old-page', markup: '<svg></svg>', bounds: { x: 100, y: 200 } }]) {
  test(`resolution cannot publish against ${snapshot ? 'a retired' : 'an absent'} scene snapshot`, async () => {
    const h = harness();h.env.sceneDocumentSnapshot = snapshot;await h.complete();assert.deepEqual(h.effects, []);
  });
}

test('visible materialized instance alias is found through the actual existing owner index', async () => {
  const h = harness({ sourcePage: 'symbol-page', sceneNode: { sourceId: 'virtual-child',
    sourceNode: { id: 'virtual-child', pageId: 'page-a', originInstanceId: 'image-node', visible: true } } });
  assert.equal(h.env.currentDocumentSceneNodeById.get('image-node').length, 1);
  await h.complete();rebuilt(h);
});

test('a changed URL already referenced by current markup retains the previous rebuild path', async () => {
  const h = harness({ unrepresented: true, snapshot: { markup: `<svg><image href="${assetUrl}"></image></svg>` } });
  await h.complete();rebuilt(h);
});

test('page change while resolve is pending cannot rebuild the old page even if its owner index remains', async () => {
  const h = harness();h.env.state.pageId = 'page-b';await h.complete();assert.deepEqual(h.effects, []);
});

// Reproduce the second boundary from the browser's ensureHistory: resolution
// rebuilt the raw SVG, but the old content-only identity admitted the old image.
// Cached raster pixels are an observed sink here, not a browser painting claim.
function rasterAdmissionHarness({ pending = false } = {}) {
  const oldMarkup = '<svg><g id="other"/></svg>';
  const nextMarkup = `<svg><image href="${assetUrl}"/></svg>`;
  const oldImage = { id: 'old-pixels' }, nextImage = { id: 'resolved-pixels' };
  const calls = [];
  const env = {
    performanceAuditBeaconEnabled: true, performance, roundMetric: value => value,
    sceneDocumentRasterEnsureAuditHistory: [], sceneDocumentInitialRasterAssetPrime: null,
    document: { body: { classList: { contains: () => true } } },
    state: { pageId: 'page-a' }, page: { id: 'page-a' }, documentContentRevision: 2,
    prototypeScrollMarkupRevision: 0, fullPagePaint: true, suppressFullPagePreview: true,
    editingDocumentTextNodeId: '', renderOverlayRoot: null, documentMarkupExcludeSig: '',
    domTextOverlaySig: '', documentMarkupCullKey: 'full', sceneDocumentFontState: { revision: 0 },
    // The resolver generation is authored by the real callback. Keeping it in
    // this environment also permits running this test against pre-repair code.
    sceneDocumentResolvedAssetRevision: 0,
    sceneDocumentAssetRevisionForPage: () => 0,
    shouldWaitForInitialDocumentRasterResources: () => false,
    sceneDocumentRasterScale: () => 1,
    sceneDocumentRasterPixelSize: (width, height) => ({ width, height }),
    sceneDocumentRasterPixelBudget: 64_000_000,
    sceneDocumentRasterSignatureCache: { signatureFor(raw) {
      calls.push('signature');return { signature: raw, cacheHit: false };
    } },
    sceneDocumentRasterCacheKey: (_pageId, signature) => signature,
    sceneDocumentRasterCache: new Map([[nextMarkup, { image: nextImage }]]),
    applySceneDocumentRasterCacheEntry(_key, entry, raw, _signature, _scale, _page, identity) {
      calls.push('adopt');Object.assign(env.sceneDocumentRasterState,
        { image: entry.image, markup: raw, identityKey: identity.key, pendingMarkup: '' });
    },
    drawSceneDocumentLayer: () => calls.push('draw'), renderHosts: {},
  };
  const readKey = () => installedRegistration('documentMarkupKey', env);
  const oldKey = readKey();
  env.sceneDocumentSnapshot = { pageId: 'page-a', markup: oldMarkup, identityKey: oldKey,
    contentRevision: 2, bounds: { x: 0, y: 0, width: 100, height: 100 } };
  env.sceneDocumentRasterState = { image: pending ? null : oldImage, pageId: 'page-a',
    markup: oldMarkup, identityKey: oldKey, contentRevision: 2, fontRevision: 0, assetRevision: 0,
    rasterScale: 1, cacheKey: 'old-key', loadToken: 1,
    pendingMarkup: pending ? oldMarkup : '', pendingIdentityKey: pending ? oldKey : '',
    pendingContentRevision: 2, pendingFontRevision: 0, pendingAssetRevision: 0, pendingRasterScale: 1 };
  return { env, calls, oldImage, nextImage, oldKey,
    ensure: installedNative('ensureSceneDocumentRaster', env),
    publishResolvedMarkup(revision) {
      env.sceneDocumentResolvedAssetRevision = revision;
      env.sceneDocumentSnapshot = { ...env.sceneDocumentSnapshot, markup: nextMarkup, identityKey: readKey() };
    } };
}

for (const pending of [false, true]) {
  test(`resolved IMAGE markup cannot reuse ${pending ? 'a pending' : 'an existing'} raster with the same document revision`, async () => {
    const resolution = harness();await resolution.complete();
    const h = rasterAdmissionHarness({ pending });
    // Real browser order: callback resolves, an old-snapshot draw runs, then
    // scheduled render rebuilds markup. The intervening draw must stay cheap.
    h.env.sceneDocumentResolvedAssetRevision = resolution.env.sceneDocumentResolvedAssetRevision;
    h.ensure();assert.deepEqual(h.calls, []);
    h.publishResolvedMarkup(resolution.env.sceneDocumentResolvedAssetRevision);h.ensure();
    assert.deepEqual(h.calls, ['signature', 'adopt', 'draw']);
    assert.equal(h.env.sceneDocumentRasterState.image, h.nextImage);
    assert.notEqual(h.env.sceneDocumentSnapshot.identityKey, h.oldKey);
    assert.equal(h.env.sceneDocumentSnapshot.contentRevision, 2, 'Resource resolution is not a document edit');
    assert.equal(installedNative('sceneDocumentRasterRequestIsCurrent', h.env)('page-a',
      { key: h.oldKey, contentRevision: 2, fontRevision: 0, assetRevision: 0 }), false,
    'An older pending decode cannot publish after the new URL generation');
  });
}

test('unchanged current raster retains the cheap identity path without hashing or pixel publication', () => {
  const h = rasterAdmissionHarness();h.ensure();
  assert.deepEqual(h.calls, []);
  assert.equal(h.env.sceneDocumentRasterState.image, h.oldImage);
  assert.equal(h.env.sceneDocumentRasterEnsureAuditHistory.at(-1).outcome, 'current-image-identity');
});

test('actual tile builder replaces an omitted IMAGE cache key after accepted resolver completion', async () => {
  const h = harness();const markupCalls = [];
  Object.assign(h.env, {
    sceneDocumentScaleBand: () => ({ band: 0, bandScale: 1 }), sceneDocumentTileSnapshot: null,
    sceneDocumentTilePageSize: () => 100, predictedSceneDocumentViewportRect: value => value,
    sceneDocumentTileMarginForRefresh: () => 0,
    visibleSceneDocumentTiles: () => [{ col: 0, row: 0, rect: { x: 100, y: 200, width: 100, height: 100 } }],
    sceneDocumentNavigationActive: () => false, sceneDocumentTileDensePlaceholder: new Set(),
    SCENE_DOC_TILE_MAX_RASTER_SCALE: 2, sceneDocumentFontState: { revision: 0 },
    sceneDocumentAssetRevisionForPage: () => 0,
    SCENE_DOC_TILE_LOW_ZOOM_SCALE: 0.1,
    CONST: { SCENE_DOC_TILE_DENSE_LOW_ZOOM_NODE_THRESHOLD: 500 },
    currentPageBackgroundColor: () => '#FFF', documentTileEffectiveRev: () => 2, roundMetric: value => value,
    utils: { rectsIntersect: () => true }, sceneDocumentTileDenseReason: () => '',
    sceneDocumentTileDenseEmpty: () => false, sceneDocumentTileImageCache: new Map(),
    sceneDocumentTilePending: new Map(), sceneDocumentTileMaxDeferredNodeCount: () => 100,
    documentTileNodesForRect: () => [h.raw], embeddedSceneDocumentMarkup: value => value,
    renderSceneDocumentMarkup: () => { markupCalls.push('render');return h.href(paint) ? `<image href="${h.href(paint)}"/>` : ''; },
  });
  const build = installedNative('buildSceneDocumentTileSnapshot', h.env);
  const args = [{ id: 'page-a', nodeCount: 1 }, { x: 100, y: 200, width: 500, height: 500 },
    { x: 100, y: 200, width: 100, height: 100 }, {}, null, false, '', null];
  const first = build(...args);assert.equal(first.tiles[0].embeddedMarkup, '');
  h.env.sceneDocumentTileImageCache.set(first.tiles[0].imageKey, { image: { id: 'old' } });
  await h.complete();
  const second = build(...args);
  assert.notEqual(second.tiles[0].imageKey, first.tiles[0].imageKey);
  assert.match(second.tiles[0].embeddedMarkup, /<image href=/);
  assert.deepEqual(markupCalls, ['render', 'render']);
  const cell = installedNative('sceneDocumentTileCellKey', h.env);
  const ownership = installedNative('sceneDocumentTileOwnershipSignature', h.env);
  assert.equal(cell(second.tiles[0].imageKey), cell(first.tiles[0].imageKey));
  assert.equal(ownership(second.tiles[0].imageKey), ownership(first.tiles[0].imageKey),
    'Appending a URL generation must not shift positional owner/exclusion fields');
});

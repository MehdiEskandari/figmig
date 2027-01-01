import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createPageFirstVisitReadiness,
  pageFirstVisitMinimumVisibleDelay,
  pageFirstVisitVisualReady,
} from './page-first-visit-readiness.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `missing source bounds: ${startMarker}`);
  return source.slice(start, end);
}

function harness({
  kind = 'empty',
  emptyCommit = null,
  now = 1000,
  layerHidden = true,
  staleRaster = false,
} = {}) {
  const pageId = 'new-page';
  const state = {
    pageId, pageSwitchSettling: true, pageSwitchSettlingPageId: pageId,
  };
  const readiness = createPageFirstVisitReadiness();
  const { token } = readiness.begin(pageId);
  const calls = [];
  const events = [];
  const clearCalls = [];
  const timers = [];
  let clock = now;
  const snapshot = kind === 'empty'
    ? null
    : { pageId, markup: '<svg><rect width="20" height="20"/></svg>', contentRevision: 9 };
  const rasterPainted = kind === 'raster';
  const gpuPainted = kind === 'gpu';
  const pixels = { painted: rasterPainted || staleRaster };
  const layer = { hidden: layerHidden };
  const canvas = {
    width: 320,
    height: 200,
    style: {
      left: '-384px',
      top: '-384px',
      width: '1088px',
      height: '968px',
      transform: 'translate(20px, 30px) scale(1.2)',
      transformOrigin: '0 0',
      removeProperty(name) { delete this[name]; },
    },
  };
  const resources = {
    fontReady: true, pendingBitmaps: 0, pendingNodeImages: 0,
    pendingAssets: 0, failedResources: 0,
  };
  const dependencies = {
    state,
    documentContentRevision: 9,
    sceneDocumentEmptyPageCommit: emptyCommit,
    el: { sceneDocumentLayer: layer, sceneDocumentCanvas: canvas },
    sceneDocumentSnapshot: snapshot,
    sceneDocumentRasterState: {
      canvasReady: rasterPainted || staleRaster,
      drawnPageId: rasterPainted ? pageId : staleRaster ? 'previous-page' : '',
      pageId: rasterPainted ? pageId : staleRaster ? 'previous-page' : '',
      drawnCacheKey: staleRaster ? 'previous-page-raster' : '',
      pendingMarkup: kind === 'pending' ? snapshot.markup : '',
      pendingMarkupSignature: kind === 'pending' ? 'pending-signature' : '',
    },
    sceneDocumentTileDrawState: { canvasReady: false },
    sceneDocumentCanvas2dContext: () => ({
      setTransform(...transform) {
        assert.deepEqual(transform, [1, 0, 0, 1, 0, 0]);
      },
      clearRect(...rect) {
        clearCalls.push(rect);
        pixels.painted = false;
        events.push('clear');
      },
    }),
    hideImageAdjustmentCoveredOverlay() {},
    updateGpuBackedState() {},
    sceneDocumentFontState: { revision: 1 },
    sceneDocumentTilePendingRecords: new Map(),
    sceneDocumentPageResourceState: () => resources,
    sceneDocumentGpuPresentedFrameOwnsVisual: () => gpuPainted,
    sceneDocumentRasterDrawnMatchesSnapshot: () => rasterPainted,
    sceneDocumentGpuReady: () => gpuPainted,
    sceneDocumentTileSettledVisualReady: () => false,
    sceneDocumentPageResourcesSettled: () => true,
    useGpuDocumentScene: true,
    useDocumentTiles: false,
    sceneDocumentTileSnapshot: null,
    gpuSceneSnapshot: { pageId, documentVisualReady: gpuPainted },
    pageFirstVisitVisualReady,
    pageFirstVisitMinimumVisibleDelay,
    pageFirstVisitReadiness: readiness,
    pageSwitchOverlayPresentedToken: token,
    pageSwitchSettleToken: token,
    pageSwitchSettleStartedAt: 1,
    pageSwitchMinimumVisibleTimer: 0,
    FIGMA_PAGE_SWITCH_MIN_VISIBLE_MS: 710,
    performance: { now: () => clock },
    window: {
      setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; },
      clearTimeout() {},
    },
    parityTraceLog() {},
    syncPageSwitchSettlingState: () => { calls.push('cover'); events.push('cover'); },
    syncViewerLocationFromCurrentSelection: () => calls.push('location'),
    renderSidebarPanel: () => calls.push('layers'),
    renderInspector: () => calls.push('inspector'),
    beginPageSwitchSettle: () => token,
  };
  const functions = [
    sourceBetween('function sceneDocumentLayerCanvasReady()', 'function releaseSceneDocumentTileCanvasOwnership()'),
    sourceBetween('function clearSceneDocumentLayer(', 'function clearInteractiveSceneRefresh()'),
    sourceBetween('function initialRenderSettledState(', 'function waitForAnimationFramePromise('),
    sourceBetween('function releasePageSwitchOverlayWhenCanvasReady(', 'function beginPageSwitchSettle('),
    sourceBetween('function clearPageSwitchSettle(', 'function inspectorPreviewCanReleaseToDocumentRaster('),
  ].join('\n');
  const api = Function(...Object.keys(dependencies), `${functions}
    function waitForInitialRenderSettled() {
      return Promise.resolve(initialRenderSettledState());
    }
    return { initialRenderSettledState, releasePageSwitchOverlayWhenCanvasReady, settlePageSwitchAfterRender,
      commitSceneDocumentEmptyPageRender, emptyCommit: () => sceneDocumentEmptyPageCommit };
  `)(...Object.values(dependencies));
  return {
    ...api, state, readiness, calls, events, clearCalls, layer, canvas, pixels,
    raster: dependencies.sceneDocumentRasterState,
    token, pageId, timers, setNow: (value) => { clock = value; },
  };
}

test('a committed empty page releases its first-visit cover and publishes navigation surfaces', async () => {
  const h = harness();
  const settled = h.initialRenderSettledState();
  assert.equal(settled.ready, true);
  assert.equal(settled.hasSnapshot, false);
  assert.equal(settled.currentPageCanvasReady, false);
  h.commitSceneDocumentEmptyPageRender(h.pageId, []);
  h.settlePageSwitchAfterRender(h.pageId, { token: h.token });
  await new Promise(setImmediate);
  assert.equal(h.state.pageSwitchSettling, false, 'a completed empty page must not wait for nonexistent raster pixels');
  assert.equal(h.state.pageSwitchSettlingPageId, '');
  assert.equal(h.readiness.isReady(h.pageId), true);
  assert.deepEqual(h.calls, ['cover', 'location', 'layers', 'inspector']);
});

test('an empty render clears a re-shown stale raster before releasing its cover', () => {
  const h = harness({ layerHidden: false, staleRaster: true });
  assert.equal(h.pixels.painted, true);
  assert.equal(h.raster.drawnPageId, 'previous-page');
  h.commitSceneDocumentEmptyPageRender(h.pageId, []);
  assert.equal(h.layer.hidden, true);
  assert.equal(h.pixels.painted, false);
  assert.deepEqual(h.clearCalls, [[0, 0, 320, 200]]);
  assert.equal(h.raster.canvasReady, false);
  assert.equal(h.raster.drawnPageId, '');
  assert.equal(h.raster.drawnCacheKey, '');
  assert.equal(h.canvas.style.transform, '');
  assert.equal(h.canvas.style.transformOrigin, '');
  assert.equal(h.canvas.style.left, undefined);
  assert.equal(h.state.pageSwitchSettling, false);
  assert.equal(h.readiness.isReady(h.pageId), true);
  assert.deepEqual(h.events, ['clear', 'cover']);
});

for (const stale of [
  { label: 'no completed render', emptyCommit: null },
  { label: 'a different page render', emptyCommit: { pageId: 'previous-page', contentRevision: 9 } },
  { label: 'an older document revision', emptyCommit: { pageId: 'new-page', contentRevision: 8 } },
]) {
  test(`an absent snapshot cannot reveal a page using ${stale.label}`, () => {
    const h = harness(stale);
    assert.equal(h.releasePageSwitchOverlayWhenCanvasReady(h.pageId), false);
    assert.equal(h.state.pageSwitchSettling, true);
    assert.equal(h.readiness.isReady(h.pageId), false);
    assert.deepEqual(h.calls, []);
  });
}

for (const invalid of [
  { label: 'a nonempty scene', nodes: [{ id: 'node' }] },
  { label: 'a different active page', commitPageId: 'previous-page' },
  { label: 'a populated document snapshot', kind: 'pending' },
  { label: 'a deferred raster update', options: { deferSceneDocumentRasterRefresh: true } },
]) {
  test(`the empty-page owner rejects ${invalid.label}`, () => {
    const h = harness({ ...invalid, layerHidden: false, staleRaster: true });
    h.commitSceneDocumentEmptyPageRender(invalid.commitPageId || h.pageId, invalid.nodes || [], invalid.options);
    assert.equal(h.emptyCommit(), null);
    assert.equal(h.state.pageSwitchSettling, true);
    assert.equal(h.readiness.isReady(h.pageId), false);
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.clearCalls, []);
    assert.equal(h.layer.hidden, false);
    assert.equal(h.pixels.painted, true);
    assert.equal(h.raster.drawnPageId, 'previous-page');
  });
}

test('a committed empty page retains the minimum visible cover interval', () => {
  const h = harness({ now: 100, layerHidden: false, staleRaster: true });
  h.commitSceneDocumentEmptyPageRender(h.pageId, []);
  assert.equal(h.layer.hidden, true);
  assert.equal(h.pixels.painted, false);
  assert.deepEqual(h.clearCalls, [[0, 0, 320, 200]]);
  assert.deepEqual(h.events, ['clear']);
  assert.equal(h.state.pageSwitchSettling, true);
  assert.equal(h.timers.length, 1);
  assert.equal(h.timers[0].delay, 611);
  assert.deepEqual(h.calls, []);
  h.setNow(711);
  h.timers[0].callback();
  assert.equal(h.state.pageSwitchSettling, false);
  assert.deepEqual(h.calls, ['cover', 'location', 'layers', 'inspector']);
  assert.deepEqual(h.events, ['clear', 'cover']);
});

test('a nonempty page with a pending raster remains covered', () => {
  const h = harness({ kind: 'pending' });
  assert.equal(h.initialRenderSettledState().ready, false);
  assert.equal(h.releasePageSwitchOverlayWhenCanvasReady(h.pageId), false);
  assert.equal(h.state.pageSwitchSettling, true);
  assert.equal(h.readiness.isReady(h.pageId), false);
  assert.deepEqual(h.calls, []);
});

for (const kind of ['raster', 'gpu']) {
  test(`a populated page retains its presented ${kind} readiness path`, () => {
    const h = harness({ kind });
    assert.equal(h.initialRenderSettledState().ready, true);
    assert.equal(h.releasePageSwitchOverlayWhenCanvasReady(h.pageId, {
      gpuFramePresented: kind === 'gpu',
    }), true);
    assert.equal(h.state.pageSwitchSettling, false);
    assert.equal(h.readiness.isReady(h.pageId), true);
    assert.deepEqual(h.calls, ['cover', 'location', 'layers', 'inspector']);
  });
}

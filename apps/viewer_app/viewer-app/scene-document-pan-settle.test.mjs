import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const start = source.indexOf('function rebaseSettledSceneDocumentNavigationFromCurrentRaster()');
const end = source.indexOf('function commitSceneDocumentNavigationSettleRefresh()', start);
assert.ok(start >= 0 && end > start);

function harness() {
  const calls = [];
  const context = {
    performance: { now: () => 100 }, roundMetric: value => value,
    window: { devicePixelRatio: 1 }, useDocumentTiles: false,
    state: { viewport: { scale: 1.5, panX: -18, panY: -6 } },
    sceneDocumentRasterState: { drawnViewportScale: 1.5, drawnCanvasCssWidth: 2000,
      drawnViewportPanX: 0, drawnViewportPanY: 0 },
    canvasChromeInsets: () => ({ left: 0, top: 0 }),
    el: { sceneDocumentCanvas: { width: 2000 } },
    sceneDocumentLayerLastStats: { navigationBitmap: 0, totalMs: 12 },
    sceneDocumentNavigationSettleLastStats: null,
    sceneDocumentRasterMatchesSnapshot: () => true,
    sceneDocumentLayerHasCurrentPageCanvas: () => true,
    sceneDocumentRasterDrawnMatchesSnapshot: () => true,
    compositeSceneDocumentLayerFromDrawnViewport: options => {
      assert.equal(options.maxScaleDrift, 0);
      calls.push('composite');
      return true;
    },
    drawSceneDocumentLayer: () => calls.push('draw'),
    sceneDocumentRasterCanvasHasCurrentImage: () => true,
    renderHosts: { base: { isReady: () => true } },
    updateRenderHost: () => calls.push('host'),
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  return { context, calls, run: () => context.rebaseSettledSceneDocumentNavigationFromCurrentRaster() };
}

test('settled pure pan retains current native-resolution pixels without another SVG replay', () => {
  const { context, calls, run } = harness();
  assert.equal(run(), true);
  assert.deepEqual(calls, ['composite']);
  assert.equal(context.sceneDocumentNavigationSettleLastStats.mode, 'full-raster-retained-pan');
  assert.equal(context.sceneDocumentNavigationSettleLastStats.documentLayerMs, 0);
});

test('zoom, sampling changes, stale pixels and bitmap overviews still get the exact settled draw', () => {
  const changes = [
    c => { c.state.viewport.scale = 1.6; },
    c => { c.window.devicePixelRatio = 2; },
    c => { c.el.sceneDocumentCanvas.width = 4000; },
    c => { c.sceneDocumentRasterDrawnMatchesSnapshot = () => false; },
    c => { c.sceneDocumentLayerLastStats.navigationBitmap = 1; },
  ];
  for (const change of changes) {
    const { context, calls, run } = harness();
    change(context);
    assert.equal(run(), true);
    assert.deepEqual(calls, ['draw', 'host']);
    assert.equal(context.sceneDocumentNavigationSettleLastStats.mode, 'full-raster-rebase');
  }
});

test('an exhausted pan crop is replenished before settling', () => {
  const { context, calls, run } = harness();
  context.compositeSceneDocumentLayerFromDrawnViewport = () => false;
  assert.equal(run(), true);
  assert.deepEqual(calls, ['draw', 'host']);
});

test('fractional physical-pixel pans redraw sharp ink; a whole Retina pixel may be half a CSS pixel', () => {
  const { context, calls, run } = harness();
  context.state.viewport.panX = -18.5;
  assert.equal(run(), true);
  assert.deepEqual(calls, ['draw', 'host']);
  calls.length = 0;
  context.window.devicePixelRatio = 2;
  context.el.sceneDocumentCanvas.width = 4000;
  assert.equal(run(), true);
  assert.deepEqual(calls, ['composite']);
});

test('pending, missing and tile-owned images keep their existing completion owner', () => {
  for (const change of [
    c => { c.useDocumentTiles = true; },
    c => { c.sceneDocumentRasterMatchesSnapshot = () => false; },
    c => { c.sceneDocumentLayerHasCurrentPageCanvas = () => false; },
  ]) {
    const { context, calls, run } = harness();
    change(context);
    assert.equal(run(), false);
    assert.deepEqual(calls, []);
  }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import {
  SCENE_DOCUMENT_INTERACTIVE_ZOOM_MAX_SCALE_DRIFT,
  sceneDocumentNavigationCanvasCoversViewport,
  sceneDocumentNavigationCompositeTransform,
  sceneDocumentNavigationScaleRatioPreservesQuality,
} from './scene-document-navigation-overscan.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0, `missing source owner: ${start}`);
  assert.ok(endIndex > startIndex, `missing source boundary: ${end}`);
  return source.slice(startIndex, endIndex);
}

function createNavigationHarness(camera = {}) {
  const width = 1134;
  const height = 851;
  const initialMargin = 96;
  const frames = new Map();
  let nextFrameId = 1;
  let flushingFrame = false;
  const calls = { synchronousRaster: [], deferredRaster: [], requestedFrames: 0, cancelledFrames: 0 };
  const raster = {
    image: {},
    markup: '<svg/>',
    pendingMarkup: '',
    pageId: 'page',
    identityKey: 'page-content',
    contentRevision: 2,
    fontRevision: 3,
    assetRevision: 5,
    canvasReady: true,
    cacheKey: 'raster',
    drawnCacheKey: 'raster',
    drawnPageId: 'page',
    drawnViewportScale: 1,
    drawnViewportPanX: 0,
    drawnViewportPanY: 0,
    drawnCanvasOriginX: -initialMargin,
    drawnCanvasOriginY: -initialMargin,
    drawnCanvasCssWidth: width + initialMargin * 2,
    drawnCanvasCssHeight: height + initialMargin * 2,
  };
  const context = {
    cameraPageBounds: null,
    performance: { now: () => 0 },
    URLSearchParams,
    document: { getElementById: () => ({ style: {} }) },
    window: {
      location: { search: '' },
      requestAnimationFrame(callback) {
        const id = nextFrameId++;
        calls.requestedFrames += 1;
        frames.set(id, callback);
        return id;
      },
      cancelAnimationFrame(id) {
        if (frames.delete(id)) calls.cancelledFrames += 1;
      },
      clearTimeout() {},
    },
    state: { pageId: 'page', viewport: { scale: 1, panX: 0, panY: 0, ...camera } },
    el: {
      sceneDocumentCanvas: { style: {} },
      sceneDocumentLayer: { hidden: false },
      sceneStage: { getBoundingClientRect: () => ({ width, height }) },
    },
    sceneDocumentSnapshot: { pageId: 'page', identityKey: 'page-content', contentRevision: 2 },
    sceneDocumentRasterState: raster,
    sceneDocumentFontState: { revision: 3 },
    sceneDocumentAssetRevisionForPage: () => 5,
    sceneDocumentTileSnapshot: null,
    sceneDocumentTileDrawState: { canvasReady: false },
    useDocumentTiles: false,
    renderHosts: {},
    performanceAuditBeaconEnabled: false,
    pendingCanvasRenderFrame: 0,
    pendingCanvasRenderOptions: null,
    pendingSceneDocumentLayerFrame: 0,
    pendingSceneDocumentLayerOptions: null,
    sceneDocumentNavigationCoverageFrame: 0,
    sceneDocumentNavigationCoverageWheelZoom: false,
    sceneDocumentNavigationSettleTimer: 0,
    sceneDocumentNavigationActiveUntil: 0,
    sceneDocumentNavigationLastMarkedAt: 0,
    sceneDocumentNavigationSettleRefreshQueued: false,
    sceneDocumentTileBackfillPausedUntil: 0,
    sceneDocumentNavigationCanvasCoversViewport,
    SCENE_DOCUMENT_INTERACTIVE_ZOOM_MAX_SCALE_DRIFT,
    sceneDocumentNavigationCompositeTransform,
    sceneDocumentNavigationScaleRatioPreservesQuality,
    sceneDocumentGpuReady: () => false,
    sceneDocumentGpuPresentedFrameOwnsVisual: () => false,
    sceneDocumentActiveGpuPromotedNodeIds: () => null,
    canvasChromeInsets: () => ({ left: 0, top: 0 }),
    roundScaleMetric: (value) => value,
    setZoomScale(scale, _clientX, _clientY, options) {
      context.state.viewport.scale = scale;
      context.updateSceneTransform(options);
    },
    onRasterAdmission(options) {
      const event = { options: { ...options }, camera: { ...context.state.viewport } };
      calls[flushingFrame ? 'deferredRaster' : 'synchronousRaster'].push(event);
      // The pixel painter is outside this scheduling test. Model its published
      // camera/coverage metadata after observing admission to actual raster work.
      const margin = options.interactiveZoomRebase === true ? 96 : 384;
      Object.assign(raster, {
        drawnViewportScale: context.state.viewport.scale,
        drawnViewportPanX: context.state.viewport.panX,
        drawnViewportPanY: context.state.viewport.panY,
        drawnCanvasOriginX: -margin,
        drawnCanvasOriginY: -margin,
        drawnCanvasCssWidth: width + margin * 2,
        drawnCanvasCssHeight: height + margin * 2,
      });
    },
  };
  for (const name of [
    'clearInteractiveSceneRefresh', 'clearSceneDocumentLayer', 'clearSceneChromeLayer',
    'updateRenderHost', 'commitSceneCameraTransformStats', 'dispatchMultiplayerCursorViewportChange',
    'pauseSceneDocumentTileBackfillForInteraction', 'markSceneDocumentNavigationActive',
    'scheduleInteractiveSceneRefresh', 'refreshPartialDocumentGpuOverlayForNavigation',
    'syncInteractiveDomChromeScale', 'publishCommentsCanvas', 'publishCanvasPrototypeFlows',
    'syncCanvasScrollbars', 'syncDrawBrushCursorRing',
    'syncZoomPresentation', 'syncCanvasApplicationAccessibilityTarget', 'drawSceneChromeLayer',
    'updateGpuBackedState', 'scheduleSceneDocumentCompositeTransform',
    'cancelSceneDocumentCompositeTransform', 'cancelSceneDocumentAssetRefreshBatch', 'parityTraceLog',
  ]) context[name] = () => {};

  // Execute production admission, camera, coverage, identity and cancellation
  // owners. Stop the draw owner exactly where it enters non-compositor raster
  // work; this avoids replacing its branching with a test-side implementation.
  const drawAdmission = sourceBetween(
    'function drawSceneDocumentLayer(options = {})',
    'const visibleTileImagesReady = !!(',
  ) + 'onRasterAdmission(options); }';
  const owners = [
    sourceBetween('function sceneDocumentRasterIdentityMatchesSnapshot()', 'function sceneDocumentRasterMatchesMarkup('),
    sourceBetween('function sceneDocumentLayerCanvasReady()', 'function releaseSceneDocumentTileCanvasOwnership()'),
    sourceBetween('function compositeSceneDocumentLayerFromDrawnViewport(options = {})', 'function drawSceneDocumentLayer(options = {})'),
    drawAdmission,
    sourceBetween('function scheduleSceneDocumentLayerDraw(options = {})', 'function cancelCanvasRenderSchedulingForPageSwitch()'),
    sourceBetween('function scheduleSceneDocumentNavigationCoverageRebase(', 'function rebaseSettledSceneDocumentNavigationFromCurrentRaster()'),
    sourceBetween('function cancelCanvasRenderSchedulingForPageSwitch()', 'function clearTextAtlasState('),
    sourceBetween('function updateSceneTransform(options = {})', 'function commitSceneCameraTransformStats('),
    sourceBetween('function zoomAt(clientX, clientY, factor, options = {})', 'function setZoomPercent('),
  ];
  vm.createContext(context);
  vm.runInContext(owners.join('\n'), context);

  return {
    context,
    calls,
    raster,
    pendingFrames: () => frames.size,
    pan() { context.updateSceneTransform({ deferSceneRefresh: true, interactivePan: true }); },
    zoom() { context.updateSceneTransform({ deferSceneRefresh: true, interactiveZoom: true }); },
    coversViewport() {
      return sceneDocumentNavigationCanvasCoversViewport({
        canvasOriginX: raster.drawnCanvasOriginX,
        canvasOriginY: raster.drawnCanvasOriginY,
        canvasCssWidth: raster.drawnCanvasCssWidth,
        canvasCssHeight: raster.drawnCanvasCssHeight,
        viewportWidth: width,
        viewportHeight: height,
        ...sceneDocumentNavigationCompositeTransform({
          currentPanX: context.state.viewport.panX,
          currentPanY: context.state.viewport.panY,
          drawnPanX: raster.drawnViewportPanX,
          drawnPanY: raster.drawnViewportPanY,
          currentScale: context.state.viewport.scale,
          drawnScale: raster.drawnViewportScale,
          canvasOriginX: raster.drawnCanvasOriginX,
          canvasOriginY: raster.drawnCanvasOriginY,
        }),
      });
    },
    flushFrame() {
      const frameIds = [...frames.keys()];
      flushingFrame = true;
      try {
        for (const id of frameIds) {
          const callback = frames.get(id);
          if (!callback) continue;
          frames.delete(id);
          callback();
        }
      }
      finally { flushingFrame = false; }
    },
  };
}

test('covered full-raster pan reuses retained pixels without a crop', () => {
  const h = createNavigationHarness({ panX: 40 });
  h.pan();
  assert.equal(h.coversViewport(), true);
  assert.equal(h.calls.synchronousRaster.length, 0);
  assert.equal(h.pendingFrames(), 0);
});

test('zoom-out replenishes uncovered retained pixels on the next frame', () => {
  const ratio = 0.8;
  const h = createNavigationHarness({
    scale: ratio,
    panX: 1134 / 2 * (1 - ratio),
    panY: 851 / 2 * (1 - ratio),
  });
  assert.equal(h.coversViewport(), false);
  h.zoom();
  assert.equal(h.calls.synchronousRaster.length, 0);
  assert.equal(h.pendingFrames(), 1);
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length, 1);
  assert.equal(h.coversViewport(), true);
  assert.equal(h.calls.deferredRaster[0].options.allowRasterRefresh, false);
  assert.equal(h.calls.deferredRaster[0].options.interactiveZoomRebase, true);
});

test('the actual zoom-out entry point must not bypass coverage with forceDocumentRefresh', () => {
  const h = createNavigationHarness({ panX: 280, panY: 200 });
  h.context.zoomAt(567, 425, 0.5, { deferSceneRefresh: true });
  assert.equal(h.calls.synchronousRaster.length, 0);
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length, 1);
  assert.equal(h.coversViewport(), true);
});

test('covered zoom-in restores native sampling on the next paint instead of stretching pixels until settle', () => {
  const h = createNavigationHarness({scale:1.5});
  assert.equal(h.coversViewport(),true);
  h.zoom();
  assert.equal(h.calls.synchronousRaster.length,0);
  assert.equal(h.pendingFrames(),1);
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length,1);
  assert.equal(h.raster.drawnViewportScale,1.5);
  assert.equal(h.calls.deferredRaster[0].options.reuseCurrentPageRasterForNavigation,true);
});

test('wheel coverage carries its allocation policy to the next paint and retires it on mode changes', () => {
  const h = createNavigationHarness({ scale: 1.285212 });
  h.context.updateSceneTransform({ deferSceneRefresh: true, interactiveZoom: true, interactiveWheelZoom: true });
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length, 1);
  assert.equal(h.calls.deferredRaster[0].options.interactiveWheelZoom, true);
  assert.equal(h.raster.drawnViewportScale, 1.285212, 'native sharpness is restored at the current camera');
  h.context.state.viewport.scale = 1.7;
  h.context.updateSceneTransform({ deferSceneRefresh: true, interactiveZoom: true, interactiveWheelZoom: true });
  h.context.updateSceneTransform({ deferSceneRefresh: true, interactiveZoom: true });
  h.flushFrame();
  assert.equal(h.calls.deferredRaster[1].options.interactiveWheelZoom, false, 'a following pinch owns its own allocation policy');
  assert.equal(h.context.sceneDocumentNavigationCoverageWheelZoom, false);
});

test('sub-threshold pinch packets reuse pixels and coalesce the first quality refresh', () => {
  const h = createNavigationHarness({scale:1.01});
  h.zoom();
  assert.equal(h.pendingFrames(),0);
  h.context.state.viewport.scale=1.04;
  h.zoom();
  h.context.state.viewport.scale=1.06;
  h.zoom();
  assert.equal(h.pendingFrames(),1);
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length,1);
  assert.equal(h.raster.drawnViewportScale,1.06);
});

test('a supersampled SVG crop keeps native sharpness across multiple pinch packets',()=>{
  const h=createNavigationHarness({scale:1.8});
  h.context.el.sceneDocumentCanvas.width=h.raster.drawnCanvasCssWidth*2;
  h.zoom();
  assert.equal(h.pendingFrames(),0);
  h.context.state.viewport.scale=2.06;
  h.zoom();
  assert.equal(h.pendingFrames(),1);
});

test('missing historical canvas density cannot grant unlimited quality headroom',()=>{
  const h=createNavigationHarness({scale:1.8});
  h.context.el.sceneDocumentCanvas.width=1200;
  h.raster.drawnCanvasCssWidth=0;
  h.zoom();
  assert.equal(h.pendingFrames(),1);
});

test('pan beyond overscan never enters raster work in the camera input turn', () => {
  const h = createNavigationHarness({ panX: 200 });
  h.pan();
  assert.equal(h.calls.synchronousRaster.length, 0);
  assert.equal(h.pendingFrames(), 1);
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length, 1);
  assert.equal(h.coversViewport(), true);
});

test('animation-owned navigation replenishes coverage in its current frame', () => {
  const h = createNavigationHarness({ panX: 200 });
  h.context.window.requestAnimationFrame(() => {
    h.context.updateSceneTransform({
      deferSceneRefresh: true,
      interactivePan: true,
      navigationAnimationFrame: true,
    });
  });
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length, 1);
  assert.equal(h.calls.synchronousRaster.length, 0);
  assert.equal(h.calls.requestedFrames, 1);
  assert.equal(h.pendingFrames(), 0);
  assert.equal(h.coversViewport(), true);
  assert.equal(h.calls.deferredRaster[0].options.allowRasterRefresh, false);
  assert.equal(h.calls.deferredRaster[0].options.preserveCurrentCanvasOnPendingRaster, true);
  assert.notEqual(h.calls.deferredRaster[0].options.interactiveZoomRebase, true);
});

test('animation-owned navigation cancels a queued pointer crop and draws once', () => {
  const h = createNavigationHarness({ panX: 200 });
  h.context.window.requestAnimationFrame(() => {
    h.context.state.viewport.panX = 700;
    h.context.updateSceneTransform({
      deferSceneRefresh: true,
      interactivePan: true,
      navigationAnimationFrame: true,
    });
  });
  h.pan();
  assert.equal(h.calls.synchronousRaster.length, 0);
  assert.equal(h.pendingFrames(), 2);
  h.flushFrame();
  assert.equal(h.calls.cancelledFrames, 1);
  assert.equal(h.calls.deferredRaster.length, 1);
  assert.equal(h.calls.deferredRaster[0].camera.panX, 700);
  assert.equal(h.calls.requestedFrames, 2);
  assert.equal(h.context.sceneDocumentNavigationCoverageFrame, 0);
  assert.equal(h.pendingFrames(), 0);
  assert.equal(h.coversViewport(), true);
});

test('a mixed pan/zoom burst publishes one crop from its latest camera', () => {
  const h = createNavigationHarness({ panX: 200 });
  h.pan();
  h.context.state.viewport.panX = 320;
  h.pan();
  Object.assign(h.context.state.viewport, { scale: 0.75, panX: 240, panY: 120 });
  h.zoom();
  assert.equal(h.calls.synchronousRaster.length, 0);
  assert.equal(h.calls.requestedFrames, 1);
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length, 1);
  assert.deepEqual(h.calls.deferredRaster[0].camera, { scale: 0.75, panX: 240, panY: 120 });
  assert.equal(h.coversViewport(), true);
});

test('page switching cancels its queued navigation crop', () => {
  const h = createNavigationHarness({ panX: 200 });
  h.pan();
  assert.equal(h.pendingFrames(), 1);
  h.context.cancelCanvasRenderSchedulingForPageSwitch();
  h.context.state.pageId = 'next-page';
  assert.equal(h.pendingFrames(), 0);
  assert.equal(h.calls.cancelledFrames, 1);
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length, 0);
});

test('queued coverage work rejects stale revisions without a pending replacement', () => {
  for (const mutate of [
    (h) => { h.context.sceneDocumentSnapshot.contentRevision += 1; },
    (h) => { h.context.sceneDocumentFontState.revision += 1; },
    (h) => { h.raster.assetRevision -= 1; },
  ]) {
    const h = createNavigationHarness({ panX: 200 });
    h.pan();
    assert.equal(h.pendingFrames(), 1);
    mutate(h);
    h.flushFrame();
    assert.equal(h.calls.deferredRaster.length, 0);
  }
});

test('zoom during a pending same-page raster keeps the previous complete owner covering the viewport', () => {
  const h = createNavigationHarness({ scale: 0.5, panX: 280, panY: 200 });
  h.raster.pendingMarkup = '<svg>text editor handoff</svg>';
  h.context.sceneDocumentSnapshot.contentRevision += 1;
  const previousRevision = h.raster.contentRevision;
  h.zoom();
  h.flushFrame();
  assert.equal(h.calls.deferredRaster.length, 1);
  assert.equal(h.coversViewport(), true);
  assert.equal(h.calls.deferredRaster[0].options.reuseCurrentPageRasterForNavigation, true);
  assert.equal(h.raster.contentRevision, previousRevision, 'retaining pixels must not certify the old content as current');
});

test('queued coverage work retires when its page or visible document owner changes', () => {
  for (const [transition, mutate] of [
    ['page changed before cancellation', (h) => { h.context.state.pageId = 'next-page'; }],
    ['exact tiles now own the document', (h) => { h.context.useDocumentTiles = true; }],
    ['a GPU frame now owns the document', (h) => {
      h.context.sceneDocumentGpuPresentedFrameOwnsVisual = () => true;
    }],
    ['retained canvas was retired', (h) => { h.raster.canvasReady = false; }],
  ]) {
    const h = createNavigationHarness({ panX: 200 });
    h.pan();
    assert.equal(h.pendingFrames(), 1, transition);
    mutate(h);
    h.flushFrame();
    assert.equal(h.calls.deferredRaster.length, 0, transition);
    assert.equal(h.pendingFrames(), 0, transition);
    assert.equal(h.context.sceneDocumentNavigationCoverageFrame, 0, transition);
  }
});

test('reversing a gesture into retained coverage cancels the need for a crop', () => {
  const h = createNavigationHarness({ panX: 200 });
  h.pan();
  h.context.state.viewport.panX = 0;
  h.pan();
  h.flushFrame();
  assert.equal(h.coversViewport(), true);
  assert.equal(h.calls.synchronousRaster.length, 0);
  assert.equal(h.calls.deferredRaster.length, 0);
});

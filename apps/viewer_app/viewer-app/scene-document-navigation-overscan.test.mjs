import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SCENE_DOCUMENT_INTERACTIVE_ZOOM_MAX_SCALE_DRIFT,
  SCENE_DOCUMENT_INTERACTIVE_ZOOM_OVERSCAN_MARGIN,
  SCENE_DOCUMENT_NAVIGATION_MAX_BACKING_PIXELS,
  sceneDocumentNavigationCanvasCoversViewport,
  sceneDocumentNavigationCompositeTransform,
  sceneDocumentNavigationOverscanMargin,
  sceneDocumentNavigationRasterDpr,
  sceneDocumentNavigationScaleRatioPreservesQuality,
} from './scene-document-navigation-overscan.js';

test('zoom resolution headroom stays within the bounded canvas budget on Retina screens',()=>{
  for (const dpr of [1,1.5,2,3]) {
    const width=1381,height=852,overscanMargin=96;
    const renderDpr=sceneDocumentNavigationRasterDpr({width,height,dpr,overscanMargin,supersample:true});
    const pixels=Math.round((width+192)*renderDpr)*Math.round((height+192)*renderDpr);
    assert.ok(renderDpr>=dpr && renderDpr<=dpr*2);
    assert.ok(pixels<=SCENE_DOCUMENT_NAVIGATION_MAX_BACKING_PIXELS);
    assert.equal(sceneDocumentNavigationRasterDpr({width,height,dpr,overscanMargin}),dpr);
  }
});

function transformedCanvasCovers({
  panX,
  panY = 0,
  currentScale = 1,
  drawnScale = 1,
  originX = -384,
  originY = -384,
  width = 1768,
  height = 1568,
  viewportWidth = 1000,
  viewportHeight = 800,
}) {
  const transform = sceneDocumentNavigationCompositeTransform({
    currentPanX: panX,
    currentPanY: panY,
    drawnPanX: 0,
    drawnPanY: 0,
    currentScale,
    drawnScale,
    canvasOriginX: originX,
    canvasOriginY: originY,
  });
  return sceneDocumentNavigationCanvasCoversViewport({
    canvasOriginX: originX,
    canvasOriginY: originY,
    canvasCssWidth: width,
    canvasCssHeight: height,
    viewportWidth,
    viewportHeight,
    ...transform,
  });
}

test('zero-origin composite transform preserves the legacy camera mapping', () => {
  assert.deepEqual(
    sceneDocumentNavigationCompositeTransform({
      currentPanX: 240,
      currentPanY: -45,
      drawnPanX: 100,
      drawnPanY: 25,
      currentScale: 2,
      drawnScale: 1,
    }),
    { scaleRatio: 2, translateX: 40, translateY: -95 },
  );
});

test('negative canvas origin keeps document points fixed while scaling', () => {
  const canvasOriginX = -384;
  const drawnPanX = 100;
  const currentPanX = 260;
  const drawnScale = 0.5;
  const currentScale = 1;
  const worldX = 720;
  const { translateX, scaleRatio } = sceneDocumentNavigationCompositeTransform({
    currentPanX,
    currentPanY: 0,
    drawnPanX,
    drawnPanY: 0,
    currentScale,
    drawnScale,
    canvasOriginX,
    canvasOriginY: -384,
  });
  const drawnCanvasLocalX = drawnPanX + worldX * drawnScale - canvasOriginX;
  const compositedScreenX = canvasOriginX + translateX + drawnCanvasLocalX * scaleRatio;
  assert.equal(compositedScreenX, currentPanX + worldX * currentScale);
});

test('384px overscan covers bounded pans and rejects the first uncovered pixel', () => {
  assert.equal(transformedCanvasCovers({ panX: -384 }), true);
  assert.equal(transformedCanvasCovers({ panX: 384 }), true);
  assert.equal(transformedCanvasCovers({ panX: -385 }), false);
  assert.equal(transformedCanvasCovers({ panX: 385 }), false);
});

test('zoom-out coverage fails closed when retained pixels cannot fill the viewport', () => {
  assert.equal(transformedCanvasCovers({ panX: 0, currentScale: 0.5 }), false);
  assert.equal(transformedCanvasCovers({ panX: 0, currentScale: 2 }), true);
});

test('Retina overscan stays within the backing-pixel budget', () => {
  const width = 1512;
  const height = 982;
  const dpr = 2;
  const margin = sceneDocumentNavigationOverscanMargin({ width, height, dpr });
  const backingPixels = (width + margin * 2) * (height + margin * 2) * dpr * dpr;
  assert.ok(margin >= 0 && margin <= 384);
  assert.ok(backingPixels <= SCENE_DOCUMENT_NAVIGATION_MAX_BACKING_PIXELS);
});

test('small DPR-one viewports retain the full navigation margin', () => {
  assert.equal(sceneDocumentNavigationOverscanMargin({ width: 1134, height: 851, dpr: 1 }), 384);
});

test('interactive zoom rebases before compositor scaling visibly softens the raster', () => {
  const drift = SCENE_DOCUMENT_INTERACTIVE_ZOOM_MAX_SCALE_DRIFT;
  assert.equal(sceneDocumentNavigationScaleRatioPreservesQuality(1), true);
  assert.equal(sceneDocumentNavigationScaleRatioPreservesQuality(1 + drift), true);
  assert.equal(sceneDocumentNavigationScaleRatioPreservesQuality(1 / (1 + drift)), true);
  assert.equal(sceneDocumentNavigationScaleRatioPreservesQuality(1 + drift + 0.0001), false);
  assert.equal(sceneDocumentNavigationScaleRatioPreservesQuality(1 / (1 + drift + 0.0001)), false);
});

test('interactive zoom rebase uses a smaller bounded overscan surface', () => {
  const normalMargin = sceneDocumentNavigationOverscanMargin({
    width: 1512,
    height: 982,
    dpr: 2,
  });
  const zoomMargin = sceneDocumentNavigationOverscanMargin({
    width: 1512,
    height: 982,
    dpr: 2,
    desiredMargin: SCENE_DOCUMENT_INTERACTIVE_ZOOM_OVERSCAN_MARGIN,
  });
  assert.ok(zoomMargin <= SCENE_DOCUMENT_INTERACTIVE_ZOOM_OVERSCAN_MARGIN);
  assert.ok(zoomMargin < normalMargin);
});

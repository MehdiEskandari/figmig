import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {
  SCENE_DOCUMENT_INTERACTIVE_ZOOM_OVERSCAN_MARGIN,
  sceneDocumentNavigationOverscanMargin,
  sceneDocumentNavigationRasterDpr,
} from './scene-document-navigation-overscan.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const start = source.indexOf('const zoomingIntoRaster =');
const end = source.indexOf('const canvasOriginX = -overscanMargin;', start);
assert.ok(start >= 0 && end > start);

function allocation(scale, deviceDpr = 1, interactiveZoomRebase = true, interactiveWheelZoom = false) {
  const image = {};
  return vm.runInNewContext(`${source.slice(start, end)}; ({ dpr, overscanMargin });`, {
    width: 1381, height: 852, deviceDpr,
    options: { interactiveZoomRebase, interactiveWheelZoom },
    state: { viewport: { scale } },
    sceneDocumentRasterState: { drawnViewportScale: 1, image },
    hasRasterImage: true, rasterImage: image,
    SCENE_DOCUMENT_INTERACTIVE_ZOOM_OVERSCAN_MARGIN,
    sceneDocumentNavigationOverscanMargin,
    sceneDocumentNavigationRasterDpr,
  });
}

test('zoom-out keeps native detail without allocating four times the backing pixels', () => {
  for (const nativeDpr of [1, 1.5, 2]) {
    const result = allocation(.9, nativeDpr);
    assert.equal(result.dpr, nativeDpr);
    assert.equal(result.overscanMargin, 384);
  }
});

test('zoom-in keeps resolution headroom while same-scale and settled draws stay native', () => {
  const zoomIn = allocation(1.1);
  assert.equal(zoomIn.dpr, 2);
  assert.equal(zoomIn.overscanMargin, 96);
  assert.equal(allocation(1).dpr, 1);
  assert.equal(allocation(1.1, 1, false).dpr, 1);
});

test('discrete wheel steps redraw at native resolution without a fourfold speculative allocation', () => {
  for (const nativeDpr of [1, 1.5, 2]) {
    const result = allocation(1.285212, nativeDpr, true, true);
    assert.equal(result.dpr, nativeDpr, 'a large wheel step must not request twice the native density');
    assert.equal(result.overscanMargin, 96);
  }
  assert.equal(allocation(1.285212).dpr, 2, 'continuous pinch keeps its existing resolution headroom');
});

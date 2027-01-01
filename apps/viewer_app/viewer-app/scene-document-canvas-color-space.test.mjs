import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  SCENE_DOCUMENT_CANVAS_COLOR_SPACE,
  sceneDocumentCanvas2dContext,
} from './scene-document-canvas-color-space.js';

test('document raster contexts request Display P3 before the first canvas context is created', () => {
  const calls = [];
  const context = {
    getContextAttributes() {
      return { colorSpace: 'display-p3' };
    },
  };
  const canvas = {
    dataset: {},
    getContext(type, options) {
      calls.push([type, options]);
      return context;
    },
  };

  assert.equal(sceneDocumentCanvas2dContext(canvas, { alpha: true }), context);
  assert.equal(sceneDocumentCanvas2dContext(canvas), context);
  assert.equal(SCENE_DOCUMENT_CANVAS_COLOR_SPACE, 'display-p3');
  assert.equal(canvas.dataset.figmigRequestedColorSpace, 'display-p3');
  assert.equal(canvas.dataset.figmigActualColorSpace, 'display-p3');
  assert.deepEqual(calls, [['2d', { alpha: true, colorSpace: 'display-p3' }]]);
});

test('document raster contexts fall back without losing caller options', () => {
  const calls = [];
  const fallbackContext = { colorSpace: 'srgb' };
  const canvas = {
    getContext(type, options) {
      calls.push([type, options]);
      if (calls.length === 1) {
        return null;
      }
      return fallbackContext;
    },
  };

  assert.equal(sceneDocumentCanvas2dContext(canvas, { willReadFrequently: true }), fallbackContext);
  assert.deepEqual(calls, [
    ['2d', { willReadFrequently: true, colorSpace: 'display-p3' }],
    ['2d', { willReadFrequently: true }],
  ]);
});

test('document raster contexts tolerate browsers that throw for wide-gamut options', () => {
  const fallbackContext = { colorSpace: 'srgb' };
  let callCount = 0;
  const canvas = {
    getContext() {
      callCount += 1;
      if (callCount === 1) {
        throw new TypeError('unsupported colorSpace');
      }
      return fallbackContext;
    },
  };

  assert.equal(sceneDocumentCanvas2dContext(canvas), fallbackContext);
  assert.equal(sceneDocumentCanvas2dContext(null), null);
});

const viewerSource = fs.readFileSync(
  fileURLToPath(new URL('../viewer-app.js', import.meta.url)),
  'utf8',
);

function sourceBetween(startNeedle, endNeedle) {
  const start = viewerSource.indexOf(startNeedle);
  const end = viewerSource.indexOf(endNeedle, start + startNeedle.length);
  assert.ok(start >= 0, `missing start marker: ${startNeedle}`);
  assert.ok(end > start, `missing end marker: ${endNeedle}`);
  return viewerSource.slice(start, end);
}

test('every document raster publication path uses the shared wide-gamut context owner', () => {
  const expectedOwners = [
    ['function capturePageSwitchLoadingSnapshot()', 'function clearPageSwitchLoadingSnapshot()'],
    ['function sceneDocumentCloneCanvasPixels(sourceCanvas, targetCanvas)', 'function setSceneDocumentCanvasLayout('],
    ['function clearSceneDocumentLayer(', 'function clearInteractiveSceneRefresh()'],
    ['function drawSceneDocumentTilesLayer(options = {})', 'function drawSceneDocumentLayer(options = {})'],
    ['function drawSceneDocumentLayer(options = {})', 'function activeImageAdjustmentCanvasPaintEntry('],
    ['function redrawImageAdjustmentDirectPreview(', 'function redrawImageAdjustmentDirtyRegion()'],
    ['function redrawImageAdjustmentDirtyRegion()', 'function prewarmImageAdjustmentLivePreview()'],
  ];
  for (const [start, end] of expectedOwners) {
    assert.match(sourceBetween(start, end), /sceneDocumentCanvas2dContext\(/, start);
  }
});

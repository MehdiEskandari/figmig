import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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

test('a complete matching page raster paints directly into the visible canvas', () => {
  const source = sourceBetween(
    'function drawSceneDocumentLayer(options = {})',
    'function activeImageAdjustmentCanvasPaintEntry(options = {})',
  );

  assert.match(
    source,
    /const hasRasterImage = !!\([\s\S]*?sceneDocumentRasterState\.image &&[\s\S]*?sceneDocumentRasterState\.pageId === sceneDocumentSnapshot\.pageId &&[\s\S]*?sceneDocumentRasterState\.markup &&[\s\S]*?rasterMarkupMatchesSnapshot[\s\S]*?\);/,
  );
  assert.match(
    source,
    /const paintCanvas = hasRasterImage\s*\? canvas\s*:\s*\(sceneDocumentPaintBufferForCanvas\(canvas\) \|\| canvas\);/,
  );
  assert.ok(
    source.indexOf('const hasRasterImage = !!(') < source.indexOf('const paintCanvas = hasRasterImage'),
  );
});

test('identity publication avoids copying a directly painted raster canvas', () => {
  const source = sourceBetween(
    'function sceneDocumentCloneCanvasPixels(sourceCanvas, targetCanvas)',
    'function clearSceneDocumentNodeImageCache()',
  );

  assert.match(source, /if \(sourceCanvas === targetCanvas\) \{\s*return true;\s*\}/);
  assert.ok(
    source.indexOf('if (sourceCanvas === targetCanvas)') < source.indexOf('sceneDocumentCanvas2dContext(targetCanvas)'),
  );
});

test('tile and incomplete fallback composition retain the detached paint buffer', () => {
  const tileSource = sourceBetween(
    'function drawSceneDocumentTilesLayer(options = {})',
    'function drawSceneDocumentLayer(options = {})',
  );

  assert.match(tileSource, /const paintCanvas = sceneDocumentPaintBufferForCanvas\(canvas\) \|\| canvas;/);
  assert.match(tileSource, /sceneDocumentCloneCanvasPixels\(paintCanvas, canvas\)/);
});

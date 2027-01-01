import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const viewerSource = fs.readFileSync(
  fileURLToPath(new URL('../viewer-app.js', import.meta.url)),
  'utf8',
);

test('fillless containers apply visible shadows to their contiguous descendant composite', () => {
  assert.match(
    viewerSource,
    /function sceneDocumentCompositeShadowScopeRanges\(documentNodes = \[\], bounds = null\)[\s\S]*?!visibleShadowEffects\(node\)\.length[\s\S]*?visibleRenderablePaints\(node\.fills \|\| \[\]\)\.length[\s\S]*?memberIndices\.length < 2[\s\S]*?sceneDocumentFilterMarkup\([\s\S]*?data-composite-shadow-scope-id=/,
  );
});

test('composite shadow scope closes before the surrounding opacity scope', () => {
  assert.match(
    viewerSource,
    /openingMarkup\}\$\{openingCompositeShadowMarkup\}\$\{nodeMarkup\}\$\{closingCompositeShadowMarkup\}\$\{closingMarkup/,
  );
});

test('active SVG filter applies foreground blur to the source while preserving shadow merge order', () => {
  const start = viewerSource.indexOf('function sceneDocumentFilterMarkup(node, scopeId, renderBounds)');
  const end = viewerSource.indexOf('function imagePreserveAspectRatio', start);
  const source = viewerSource.slice(start, end);

  assert.ok(start >= 0 && end > start);
  assert.match(source, /const layerBlurEffects = visibleLayerBlurEffects\(node\)/);
  assert.match(source, /feGaussianBlur in="\$\{sourceGraphic\}" stdDeviation="\$\{roundMetric\(blurRadius \* 0\.5\)\}"/);
  assert.match(source, /shadowEffects\.forEach[\s\S]*?mergeNodes\.unshift/);
  assert.match(source, /<feMergeNode in="\$\{sourceGraphic\}"/);
});

test('painted and vector bounds include layer blur without changing background blur ownership', () => {
  assert.match(
    viewerSource,
    /function vectorRenderableLocalBounds[\s\S]*?combinedOutsets\(strokeOutsets, shadowEffectOutsets\(node\), layerBlurEffectOutsets\(node\)\)/,
  );
  assert.match(
    viewerSource,
    /function paintedBoxRenderableLocalBounds[\s\S]*?combinedOutsets\(strokeOutsets, shadowEffectOutsets\(node\), layerBlurEffectOutsets\(node\)\)/,
  );
  assert.match(
    viewerSource,
    /sceneDocumentBackgroundBlurMarkup\(node, shapeKind, width, height, cornerGeometry\)[\s\S]*?body\.push\(backgroundBlurMarkup\)/,
  );
});

test('vector-backed translucent surfaces paint a path-clipped backdrop before their vector fill', () => {
  const start = viewerSource.indexOf('function renderVectorSvgNode(node, sceneBounds)');
  const end = viewerSource.indexOf('function sceneTextInitialNode(node)', start);
  const source = viewerSource.slice(start, end);

  assert.ok(start >= 0 && end > start);
  assert.match(
    source,
    /sceneDocumentBackgroundBlurMarkup\([\s\S]*?node,[\s\S]*?'rect',[\s\S]*?viewWidth,[\s\S]*?viewHeight,[\s\S]*?figmaCornerRadiiValues\(node\)/,
  );
  assert.match(source, /vectorBackdropClipMarkup[\s\S]*?<clipPath id=/);
  assert.match(source, /const bodyMarkup = `\$\{vectorBackdropMarkup\}\$\{paintedBodyMarkup\}`/);
  assert.ok(
    source.indexOf('const bodyMarkup = `${vectorBackdropMarkup}${paintedBodyMarkup}`')
      < source.indexOf('<g${filterMarkup.filterAttr}>${clippedBodyMarkup}</g>'),
  );
});

test('affine painted-box carriers keep expanded effect bounds in local space', () => {
  const start = viewerSource.indexOf('function renderPaintedBoxSvgNode(node, sceneBounds, options = {})');
  const end = viewerSource.indexOf('function renderVectorSvgNode(node, sceneBounds)', start);
  const source = viewerSource.slice(start, end);

  assert.ok(start >= 0 && end > start);
  assert.match(
    source,
    /const renderX = matrixTransformAttr\s*\? roundMetric\(renderBounds\.x \|\| 0\)/,
  );
  assert.match(
    source,
    /const renderY = matrixTransformAttr\s*\? roundMetric\(renderBounds\.y \|\| 0\)/,
  );
  assert.doesNotMatch(source, /const render[XY] = matrixTransformAttr\s*\? 0/);
});

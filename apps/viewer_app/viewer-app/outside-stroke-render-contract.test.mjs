import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('decoded OUTSIDE vector strokes subtract their already-expanded interior half', () => {
  const renderSource = sourceBetween(
    'function renderVectorSvgNode(',
    'function sceneDocumentWrappedTextLines(',
  );

  assert.match(
    renderSource,
    /decodedOutsideStrokeNeedsInteriorMask\(node, strokeVectorPaths\)/,
  );
  assert.match(renderSource, /-outside-stroke-mask/);
  assert.match(
    renderSource,
    /<g mask="url\(#\$\{outsideStrokeMaskId\}\)">\$\{strokeBundle\.bodyMarkup\}<\/g>/,
  );
  assert.match(renderSource, /fill="black" fill-rule=/);
  assert.match(
    renderSource,
    /outsideStrokeCanPaintBeneathFill[\s\S]*\?\s*`\$\{strokeBundle\.bodyMarkup\}\$\{fillBundle\.bodyMarkup\}`/,
  );
});

test('interactive previews preserve the same decoded OUTSIDE stroke subtraction', () => {
  const overlaySource = sourceBetween(
    'function renderVectorOverlayNode(',
    'function documentDomTextOverlayLetterSpacingCss(',
  );

  assert.match(
    overlaySource,
    /decodedOutsideStrokeNeedsInteriorMask\(node, strokeVectorPaths\)/,
  );
  assert.match(overlaySource, /-outside-stroke-mask/);
  assert.match(
    overlaySource,
    /outsideStrokeCanPaintBeneathFill[\s\S]*\?\s*`\$\{strokeBundle\.bodyMarkup\}\$\{fillBundle\.bodyMarkup\}`/,
  );
  assert.match(overlaySource, /\$\{fillBundle\.bodyMarkup\}\$\{maskedStrokeBodyMarkup\}/);
});

test('native GPU promotion rejects vectors that require interior stroke subtraction', () => {
  const gpuSource = sourceBetween(
    'function vectorTrianglePrimitives(',
    'function buildSceneDocumentNodeImageSnapshot(',
  );

  assert.match(
    gpuSource,
    /decodedOutsideStrokeNeedsInteriorMask\(node, strokePaths\)/,
  );
  assert.match(gpuSource, /return reject\('outside-stroke-mask'\)/);
});

test('painted boxes subtract the interior half of decoded OUTSIDE stroke contours', () => {
  const renderSource = sourceBetween(
    'function sceneDocumentStrokeShapeMarkup(',
    'function renderVectorSvgNode(',
  );

  assert.match(
    renderSource,
    /!decodedOutsideStrokeNeedsInteriorMask\(node, outlinedStroke\.vectorPaths\)/,
  );
  assert.match(
    renderSource,
    /!strokeVectorPathsAreInflated\(node, outlinedStroke\.vectorPaths\)/,
  );
  assert.match(
    renderSource,
    /decodedOutsideStrokeNeedsInteriorMask\(node, strokeVectorPaths\)/,
  );
  assert.match(renderSource, /const outsideStrokeMaskId = `\$\{scopeId\}-outside-stroke-mask`/);
  assert.match(
    renderSource,
    /<g mask="url\(#\$\{outsideStrokeMaskId\}\)">\$\{strokeBundle\.bodyMarkup\}<\/g>/,
  );
  assert.match(renderSource, /fill="black" fill-rule=/);
});

test('materialized instance roots keep their own clip off root paint and inset descendants afterward', () => {
  const materializeSource = sourceBetween(
    'function materializeSymbolTree(',
    'const prototypePlaybackScrollOffsets = new Map();',
  );

  assert.match(
    materializeSource,
    /const rootClipRects = inheritedClipRectsForNode\(targetNode\);/,
  );
  assert.doesNotMatch(materializeSource, /const targetClipRect =/);
  assert.match(
    materializeSource,
    /const ownClipRect = nodeClipsChildren\(clone\) \? childClipRectFromNode\(clone\) : null;[\s\S]*nextClipRects\.push\(ownClipRect\)/,
  );
});

test('hidden-fill instance roots synthesize zero-blur subtree shadows before their regular paint', () => {
  const renderSource = sourceBetween(
    'function renderPaintedBoxSvgNode(',
    'function renderVectorSvgNode(',
  );

  assert.match(
    renderSource,
    /node\.virtualSymbolRoot[\s\S]*!visibleRenderablePaints\(node\.fills \|\| \[\]\)\.length/,
  );
  assert.match(
    renderSource,
    /effect\.type === 'DROP_SHADOW'[\s\S]*effect\.radius[\s\S]*effect\.spread/,
  );
  assert.match(
    renderSource,
    /effects: \(node\.effects \|\| \[\]\)\.filter\(\(effect\) => \([\s\S]*!compositeHardShadowEffects\.includes\(effect\)/,
  );
  assert.match(
    renderSource,
    /\$\{compositeHardShadowMarkup\}[\s\S]*<g\$\{filterMarkup\.filterAttr\}/,
  );
});

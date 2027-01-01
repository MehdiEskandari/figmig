import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');

function sourceBetween(startToken, endToken) {
  const start = viewerSource.indexOf(startToken);
  const end = viewerSource.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0, `missing start token: ${startToken}`);
  assert.ok(end > start, `missing end token: ${endToken}`);
  return viewerSource.slice(start, end);
}

function opacityRanges(nodes, external = []) {
  const start = viewerSource.indexOf('    function sceneDocumentOpacityScopeRanges(');
  const end = viewerSource.indexOf('\n    function ', start + 10);
  const context = { nodeById: new Map(external.map(n => [n.id, n])), utils: {
    clampUnitOpacity: (value, fallback) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback,
  } };
  vm.createContext(context);
  vm.runInContext(viewerSource.slice(start, end), context);
  return JSON.parse(JSON.stringify(context.sceneDocumentOpacityScopeRanges(nodes)));
}

test('nested opacity applies once to each contiguous flattened branch', () => {
  assert.deepEqual(opacityRanges([
    { id: 'root', opacity: 0.5 },
    { sourceNode: { id: 'nested', parentId: 'root', opacity: 0.25 } },
    { id: 'leaf', parentId: 'nested', opacity: 0.5 },
    { id: 'sibling', parentId: 'root' },
    { id: 'effective', opacity: 0.5, instanceEffectiveOpacity: 0.4 },
    { id: 'instance-child', parentId: 'effective' },
  ]), [
    { id: 'root', opacity: 0.5, start: 0, end: 3 },
    { id: 'nested', opacity: 0.25, start: 1, end: 2 },
  ]);
});

test('noncontiguous siblings reject an opacity scope; empty entries and external ancestors retain original indices', () => {
  assert.deepEqual(opacityRanges([
    { id: 'root', opacity: 0.5 }, { id: 'unrelated' }, { id: 'child', parentId: 'root' },
  ]), []);
  assert.deepEqual(opacityRanges([
    { id: 'root', opacity: 0.5 }, null, { id: 'child', parentId: 'external' },
  ], [{ id: 'external', parentId: 'root' }]), [{ id: 'root', opacity: 0.5, start: 0, end: 2 }]);
});

test('wide opacity branches avoid argument-stack overflow and deeply repeated membership', () => {
  const nodes = [{ id: 'root', opacity: 0.5 }];
  for (let i = 0; i < 150000; i++) nodes.push({ id: `child-${i}`, parentId: 'root' });
  assert.deepEqual(opacityRanges(nodes), [{ id: 'root', opacity: 0.5, start: 0, end: 150000 }]);
});

test('many independent scopes retain their exact paint ranges', () => {
  const nodes = [], expected = [];
  for (let i = 0; i < 4000; i++) {
    nodes.push({ id: `group-${i}`, opacity: 0.5 }, { id: `child-${i}`, parentId: `group-${i}` });
    expected.push({ id: `group-${i}`, opacity: 0.5, start: i * 2, end: i * 2 + 1 });
  }
  assert.deepEqual(opacityRanges(nodes), expected);
});

test('subtree opacity is painted once around the flattened branch', () => {
  const source = sourceBetween(
    'function prepareSceneDocumentMarkupScopeContext(',
    'function renderSceneDocumentTileNodeMarkup(',
  );

  assert.match(source, /const opacityScopes = sceneDocumentOpacityScopeRanges\(documentNodes\)/);
  assert.match(source, /sceneDocumentOpacityNormalizedNode\(sceneNode, sourceNode\)/);
  assert.match(
    source,
    /<g data-opacity-scope-id="\$\{escapeHtml\(scope\.id\)\}" opacity="\$\{roundMetric\(scope\.opacity\)\}">/,
  );
  assert.match(
    source,
    /return `\$\{openingMarkup\}[\s\S]*?\$\{nodeMarkup\}[\s\S]*?\$\{closingMarkup\}`/,
  );
});

test('canvas blend stacks composite before low node opacity', () => {
  const fillStackSource = sourceBetween(
    'function drawSceneDocumentCanvasFillStack(',
    'function sceneDocumentCanvasPaintNeedsIsolatedOpacity(',
  );
  const isolationSource = sourceBetween(
    'function sceneDocumentCanvasPaintNeedsIsolatedOpacity(',
    'function drawSceneDocumentCanvasPaintEntry(',
  );
  const entrySource = sourceBetween(
    'function drawSceneDocumentCanvasPaintEntry(',
    'function maskPaintHasPositiveAlpha(',
  );

  assert.match(fillStackSource, /ctx\.globalAlpha = opacity \* paintOpacity/);
  assert.match(fillStackSource, /canvasCompositeOperationForPaint\(paint\)/);
  assert.match(isolationSource, /nodeOpacity < 0\.999/);
  assert.match(isolationSource, /fills\.length > 1/);
  assert.match(isolationSource, /normalizedPaintBlendMode\(paint\) !== 'NORMAL'/);
  assert.match(entrySource, /paintCanvas = document\.createElement\('canvas'\)/);
  assert.match(entrySource, /drawSceneDocumentCanvasFillStack\(paintCtx, entry, 1, options\)/);
  assert.match(entrySource, /ctx\.globalAlpha = nodeOpacity/);
  assert.match(entrySource, /ctx\.drawImage\(paintCanvas, 0, 0, entry\.width, entry\.height\)/);
});

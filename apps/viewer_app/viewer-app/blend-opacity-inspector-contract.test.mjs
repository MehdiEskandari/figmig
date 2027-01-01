import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createAppearanceTestPresentation, renderAppearanceSnapshot } from '../inspector/inspector-appearance-react-test-support.mjs';
import { createInstalledAppearanceHarness } from './inspector-appearance-native-test-support.mjs';
import { createInspectorAppearanceNativeCommands } from './inspector-appearance-native-commands.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');

function sourceBetween(startToken, endToken) {
  const start = viewerSource.indexOf(startToken);
  const end = viewerSource.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0, `missing start token: ${startToken}`);
  assert.ok(end > start, `missing end token: ${endToken}`);
  return viewerSource.slice(start, end);
}

const blendModeGroups = [['NORMAL', 'PASS_THROUGH', 'OVERLAY', 'SOFT_LIGHT']];
function appearanceMarkup(node) {
  return renderAppearanceSnapshot(createAppearanceTestPresentation().read({ active: true, editable: true, node }));
}

const iosOuterRing = {
  id: '1324:17995',
  pageId: '1002:6666',
  name: 'Outer Ring',
  type: 'ELLIPSE',
  opacity: 0.2,
  fills: [
    { type: 'SOLID', opacity: 1, blendMode: 'OVERLAY' },
    { type: 'SOLID', opacity: 0.35, blendMode: 'SOFT_LIGHT' },
    { type: 'GRADIENT_LINEAR', opacity: 0.35, blendMode: 'OVERLAY' },
  ],
};

test('iOS 1324:17995 keeps node opacity separate from paint opacity and blend modes', () => {
  assert.equal(iosOuterRing.opacity, 0.2);
  assert.deepEqual(iosOuterRing.fills.map((paint) => paint.opacity), [1, 0.35, 0.35]);
  assert.deepEqual(iosOuterRing.fills.map((paint) => paint.blendMode), ['OVERLAY', 'SOFT_LIGHT', 'OVERLAY']);
  assert.equal(iosOuterRing.blendMode, undefined);

  const nodeAppearance = appearanceMarkup(iosOuterRing);
  assert.match(nodeAppearance, /aria-label="Opacity"[^>]*value="20%"/);
  assert.doesNotMatch(nodeAppearance, /design-appearance-blend-field-value">Overlay</);

  const nodeBlendAppearance = appearanceMarkup({
    id: '1160:8962',
    pageId: '1002:6666',
    name: '✏️ Date',
    type: 'TEXT',
    opacity: 1,
    blendMode: 'OVERLAY',
    fills: iosOuterRing.fills,
  });
  assert.match(nodeBlendAppearance, /design-appearance-blend-field-value">Overlay</);
});

test('node and paint blend mutations have separate owners', () => {
  const paintBlendSource = sourceBetween(
    'function setPaintCollectionBlendMode(',
    'function colorContrastRatio(',
  );
  const commands = createInspectorAppearanceNativeCommands({ blendModes: blendModeGroups.flat() });
  const set = commands.record({ kind: 'blend-set', value: 'OVERLAY' });
  const changed = set.mutate(iosOuterRing);
  assert.deepEqual(changed, { ...iosOuterRing, blendMode: 'OVERLAY', blendModeApplied: true });
  assert.equal(changed.fills, iosOuterRing.fills);
  assert.equal(set.options.historyLabel, 'blend mode');
  assert.equal(set.options.historyDomain, 'inspector-appearance');
  const remove = commands.record({ kind: 'blend-remove' });
  assert.deepEqual(remove.mutate(changed), iosOuterRing);
  assert.equal(remove.options.historyLabel, 'remove blend mode');
  assert.match(paintBlendSource, /updatePaintCollection\(collection, index, \(paint\) => \(\{\s*\.\.\.paint,\s*blendMode:/s);

});

test('same-frame node opacity preview renders intrinsic pixels and applies opacity once', () => {
  const ownershipSource = sourceBetween(
    'function inspectorAppearanceOpacityPreviewOwnsNode(',
    'function renderNativeToolGeometryPreviewEraser(',
  );
  const rasterSource = sourceBetween(
    'function renderInteractiveInspectorRasterPreview(',
    'function canvasPreviewMarkupFromElement(',
  );
  const canvasSource = sourceBetween(
    'function renderInteractiveInspectorCanvasPreview(',
    'function renderInteractiveInspectorPreviewLayer(',
  );
  const h = createInstalledAppearanceHarness();
  const op = h.operation(), token = h.owner.begin('opacity', 'input', op);
  assert.ok(token);
  assert.equal(h.owner.preview(token, { kind: 'value', value: 20 }, op), true);
  const applySource = sourceBetween(
    'function updateInteractiveInspectorPreviewOpacity(',
    'function updateInspectorPreviewChrome(',
  );

  assert.match(ownershipSource, /appearanceProperty === 'opacity'/);
  assert.match(ownershipSource, /opacity: 1/);
  assert.match(ownershipSource, /sourceNode: intrinsicSourceNode/);
  assert.match(rasterSource, /if \(inspectorAppearanceOpacityPreviewOwnsNode\(selected\)\) \{\s*return '';\s*\}/s);
  assert.match(canvasSource, /if \(inspectorAppearanceOpacityPreviewOwnsNode\(selected\)\) \{\s*return null;\s*\}/s);
  assert.equal(h.state.inspectorMutationPreview.appearanceProperty, 'opacity');
  assert.deepEqual(h.events.filter(event => event[0] === 'opacity-cache'), [['opacity-cache', 'shape']]);
  assert.equal(h.events.filter(event => event[0] === 'opacity-render').length, 1);
  assert.deepEqual(h.events.filter(event => event[0] === 'opacity-preview'), [['opacity-preview', 0.2]]);
  assert.equal(h.owner.finish(token, 'commit', op), true);
  assert.match(applySource, /node\.style\.opacity = String\(clampedOpacity\)/);
});

test('canvas render keeps paint compositing inside the stack before node opacity', () => {
  const fillStackSource = sourceBetween(
    'function drawSceneDocumentCanvasFillStack(',
    'function sceneDocumentCanvasPaintNeedsIsolatedOpacity(',
  );
  const entrySource = sourceBetween(
    'function drawSceneDocumentCanvasPaintEntry(',
    'function maskPaintHasPositiveAlpha(',
  );

  assert.match(fillStackSource, /ctx\.globalAlpha = opacity \* paintOpacity/);
  assert.match(fillStackSource, /canvasCompositeOperationForPaint\(paint\)/);
  assert.match(entrySource, /drawSceneDocumentCanvasFillStack\(paintCtx, entry, 1, options\)/);
  assert.match(entrySource, /ctx\.globalAlpha = nodeOpacity/);
  assert.match(entrySource, /ctx\.drawImage\(paintCanvas, 0, 0, entry\.width, entry\.height\)/);
});

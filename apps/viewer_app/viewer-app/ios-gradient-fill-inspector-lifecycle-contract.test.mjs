import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(currentDir, '..', 'viewer-app.js'), 'utf8');
const fixtureManifest = JSON.parse(fs.readFileSync(
  path.join(
    currentDir,
    '..',
    '..',
    'converter_app',
    'jobs',
    'f5c80a10fdcd499e89d2ffc532415f60',
    'manifest.json',
  ),
  'utf8',
));

function sourceBetween(startToken, endToken, source = viewerSource) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0, `missing start token: ${startToken}`);
  assert.ok(end > start, `missing end token: ${endToken}`);
  return source.slice(start, end);
}

test('iOS Spectrum locks the exact seven-stop linear gradient fixture', () => {
  const page = fixtureManifest.pages.find((entry) => entry.id === '5:54');
  const node = fixtureManifest.nodes.find((entry) => entry.id === '105:3016');
  const paint = node?.fills?.[0];

  assert.equal(page?.name, '🧱 Components');
  assert.deepEqual(
    { id: node?.id, name: node?.name, type: node?.type, pageId: node?.pageId },
    { id: '105:3016', name: 'Spectrum', type: 'FRAME', pageId: '5:54' },
  );
  assert.deepEqual({ width: node?.width, height: node?.height }, { width: 361, height: 286 });
  assert.equal(paint?.type, 'GRADIENT_LINEAR');
  assert.equal(paint?.opacity, 1);
  assert.deepEqual(
    paint?.stops?.map((stop) => [stop.position, stop.color]),
    [
      [0, 'rgba(255, 21, 0, 1)'],
      [0.19, 'rgba(255, 255, 0, 0.56)'],
      [0.37, 'rgba(0, 255, 0, 1)'],
      [0.51, 'rgba(100, 255, 255, 1)'],
      [0.69, 'rgba(0, 0, 255, 1)'],
      [0.84, 'rgba(255, 0, 255, 1)'],
      [1, 'rgba(255, 0, 0, 1)'],
    ],
  );
  assert.deepEqual(
    paint?.transform,
    { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1.001458 },
  );
});

test('main color picker is a programmatically focusable dialog', () => {
  const markupSource = sourceBetween(
    'function designFillColorPickerMarkup(',
    'function styleVariableCreateDialogMarkup(',
  );

  assert.match(
    markupSource,
    /role="dialog" aria-label="Color picker" tabindex="-1" data-color-picker-popover=/,
  );
  assert.match(markupSource, /role="listbox" aria-label="Paint type"/);
  assert.match(markupSource, /data-color-picker-gradient-stop-row=/);
  assert.match(markupSource, /aria-label="Gradient stop position"/);
  assert.match(markupSource, /aria-label="Delete gradient stop"/);
});

test('opening a Fill editor moves focus into its exact main dialog', () => {
  const focusSource = sourceBetween(
    'function activeColorEditorTrigger(',
    'function setActiveColorEditor(',
  );
  const openSource = sourceBetween(
    'function setActiveColorEditor(',
    'function setActiveLayoutGuideColorEditor(',
  );

  assert.match(focusSource, /data-design-paint-editor-open="true"/);
  assert.match(focusSource, /candidate\.dataset\.colorPickerPopover === menuId/);
  assert.match(focusSource, /candidate\.dataset\.colorPickerGradientStopPopover \|\| ''/);
  assert.match(focusSource, /picker\?\.focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(openSource, /if \(willOpen\) \{\s*focusActiveColorEditorDialog\(next\);/);
  assert.match(openSource, /restoreActiveColorEditorTrigger\(current\)/);
});

test('unhandled Escape closes the main picker and restores its paint trigger', () => {
  const closeSource = sourceBetween(
    'function closeActiveColorEditor(',
    'function setActiveColorEditor(',
  );
  const escapeSource = sourceBetween(
    "if (event.key === 'Escape' && state.activeColorEditor && !event.defaultPrevented)",
    'const activePositionConstraintMenuId',
  );
  const clickCloseSource = sourceBetween(
    "const closeButton = event.target.closest('[data-design-color-picker-close]');",
    "const variablePickerClose = event.target.closest('[data-design-variable-picker-close]');",
  );

  assert.match(closeSource, /const closingEditor = state\.activeColorEditor/);
  assert.match(closeSource, /state\.activeColorEditor = null/);
  assert.match(closeSource, /endPaintMutationPreview\(\)/);
  assert.match(closeSource, /setAttribute\('aria-expanded', 'false'\)/);
  assert.match(closeSource, /restoreActiveColorEditorTrigger\(closingEditor\)/);
  assert.match(escapeSource, /event\.target\.closest\?\.\('\[data-color-picker-popover\]'\)/);
  assert.match(escapeSource, /!colorPicker\.hasAttribute\('data-color-picker-gradient-stop-popover'\)/);
  assert.match(escapeSource, /event\.stopImmediatePropagation\(\)/);
  assert.match(escapeSource, /closeActiveColorEditor\(\{ restoreFocus: true \}\)/);
  assert.match(clickCloseSource, /closeActiveColorEditor\(\{ restoreFocus: !closingPaintStylePicker \}\)/);
});

test('gradient stop edits keep same-frame preview and durable lifecycle ingress', () => {
  const stopSource = sourceBetween(
    'function updatePaintGradientStop(',
    'function assetPreviewUrlForPaint(',
  );
  const paintSource = sourceBetween(
    'function updatePaintCollection(',
    'function updateImageAdjustmentPreviewPaint(',
  );
  const historySource = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(',
    'function restoreLocalHistorySnapshot(',
  );
  const reloadSource = sourceBetween(
    'function applyPersistedDocumentState(',
    'function applyPersistedPageState(',
  );
  const realtimeSource = sourceBetween(
    'function applyRealtimeNodeEntry(',
    'function handleRealtimeMutationsAcknowledged(',
  );

  assert.match(stopSource, /updatePaintCollection\(collection, index/);
  assert.match(stopSource, /colorPickerCommitOptionsForCollection\(collection, options\)/);
  assert.match(stopSource, /refreshGradientChromeForPicker\(\)/);
  assert.match(stopSource, /syncVisibleGradientStopDom\(collection, index, stopIndex\)/);
  assert.match(stopSource, /function addGradientStop\(/);
  assert.match(stopSource, /function removeGradientStop\(/);
  assert.match(stopSource, /function setGradientStopPosition\(/);
  assert.match(
    paintSource,
    /syncSelectedNodeFast\([\s\S]*source: options\.source \|\| 'inspector-paint-preview'[\s\S]*kind: 'appearance'/,
  );
  assert.match(paintSource, /renderInteractivePaintPreviewLayer\(\)/);
  assert.match(paintSource, /pushLocalHistorySnapshot/);
  assert.match(historySource, /syncNodeBranchRecordsFast/);
  assert.match(historySource, /persistLocalScene\(\)/);
  assert.match(reloadSource, /updatedNodes\.get\(node\.id\)/);
  assert.match(reloadSource, /rebuildNodeCollections\(\)/);
  assert.match(realtimeSource, /sharedRecordToPlain\(value\)/);
  assert.match(realtimeSource, /syncNodeRecord\(nextNode\.id, nextNode\)/);
});

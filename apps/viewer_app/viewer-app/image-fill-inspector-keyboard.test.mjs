import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { imageEditorScaleMode } from './image-toolbar-presets.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startToken, endToken) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0, `missing start token: ${startToken}`);
  assert.ok(end > start, `missing end token: ${endToken}`);
  return source.slice(start, end);
}

test('real iOS Image Fill records resolve every authored editor scale mode', () => {
  assert.equal(imageEditorScaleMode({ id: '23:3035', imageScaleMode: 'FILL' }), 'FILL');
  assert.equal(imageEditorScaleMode({ id: '1151:9564', imageScaleMode: 'FIT' }), 'FIT');
  assert.equal(imageEditorScaleMode({ id: '23:3133', imageScaleMode: 'STRETCH' }), 'CROP');
  assert.equal(imageEditorScaleMode({ id: '70:4470', imageScaleMode: 'TILE' }), 'TILE');
});

test('Image scale listbox exposes one selected tab stop', () => {
  const markup = sourceBetween(
    'const mediaPanelMarkup = isMediaPaint',
    'const activeColorVariableId =',
  );
  assert.match(markup, /role="combobox"/);
  assert.match(markup, /role="listbox"/);
  assert.match(
    markup,
    /aria-selected="\$\{mediaScaleMode === mode \? 'true' : 'false'\}" tabindex="\$\{mediaScaleMode === mode \? '0' : '-1'\}"/,
  );
});

test('Image scale trigger and options own roving keyboard activation and Escape focus return', () => {
  const helpers = sourceBetween(
    'function colorPickerMediaScaleMenuOptions()',
    'function colorContrastRatio(',
  );
  const keydown = sourceBetween(
    "el.designFlyoutRoot?.addEventListener('keydown', (event) => {",
    'const prototypeDeviceOption =',
  );
  const click = sourceBetween(
    "const mediaScale = event.target.closest('[data-color-picker-media-scale]');",
    "const mediaRotate = event.target.closest('[data-color-picker-media-rotate]');",
  );

  assert.match(helpers, /aria-selected[\s\S]*tabIndex = optionIndex === index \? 0 : -1/);
  assert.match(helpers, /focusColorPickerMediaScaleTrigger[\s\S]*data-color-picker-media-scale-toggle/);
  assert.match(keydown, /colorPickerMediaScaleTrigger[\s\S]*ArrowDown[\s\S]*ArrowUp[\s\S]*focusMenu: true/);
  assert.match(keydown, /colorPickerMediaScaleOption[\s\S]*Home[\s\S]*End[\s\S]*blendPickerRovingIndex\(\{/);
  assert.match(keydown, /event\.key === 'Enter' \|\| event\.key === ' '/);
  assert.match(keydown, /event\.key === 'Escape'[\s\S]*setColorPickerMediaScaleMenuOpen\(false, \{ restoreFocus: true \}\)/);
  assert.match(click, /const restoreFocus = event\.detail === 0/);
  assert.match(click, /focusColorPickerMediaScaleTrigger\(\)/);
});

test('Image scale selection stays on the committed history, persistence, and realtime owner', () => {
  const click = sourceBetween(
    "const mediaScale = event.target.closest('[data-color-picker-media-scale]');",
    "const mediaRotate = event.target.closest('[data-color-picker-media-rotate]');",
  );
  const commitOptions = sourceBetween(
    'function colorPickerCommitOptions(options = {})',
    'function colorPickerRealtimeOptions(options = {})',
  );
  const paintUpdate = sourceBetween(
    'function updatePaintCollection(collection, index, mutator, options = {})',
    'function updateImageAdjustmentPreviewPaint(',
  );
  const commitMutation = sourceBetween(
    'function commitSelectedNodeMutation(mutator, target = null, options = {})',
    'function layoutGuideEntriesForNodeWithWorldRect(',
  );
  const updateNode = sourceBetween(
    'function updateNodeById(nodeId, mutator, options = {})',
    'function updateSelectedNode(mutator, options = {})',
  );
  const applyEntries = sourceBetween(
    'function applyMixedAutoLayoutEntries(nextEntries, options = {})',
    'function syncSelectedNodeFast(mutator, options = {})',
  );
  const realtimeIngress = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(',
  );
  const historyRestore = sourceBetween(
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );

  assert.match(click, /scaleMode: nextMode,[\s\S]*imageScaleMode: nextMode/);
  assert.match(click, /colorPickerCommitOptionsForCollection/);
  assert.match(commitOptions, /interactive: false,[\s\S]*forceCommit: true/);
  assert.match(
    paintUpdate,
    /const nextNode = commitSelectedNodeMutation\([\s\S]*kind: 'appearance',[\s\S]*previewRealtime: options\.forceCommit === true \? false/,
  );
  assert.match(commitMutation, /const realtimePreview = options\.previewRealtime !== false/);
  assert.match(commitMutation, /const nextNode = updateSelectedNode\([\s\S]*persistLocalScene\(\)/);
  assert.match(updateNode, /pushLocalHistorySnapshot\(options\.historyLabel \|\| 'node'/);
  assert.match(updateNode, /applyMixedAutoLayoutEntries\(nextEntries\)[\s\S]*refreshAfterNodeMutation/);
  assert.match(applyEntries, /mirrorNodeMutationBatchToRealtime\(documentEntries, previousNodesById\)/);
  assert.match(realtimeIngress, /applyNodeStyleRefs\(clone\)[\s\S]*syncNodeRecord\(nextNode\.id, nextNode\)/);
  assert.match(historyRestore, /rebuildNodeCollections\(\)[\s\S]*persistLocalScene\(\)[\s\S]*renderInspector\(\)[\s\S]*renderCanvas\(false/);
});

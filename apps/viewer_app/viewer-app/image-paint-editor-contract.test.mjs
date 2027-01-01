import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { nativeFunction, toolbarHarness } from './quick-toolbar-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('opening a fill or imported crop image paint enters the crop toolbar without rewriting a fill', () => {
  assert.match(
    source,
    /const imageScaleMode = imageEditorScaleMode\(paint\);[\s\S]*collection === 'fills'[\s\S]*String\(paint\?\.type \|\| ''\)\.toUpperCase\(\) === 'IMAGE'[\s\S]*\(imageScaleMode === 'CROP' \|\| imageScaleMode === 'FILL'\)[\s\S]*enterImageToolbarMode\('crop', \{[\s\S]*flash: false,[\s\S]*preserveScaleMode: imageScaleMode === 'FILL'/,
  );
  assert.match(source, /if \(mode === 'crop' && options\.preserveScaleMode !== true\) \{/);
});

test('image picker renders its label and active option from the editor-facing scale mode', () => {
  assert.match(source, /const mediaScaleMode = imageEditorScaleMode\(item\);/);
  assert.match(source, /mediaScaleMode === mode \? 'true' : 'false'/);
});

test('closing the image picker exits its crop toolbar without restoring or rewriting the paint', () => {
  assert.match(
    source,
    /const closeButton = event\.target\.closest\('\[data-design-color-picker-close\]'\);[\s\S]*closeActiveColorEditor\(\{ restoreFocus: !closingPaintStylePicker \}\);/,
  );
  assert.match(
    source,
    /function closeActiveColorEditor\(options = \{\}\) \{[\s\S]*state\.activeColorEditor = null;[\s\S]*endPaintMutationPreview\(\);[\s\S]*if \(state\.imageToolbarMode === 'crop'\) \{[\s\S]*closeImageToolbarMode\(\{ restore: false \}\);/,
  );
});

test('React crop controls dispatch native cancel, fit and submit while native owns history and persistence', async () => {
  const h = toolbarHarness({ image: { visible: true, mode: 'crop', cropScale: 1.5, cropZoom: 25 } });
  const markup = h.markup();
  assert.match(markup, /aria-label="Scale image"/);
  assert.match(markup, /aria-valuenow="1.5"/);
  assert.match(markup, /aria-label="Resize to fit"/);
  assert.match(markup, /aria-label="Submit" data-image-toolbar-secondary="done"/);
  for (const action of ['cancel', 'fit', 'done']) {
    assert.equal(await h.state().dispatch({ kind: 'image-secondary', action }), true);
  }
  assert.deepEqual(h.calls, ['cancel', 'fit', 'done'].map(action => ({ kind: 'image-secondary', action })));

  const start = source.indexOf('async function executeQuickToolbarCommand(');
  const end = source.indexOf('\n    const toolbarUi =', start);
  assert.ok(start >= 0 && end > start);
  const calls = [], nativeState = { imageToolbarMode: 'crop' };
  const execute = new Function('ports', `const {state,validateQuickToolbarCommand,closeImageToolbarMode,applyImageToolbarMode,resetSelectedImageCropTransform,renderQuickToolbar,toolbarUi}=ports;\n${source.slice(start, end)}\nreturn executeQuickToolbarCommand;`)({
    state: nativeState, validateQuickToolbarCommand: () => true,
    closeImageToolbarMode: options => calls.push(['cancel', options]),
    applyImageToolbarMode: () => calls.push(['commit']),
    resetSelectedImageCropTransform: options => calls.push(['fit', options]),
    renderQuickToolbar: () => calls.push(['publish']),
    toolbarUi: { closeMenus: options => calls.push(['close-menu', options]) },
  });
  for (const command of h.calls) assert.equal(await execute(command, { isCurrent: () => true }), true);
  assert.deepEqual(calls, [
    ['cancel', { restore: true }], ['close-menu', { only: 'crop' }],
    ['fit', { historyLabel: 'image crop', skipFlyoutRender: true }], ['publish'], ['commit'],
  ]);
  calls.length = 0; nativeState.imageToolbarMode = 'select-area';
  await execute({ kind: 'image-secondary', action: 'cancel' }, { isCurrent: () => true });
  assert.deepEqual(calls, [['cancel', { restore: false }]]);
  assert.equal(await execute({ kind: 'image-secondary', action: 'done' }, { isCurrent: () => false }), false);
  assert.equal(calls.length, 1);
  h.state().disconnect();
  assert.match(source, /state\.imageToolbarModePaint = selectedImageToolbarPaintSnapshot\(\);/);
  assert.match(
    source,
    /function closeImageToolbarMode\(options = \{\}\) \{[\s\S]*if \(options\.restore === true\) \{[\s\S]*restoreImageToolbarPaintSnapshot\(\);/,
  );
  assert.match(
    source,
    /function updateSelectedImageCropTransform\(transform, options = \{\}\) \{[\s\S]*updatePaintCollection\('fills', index,[\s\S]*historyLabel: options\.historyLabel \|\| 'image crop'/,
  );
  assert.match(
    source,
    /beginPaintMutationPreview\(paintCollection, index, presentation \|\| \{\}\);[\s\S]*if \(!preview\.historyCaptured\) \{[\s\S]*pushDocumentNodeChangesHistorySnapshot\([\s\S]*options\.historyLabel \|\| 'paint',[\s\S]*\[\{ nodeId: selected\.id, before: selected, after: nextPaintNode \}\][\s\S]*refreshInspectorDocumentHistorySnapshot\(/,
  );
  assert.match(
    source,
    /function persistCommittedPaintMutation\(collection = ''\) \{[\s\S]*persistLocalScene\(\);/,
  );
});

test('native crop Submit captures exact before/after once and persists only the captured paint collection', () => {
  const before = { id: 'image', fills: [{ imageScaleMode: 'STRETCH', transform: { m00: 1, m11: 1 } }] };
  const after = { ...before, fills: [{ imageScaleMode: 'CROP', transform: { m00: 0.5, m11: 0.5 } }] };
  const snapshot = { nodeId: before.id, node: before, lastPresentedRecord: after, collection: 'fills', interactionId: 'crop-session' };
  const calls = [], ports = {
    state: { imageToolbarModePaint: snapshot }, selectedNode: () => after,
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    pushDocumentNodeChangesHistorySnapshot: (...args) => calls.push(['history', ...args]),
    publishImageToolbarCropPresentation: (...args) => calls.push(['presentation', ...args]),
    persistCommittedPaintMutation: collection => calls.push(['persist', collection]),
    clearPaintMutationRefresh: () => calls.push(['clear']), schedulePaintMutationRefresh: () => calls.push(['refresh']),
    endPaintMutationPreview: () => calls.push(['end']),
  };
  const commit = new Function('ports', `const {${Object.keys(ports).join(',')}}=ports;\n${nativeFunction('commitImageToolbarCropSession')}\nreturn commitImageToolbarCropSession;`)(ports);
  assert.equal(commit(), true);
  assert.deepEqual(calls.filter(call => call[0] === 'history'), [['history', 'image crop', [{ nodeId: 'image', before, after }]]]);
  assert.deepEqual(calls.find(call => call[0] === 'presentation'), ['presentation', after, after, { interactionId: 'crop-session', phase: 'commit' }]);
  assert.deepEqual(calls.filter(call => call[0] === 'persist'), [['persist', 'fills']]);
  calls.length = 0;
  assert.equal(commit({ ...snapshot, nodeId: 'retired-image' }), false);
  assert.deepEqual(calls, [['end']]);
});


test('native paint preview cleanup preserves legacy crop persistence and fences stale captured cleanup', () => {
  for (const mode of ['legacy', 'release-only', 'stale']) {
    const preview = { collection: 'fills', interactionId: 'crop' }, calls = [];
    const env = {
      state: { paintMutationPreview: preview, paintMutationPreviewReadyCacheKey: 'ready' },
      paintMutationPreviewFallbackTimer: 7, cachedSceneStageHtml: 'cached',
      window: { clearTimeout: id => calls.push(['timer', id]) },
      persistCommittedPaintMutation: collection => calls.push(['persist', collection]),
      hideImageAdjustmentCoveredOverlay: () => calls.push(['overlay']),
      document: { querySelectorAll: selector => { calls.push(['nodes', selector]);return []; } },
      pruneOrphanedDocumentNodePreviewDom: () => calls.push(['prune']),
    };
    const end = Function('env', `with(env){${nativeFunction('endPaintMutationPreview')};return endPaintMutationPreview;}`)(env);
    const options = mode === 'legacy' ? undefined : { persist: false,
      expectedPreview: mode === 'stale' ? { ...preview } : preview };
    assert.equal(end(options), mode !== 'stale');
    if (mode === 'stale') {
      assert.equal(env.state.paintMutationPreview, preview);assert.deepEqual(calls, []);
      assert.equal(env.paintMutationPreviewFallbackTimer, 7);
    } else {
      assert.equal(env.state.paintMutationPreview, null);assert.equal(env.state.paintMutationPreviewReadyCacheKey, '');
      assert.equal(env.paintMutationPreviewFallbackTimer, 0);assert.equal(env.cachedSceneStageHtml, '');
      assert.deepEqual(calls.filter(call => call[0] === 'persist'), mode === 'legacy' ? [['persist', 'fills']] : []);
      assert.deepEqual(calls.filter(call => call[0] === 'timer'), [['timer', 7]]);
    }
  }
});

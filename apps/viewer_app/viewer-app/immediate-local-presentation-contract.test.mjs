import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

function functionSource(name) {
  const marker = `    function ${name}(`;
  const startIndex = viewerSource.indexOf(marker);
  assert.notEqual(startIndex, -1, `missing function: ${name}`);
  const nextFunctionIndex = viewerSource.indexOf('\n    function ', startIndex + marker.length);
  return viewerSource.slice(
    startIndex,
    nextFunctionIndex === -1 ? viewerSource.length : nextFunctionIndex,
  );
}

test('the shared owner publishes one snapshot to Canvas, selection, Layers, Inspector, and accessibility without viewport writes', () => {
  const setup = sourceBetween(
    'const immediateLocalPresentation = createImmediateLocalPresentation({',
    'const {\n      buildSdfImageData,',
  );

  for (const surface of ['canvas', 'selection', 'layers', 'inspector', 'accessibility']) {
    assert.match(setup, new RegExp(`immediateLocalPresentation\\.subscribe\\('${surface}'`));
  }
  assert.match(setup, /immediateLocalPresentationAccessibilityHint\(\{/);
  assert.match(setup, /syncCanvasApplicationAccessibilityTarget\(\{/);
  assert.match(setup, /presentationRevision: snapshot\.revision/);
  assert.match(setup, /preserveApplicationLabel: true/);
  assert.match(setup, /const presentationEntries = \(metadata\.recordChanges \|\| \[\]\)\.map/);
  assert.match(setup, /for \(const entry of snapshot\.derived\.presentationEntries \|\| \[\]\)/);
  assert.match(setup, /row\.setAttribute\('aria-description', accessibilityHint\)/);
  const canvasPublication = sourceBetween(
    "immediateLocalPresentation.subscribe('canvas', (snapshot) => {",
    "immediateLocalPresentation.subscribe('selection', (snapshot) => {",
  );
  // A bounded multi-dimension patch can decline complex scene ownership;
  // that branch must retain the current canvas while canonical paint loads.
  assert.equal((canvasPublication.match(/renderCanvas\(/g) || []).length, 2);
  // Actual fallback/no-duplicate rendering is exercised by the mixed preview
  // callback tests; this graph check permits the shared patch result binding.
  assert.match(canvasPublication, /inspector-selection-dimensions'[\s\S]*renderRealtimeIngressPreviewLayer\(snapshot\)[\s\S]*preserveCurrentCanvasOnPendingRaster:\s*true/);
  assert.match(
    canvasPublication,
    /snapshot\.source === 'realtime-preview-cancel'[\s\S]*preserveCurrentCanvasOnPendingRaster:\s*true/,
  );
  assert.doesNotMatch(setup, /panViewportBy|zoomViewport|state\.viewport\s*=/);
});

test('the audit beacon exposes bounded presenter latency without serializing document records', () => {
  const instrumentation = sourceBetween(
    'onInstrumentation(event, metrics) {',
    'derive(record, metadata) {',
  );

  assert.match(instrumentation, /performanceAuditBeaconEnabled/);
  assert.match(instrumentation, /dataset\.viewerImmediatePresentationAudit/);
  assert.match(instrumentation, /durationMs:/);
  assert.match(instrumentation, /budgetMs:/);
  assert.match(instrumentation, /withinBudget:/);
  assert.match(instrumentation, /surfaceMs:/);
  assert.match(instrumentation, /budgetBreachCount:/);
  assert.doesNotMatch(instrumentation, /snapshot\?*\.record|relatedRecords|recordChanges/);
  assert.doesNotMatch(instrumentation, /renderCanvas\(|renderInspector\(|renderSidebar/);
});

test('multi-selection consumers derive Inspector, chrome, and Layers from the same effective records', () => {
  const setup = sourceBetween(
    'const immediateLocalPresentation = createImmediateLocalPresentation({',
    'const {\n      buildSdfImageData,',
  );
  const chrome = functionSource('refreshSelectionChromeFast');

  assert.match(setup, /const presentationEntryByKey = new Map\(/);
  assert.match(setup, /sceneNodeKey\(entry\.owner, entry\.targetId\)/);
  assert.match(setup, /buildMixedInspectorSelectionAggregate\(effectiveSelectionEntries\)/);
  assert.match(setup, /unionWorldRects\(effectiveSelectionEntries\.map/);
  assert.match(setup, /effectiveWorldRect,\s*effectiveSizeText,/);
  assert.match(chrome, /normalizedRenderRect\(options\.effectiveWorldRect\)/);
  assert.match(chrome, /text: options\.effectiveSizeText/);
});

test('mixed-owner record deltas remain canonical through Canvas, Layers, Inspector, and accessibility sinks', () => {
  const setup = sourceBetween(
    'const immediateLocalPresentation = createImmediateLocalPresentation({',
    'const {\n      buildSdfImageData,',
  );

  assert.match(setup, /presentationEntries\s*\.filter\(\(entry\) => entry\.owner === 'local'\)/);
  assert.match(setup, /presentationEntries\s*\.filter\(\(entry\) => entry\.owner === 'document'\)/);
  assert.match(setup, /changedFields: entry\.changedFields/);
  assert.match(setup, /entry\.worldRect/);
  assert.match(setup, /const changedFields = snapshot\.derived\.changedFields \|\| snapshot\.changedFields/);
  assert.doesNotMatch(
    sourceBetween(
      "immediateLocalPresentation.subscribe('layers'",
      "immediateLocalPresentation.subscribe('inspector'",
    ),
    /worldRectForItem\(record\)|selectionChromeRectForNode\(record\)|displayRectForNode\(record\)/,
  );
});

test('canonical document fast mutations invalidate caches before immediate publication', () => {
  const fastMutation = sourceBetween(
    'function syncSelectedNodeFast(mutator, options = {})',
    'function clearDerivedNodeCaches(options = {})',
  );
  const invalidationIndex = fastMutation.search(/clearDerivedNodeCaches\(\{\s*preserveRasterAssets: true,\s*preserveNodeMarkupCacheForIds: softDeriveIds,\s*\}\)/);
  const publicationIndex = fastMutation.indexOf('publishImmediateDocumentPresentation({');

  assert.ok(invalidationIndex >= 0, 'fast mutation must invalidate derived caches');
  assert.ok(publicationIndex > invalidationIndex, 'publication must follow invalidation');
  assert.match(fastMutation, /sourceRevision: documentContentRevision/);
});

test('Inspector continuous input publishes immediately while replacement rendering remains coalesced', () => {
  const update = viewerFunctionSource(viewerSource, 'updateSelectedNodeInteractive');

  assert.match(update, /source: options\.source \|\| 'inspector-continuous'/);
  assert.match(update, /kind: options\.kind \|\| 'numeric'/);
  assert.match(update, /publishedPreviewIsCurrent/);
  assert.match(update, /immediateInspectorPreviewPublication\.contentRevision === documentContentRevision/);
  assert.match(update, /publishedPreviewIsCurrent\s*\?\s*true\s*:\s*renderInteractiveInspectorPreviewLayer\(\) === true/);
  assert.match(update, /scheduleInspectorMutationRefresh\(\{/);
});

test('settled Auto Layout selection prewarms a hidden verified preview and reveals it only inside atomic publication', () => {
  const inspectorRender = functionSource('renderInspector');
  const prewarmBuild = functionSource('buildInteractiveInspectorLayoutPreviewPrewarm');
  const prewarmSchedule = functionSource('scheduleInteractiveInspectorLayoutPreviewPrewarm');
  const fastPreview = functionSource('tryUpdateInteractiveInspectorLayoutPreview');

  assert.match(inspectorRender, /scheduleInteractiveInspectorLayoutPreviewPrewarm\(\)/);
  assert.match(viewerSource, /const INTERACTIVE_LAYOUT_PREVIEW_PREWARM_MIN_IDLE_MS = 12/);
  assert.match(prewarmSchedule, /window\.requestIdleCallback\(runPrewarm\)/);
  assert.match(prewarmSchedule, /deadline\.timeRemaining\(\) < INTERACTIVE_LAYOUT_PREVIEW_PREWARM_MIN_IDLE_MS/);
  assert.match(prewarmSchedule, /interactiveInspectorLayoutPreviewPrewarmEligible\(currentSelected\)/);
  assert.match(prewarmSchedule, /contentRevision === documentContentRevision/);
  assert.match(prewarmSchedule, /stalePrewarmOwner[\s\S]*?cancelInteractiveInspectorLayoutPreviewPrewarm\(\)[\s\S]*?discardInteractiveInspectorLayoutPreviewPrewarm\(\)/);
  assert.match(prewarmSchedule, /const buildResult = buildInteractiveInspectorLayoutPreviewPrewarm/);
  assert.match(prewarmSchedule, /buildResult === null[\s\S]*?window\.requestIdleCallback\(runPrewarm\)/);
  assert.match(prewarmBuild, /previewState: \{[\s\S]*?kind: 'layout'/);
  assert.match(prewarmBuild, /phase === 'hierarchy'/);
  assert.match(prewarmBuild, /phase === 'attach'/);
  assert.match(prewarmBuild, /template\.innerHTML = work\.markup\.trim\(\)/);
  assert.match(prewarmBuild, /dormant: true,[\s\S]*?previewNodes/);
  assert.match(prewarmBuild, /previewNodes\.some\(\(preview\) => preview\.isConnected\)/);
  assert.match(prewarmBuild, /preview\.style\.visibility = 'hidden'/);
  assert.match(prewarmBuild, /board\.insertBefore\(preview, selectionFrame\)/);
  assert.match(prewarmBuild, /inspectorPreviewHasRenderableReplacement\(\)/);
  assert.match(prewarmBuild, /historyBeforeById = new Map\(/);
  assert.doesNotMatch(prewarmBuild, /syncInteractiveInspectorSourceVisibility/);
  assert.match(fastPreview, /connectedPrewarm[\s\S]*?cache\.root\.isConnected/);
  assert.match(fastPreview, /delete preview\.dataset\.inspectorPreviewPrewarmed/);
  assert.match(fastPreview, /preview\.style\.visibility = ''/);
  assert.match(fastPreview, /nextCache\.dormant = false/);
});

test('Auto Layout gap drag owns a layout preview and does not request a per-event full refresh', () => {
  const update = sourceBetween(
    'function updateAutoLayoutGapDrag(event)',
    'function cancelAutoLayoutGapDrag(event = null)',
  );

  assert.match(update, /beginInspectorMutationPreview\('layout'\)/);
  assert.match(update, /source: 'canvas-gap'/);
  assert.match(update, /kind: 'layout'/);
  assert.doesNotMatch(update, /scheduleInspectorMutationRefresh\(/);
  assert.doesNotMatch(update, /renderCanvas\(/);
});

test('Auto Layout padding drag publishes the fixture reflow without split per-event presentation', () => {
  const update = sourceBetween(
    'function updateAutoLayoutPaddingDrag(event)',
    'function cancelAutoLayoutPaddingDrag(event = null)',
  );

  assert.match(update, /beginInspectorMutationPreview\('layout'\)/);
  assert.match(update, /source: 'canvas-padding'/);
  assert.match(update, /kind: 'layout'/);
  assert.doesNotMatch(update, /syncAutoLayoutPaddingDragField\(/);
  assert.doesNotMatch(update, /updateInspectorPreviewChrome\(/);
  assert.doesNotMatch(update, /scheduleInspectorMutationRefresh\(/);
  assert.doesNotMatch(update, /renderInspector\(/);
  assert.doesNotMatch(update, /renderCanvas\(/);
});

test('Auto Layout padding and gap pointer gestures publish one interaction lifecycle', () => {
  const helper = sourceBetween(
    'let autoLayoutPointerInteractionSequence = 0',
    'function startAutoLayoutPaddingDrag(event, startPoint = null)',
  );
  const paddingStart = sourceBetween(
    'function startAutoLayoutPaddingDrag(event, startPoint = null)',
    'function updateAutoLayoutPaddingDrag(event)',
  );
  const paddingUpdate = sourceBetween(
    'function updateAutoLayoutPaddingDrag(event)',
    'function cancelAutoLayoutPaddingDrag(event = null)',
  );
  const paddingCancel = sourceBetween(
    'function cancelAutoLayoutPaddingDrag(event = null)',
    'function finishAutoLayoutPaddingDrag(event = null)',
  );
  const paddingFinish = sourceBetween(
    'function finishAutoLayoutPaddingDrag(event = null)',
    'function startAutoLayoutGapDrag(event, startPoint = null)',
  );
  const gapStart = sourceBetween(
    'function startAutoLayoutGapDrag(event, startPoint = null)',
    'function updateAutoLayoutGapDrag(event)',
  );
  const gapUpdate = sourceBetween(
    'function updateAutoLayoutGapDrag(event)',
    'function cancelAutoLayoutGapDrag(event = null)',
  );
  const gapCancel = sourceBetween(
    'function cancelAutoLayoutGapDrag(event = null)',
    'function finishAutoLayoutGapDrag(event = null)',
  );
  const gapFinish = sourceBetween(
    'function finishAutoLayoutGapDrag(event = null)',
    'function normalizeAutoLayoutHover(nextHover)',
  );
  const mixedApply = sourceBetween(
    'function applyMixedAutoLayoutEntries(nextEntries, options = {})',
    'function syncSelectedNodeFast(mutator, options = {})',
  );
  const previewRelease = viewerFunctionSource(viewerSource, 'scheduleInspectorMutationPreviewRelease');

  assert.match(helper, /autoLayoutPointerInteractionSequence \+= 1/);
  assert.match(helper, /function autoLayoutPointerRestoreState\(node\)/);
  assert.match(helper, /historyCursor:\s*captureLocalHistoryCursor\(\)/);
  assert.match(helper, /function restoreAutoLayoutPointerDrag\(dragState, kind\)/);
  assert.match(helper, /applyMixedAutoLayoutEntries\(restoreEntries,\s*\{\s*persistLocalEntries: false/);
  assert.match(helper, /clearDerivedNodeCaches\(\{ preserveRasterAssets: true \}\)[\s\S]*publishImmediateDocumentPresentation\(\{/);
  assert.match(helper, /relatedChanges,[\s\S]*phase:\s*'cancel'/);
  assert.match(helper, /restoreLocalHistoryCursor\(dragState\.historyCursor\)/);
  assert.doesNotMatch(helper, /persistLocalScene\(\)/);
  assert.match(helper, /function autoLayoutPointerDragChanged\(dragState\)/);
  assert.match(helper, /documentRecordsEquivalent\(current, snapshot\)/);
  assert.match(mixedApply, /persist: options\.persistLocalEntries !== false/);
  assert.match(paddingStart, /nextAutoLayoutPointerInteractionId\('padding', node\.id, event\.pointerId\)/);
  assert.match(paddingStart, /publishAutoLayoutPointerLifecycle\(state\.autoLayoutPaddingDrag, 'padding', 'start'\)/);
  assert.match(paddingStart, /setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/);
  assert.match(paddingUpdate, /Object\.assign\(dragState, autoLayoutPointerRestoreState\(node\)\)[\s\S]*pushLocalHistorySnapshot\('layout'\)/);
  assert.match(paddingUpdate, /interactionId: dragState\.interactionId,[\s\S]*?phase: 'update'/);
  assert.match(paddingUpdate, /persistLocalEntries: false/);
  assert.match(paddingCancel, /releasePointerCaptureSafe\(el\.sceneStage, dragState\.pointerId\)[\s\S]*restoreAutoLayoutPointerDrag\(dragState, 'padding'\)[\s\S]*endInspectorMutationPreview\(\)/);
  assert.match(paddingCancel, /restoreAutoLayoutPointerDrag\(dragState, 'padding'\)/);
  assert.doesNotMatch(paddingCancel, /renderCanvas\(|renderInspector\(/);
  assert.match(paddingFinish, /const changed = autoLayoutPointerDragChanged\(dragState\)/);
  assert.match(paddingFinish, /changed \? 'commit' : 'cancel'/);
  assert.match(paddingFinish, /if \(changed\) \{\s*persistLocalScene\(\);[\s\S]*scheduleInspectorMutationPreviewRelease\(\);[\s\S]*renderCanvas\(false/);
  assert.match(paddingFinish, /\} else \{\s*restoreLocalHistoryCursor\(dragState\.historyCursor\);\s*endInspectorMutationPreview\(\)/);
  assert.match(paddingFinish, /preserveSceneDocumentRaster: true/);
  assert.match(paddingFinish, /preservePendingSceneDocumentRaster: true/);
  assert.match(paddingFinish, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.doesNotMatch(paddingFinish, /renderInspector\(/);
  assert.equal((paddingFinish.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.equal((paddingFinish.match(/renderCanvas\(false/g) || []).length, 1);
  assert.ok(
    paddingFinish.indexOf("publishAutoLayoutPointerLifecycle(dragState, 'padding'")
      < paddingFinish.indexOf('persistLocalScene()'),
    'padding commit must publish before its sole persistence write',
  );
  assert.match(gapStart, /nextAutoLayoutPointerInteractionId\('gap', node\.id, event\.pointerId\)/);
  assert.match(gapStart, /publishAutoLayoutPointerLifecycle\(state\.autoLayoutGapDrag, 'gap', 'start'\)/);
  assert.match(gapStart, /setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/);
  assert.match(gapUpdate, /Object\.assign\(dragState, autoLayoutPointerRestoreState\(node\)\)[\s\S]*pushLocalHistorySnapshot\('layout'\)/);
  assert.match(gapUpdate, /interactionId: dragState\.interactionId,[\s\S]*?phase: 'update'/);
  assert.match(gapUpdate, /persistLocalEntries: false/);
  assert.match(gapCancel, /releasePointerCaptureSafe\(el\.sceneStage, dragState\.pointerId\)[\s\S]*restoreAutoLayoutPointerDrag\(dragState, 'gap'\)[\s\S]*endInspectorMutationPreview\(\)/);
  assert.match(gapCancel, /restoreAutoLayoutPointerDrag\(dragState, 'gap'\)/);
  assert.doesNotMatch(gapCancel, /renderCanvas\(|renderInspector\(/);
  assert.match(gapFinish, /const changed = autoLayoutPointerDragChanged\(dragState\)/);
  assert.match(gapFinish, /changed \? 'commit' : 'cancel'/);
  assert.match(gapFinish, /if \(changed\) \{\s*persistLocalScene\(\);[\s\S]*scheduleInspectorMutationPreviewRelease\(\);[\s\S]*renderCanvas\(false/);
  assert.match(gapFinish, /\} else \{\s*restoreLocalHistoryCursor\(dragState\.historyCursor\);\s*endInspectorMutationPreview\(\)/);
  assert.match(gapFinish, /preserveSceneDocumentRaster: true/);
  assert.match(gapFinish, /preservePendingSceneDocumentRaster: true/);
  assert.match(gapFinish, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.doesNotMatch(gapFinish, /renderInspector\(/);
  assert.equal((gapFinish.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.equal((gapFinish.match(/renderCanvas\(false/g) || []).length, 1);
  assert.ok(
    gapFinish.indexOf("publishAutoLayoutPointerLifecycle(dragState, 'gap'")
      < gapFinish.indexOf('persistLocalScene()'),
    'gap commit must publish before its sole persistence write',
  );
  assert.match(previewRelease, /inspectorPreviewCanReleaseToDocumentRaster\(\)/);
  assert.match(previewRelease, /endInspectorMutationPreview\(\{ reconcile: true \}\)/);
  for (const source of [
    paddingStart,
    paddingUpdate,
    paddingCancel,
    gapStart,
    gapUpdate,
    gapCancel,
  ]) {
    assert.doesNotMatch(source, /requestAnimationFrame|queueMicrotask|Promise\.resolve/);
  }
});

test('document vector point and corner-radius handles publish their current gesture records', () => {
  const vectorStart = sourceBetween(
    'function startDocumentVectorPointDrag(nodeId, pointIndex, event)',
    'function updateDocumentVectorPointDrag(event)',
  );
  const vectorPoint = sourceBetween(
    'function updateDocumentVectorPointDrag(event)',
    'function cancelDocumentVectorPointDrag(event = null)',
  );
  const vectorCancel = sourceBetween(
    'function cancelDocumentVectorPointDrag(event = null)',
    'function finishDocumentVectorPointDrag(event)',
  );
  const vectorFinish = sourceBetween(
    'function finishDocumentVectorPointDrag(event)',
    'function startLocalResize(objectId, handle, event)',
  );
  const radiusStart = sourceBetween(
    'function startDocumentRadiusDrag(corner, event)',
    'function radiusDragTooltipText(radius)',
  );
  const radius = sourceBetween(
    'function updateDocumentRadiusDrag(event)',
    'function finishDocumentRadiusDrag(event)',
  );
  const radiusFinish = sourceBetween(
    'function finishDocumentRadiusDrag(event)',
    'function cancelLocalRadiusDrag(event = null)',
  );

  assert.match(vectorStart, /interactionId = nextImmediatePointerInteractionId\([\s\S]*'document-vector-point'[\s\S]*node\.id[\s\S]*event\.pointerId/);
  assert.match(vectorStart, /phase: 'start'/);
  assert.match(vectorPoint, /source: 'canvas-vector-point'/);
  assert.match(vectorPoint, /kind: 'vector'/);
  assert.match(vectorPoint, /interactionId: drag\.interactionId/);
  assert.match(vectorPoint, /phase: 'update'/);
  assert.match(vectorCancel, /interactionId: dragState\.interactionId/);
  assert.match(vectorCancel, /phase: 'cancel'/);
  assert.match(vectorFinish, /interactionId: dragState\.interactionId/);
  assert.match(vectorFinish, /phase: 'commit'/);
  assert.match(radiusStart, /interactionId: nextImmediatePointerInteractionId\([\s\S]*'document-corner-radius'[\s\S]*node\.id[\s\S]*event\.pointerId/);
  assert.match(radiusStart, /phase: 'start'/);
  assert.match(radius, /source: 'canvas-corner-radius'/);
  assert.match(radius, /kind: 'appearance'/);
  assert.match(radius, /interactionId: drag\.interactionId/);
  assert.match(radius, /phase: 'update'/);
  assert.match(radiusFinish, /interactionId: radiusState\.interactionId/);
  assert.match(radiusFinish, /phase: 'commit'/);
});

test('local pen point, pen handle, and radius paths publish without per-event full rendering', () => {
  const localPointStart = sourceBetween(
    'function startLocalPointDrag(objectId, pointIndex, event)',
    'function cancelLocalPointDrag(event = null)',
  );
  const localPoint = sourceBetween(
    'function updateLocalPointDrag(event)',
    'function finishLocalPointDrag(event)',
  );
  const localPointFinish = sourceBetween(
    'function finishLocalPointDrag(event)',
    'function connectorEndpointTargetAtWorldPoint(connector, worldPoint)',
  );
  const penHandleStart = sourceBetween(
    'function startPenPointInteraction(event)',
    'function updatePenHandleDrag(event)',
  );
  const penHandle = sourceBetween(
    'function updatePenHandleDrag(event)',
    'function finishPenHandleDrag(event = null)',
  );
  const penHandleFinish = sourceBetween(
    'function finishPenHandleDrag(event = null)',
    'function cancelPenHandleDrag(event = null)',
  );
  const localRadiusStart = sourceBetween(
    'function startLocalRadiusDrag(objectId, corner, event)',
    'function documentTextPathControlElements(nodeId = selectedNode()?.id)',
  );
  const localRadius = sourceBetween(
    'function updateLocalRadiusDrag(event)',
    'function finishLocalRadiusDrag(event)',
  );
  const localRadiusFinish = sourceBetween(
    'function finishLocalRadiusDrag(event)',
    'function cancelLocalResize(event = null)',
  );

  assert.match(localPointStart, /interactionId: nextImmediatePointerInteractionId\([\s\S]*'local-vector-point'[\s\S]*object\.id[\s\S]*event\.pointerId/);
  assert.match(localPointStart, /phase: 'start'/);
  assert.match(localPoint, /source: 'canvas-pen-point'/);
  assert.match(localPoint, /phase: 'update'/);
  assert.match(localPointFinish, /phase: 'commit'/);
  assert.match(penHandleStart, /interactionId: nextImmediatePointerInteractionId\([\s\S]*'local-pen-handle'[\s\S]*draft\.localObjectId \|\| 'draft'[\s\S]*event\.pointerId/);
  assert.match(penHandleStart, /phase: 'start'/);
  assert.match(penHandle, /source: 'canvas-pen-handle'/);
  assert.match(penHandle, /phase: 'update'/);
  assert.match(penHandleFinish, /phase: 'commit'/);
  assert.match(localRadiusStart, /interactionId: nextImmediatePointerInteractionId\([\s\S]*'local-corner-radius'[\s\S]*object\.id[\s\S]*event\.pointerId/);
  assert.match(localRadiusStart, /phase: 'start'/);
  assert.match(localRadius, /source: 'canvas-local-corner-radius'/);
  assert.match(localRadius, /phase: 'update'/);
  assert.match(localRadiusFinish, /phase: 'commit'/);
  assert.doesNotMatch(localPoint, /renderCanvas\(/);
  assert.doesNotMatch(penHandle, /renderCanvas\(/);
  assert.doesNotMatch(localRadius, /renderCanvas\(/);
});

test('stale committed raster crops cannot override a newer local-edit revision', () => {
  const rasterPreview = sourceBetween(
    'function renderInteractiveInspectorRasterPreview(sceneBounds)',
    'function canvasPreviewMarkupFromElement(element)',
  );
  const canvasPreview = sourceBetween(
    'function renderInteractiveInspectorCanvasPreview(sceneBounds)',
    'function renderInteractiveInspectorPreviewLayer(options = {})',
  );

  assert.match(rasterPreview, /sceneDocumentSnapshot\?\.contentRevision !== documentContentRevision/);
  assert.match(rasterPreview, /return ''/);
  assert.match(canvasPreview, /sceneDocumentSnapshot\?\.contentRevision !== documentContentRevision/);
  assert.match(canvasPreview, /return null/);
});

test('every canonical live-record mutation sink publishes the effective record', () => {
  const sinks = [
    ['syncSelectedNodeFast', /publishImmediateDocumentPresentation\(\{/],
    ['syncNodeBranchRecords', /publishImmediateDocumentPresentation\(\{/],
    ['syncNodeBranchRecordsFast', /publishImmediateDocumentPresentation\(\{/],
  ];
  for (const [name, expectedPublication] of sinks) {
    const source = functionSource(name);
    assert.match(source, expectedPublication, `${name} must publish its effective record`);
    if (name !== 'syncSelectedNodeFast') {
      assert.match(source, /relatedChanges: publicationChanges/);
    } else {
      assert.match(source, /relatedChanges,/);
    }
  }
  assert.doesNotMatch(
    functionSource('immediatePresentationRecordTransition'),
    /changedImmediatePresentationFields/,
    'viewer transitions must leave delta derivation to immediate-local-presentation',
  );
});

test('shared mutation entry points preserve optional presenter lifecycle metadata', () => {
  const localPublication = functionSource('publishImmediateLocalObjectPresentation');
  assert.match(localPublication, /interactionId: options\.interactionId/);
  assert.match(localPublication, /phase: options\.phase/);

  for (const name of [
    'syncSelectedNodeFast',
    'syncNodeBranchRecords',
    'syncNodeBranchRecordsFast',
  ]) {
    const source = functionSource(name);
    assert.match(source, /interactionId: options\.interactionId/, `${name} must preserve interactionId`);
    assert.match(source, /phase: options\.phase/, `${name} must preserve phase`);
  }
});

test('shared mutation entry points reject terminal-stale interactions before changing canonical state', () => {
  const localMutation = functionSource('setLocalObjects');
  const localGuardIndex = localMutation.indexOf('immediateLocalPresentation.guardInteraction(immediateEdit)');
  assert.ok(localGuardIndex >= 0, 'local mutations must consult the presenter interaction guard');
  assert.ok(
    localGuardIndex < localMutation.indexOf('pushLocalObjectsHistorySnapshot('),
    'local guard must run before history capture',
  );
  assert.ok(
    localGuardIndex < localMutation.indexOf('replaceLocalObjectsState(nextObjects, options);'),
    'local guard must run before canonical replacement',
  );

  const sinks = [
    ['syncSelectedNodeFast', 'const rawDraft = mutator(selected);'],
    ['syncNodeBranchRecords', 'changedBranchRecords(nextNodes)', 'pushLocalHistorySnapshot(', 'writeBranchRecords(changedNodes)', 'publishImmediateDocumentPresentation('],
    ['syncNodeBranchRecordsFast', 'changedBranchRecords(nextNodes)', 'writeBranchRecords(changedNodes)', 'publishImmediateDocumentPresentation('],
    ['syncNodeBranchRecordsFast', 'changedBranchRecords(nextNodes)', 'prepareInspectorRecordPlan(', 'installInspectorRecordPlan(', 'publishImmediateDocumentPresentation('],
  ];
  for (const [name, ...stages] of sinks) {
    const source = viewerFunctionSource(viewerSource, name);
    let previous = source.indexOf('immediateLocalPresentation.guardInteraction(options)');
    assert.ok(previous >= 0, `${name} must consult the presenter interaction guard`);
    for (const stage of stages) {
      const index = source.indexOf(stage);
      assert.ok(index > previous, `${name} must run ${stage} after the interaction guard and preceding stages`);
      previous = index;
    }
  }
});

test('the local branch fast sink guards, captures, replaces, invalidates, and publishes exactly once', () => {
  const source = functionSource('syncLocalObjectBranchRecordsFast');
  const guardIndex = source.indexOf('immediateLocalPresentation.guardInteraction(options)');
  const planIndex = source.indexOf('planImmediateLocalObjectBranchRecords(');
  const replaceIndex = source.indexOf('replaceLocalObjectsState(plan.records, {');
  const invalidateIndex = source.indexOf('invalidateImmediateLocalObjectBranchCaches();');
  const publishIndex = source.indexOf('publishImmediateLocalObjectPresentation(');

  assert.ok(guardIndex >= 0, 'local branch mutations must consult the lifecycle guard');
  assert.ok(guardIndex < planIndex, 'the lifecycle guard must run before transition planning');
  assert.ok(planIndex < replaceIndex, 'owner-qualified transitions must be captured before replacement');
  assert.ok(replaceIndex < invalidateIndex, 'cache invalidation must follow the canonical replacement');
  assert.ok(invalidateIndex < publishIndex, 'publication must observe the invalidated effective records');
  assert.equal((source.match(/replaceLocalObjectsState\(/g) || []).length, 1);
  assert.equal((source.match(/invalidateImmediateLocalObjectBranchCaches\(\)/g) || []).length, 1);
  assert.equal((source.match(/publishImmediateLocalObjectPresentation\(/g) || []).length, 1);
  assert.match(source, /immediatePresentationRecordTransition\(\s*'local'/);
  assert.match(source, /relatedChanges: publicationChanges/);
  assert.match(source, /interactionId: options\.interactionId/);
  assert.match(source, /phase: options\.phase/);
  assert.match(source, /return publication \|\| false/);
  assert.doesNotMatch(
    source,
    /syncNodeRecord\(|mirrorNodeMutation|applyRealtime|renderCanvas\(|renderInspector\(|renderSidebar/,
  );
});

test('the shared local branch sink has no deferred scheduling between invalidation and Canvas publication', () => {
  const sink = functionSource('syncLocalObjectBranchRecordsFast');
  const canvasSink = sourceBetween(
    "immediateLocalPresentation.subscribe('canvas'",
    "immediateLocalPresentation.subscribe('selection'",
  );

  assert.match(sink, /replaceLocalObjectsState\(plan\.records/);
  assert.match(sink, /invalidateImmediateLocalObjectBranchCaches\(\)/);
  assert.match(sink, /publishImmediateLocalObjectPresentation\(/);
  assert.doesNotMatch(
    sink,
    /requestAnimationFrame|setTimeout|queueMicrotask|Promise\.resolve/,
    'the canonical mutation-to-publication path must complete in the input turn',
  );
  assert.match(canvasSink, /syncLocalObjectsDom\(localObjectIds\)/);
  assert.doesNotMatch(
    canvasSink,
    /requestAnimationFrame|setTimeout|queueMicrotask|Promise\.resolve/,
    'the Canvas sink must patch the resize DOM without waiting for a later frame',
  );
});

test('local vector width, bend, point, and radius owners opt into the local branch fast sink', () => {
  for (const name of [
    'updateVectorWidthDrag',
    'cancelVectorWidthDrag',
    'updateVectorBend',
    'cancelVectorBend',
    'updateLocalPointDrag',
    'cancelLocalPointDrag',
    'updateLocalRadiusDrag',
    'cancelLocalRadiusDrag',
  ]) {
    const source = functionSource(name);
    assert.match(
      source,
      /syncLocalObjectBranchRecordsFast\(/,
      `${name} must use the guarded local branch sink`,
    );
    assert.match(source, /interactionId:/, `${name} must preserve the gesture id`);
    assert.match(source, /phase: '(?:update|cancel)'/, `${name} must publish its lifecycle phase`);
  }
});

test('local rotation owns one stable start, update, commit, and cancel presentation lifecycle', () => {
  const start = functionSource('startNodeRotate');
  const update = functionSource('updateNodeRotate');
  const finish = functionSource('finishNodeRotate');
  const cancel = functionSource('cancelNodeRotate');

  assert.match(start, /interactionId: nextImmediatePointerInteractionId\(\s*'node-rotate'/);
  assert.match(start, /source: 'canvas-rotate'/);
  assert.match(start, /interactionId: state\.nodeRotate\.interactionId/);
  assert.match(start, /phase: 'start'/);

  assert.match(update, /storedRotationDeltaFromPointerAngles\(/);
  assert.match(update, /DOCUMENT_ROTATION_SNAP_DEGREES/);
  assert.match(update, /syncNodeBranchRecordsFast\(multiRotateEntries/);
  assert.match(update, /syncSelectedNodeFast\(/);
  assert.equal((update.match(/source: 'canvas-rotate'/g) || []).length, 2);
  assert.equal((update.match(/interactionId: state\.nodeRotate\.interactionId/g) || []).length, 2);
  assert.equal((update.match(/phase: 'update'/g) || []).length, 2);

  assert.match(cancel, /syncNodeBranchRecordsFast\(restoreEntries/);
  assert.match(cancel, /interactionId: rotateState\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(rotateState\.historyCursor\)/);
  assert.doesNotMatch(cancel, /syncNodeRecord\(/);
  assert.match(cancel, /preserveSceneDocumentRaster: true/);
  assert.match(cancel, /preservePendingSceneDocumentRaster: true/);

  assert.match(finish, /publishImmediateDocumentPresentation\(/);
  assert.match(finish, /interactionId: rotateState\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.ok(
    finish.indexOf("phase: 'commit'") < finish.indexOf('persistLocalScene()'),
    'rotation must publish its terminal revision before persistence',
  );
  for (const source of [start, update, finish, cancel]) {
    assert.doesNotMatch(
      source,
      /requestAnimationFrame|setTimeout|queueMicrotask|Promise\.resolve/,
      'rotation publication must not wait for another frame or task',
    );
  }
});

test('local rotation remains undoable and reloadable through existing document snapshots', () => {
  const update = functionSource('updateNodeRotate');
  const finish = functionSource('finishNodeRotate');
  const cancel = functionSource('cancelNodeRotate');
  const undo = sourceBetween(
    'function undoLocalHistory()',
    'function redoLocalHistory()',
  );
  const persistedBuild = sourceBetween(
    'function buildTrackedPersistedDocumentState()',
    'function rebuildPersistedDocumentChangeTracker()',
  );
  const persistedApply = sourceBetween(
    'function applyPersistedDocumentState(documentState)',
    'function applyPersistedPageState(pageState)',
  );

  assert.match(update, /pushLocalHistorySnapshot\('rotate node'\)/);
  assert.match(finish, /pushDocumentNodeChangesHistorySnapshot\(\s*'rotate selection'/);
  assert.match(finish, /persistLocalScene\(\)/);
  assert.match(cancel, /restoreLocalHistoryCursor\(rotateState\.historyCursor\)/);
  assert.doesNotMatch(cancel, /persistLocalScene\(\)/);
  assert.match(undo, /restoreLocalHistorySnapshot\(previous\)/);
  assert.match(persistedBuild, /const snapshot = cloneNodeRecord\(current\)/);
  assert.match(persistedBuild, /updatedNodes\.push\(snapshot\)/);
  assert.match(
    persistedApply,
    /nextNodes\.push\(updatedNodes\.get\(node\.id\) \|\| cloneNodeRecord\(node\)\)/,
  );
  assert.match(persistedApply, /rebuildNodeCollections\(\)/);
});

test('native document resize owns one guarded start, atomic update, cancel, and commit lifecycle', () => {
  const start = functionSource('startNodeResize');
  const cancel = functionSource('cancelNodeResize');
  const update = functionSource('updateNodeResize');
  const finish = functionSource('finishNodeResize');
  const liveSink = functionSource('syncNativeToolLiveGeometryRecordsFast');
  const commitSink = functionSource('commitNativeToolGeometryPreviewNode');

  assert.match(start, /interactionId: nextImmediatePointerInteractionId\(\s*'document-native-resize'/);
  assert.match(start, /lastPresentedRecord: localStyleLiveGeometry \? cloneNodeRecord\(node\) : null/);
  assert.match(start, /source: 'canvas-native-resize'/);
  assert.match(start, /interactionId: state\.nodeResize\.interactionId/);
  assert.match(start, /phase: 'start'/);

  assert.match(update, /const nextResizeNode = resizeNodeRecord|let nextResizeNode = resizeNodeRecord/);
  assert.match(update, /childConstraintResizeEntries\(/);
  assert.match(update, /if \(state\.nodeResize\.localStyleLiveGeometry\)/);
  assert.match(update, /syncNativeToolLiveGeometryRecordsFast\(childEntries/);
  assert.match(update, /presentationRecord: resizedNode/);
  assert.match(update, /previousRecord: state\.nodeResize\.lastPresentedRecord \|\| state\.nodeResize\.snapshot/);
  assert.match(update, /interactionId: state\.nodeResize\.interactionId/);
  assert.match(update, /phase: 'update'/);

  const nativeCancelStart = cancel.indexOf('if (resizeState.localStyleLiveGeometry) {');
  const genericCancelStart = cancel.indexOf('} else if (resizeState.groupResize');
  assert.ok(nativeCancelStart >= 0 && genericCancelStart > nativeCancelStart);
  const nativeCancel = cancel.slice(nativeCancelStart, genericCancelStart);
  assert.match(nativeCancel, /syncNativeToolLiveGeometryRecordsFast\(\[\.\.\.restoreEntriesById\.values\(\)\]/);
  assert.match(nativeCancel, /presentationRecord: cloneNodeRecord\(resizeState\.snapshot\)/);
  assert.match(nativeCancel, /interactionId: resizeState\.interactionId/);
  assert.match(nativeCancel, /phase: 'cancel'/);
  assert.doesNotMatch(nativeCancel, /syncNodeRecord\(/);
  assert.match(cancel, /restoreLocalHistoryCursor\(resizeState\.historyCursor\)/);

  assert.match(finish, /commitNativeToolGeometryPreviewNode\(\{\s*publishImmediate: true/);
  assert.match(finish, /interactionId: resizeState\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.ok(
    finish.indexOf('commitNativeToolGeometryPreviewNode({')
      < finish.indexOf('persistLocalScene()'),
    'native resize must commit its canonical presentation before persistence',
  );

  const guardIndex = liveSink.indexOf('immediateLocalPresentation.guardInteraction(options)');
  const capture = viewerFunctionSource(viewerSource, 'changedBranchRecords');
  const writer = viewerFunctionSource(viewerSource, 'writeBranchRecords');
  assert.match(capture, /previousNode: nodeById\.get\(entry\?\.nodeId\)[\s\S]*!documentRecordsEquivalent\(entry\.previousNode, entry\.node\)/);
  assert.match(writer, /withRealtimeNodeMirrorSuppressed\([\s\S]*withLocalHistorySuppressed\([\s\S]*syncNodeRecord\(entry\.nodeId, entry\.node,/);
  assert.match(writer, /if \(mirror && written\.length\)[\s\S]*mirrorNodeMutationBatchToRealtime\(/);
  const captureIndex = liveSink.indexOf('const changedNodes = changedBranchRecords(nextNodes);');
  const mutationIndex = liveSink.indexOf('writeBranchRecords(changedNodes, { mirror: false })');
  const publicationIndex = liveSink.indexOf('publishImmediateDocumentPresentation({');
  assert.ok(guardIndex >= 0 && guardIndex < captureIndex);
  assert.ok(captureIndex < mutationIndex);
  assert.ok(mutationIndex < publicationIndex);
  assert.equal((liveSink.match(/publishImmediateDocumentPresentation\(\{/g) || []).length, 1);
  assert.match(liveSink, /relatedChanges: publicationChanges/);
  assert.match(liveSink, /interactionId: options\.interactionId/);
  assert.match(liveSink, /phase: options\.phase/);

  assert.match(commitSink, /if \(options\.publishImmediate !== true\)/);
  assert.match(commitSink, /syncNodeBranchRecordsFast\(\[\{/);
  assert.match(commitSink, /interactionId: options\.interactionId/);
  assert.match(commitSink, /phase: options\.phase/);
  for (const source of [start, nativeCancel, update, finish, capture, writer, liveSink]) {
    assert.doesNotMatch(
      source,
      /requestAnimationFrame|setTimeout|queueMicrotask|Promise\.resolve/,
      'native resize publication must complete in the pointer input turn',
    );
  }
});

test('native document resize remains undoable and reloadable without changing multi-select history', () => {
  const start = functionSource('startNodeResize');
  const cancel = functionSource('cancelNodeResize');
  const update = functionSource('updateNodeResize');
  const finish = functionSource('finishNodeResize');
  const undo = sourceBetween(
    'function undoLocalHistory()',
    'function redoLocalHistory()',
  );
  const persistedBuild = sourceBetween(
    'function buildTrackedPersistedDocumentState()',
    'function rebuildPersistedDocumentChangeTracker()',
  );
  const persistedApply = sourceBetween(
    'function applyPersistedDocumentState(documentState)',
    'function applyPersistedPageState(pageState)',
  );

  assert.match(start, /pushLocalHistorySnapshot\(scaleMode \? 'scale node' : 'resize node'\)/);
  assert.match(update, /pushLocalHistorySnapshot\('resize node'\)/);
  assert.match(finish, /pushDocumentNodeChangesHistorySnapshot\(\s*'resize selection'/);
  assert.match(finish, /persistLocalScene\(\)/);
  assert.match(cancel, /restoreLocalHistoryCursor\(resizeState\.historyCursor\)/);
  assert.doesNotMatch(cancel, /persistLocalScene\(\)/);
  assert.match(undo, /restoreLocalHistorySnapshot\(previous\)/);
  assert.match(persistedBuild, /const snapshot = cloneNodeRecord\(current\)/);
  assert.match(persistedBuild, /updatedNodes\.push\(snapshot\)/);
  assert.match(
    persistedApply,
    /nextNodes\.push\(updatedNodes\.get\(node\.id\) \|\| cloneNodeRecord\(node\)\)/,
  );
  assert.match(persistedApply, /rebuildNodeCollections\(\)/);
});

test('local object drag owns one stable start-update-cancel-or-commit presentation lifecycle', () => {
  const start = functionSource('startLocalDrag');
  const cancel = functionSource('cancelLocalDrag');
  const update = functionSource('updateLocalDrag');
  const changed = functionSource('localDragBranchChanged');
  const finish = functionSource('finishLocalDrag');
  const pointerDispatch = functionSource('updatePrimaryPointerInteraction');
  const pointerCompletion = sourceBetween(
    'function cancelPrimaryPointerAction(event = null)',
    "el.sceneStage.addEventListener('lostpointercapture'",
  );

  assert.match(
    start,
    /interactionId: nextImmediatePointerInteractionId\(\s*'local-object-drag'/,
  );
  assert.match(start, /pointerId: event\.pointerId/);
  assert.match(start, /source: 'canvas-local-drag'/);
  assert.match(start, /interactionId: state\.localDrag\.interactionId/);
  assert.match(start, /phase: 'start'/);

  assert.match(update, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(update, /primaryTargetId: state\.localDrag\.objectId/);
  assert.match(update, /source: 'canvas-local-drag'/);
  assert.match(update, /interactionId: state\.localDrag\.interactionId/);
  assert.match(update, /phase: 'update'/);
  assert.match(update, /publication\.surfaceResults\.canvas === true/);
  assert.equal(
    (update.match(/pushLocalMutationHistorySnapshot\(/g) || []).length,
    1,
    'one threshold crossing captures one drag history record',
  );
  assert.match(update, /history: false/);
  assert.doesNotMatch(update, /state\.localObjects\s*=/);
  assert.doesNotMatch(update, /syncLocalObjectsDom\(/);

  assert.match(cancel, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(cancel, /state\.localDrag\.pointerId !== event\.pointerId/);
  assert.match(cancel, /interactionId: dragState\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(dragState\.historyCursor\)/);
  assert.match(cancel, /replaceLocalObjectsState\(/);
  assert.doesNotMatch(cancel, /persistLocalScene\(\)/);

  assert.match(changed, /if \(!dragState\?\.active\) \{\s*return false/);
  assert.match(changed, /if \(dragState\.altDuplicateCreated\) \{\s*return true/);
  assert.match(changed, /dragState\.snapshotById instanceof Map/);
  assert.match(changed, /documentRecordsEquivalent\(current, snapshot\)/);

  assert.match(finish, /publishImmediateLocalObjectPresentation\(/);
  assert.match(finish, /state\.localDrag\.pointerId !== event\.pointerId/);
  assert.match(finish, /interactionId: dragState\.interactionId/);
  assert.match(finish, /const changed = localDragBranchChanged\(dragState\)/);
  assert.match(finish, /phase: changed \? 'commit' : 'cancel'/);
  assert.match(finish, /if \(changed\) \{\s*persistLocalScene\(\);/);
  assert.match(finish, /\} else \{\s*restoreLocalHistoryCursor\(dragState\.historyCursor\)/);
  assert.ok(
    finish.indexOf("phase: changed ? 'commit' : 'cancel'") < finish.indexOf('persistLocalScene()'),
    'the terminal publication must precede persistence',
  );
  assert.match(pointerDispatch, /if \(state\.localDrag\) \{\s*return updateLocalDrag\(event\)/);
  assert.match(pointerCompletion, /cancelLocalDrag\(event\)/);
  assert.match(pointerCompletion, /finishLocalDrag\(event\)/);
  assert.match(pointerCompletion, /document\.addEventListener\('pointerup', completePointerAction\)/);
  assert.match(pointerCompletion, /document\.addEventListener\('pointercancel', completePointerAction\)/);
  assert.doesNotMatch(start, /setPointerCaptureSafe\(/);
  assert.doesNotMatch(cancel, /releasePointerCaptureSafe\(/);
  assert.doesNotMatch(finish, /releasePointerCaptureSafe\(/);
  for (const source of [start, cancel, update, changed, finish]) {
    assert.doesNotMatch(
      source,
      /requestAnimationFrame|setTimeout|queueMicrotask|Promise\.resolve/,
      'local drag publication must not wait for another frame or task',
    );
    assert.doesNotMatch(
      source,
      /mirrorNodeMutation|applyRealtime|syncNodeRecord/,
      'viewer-local drag must not enter document realtime',
    );
    assert.doesNotMatch(
      source,
      /state\.localObjects\s*=/,
      'local drag must not replace the collection through a raw assignment',
    );
    assert.doesNotMatch(
      source,
      /reparent|sidebarLayer|bestLocalObjectParentIdForRect|parentId\s*:/,
      'Canvas local drag must not cross into the Layers structural owner',
    );
  }
});

test('local resize owns one stable start, update, commit, and cancel presentation lifecycle', () => {
  const start = functionSource('startLocalResize');
  const update = functionSource('updateLocalResize');
  const finish = functionSource('finishLocalResize');
  const cancel = functionSource('cancelLocalResize');

  assert.match(start, /interactionId: nextImmediatePointerInteractionId\(\s*'local-resize'/);
  assert.match(start, /beginLocalScenePaintPreview\(\[object\.id\]\)/);
  assert.match(start, /source: 'canvas-local-resize'/);
  assert.match(start, /interactionId: state\.localResize\.interactionId/);
  assert.match(start, /phase: 'start'/);

  assert.match(update, /const resized = resizeLocalObject\(/);
  assert.match(update, /const publication = recordChanged\s*\? syncLocalObjectBranchRecordsFast\(/);
  assert.match(update, /source: 'canvas-local-resize'/);
  assert.match(update, /interactionId: resizeState\.interactionId/);
  assert.match(update, /phase: 'update'/);
  assert.match(update, /publication\.surfaceResults\.canvas === true/);
  assert.doesNotMatch(update, /state\.localObjects\s*=/);
  assert.doesNotMatch(update, /syncLocalObjectsDom\(/);

  assert.match(cancel, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(cancel, /interactionId: resizeState\.interactionId/);
  assert.match(cancel, /phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(resizeState\.historyCursor\)/);
  assert.doesNotMatch(cancel, /state\.localObjects\s*=/);

  assert.match(finish, /publishImmediateLocalObjectPresentation\(/);
  assert.match(finish, /interactionId: resizeState\.interactionId/);
  assert.match(finish, /phase: 'commit'/);
  assert.ok(
    finish.indexOf("phase: 'commit'") < finish.indexOf('persistLocalScene()'),
    'the terminal publication must precede persistence',
  );
  for (const source of [start, update, finish, cancel]) {
    assert.doesNotMatch(
      source,
      /requestAnimationFrame|setTimeout|queueMicrotask|Promise\.resolve/,
      'resize lifecycle publication must not wait for another frame or task',
    );
  }
});

test('local vector width and bend gestures publish start through commit or cancel', () => {
  const widthStart = functionSource('startVectorWidthDrag');
  const widthFinish = functionSource('finishVectorWidthDrag');
  const widthCancel = functionSource('cancelVectorWidthDrag');
  const bendStart = functionSource('startVectorBend');
  const bendFinish = functionSource('finishVectorBend');
  const bendCancel = functionSource('cancelVectorBend');

  assert.match(widthStart, /nextImmediatePointerInteractionId\([\s\S]*vector-width/);
  assert.match(widthStart, /phase: 'start'/);
  assert.match(widthFinish, /phase: 'commit'/);
  assert.match(widthCancel, /phase: 'cancel'/);
  assert.match(widthCancel, /restoreLocalHistoryCursor\(drag\.historyCursor\)/);
  assert.match(bendStart, /nextImmediatePointerInteractionId\([\s\S]*'local-vector-bend'/);
  assert.match(bendStart, /historyCursor: captureLocalHistoryCursor\(\)/);
  assert.match(bendStart, /phase: 'start'/);
  assert.match(bendFinish, /phase: 'commit'/);
  assert.match(bendCancel, /phase: 'cancel'/);
  assert.match(bendCancel, /restoreLocalHistoryCursor\(drag\.historyCursor\)/);
});

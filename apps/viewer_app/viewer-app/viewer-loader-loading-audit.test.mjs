import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const loaderSource = readFileSync(new URL('../viewer-loader.js', import.meta.url), 'utf8');
const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = loaderSource.indexOf(`function ${name}`);
  const end = loaderSource.indexOf(`function ${nextName}`, start + name.length);
  assert.ok(start >= 0, `${name} must exist`);
  assert.ok(end > start, `${nextName} must follow ${name}`);
  return loaderSource.slice(start, end);
}

test('viewer-ready commits once even when fallback and finish race', () => {
  const source = functionSource('markViewerLoadingFinished', 'currentViewerDocumentReady');
  const attempt = source.indexOf("incrementViewerLoadingAudit('readyAttemptCount')");
  const guard = source.indexOf("document.body.classList.contains('viewer-ready')");
  const commit = source.indexOf("incrementViewerLoadingAudit('readyCommitCount')");
  const dispatch = source.indexOf("new CustomEvent('figma:viewer-ready')");

  assert.ok(attempt >= 0);
  assert.ok(guard > attempt);
  assert.ok(commit > guard);
  assert.ok(dispatch > commit);
  assert.match(source, /return false;/);
  assert.match(source, /return true;/);
  assert.match(source, /if \(!currentViewerRealtimeRevealSettled\(\)\) \{\s*return false;/);
});

test('fallback and finish identify their readiness attempts', () => {
  const fallback = functionSource('scheduleViewerLoadingFallbackReveal', 'withLoadingWaitTimeout');
  const finish = functionSource('finishViewerLoading', 'failViewerLoading');

  assert.match(fallback, /markViewerLoadingFinished\('fallback'\)/);
  assert.match(
    fallback,
    /currentViewerRealtimeRevealSettled\(\) && currentViewerDocumentReady\(\)/,
  );
  assert.match(finish, /markViewerLoadingFinished\(\)/);
});

test('document reveal waits for bounded initial realtime recovery before visual settling', () => {
  const loadDoc = functionSource('loadDocMode', 'mountCommentsPanel');
  const preinitial = functionSource(
    'beginDocumentCollaborationBeforeBootstrap',
    'loadDocMode',
  );
  const realtime = functionSource('wireRealtimePresence', 'ensurePresenceOverlay');

  assert.equal((loadDoc.match(/await collaborationReady;/g) || []).length, 2);
  assert.equal((loadDoc.match(/await collaborationBootstrap\.initialStateReady;/g) || []).length, 2);
  assert.equal((loadDoc.match(/beginDocumentCollaborationBeforeBootstrap\(doc, me\)/g) || []).length, 2);
  assert.match(preinitial, /REALTIME_PREINITIAL_STATE_WAIT_MS/);
  assert.match(preinitial, /reason: 'deadline'/);
  assert.match(preinitial, /mountComments: false/);
  assert.match(realtime, /const initialRealtimeRevealPromise = new Promise/);
  assert.match(
    realtime,
    /initialRealtimeRevealTimer = window\.setTimeout\([\s\S]*?REALTIME_INITIAL_REVEAL_WAIT_MS/,
  );
  assert.match(realtime, /settleInitialRealtimeReveal\(true, 'ready'\)/);
  assert.match(realtime, /settleInitialRealtimeReveal\(false, 'stack-missing'\)/);
  assert.match(realtime, /settleInitialRealtimeReveal\(false, 'session-unavailable'\)/);
  assert.match(realtime, /return initialRealtimeRevealPromise;/);
  assert.match(realtime, /markViewerLoadingAudit\('realtimeRevealWaitStartedAt'\)/);
  assert.match(realtime, /'realtimeRevealReadyAt' : 'realtimeRevealTimedOutAt'/);
  assert.match(realtime, /options\.onInitialStateReady\?\.\(\{/);
});

test('offline collaboration state is applied before the first Canvas publication', () => {
  const hydrateStart = viewerSource.indexOf('function hydrateOfflineRealtimeSnapshot(rt)');
  const bindStart = viewerSource.indexOf('function bindRealtimeMutationMirror()', hydrateStart);
  const bootstrapStart = viewerSource.indexOf("FigmaViewerLoadingAuditMark?.('bootstrapRestoreStartedAt')");
  const renderStart = viewerSource.indexOf("FigmaViewerLoadingAuditMark?.('initialRenderStartedAt')", bootstrapStart);
  const renderEnd = viewerSource.indexOf("FigmaViewerLoadingAuditMark?.('initialRenderReturnedAt')", renderStart);
  assert.ok(hydrateStart >= 0 && bindStart > hydrateStart);
  const hydrate = viewerSource.slice(hydrateStart, bindStart);
  const bootstrap = viewerSource.slice(bootstrapStart, renderEnd);

  assert.match(hydrate, /const published = initialRenderCompleted;/);
  assert.match(hydrate, /if \(published\) \{[\s\S]*renderCanvas\(/);
  assert.ok(
    bootstrap.indexOf('bindRealtimeMutationMirror();')
      < bootstrap.indexOf('await renderInitialBootstrapFrame({'),
  );
  assert.ok(
    bootstrap.indexOf('await renderInitialBootstrapFrame({')
      < bootstrap.indexOf('initialRenderCompleted = true;'),
  );
});

test('audit timestamps bracket manifest hydration, bootstrap, and reveal', () => {
  const loadStart = loaderSource.indexOf('async function loadManifest()');
  const loadEnd = loaderSource.indexOf('\n  if (form)', loadStart);
  assert.ok(loadStart >= 0 && loadEnd > loadStart);
  const loadManifest = loaderSource.slice(loadStart, loadEnd);
  const reveal = functionSource('waitForScenePaintBehindLoader', 'showViewerLoading');

  assert.ok(
    loadManifest.indexOf("markViewerLoadingAudit('manifestLoadedAt')")
      < loadManifest.indexOf("markViewerLoadingAudit('bootstrapStartedAt')"),
  );
  assert.ok(
    loadManifest.indexOf("markViewerLoadingAudit('bootstrapStartedAt')")
      < loadManifest.indexOf("markViewerLoadingAudit('bootstrapReturnedAt')"),
  );
  assert.ok(
    reveal.indexOf("markViewerLoadingAudit('revealWaitStartedAt')")
      < reveal.indexOf("markViewerLoadingAudit('revealFirstWaitEndedAt')"),
  );
  assert.ok(
    reveal.indexOf("markViewerLoadingAudit('revealSecondWaitEndedAt')")
      < reveal.indexOf("markViewerLoadingAudit('revealDelayEndedAt')"),
  );
  assert.match(
    reveal,
    /markViewerLoadingAudit\('revealFirstWaitEndedAt'\);\s*if \(document\.body\.classList\.contains\('viewer-ready'\)\) \{\s*markViewerLoadingAudit\('revealShortCircuitedAt'\);\s*return currentViewerDocumentReady\(\);/,
  );
});

test('viewer bootstrap publishes model, restore, and initial render boundaries', () => {
  const entered = viewerSource.indexOf("FigmaViewerLoadingAuditMark?.('viewerAppBootstrapEnteredAt')");
  const model = viewerSource.indexOf("FigmaViewerLoadingAuditMark?.('bootstrapModelReadyAt')", entered);
  const restoreStart = viewerSource.indexOf("FigmaViewerLoadingAuditMark?.('bootstrapRestoreStartedAt')", model);
  const restoreEnd = viewerSource.indexOf("FigmaViewerLoadingAuditMark?.('bootstrapRestoreEndedAt')", restoreStart);
  const renderStart = viewerSource.indexOf("FigmaViewerLoadingAuditMark?.('initialRenderStartedAt')", restoreEnd);
  const renderEnd = viewerSource.indexOf("FigmaViewerLoadingAuditMark?.('initialRenderReturnedAt')", renderStart);

  assert.ok(entered >= 0);
  assert.ok(model > entered);
  assert.ok(restoreStart > model);
  assert.ok(restoreEnd > restoreStart);
  assert.ok(renderStart > restoreEnd);
  assert.ok(renderEnd > renderStart);
});

test('bootstrap yields between cold model, recovery, and render phases while the loader awaits completion', () => {
  assert.match(viewerSource, /async function bootstrapViewer\(data, viewerContext = \{\}\)/);
  assert.match(viewerSource, /await bootstrapYieldToBrowser\('bootstrapModel'\)/);
  assert.match(viewerSource, /await bootstrapYieldToBrowser\('bootstrapRestore'\)/);
  assert.match(viewerSource, /await bootstrapYieldToBrowser\('bootstrapRender'\)/);

  const manifestLoadStart = loaderSource.indexOf('async function loadManifest()');
  const manifestLoadEnd = loaderSource.indexOf('\n  if (form)', manifestLoadStart);
  assert.ok(manifestLoadStart >= 0 && manifestLoadEnd > manifestLoadStart);
  const manifestLoad = loaderSource.slice(manifestLoadStart, manifestLoadEnd);
  const docLoad = functionSource('loadDocMode', 'mountCommentsPanel');
  assert.match(manifestLoad, /await viewerApp\.bootstrapViewer\(payload/);
  assert.equal((docLoad.match(/await viewerApp\.bootstrapViewer\(/g) || []).length, 2);
  assert.equal((docLoad.match(/markViewerLoadingAudit\('bootstrapReturnedAt'\)/g) || []).length, 2);
});

test('cold scene prewarm checks reverse stacking against source records instead of virtual scene clones', () => {
  const helperStart = viewerSource.indexOf('function pageUsesReverseAutoLayoutStacking(');
  const helperEnd = viewerSource.indexOf('function buildPrototypePlaybackDocumentSceneNodes(', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = viewerSource.slice(helperStart, helperEnd);
  assert.match(helper, /pageNodeIds\.get\(page\?\.id\)/);
  assert.match(helper, /autoLayoutUsesFirstOnTop\(nodeById\.get\(nodeId\)\)/);
  assert.doesNotMatch(helper, /documentSceneNodes\.some/);
});

test('lightweight reveal milestones identify the readiness gate without node instrumentation', () => {
  const revealStart = viewerSource.indexOf('function waitForDocumentRevealReady(');
  const revealEnd = viewerSource.indexOf('function capturePageSwitchLoadingSnapshot(', revealStart);
  assert.ok(revealStart >= 0 && revealEnd > revealStart);
  const revealSource = viewerSource.slice(revealStart, revealEnd);
  for (const name of [
    'documentRevealPollStartedAt',
    'documentRevealFontReadyAt',
    'documentRevealResourcesSettledAt',
    'documentRevealVisualReadyAt',
    'documentRevealNavigationSettledAt',
    'documentRevealRasterSettledAt',
    'documentRevealReadyAt',
    'documentRevealTimedOutAt',
  ]) {
    assert.match(revealSource, new RegExp(`FigmaViewerLoadingAuditMark\\?\\.\\('${name}'`));
  }
});

test('first render exposes derive, markup, document, DOM, and transform boundaries', () => {
  const names = [
    'renderCanvasEnteredAt',
    'documentSceneBuildStartedAt',
    'documentSceneBuildReturnedAt',
    'sceneGraphSyncStartedAt',
    'sceneGraphSyncReturnedAt',
    'tileSpatialIndexStartedAt',
    'tileSpatialIndexReturnedAt',
    'documentSceneIdMapReturnedAt',
    'renderSceneDerivedAt',
    'documentMarkupStartedAt',
    'documentMarkupReturnedAt',
    'documentLayerDrawReturnedAt',
    'sceneStageDomStartedAt',
    'sceneStageDomReturnedAt',
    'sceneTransformReturnedAt',
    'renderCanvasReturnedAt',
  ];
  let previous = -1;
  for (const name of names) {
    const index = viewerSource.indexOf(`FigmaViewerLoadingAuditMark?.('${name}')`, previous + 1);
    assert.ok(index > previous, `${name} must follow the previous render phase`);
    previous = index;
  }
});

test('cold document markup exposes its owned synchronous subphases', () => {
  const names = [
    'documentMarkupFontRefreshDuration',
    'documentMarkupPreviewDuration',
    'documentMarkupNodeDuration',
    'documentMarkupSvgDuration',
    'documentMarkupOpacityScopeDuration',
    'documentMarkupOpacityScopeCount',
    'documentMarkupCompositeShadowScopeDuration',
    'documentMarkupCompositeShadowScopeCount',
    'documentMarkupScopeIndexDuration',
    'documentMarkupNodeLoopDuration',
    'documentMarkupNodeCount',
    'documentMarkupNodeEligibilityDuration',
    'documentMarkupNodeRenderClassDuration',
    'documentMarkupNodePaintDuration',
    'documentMarkupNodeActiveMaskDuration',
    'documentMarkupNodeAncestorClipDuration',
    'documentMarkupNodeCallCount',
    'documentMarkupNodeIneligibleCount',
    'documentMarkupNodeGpuTextSkipCount',
    'documentMarkupNodeRenderedCount',
    'documentMarkupNodeRenderedByteLength',
    'documentMarkupNodeRenderClassCounts',
    'documentMarkupNodeRenderOwnerCounts',
    'documentMarkupNodeRenderOwnerDurations',
    'documentMarkupNodeRenderOwnerByteLengths',
    'documentMarkupTextLineEntriesDuration',
    'documentMarkupTextPreludeDuration',
    'documentMarkupTextLinePresentationDuration',
    'documentMarkupTextStyleEntriesDuration',
    'documentMarkupTextDecorationEntriesDuration',
    'documentMarkupTextGlyphEntriesDuration',
    'documentMarkupTextGlyphPreludeDuration',
    'documentMarkupTextGlyphDecodedOutlinesDuration',
    'documentMarkupTextGlyphResultFinalizeDuration',
    'documentMarkupTextGlyphSynthesisDuration',
    'documentMarkupTextGlyphPriorNodeCallCount',
    'documentMarkupTextGlyphFreshNodeCallCount',
    'documentMarkupTextGlyphDecodedResultCount',
    'documentMarkupTextGlyphResultCount',
    'documentMarkupTextGlyphSynthesizedNodeCount',
    'documentMarkupTextGlyphPriorSynthesizedNodeCount',
    'documentMarkupTextGlyphFreshSynthesizedNodeCount',
    'documentMarkupTextGlyphSynthesisRequiredCharactersDuration',
    'documentMarkupTextGlyphSynthesisResolvedMapCloneDuration',
    'documentMarkupTextGlyphSynthesisNearestFaceDuration',
    'documentMarkupTextGlyphSynthesisLineLayoutDuration',
    'documentMarkupTextGlyphSynthesisBaselineDuration',
    'documentMarkupTextGlyphSynthesisOutputDuration',
    'documentMarkupTextGlyphSynthesisZeroMissingCount',
    'documentMarkupTextGlyphSynthesisOneMissingCount',
    'documentMarkupTextGlyphSynthesisRejectedMissingCount',
    'documentMarkupTextGlyphSynthesisClonedMapEntryCount',
    'documentMarkupTextGlyphSynthesisUniqueBaselineKeyCount',
    'documentMarkupTextGlyphSynthesisBaselineCacheHitCount',
    'documentMarkupTextGlyphSynthesisBaselineCacheMissCount',
    'documentMarkupTextLayoutDuration',
    'documentMarkupTextLayoutSetupDuration',
    'documentMarkupTextLayoutLinesDuration',
    'documentMarkupTextLayoutModeInputsDuration',
    'documentMarkupTextLayoutFontFamilyDuration',
    'documentMarkupTextLayoutMetricsDuration',
    'documentMarkupTextLayoutModeDuration',
    'documentMarkupTextLayoutPlacementPaintDuration',
    'documentMarkupTextLayoutClipAndStyleDuration',
    'documentMarkupTextDecodedMarkupDuration',
    'documentMarkupTextDecodedWrapDuration',
    'documentMarkupTextCallCount',
    'documentMarkupTextDecodedLineCount',
    'documentMarkupTextDecodedStyleSegmentCount',
    'documentMarkupTextDecodedDecorationCount',
    'documentMarkupTextDecodedGlyphCount',
    'documentMarkupTextDecodedMarkupNodeCount',
    'documentMarkupTextDecodedMarkupByteLength',
    'documentMarkupTextDecodedAffineCount',
    'documentMarkupTextDecodedSvgCount',
    'documentMarkupTextFontReadyDuration',
    'documentMarkupTextFontReadyCallCount',
    'documentMarkupTextLinePlacementDuration',
    'documentMarkupTextLinePlacementCallCount',
    'documentMarkupTextBaselineDuration',
    'documentMarkupTextBaselineCallCount',
    'documentMarkupTextAncestorClipDuration',
    'documentMarkupTextAncestorClipCallCount',
    'documentMarkupByteLength',
  ];
  for (const name of names) {
    assert.match(viewerSource, new RegExp(`FigmaViewerLoadingAuditMark\\('${name}'`));
  }
  assert.match(viewerSource, /auditLoading: window\.FigmaViewerLoadingAuditDetailed === true/);
});

test('cold document scene build exposes collect, expansion, and scene-map boundaries', () => {
  const expansionStart = viewerSource.indexOf('function collectRenderableDocumentNodes(');
  const expansionEnd = viewerSource.indexOf('function collectPageRenderableNodes(page)', expansionStart);
  const expansionSource = viewerSource.slice(expansionStart, expansionEnd);
  const collectStart = viewerSource.indexOf('function collectPageRenderableNodes(page)');
  const collectEnd = viewerSource.indexOf('function buildPageRenderableDocumentSceneNodes(page)', collectStart);
  const collectSource = viewerSource.slice(collectStart, collectEnd);
  const mapEnd = viewerSource.indexOf('function buildPrototypePlaybackDocumentSceneNodes(page)', collectEnd);
  const mapSource = viewerSource.slice(collectEnd, mapEnd);

  assert.ok(
    expansionStart >= 0
      && expansionEnd > expansionStart
      && collectStart >= 0
      && collectEnd > collectStart
      && mapEnd > collectEnd,
  );
  assert.ok(
    expansionSource.indexOf("FigmaViewerLoadingAuditMark?.('renderableExpansionStartedAt')")
      < expansionSource.indexOf("FigmaViewerLoadingAuditMark?.('renderableExpansionReturnedAt')"),
  );
  assert.match(expansionSource, /renderableInstanceMaterializeDuration/);
  assert.match(expansionSource, /renderableMaterializedNodeCount/);
  assert.match(expansionSource, /renderableMaterializeCloneDuration/);
  assert.match(expansionSource, /renderableMaterializeCloneNodeDuration/);
  assert.match(expansionSource, /renderableMaterializeCloneNodePreludeDuration/);
  assert.match(expansionSource, /renderableMaterializeCloneNodeEffectsDuration/);
  assert.match(expansionSource, /renderableMaterializeCloneNodeTransformDuration/);
  assert.match(expansionSource, /renderableMaterializeCloneNodeAssembleDuration/);
  assert.match(expansionSource, /renderableMaterializeComponentPropRefsDuration/);
  assert.match(
    viewerSource,
    /const clone = Object\.hasOwn\(source, '__proto__'\)\s*\? \{ \.\.\.source, \.\.\.cloneOverrides \}\s*: Object\.assign\(\{\}, source, cloneOverrides\);/,
  );
  assert.match(expansionSource, /renderableMaterializeEntriesDuration/);
  assert.match(expansionSource, /renderableMaterializeEntriesGeometryInputsDuration/);
  assert.match(expansionSource, /renderableMaterializeEntriesGeometryPlacementDuration/);
  assert.match(expansionSource, /renderableMaterializeEntriesGeometryBoxDuration/);
  assert.match(expansionSource, /renderableMaterializeEntriesGeometryBoundsDuration/);
  assert.match(expansionSource, /renderableMaterializeEntriesPlacementTransformCount/);
  assert.match(expansionSource, /renderableMaterializeEntriesLocalLayoutCount/);
  assert.match(expansionSource, /renderableMaterializeEntriesDerivedVectorCount/);
  assert.match(expansionSource, /renderableMaterializeEntriesAffineOwnedCount/);
  assert.match(expansionSource, /renderableMaterializeEntriesAffineBoundsCount/);
  assert.match(viewerSource, /function roundedInstanceAffineMatrix\(matrix\)/);
  assert.match(
    viewerSource,
    /clone\.absoluteTransform = roundedInstanceAffineMatrix\(materializedPlacementMatrix\);/,
  );
  assert.match(expansionSource, /renderableMaterializeEntriesPaintDuration/);
  assert.match(expansionSource, /renderableCandidateResolveFilterDuration/);
  assert.match(expansionSource, /renderableReusableMaterializedCandidateCount/);
  assert.match(expansionSource, /renderableMaterializeVisibilityDuration/);
  assert.match(expansionSource, /renderableMaterializeChildClipDuration/);
  assert.match(expansionSource, /renderableMaterializeChildClipOwnerCount/);
  assert.match(expansionSource, /renderableMaterializeNestedDataEntryCount/);
  assert.match(expansionSource, /renderableMaterializeNestedDataSetupDuration/);
  assert.match(expansionSource, /renderableMaterializeNestedDataLocalOverrideDuration/);
  assert.match(expansionSource, /renderableMaterializeNestedDataLocalDerivedDuration/);
  assert.match(expansionSource, /renderableMaterializeNestedDataInheritedDerivedDuration/);
  assert.match(expansionSource, /renderableMaterializeNestedDataInheritedOverrideDuration/);
  assert.match(expansionSource, /renderableMaterializeNestedDataInheritedDerivedScanCount/);
  assert.match(expansionSource, /renderableMaterializeNestedDataInheritedDerivedMatchCount/);
  assert.match(expansionSource, /renderableMaterializeNestedDataInheritedOverrideScanCount/);
  assert.match(expansionSource, /renderableMaterializeNestedDataInheritedOverrideMatchCount/);
  assert.match(
    expansionSource,
    /const reusableMaterializedCandidate = expandsInstance && candidate !== node;/,
  );
  assert.match(
    expansionSource,
    /reusableMaterializedCandidate\s*\? candidate\s*:\s*resolveNodeVariablePaints\(candidate\)/,
  );
  assert.ok(
    expansionSource.indexOf("FigmaViewerLoadingAuditMark?.('renderableSortStartedAt')")
      < expansionSource.indexOf("FigmaViewerLoadingAuditMark?.('renderableSortReturnedAt')"),
  );
  assert.match(expansionSource, /renderableSortMovedCount/);
  assert.ok(
    collectSource.indexOf("FigmaViewerLoadingAuditMark?.('pageDocumentCollectStartedAt')")
      < collectSource.indexOf("FigmaViewerLoadingAuditMark?.('pageDocumentCollectReturnedAt')"),
  );
  assert.ok(
    collectSource.indexOf("FigmaViewerLoadingAuditMark?.('renderableDocumentCollectStartedAt')")
      < collectSource.indexOf("FigmaViewerLoadingAuditMark?.('renderableDocumentCollectReturnedAt')"),
  );
  assert.ok(
    mapSource.indexOf("FigmaViewerLoadingAuditMark?.('documentSceneMapStartedAt')")
      < mapSource.indexOf("FigmaViewerLoadingAuditMark?.('documentSceneMapReturnedAt')"),
  );
  assert.match(mapSource, /documentSceneMapVisibleRectDuration/);
  assert.match(mapSource, /documentSceneMapLazyCoarseCount/);
  assert.match(mapSource, /sceneDocumentCoarseWorldBounds\(node\)/);
  assert.match(mapSource, /boundsPrecision: 'coarse'/);
  assert.match(mapSource, /const sceneMapClipRectCache = new WeakMap\(\)/);
  assert.match(mapSource, /clipRectForNode: sceneMapClipRectForNode/);
  assert.match(mapSource, /documentSceneMapSceneGraphBoundsDuration/);
  assert.match(mapSource, /documentSceneMapClipRectCacheHitCount/);
  assert.match(mapSource, /documentSceneMapClipRectCacheMissCount/);
  assert.match(mapSource, /documentSceneMapClipRectNativeLineCount/);
  assert.match(mapSource, /documentSceneMapClipRectConnectorCount/);
  assert.match(mapSource, /documentSceneMapClipRectAffineCount/);
  assert.match(mapSource, /documentSceneMapClipRectPlainCount/);
  assert.match(mapSource, /documentSceneMapInheritedRectDuration/);
  assert.match(mapSource, /documentSceneMapInheritedTransformCount/);
  assert.match(mapSource, /documentSceneMapRenderClassDuration/);
  assert.match(mapSource, /documentSceneMapVectorWrapperShapeKindCallCount/);
  assert.match(mapSource, /documentSceneMapVectorWrapperShapeKindNodeCacheHitCount/);
  assert.match(mapSource, /documentSceneMapVectorWrapperShapeKindKeyCacheHitCount/);
  assert.match(mapSource, /documentSceneMapVectorWrapperShapeKindComputeCount/);
  assert.match(mapSource, /documentSceneMapDisplayRectFallbackCount/);
  assert.match(mapSource, /documentSceneMapDisplayRectFallbackDuration/);
  assert.match(mapSource, /documentSceneMapVisibleRectBaseDuration/);
  assert.match(mapSource, /documentSceneMapVisibleRectClipDuration/);
  assert.match(mapSource, /documentSceneMapVisibleRectClipCount/);
  assert.match(mapSource, /documentSceneMapVisibleRectVectorDuration/);
  assert.match(mapSource, /documentSceneMapVisibleRectVectorCallCount/);
  assert.match(mapSource, /documentSceneMapVisibleRectVectorSkipCount/);
  assert.match(mapSource, /documentSceneMapVisibleRectVectorHitCount/);
  assert.match(mapSource, /documentSceneMapVectorWorldRenderPathsDuration/);
  assert.match(mapSource, /documentSceneMapVectorWorldFillPathFallbackDuration/);
  assert.match(mapSource, /documentSceneMapVectorWorldStrokePathsDuration/);
  assert.match(mapSource, /documentSceneMapVectorFallbackVisibleStrokeDuration/);
  assert.match(mapSource, /documentSceneMapVectorFallbackInflationDuration/);
  assert.match(mapSource, /documentSceneMapVectorFallbackInflationCallCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationClosedBoundaryDuration/);
  assert.match(mapSource, /documentSceneMapVectorInflationEligibilityDuration/);
  assert.match(mapSource, /documentSceneMapVectorInflationEligibleCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationFillBoundsDuration/);
  assert.match(mapSource, /documentSceneMapVectorInflationStrokeBoundsDuration/);
  assert.match(mapSource, /documentSceneMapVectorInflationStrokePathCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationStrokePathMaxCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationStrokeUniqueArrayCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationStrokeUniquePathObjectCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationStrokeUniqueSvgPathCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationPathBoundsCacheHitDuration/);
  assert.match(mapSource, /documentSceneMapVectorInflationPathBoundsCacheHitCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationPathBoundsCacheMissDuration/);
  assert.match(mapSource, /documentSceneMapVectorInflationPathBoundsCacheMissCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationPathBoundsTokenCount/);
  assert.match(mapSource, /documentSceneMapVectorInflationOutsetMathDuration/);
  assert.match(mapSource, /documentSceneMapVectorWorldLocalBoundsDuration/);
  assert.match(mapSource, /documentSceneMapVectorWorldProjectionDuration/);
  assert.match(mapSource, /documentSceneMapVectorLocalStrokePathsDuration/);
  assert.match(mapSource, /documentSceneMapVectorLocalPathBoundsDuration/);
  assert.match(mapSource, /documentSceneMapVectorLocalEffectOutsetsDuration/);
  assert.match(mapSource, /documentSceneMapVisibleRectBoxDuration/);
  assert.match(mapSource, /documentSceneMapVisibleRectBoxFallbackCount/);
});

test('page document collection reuses one ordered visible-node view per revision', () => {
  const collectStart = viewerSource.indexOf('function collectPageDocumentNodes(page)');
  const collectEnd = viewerSource.indexOf('function renderableInstanceExpansionBudget(', collectStart);
  const clearStart = viewerSource.indexOf('function clearDerivedNodeCaches(options = {})');
  const clearEnd = viewerSource.indexOf('function finalizeInteractiveDerivedCaches()', clearStart);
  assert.ok(collectStart >= 0 && collectEnd > collectStart);
  assert.ok(clearStart >= 0 && clearEnd > clearStart);
  const collect = viewerSource.slice(collectStart, collectEnd);
  const clear = viewerSource.slice(clearStart, clearEnd);

  assert.match(collect, /orderedVisiblePageDocumentNodesCache\.get\(pageId\)/);
  assert.match(collect, /if \(cached\) return cached;/);
  assert.match(collect, /orderedVisiblePageDocumentNodesCache\.set\(pageId, collected\)/);
  assert.match(clear, /orderedVisiblePageDocumentNodesCache\.clear\(\)/);
});

test('DOM text promotion avoids offscreen font work and redundant scene sorting', () => {
  const start = viewerSource.indexOf('function collectDocumentDomTextOverlaySceneNodes(');
  const end = viewerSource.indexOf('function renderDocumentDomTextOverlayMarkup(', start);
  assert.ok(start >= 0 && end > start);
  const source = viewerSource.slice(start, end);

  assert.match(source, /viewportWorldBounds && worldRect && !queryRectsIntersect\(worldRect, viewportWorldBounds\)/);
  assert.match(source, /const coarseWorldRect = sceneNode\?\.visibleWorldBounds \|\| sceneNode\?\.worldBounds/);
  assert.ok(
    source.indexOf('!queryRectsIntersect(coarseWorldRect, viewportWorldBounds)')
      < source.indexOf('nodeEffectivelyVisible(node)'),
    'coarse viewport culling must happen before inherited visibility and mask walks',
  );
  assert.match(source, /const textCandidate = node\.type === 'TEXT'/);
  assert.match(source, /textCandidate\s*&& documentDomTextOverlayEligible/);
  assert.match(source, /if \(!paintOrderMonotonic\) \{\s*orderedEntries\.sort/);
});

test('first-render preview audit separates backdrop safety and atomic promotion work', () => {
  assert.match(viewerSource, /renderSceneBackdropSafetyDuration/);
  assert.match(viewerSource, /renderSceneBackdropPromotionDuration/);
  assert.match(viewerSource, /renderSceneBackdropPromotionSourceCount/);
  assert.match(viewerSource, /renderSceneBackdropPromotionCount/);
  assert.match(viewerSource, /renderSceneBackdropPromotionCandidateDiscoveryDuration/);
  assert.match(viewerSource, /renderSceneBackdropPromotionSweepDuration/);
  assert.match(viewerSource, /renderSceneBackdropPromotionRasterOwnerCheckCount/);
  assert.match(viewerSource, /renderSceneBackdropPromotionCoarseRectCount/);
  assert.match(viewerSource, /renderSceneBackdropPromotionCandidateQueryCount/);
  assert.match(viewerSource, /renderSceneBackdropPromotionQueriedOwnerCount/);
  assert.match(viewerSource, /collectSceneDocumentBackdropBlendCanvasPaintPromotions/);
  assert.match(viewerSource, /renderScenePreviewPhaseDuration/);
});

test('asset batching waits only for resources requested by the active page', () => {
  const start = viewerSource.indexOf('function sceneDocumentAssetsPending(');
  const end = viewerSource.indexOf('function readSceneDocumentBlobAsDataUrl(', start);
  assert.ok(start >= 0 && end > start);
  const source = viewerSource.slice(start, end);
  assert.match(source, /sceneDocumentPendingAssetCount\(pageId\) > 0/);
  assert.doesNotMatch(source, /for \(const record of sceneDocumentAssetCache\.values\(\)\)/);
});

test('full-page raster scale enforces its pixel ceiling on very large documents', () => {
  const start = viewerSource.indexOf('function sceneDocumentRasterScale(bounds)');
  const end = viewerSource.indexOf('// --- Document tiling', start);
  assert.ok(start >= 0 && end > start);
  const source = viewerSource.slice(start, end);
  assert.match(source, /const maxScale = Math\.sqrt\(sceneDocumentRasterPixelBudget \/ area\)/);
  assert.doesNotMatch(source, /Math\.max\(Math\.sqrt\(SCENE_DOCUMENT_MAX_PIXELS \/ area\), 0\.5\)/);
  assert.doesNotMatch(source, /SCENE_DOCUMENT_RASTER_SCALE_HYSTERESIS\)\), 0\.5\)/);
});

test('scene-map visible bounds skip vector work only when vector data is absent', () => {
  const visibleStart = viewerSource.indexOf('function visibleRectForNode(');
  const visibleEnd = viewerSource.indexOf('function displayRectForNode(', visibleStart);
  assert.ok(visibleStart >= 0 && visibleEnd > visibleStart);
  const visibleSource = viewerSource.slice(visibleStart, visibleEnd);
  const vectorGuard = visibleSource.indexOf('else if (hasVectorData(node))');
  const vectorBounds = visibleSource.indexOf('visibleRect = vectorRenderableWorldRect(node, auditTimings)');
  const boxFallback = visibleSource.indexOf('if (!connector && !visibleRect)');
  assert.ok(vectorGuard >= 0 && vectorBounds > vectorGuard && boxFallback > vectorBounds);
  assert.match(visibleSource, /auditTimings\.vectorSkipCount \+= 1/);
});

test('vector-wrapper identity cache shares derived-cache invalidation', () => {
  assert.match(viewerSource, /let vectorWrapperShapeKindNodeCache = new WeakMap\(\)/);
  const classifierStart = viewerSource.indexOf('function vectorWrapperPaintShapeKind(');
  const classifierEnd = viewerSource.indexOf('function boxBackedVectorNode(', classifierStart);
  const classifierSource = viewerSource.slice(classifierStart, classifierEnd);
  assert.match(classifierSource, /vectorWrapperShapeKindNodeCache\.has\(node\)/);
  assert.match(classifierSource, /const shapeSourceId = node\.sourceNodeId \|\| node\.id \|\| ''/);
  assert.match(classifierSource, /vectorWrapperShapeKindNodeCache\.set\(node, cachedShapeKind\)/);
  assert.match(classifierSource, /vectorWrapperShapeKindNodeCache\.set\(node, shapeKind\)/);
  const invalidationStart = viewerSource.indexOf('function clearDerivedNodeCaches(');
  const invalidationEnd = viewerSource.indexOf('function finalizeInteractiveDerivedCaches(', invalidationStart);
  const invalidationSource = viewerSource.slice(invalidationStart, invalidationEnd);
  assert.match(invalidationSource, /vectorWrapperShapeKindCache\.clear\(\)/);
  assert.match(invalidationSource, /vectorWrapperShapeKindNodeCache = new WeakMap\(\)/);
});

test('nested instance inherited path prefix is computed once per composition', () => {
  const composeStart = viewerSource.indexOf('function composeNestedInstanceData(');
  const composeEnd = viewerSource.indexOf('function remapPrototypePlaybackInstanceData(', composeStart);
  assert.ok(composeStart >= 0 && composeEnd > composeStart);
  const composeSource = viewerSource.slice(composeStart, composeEnd);
  assert.equal((composeSource.match(/guidPathKey\(baseOverridePath\)/g) || []).length, 1);
  assert.match(composeSource, /const basePathKey = guidPathKey\(baseOverridePath\)/);
  assert.equal(
    (composeSource.match(/instanceEntryWithinBasePathKey\(entry\.pathKey, basePathKey\)/g) || []).length,
    2,
  );
});

test('freshly rebased nested-instance entries avoid a second deep clone on first insertion', () => {
  const addStart = viewerSource.indexOf('function addInstanceEntryToMap(');
  const rebaseStart = viewerSource.indexOf('function rebaseInstanceEntryForNestedInstance(', addStart);
  const composeStart = viewerSource.indexOf('function composeNestedInstanceData(', rebaseStart);
  const composeEnd = viewerSource.indexOf('function remapPrototypePlaybackInstanceData(', composeStart);
  assert.ok(addStart >= 0 && rebaseStart > addStart && composeStart > rebaseStart && composeEnd > composeStart);

  const addSource = viewerSource.slice(addStart, rebaseStart);
  const composeSource = viewerSource.slice(composeStart, composeEnd);
  assert.match(addSource, /function addInstanceEntryToMap\(map, entry, entryOwned = false\)/);
  assert.match(addSource, /!existingEntry && entryOwned\s*\? entry\s*:\s*mergeInstanceEntry\(existingEntry, entry\)/);
  assert.equal(
    (composeSource.match(/rebaseInstanceEntryForNestedInstance\([\s\S]*?\),\s*true,\s*\);/g) || []).length,
    2,
  );
  assert.match(
    composeSource,
    /addInstanceEntryToMap\(combined\.derivedByPath, entry\);[\s\S]*?addInstanceEntryToMap\(combined\.overrideByPath, entry\);/,
  );
});

test('scene font-family CSS values are cached until the font catalog is rebuilt', () => {
  assert.match(viewerSource, /sceneFamilyCssValues: new Map\(\)/);
  const catalogStart = viewerSource.indexOf('function buildFontCatalog(');
  const familyValueStart = viewerSource.indexOf('function sceneFontFamilyCssValue(', catalogStart);
  const familyValueEnd = viewerSource.indexOf('function sceneDocumentFontStyleMarkup(', familyValueStart);
  assert.ok(catalogStart >= 0 && familyValueStart > catalogStart && familyValueEnd > familyValueStart);
  const catalogSource = viewerSource.slice(catalogStart, familyValueStart);
  const familyValueSource = viewerSource.slice(familyValueStart, familyValueEnd);
  assert.match(catalogSource, /sceneDocumentFontState\.sceneFamilyCssValues\.clear\(\)/);
  assert.match(familyValueSource, /sceneDocumentFontState\.sceneFamilyCssValues\.has\(primary\)/);
  assert.match(familyValueSource, /sceneDocumentFontState\.sceneFamilyCssValues\.get\(primary\)/);
  assert.match(familyValueSource, /sceneDocumentFontState\.sceneFamilyCssValues\.set\(primary, cssValue\)/);
});

test('glyph loading audit preserves the production glyph-owner signature', () => {
  assert.match(viewerSource, /function sceneTextDecodedGlyphEntries\(node\)/);
  assert.match(viewerSource, /function sceneTextDecodedGlyphEntriesWithAudit\(node, auditTimings\)/);
  assert.match(
    viewerSource,
    /try \{\s*return sceneTextDecodedGlyphEntries\(node\);\s*\} finally \{\s*sceneTextDecodedGlyphActiveAuditTimings = previousAuditTimings;/,
  );
});

test('loading audit stays disabled in production and keeps milestone probes lightweight', () => {
  assert.match(
    loaderSource,
    /const VIEWER_LOADING_AUDIT_MODE = \(\(\) => \{\s*if \(IS_PRODUCTION_BUILD\) return false;/,
  );
  assert.match(loaderSource, /params\.get\('audit'\) === '1'\) return 'detailed'/);
  assert.match(loaderSource, /params\.get\('figmigLoadAudit'\) === '1'\) return 'milestones'/);
  assert.match(loaderSource, /const VIEWER_LOADING_AUDIT_ENABLED = !!VIEWER_LOADING_AUDIT_MODE/);
  assert.match(
    loaderSource,
    /window\.FigmaViewerLoadingAuditDetailed = VIEWER_LOADING_AUDIT_MODE === 'detailed'/,
  );
  assert.match(
    viewerSource,
    /const auditLoading = window\.FigmaViewerLoadingAuditDetailed === true/,
  );
  assert.match(
    viewerSource,
    /const auditSceneMap = window\.FigmaViewerLoadingAuditDetailed === true/,
  );
  assert.match(
    viewerSource,
    /const sceneDocumentLazyBoundsEnabled = \(\(\) => \{[\s\S]*performanceAuditBeaconEnabled[\s\S]*get\('sceneBounds'\) === 'eager'/,
  );
  assert.match(
    loaderSource,
    /Object\.prototype\.hasOwnProperty\.call\(loadingSkeleton\.dataset, name\)\) return;/,
  );
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import { createSelectionStateUtils } from './selection-state-utils.js';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const selectionSource = readFileSync(
  new URL('./selection-state-utils.js', import.meta.url),
  'utf8',
);
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const videosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return source.slice(start, end);
}

test('registered iOS and Videos manifests lock large Canvas scheduling fixtures', () => {
  const iosPage = iosManifest.pages.find((page) => page.id === '5:54');
  const videosPage = videosManifest.pages.find((page) => page.id === '0:2');

  assert.deepEqual(
    {
      source: iosManifest.sourceFile,
      totalNodes: iosManifest.nodes.length,
      page: [iosPage?.name, iosPage?.nodeCount, iosPage?.bounds, iosPage?.topLevelIds?.length],
    },
    {
      source: 'iOS 16 UI Kit for Figma (Community).fig',
      totalNodes: 8267,
      page: ['🧱 Components', 5359, { x: 0, y: 0, w: 32683, h: 10212 }, 26],
    },
  );
  assert.deepEqual(
    {
      source: videosManifest.sourceFile,
      totalNodes: videosManifest.nodes.length,
      page: [videosPage?.name, videosPage?.nodeCount, videosPage?.bounds, videosPage?.topLevelIds?.length],
    },
    {
      source: 'Videos in prototypes playground (Community).fig',
      totalNodes: 3314,
      page: ['Internal Only Canvas', 1182, { x: 0, y: -386, w: 5846, h: 6896 }, 56],
    },
  );
});

test('two thousand rapid selections on the 5,359-node iOS page remain chrome-only', () => {
  const page = iosManifest.pages.find((entry) => entry.id === '5:54');
  const pageNodes = iosManifest.nodes.filter((node) => node.pageId === page.id);
  const nodeById = new Map(pageNodes.map((node) => [node.id, node]));
  const layerTree = {
    byId: new Map(pageNodes.map((node) => [node.id, {
      layerSelectionKind: 'document',
      layerSelectionTargetId: node.id,
    }])),
  };
  const state = {
    pageId: page.id,
    sidebarTab: 'layers',
    selectedId: null,
    selectedLayerTreeId: null,
    selectedLayerTreeIds: [],
    activeLocalObjectId: null,
  };
  const calls = {
    chrome: 0,
    fullCanvas: 0,
    inspector: 0,
    layers: 0,
    toolbar: 0,
    accessibility: 0,
    audit: 0,
  };
  const selection = createSelectionStateUtils({
    state,
    el: {},
    buildLayerTreeForPage: () => layerTree,
    currentPage: () => page,
    nodeById,
    documentNodeSelectableForMove: () => true,
    localObjectIdFromLayerTreeId: () => '',
    localObjectForId: () => null,
    clearSelectionHitCycle: () => {},
    expandSelectionTrail: () => {},
    expandLayerSelectionTrail: () => {},
    localObjectLookupForPage: () => new Map(),
    localObjectSelectableForMove: () => false,
    renderSidebarPanel: () => {
      calls.layers += 1;
    },
    updateLayerSelectionDom: () => {
      calls.layers += 1;
    },
    renderQuickToolbar: () => {
      calls.toolbar += 1;
    },
    refreshSelectionChromeFast: () => {
      calls.chrome += 1;
      return true;
    },
    renderInspector: () => {
      calls.inspector += 1;
    },
    renderCanvas: () => {
      calls.fullCanvas += 1;
    },
    layerTreeLocalId: (id) => `local-${id}`,
    seedExpanded: () => {},
    selectionController: { commit: () => true },
    clearEditorSelectionCommand: () => true,
    publishSelectionAudit: () => {
      calls.audit += 1;
    },
    publishCollaborationSelection: () => {},
    syncCanvasApplicationAccessibility: () => {
      calls.accessibility += 1;
    },
  });

  assert.equal(pageNodes.length, 5359);
  const iterations = 2000;
  const startedAt = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    const previousSelectionState = selection.captureInspectorSelectionState();
    const node = pageNodes[index % pageNodes.length];
    state.selectedId = node.id;
    state.selectedLayerTreeId = node.id;
    state.selectedLayerTreeIds = [node.id];
    selection.syncSelectionSurfaces({ previousSelectionState });
  }
  const elapsedMs = performance.now() - startedAt;

  assert.equal(calls.chrome, iterations);
  assert.equal(calls.fullCanvas, 0);
  assert.equal(calls.inspector, iterations);
  assert.equal(calls.layers, iterations);
  assert.equal(calls.toolbar, iterations);
  assert.equal(calls.accessibility, iterations);
  assert.equal(calls.audit, iterations);
  assert.ok(
    elapsedMs < 1000,
    `2,000 rapid chrome-only selections exceeded 1s (${elapsedMs.toFixed(1)}ms)`,
  );
});

test('interactive pan and zoom avoid scene rebuilds and defer full-raster quality rebases', () => {
  const transform = sourceBetween(
    viewerSource,
    'function updateSceneTransform(options = {})',
    'function commitSceneCameraTransformStats(',
  );
  const transformOnlyZoom = sourceBetween(
    transform,
    'if (transformOnlyZoom) {',
    'if (\n        deferSceneRefresh &&',
  );
  const transformOnlyPan = sourceBetween(
    transform,
    'if (\n        deferSceneRefresh &&',
    "commitSceneCameraTransformStats(transformStats, 'deferred-transform-only'",
  );
  const defaultTransform = sourceBetween(
    transform,
    "commitSceneCameraTransformStats(transformStats, 'deferred-transform-only'",
    'commitSceneCameraTransformStats(\n',
  );
  const retainedRasterComposite = sourceBetween(
    viewerSource,
    'function compositeSceneDocumentLayerFromDrawnViewport(options = {})',
    'function drawSceneDocumentLayer(options = {})',
  );
  const pan = sourceBetween(
    viewerSource,
    'function panViewportBy(deltaX, deltaY, options = {})',
    'function primaryPointerInteractionId()',
  );
  const zoom = sourceBetween(
    viewerSource,
    'function setZoomScale(nextScale, clientX, clientY, options = {})',
    'function zoomAt(clientX, clientY, factor, options = {})',
  );

  assert.match(pan, /deferTilePan = useDocumentTiles/);
  assert.match(pan, /updateSceneTransform\(\{/);
  assert.doesNotMatch(pan, /renderCanvas\(/);
  assert.match(transformOnlyZoom, /drawSceneDocumentLayer\(\{[\s\S]*compositeOnly: true/);
  assert.match(transformOnlyZoom, /compositeSceneDocumentLayerFromDrawnViewport\(\{ allowPartialCoverage: true \}\)/);
  assert.match(transformOnlyZoom, /scheduleSceneDocumentCompositeTransform\(\{ allowPartialCoverage: true \}\)/);
  assert.doesNotMatch(transformOnlyZoom, /maxCompositeScaleDrift/);
  assert.doesNotMatch(transformOnlyZoom, /interactiveZoomRebase/);
  assert.match(transformOnlyZoom, /drawSceneChromeLayer\(\)/);
  assert.doesNotMatch(transformOnlyZoom, /renderCanvas\(/);
  assert.match(transformOnlyPan, /drawSceneDocumentLayer\(\{[\s\S]*compositeOnly: true/);
  assert.match(transformOnlyPan, /drawSceneChromeLayer\(\)/);
  assert.doesNotMatch(transformOnlyPan, /renderCanvas\(/);
  assert.match(defaultTransform, /compositeOnly: deferSceneRefresh/);
  assert.match(defaultTransform, /if \(options\.deferSceneDocumentRasterRefresh !== true\) \{\s*drawSceneDocumentLayer\(/);
  assert.match(
    defaultTransform,
    /allowPartialCoverage: options\.allowPartialCoverage === true \|\| \(deferSceneRefresh && useDocumentTiles\)/,
  );
  assert.doesNotMatch(defaultTransform, /renderCanvas\(/);
  assert.match(retainedRasterComposite, /sceneDocumentNavigationCompositeTransform\(\{/);
  assert.match(retainedRasterComposite, /sceneDocumentNavigationCanvasCoversViewport\(\{/);
  assert.match(retainedRasterComposite, /sceneDocumentNavigationScaleRatioPreservesQuality\(/);
  assert.match(retainedRasterComposite, /roundScaleMetric\(navigationTransform\.translateX\)/);
  assert.match(retainedRasterComposite, /scale\(\$\{compositeScale\}\)/);
  assert.doesNotMatch(retainedRasterComposite, /roundMetric\(scaleRatio/);
  assert.match(retainedRasterComposite, /return false;/);
  assert.match(retainedRasterComposite, /style\.transform = `translate\(/);
  assert.match(
    zoom,
    /options\.deferSceneRefresh !== true[\s\S]*!\(useDocumentTiles && options\.interactiveZoom === true\)[\s\S]*renderCanvas\(/,
  );
});

test('settled full-page raster navigation restores normal overscan without rebuilding the scene', () => {
  const rasterRebase = sourceBetween(
    viewerSource,
    'function rebaseSettledSceneDocumentNavigationFromCurrentRaster()',
    'function commitSceneDocumentNavigationSettleRefresh()',
  );
  const settleCommit = sourceBetween(
    viewerSource,
    'function commitSceneDocumentNavigationSettleRefresh()',
    'function pauseSceneDocumentTileBackfillForInteraction',
  );

  assert.match(rasterRebase, /useDocumentTiles[\s\S]*sceneDocumentRasterMatchesSnapshot\(\)[\s\S]*sceneDocumentLayerHasCurrentPageCanvas\(\)/);
  assert.match(
    rasterRebase,
    /drawSceneDocumentLayer\(\{[\s\S]*allowRasterRefresh: false,[\s\S]*compositeOnly: false,[\s\S]*preserveCurrentCanvasOnPendingRaster: true/,
  );
  // Settling must retain the regular pan margin; the smaller live-zoom crop
  // exhausts coverage on the next gesture and forces repeated replenishment.
  assert.doesNotMatch(rasterRebase, /interactiveZoomRebase:\s*true/);
  assert.match(rasterRebase, /sceneDocumentRasterCanvasHasCurrentImage\(\)/);
  assert.doesNotMatch(rasterRebase, /renderCanvas\(/);
  assert.match(settleCommit, /rebaseSettledSceneDocumentNavigationFromCurrentRaster\(\)/);
  assert.match(settleCommit, /scheduleCanvasRender\(\{[\s\S]*forceFull: true/);
});

test('selection changes repaint chrome before considering a full Canvas render', () => {
  const surfaces = sourceBetween(
    selectionSource,
    'function syncSelectionSurfaces(options = {})',
    'function focusLocalObjectSelection(',
  );
  const chrome = sourceBetween(
    viewerSource,
    'function refreshSelectionChromeFast(options = {})',
    'function liveDesignFieldForTarget(',
  );

  assert.match(
    surfaces,
    /options\.fullCanvas === true \|\| mustConsumePendingCenter[\s\S]*refreshSelectionChromeFast\(\{ skipInspector: true \}\)[\s\S]*renderCanvas\(false, canvasOptions\)/,
  );
  assert.match(chrome, /drawSceneChromeLayer\(\)/);
  assert.match(chrome, /updateRenderHostOverlayOnly\(\)/);
  assert.doesNotMatch(chrome, /renderCanvas\(/);
});

test('Canvas frame scheduling coalesces repeated requests into one pending owner', () => {
  const canvasSchedule = sourceBetween(
    viewerSource,
    'function scheduleCanvasRender(options = {})',
    'function scheduleSceneDocumentAssetRefresh(options = {})',
  );
  const layerSchedule = sourceBetween(
    viewerSource,
    'function scheduleSceneDocumentLayerDraw(options = {})',
    'function cancelCanvasRenderSchedulingForPageSwitch()',
  );
  const interactiveSchedule = sourceBetween(
    viewerSource,
    'function scheduleInteractiveSceneRefresh(',
    '// Coalesced next-frame canvas render.',
  );

  assert.match(canvasSchedule, /if \(pendingCanvasRenderFrame\) \{\s*return;/);
  assert.equal((canvasSchedule.match(/window\.requestAnimationFrame\(/g) || []).length, 1);
  assert.equal((canvasSchedule.match(/renderCanvas\(false,/g) || []).length, 1);
  assert.match(layerSchedule, /if \(pendingSceneDocumentLayerFrame\) \{\s*return;/);
  assert.equal((layerSchedule.match(/window\.requestAnimationFrame\(/g) || []).length, 1);
  assert.match(interactiveSchedule, /clearInteractiveSceneRefresh\(\)/);
  assert.equal((interactiveSchedule.match(/window\.setTimeout\(/g) || []).length, 1);
});

test('asset completions use one trailing batch with a bounded bootstrap deadline', () => {
  const assetResolver = sourceBetween(
    viewerSource,
    'const documentAssetResolver = createDocumentAssetResolver({',
    'documentAssetResolver.registerNodes(nodes);',
  );
  const assetSchedule = sourceBetween(
    viewerSource,
    'function scheduleSceneDocumentAssetRefresh(options = {})',
    'function cancelSceneDocumentAssetRefreshBatch()',
  );
  const cancelAssetSchedule = sourceBetween(
    viewerSource,
    'function cancelSceneDocumentAssetRefreshBatch()',
    'function scheduleSceneDocumentNodeImageRefresh(',
  );
  const renderCanvas = sourceBetween(
    viewerSource,
    'function renderCanvas(forceFit = false, options = {})',
    'function render(forceFit = false, canvasOptions = {})',
  );

  assert.match(assetSchedule, /window\.clearTimeout\(sceneDocumentAssetRefreshTimer\)/);
  assert.match(assetSchedule, /document\.body\.classList\.contains\('viewer-ready'\)[\s\S]*\? 320[\s\S]*: 2_400/);
  assert.match(assetSchedule, /sceneDocumentAssetsPending\(\)[\s\S]*resolverState\.inFlight[\s\S]*resolverState\.pendingCount > 0/);
  assert.match(assetSchedule, /performance\.now\(\) - sceneDocumentAssetRefreshFirstQueuedAt < maxBatchWaitMs/);
  assert.match(assetSchedule, /const requiresMarkupRebuild = sceneDocumentAssetRefreshRequiresMarkupRebuild/);
  assert.match(assetSchedule, /if \(requiresMarkupRebuild\) \{[\s\S]*scheduleCanvasRender\(\{/);
  assert.match(assetSchedule, /else \{[\s\S]*scheduleSceneDocumentLayerDraw\(\{/);
  assert.match(assetSchedule, /reason: 'asset-byte-raster-refresh'/);
  assert.match(assetResolver, /scheduleSceneDocumentAssetRefresh\(\{ requiresMarkupRebuild: true \}\)/);
  assert.match(cancelAssetSchedule, /window\.clearTimeout\(sceneDocumentAssetRefreshTimer\)/);
  assert.match(cancelAssetSchedule, /sceneDocumentAssetRefreshFirstQueuedAt = 0/);
  assert.match(cancelAssetSchedule, /sceneDocumentAssetRefreshRequiresMarkupRebuild = false/);
  assert.match(renderCanvas, /cancelSceneDocumentAssetRefreshBatch\(\)/);
  assert.match(assetResolver, /const affectedPageIds = new Set\(/);
  assert.match(assetResolver, /const activePageAffected = !affectedPageIds\.size \|\| affectedPageIds\.has\(state\.pageId\)/);
  assert.match(assetResolver, /if \(!activePageAffected && !affectedSceneOwners\.size\) \{\s*return;/);
  assert.match(assetResolver, /const activeSnapshot = sceneDocumentSnapshot\?\.pageId === state\.pageId/);
  assert.match(assetResolver, /if \(!activeSnapshot\) \{[\s\S]*?return;/);
  assert.match(assetResolver, /activeMarkupReferencesChange/);
  assert.match(assetResolver, /activeMarkup\.includes\(String\(url\)\.replaceAll\('&', '&amp;'\)\)/);
});

test('full-page raster readiness does not masquerade as interactive navigation', () => {
  const firstPaint = sourceBetween(
    viewerSource,
    'function markFirstDocumentCanvasPainted()',
    'function firstDocumentCanvasPaintReady()',
  );
  const fontReady = sourceBetween(
    viewerSource,
    'function publishSceneDocumentFontLoad({',
    'function refreshSceneDocumentFonts()',
  );

  assert.match(firstPaint, /if \(useDocumentTiles\) \{\s*markSceneDocumentNavigationActive\(/);
  assert.match(fontReady, /useDocumentTiles[\s\S]*renderDeriveCache\?\.documentTileBuckets[\s\S]*markSceneDocumentNavigationActive\(/);
  assert.match(
    fontReady,
    /!useDocumentTiles[\s\S]*drawSceneDocumentLayer\(\{[\s\S]*reason: lateExact \? 'font-late-exact-reraster' : 'font-ready-reraster'/,
  );
});

test('mock to WASM invalidation rebuilds only GPU-owned documents', () => {
  const ensureHost = sourceBetween(
    viewerSource,
    "function ensureRenderHost(kind = 'base')",
    'function renderHostHash(value)',
  );
  const rasterOnlyBranch = sourceBetween(
    ensureHost,
    'const gpuDocumentOwnsVisual = !!(',
    'renderHosts[kind] = host;',
  );

  assert.match(rasterOnlyBranch, /documentVisualReady === true[\s\S]*documentPartialVisualReady === true/);
  assert.match(rasterOnlyBranch, /if \(gpuDocumentOwnsVisual\) \{[\s\S]*scheduleCanvasRender\(\{/);
  assert.match(rasterOnlyBranch, /updateRenderHost\(gpuSceneSnapshot\)/);
  assert.ok(
    rasterOnlyBranch.indexOf('scheduleCanvasRender({')
      < rasterOnlyBranch.indexOf('updateRenderHost(gpuSceneSnapshot)'),
    'raster-only host invalidation must reuse the retained snapshot after the GPU-only rebuild branch',
  );
});

test('page switch cancels prior-page Canvas scheduling without clearing visible pixels', () => {
  const cancel = sourceBetween(
    viewerSource,
    'function cancelCanvasRenderSchedulingForPageSwitch()',
    'function clearTextAtlasState(',
  );
  const pageSwitch = sourceBetween(
    viewerSource,
    'function switchToPage(pageId, options = {})',
    'function createPageCommand(',
  );

  assert.match(cancel, /clearInteractiveSceneRefresh\(\)/);
  assert.match(cancel, /cancelSceneDocumentCompositeTransform\(\)/);
  assert.match(cancel, /window\.cancelAnimationFrame\(pendingCanvasRenderFrame\)/);
  assert.match(cancel, /pendingCanvasRenderOptions = null/);
  assert.match(cancel, /cancelSceneDocumentAssetRefreshBatch\(\)/);
  assert.match(cancel, /window\.cancelAnimationFrame\(pendingSceneDocumentLayerFrame\)/);
  assert.match(cancel, /pendingSceneDocumentLayerOptions = null/);
  assert.match(cancel, /window\.clearTimeout\(sceneDocumentNavigationSettleTimer\)/);
  assert.match(cancel, /sceneDocumentNavigationActiveUntil = 0/);
  assert.match(cancel, /sceneDocumentTileBackfillPausedUntil = 0/);
  assert.doesNotMatch(cancel, /clearSceneDocumentLayer|resetSceneDocumentRasterImage|clearSceneDocumentRasterCache/);
  assert.ok(
    pageSwitch.indexOf('suppressCanvasRenderForPageSwitchCancellation = true')
      < pageSwitch.indexOf('cancelCanvasTransformPointerSessions()'),
    'page-switch teardown must suppress direct old-page Canvas renders before transform cancellation',
  );
  assert.ok(
    pageSwitch.indexOf('cancelCanvasMoveDragSessions()')
      < pageSwitch.indexOf('suppressCanvasRenderForPageSwitchCancellation = false'),
    'page-switch teardown must retain suppression through all Canvas move cancellation',
  );
  assert.ok(
    pageSwitch.indexOf('cancelCanvasRenderSchedulingForPageSwitch()')
      < pageSwitch.indexOf('state.pageId = page.id'),
    'old-page work must be cancelled before the page identity changes',
  );
  assert.ok(
    pageSwitch.indexOf('cancelCanvasMoveDragSessions()')
      < pageSwitch.indexOf('cancelCanvasRenderSchedulingForPageSwitch()'),
    'session cancellation can enqueue work, so the scheduler must be cleared after teardown',
  );
  const renderCanvas = sourceBetween(
    viewerSource,
    'function renderCanvas(forceFit = false, options = {})',
    'function render(forceFit = false, canvasOptions = {})',
  );
  assert.match(
    renderCanvas,
    /if \(suppressCanvasRenderForPageSwitchCancellation\) \{\s*return;/,
  );
  assert.match(
    pageSwitch,
    /render\(!restoredViewportCamera, \{\s*preserveViewportCamera: restoredViewportCamera/,
  );
});

test('pending raster and reload camera owners preserve the last complete Canvas frame', () => {
  const draw = sourceBetween(
    viewerSource,
    'function drawSceneDocumentLayer(options = {})',
    'function activeImageAdjustmentCanvasPaintEntry(',
  );
  const bootstrap = sourceBetween(
    viewerSource,
    'const viewportCameraRestored = (',
    'window.FigmaViewerApp = {',
  );

  assert.match(draw, /waitingForRaster[\s\S]*sceneDocumentLayerHasCurrentPageCanvas\(\)/);
  assert.match(draw, /options\.preserveCurrentCanvasOnPendingRaster !== false && !suppressStaleRaster[\s\S]*return;/);
  assert.match(
    bootstrap,
    /localHistoryReloadSelectionApplied\s*\|\| restoreViewportCamera\(\)/,
  );
  assert.match(bootstrap, /preserveViewportCamera: viewportCameraRestored/);
});

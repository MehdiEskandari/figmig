import { existsSync as hasFixture } from 'node:fs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');
const viewerLoaderSource = fs.readFileSync(path.resolve(here, '..', 'viewer-loader.js'), 'utf8');
const viewerMarkup = fs.readFileSync(path.resolve(here, '..', 'index.html'), 'utf8');
const viewerCss = fs.readFileSync(path.resolve(here, '..', 'viewer.css'), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf(`function ${nextName}`, start + name.length);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('the first-visit cover matches Figma page syncing without replacing stable controls', () => {
  const viewportStart = viewerMarkup.indexOf('<div class="viewport" id="viewport"');
  const viewportEnd = viewerMarkup.indexOf('<div id="editor-help-menu-root"', viewportStart);
  const viewportMarkup = viewerMarkup.slice(viewportStart, viewportEnd);

  assert.ok(viewportStart >= 0 && viewportEnd > viewportStart);
  assert.match(viewportMarkup, /class="viewport-loading-overlay"/);
  assert.match(viewportMarkup, /class="viewport-page-switch-snapshot"/);
  assert.match(viewportMarkup, /class="viewport-page-switch-snapshot"[\s\S]*class="viewport-loading-overlay"/);
  assert.doesNotMatch(viewportMarkup, /viewport-page-loading-skeleton/);
  assert.doesNotMatch(viewportMarkup, /viewer-loading-logo/);
  assert.doesNotMatch(viewportMarkup, /role="progressbar"/);
  assert.match(viewerCss, /\.viewport-loading-overlay\s*\{[\s\S]*background: rgba\(245, 245, 245, 0\.7\);[\s\S]*backdrop-filter: blur\(3px\);[\s\S]*pointer-events: auto;/);
  assert.match(viewerCss, /\.viewport-page-switch-snapshot\s*\{[\s\S]*z-index: 39;[\s\S]*opacity: 0;[\s\S]*visibility: hidden;/);
  assert.match(viewerCss, /\.viewport-loading-overlay::after\s*\{[\s\S]*background: rgba\(245, 245, 245, 0\.7\);/);
  assert.match(viewerCss, /\.viewport\.is-page-switch-ruler-inset \.viewport-page-switch-snapshot,\s*\.viewport\.is-page-switch-ruler-inset \.viewport-loading-overlay\s*\{[\s\S]*top: 20px;[\s\S]*left: 20px;/);
  assert.match(viewerCss, /\.viewport\.is-page-switch-settling \.viewport-loading-overlay\s*\{[\s\S]*opacity: 1;[\s\S]*visibility: visible;/);
  assert.match(viewerCss, /\.viewport\.is-page-switch-settling \.viewport-page-switch-snapshot\s*\{[\s\S]*opacity: 1;[\s\S]*visibility: visible;/);
  assert.match(viewerCss, /@keyframes viewportPageSwitchFadeIn\s*{\s*from\s*{\s*opacity: 0;\s*}\s*to\s*{\s*opacity: 1;\s*}\s*}/);
  assert.match(viewerCss, /\.viewport\.is-page-switch-settling \.viewport-loading-overlay\s*{[\s\S]*animation: viewportPageSwitchFadeIn 250ms ease;/);
});

test('initial-page loading stays behind the global skeleton until a stable visual reveal', () => {
  const waitStart = viewerLoaderSource.indexOf('async function waitForScenePaintBehindLoader');
  const waitEnd = viewerLoaderSource.indexOf('function showViewerLoading', waitStart);
  const finishStart = viewerLoaderSource.indexOf('async function finishViewerLoading');
  const finishEnd = viewerLoaderSource.indexOf('function failViewerLoading', finishStart);
  const wait = viewerLoaderSource.slice(waitStart, waitEnd);
  const finish = viewerLoaderSource.slice(finishStart, finishEnd);

  assert.ok(waitStart >= 0 && waitEnd > waitStart);
  assert.ok(finishStart >= 0 && finishEnd > finishStart);
  assert.match(wait, /waitForDocumentRevealReady\(15000, \{\s*stableFrames: 8,\s*stableMs: 260,\s*requireIdle: true,/);
  assert.match(wait, /document\.body\.classList\.add\('viewer-content-ready'\)/);
  assert.match(wait, /waitForDocumentRevealReady\(2400, \{\s*stableFrames: 8,\s*stableMs: 520,\s*requireIdle: true,/);
  const waitForPaint = finish.indexOf(
    'await withLoadingWaitTimeout(waitForScenePaintBehindLoader(), 9000);',
  );
  assert.ok(
    waitForPaint >= 0
      && finish.indexOf('markViewerLoadingFinished();', waitForPaint) > waitForPaint,
  );
});

test('initial and settled GPU readiness require a presented base frame, not only a ready snapshot', () => {
  const initialSettled = functionSource(
    'initialRenderSettledState',
    'waitForAnimationFramePromise',
  );
  const firstPaint = functionSource(
    'firstDocumentCanvasPaintReady',
    'waitForFirstDocumentCanvasPaint',
  );
  const reveal = functionSource(
    'documentRevealState',
    'waitForDocumentRevealReady',
  );

  assert.match(
    initialSettled,
    /const rasterReady = !hasSnapshot\s*\|\| sceneDocumentGpuPresentedFrameOwnsVisual\(\)/,
  );
  assert.match(
    firstPaint,
    /return !!\(\s*sceneDocumentGpuPresentedFrameOwnsVisual\(\)/,
  );
  assert.match(
    reveal,
    /const visualReady = !sceneDocumentSnapshot \|\|\s*sceneDocumentGpuPresentedFrameOwnsVisual\(\)/,
  );
});

test('cold dense low-zoom tiles fail directly to a complete raster before placeholder reveal', () => {
  const tileSnapshot = functionSource(
    'buildSceneDocumentTileSnapshot',
    'refreshSceneDocumentTileSnapshot',
  );

  assert.match(tileSnapshot, /const coldDenseVisibleTile = !!\(\s*denseLowZoomTileMode &&\s*visible &&\s*!firstDocumentCanvasPainted/);
  assert.match(tileSnapshot, /CONST\.SCENE_DOC_TILE_MAX_VISIBLE_RETRY_NODE_COUNT/);
  assert.match(tileSnapshot, /retryDensePlaceholder: retryDensePlaceholder \|\| coldDenseVisibleTile/);
  assert.match(tileSnapshot, /initialVisibleNodes\.truncated === true/);
  assert.match(tileSnapshot, /activateSceneDocumentTileDenseRasterFallback\(/);
  assert.match(tileSnapshot, /reason: 'initial-visible-node-count'/);
  assert.match(tileSnapshot, /return null;/);
});

test('an initial render timeout keeps the global skeleton until a visual becomes ready', () => {
  const waitStart = viewerLoaderSource.indexOf('async function waitForScenePaintBehindLoader');
  const waitEnd = viewerLoaderSource.indexOf('function showViewerLoading', waitStart);
  const finishStart = viewerLoaderSource.indexOf('async function finishViewerLoading');
  const finishEnd = viewerLoaderSource.indexOf('function failViewerLoading', finishStart);
  const wait = viewerLoaderSource.slice(waitStart, waitEnd);
  const finish = viewerLoaderSource.slice(finishStart, finishEnd);
  const timeoutWait = finish.indexOf(
    'const sceneReady = await withLoadingWaitTimeout(waitForScenePaintBehindLoader(), 9000);',
  );
  const failClosed = finish.indexOf(
    'if (!sceneReady && !currentViewerDocumentReady())',
    timeoutWait,
  );
  const reveal = finish.indexOf('markViewerLoadingFinished();', failClosed);

  assert.match(wait, /return currentViewerDocumentReady\(\);/);
  assert.ok(timeoutWait >= 0);
  assert.ok(failClosed > timeoutWait);
  assert.ok(reveal > failClosed);
});

test('page switches begin before state publication and preserve selection, camera, Layers, and inspector owners', () => {
  const switchPage = functionSource('switchToPage', 'createPageCommand');
  const sidebarPanel = functionSource('renderSidebarPanel', 'radiusCss');
  const inspector = functionSource('renderInspector', 'renderInspectorForDiscreteLiveMutation');
  const release = functionSource('releasePageSwitchOverlayWhenCanvasReady', 'beginPageSwitchSettle');
  const begin = functionSource('beginPageSwitchSettle', 'clearPageSwitchSettle');
  const presentation = functionSource('schedulePageSwitchOverlayPresentation', 'syncPageSwitchSettlingState');
  const clear = functionSource('clearPageSwitchSettle', 'settlePageSwitchAfterRender');
  const settle = functionSource('settlePageSwitchAfterRender', 'inspectorPreviewCanReleaseToDocumentRaster');
  const syncLocation = functionSource('syncViewerLocationFromSelection', 'syncViewerLocationFromCurrentSelection');
  const sceneTransform = functionSource('updateSceneTransform', 'commitSceneCameraTransformStats');
  const settlingState = functionSource('syncPageSwitchSettlingState', 'releasePageSwitchOverlayWhenCanvasReady');
  const fitViewport = functionSource('fitViewport', 'currentZoomPercent');

  assert.ok(
    switchPage.indexOf('const settleToken = beginPageSwitchSettle(page.id);')
      < switchPage.indexOf('state.pageId = page.id;'),
  );
  assert.match(switchPage, /rememberCurrentPageCameraForSwitch\(\)/);
  assert.match(switchPage, /rememberCurrentPageSelectionForSwitch\(\)/);
  assert.match(switchPage, /selectionController\.commit\(/);
  assert.match(switchPage, /seedExpanded\(state\.pageId\)/);
  assert.match(switchPage, /persistLocalScene\(\)/);
  assert.match(switchPage, /preserveViewportCamera: restoredViewportCamera/);
  assert.match(switchPage, /settlePageSwitchAfterRender\(page\.id, \{ token: settleToken \}\)/);
  assert.match(sidebarPanel, /if \(state\.pageSwitchSettling\) \{\s*return;/);
  assert.match(inspector, /if \(state\.pageSwitchSettling\) \{\s*return;/);
  assert.match(syncLocation, /if \(state\.pageSwitchSettling\) \{\s*return;/);
  assert.match(sceneTransform, /if \(!state\.pageSwitchSettling\) \{\s*syncZoomPresentation\(\);\s*\}/);
  assert.match(settlingState, /if \(!active\) \{\s*clearPageSwitchMinimumVisibleWait\(\);\s*syncZoomPresentation\(\);\s*clearPageSwitchLoadingSnapshot\(\);\s*\}/);
  assert.match(fitViewport, /const paddingTop = state\.prototypePlaybackActive \? 60 : 25/);
  assert.match(fitViewport, /const paddingBottom = state\.prototypePlaybackActive \? 60 : 85/);
  assert.match(viewerSource, /const FIGMA_PAGE_SWITCH_MIN_VISIBLE_MS = 710/);
  assert.match(begin, /pageSwitchSettleStartedAt = performance\.now\(\)/);
  assert.match(begin, /schedulePageSwitchOverlayPresentation\(readiness\.pageId, readiness\.token\)/);
  assert.match(presentation, /window\.requestAnimationFrame\(\(\) => \{[\s\S]*window\.requestAnimationFrame\(\(\) => \{/);
  assert.match(presentation, /pageSwitchOverlayPresentedToken = token;[\s\S]*releasePageSwitchOverlayWhenCanvasReady\(pageId\)/);
  assert.match(release, /pageSwitchOverlayPresentedToken !== pageSwitchSettleToken/);
  assert.match(release, /pageFirstVisitMinimumVisibleDelay\(\{[\s\S]*minimumVisibleMs: FIGMA_PAGE_SWITCH_MIN_VISIBLE_MS/);
  assert.match(release, /expectedToken === pageSwitchSettleToken[\s\S]*state\.pageSwitchSettlingPageId === pageId/);
  assert.match(settle, /if \(pageReady\) \{[\s\S]*releasePageSwitchOverlayWhenCanvasReady\(pageId\);[\s\S]*\} else \{[\s\S]*clearPageSwitchSettle\(token, pageId, \{ ready: false \}\);/);
  assert.doesNotMatch(settle, /clearPageSwitchSettle\(token, pageId, \{\s*ready: pageReady/);
  assert.match(release, /syncPageSwitchSettlingState\(pageId\);\s*syncViewerLocationFromCurrentSelection\(\);\s*renderSidebarPanel\(\);\s*renderInspector\(\);/);
  assert.match(clear, /syncPageSwitchSettlingState\(pageId \|\| state\.pageId \|\| ''\);\s*syncViewerLocationFromCurrentSelection\(\);\s*renderSidebarPanel\(\);\s*renderInspector\(\);/);
});

test('deep-link page changes use the same first-visit owner but initial bootstrap stays on the global reveal gate', () => {
  const applyLocation = functionSource('applyViewerLocationState', 'setFileName');
  const bootstrapStart = viewerSource.indexOf('restoreLocalScene();');
  const bootstrapEnd = viewerSource.indexOf('initialRenderCompleted = true;', bootstrapStart);
  assert.ok(bootstrapStart >= 0 && bootstrapEnd > bootstrapStart);
  const bootstrap = viewerSource.slice(bootstrapStart, bootstrapEnd);

  assert.match(
    applyLocation,
    /const settleToken = pageChanged && options\.render === true\s*\? beginPageSwitchSettle\(nextPageId\)/,
  );
  assert.match(
    applyLocation,
    /settlePageSwitchAfterRender\(nextPageId, \{ token: settleToken \}\)/,
  );
  assert.match(bootstrap, /applyViewerLocationState\(\{\s*center: true,\s*preserveSelectionZoom: true,\s*deferLayerDisclosureSanitize: true,\s*\}\)/);
  assert.match(bootstrap, /await renderInitialBootstrapFrame\(\{/);
  assert.doesNotMatch(bootstrap, /render: true/);
  assert.match(viewerSource, /waitForDocumentRevealReady/);
});

test('actual canvas or GPU readiness caches the page while timeout and errors remain retryable', () => {
  const release = functionSource(
    'releasePageSwitchOverlayWhenCanvasReady',
    'beginPageSwitchSettle',
  );
  const canvasCommit = functionSource(
    'markSceneDocumentCanvasDrawCommitted',
    'captureStructuralEraserForBranch',
  );
  const firstPaint = functionSource(
    'markFirstDocumentCanvasPainted',
    'firstDocumentCanvasPaintReady',
  );
  const exactTileVisual = functionSource(
    'sceneDocumentTileSettledVisualReady',
    'initialRenderSettledState',
  );
  const settle = functionSource(
    'settlePageSwitchAfterRender',
    'inspectorPreviewCanReleaseToDocumentRaster',
  );

  assert.match(
    canvasCommit,
    /pageFirstVisitReadiness\.markReady\(pageId, \{\s*activePageId: state\.pageId,\s*\}\)/,
  );
  assert.match(
    firstPaint,
    /pageFirstVisitReadiness\.markReady\(state\.pageId, \{\s*activePageId: state\.pageId,\s*\}\)/,
  );
  assert.match(release, /sceneDocumentRasterState\.drawnPageId === pageId/);
  assert.match(release, /sceneDocumentTileSettledVisualReady\(pageId\)/);
  assert.match(exactTileVisual, /sceneDocumentTilesHaveExactReadyImages\(snapshot, \{ visibleOnly: true \}\)/);
  assert.match(exactTileVisual, /!sceneDocumentTileSnapshotHasVisibleMissingTile\(snapshot\)/);
  assert.match(exactTileVisual, /!sceneDocumentTileSnapshotHasVisibleUncoveredMissingTile\(snapshot\)/);
  assert.match(exactTileVisual, /sceneDocumentTileRasterFallbackActive\(\)/);
  assert.match(release, /resourcesReady: sceneDocumentPageResourcesSettled\(pageId\)/);
  assert.match(
    release,
    /pageFirstVisitReadiness\.markReady\(pageId, \{\s*activePageId: state\.pageId,\s*\}\)/,
  );
  assert.match(
    settle,
    /const pageReady = settleState\?\.ready === true && state\.pageId === pageId/,
  );
  assert.match(
    settle,
    /waitForInitialRenderSettled\(\{ timeoutMs, progressiveAssets: false \}\)/,
  );
  assert.match(settle, /clearPageSwitchSettle\(token, pageId, \{ ready: false \}\)/);
  assert.doesNotMatch(settle, /setTimeout\([^)]*pageFirstVisitReadiness/);
});

test('a presented full-GPU Videos page releases its first-visit skeleton without waiting for canvas fallback', { skip: !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported' }, () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve(
    here,
    '..',
    '..',
    'converter_app',
    'jobs',
    '0a7d67ecef3f434ca5aa52f5534e88c8',
    'manifest.json',
  ), 'utf8'));
  const gpuCandidatePageIds = ['32:1260', '32:1261'];
  const pageNodeCounts = new Map(gpuCandidatePageIds.map((pageId) => [
    pageId,
    manifest.nodes.filter((node) => String(node.pageId || '') === pageId).length,
  ]));
  const gpuNodeCap = Number(
    viewerSource.match(/let GPU_DOCUMENT_MAX_NODES = (\d+);/)?.[1],
  );
  const release = functionSource(
    'releasePageSwitchOverlayWhenCanvasReady',
    'beginPageSwitchSettle',
  );
  const updateHostStart = viewerSource.indexOf('function updateRenderHost(');
  const updateHostEnd = viewerSource.indexOf(
    'function updateRenderHostOverlayOnly',
    updateHostStart,
  );
  const updateHost = viewerSource.slice(updateHostStart, updateHostEnd);
  const presentedSignature = updateHost.indexOf(
    'sceneDocumentGpuPresentedFrameSignature = frameSignature;',
  );
  const loadingRelease = updateHost.indexOf(
    'releasePageSwitchOverlayWhenCanvasReady',
    presentedSignature,
  );

  assert.deepEqual(
    manifest.pages
      .filter((page) => gpuCandidatePageIds.includes(String(page.id || '')))
      .map((page) => String(page.id || '')),
    gpuCandidatePageIds,
  );
  assert.ok(Number.isFinite(gpuNodeCap) && gpuNodeCap > 0);
  assert.ok(pageNodeCounts.get('32:1260') < gpuNodeCap);
  assert.ok(pageNodeCounts.get('32:1261') < gpuNodeCap);
  assert.match(release, /gpuFramePresented/);
  assert.ok(presentedSignature >= 0);
  assert.ok(
    loadingRelease > presentedSignature,
    'the GPU presentation owner must release the skeleton only after the base frame is presented',
  );
});

test('revisits bypass the skeleton, rapid switches are token-safe, and readiness is session-only', () => {
  const begin = functionSource('beginPageSwitchSettle', 'clearPageSwitchSettle');
  const clear = functionSource('clearPageSwitchSettle', 'settlePageSwitchAfterRender');
  const switchPage = functionSource('switchToPage', 'createPageCommand');
  const applyLocation = functionSource('applyViewerLocationState', 'setFileName');
  const persist = functionSource('persistLocalScene', 'removeNodeFromPageIndex');

  assert.match(begin, /pageFirstVisitReadiness\.begin/);
  assert.match(begin, /capturePageSwitchLoadingSnapshot\(\)/);
  assert.match(begin, /state\.pageSwitchSettling = readiness\.showSkeleton/);
  assert.match(begin, /return readiness\.showSkeleton \? readiness\.token : 0/);
  assert.match(viewerSource, /classList\.toggle\('is-page-switch-ruler-inset', active && state\.showRulers\)/);
  assert.match(clear, /token !== pageSwitchSettleToken/);
  assert.match(clear, /pageFirstVisitReadiness\.finish\(token, pageId/);
  assert.match(
    switchPage,
    /if \(settleToken\) \{\s*settlePageSwitchAfterRender\(page\.id, \{ token: settleToken \}\);\s*\}/,
  );
  assert.match(
    applyLocation,
    /if \(settleToken\) \{\s*settlePageSwitchAfterRender\(nextPageId, \{ token: settleToken \}\);\s*\}/,
  );
  assert.doesNotMatch(persist, /pageFirstVisitReadiness/);
  assert.match(viewerSource, /const pageFirstVisitReadiness = createPageFirstVisitReadiness\(\)/);
});

test('ordinary render cache churn does not replay a visited-page skeleton and page deletion prunes it', () => {
  const cacheClearStart = viewerSource.indexOf('function clearSceneDocumentRasterCache');
  const cacheClearEnd = viewerSource.indexOf('\n    function ', cacheClearStart + 10);
  const cacheClear = viewerSource.slice(cacheClearStart, cacheClearEnd);
  const syncMetadata = functionSource('syncSceneMetadata', 'assetPreviewMarkupForEntry');

  assert.ok(cacheClearStart >= 0 && cacheClearEnd > cacheClearStart);
  assert.doesNotMatch(cacheClear, /pageFirstVisitReadiness\.(invalidate|prune)/);
  assert.match(syncMetadata, /pageFirstVisitReadiness\.prune/);
  assert.match(syncMetadata, /readinessPrune\.releasedPending/);
});

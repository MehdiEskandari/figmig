#!/usr/bin/env node
const assert = require('assert');
const fs = require('fs');
const path = require('path');

async function main() {
const { createPositionTestPresentation, createPositionTestHarness } = await import('../apps/viewer_app/inspector/inspector-position-react-test-support.mjs');
const root = path.resolve(__dirname, '..');
const viewerPath = path.join(root, 'apps', 'viewer_app', 'viewer-app.js');
const source = fs.readFileSync(viewerPath, 'utf8');
const inspectorCoreSource = fs.readFileSync(
  path.join(root, 'apps', 'viewer_app', 'modules', 'inspector', 'inspector-core.js'),
  'utf8',
);
assert.match(
  source,
  /const textTargetId = documentTextNodeAtClientPoint\(clientX, clientY, page\)\?\.id \|\| null;[\s\S]*?selectionDrillTargetTowardNode\(currentSelectedId, exactTargetId\)[\s\S]*?return drillTargetId \|\| currentSelectedId;[\s\S]*?return currentSelectedId;/,
  'single-click selection must preserve the current chain node while double-click owns one drill step',
);
assert.match(
  source,
  /const paintedNodeId = lead\?\.node\?\.id && nodeById\.has\(lead\.node\.id\) \? lead\.node\.id : '';/,
  'hierarchical drill selection must retain the actual painted leaf below its semantic click owner',
);
assert.match(
  source,
  /el\.sceneStage\.addEventListener\('dblclick'[\s\S]*?sequenceSelectionId === selected\.id[\s\S]*?selected\.type === 'TEXT'[\s\S]*?selectionDrillTargetTowardNode\(selected\.id, exactTargetId\)/,
  'double-click must use the sequence-start selection to drill exactly one level or edit an already-selected text layer',
);
const fillSectionSource = fs.readFileSync(
  path.join(root, 'apps', 'viewer_app', 'inspector', 'fill-section.js'),
  'utf8',
);
const { createLayoutTestPresentation, renderLayoutSnapshot } = await import('../apps/viewer_app/inspector/inspector-layout-react-test-support.mjs');
const { createAppearanceTestPresentation, renderAppearanceSnapshot } = await import('../apps/viewer_app/inspector/inspector-appearance-react-test-support.mjs');
const variableConsumptionSource = fs.readFileSync(
  path.join(root, 'apps', 'viewer_app', 'data', 'variable-consumption.js'),
  'utf8',
);
const viewerCssSource = fs.readFileSync(
  path.join(root, 'apps', 'viewer_app', 'viewer.css'),
  'utf8',
);
const engineRendererSource = fs.readFileSync(
  path.join(root, 'apps', 'viewer_app', 'engine-host', 'renderer.js'),
  'utf8',
);
const extractedRenderHostSource = fs.readFileSync(
  path.join(root, 'apps', 'viewer_app', 'rendering', 'render-host.js'),
  'utf8',
);
const extractedSceneGpuSource = fs.readFileSync(
  path.join(root, 'apps', 'viewer_app', 'rendering', 'scene-gpu.js'),
  'utf8',
);
assert.match(
  viewerCssSource,
  /\.scene-stage-content\s*\{[\s\S]*?z-index:\s*13;/,
  'DOM document text and transient editors must paint above GPU document/chrome carriers',
);
assert.match(
  viewerCssSource,
  /\.scene-stage\.is-gpu-backed\s*\{[\s\S]*?background:\s*transparent;/,
  'the GPU-backed stage must not mask the base WebGL sibling with an opaque canvas background',
);
assert.match(
  engineRendererSource,
  /function textureSourceFlipY\(source\)\s*\{\s*return source\?\.flipY === true;/,
  'top-down Figma image sources must preserve row order unless a source explicitly opts into a vertical flip',
);

function between(start, end) {
  const startIndex = source.indexOf(start);
  assert.notStrictEqual(startIndex, -1, `missing source marker: ${start}`);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notStrictEqual(endIndex, -1, `missing source marker: ${end}`);
  return source.slice(startIndex, endIndex);
}

const paintOrder = between('function paintStackRenderLayers', 'function normalizedPaintBlendMode');
assert(!paintOrder.includes('.reverse()'), 'sequential paint paths must preserve bottom-to-top manifest order');

const pageBackground = between("if (paintCollection === 'pageBackground')", 'if (options.interactive !== false)');
assert(pageBackground.includes('previewOnly'), 'page-background drags must distinguish preview from commit');
assert(pageBackground.includes('syncCanvasColorVariable(page)'), 'page-background previews must update the shared infinite-canvas owner');
assert(!pageBackground.includes('drawSceneDocumentLayer'), 'page-background previews must not redraw the transparent document plane');
assert(!pageBackground.includes('sceneDocumentSnapshot = {'), 'page-background previews must not republish a bounds-sized document snapshot');
assert(!pageBackground.includes('clearSceneDocumentRasterCache'), 'page-background edits must not invalidate document pixels');
assert(!pageBackground.includes('resetSceneDocumentRasterImage'), 'page-background edits must not drop the visible raster');
assert(!pageBackground.includes('renderCanvas('), 'page-background pointer moves must not rebuild the full scene');
assert(source.includes("updatePaintCollection('pageBackground', completedDrag.index"), 'page-background pointerup must commit the previewed value');
assert(source.includes('cancelledColorDrag.initialPagePaint'), 'page-background pointercancel must restore the initial value');
const localDocumentPersistence = between('function localDocumentPersistenceEnabled', 'function persistSidebarUiPrefs');
assert(localDocumentPersistence.includes("return !['0', 'false', 'off', 'no'].includes(raw)"), 'imported document edits must persist by default with an explicit opt-out');
const durableRealtimePersistence = between('function durableRealtimeDocumentPersistenceAvailable', 'function persistSidebarUiPrefs');
assert(durableRealtimePersistence.includes("realtime?.offlineChanges?.durable === true"), 'server-backed edits may leave localStorage only when the durable realtime outbox owns recovery');
const localScenePersistenceKey = between('function buildPersistenceKey', 'function buildViewportPersistenceKey');
assert(localScenePersistenceKey.includes('viewerContext.documentId'), 'API-backed local scenes must use the stable document id');
assert(localScenePersistenceKey.includes('`document:${documentId}`'), 'local scene persistence must not be scoped only to rotating manifest URLs');
const localSceneStorageWriter = between('function writeLocalSceneStorage', 'function readLocalSceneStorageCandidate');
assert(localSceneStorageWriter.includes('localSceneStorageQuotaExceeded'), 'quota failures must enter the bounded local-scene recovery path');
assert(localSceneStorageWriter.includes('pruneLegacyDocumentPersistenceKeys'), 'quota recovery must prune only migrated URL-scoped records before retrying');
assert(localSceneStorageWriter.includes('window.sessionStorage.setItem'), 'a full localStorage quota must retain the current scene for the active browser session');
const localSceneRestore = between('function restoreLocalScene', 'function replaceLocalObjectsState');
assert(localSceneRestore.includes("readLocalSceneStorageCandidate(window.localStorage, 'local')"), 'local-scene restore must read the durable synchronous candidate');
assert(localSceneRestore.includes("readLocalSceneStorageCandidate(window.sessionStorage, 'session')"), 'local-scene restore must recover a newer quota fallback candidate');
assert(localSceneRestore.includes('right.updatedAt - left.updatedAt'), 'restore must prefer the newest local/session scene instead of stale localStorage');
const localScenePersist = between('function persistLocalScene', 'function restoreLocalScene');
assert(localScenePersist.includes('!durableRealtimeDocumentPersistenceAvailable()'), 'durable Yjs updates must not be duplicated as quota-heavy whole-node localStorage snapshots');
const localSceneStatus = between('function localSceneStatusMeta', 'function scaleToolSelectionTarget');
assert(localSceneStatus.includes('Saved for this session'), 'degraded session persistence must be reported honestly without a hard save-error state');

const dragPreview = between('function updateNodeDrag', 'function finishNodeDrag');
assert(dragPreview.includes('sourceRect: documentNodePreviewBranchSourceRect'), 'drag preview must retain its original branch bounds');
assert(dragPreview.includes('eraseBase: true'), 'drag preview must cover the old branch pixels');
assert(dragPreview.includes('excludeFromBase: false'), 'drag preview must not start an excluded full-page raster');
const dragVisualSync = between('function syncDocumentNodePreviewInteractionVisuals', 'function updateDesignPropertyFieldPreview');
assert(dragVisualSync.includes('state.localTextEditor?.documentNodeId'), 'drag visual sync must not reference render-local text-editor state');

const previewMarkup = between('function renderDocumentNodePreviewMarkup', 'function markSceneDocumentCanvasDrawCommitted');
assert(previewMarkup.includes('renderDocumentNodePreviewSourceCover'), 'live previews must redraw the actual underlying branch content');
assert(previewMarkup.includes('sceneNodeEffectiveVisibleBounds(sceneNode)'), 'layout preview completeness must use expanded scene-owned text bounds');
const branchPreviewCollection = between('function buildBranchDocumentPreviewSceneNodes', 'function branchPreviewRequiresFullDocument');
assert(branchPreviewCollection.includes('sceneNodeBelongsToPreviewBranch(sceneNode, branchNodeIds)'), 'component layout previews must include virtual and expanded instance descendants');
const branchPreviewMembership = between('function sceneNodeBelongsToPreviewBranch', 'function renderPreviewBranchSourceBackdrop');
assert(branchPreviewMembership.includes('node.originInstanceId') && branchPreviewMembership.includes('node.layerSelectionTargetId'), 'expanded component preview membership must recognize virtual instance and Layers ownership');
const interactiveInspectorPreview = between('function renderInteractiveInspectorPreviewNode', 'function unionRenderRects');
assert(interactiveInspectorPreview.includes("if (previewKind === 'layout' && !branchReplacementComplete)"), 'incomplete layout branches must not paint opaque previews over committed text');
assert(interactiveInspectorPreview.includes("replace(/class=\"text-overlay-node\\b/g, 'class=\"text-overlay-node text-overlay-node--interactive-inspector')"), 'complete layout branch text must use the interactive inspector paint owner');
const pendingLayoutTextContinuity = between('function activePendingLayoutTextContinuity', 'function updateActiveColorPickerPreviewControls');
assert(pendingLayoutTextContinuity.includes("state.inspectorMutationPreview?.kind === 'layout'"), 'DOM text continuity must be scoped to layout previews');
assert(pendingLayoutTextContinuity.includes('state.inspectorMutationPreview?.overlayReady !== true'), 'complete layout previews must own their own text instead of duplicating retained DOM labels');
assert(pendingLayoutTextContinuity.includes('sceneDocumentRasterState.pendingMarkup'), 'retained DOM labels must expire outside the pending raster handoff');
assert(pendingLayoutTextContinuity.includes('sceneNodeBelongsToPreviewBranch(sceneNode, branchNodeIds)'), 'retained layout labels must include virtual instance ownership');
assert(pendingLayoutTextContinuity.includes('sceneNodeEffectiveVisibleBounds(sceneNode)'), 'retained layout labels must follow current reflowed scene geometry');
const stageDomCommit = between('const sceneStageHtmlChanged = cachedSceneStageHtml !== nextSceneStageHtml', 'cachedSceneStageHtml = nextSceneStageHtml');
assert(stageDomCommit.includes('preservePendingLayoutTextOverlaysAcrossStageRender(previousBoard, bounds)'), 'stage replacement must detach affected DOM labels before innerHTML teardown');
assert(stageDomCommit.includes('restorePendingLayoutTextOverlaysAfterStageRender(nextBoard, preservedPendingLayoutTextNodes)'), 'stage replacement must restore affected DOM labels after the new board mounts');

const tileHandoff = between('function inspectorPreviewCanReleaseToDocumentRaster', 'function inspectorMutationPreviewReleaseBlocked');
assert(tileHandoff.includes('sceneDocumentTilesHaveExactReadyImages'), 'tile-mode preview handoff must wait for exact visible tiles');
assert(tileHandoff.includes('sceneDocumentTileSnapshotHasVisibleMissingTile'), 'tile-mode preview handoff must reject missing visible tiles');
const tileDraw = between('function drawSceneDocumentTilesLayer', 'function sceneDocumentGpuReady');
assert(tileDraw.includes('syncMutationPreviewReleaseAfterDocumentDraw()'), 'tile draw completion must retry preview release');
const tileComposite = between('function compositeSceneDocumentTiles', 'function drawSceneDocumentTextTilePlaceholder');
assert(!tileComposite.includes('performance.now() - start > budgetMs'), 'fresh tile buffers must composite every visible tile before publishing');
assert(
  tileComposite.includes('sceneDocumentTileCurrentVisibilityTest(snap)'),
  'transform-only pan and zoom must composite prefetched tiles that enter the live viewport',
);
const tileVisibility = between('function sceneDocumentTileCurrentVisibilityTest', 'function drawSceneDocumentTileImage');
assert(
  tileVisibility.includes('createSceneDocumentTileCurrentVisibilityTest(snap, currentSceneDocumentViewportWorldRect(0))'),
  'visibility-sensitive tile owners must derive visibility from the current camera',
);
const tileImageDraw = between('function drawSceneDocumentTileImage', 'function sceneDocumentTilesHaveDrawableImages');
assert(tileImageDraw.includes('fractionalDeviceX') && tileImageDraw.includes('fractionalDeviceY'), 'tile edge guards must remain limited to fractional device-pixel joins');
assert(tileImageDraw.includes('tile.col > 0 && fractionalDeviceX'), 'internal vertical tile joins must repaint from the adjacent source edge');
assert(tileImageDraw.includes('tile.row > 0 && fractionalDeviceY'), 'internal horizontal tile joins must repaint from the adjacent source edge');
assert(tileImageDraw.includes('1 / deviceScaleX') && tileImageDraw.includes('1 / deviceScaleY'), 'tile seam guards must remain exactly one device pixel wide');
const expensiveTileMarkup = between('if (chunkMs > maxAllowedChunkMs)', 'if (markup) {');
assert(expensiveTileMarkup.includes('if (!visibleEntry) {'), 'only non-visible exact tiles may retain the markup-cost placeholder');
assert(expensiveTileMarkup.includes("reason: 'markup-cost'"), 'non-visible expensive tiles must keep their bounded placeholder fallback');
assert(
  expensiveTileMarkup.includes('activateSceneDocumentTileDenseRasterFallback(entry'),
  'pathologically expensive visible single-node tiles must switch to the exact page raster instead of retrying forever',
);
assert(expensiveTileMarkup.includes('This visible, settled tile has reached the smallest possible'), 'moderately expensive visible single-node markup must still publish exactly');
const denseTileFallback = between('function activateSceneDocumentTileDenseRasterFallback', 'function clearSceneDocumentTileImageCache');
assert(denseTileFallback.includes('sceneDocumentTileDenseRasterFallbackByPage.set'), 'dense fallback must remain scoped to the current page revision');
assert(denseTileFallback.includes('clearSceneDocumentTileDeferredBackfill()'), 'dense fallback must stop the obsolete tile backfill loop');
assert(denseTileFallback.includes('releaseSceneDocumentTileCanvasOwnership()'), 'dense fallback must retire stale tile canvas ownership');
assert(denseTileFallback.includes('renderCanvas(false'), 'dense fallback must schedule the exact full-raster replacement');
const denseTileTerminal = between('function finalizeSceneDocumentTileDenseTerminal', 'function scheduleSceneDocumentTileDeferredBackfill');
assert(denseTileTerminal.includes("entry?.visible === true"), 'only visible dense terminals may escalate tile ownership to the full raster');
assert(denseTileTerminal.includes('uncoveredNodeCount > 0'), 'visible dense terminals must prove uncovered document content before escalating');
assert(denseTileTerminal.includes('!sceneDocumentNavigationActive()'), 'navigation placeholders must stay temporary until the viewport settles');
assert(denseTileTerminal.includes('!sceneDocumentTileDenseReasonIsGpuCovered(reason)'), 'GPU-covered dense placeholders must not trigger duplicate full-raster pixels');
assert(denseTileTerminal.includes('activateSceneDocumentTileDenseRasterFallback(entry'), 'settled visible uncovered dense terminals must fail closed to the exact page raster');
const deferredTileBackfill = between('function runSceneDocumentTileDeferredBackfill', 'function sceneDocumentTileCacheRecordImage');
assert(
  deferredTileBackfill.includes('embeddedSceneDocumentMarkup(fullMarkup)'),
  'deferred tile rasters must embed image resources before publishing an exact-ready SVG image',
);
const denseTerminalCalls = Array.from(
  deferredTileBackfill.matchAll(/finalizeSceneDocumentTileDenseTerminal\(entry,\s*\{([\s\S]*?)\}\)\)/g),
  (match) => match[1],
);
assert(denseTerminalCalls.length >= 5, 'every visible dense terminal family must share the full-raster handoff owner');
for (const reason of ['node-count', 'markup-cost', 'markup-length', 'raster-markup-length']) {
  assert(
    denseTerminalCalls.some((call) => call.includes(`'${reason}'`)),
    `visible ${reason} terminals must route through the dense full-raster handoff`,
  );
}
assert(source.includes('denseRasterFallback: sceneDocumentTileDenseRasterFallbackRecord(currentPage())'), 'dense fallback audit state must resolve its page without an out-of-scope render local');
const tileBackdropFallback = between('function sceneDocumentPageHasTileUnsafeBackdrop', 'function filterSceneDocumentRenderableVisualNodes');
assert(tileBackdropFallback.includes("type === 'BACKGROUND_BLUR' || type === 'GLASS'"), 'tile snapshots must fail closed for page backdrop effects that require cross-tile pixels');
assert(source.includes('sceneDocumentPageHasTileUnsafeBackdrop(documentTileBuckets, bounds)'), 'backdrop fallback must engage before any viewport-specific tile owner can publish');
const decodedBackdropSafety = between('function sceneDocumentPageHasDecodedTileUnsafeBackdrop', 'function fullPagePaintEnabled');
assert(decodedBackdropSafety.includes("type === 'BACKGROUND_BLUR' || type === 'GLASS'"), 'decoded page effects must establish backdrop safety before initial camera fitting');
assert(source.includes('sceneDocumentPageHasDecodedTileUnsafeBackdrop(page)'), 'render mode must resolve page backdrop safety before choosing full-page or tile semantics');
assert(source.includes('(!useDocumentTiles || sceneDocumentTileRasterFallbackActive())'), 'all tile fallbacks must inherit the exact full-page raster contract');
const tileEligibility = between('const sharpFrameOverlayActive', 'let baseDocumentSceneNodes');
assert(tileEligibility.includes('!sceneDocumentTileRasterFallbackActive()'), 'backdrop and dense-tile viewports must use the full-document raster owner');
assert(source.includes('((!useDocumentTiles || !sceneDocumentTileSnapshot) && rasterDrawnReady)'), 'tile-mode raster fallback must release the document loading cover');
assert(source.includes("const documentMarkupCullKey = 'full'"), 'single-raster fallback must identify complete document markup');
assert(source.includes('let markupNodes = baseDocumentSceneNodes;') && !source.includes('let markupNodes = markupCullActive'), 'single-raster fallback must include offscreen content before arbitrary zoom-out crops');
const tileSnapshotBuilder = between('function buildSceneDocumentTileSnapshot', 'function refreshSceneDocumentTileSnapshot');
assert(
  tileSnapshotBuilder.includes('embeddedSceneDocumentMarkup(markup)'),
  'eager tile rasters must replace external image URLs with embedded data before becoming exact-ready',
);
const tileCanvasRelease = between('function releaseSceneDocumentTileCanvasOwnership', 'function resetSceneDocumentRasterImage');
assert(tileCanvasRelease.includes("startsWith('tiles:')"), 'backdrop fallback must retire stale tile canvas identity before publishing a full raster');
assert(source.includes('useDocumentTiles && sceneDocumentTileSnapshot && sceneDocumentTileDrawState.canvasReady'), 'full-raster commits must not refresh a retired tile draw state');
assert(source.includes('sceneDocumentRasterState.cacheKey = cacheKey;\n        return;'), 'a ready full-raster image must restore its asset key after tile ownership');
const partialGpuPromotion = between('function buildSceneDocumentNativeGpuSnapshot', 'function linePaintedRectPrimitive');
assert.strictEqual(
  (partialGpuPromotion.match(/queryRectIntersectsAnyRect\(entry\.worldRect, laterRasterRects\)/g) || []).length,
  3,
  'partial GPU promotion must reject every node that intersects later raster-owned content',
);
assert(!partialGpuPromotion.includes('queryRectCoveredByAnyRect(entry.worldRect, laterRasterRects)'), 'partial GPU promotion must not tolerate small cross-plane ordering errors');
assert(partialGpuPromotion.includes('rasterSubstitutionSafe: true'), 'a promotion snapshot must explicitly publish its proven raster-substitution contract');
const partialGpuHandoff = between('let partialDocumentGpuSnapshot = null', 'const canvasPaintNodeIds = new Set');
assert(partialGpuHandoff.includes('partialDocumentGpuRasterSubstitutionReady = false'), 'partial GPU candidates must retain the complete raster until replacement tiles can hand off atomically');
const partialGpuApply = between('function applyPartialDocumentGpuOverlaySnapshot', 'function replaceCanvasLayerEntries');
assert(partialGpuApply.includes('gpuSceneSnapshot.documentPartialRasterSubstitutionReady !== true'), 'navigation must not duplicate partial GPU pixels over a complete raster');
const partialGpuCompose = between('const partialDocumentGpuReady = !!(', 'const partialCoverageRects =');
assert(partialGpuCompose.includes('partialDocumentGpuRasterSubstitutionReady &&'), 'partial GPU pixels may become visible only with an exact raster-substitution handoff');
const mutationRelease = between('function documentNodePreviewCanReleaseAfterDocumentDraw', 'function beginPaintMutationPreview');
assert(mutationRelease.includes('sceneDocumentTileDrawState.snapshotSignature'), 'document drag preview must wait for the current tile snapshot');
assert(mutationRelease.includes('sceneDocumentTilesHaveExactReadyImages'), 'document drag preview must not release to stale fallback tiles');
assert(mutationRelease.includes('endSettlingDocumentNodePreview()'), 'settled document previews must be removed after replacement pixels draw');
assert(mutationRelease.includes('paintMutationPreviewCanReleaseToDocumentRaster()'), 'paint preview release must retry after tile draws');

const positionHarness = createPositionTestHarness(createPositionTestPresentation().read({ node: { id: 'continuity', type: 'RECTANGLE' } }));
try {
  const markup = positionHarness.render();
  for (const [property, label] of [['x', 'X-position'], ['y', 'Y-position'], ['rotation', 'Rotation']]) {
    const carrier = markup.match(new RegExp(`<label class="[^"<>]*design-position-field--${property}[^"<>]*">[\\s\\S]*?<\\/label>`))?.[0] || '';
    assert(carrier.includes('design-position-field--persistent-editor'), `${label} retains one prefix/input shell`);
    assert.match(carrier, /autoComplete="off"/i, `${label} disables autocomplete`);
    assert.match(carrier, /size="1"/);
    assert.match(carrier, /spellCheck="false"/i);
    assert(carrier.includes(`aria-label="${label}" role="spinbutton"`), `${label} exposes its spinbutton`);
    positionHarness.state().beginEdit(property);
    positionHarness.state().setDraft('41.');
    assert.equal(positionHarness.state().edit.draft, '41.', 'publication keeps the exact focused draft');
    assert(positionHarness.calls.some(call => call[0] === 'preview' && call[2] === 41), `${label} dispatches the scoped native preview`);
    positionHarness.state().finishEdit();
    assert(positionHarness.calls.some(call => call[0] === 'finish' && call[2] === 'commit'), `${label} completes its native transaction`);
  }
} finally { positionHarness.dispose(); }
const positionNativeCommands = fs.readFileSync(path.join(root, 'apps/viewer_app/viewer-app/inspector-position-native-commands.js'), 'utf8');
assert(positionNativeCommands.includes('interactive: true, scheduleRefresh: false'), 'Position live writes use the non-rebuilding interactive path');
assert(positionNativeCommands.includes('preserveCurrentCanvasOnPendingRaster: true'), 'Position scalar preview preserves the painted canvas during pending raster work');
const positionCommit = between('function commitSelectedBranchPositionValue', 'function updateSelectedNodeInteractive');
assert(positionCommit.includes("historyDomain: 'inspector-position'"), 'Position commits must own imported-node local history');
assert(viewerCssSource.includes('.design-position-field--persistent-editor.is-inline-editing .design-input'), 'focused X/Y must retain the stable field shell');
assert(viewerCssSource.includes('height: var(--figma-compact-control-height);\n      place-items: center;\n      cursor: ew-resize;'), 'X/Y scrub prefixes must own the full compact-control hit target');
const layoutContinuitySnapshot = createLayoutTestPresentation().read({ node: { id: 'layout-continuity', type: 'RECTANGLE', width: 93.5, height: 41.25 } });
for (const property of ['width', 'height']) {
  const field = layoutContinuitySnapshot.fields.find(field => field.id === property);
  assert(field?.persistent === true && field.editable === true, `freeform ${property} must keep its actual Layout input mounted at rest`);
}
const layoutContinuityMarkup = renderLayoutSnapshot(layoutContinuitySnapshot);
assert.match(layoutContinuityMarkup, /design-field--persistent-editor design-layout-field--persistent-editor/, 'Atomic Layout retains the stable persistent carrier');
assert.match(layoutContinuityMarkup, /<input[^>]+aria-label="Width"[^>]+value="93.5"/, 'resting Width is a real input');
assert.match(layoutContinuityMarkup, /<input[^>]+aria-label="Height"[^>]+value="41.25"/, 'resting Height is a real input');
assert(viewerCssSource.includes('.design-layout-field--persistent-editor .design-inline-editor'), 'persistent Layout inputs must own stable 63px input geometry');
const appearanceContinuity = createAppearanceTestPresentation();
const appearanceMarkup = renderAppearanceSnapshot(appearanceContinuity.read({ active: true, editable: true,
  node: { id: 'appearance-continuity', type: 'RECTANGLE', opacity: 0.375, cornerRadius: 7.25, visible: true } }));
assert.match(appearanceMarkup, /design-field--persistent-editor design-appearance-field design-appearance-field--persistent-editor/, 'Appearance values use one persistent input owner');
assert(!appearanceMarkup.includes('<strong'), 'Appearance fields must not swap display with duplicate editors');
assert.match(appearanceMarkup, /<input[^>]*aria-label="Opacity"[^>]*value="38%"/, 'Appearance opacity keeps its native percent formatter in a resting input');
assert.match(appearanceMarkup, /<input[^>]*aria-label="Corner radius"[^>]*value="7.25"/, 'Appearance corners keep fractional values in a resting input');
assert(appearanceMarkup.includes('design-appearance-field-icon--opacity'), 'Opacity retains its measured 24px scrub icon slot');
for (const [visible, checked] of [[true, 'false'], [false, 'true']]) {
  const markup = renderAppearanceSnapshot(appearanceContinuity.read({ active: true, editable: true,
    node: { id: 'visibility', type: 'RECTANGLE', visible } }));
  assert.match(markup, new RegExp(`role="checkbox" aria-checked="${checked}"`), 'Appearance checkbox means hidden');
}
const mixedAppearance = renderAppearanceSnapshot(appearanceContinuity.read({ active: true, editable: true,
  node: { id: 'mixed', type: 'RECTANGLE', __mixedSelection: true, __mixedSelectionValues: { visible: { kind: 'mixed' } } } }));
assert.match(mixedAppearance, /role="checkbox" aria-checked="mixed"/, 'Appearance visibility exposes the native mixed state');
assert(viewerCssSource.includes('.design-appearance-field--persistent-editor .design-inline-editor'), 'Appearance inputs must stay mounted at rest');
assert(source.includes("String(snapshot.historyDomain || '').startsWith('inspector-')"), 'all inspector mutation domains must own imported-node undo history');
assert(source.includes("['position', 'appearance', 'layout', 'effects', 'text'].includes(historyKind)"), 'interactive inspector mutations must receive one shared history domain mapping');
assert(source.includes('function renderInspectorForDiscreteLiveMutation()'), 'discrete inspector actions must update inspector data without releasing the canvas preview');
const autoLayoutReflowEntries = between('function autoLayoutReflowEntriesForDraft', 'function autoLayoutNumericPropertyRequiresReflow');
assert(autoLayoutReflowEntries.includes('!documentRecordsEquivalent(current, entry.node)'), 'Auto Layout reflow batches must omit unchanged document drafts');
assert(autoLayoutReflowEntries.includes('!documentRecordsEquivalent(current, entry.object)'), 'Auto Layout reflow batches must omit unchanged local drafts');
assert(autoLayoutReflowEntries.includes('reflowDescendants: false'), 'parent Auto Layout edits must preserve untouched nested component geometry');
const selectedFastMutation = between('function syncSelectedNodeFast', 'function clearDerivedNodeCaches');
assert(selectedFastMutation.includes('stableAutoLayoutDraftForReflow(selected, rawDraft)'), 'Auto Layout reflow must materialize legacy alignment before geometry changes');
assert(selectedFastMutation.includes('applyMixedAutoLayoutEntries(nextEntries,'), 'Auto Layout reflow must commit through the shared mixed-owner batch');
const mixedAutoLayoutCommit = between('function applyMixedAutoLayoutEntries', 'function syncSelectedNodeFast');
assert(mixedAutoLayoutCommit.includes('mirrorNodeMutationBatchToRealtime(documentEntries, previousNodesById)'), 'Auto Layout reflow must mirror one atomic realtime document batch');
const { createInspectorLayoutRecordCommand } = await import('../apps/viewer_app/viewer-app/inspector-layout-record-command.js');
const { moveGridTrack } = await import('../apps/viewer_app/viewer-app/grid-track-utils.js');
const continuityTracks = [{ id: 'a', mode: 'FIXED', value: 43, resolvedSize: 43 }, { id: 'b', mode: 'FILL', value: 2, resolvedSize: 81 }];
let reorderedTracks;
const gridTrackCommand = createInspectorLayoutRecordCommand({
  tracks: node => node.gridColumnTracks, reorderTrack: moveGridTrack,
  withTracks(node, axis, tracks) { assert.strictEqual(axis, 'column');reorderedTracks = tracks;return { ...node, gridColumnTracks: tracks }; },
})({ kind: 'track-reorder', axis: 'column', id: 'a', beforeId: null });
const reorderedGrid = gridTrackCommand.mutate({ id: 'grid', gridColumnTracks: continuityTracks });
assert.deepStrictEqual(reorderedGrid.gridColumnTracks.map(track => track.id), ['b', 'a'], 'Grid reorder resolves current canonical tracks by stable identity');
assert.deepStrictEqual(reorderedTracks[1], continuityTracks[0], 'Grid reorder preserves complete native track metadata');
assert(gridTrackCommand.options.reflowAutoLayout && gridTrackCommand.options.directAutoLayoutReflow, 'Grid reorder requests the shared atomic reflow owner');
assert(gridTrackCommand.options.preserveCurrentCanvasOnPendingRaster, 'Grid reorder retains painted pixels while the replacement is pending');
const mutationRefresh = between('function refreshAfterNodeMutation', 'function updateNodeById');
assert(mutationRefresh.includes('clearDerivedNodeCaches({ preserveRasterAssets: preserveRaster })'), 'preserved mutation refreshes must retain tile and node-image assets');
assert(mutationRefresh.includes('if (options.derivedCachesAlreadyInvalidated !== true)'), 'coalesced fast mutations must be able to skip duplicate derived-cache invalidation');
const liveMutationRefreshMerge = between('function mergeLiveMutationRefreshOptions', 'function scheduleImageAdjustmentLiveRefresh');
assert(liveMutationRefreshMerge.includes('previous.derivedCachesAlreadyInvalidated === true\n        && next.derivedCachesAlreadyInvalidated === true'), 'coalesced refreshes may skip cache invalidation only when every request already invalidated');
const liveMutationRefreshFrame = between('function scheduleLiveMutationRefreshFrame', 'function markPaintMutationDocumentDirty');
assert(liveMutationRefreshFrame.includes('derivedCachesAlreadyInvalidated: options.derivedCachesAlreadyInvalidated === true'), 'live mutation frames must forward the pre-invalidated cache contract to refreshAfterNodeMutation');
const interactiveNodeStart = source.indexOf('function updateSelectedNodeInteractive(');
assert(interactiveNodeStart >= 0);
const interactiveNodeMutation = source.slice(interactiveNodeStart, source.indexOf('\n    function ', interactiveNodeStart + 10));
assert(interactiveNodeMutation.includes('scheduleInspectorMutationPreviewRelease()'), 'direct Auto Layout edits must release their visual bridge through the continuity gate');
assert(interactiveNodeMutation.includes('renderInspectorForDiscreteLiveMutation()'), 'discrete Auto Layout edits must refresh dependent inspector values before the visual bridge releases');
assert(interactiveNodeMutation.includes('refreshInspectorPreview: options.directAutoLayoutReflow === true'), 'direct Auto Layout refreshes must rebuild their branch overlay from the new scene snapshot');
assert(interactiveNodeMutation.includes('derivedCachesAlreadyInvalidated: true'), 'fast inspector mutations must not invalidate derived caches again in their coalesced refresh');
const discreteInspectorRefresh = between('function renderInspectorForDiscreteLiveMutation', 'function renderDesignFlyouts');
assert(!discreteInspectorRefresh.includes('invalidateInspector'), 'live inspector refreshes must retain the memo and commit only changed markup');
assert(inspectorCoreSource.includes('function reconcileInspectorDesignPanel(nextHtml)'), 'inspector commits must reconcile stable design sections before replacing the full body');
assert(inspectorCoreSource.includes("sectionIdentity(section, sectionAttribute)"), 'section reconciliation uses the shared native/island identity');
const identityStart = inspectorCoreSource.indexOf('function sectionIdentity(');
const resolvedStart = inspectorCoreSource.indexOf('function resolvedSection(', identityStart);
const resolvedEnd = inspectorCoreSource.indexOf('// Debounce timer', resolvedStart);
assert(identityStart >= 0 && resolvedStart > identityStart && resolvedEnd > resolvedStart);
const sectionOwners = Function('inspectorIslands', `${inspectorCoreSource.slice(identityStart, resolvedEnd)};return {sectionIdentity,resolvedSection};`)(null);
const nativeSection = { outerHTML: '<section>same</section>', getAttribute: key => key === 'data-design-section' ? 'fill' : null, hasAttribute: () => false };
assert.equal(sectionOwners.sectionIdentity(nativeSection, 'data-design-section'), 'fill');
assert.equal(sectionOwners.resolvedSection(nativeSection, {...nativeSection}), nativeSection, 'unchanged native sections retain identity');
const changedSection = { ...nativeSection, outerHTML: '<section>new</section>' };
assert.equal(sectionOwners.resolvedSection(nativeSection, changedSection), changedSection);
const islandSlot = { ...nativeSection, hasAttribute: key => key === 'data-inspector-react-slot' };
const retainedSlot = { ...islandSlot };
const islandOwners = Function('inspectorIslands', `${inspectorCoreSource.slice(identityStart, resolvedEnd)};return {sectionIdentity,resolvedSection};`)({
  sectionKey: () => 'position', retainSlot: () => retainedSlot,
});
assert.equal(islandOwners.sectionIdentity(islandSlot, 'data-design-section'), 'position');
assert.equal(islandOwners.resolvedSection(islandSlot, {...islandSlot}), retainedSlot, 'React descendants are retained through the stable island owner');
[
  ['function cancelNodeResize', 'function updateNodeResize'],
  ['function cancelNodeRotate', 'function updateNodeRotate'],
  ['function cancelDocumentVectorPointDrag', 'function finishDocumentVectorPointDrag'],
  ['function cancelDocumentRadiusDrag', 'function updateDocumentRadiusDrag'],
].forEach(([start, end]) => {
  const owner = between(start, end);
  assert.match(owner, /renderInspector\(\);[\s\S]*?renderCanvas\(false, \{\s*skipInspector: true/, `${start} must keep one explicit inspector owner and skip the canvas tail`);
});
const textShortcutMutation = between('function updateSelectedTextShortcutTarget', 'function adjustSelectedTextFontSize');
assert(!textShortcutMutation.includes('renderCanvas('), 'text shortcuts must rely on their mutation owner instead of rendering the canvas twice');
assert(!textShortcutMutation.includes('renderInspector('), 'text shortcuts must rely on their mutation owner instead of rendering the inspector twice');
const inspectorReleaseGate = between('function inspectorPreviewCanReleaseToDocumentRaster', 'function inspectorMutationPreviewReleaseBlocked');
assert(inspectorReleaseGate.includes('sceneDocumentSnapshot?.contentRevision !== documentContentRevision'), 'inspector previews must not release against a pre-mutation scene snapshot');
assert(inspectorReleaseGate.includes('sceneDocumentVisualCommittedAt < previewStartedAt'), 'inspector previews must remain mounted until post-mutation document pixels commit');
assert(inspectorReleaseGate.includes('requiresDocumentRaster === true && !sceneDocumentSnapshot?.markup'), 'raster-backed inspector previews must survive transient empty scene snapshots');
const inspectorPreviewBegin = between('function beginInspectorMutationPreview', 'function inspectorReconcileElementPath');
assert(!inspectorPreviewBegin.includes('window.clearTimeout(state.inspectorMutationPreviewReconcileTimer)'), 'a new preview must not discard pending post-preview inspector reconciliation');
const inspectorReconcileContinuity = between('function captureInspectorReconcileContinuity', 'function scheduleInspectorMutationPreviewReconcile');
assert(inspectorReconcileContinuity.includes('el.inspectorScroll?.scrollTop || 0'), 'post-preview inspector reconciliation must preserve inspector scroll');
assert(inspectorReconcileContinuity.includes('document.activeElement'), 'post-preview inspector reconciliation must preserve the focused inspector editor');
assert(inspectorReconcileContinuity.includes('inspectorElementForReconcileIdentity(continuity.focusIdentity)'), 'post-preview inspector reconciliation must restore semantic field identity before child index');
assert(inspectorReconcileContinuity.includes('focusedElement.focus?.({ preventScroll: true })'), 'restoring the focused inspector editor must not move inspector scroll');
assert(inspectorReconcileContinuity.includes('focusedElement.setSelectionRange('), 'post-preview inspector reconciliation must preserve the input caret or selection');
assert(inspectorReconcileContinuity.includes('Math.min(Math.max(continuity.selectionStart, 0), valueLength)'), 'restored inspector carets must clamp to the reconciled value length');
const inspectorReconcileSchedule = between('function scheduleInspectorMutationPreviewReconcile', 'function endInspectorMutationPreview');
assert(inspectorReconcileSchedule.includes('liveInspectorMutationOwnsInspectorBody()'), 'reconciliation must defer while any live inspector owner is active');
assert(inspectorReconcileSchedule.includes('state.inspectorMutationPreviewReconcilePending = false'), 'reconciliation must clear its durable pending state only after rendering');
assert(inspectorReconcileSchedule.includes('commitsAfter > commitsBefore'), 'reconciliation metrics must count actual inspector body commits');
assert.strictEqual((inspectorReconcileSchedule.match(/renderInspector\(\);/g) || []).length, 1, 'post-preview reconciliation must perform exactly one regular inspector render');
assert(!inspectorReconcileSchedule.includes('renderInspectorForDiscreteLiveMutation'), 'post-preview reconciliation must use the regular inspector renderer');
const inspectorPreviewEnd = between('function endInspectorMutationPreview', 'function scheduleInspectorMutationPreviewRelease');
assert(inspectorPreviewEnd.includes('if (options.reconcile === true)'), 'generic preview teardown must not reconcile explicit cancels or kind transitions');
assert(inspectorPreviewEnd.includes('scheduleInspectorMutationPreviewReconcile()'), 'natural preview teardown must schedule its inspector reconciliation');
const inspectorReleaseSchedule = between('function scheduleInspectorMutationPreviewRelease', 'function activeInspectorPreviewNode');
assert(inspectorReleaseSchedule.includes('endInspectorMutationPreview({ reconcile: true })'), 'only continuity-gated natural release must opt into inspector reconciliation');
const appearanceEscape = between('function designInlineFieldEscapeCommits', 'function parseInspectorNumericValue');
assert(appearanceEscape.includes("action === 'appearance-opacity'"), 'Opacity Escape must keep the live value like Figma');

const fitViewport = between('function fitViewport', 'function currentZoomPercent');
assert(!fitViewport.includes('toolbarHeight'), 'floating quick toolbar must not shrink canvas fit');
assert(
  fitViewport.includes('const paddingX = state.prototypePlaybackActive ? 48 : 25;'),
  'canvas fit must preserve the measured editor and prototype horizontal gutters',
);
assert(
  fitViewport.includes('const paddingTop = state.prototypePlaybackActive ? 60 : 25;'),
  'canvas fit must preserve the measured editor and prototype top gutters',
);
assert(
  fitViewport.includes('const paddingBottom = state.prototypePlaybackActive ? 60 : 85;'),
  'canvas fit must reserve the measured editor toolbar gutter and prototype bottom gutter',
);
assert(fitViewport.includes('fittedViewportCamera'), 'canvas fit must use the shared camera result');
const fittedCamera = between('function fittedViewportCamera', 'function canvasGeometryHost');
assert(fittedCamera.includes('safePaddingTop - safePaddingBottom'), 'camera fallback must center inside asymmetric vertical padding');
const fitSelection = between('function fitSceneRectInViewport', 'function switchVisiblePageByOffset');
assert(fitSelection.includes(': 40;'), 'normal selection fit must preserve the measured Figma horizontal gutter');
assert(fitSelection.includes('const paddingTop = 40;'), 'selection fit must preserve the measured Figma top gutter');
assert(fitSelection.includes('const paddingBottom = 52 + toolbarHeight;'), 'selection fit must reserve the measured toolbar-side gutter');
const zoomSelection = between("case 'view.zoom-selection':", "case 'clipboard.paste-over-selection':");
assert(zoomSelection.includes('paddingX: singleTextEntry ? 37 : 40'), 'single Text selection fit must preserve its measured tighter Figma gutter');
assert(source.includes('const renderDeriveCacheByPageId = new Map()'), 'heavy-page derive results must survive page navigation');
assert(source.includes('renderDeriveCache = renderDeriveCacheByPageId.get(page.id) || null'), 'rendering must restore the active page derive cache');
assert(source.includes('renderDeriveCacheByPageId.set(page.id, renderDeriveCache)'), 'derive rebuilds must populate the per-page cache');
assert(source.includes('function clearRenderDeriveCaches()'), 'document mutations and render-mode changes must invalidate every page derive cache');
assert(source.includes("beacon.id = 'viewer-performance-audit-snapshot'"), 'audit routes must expose the latest numeric camera pipeline snapshot');
assert(source.includes("commitSceneCameraTransformStats(transformStats, 'deferred-transform-only', transformStart)"), 'interactive camera updates must publish the shared timing schema');
const cameraTransform = between('function updateSceneTransform', 'function commitSceneCameraTransformStats');
assert(cameraTransform.includes('options.interactivePan === true'), 'camera navigation must retain the explicit pan lifecycle');
assert(cameraTransform.includes('compositeOnly: deferSceneRefresh'), 'deferred navigation must first reuse retained raster pixels');
assert(cameraTransform.includes('allowPartialCoverage: options.allowPartialCoverage === true || (deferSceneRefresh && useDocumentTiles)'), 'full-page pans must require complete viewport coverage while tiles retain their temporary partial coverage');
const panViewport = between('function panViewportBy', 'function primaryPointerInteractionId');
assert(panViewport.includes('interactivePan: options.interactivePan !== false'), 'every pan must identify itself even when the current page uses the full-raster fallback instead of tiles');
assert.match(source, /state\.viewport\.panY = state\.dragging\.panY[\s\S]*?updateSceneTransform\(\{[\s\S]*?deferSceneRefresh: true,[\s\S]*?interactivePan: true,[\s\S]*?sceneRefreshDelayMs: 90,/, 'space/middle-button drag pan must use the same full-raster continuity path as wheel pan');
const canvasColorSync = between('function canvasBackgroundCssColor', 'function normalizeCanvasPageBackgroundColor');
assert(canvasColorSync.includes('function syncCanvasColorVariable(page = currentPage())'), 'canvas color synchronization must follow the active page');
assert(canvasColorSync.includes('const color = currentPageCanvasColor(page)'), 'the Page inspector color must be the infinite-canvas source');
assert(canvasColorSync.includes("document.documentElement.style.setProperty('--canvas', color)"), 'the resolved Page color must publish through the single root CSS owner');
assert(canvasColorSync.includes('renderHosts.base?.setClearColor?.(canvasBackgroundClearColor(color))'), 'the base WebGL clear must consume the exact same resolved Page color');
assert(!canvasColorSync.includes("el.viewport?.style.setProperty('--canvas'"), 'the viewport must inherit the root canvas color instead of duplicating it');
assert(!canvasColorSync.includes("el.sceneStage?.style.setProperty('--canvas'"), 'the stage must inherit the root canvas color instead of duplicating it');
assert(!canvasColorSync.includes("el.sceneGpuLayer?.style.setProperty('--canvas'"), 'the GPU carrier must not become a second CSS canvas-color owner');
assert(!canvasColorSync.includes("el.sceneDocumentLayer?.style.setProperty('--canvas'"), 'the document carrier must inherit the root canvas color instead of duplicating it');
const renderHostSnapshots = between('function buildRenderHostSnapshots', 'function renderHostSnapshotsFor');
assert.match(renderHostSnapshots, /const baseSnapshot = \{[\s\S]*?showPage: false,/, 'the base host must not draw a bounds-sized legacy page fill over the inspector-owned infinite canvas');
assert.match(extractedRenderHostSource, /const baseSnapshot = \{[\s\S]*?showPage: false,/, 'the extracted render host must preserve the same infinite-canvas contract');
const gpuDocumentSnapshot = between('function buildSceneDocumentGpuSnapshot', 'function renderTextOnPathSvgNode');
assert(!gpuDocumentSnapshot.includes('document-bg'), 'the native GPU document plane must not add a page-bounds background quad');
assert(!gpuDocumentSnapshot.includes('documentSnapshot.backgroundColor'), 'the native GPU document plane must reveal the infinite canvas below it');
assert(!extractedSceneGpuSource.includes('document-bg'), 'the extracted GPU document plane must not reintroduce a page-bounds background quad');
const tileDocumentLayerDraw = between('function drawSceneDocumentTilesLayer', 'function sceneDocumentGpuReady');
assert(!tileDocumentLayerDraw.includes('paintCtx.fillRect(snap.pageBounds'), 'the tile canvas must stay transparent outside real document pixels');
const canvasRenderHostConfig = between('function renderHostConfig', 'function updateGpuBackedState');
assert(canvasRenderHostConfig.includes('clearColor: canvasBackgroundClearColor()'), 'the first base WebGL frame must start from the CSS canvas color');
const gpuBackedState = between('function updateGpuBackedState', 'function ensureRenderHost');
assert(gpuBackedState.includes('const baseCanvasReady = !!renderHosts.base?.isReady?.();'), 'only the opaque base WebGL owner may make the CSS canvas fallback transparent');
assert(!gpuBackedState.includes('sceneDocumentLayerCanvasReady()'), 'a transparent document Canvas2D plane must not suppress the CSS canvas fallback');
const documentSnapshotPublish = between('sceneDocumentSnapshot = (', 'updateGpuBackedState();');
assert(!documentSnapshotPublish.includes('currentPageBackgroundColor(page)'), 'Page color alone must not create a document-plane snapshot');
assert(!documentSnapshotPublish.includes('backgroundColor:'), 'the transparent document snapshot must not retain a second Page-color owner');
assert(source.includes('syncCanvasColorVariable(page);'), 'page mutation and rendering paths must synchronize the active Page color');
const documentComposite = between('function compositeSceneDocumentLayerFromDrawnViewport', 'function drawSceneDocumentLayer');
assert(documentComposite.includes('options.allowPartialCoverage !== true'), 'settled raster recrops must still replace transformed interaction pixels');
assert(documentComposite.includes('!sceneDocumentLayerHasCurrentPageCanvas()'), 'interactive composites must never reuse another page canvas');
assert.match(documentComposite, /if \(!sceneDocumentNavigationCanvasCoversViewport\(\{[\s\S]*?\}\)\) \{\s*return false;/, 'compositor reuse must reject any uncovered viewport edge');
const documentLayerDraw = between('function drawSceneDocumentLayer', 'function activeImageAdjustmentCanvasPaintEntry');
assert.match(documentLayerDraw, /if \(options\.compositeOnly === true && !\(useDocumentTiles && sceneDocumentTileSnapshot\)\) \{\s*if \(\s*sceneDocumentLayerHasCurrentPageCanvas\(\) &&\s*compositeSceneDocumentLayerFromDrawnViewport\(\{[\s\S]*?\}\)\s*\) \{\s*return;\s*\}\s*parityTraceLog\('scene-document-composite-miss'[\s\S]*?\}\);\s*\}\s*const visibleTileImagesReady/, 'an uncovered full-page composite must continue to the raster draw rather than publish an empty strip');
assert(documentLayerDraw.includes('const bridgeTileHandoffWithFullRaster = !!('), 'tile navigation must retain the complete raster until visible tile images are drawable');
assert(documentLayerDraw.includes('!visibleTileImagesReady'), 'the tile handoff bridge must release only after visible tile images are drawable');
assert(documentLayerDraw.includes('sceneDocumentRasterDrawnMatchesSnapshot()'), 'the tile handoff bridge must only reuse the exact current-page raster already painted on canvas');
assert.match(
  documentLayerDraw,
  /useDocumentTiles && sceneDocumentTileSnapshot && !bridgeTileHandoffWithFullRaster[\s\S]*?drawSceneDocumentTilesLayer\(options\);/,
  'tile drawing must not replace an exact full raster while the visible tile set is incomplete',
);
assert(documentLayerDraw.includes('allowPartialCoverage: options.allowPartialCoverage === true'), 'interactive raster composites must preserve the caller partial-coverage contract');
assert(!documentLayerDraw.includes('paintCtx.fillStyle = sceneDocumentSnapshot.backgroundColor'), 'the full-raster canvas must not repaint a moving page-bounds background');
assert(!documentLayerDraw.includes('paintCtx.fillRect('), 'the full-raster canvas must not fill the derived document bounds as a page surface');
assert(documentLayerDraw.includes('const preserveCurrentPageRasterWhilePending = !!('), 'imported-node edits must participate in pending-raster continuity');
assert(documentLayerDraw.includes('sceneDocumentLayerHasCurrentPageCanvas()'), 'inspector edits may bridge only from a committed current-page canvas');
assert(!documentLayerDraw.includes('state.documentNodePreview?.settling === true'), 'text and typography edits must not require a geometry-preview settling owner to retain the committed raster');
assert(documentLayerDraw.includes('&& !preserveCurrentPageRasterWhilePending'), 'full-page preview suppression must defer to the requested current-page continuity bridge');
assert(cameraTransform.includes('allowPartialCoverage: options.allowPartialCoverage === true || (deferSceneRefresh && useDocumentTiles)'), 'only deferred tile frames may assume partial viewport coverage');
assert(source.includes('supplementalImageCount: supplementalImageEntries.length'), 'the audit snapshot must attribute full-page raster supplemental work');

assert(variableConsumptionSource.includes('binding?.value ?? null'), 'variable bindings must preserve direct falsy values');
assert(variableConsumptionSource.includes("typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string'"), 'variable bindings must accept direct typed values');
for (const field of ['BORDER_TOP_WEIGHT', 'BORDER_RIGHT_WEIGHT', 'BORDER_BOTTOM_WEIGHT', 'BORDER_LEFT_WEIGHT']) {
  assert(variableConsumptionSource.includes(`case '${field}'`), `${field} must resolve into per-side stroke geometry`);
}
const materializeTree = between('function materializeSymbolTree', 'function collectOverlayRenderableNodes');
assert(!materializeTree.includes('source.visible === false'), 'variable-bound visible nodes must resolve before instance pruning');
assert(materializeTree.includes('clone = resolveNodeVariablePaints(clone)'), 'instance clones must resolve variable visibility before pruning');

assert(!source.includes('Math.max(Math.min(node.opacity ?? 1, 1), 0.08)'), 'document previews must render true zero opacity');
assert(!source.includes('Math.max(Math.min(selected.opacity ?? 1, 1), 0.08)'), 'interactive previews must render true zero opacity');
const textAtlas = between('function documentTextAtlasEntry', 'function buildSceneGpuTextSnapshotWithState');
assert(textAtlas.includes('fillPaint?.opacity'), 'GPU text opacity must include fill-paint opacity');
const domText = between('function renderTextOverlayNode', 'function documentDomTextOverlayEligible');
assert(domText.includes('fillPaint?.opacity'), 'DOM text opacity must include fill-paint opacity');
const strokedPaths = between('function renderStrokedPaths', 'function collectFocusNodeIds');
assert(strokedPaths.includes('${style.attrs || \'\'}'), 'vector stroke markup must emit paint opacity/blend attributes');

const pendingFillSwap = between('function scheduleInteractivePaintPreviewPendingSwap', 'function interactiveFillHasRenderableReplacement');
assert(!pendingFillSwap.includes('attempt <'), 'image preview swaps must not replace source pixels on a frame-count timeout');
assert(
  pendingFillSwap.indexOf('previewNodes.forEach') < pendingFillSwap.indexOf('previousPreviewNodes.forEach'),
  'paint preview swaps must mount replacement pixels before removing the previous preview',
);
const committedVectorMarkup = between('function renderVectorSvgNode', 'function renderTextSvgNode');
assert(committedVectorMarkup.includes('const fillBundle = renderPaintedPaths('), 'committed imported vectors must retain their fill renderer');
assert(committedVectorMarkup.includes('const strokeBundle = nodeUsesFillPathStrokeFallback(node)'), 'committed imported vectors must retain their stroke renderer');
assert(committedVectorMarkup.includes('${fillBundle.bodyMarkup}${maskedStrokeBodyMarkup}'), 'committed imported vectors must paint fill and stroke in one render result');
assert(committedVectorMarkup.includes('${strokeBundle.bodyMarkup}${fillBundle.bodyMarkup}'), 'opaque OUTSIDE vector strokes must paint beneath their fill without a second antialiased mask edge');
assert(committedVectorMarkup.includes('decodedOutsideStrokeNeedsInteriorMask(node, strokeVectorPaths)'), 'committed decoded OUTSIDE strokes must exclude their expanded interior half');
const vectorOverlayMarkup = between('function renderVectorOverlayNode', 'function renderTextOverlayNode');
assert(vectorOverlayMarkup.includes('data-node-id="${escapeHtml(node.id'), 'interactive vector previews must expose node ownership');
assert(vectorOverlayMarkup.includes('const fillBundle = renderPaintedPaths('), 'interactive imported vectors must retain their fill renderer');
assert(vectorOverlayMarkup.includes('const strokeBundle = nodeUsesFillPathStrokeFallback(node)'), 'interactive imported vectors must retain their stroke renderer');
assert(vectorOverlayMarkup.includes('${fillBundle.bodyMarkup}${maskedStrokeBodyMarkup}'), 'interactive imported vectors must retain masked fill-first composition for non-opaque OUTSIDE fills');
assert(vectorOverlayMarkup.includes('${strokeBundle.bodyMarkup}${fillBundle.bodyMarkup}'), 'interactive opaque OUTSIDE vector strokes must paint beneath their fill');
assert(vectorOverlayMarkup.includes('decodedOutsideStrokeNeedsInteriorMask(node, strokeVectorPaths)'), 'interactive decoded OUTSIDE strokes must exclude their expanded interior half');
const boxBackedVector = between('function boxBackedVectorNode', 'function gpuPaintedShapeKind');
assert(boxBackedVector.includes('renderableStrokeVectorPaths(node).length'), 'ellipses with rejected inflated stroke outlines must fall back to aligned shape strokes');
const paintedBoxSvg = between('function renderPaintedBoxSvgNode', 'function renderVectorSvgNode');
assert(paintedBoxSvg.includes('sceneDocumentStrokeShapeMarkup('), 'shape-backed ellipse rendering must retain Figma stroke alignment');
const interactivePaintPreview = between('function renderInteractivePaintPreviewNode', 'function updateReusableInteractivePaintedBoxPreview');
assert(interactivePaintPreview.includes('renderVectorOverlayNode(selected'), 'imported vector and ellipse paint edits must use the complete vector preview renderer');
assert(interactivePaintPreview.includes('vector-overlay-node--interactive-fill'), 'imported vector paint previews must use the shared interactive fill owner');
const interactiveFillSourceVisibility = between('function syncInteractiveFillSourceVisibility', 'function renderInteractivePaintPreviewLayer');
assert(interactiveFillSourceVisibility.includes('.vector-overlay-node--interactive-fill[data-node-id]'), 'interactive vector previews must hide the matching committed source only after replacement exists');
const tileSnapshotBuild = between('function buildSceneDocumentTileSnapshot', 'function refreshSceneDocumentTileSnapshot');
assert(tileSnapshotBuild.includes('const rasterSubstitutionNodeIds = partialGpuRasterSubstitutionReady'), 'tile snapshots must distinguish GPU promotion from raster substitution readiness');
assert(tileSnapshotBuild.includes('? gpuPromotedNodeIds\n        : null'), 'GPU-promoted nodes must remain raster-owned while substitution is not ready');
assert(tileSnapshotBuild.includes('gpuPromotedNodeIds: rasterSubstitutionNodeIds'), 'tile collection must exclude only substitution-ready promoted nodes');
const nodeImagePrimitive = between('function nodeImagePaintedRectPrimitive', 'function sceneDocumentRasterCanvasPaintedRect');
assert(nodeImagePrimitive.includes('flipY: false'), 'per-node SVG textures must preserve their top-left raster orientation');
const renderHostConfig = between('function renderHostConfig', 'function updateGpuBackedState');
assert(renderHostConfig.includes("colorSpace: 'srgb'"), 'the document-overlay host must keep sRGB texture and command values in sRGB');
assert(!renderHostConfig.includes("colorSpace: 'display-p3'"), 'the document-overlay host must not reinterpret sRGB raster-equivalence pixels as Display P3');
const fillHexInputHandler = between("el.inspectorBody.addEventListener('input'", "el.inspectorBody.addEventListener('change'");
assert(fillHexInputHandler.includes('normalizedDesignHexInputValue(fillHexInput.value)'), 'Fill hex input must normalize the staged value');
assert(fillHexInputHandler.includes('fillHexInput.dataset.inspectorInvalid'), 'Fill hex input must validate the staged value');
assert(!fillHexInputHandler.includes('commitDesignFillRowHexInput('), 'Fill hex input must not commit on every input event');
const fillHexChangeHandler = between("el.inspectorBody.addEventListener('change'", "el.inspectorBody.addEventListener('pointerdown'");
assert(fillHexChangeHandler.includes('commitDesignFillRowHexInput(fillHexInput'), 'Fill hex change must remain a commit owner');
const fillHexKeyHandler = between("el.inspectorBody.addEventListener('keydown'", "el.inspectorBody.addEventListener('focusout'");
assert(fillHexKeyHandler.includes("event.key === 'Enter'"), 'Fill hex keyboard handling must retain Enter commit semantics');
assert(fillHexKeyHandler.includes('commitDesignFillRowHexInput(fillHexInput'), 'Fill hex Enter must remain a commit owner');
const paintCollectionUpdate = between('function updatePaintCollection', 'function updateImageAdjustmentPreviewPaint');
assert(paintCollectionUpdate.includes('preview.documentHistorySnapshot = pushDocumentNodeChangesHistorySnapshot('), 'imported paint previews capture native document delta history');
assert(paintCollectionUpdate.includes('refreshInspectorDocumentHistorySnapshot('), 'subsequent paint previews refresh the same history snapshot');
assert(paintCollectionUpdate.includes('markPaintMutationDocumentDirty(selected.id)'), 'paint edits must invalidate only the selected node tile cells');
const localPaintUpdate = paintCollectionUpdate.slice(
  paintCollectionUpdate.indexOf('const selectedLocal = selectedLocalInspectorTarget()'),
  paintCollectionUpdate.indexOf('const selected = selectedNode()', paintCollectionUpdate.indexOf('const selectedLocal = selectedLocalInspectorTarget()')),
);
assert(localPaintUpdate.includes('interactive: options.interactive === true'), 'local paint previews must forward their interactive mutation state');
const paintTileInvalidation = between('function markPaintMutationDocumentDirty', 'function paintMutationPreviewCanReleaseToDocumentRaster');
assert(paintTileInvalidation.includes('bumpDocumentSpatialRev(dirtyRect)'), 'paint mutation invalidation must bump same-bounds tile revisions');
const inspectorLeafPreview = between('function renderInteractiveInspectorPreviewNode', 'function unionRenderRects');
assert.match(inspectorLeafPreview, /standalonePreviewMarkup = renderPaintedBoxNode\(selected, sceneBounds\)[\s\S]*?return standalonePreviewMarkup;/, 'leaf paint previews must publish the complete painted-box renderer output');
assert(!inspectorLeafPreview.includes('paintStackRenderLayers('), 'leaf paint previews must not rebuild fill-only paint layers');
const selectionFrameMarkup = between('function renderDocumentSelectionFrameMarkup', 'function documentNodeHandleKind');
assert(selectionFrameMarkup.includes('canvasOwnsSelectionLabels'), 'imported selection labels must have one canvas/GPU owner');
assert(selectionFrameMarkup.includes('frameEligible && !canvasOwnsSelectionLabels'), 'DOM selection chrome must not duplicate a canvas-owned frame label');
const clipSupport = between('function rectangularEffectiveClipRect', 'function vectorWrapperPaintShapeKind');
assert(!clipSupport.includes('rectContainsRect'), 'complex clips must not be promoted using bounding-box containment');

const resizePreview = between('function updateNodeResize', 'function finishNodeResize');
assert(resizePreview.includes('preserveViewportBounds: false'), 'resize-with-children must not compensate page-origin changes twice');

const draftSync = between('function syncDraftObjectDom', 'function renderDraftObject');
assert(draftSync.includes('[data-local-draft-slot="true"]'), 'geometry drafts must own a dedicated persistent DOM slot');
assert(draftSync.includes('slot.innerHTML = nextMarkup'), 'geometry draft updates must replace only the draft subtree');
const draftUpdate = between('function updateDraft', 'function finishDraft');
assert(draftUpdate.includes('if (!syncDraftObjectDom())'), 'geometry pointer moves must patch the draft subtree before falling back to a full canvas render');
assert(source.includes('data-local-draft-slot="true"'), 'the scene-stage DOM must mount the persistent geometry draft slot');
assert(source.includes('sceneStageCommitCount: sceneStageDomCommitCount'), 'the audit beacon must count full scene-stage DOM commits');
assert(source.includes('draftPatchCount: draftDomPatchCount'), 'the audit beacon must count draft-only DOM patches');
assert(source.includes('draftPatchLastMs: draftDomPatchLastMs'), 'the audit beacon must time the latest draft-only patch');

const documentCollection = between('function collectPageRenderableNodes', 'function buildPageRenderableDocumentSceneNodes');
assert(documentCollection.includes('.filter(nodeHasRenderableExtent)'), 'document collection must retain zero-height and zero-width lines');
const focusedCollection = between('function collectFocusedNodes', 'function collectOverlayRenderableNodes');
assert(focusedCollection.includes('nodeHasRenderableExtent(node)'), 'focused collection must retain line nodes');
const vectorOverlayCollection = between('function collectVectorOverlayNodes', 'function collectPaintedBoxNodes');
assert(vectorOverlayCollection.includes('nodeHasRenderableExtent(node)'), 'vector overlays must retain horizontal and vertical lines');
assert(fillSectionSource.includes("const variableLabel = options.suppressVariableLabel !== true ? boundVariableLabel : ''"), 'unbound fills and strokes must not infer variable labels from matching RGB');

console.log('render continuity regressions passed');

}
main().catch(error => { console.error(error); process.exitCode = 1; });

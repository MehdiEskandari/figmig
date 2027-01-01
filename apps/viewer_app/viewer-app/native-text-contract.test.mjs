import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createSelectionController } from '../state/selection-controller.js';
import {
  NATIVE_TEXT_TOOL_DEFAULTS,
  nativeTextAutoSizeMetrics,
  nativeTextLineHeightPx,
} from './native-text-tool-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function occurrences(source, pattern) {
  return Array.from(source.matchAll(pattern)).length;
}

test('text pointer-down opens existing Text once and leaves creation suppression to pointer-up', () => {
  const pointerDown = sourceBetween(
    "el.sceneStage.addEventListener('pointerdown', (event) => {",
    "el.sceneStage.addEventListener('contextmenu', (event) => {",
  );
  const branchStart = pointerDown.indexOf("state.activeTool === 'text'");
  const branchEnd = pointerDown.indexOf('if (beginGradientHandleDrag(event))', branchStart);
  assert.notEqual(branchStart, -1, 'missing Text pointer-down branch');
  assert.notEqual(branchEnd, -1, 'missing end of Text pointer-down branch');
  const textPointerDown = pointerDown.slice(branchStart, branchEnd);

  assert.match(textPointerDown, /startDraft\(event\)/);
  assert.match(textPointerDown, /nativeTextPointerTarget\(\{/);
  assert.match(textPointerDown, /pointerTarget\.kind === 'local'/);
  assert.match(textPointerDown, /focusLocalObjectSelection\(pointerTarget\.id, \{ render: false \}\)/);
  assert.match(textPointerDown, /openLocalObjectTextEditor\(pointerTarget\.object\)/);
  assert.match(textPointerDown, /pointerTarget\.kind === 'document'/);
  assert.match(textPointerDown, /openDocumentTextEditor\(pointerTarget\.id\)/);
  assert.match(textPointerDown, /state\.suppressSceneClick\s*=\s*pointerTarget\.kind !== 'create'/);
  assert.match(textPointerDown, /event\.preventDefault\(\)/);
  assert.match(textPointerDown, /event\.stopPropagation\(\)/);
});

test('Text tool validates the exact text bounds before opening an existing editor', () => {
  const hitSource = sourceBetween(
    'function documentTextNodeAtClientPoint(clientX, clientY, page = currentPage())',
    'function selectionCandidateArea(entry)',
  );

  assert.match(hitSource, /worldPointInsideNodeRect\(point\.worldX, point\.worldY, textNode\)/);
});

test('the focused canvas text editor exposes the live document editing semantics and exact name', () => {
  const markupSource = sourceBetween(
    'function localTextEditorMarkup(sceneBounds)',
    'function localFrameVisualStyle(item)',
  );

  assert.match(markupSource, /const textEditorAccessibleName = 'Text'/);
  assert.match(markupSource, /data-local-text-editor-input="true"/);
  assert.match(markupSource, /role="document"/);
  assert.match(markupSource, /aria-label="\$\{escapeHtml\(textEditorAccessibleName\)\}"/);
  assert.match(markupSource, /aria-multiline="true"/);
});

test('a missing Apple Text optical face stays native instead of aliasing Display', () => {
  const aliasSource = sourceBetween(
    'function sceneFontFamilyIsAppleTextOpticalFace(family)',
    'function sceneDocumentFontAliasSrc(primaryFamily, descriptor)',
  );
  const stackSource = sourceBetween(
    'function sceneFontFamilyCssValue(family)',
    'function sceneDocumentFontStyleMarkup()',
  );

  assert.match(aliasSource, /normalized === 'sf pro text' \|\| normalized === 'sf ui text'/);
  assert.match(aliasSource, /sceneDocumentHasExactFontFamily\(family\)/);
  assert.match(aliasSource, /if \(sceneFontFamilyIsAppleTextOpticalFace\(primary\)\) \{\s*return \[\];\s*\}/);
  assert.match(stackSource, /sceneDocumentUsesHostAppleTextFace\(primary\)/);
  assert.match(stackSource, /\['-apple-system', 'BlinkMacSystemFont'\]/);
  assert.match(stackSource, /\[\.\.\.hostAppleTextFamilies, \.\.\.stack\]/);
});

test('text metric calibration revisions invalidate stale persisted editor geometry', () => {
  const signatureSource = sourceBetween(
    'function sceneTextMetricCalibrationSignature(node)',
    'function sceneTextMetricCalibrationCurrent(node)',
  );

  assert.match(viewerSource, /const SCENE_TEXT_METRIC_CALIBRATION_VERSION = 2/);
  assert.match(signatureSource, /String\(SCENE_TEXT_METRIC_CALIBRATION_VERSION\)/);
});

test('virtual instance text invalidates stale decoded glyphs against its master source', () => {
  const initialNodeSource = sourceBetween(
    'function sceneTextInitialNode(node)',
    'function sceneTextDecodedLineEntries(node)',
  );
  const decodedOwnerSource = sourceBetween(
    'function sceneTextDecodedLineEntries(node)',
    'function sceneTextDecodedGlyphCanvasPath(glyph)',
  );

  assert.match(initialNodeSource, /node\.sourceNodeId/);
  assert.match(initialNodeSource, /initialNodeById\.get\(sourceNodeId\) \|\| nodeById\.get\(sourceNodeId\)/);
  assert.match(decodedOwnerSource, /function sceneTextDecodedLineEntries\(node\)[\s\S]*?sceneTextInitialNode\(node\)/);
  assert.match(decodedOwnerSource, /function sceneTextDecodedGlyphEntries\(node\)[\s\S]*?sceneTextInitialNode\(node\)/);
});

test('decoded ABC Whyte outlines preserve the audited Figma baseline across paint owners', () => {
  const decodedOwnerSource = sourceBetween(
    'function sceneTextDecodedGlyphBaselineResidual(node)',
    'function sceneTextDecodedGlyphCanvasPath(glyph)',
  );

  assert.match(decodedOwnerSource, /primaryFontFamily\(node\?\.fontFamily\) === 'ABC Whyte'/);
  assert.match(decodedOwnerSource, /Math\.abs\(\(Number\(node\?\.fontSize\) \|\| 0\) - 16\) <= 0\.01/);
  assert.match(decodedOwnerSource, /textFontWeight\(node\) === 400/);
  assert.match(decodedOwnerSource, /return -0\.5/);
  assert.ok(occurrences(decodedOwnerSource, /sceneTextDecodedGlyphBaselineResidual\(node\)/g) >= 2);
  assert.ok(occurrences(decodedOwnerSource, /y: roundMetric\(\(Number\(glyph\.y\) \|\| 0\) \+ baselineResidual\)/g) >= 2);
});

test('native Text enters node and parent indexes before shared selection runs', () => {
  const insertSource = sourceBetween(
    'function insertNativeDocumentNode(nextNode, options = {})',
    'function nativeVectorPathRecord(',
  );
  const creationSource = sourceBetween(
    'function createDocumentTextNodeAt(event)',
    'function addTextAnnotationAt(event)',
  );

  assert.ok(insertSource.indexOf('syncNodeRecord(nextNode.id, nextNode)') < insertSource.indexOf('childrenById.set(parentId, siblingIds)'));
  assert.ok(insertSource.indexOf('childrenById.set(parentId, siblingIds)') < insertSource.indexOf('const insertedNode = nodeById.get(nextNode.id) || nextNode'));
  assert.ok(insertSource.indexOf('const insertedNode = nodeById.get(nextNode.id) || nextNode') < insertSource.indexOf('return insertedNode'));
  assert.ok(creationSource.indexOf('insertNativeDocumentNode(nextNode') < creationSource.indexOf('focusDocumentSelection(nextId'));
  assert.match(creationSource, /parentId\s*=\s*bestDocumentTextParentAtPoint\(/);
  assert.match(creationSource, /layersUi\.changeLayerDisclosure\(\{ pageId: state\.pageId, add: \[parentId\] \}\)/);
});

test('created Text converges canvas, Layers, and inspector through one selection pipeline', () => {
  const creationSource = sourceBetween(
    'function createDocumentTextNodeAt(event)',
    'function addTextAnnotationAt(event)',
  );
  const focusSource = sourceBetween(
    'function focusDocumentSelection(nodeId, options = {})',
    'function selectCurrentPageForInspector(options = {})',
  );

  assert.equal(occurrences(creationSource, /focusDocumentSelection\(/g), 1);
  assert.match(creationSource, /focusDocumentSelection\(nextId,\s*\{/);
  assert.match(focusSource, /selectionController\.commit\(\{/);
  assert.match(focusSource, /syncSelectionSurfaces\(\{/);

  const state = {
    selectedId: null,
    selectedLayerTreeId: null,
    selectedLayerTreeIds: [],
    layerSelectionAnchorId: null,
    activeLocalObjectId: null,
    activeCommentId: null,
    pendingScrollNodeId: null,
    pendingCenterNodeId: null,
    layerKeyboardNavigationActive: false,
  };
  createSelectionController(state).commit({
    targetKind: 'doc',
    selectedId: 'text:1',
    pendingScrollNodeId: 'text:1',
  });

  assert.equal(state.selectedId, 'text:1');
  assert.equal(state.selectedLayerTreeId, 'text:1');
  assert.deepEqual(state.selectedLayerTreeIds, ['text:1']);
  assert.equal(state.layerSelectionAnchorId, 'text:1');
  assert.equal(state.activeLocalObjectId, null);
});

test('native Text defaults and autosize follow the mirrored auto-width contract', () => {
  assert.deepEqual(NATIVE_TEXT_TOOL_DEFAULTS, {
    fontFamily: 'Inter',
    fontSize: 12,
    fontWeight: 400,
    fontStyle: 'Regular',
    lineHeightUnit: 'AUTO',
    lineHeightPercent: 125,
    lineHeightPx: 15,
    letterSpacing: 0,
    letterSpacingUnit: 'PERCENT',
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'TOP',
    textDecorationSkipInk: true,
  });
  assert.equal(nativeTextLineHeightPx(), 15);
  assert.deepEqual(nativeTextAutoSizeMetrics({
    text: 'Text\nLonger',
    fontSize: 32,
    lineHeightPx: 48,
    letterSpacingPx: 1,
    measureLine: (line) => ({ Text: 64, Longer: 96 }[line]),
  }), {
    width: 101,
    height: 96,
    lineHeightPx: 48,
    lineCount: 2,
  });
});

test('Text creation consumes session typography memory and falls back through the shared defaults', () => {
  const createSource = sourceBetween(
    'function createDocumentTextNodeAt(event)',
    'function addTextAnnotationAt',
  );

  assert.match(createSource, /nativeTextToolTypographyPatch\(state\.lastUsedTextToolTypography \|\| \{\}, \{/);
  assert.match(createSource, /resolveStyleRef:\s*resolveStyleNode/);
});

test('Text typography memory persists per session and covers shared selection plus style creation', () => {
  const memorySource = sourceBetween(
    'function rememberTextToolTypography(node)',
    'window.__figmaViewerDebug = {',
  );
  const styleCreationSource = sourceBetween(
    'function createDocumentStyleFromSelection(kind, collection = \'fills\', options = {})',
    'function textStylePatch(styleNode, targetNode = null)',
  );
  const startupSource = sourceBetween(
    'state.persistenceKey = buildPersistenceKey();',
    'restoreSidebarUiPrefs();',
  );

  assert.match(memorySource, /window\.sessionStorage\?\.setItem\(TEXT_TOOL_TYPOGRAPHY_SESSION_KEY/);
  assert.match(memorySource, /function restoreTextToolTypographyMemory\(\)/);
  assert.match(memorySource, /parsed\?\.version !== TEXT_TOOL_TYPOGRAPHY_SESSION_VERSION/);
  assert.match(memorySource, /function rememberSingleTextSelection\(entry\)/);
  assert.match(styleCreationSource, /rememberTextToolTypography\(source\.sourceLocalObjectId\s*\? inspectorNodeForLocalObject\(localObjectForId\(source\.sourceLocalObjectId\)\) : nodeById\.get\(source\.id\)\)/);
  assert.ok(
    startupSource.indexOf('restoreTextToolTypographyMemory()')
      < startupSource.indexOf('applyViewerLocationState'),
  );
  assert.match(viewerSource, /rememberSingleTextSelection,\s*prepareLocalSelectionCommit:[\s\S]*prepareMixedSelectionCommit/);
  assert.match(viewerSource, /rememberSingleTextSelection\(\{ kind: 'document', targetId: nextSelectedId \}\)/);
});

test('Text input publishes one same-frame resize/name update to Canvas, Layers, Inspector, and a11y', () => {
  const layerNameSyncSource = sourceBetween(
    'function syncSidebarLayerNodeName(node)',
    'function syncDocumentTextEditorInput(',
  );
  const inputSource = sourceBetween(
    'function syncDocumentTextEditorInput(',
    'function syncLocalTextEditorInput(',
  );
  const inspectorPresentation = sourceBetween(
    "immediateLocalPresentation.subscribe('inspector', (snapshot) => {",
    "immediateLocalPresentation.subscribe('accessibility', (snapshot) => {",
  );

  assert.match(inputSource, /nativeDocumentTextResizeMetrics\(node, text, node\.textAutoResize, \{\s*metricBaseline: editor\.textMetricBaseline/);
  assert.match(inputSource, /syncNodeBranchRecordsFast\(\[\{\s*nodeId:\s*node\.id,\s*node:\s*nextNode/);
  assert.match(inputSource, /name:\s*nextName/);
  assert.match(inputSource, /text,/);
  assert.match(inputSource, /width:\s*metrics\.width/);
  assert.match(inputSource, /height:\s*metrics\.height/);
  assert.match(inputSource, /localWidth:\s*metrics\.width/);
  assert.match(inputSource, /localHeight:\s*metrics\.height/);
  assert.match(inputSource, /source:\s*'canvas-text-editor'/);
  assert.match(inputSource, /kind:\s*'text'/);
  assert.match(inputSource, /textEditorPresentationInteractionOptions\(\s*provisionalNextEditor/);
  assert.doesNotMatch(inputSource, /syncNodeRecord\(/);
  assert.doesNotMatch(inputSource, /syncSidebarLayerNodeName\(/);
  assert.doesNotMatch(inputSource, /renderInspector\(\)/);
  assert.match(layerNameSyncSource, /label\.textContent\s*=\s*layerTreeDisplayName\(node\)/);
  assert.match(layerNameSyncSource, /if \(!isVariantNode\(node\)\) \{\s*return String\(node\.name \|\| shortType\(node\.type\)\);/s);
  assert.doesNotMatch(inputSource, /renderCanvas\(/);
  assert.match(viewerSource, /subscribe\('layers'[\s\S]*entry\.changedFields\.includes\('name'\)[\s\S]*syncSidebarLayerNodeName\(record\)/);
  assert.match(inspectorPresentation, /snapshot\.source === 'canvas-text-editor'/);
  assert.match(inspectorPresentation, /snapshot\.source !== 'canvas-text-editor'[\s\S]*renderInspector\(\)/);
  assert.equal(inspectorPresentation.match(/publishInspectorSections\(\)/g)?.length, 1);
  assert.match(viewerSource, /const immediateInspectorNumericFields = new Set\(\[[\s\S]*?'width',\s*'height',/);
  assert.match(inspectorPresentation, /changedFields\.forEach\([\s\S]*?immediateInspectorNumericFields\.has\(property\)[\s\S]*?Number\(inspectorNode\?\.\[property\]\)[\s\S]*?updateDesignPropertyFieldPreview\(property,[\s\S]*?\{ publishReact: false \}/);
  assert.match(viewerSource, /subscribe\('accessibility'[\s\S]*presentationRevision:\s*snapshot\.revision/);
});

test('inspector Text content commits through the persistent imported metric baseline', () => {
  const autosizeOwner = sourceBetween(
    'function textNodeWithInspectorMutationAutoSize(sourceNode, draftNode)',
    'function syncDocumentTextEditorInput(',
  );
  const commitOwner = sourceBetween(
    'function commitSelectedNodeMutation(mutator, target = null, options = {})',
    'function layoutGuideEntriesForNodeWithWorldRect',
  );
  const contentOwner = sourceBetween(
    'function commitInspectorTextContentDraft(textInput)',
    "el.inspectorBody.addEventListener('click'",
  );

  assert.match(autosizeOwner, /nativeTextInspectorMutationResult\(sourceNode, draftNode, \{/);
  assert.match(autosizeOwner, /resizeNode: \(node, resizeOptions\) => textNodeWithTypographyAutoSize\(node, resizeOptions\)/);
  assert.match(commitOwner, /textNodeWithInspectorMutationAutoSize\(node, mutator\(node\)\)/);
  assert.match(contentOwner, /textContentMutationPatch\(node, nextText, textContentForNode\(node\)\)/);
  assert.match(contentOwner, /syncSidebarLayerNodeName\(nextNode\)/);
  assert.match(contentOwner, /renderQuickToolbar\(\)/);
});

test('text auto-size measures the same transformed content that the canvas renders', () => {
  const resizeOwner = sourceBetween(
    'function nativeDocumentTextResizeMetrics(node, text, requestedMode = node?.textAutoResize, options = {})',
    'function nativeDocumentTextAutoSize(node, text)',
  );

  assert.match(resizeOwner, /const renderedText = applyTextCase\(text, node\?\.textCase\)/);
  assert.match(resizeOwner, /nativeTextResizeMetrics\(\{\s*text: renderedText,/);
  assert.match(resizeOwner, /const renderedBaselineText = metricBaseline[\s\S]*applyTextCase\(metricBaseline\.sourceText, node\?\.textCase\)/);
  assert.match(resizeOwner, /nativeTextCalibratedAutoWidth\(\{[\s\S]*text: renderedText,[\s\S]*sourceText: renderedBaselineText/);
  assert.match(resizeOwner, /nativeTextAutoSizeMetrics\(\{\s*text: renderedBaselineText,/);
  assert.match(resizeOwner, /options\.applyFigmaGuardWithoutBaseline === true/);
  assert.match(resizeOwner, /applyFigmaGuardWithoutBaseline,/);
});

test('decoded uppercase spacing calibration is limited to untouched imported text metrics', () => {
  const letterSpacingOwner = sourceBetween(
    'function letterSpacingCss(node)',
    'function cssGradientStops(stops, opacity = 1)',
  );

  assert.match(letterSpacingOwner, /const initialNode = sceneTextInitialNode\(node\)/);
  assert.match(letterSpacingOwner, /textContentForNode\(initialNode\) === textContentForNode\(node\)/);
  for (const property of ['fontFamily', 'fontStyle', 'fontSize', 'letterSpacing', 'letterSpacingUnit', 'textCase']) {
    assert.match(letterSpacingOwner, new RegExp(`['"]${property}['"]`));
  }
  assert.match(letterSpacingOwner, /decodedLineMetricsAreCurrent[\s\S]*sceneDocumentTextMeasureContext/);
});

test('imported top-aligned text uses the decoded Figma baseline across raster and atlas paths', () => {
  const baselineOwner = sourceBetween(
    'function sceneTextSvgBaselineOffset(node, fontFamily, fontSize, fontWeight, fontStyle, lineHeightPx, lines)',
    'function parityTraceTextMetrics(node, sceneBounds = null, extras = {})',
  );

  assert.match(baselineOwner, /Number\(node\?\.textLineBaselineY\)/);
  assert.match(baselineOwner, /String\(node\?\.textAlignVertical \|\| 'TOP'\)/);
  assert.match(baselineOwner, /decodedVerticalAlign === 'TOP'/);
  assert.match(baselineOwner, /return roundMetric\(decodedBaseline\)/);
});

test('plausible fixed centered and bottom text preserves decoded line origins across paint owners', () => {
  const placementOwner = sourceBetween(
    'function sceneTextSvgBaselineOffset(node, fontFamily, fontSize, fontWeight, fontStyle, lineHeightPx, lines)',
    'function parityTraceTextMetrics(node, sceneBounds = null, extras = {})',
  );

  assert.match(placementOwner, /\(decodedVerticalAlign === 'CENTER' \|\| decodedVerticalAlign === 'BOTTOM'\)/);
  assert.match(placementOwner, /return roundMetric\(decodedBaseline - blockOffsetY\)/);
  assert.match(placementOwner, /function sceneTextDecodedSingleLinePlacement\(/);
  assert.match(placementOwner, /decodedStartX \+ \(decodedLineWidth \* anchorFactor\)/);
  assert.match(placementOwner, /const autoHeightOwnsDecodedLineOrigin = autoResize === 'HEIGHT'/);
  assert.match(placementOwner, /!autoHeightOwnsDecodedLineOrigin &&\s*Math\.abs\(decodedAnchor - expectedAnchor\) > placementTolerance/);
  assert.match(placementOwner, /Math\.abs\(decodedAnchor - expectedAnchor\) > placementTolerance/);
  assert.match(placementOwner, /textX: roundMetric\(decodedStartX\)/);
  assert.match(placementOwner, /horizontalAlign: 'left'/);
  assert.match(placementOwner, /textAnchor: 'start'/);
  assert.ok(occurrences(viewerSource, /sceneTextDecodedSingleLinePlacement\(/g) >= 6);
});

test('auto-height SF Pro Display symbol labels preserve their decoded baseline residual', () => {
  const baselineOwner = sourceBetween(
    'function documentDomTextOverlayAutoBaselineShift(node)',
    'function renderTextOverlayNode(node, selectedTrailIds, hoveredTrailIds, sceneBounds)',
  );

  assert.match(baselineOwner, /autoResize === 'HEIGHT'/);
  assert.match(baselineOwner, /primaryFontFamily\(node\?\.fontFamily\) === 'SF Pro Display'/);
  assert.match(baselineOwner, /fontSize === 13/);
  assert.match(baselineOwner, /fontWeight === 400/);
  assert.match(baselineOwner, /String\(node\?\.textAlignVertical \|\| 'TOP'\)\.toUpperCase\(\) === 'TOP'/);
  assert.match(baselineOwner, /Number\.parseFloat\(lineHeightCss\(node\)\)/);
  assert.match(baselineOwner, /return 1/);
});

test('Imported Text edits retain the committed page raster until replacement pixels are ready', () => {
  const documentLayerDraw = sourceBetween(
    'function drawSceneDocumentLayer(options = {})',
    'function activeImageAdjustmentCanvasPaintEntry(options = {})',
  );
  const scheduledDocumentLayerDraw = sourceBetween(
    'function scheduleSceneDocumentLayerDraw(options = {})',
    'function clearTextAtlasState(stateRef)',
  );

  assert.match(scheduledDocumentLayerDraw, /auditScheduleCallsite/);
  assert.match(scheduledDocumentLayerDraw, /performanceAuditBeaconEnabled/);
  assert.match(documentLayerDraw, /options\.preserveCurrentCanvasOnPendingRaster === true/);
  assert.match(documentLayerDraw, /sceneDocumentLayerHasCurrentPageCanvas\(\)/);
  assert.doesNotMatch(documentLayerDraw, /state\.documentNodePreview\?\.settling === true/);
  assert.match(documentLayerDraw, /const preserveCurrentPageRasterWhilePending = !!\(/);
  assert.match(documentLayerDraw, /const suppressStaleRaster = sceneDocumentSnapshot\.suppressStaleRaster === true\s*&& !preserveCurrentPageRasterWhilePending/);
  assert.match(documentLayerDraw, /scheduledCallsite: String\(options\.auditScheduleCallsite \|\| ''\)/);
  assert.match(documentLayerDraw, /allowRasterRefresh: options\.allowRasterRefresh !== false/);
});

test('Imported Text editor keeps the decoded line box instead of the local-tool 24px minimum', () => {
  const editorMarkup = sourceBetween(
    'function localTextEditorMarkup(sceneBounds)',
    'function localFrameVisualStyle(item)',
  );
  const editorAutosize = sourceBetween(
    'function autosizeSceneTextarea(textarea)',
    'function syncSceneTransientEditors()',
  );

  assert.match(editorMarkup, /const editorTextBlockHeight = roundMetric\([\s\S]*metrics\.lineHeight/);
  assert.match(editorMarkup, /isDocumentTextEditor \? `\$\{editorTextBlockHeight\}px`/);
  assert.match(editorMarkup, /isDocumentTextEditor\s*\? Math\.max\(Number\(editor\.width\) \|\| metrics\.width, 1\)/);
  assert.doesNotMatch(editorMarkup, /isDocumentTextEditor\s*\? Math\.max\(Number\(editor\.width\) \|\| metrics\.width, 48\)/);
  assert.match(editorMarkup, /const editorDecodedLinePlacement = isDocumentTextEditor[\s\S]*sceneTextDecodedSingleLinePlacement\(/);
  assert.match(editorMarkup, /text-indent:\$\{roundMetric\(editorDecodedLinePlacement\.textX \/ editorMetricScaleX\)\}px/);
  assert.match(editorMarkup, /const editorBaselineShift = isDocumentTextEditor[\s\S]*documentDomTextOverlayAutoBaselineShift\(documentNode\)/);
  assert.match(editorMarkup, /editorBaselineShift \? `translateY\(\$\{editorBaselineShift\}px\)`/);
  assert.match(editorMarkup, /scaleX\(\$\{roundScaleMetric\(editorMetricScaleX\)\}\)/);
  assert.match(editorMarkup, /box-shadow:0 \$\{roundMetric\(-editorBaselineShift\)\}px 0 1px/);
  assert.match(editorMarkup, /documentDomTextOverlayVerticalAlign\(documentNode\)/);
  assert.match(editorAutosize, /const minHeight = Math\.max\(Number\(textarea\.dataset\.minHeight\) \|\| 24, 24\)/);
  assert.match(editorAutosize, /textarea\.dataset\.documentTextEditor === 'true'[\s\S]*const documentMinHeight = Math\.max\(Number\(textarea\.dataset\.minHeight\) \|\| 1, 1\)/);
  assert.match(editorAutosize, /const nextHeight = textarea\.classList\?\.contains\('local-text-editor--rich'\)\s*\? documentMinHeight\s*: Math\.max\(textarea\.scrollHeight, documentMinHeight, 1\)/);
});

test('Imported Text metric calibration survives live typing and the commit handoff', () => {
  const calibrationOwner = sourceBetween(
    'function textNodeWithEditorMetricCalibration(node, editor)',
    'function documentTextEditorColor(node)',
  );
  const liveInput = sourceBetween(
    'function syncDocumentTextEditorInput(',
    'function syncLocalTextEditorInput(',
  );
  const commit = sourceBetween(
    'function commitLocalTextEditor()',
    'function bestDocumentTextParentAtPoint(page, worldX, worldY)',
  );
  const resizeMetrics = sourceBetween(
    'function nativeDocumentTextResizeMetrics(node, text, requestedMode = node?.textAutoResize, options = {})',
    'function activeTextEditorOwnsPresentationRecord(record, editor = state.localTextEditor)',
  );
  const fastSink = sourceBetween(
    'function syncNodeBranchRecordsFast(nextNodes, options = {})',
    'function syncNativeToolLiveGeometryRecordsFast(nextNodes, options = {})',
  );

  assert.match(calibrationOwner, /textMetricScaleX: normalizedTextMetricScaleX\(editor\?\.textMetricScaleX\)/);
  assert.match(calibrationOwner, /textMetricLineHeightPx:/);
  assert.match(calibrationOwner, /textMetricBaselineY:/);
  assert.match(calibrationOwner, /textMetricSignature: sceneTextMetricCalibrationSignature\(next\)/);
  assert.match(liveInput, /nativeDocumentTextResizeMetrics\(node, text, node\.textAutoResize, \{[\s\S]*textMetricScaleX: editor\.textMetricScaleX,[\s\S]*textMetricLineHeightPx: editor\.textMetricLineHeightPx/);
  assert.match(liveInput, /const nextNode = reverted\s*\? cloneNodeRecord\(reverted\.changes\[0\]\.before\)\s*: textNodeWithEditorMetricCalibration\(\{/);
  assert.match(liveInput, /deferredDerivedCaches: true/);
  assert.match(liveInput, /deferDerivedCaches: true/);
  assert.doesNotMatch(liveInput, /publishScenePerformanceAuditSnapshot\(\)/);
  assert.match(commit, /\(current\) => textNodeWithEditorMetricCalibration\(\{/);
  assert.match(commit, /finalizeDeferredDocumentTextEditorCaches\(draft\)/);
  assert.match(resizeMetrics, /measureText\(line\)\.width \* metricScaleX/);
  assert.match(resizeMetrics, /letterSpacingPx,\s*measureLine/);
  assert.match(fastSink, /if \(options\.deferDerivedCaches === true\)[\s\S]*pendingSoftDeriveNodeIds = null/);
});

test('legacy local Text shares sizing, editor, inspector, and persistence ownership', () => {
  const layoutSource = sourceBetween(
    'function localTextLayout(item)',
    'function localTextStyle(item)',
  );
  const openSource = sourceBetween(
    'function openLocalObjectTextEditor(item, options = {})',
    'function openDocumentTextEditor(nodeId, options = {})',
  );
  const liveSource = sourceBetween(
    'function syncLocalTextEditorInput(',
    'function createDocumentTextNodeAt(event)',
  );
  const inspectorWriteback = sourceBetween(
    'function localObjectFromInspectorDraft(currentObject, draftNode)',
    'function reflowLocalAutoLayoutObjects(',
  );
  const inputDispatch = sourceBetween(
    "el.sceneStageContent?.addEventListener('input', (event) => {",
    "el.sceneStageContent?.addEventListener('keydown', (event) => {",
  );

  assert.match(layoutSource, /nativeTextResizeMetrics\(\{/);
  assert.match(layoutSource, /mode:\s*normalizeTextAutoResizeMode\(item\?\.textAutoResize\)/);
  assert.match(openSource, /width:\s*metrics\.width/);
  assert.match(openSource, /height:\s*metrics\.height/);
  assert.match(openSource, /textAutoResize:\s*metrics\.mode/);
  assert.match(liveSource, /nativeDocumentTextResizeMetrics\(source, text, source\.textAutoResize, \{\s*metricBaseline: editor\.textMetricBaseline/);
  assert.match(liveSource, /pushLocalHistorySnapshot\('edit text'/);
  assert.match(liveSource, /syncLocalObjectBranchRecordsFast\(\s*reflow\.changedIds\.map\(\(objectId\) => \(\{\s*objectId,\s*object: nextById\.get\(objectId\),\s*\}\)\)\.filter\(\(entry\) => !!entry\.object\),\s*\{\s*primaryTargetId: object\.id/);
  assert.match(liveSource, /source:\s*'canvas-text-editor'/);
  assert.match(liveSource, /textEditorPresentationInteractionOptions\(nextEditor\)/);
  assert.doesNotMatch(liveSource, /replaceLocalObjectsState\(/);
  assert.doesNotMatch(liveSource, /renderInspector\(\)/);
  assert.doesNotMatch(liveSource, /renderCanvas\(/);
  assert.match(inputDispatch, /syncDocumentTextEditorInput\(textEditor, nativeEdit\)[\s\S]*syncLocalTextEditorInput\(textEditor, nativeEdit\)/);
  assert.match(inspectorWriteback, /nextObject\.text\s*=\s*String\(draftNode\.text \|\| ''\)/);
});

test('Text gesture completion separates click auto-width from drag fixed-size creation', () => {
  const finishSource = sourceBetween(
    'function finishDocumentTextDraft(draft, event = null)',
    'function finishDraft(event)',
  );
  const pointerDown = sourceBetween(
    "el.sceneStage.addEventListener('pointerdown', (event) => {",
    "el.sceneStage.addEventListener('contextmenu', (event) => {",
  );
  const startSource = sourceBetween(
    'function startDraft(event)',
    'function updateDraft(event)',
  );
  const completionSource = sourceBetween(
    'function completePointerAction(event)',
    "document.addEventListener('pointerup', completePointerAction)",
  );

  assert.match(pointerDown, /state\.activeTool === 'text'[\s\S]*startDraft\(event\)/);
  assert.match(startSource, /setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/);
  assert.ok(
    completionSource.indexOf("state.draftObject?.tool === 'text'")
      < completionSource.indexOf('if (commitRulerGuideDrag(event))'),
    'Text pointer-up must finish before generic interaction owners',
  );
  assert.match(finishSource, /nativeTextCreationSpecFromGesture\(\{/);
  assert.match(finishSource, /dragThreshold: CONST\.MOVE_MARQUEE_DRAG_THRESHOLD_PX/);
  assert.match(finishSource, /createDocumentTextNodeAt\(null, creationSpec\)/);
  assert.match(viewerSource, /state\.draftObject = null;\s*releasePointerCaptureSafe\(el\.sceneStage, draft\.pointerId\)/);
  assert.match(viewerSource, /el\.sceneStage\.addEventListener\('lostpointercapture'[\s\S]*finishDraft\(\{/);
  assert.match(finishSource, /returnToMoveToolAfterCreation\(\)/);
});

test('Text commit persists the live document value and returns through shared selection sync', () => {
  const commitSource = sourceBetween(
    'function commitLocalTextEditor()',
    'function bestDocumentTextParentAtPoint(',
  );
  const documentBranchEnd = commitSource.indexOf('const trimmed = text.trim();');
  assert.notEqual(documentBranchEnd, -1, 'missing document Text commit branch');
  const documentCommit = commitSource.slice(0, documentBranchEnd);

  assert.match(documentCommit, /persistLocalScene\(\)/);
  assert.match(documentCommit, /syncSelectionSurfaces\(\{/);
  assert.match(documentCommit, /forceInspector:\s*true/);
});

test('Escape discards an empty Text-tool node but commits nonempty text', () => {
  const discardSource = sourceBetween(
    'function discardEmptyCreatedDocumentText()',
    'function commitLocalTextEditor()',
  );
  const keydownSource = sourceBetween(
    "if (terminalAction === 'escape') {",
    "if (terminalAction === 'commit') {",
  );

  assert.match(discardSource, /editor\?\.createdByTextTool/);
  assert.match(discardSource, /localTextEditorValue\(\)\.trim\(\)/);
  assert.match(discardSource, /deleteNodeBranch\(node\.id\)/);
  assert.match(discardSource, /selectCurrentPageForInspector\(\{ render: false \}\)/);
  assert.match(keydownSource, /if \(discardEmptyCreatedDocumentText\(\)\) \{\s*return;\s*\}\s*commitLocalTextEditor\(\)/);
});

test('clicking outside also discards an untouched empty Text-tool node', () => {
  const outsidePointerSource = sourceBetween(
    "document.addEventListener('pointerdown', (event) => {",
    'const MOTION_CONTEXT_KEYFRAME_ACTIONS = Object.freeze({',
  );

  assert.match(outsidePointerSource, /state\.localTextEditor[\s\S]*?!discardEmptyCreatedDocumentText\(\)[\s\S]*?commitLocalTextEditor\(\)/);
});

test('centered auto-width Text keeps the click insertion anchor during live typing', () => {
  const syncSource = sourceBetween(
    'function syncDocumentTextEditorInput(',
    'function syncLocalTextEditorInput(',
  );
  const creationSource = sourceBetween(
    'function createDocumentTextNodeAt(event)',
    'function addTextAnnotationAt(event)',
  );

  assert.match(syncSource, /editor\.insertionAnchorX - \(metrics\.width \* 0\.5\)/);
  assert.match(syncSource, /x:\s*nextX/);
  assert.match(creationSource, /insertionAnchorX:\s*textAutoResize === 'WIDTH_AND_HEIGHT'/);
});

test('Text creation keeps its insertion undo while imported live typing uses one coalesced node delta', () => {
  const insertionSource = sourceBetween(
    'function insertNativeDocumentNode(nextNode, options = {})',
    'function nativeVectorPathRecord(',
  );
  const creationSource = sourceBetween(
    'function createDocumentTextNodeAt(event)',
    'function addTextAnnotationAt(event)',
  );
  const inputSource = sourceBetween(
    'function syncDocumentTextEditorInput(',
    'function syncLocalTextEditorInput(',
  );

  assert.equal(occurrences(insertionSource, /pushLocalHistorySnapshot\(/g), 1);
  assert.equal(occurrences(creationSource, /insertNativeDocumentNode\(/g), 1);
  assert.doesNotMatch(creationSource, /pushLocalHistorySnapshot\(/);
  assert.match(inputSource, /const separateTyping = !editor\.createdByTextTool \|\| !!editor\.originalText/);
  assert.match(inputSource, /const shouldCaptureDocumentHistory = startsLiveHistory && separateTyping/);
  assert.doesNotMatch(inputSource, /pushLocalHistorySnapshot\('edit text'/);
  assert.match(inputSource, /pushDocumentNodeChangesHistorySnapshot\('edit text', \[\{/);
  assert.match(inputSource, /textEditorHistory:\s*\{/);
  assert.match(inputSource, /refreshDocumentTextEditorHistorySnapshot\(/);
  assert.match(inputSource, /syncNodeBranchRecordsFast\(\[\{/);
  assert.match(inputSource, /history:\s*false/);

  const restoreSource = sourceBetween(
    'function restoreLocalHistorySnapshot(snapshot)',
    'function undoLocalHistory()',
  );
  assert.match(restoreSource, /nodes\.splice\(0, nodes\.length, \.\.\.cloneHistoryValue\(snapshot\.nodes \|\| \[\]\)\)/);
  assert.match(restoreSource, /rebuildNodeCollections\(\)/);
});

test('native Text uses remembered paint with a plain black fallback instead of parent-derived ink', () => {
  const creationSource = sourceBetween(
    'function createDocumentTextNodeAt(event)',
    'function addTextAnnotationAt(event)',
  );

  assert.match(creationSource, /const fallbackFills = \[localSolidPaint\('#000000'\)\]/);
  assert.match(creationSource, /nativeTextToolTypographyPatch\(state\.lastUsedTextToolTypography \|\| \{\}, \{/);
  assert.doesNotMatch(creationSource, /nativeInkColorForParent|colorVariableId/);
  assert.match(creationSource, /fills: typography\.fills\?\.length \? typography\.fills : fallbackFills/);
});

test('Text click creation has one canvas-render owner and never enters the shape draft preview', () => {
  const creationSource = sourceBetween(
    'function createDocumentTextNodeAt(event)',
    'function addTextAnnotationAt(event)',
  );
  const editorOpenSource = sourceBetween(
    'function openLocalTextEditor(options)',
    'function openDocumentTextEditor(nodeId, options = {})',
  );

  assert.equal(occurrences(creationSource, /openLocalTextEditor\(/g), 1);
  assert.doesNotMatch(creationSource, /renderCanvas\(/);
  assert.doesNotMatch(creationSource, /structuralMutationFinalize\(/);
  assert.doesNotMatch(creationSource, /state\.draftObject/);
  assert.doesNotMatch(creationSource, /state\.documentNodePreview\s*=\s*\{/);
  assert.match(creationSource, /state\.documentNodePreview\s*=\s*null/);
  assert.equal(occurrences(editorOpenSource, /renderCanvas\(/g), 1);
});

test('Imported Text calibrates against the active textarea before its first painted frame', () => {
  const calibrationSource = sourceBetween(
    'function documentTextEditorLiveOwnerMetricCalibration(node, textarea)',
    'function documentTextEditorHorizontalScale(node)',
  );
  const editorOpenSource = sourceBetween(
    'function openLocalTextEditor(options)',
    'function openDocumentTextEditor(nodeId, options = {})',
  );

  assert.match(calibrationSource, /textarea\.value = lineText/);
  assert.match(calibrationSource, /textarea\.scrollHeight \/ lineHeight/);
  assert.match(calibrationSource, /targetWidth - \(adjustmentPx \* gapCount\)/);
  assert.match(calibrationSource, /finally \{/);
  assert.match(calibrationSource, /textarea\.value = original\.value/);
  assert.match(editorOpenSource, /documentTextEditorLiveOwnerMetricCalibration\(/);
  assert.match(editorOpenSource, /syncActiveTextEditorPresentationDom\(traceNode\)/);
  assert.equal(occurrences(editorOpenSource, /renderCanvas\(/g), 1);
});

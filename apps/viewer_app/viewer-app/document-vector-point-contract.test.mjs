import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('document vector paths expose retained segment hit targets and midpoint insertion controls', () => {
  const markup = sourceBetween(
    'function documentVectorSegmentMarkup(node, geometry)',
    'function documentVectorPointMarkup(node)',
  );
  const pointerOwner = sourceBetween(
    "el.sceneStage.addEventListener('pointerdown', (event) => {",
    "el.sceneStage.addEventListener('pointermove', (event) => {",
  );

  assert.match(markup, /insertEditableVectorAnchor/);
  assert.match(markup, /data-document-vector-segment=/);
  assert.match(markup, /data-document-vector-insert-point=/);
  assert.match(pointerOwner, /insertDocumentVectorPoint\(Number\(vectorSegmentEl\.dataset\.documentVectorSegmentIndex\), event\)/);
  assert.match(viewerCss, /\.document-vector-segment-hit\s*\{[^}]*stroke:\s*transparent;[^}]*stroke-width:\s*12;/s);
  assert.match(viewerCss, /\.document-vector-editor-root\[data-vector-edit-tool="pen"\] \.document-vector-segment-hit\s*\{[^}]*cursor:\s*crosshair;/s);
});

test('document vector point mutations share one atomic history and retained render owner', () => {
  const commit = sourceBetween(
    'function commitDocumentVectorPointMutation(label, mutator, options = {})',
    'function insertDocumentVectorPoint(segmentIndex, event)',
  );

  assert.match(commit, /pushDocumentVectorPointHistorySnapshot\(label/);
  assert.match(commit, /syncSelectedNodeFast\(\(\) => draft,\s*\{[\s\S]*?softDerive:\s*false,[\s\S]*?fitGroupAncestors:\s*true/);
  assert.match(commit, /persistLocalScene\(\)/);
  assert.match(commit, /preserveSceneDocumentRaster:\s*true/);
  assert.match(commit, /preservePendingSceneDocumentRaster:\s*true/);
  assert.doesNotMatch(commit, /pushLocalHistorySnapshot/);
});

test('document point selection and subtool changes patch only the retained vector overlay', () => {
  const selection = sourceBetween(
    'function setVectorEditPointSelection(indices, options = {})',
    'function enterDocumentVectorEditMode(nodeId = state.selectedId, options = {})',
  );
  const subtool = sourceBetween(
    'function activateVectorEditSubtool(toolId, options = {})',
    'function documentVectorPathFromPoints(points, closed = true)',
  );
  const directPatch = sourceBetween(
    'function syncDocumentVectorEditorDom()',
    'function localPenPointHitRadius()',
  );

  assert.match(selection, /syncDocumentVectorEditorDom\(\)/);
  assert.match(selection, /state\.selectedVectorPointIndices = unique;[\s\S]*renderInspector\(\);[\s\S]*renderQuickToolbar\(\);[\s\S]*syncDocumentVectorEditorDom\(\)/);
  assert.doesNotMatch(selection, /requestAnimationFrame/);
  assert.match(subtool, /state\.vectorEditNodeId[\s\S]*syncDocumentVectorEditorDom\(\)/);
  assert.match(subtool, /isStrokeWidthProfileEditMode\(\)[\s\S]*state\.strokeWidthProfileEditTargetId = ''/);
  assert.match(directPatch, /root\.dataset\.vectorEditTool = state\.activeVectorEditTool/);
  assert.match(directPatch, /svg\.innerHTML = pointMarkup/);
  assert.doesNotMatch(directPatch, /renderCanvas|renderInspector|renderQuickToolbar/);
  assert.match(viewerSource, /function finishDocumentVectorPointDrag\(event\)[\s\S]*const geometryChanged =[\s\S]*if \(!geometryChanged\) \{[\s\S]*syncDocumentVectorEditorDom\(\)[\s\S]*return true;/);
});

test('document point chrome exposes bezier controls only for their selected anchor owner', () => {
  const markup = sourceBetween(
    'function documentVectorPointMarkup(node)',
    'function renderDocumentVectorEditorMarkup(sceneBounds)',
  );

  assert.match(markup, /visibleEditableVectorPointIndices\(geometry, selectedPoints\)/);
  assert.match(markup, /!visiblePointIndices\.has\(pointIndex\)/);
  assert.match(markup, /!visiblePointIndices\.has\(index\)/);
  assert.doesNotMatch(markup, /showControlHandles/);
});

test('document point paint, hit, cross, and Pen insert chrome stay screen-space at extreme zoom', () => {
  const segments = sourceBetween(
    'function documentVectorSegmentMarkup(node, geometry)',
    'function documentVariableWidthOverlayMarkup(node, geometry)',
  );
  const pointMarkup = sourceBetween(
    'function localPenPointWorldRadius(screenRadius = 4)',
    'function localPenControlHandlesMarkup(point, options = {})',
  );

  assert.match(segments, /const insertPointRadius = localPenPointWorldRadius\(4\)/);
  assert.match(segments, /r="\$\{insertPointRadius\}"/);
  assert.match(pointMarkup, /roundScaleMetric\(Math\.max\(Number\(screenRadius\) \|\| 0, 0\) \/ scale\)/);
  assert.match(pointMarkup, /return localPenPointWorldRadius\(7\)/);
  assert.match(pointMarkup, /options\.radiusIsWorldSpace === true[\s\S]*: localPenPointWorldRadius\(options\.radius \|\| 4\)/);
  assert.match(pointMarkup, /localPenPointWorldRadius\(Math\.max\(\(Number\(options\.radius\) \|\| 4\) - 1\.4, 1\.8\)\)/);
  assert.doesNotMatch(pointMarkup, /Math\.max\(4 \/ scale, 7\)/);
});

test('document vector shortcuts own drag cancel, Pen, Lasso, deletion, healing, and point nudging', () => {
  const resolver = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(commandId, event = null)',
  );
  const commandOwner = sourceBetween(
    'function runEditorShortcutCommand(commandId, event = null)',
    'function shortcutCommandForKeydown(event)',
  );

  assert.match(resolver, /unmodifiedEscape && state\.documentVectorPointDrag[\s\S]*return 'vector\.cancel-point-drag'/);
  assert.ok(
    resolver.indexOf("return 'vector.cancel-point-drag'")
      < resolver.indexOf("return 'vector.clear-point-selection'"),
    'Escape must cancel a live point drag before it can clear the point selection',
  );
  assert.match(commandOwner, /case 'vector\.cancel-point-drag':\s*return cancelDocumentVectorPointDrag\(\)/);
  assert.match(resolver, /event\.shiftKey \? 'vector\.delete-heal-points' : 'vector\.delete-points'/);
  assert.match(resolver, /directionalKey === 'ArrowLeft'\) return 'vector\.nudge-left'/);
  assert.match(resolver, /key === 'p'\) return 'vector\.activate-pen'/);
  assert.match(resolver, /key === 'q'\) return 'vector\.activate-lasso'/);
  assert.doesNotMatch(resolver, /directionalKey === 'ArrowLeft'[\s\S]{0,120}vector\.suppress-unsupported-edit/);
});

test('direct point drag history restores the pre-pointer selection while redo captures the committed selection', () => {
  const historySnapshot = sourceBetween(
    'function createDocumentVectorPointHistorySnapshot(label = \'\', options = {})',
    'function createLocalObjectsHistorySnapshot(label = \'\')',
  );
  const dragStart = sourceBetween(
    'function startDocumentVectorPointDrag(nodeId, pointIndex, event)',
    'function updateDocumentVectorPointDrag(event)',
  );
  const undo = sourceBetween(
    'function undoLocalHistory()',
    'function redoLocalHistory()',
  );

  assert.match(historySnapshot, /options\.selectedPointIndices !== undefined/);
  assert.match(historySnapshot, /snapshot\.selectedVectorPointIndices = Array\.isArray\(selectedPointIndices\)/);
  assert.match(dragStart, /const previousPointIndices = Array\.from\(selectedSet\)/);
  assert.match(
    dragStart,
    /pushDocumentVectorPointHistorySnapshot\('edit vector point', \{[\s\S]*selectedPointIndices: previousPointIndices/,
  );
  assert.match(
    undo,
    /createDocumentVectorPointHistorySnapshot\('redo', \{ nodeId: previous\.vectorEditNodeId \}\)/,
  );
});

test('per-anchor mirroring follows selected anchors and their control handles', () => {
  const selection = sourceBetween(
    'function documentVectorAnchorOrdinalsForHandleIndices(geometry, handleIndices = [])',
    'function documentVectorPointMirrorModes(node, geometry = editableDocumentVectorGeometry(node))',
  );
  const move = sourceBetween(
    'function documentVectorNodeWithPointDelta(node, pointIndices, deltaWorldX, deltaWorldY)',
    'function documentVectorNodeWithPointWorldPosition(node, pointIndices, property, worldValue)',
  );
  const mirrorChoice = sourceBetween(
    "if (action === 'set-vector-mirroring')",
    "if (activePenDraft?.points?.length)",
  );

  assert.match(selection, /model\.handleToAnchor\.get\(handleIndex\)/);
  assert.doesNotMatch(selection, /handle\?\.kind === 'anchor'/);
  assert.match(move, /mirroredEditableVectorHandleMoves/);
  assert.match(move, /documentVectorMirrorModeForHandle/);
  assert.match(mirrorChoice, /commitDocumentVectorPointMutation\('vector point mirroring'/);
  assert.match(mirrorChoice, /vectorPointMirrorModes:\s*modes/);
});

test('rotated native Lines enter the shared point editor through an invertible affine', () => {
  const geometry = sourceBetween(
    'function editableDocumentVectorGeometry(node)',
    'function vectorEditSelectedPointSet(node = activeDocumentVectorEditNode())',
  );
  const transforms = sourceBetween(
    'function documentVectorOwnWorldPoint(node, geometry, localPoint, sizeOverride = null)',
    'function documentVectorNodeWithEditablePath(node, geometry, nextPath)',
  );
  const editorMarkup = sourceBetween(
    'function renderDocumentVectorEditorMarkup(sceneBounds)',
    'function localPenPointHitRadius()',
  );

  assert.match(geometry, /isFigmaNativeLineNode\(node\)/);
  assert.match(geometry, /syntheticShape === 'LINE'/);
  assert.match(geometry, /nativeLineLocalMetrics\(node\)/);
  assert.doesNotMatch(geometry, /Math\.abs\(Number\(node\.rotation\)/);
  assert.match(transforms, /documentVectorLocalPointFromWorld/);
  assert.match(transforms, /const determinant = a \* d - b \* c/);
  assert.match(transforms, /applySceneDocumentAncestorTransformToPoint/);
  assert.match(transforms, /sceneDocumentVisualRotation|rotateSceneDocumentPoint/);
  assert.match(viewerSource, /function documentVectorNativeLineWithWorldPointMoves\(node, geometry, worldMoves\)[\s\S]*nativeLineGeometryFromEndpoints[\s\S]*normalizedNativeToolGeometryNode/);
  assert.match(viewerSource, /function documentVectorNodeWithPointDelta\(node, pointIndices, deltaWorldX, deltaWorldY\)[\s\S]*documentVectorNativeLineWithWorldPointMoves\(node, geometry, worldMoves\)/);
  assert.match(editorMarkup, /documentVectorEditorPlacementStyle\(node, geometry, sceneBounds\)/);
});

test('document Paint and Lasso hit testing follows the transformed vector geometry', () => {
  const lasso = sourceBetween(
    'function vectorLassoPointEntries()',
    'function pointInsideVectorLasso(point, polygon)',
  );
  const paint = sourceBetween(
    'function activeVectorPaintRegion()',
    'function paintActiveVectorRegion(event)',
  );
  const paintMutation = sourceBetween(
    'function paintActiveVectorRegion(event)',
    'function cloneVectorPathPoints(points = [])',
  );

  assert.match(lasso, /documentVectorWorldPoint\(documentNode, geometry, point\)/);
  assert.doesNotMatch(lasso, /displayRectForNode\(documentNode\)/);
  assert.match(paint, /documentVectorWorldPoint\(documentNode, geometry, point\)/);
  assert.doesNotMatch(paint, /displayRectForNode\(documentNode\)/);
  assert.match(paintMutation, /pushDocumentVectorPointHistorySnapshot\('paint vector region'/);
  assert.match(paintMutation, /activeVectorEditTool:\s*'paint'/);
  assert.match(paintMutation, /history:\s*false/);
});

test('document Bend owns affine hit testing, atomic history, and retained drag preview', () => {
  const bend = sourceBetween(
    'function activeDocumentVectorSegmentInteraction(event)',
    'function splitVectorSegmentAt(points, segmentIndex, t)',
  );

  assert.match(bend, /documentVectorLocalPointFromWorld\(node, geometry/);
  assert.match(bend, /closestEditableVectorSegmentAmount\(geometry, segmentIndex, localPoint\)/);
  assert.match(bend, /bendEditableVectorSegment/);
  assert.match(bend, /pushDocumentVectorPointHistorySnapshot\('bend vector segment'/);
  assert.match(bend, /syncSelectedNodeFast/);
  assert.match(bend, /beginInspectorMutationPreview\('appearance'\)/);
  assert.match(bend, /scheduleInspectorMutationPreviewRelease\(\)/);
  assert.match(bend, /restoreLocalHistoryCursor\(drag\.historyCursor\)/);
});

test('document Cut preserves topology, creates a sibling for open paths, and returns to Move', () => {
  const cut = sourceBetween(
    'function commitDocumentVectorCut(interaction)',
    'function draftRectWithModifiers(anchorX, anchorY, point, modifiers = {})',
  );

  assert.match(cut, /cutEditableVectorSegment/);
  assert.match(cut, /pushDocumentVectorPointHistorySnapshot\('cut vector segment'/);
  assert.match(cut, /result\.topology === 'open-closed-contour'/);
  assert.match(cut, /result\.topology === 'split-open-path'/);
  assert.match(cut, /const rightId = createLocalNodeId\(\)/);
  assert.match(cut, /syncNodeRecord\(rightId, rightNode\)/);
  assert.match(cut, /selectedLayerTreeIds:\s*resultNodeIds/);
  assert.match(cut, /state\.activeVectorEditTool = 'move'/);
  assert.match(cut, /preserveCurrentCanvasOnPendingRaster:\s*true/);
});

test('document Variable width owns affine interaction, retained controls, native rendering, and atomic history', () => {
  const interaction = sourceBetween(
    'function activeDocumentVariableWidthTarget()',
    'function activeDocumentVectorSegmentInteraction(event)',
  );
  const overlay = sourceBetween(
    'function documentVariableWidthOverlayMarkup(node, geometry)',
    'function documentVectorPointMarkup(node)',
  );
  const rendering = sourceBetween(
    'function documentVariableWidthStrokeVectorPaths(node)',
    'function vectorRenderableLocalBounds(node, viewWidth, viewHeight, auditTimings = null)',
  );
  const shortcuts = sourceBetween(
    'function shortcutCommandForKeydown(event)',
    'function runLayerNavigationShortcutCommand(commandId, event = null)',
  );
  const pointerMoveOwner = sourceBetween(
    "el.sceneStage.addEventListener('pointermove', (event) => {",
    "el.sceneStage.addEventListener('pointerleave', () => {",
  );
  const historySnapshot = sourceBetween(
    'function createDocumentVectorPointHistorySnapshot(label = \'\', options = {})',
    'function createLocalObjectsHistorySnapshot(label = \'\')',
  );
  const historyRestore = sourceBetween(
    'const restoredVectorEditNode = snapshot.kind === \'document-vector-point\'',
    'state.documentVectorPointDrag = null;',
  );

  assert.match(interaction, /state\.strokeWidthProfileEditTargetId !== `document:\$\{node\.id\}`/);
  assert.match(interaction, /documentVectorLocalPointFromWorld\(target\.node, target\.geometry/);
  assert.match(interaction, /pushDocumentVectorPointHistorySnapshot\('adjust variable width'/);
  assert.match(interaction, /pushDocumentVectorPointHistorySnapshot\('add variable width point'/);
  assert.match(interaction, /pushDocumentVectorPointHistorySnapshot\('delete variable width'/);
  assert.match(interaction, /syncSelectedNodeFast/);
  assert.match(interaction, /syncDocumentVectorEditorDom\(\)/);
  assert.match(interaction, /beginInspectorMutationPreview\('appearance'\)/);
  assert.match(interaction, /source: 'canvas-vector-width'/);
  assert.match(interaction, /phase: 'start'/);
  assert.match(interaction, /phase: 'update'/);
  assert.match(interaction, /phase: 'cancel'/);
  assert.match(interaction, /phase: 'commit'/);
  assert.match(interaction, /scheduleInspectorMutationPreviewRelease\(\)/);
  assert.doesNotMatch(interaction, /syncNodeRecord\(drag\.nodeId/);
  assert.match(interaction, /preserveCurrentCanvasOnPendingRaster:\s*true/);
  assert.match(overlay, /document-vector-width-overlay/);
  assert.match(overlay, /document-vector-variable-width-painted/);
  assert.match(overlay, /local-vector-width-control-handle/);
  assert.match(overlay, /local-vector-width-control-badge/);
  assert.match(rendering, /variableWidthOutlineContours/);
  assert.match(rendering, /vectorPolygonPathData\(\[\.\.\.contours\.left, \.\.\.contours\.right\.toReversed\(\)\]/);
  assert.match(rendering, /return variableWidthPaths/);
  assert.match(pointerMoveOwner, /isStrokeWidthProfileEditMode\(\) && !state\.vectorWidthDrag[\s\S]*updateVectorWidthHover\(event\)/);
  assert.doesNotMatch(pointerMoveOwner, /isStrokeWidthProfileEditMode\(\) && state\.localVectorEditObjectId/);
  assert.match(historySnapshot, /snapshot\.strokeWidthProfileEditTargetId/);
  assert.match(historyRestore, /state\.activeVectorEditTool === 'variable-width'/);
  assert.match(historyRestore, /snapshot\.strokeWidthProfileEditTargetId === `document:\$\{state\.vectorEditNodeId\}`/);
  assert.ok(
    shortcuts.indexOf("return 'vector.delete-width-control'") < shortcuts.indexOf("return event.shiftKey ? 'vector.delete-heal-points' : 'vector.delete-points'"),
    'Variable width Delete must own the key before document anchor deletion',
  );
});

test('document Shape builder owns transformed region hit testing, retained hatching, and undoable subtract', () => {
  const interaction = sourceBetween(
    'function documentShapeBuilderPathData(node, geometry)',
    'function buildActiveLocalShapeRegion(event)',
  );
  const overlay = sourceBetween(
    'function documentShapeBuilderOverlayMarkup(node, geometry)',
    'function documentVectorPointMarkup(node)',
  );
  const pointerOwner = sourceBetween(
    "el.sceneStage.addEventListener('pointerdown', (event) => {",
    "el.sceneStage.addEventListener('pointerleave', () => {",
  );

  assert.match(interaction, /editableVectorAnchorModel\(geometry\)/);
  assert.match(interaction, /documentVectorLocalPointFromWorld\(region\.node, region\.geometry/);
  assert.match(interaction, /flattenedLocalShapeBuilderPoints\(points\)/);
  assert.match(interaction, /pointInsideVectorLasso/);
  assert.match(interaction, /state\.vectorShapeBuilderHoverRegionKey = nextKey/);
  assert.match(interaction, /function clearDocumentShapeBuilderHover\(\)/);
  assert.match(interaction, /pushDocumentVectorPointHistorySnapshot\('subtract shape builder region'/);
  assert.match(interaction, /activeVectorEditTool:\s*'shape-builder'/);
  assert.match(interaction, /withLocalHistorySuppressed\(\(\) => deleteNodeBranch\(region\.node\.id\)\)/);
  assert.match(interaction, /preserveCurrentCanvasOnPendingRaster:\s*true/);
  assert.match(interaction, /state\.vectorShapeBuilderSelectedRegionKey = region\.key/);
  assert.match(interaction, /syncDocumentVectorEditorDom\(\)/);
  assert.match(overlay, /document-vector-shape-builder-region/);
  assert.match(overlay, /patternTransform="rotate\(45\)"/);
  assert.match(pointerOwner, /buildActiveDocumentShapeRegion\(event\) \|\| buildActiveLocalShapeRegion\(event\)/);
  assert.match(viewerSource, /if \(updateDocumentShapeBuilderHover\(event\)\)/);
  assert.match(viewerSource, /clearDocumentShapeBuilderHover\(\)/);
  assert.match(viewerCss, /\.document-vector-shape-builder-region\s*\{[^}]*stroke:\s*#0d99ff/s);
});

test('imported document-node snapshots remain locally owned when their selected node changed', () => {
  assert.match(
    viewerSource,
    /const snapshotSelectedNode = snapshotSelectedId && Array\.isArray\(snapshot\.nodes\)/,
  );
  assert.match(
    viewerSource,
    /!documentRecordsEquivalent\(snapshotSelectedNode, currentSelectedNode\)/,
  );
});

import { renderHeader } from './react-chrome-test-support.mjs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { toolbarHarness } from './quick-toolbar-test-support.mjs';
import { createPositionTestPresentation, renderPositionSnapshot } from '../inspector/inspector-position-react-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const localObjectRecordSource = await readFile(new URL('./local-object-record-utils.js', import.meta.url), 'utf8');
const vectorEditToolbarSource = await readFile(new URL('./vector-edit-toolbar-utils.js', import.meta.url), 'utf8');

function embeddedVectorCursor(tool) {
  const start = viewerCss.indexOf(`.viewport.is-vector-edit-${tool} .scene-board,`);
  const end = viewerCss.indexOf('}', start);
  assert.notEqual(start, -1, `missing ${tool} cursor rule`);
  assert.notEqual(end, -1, `unterminated ${tool} cursor rule`);
  const data = viewerCss.slice(start, end).match(/data:image\/png;base64,([^"]+)/)?.[1] || '';
  assert.notEqual(data, '', `missing embedded ${tool} cursor data`);
  return Buffer.from(data, 'base64');
}

const lassoCursor = embeddedVectorCursor('lasso');
const paintCursor = embeddedVectorCursor('paint');
const bendCursor = embeddedVectorCursor('bend');
const cutCursor = embeddedVectorCursor('cut');
const shapeBuilderCursor = embeddedVectorCursor('shape-builder');

function sourceBetween(startMarker, endMarker) {
  const name=/^function\s+([\w$]+)\s*\(/.exec(startMarker)?.[1];
  if(['setNodeChoice','enterStrokeWidthProfileEditMode'].includes(name))return viewerFunctionSource(viewerSource,name);

  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('Pen starts with Figma black and creates a selected provisional vector on its first point', () => {
  const source = sourceBetween('function addPenPointAt(event)', 'function resizeRectWithModifiers(');

  assert.match(source, /strokePaint: localSolidPaint\('#000000'\)/);
  assert.match(source, /strokeCap: 'NONE'/);
  assert.match(source, /strokeStartCap: 'NONE'/);
  assert.match(source, /strokeEndCap: 'NONE'/);
  assert.match(source, /createProvisionalPenObject\(draft\)/);
  assert.match(source, /focusLocalObjectSelection\(provisionalObject\.id/);
  assert.match(source, /state\.localVectorEditObjectId = provisionalObject\.id/);
});

test('Pen preview remains owned by the scene when the pointer moves into inspector chrome', () => {
  const source = sourceBetween('function updatePenPreview(event)', 'function createProvisionalPenObject(draft)');

  assert.match(source, /!el\.sceneStage\?\.contains\(event\.target\)/);
  assert.ok(source.indexOf('sceneStage?.contains') < source.indexOf('scenePointFromClient'));
});

test('Pen preview, appended anchors, and handle drags stay on the direct no-blink DOM path', () => {
  const previewSource = sourceBetween('function updatePenPreview(event)', 'function selectedOpenPenObjectForContinuation(');
  const directPatchSource = sourceBetween('function patchActivePenDraftDom(draft, options = {})', 'function finalizePenDraft(');
  const handleSource = sourceBetween('function updatePenHandleDrag(event)', 'function finishPenHandleDrag(event = null)');
  const projectedAppendSource = sourceBetween("if (projectedAction?.kind === 'append')", 'const firstPoint = draft.points[0]');
  const fallbackAppendSource = sourceBetween('const lastPoint = draft.points[draft.points.length - 1]', 'function resizeRectWithModifiers(');

  assert.match(previewSource, /penDraftAudit\.previewMoves \+= 1/);
  assert.match(previewSource, /patchActivePenDraftDom\(state\.draftObject, \{ syncInspector: false \}\)/);
  assert.doesNotMatch(previewSource, /renderCanvas\(/);
  assert.match(directPatchSource, /syncDraftObjectDom\(\)/);
  assert.match(directPatchSource, /syncActivePenInspectorDom\(draft\)/);
  assert.match(directPatchSource, /penDraftAudit\.directPatches \+= 1/);
  assert.match(directPatchSource, /penDraftAudit\.renderFallbacks \+= 1/);
  assert.match(handleSource, /source: 'canvas-pen-handle'/);
  assert.match(handleSource, /phase: 'update'/);
  assert.doesNotMatch(handleSource, /syncLocalObjectsDom|renderInspector|renderQuickToolbar|renderCanvas/);
  assert.match(projectedAppendSource, /const publication = syncProvisionalPenObject\(draft,\s*\{[\s\S]*source: 'canvas-pen-draft'[\s\S]*phase: 'update'[\s\S]*\}\);[\s\S]*const draftPatched = patchActivePenDraftDom\(draft\);/s);
  assert.match(projectedAppendSource, /draftPatched && publication\?\.surfaceResults\.canvas !== true/);
  assert.doesNotMatch(projectedAppendSource, /renderSidebarPanel|renderInspector/);
  assert.match(fallbackAppendSource, /const publication = syncProvisionalPenObject\(draft,\s*\{[\s\S]*source: 'canvas-pen-draft'[\s\S]*phase: 'update'[\s\S]*\}\);[\s\S]*const draftPatched = patchActivePenDraftDom\(draft\);/s);
  assert.match(fallbackAppendSource, /draftPatched && publication\?\.surfaceResults\.canvas !== true/);
  assert.doesNotMatch(fallbackAppendSource, /renderSidebarPanel|renderInspector/);
  assert.match(viewerSource, /previewMoves:\s*0/);
  assert.match(viewerSource, /inspectorRenderFallbacks:\s*0/);
  assert.match(viewerSource, /maxPatchMs:\s*0/);
});

test('Pen point placement owns pointer events above existing local objects without replacing the Pen toolbar', () => {
  const pointerDownSource = sourceBetween("el.sceneStage.addEventListener('pointerdown'", "el.sceneStage.addEventListener('contextmenu'");

  assert.match(pointerDownSource, /state\.activeTool === 'pen' && !activeDrawToolIsFreehand\(\)/);
  assert.ok(pointerDownSource.indexOf("state.activeTool === 'pen' && !activeDrawToolIsFreehand()") < pointerDownSource.indexOf("const documentRadiusHandleEl"));
  assert.ok(pointerDownSource.indexOf("state.activeTool === 'pen' && !activeDrawToolIsFreehand()") < pointerDownSource.indexOf("const localObjectId = localObjectEl.dataset.localObjectId"));
  assert.doesNotMatch(vectorEditToolbarSource, /state\.activeTool === 'pen'/);
  assert.match(vectorEditToolbarSource, /state\.activeTool === 'move' &&\s*keepsSelectedLocalEdit/);
  assert.doesNotMatch(vectorEditToolbarSource, /editsSelectedLocalDraft/);
});

test('Pen activation preserves normal selection and only resumes an open vector from a clicked endpoint', () => {
  const toolSource = sourceBetween('function setActiveTool(nextTool, options = {})', 'function setActiveToolbarGroupItem(');
  const continuationSource = sourceBetween('function selectedOpenPenObjectForContinuation(', 'function createProvisionalPenObject(draft)');
  const addSource = sourceBetween('function addPenPointAt(event)', 'function resizeRectWithModifiers(');
  const finalizeSource = sourceBetween('function finalizePenDraft(', 'function startPenPointInteraction(');

  assert.doesNotMatch(toolSource, /selectedOpenPenObjectForContinuation|selectedPenContinuation/);
  assert.match(toolSource, /state\.localVectorEditObjectId = \(nextTool === 'pen' \|\| nextTool === 'move'\)[\s\S]*: null/);
  assert.match(toolSource, /state\.selectedVectorPointIndices = \[\]/);
  assert.match(continuationSource, /object\.closed !== true/);
  assert.match(continuationSource, /!localObjectEffectivelyLocked\(object\)/);
  assert.match(continuationSource, /function selectedOpenPenContinuationAtPoint\(nextPoint/);
  assert.match(continuationSource, /Math\.min\(firstDistance, lastDistance\) > endpointHitRadius/);
  assert.match(continuationSource, /endpoint: firstDistance <= lastDistance \? 'start' : 'end'/);
  assert.match(continuationSource, /reversePenContinuationPoints\(object\.points \|\| \[\]\)/);
  assert.match(continuationSource, /controlIn = point\.controlOut/);
  assert.match(continuationSource, /controlOut = point\.controlIn/);
  assert.match(continuationSource, /pushLocalMutationHistorySnapshot\('extend pen'\)/);
  assert.match(continuationSource, /resumeHistoryPending: true/);
  assert.match(continuationSource, /resumedDirty: false/);
  assert.match(continuationSource, /resumedObjectId: object\.id/);
  assert.match(continuationSource, /strokePaints/);
  assert.match(continuationSource, /state\.localVectorEditObjectId = object\.id/);
  assert.match(continuationSource, /penDraftAudit\.resumes \+= 1/);
  assert.match(continuationSource, /penDraftAudit\.lastAction = 'resume-endpoint'/);
  assert.doesNotMatch(continuationSource, /penDraftAudit\.appends \+= 1/);
  assert.match(addSource, /selectedPenContextObject = selectedOpenPenObjectForContinuation\(page\)/);
  assert.match(addSource, /selectedOpenPenContinuationAtPoint\(nextPoint, page, selectedPenContextObject\)/);
  assert.match(addSource, /resumeSelectedPenObjectDraft\(continuation, event\)/);
  assert.match(addSource, /parentId: selectedPenContextObject\?\.parentId \|\| ''/);
  assert.match(viewerSource, /parentId: draft\.parentId \|\| bestLocalObjectParentIdForRect\(page\.id, bounds\)/);
  assert.match(addSource, /beginResumedPenMutationHistory\(draft\)/);
  assert.ok(addSource.indexOf('selectedOpenPenContinuationAtPoint(nextPoint, page, selectedPenContextObject)') < addSource.indexOf('createProvisionalPenObject(draft)'));
  assert.match(finalizeSource, /draft\.resumedDirty !== true\s*\? resumedObject/);
  assert.match(finalizeSource, /resumedObject[\s\S]*\.\.\.resumedObject,[\s\S]*points: resumedPoints,[\s\S]*closed: !!closed/);
  assert.match(finalizeSource, /id: provisionalObject\.id/);
  assert.match(finalizeSource, /label: provisionalObject\.label/);
  assert.match(finalizeSource, /parentId: provisionalObject\.parentId/);
  assert.match(viewerSource, /resumes:\s*0/);
});

test('Pen audit beacon records point input, engine decisions, and draft identity', () => {
  const penSource = sourceBetween('function addPenPointAt(event)', 'function resizeRectWithModifiers(');

  assert.match(penSource, /penDraftAudit\.lastClientX = roundMetric\(event\.clientX\)/);
  assert.match(penSource, /penDraftAudit\.lastWorldX = roundMetric\(nextPoint\.x\)/);
  assert.match(penSource, /penDraftAudit\.starts \+= 1/);
  assert.match(penSource, /penDraftAudit\.appends \+= 1/);
  assert.match(penSource, /penDraftAudit\.ignores \+= 1/);
  assert.match(viewerSource, /penDraft:\s*\{\s*\.\.\.penDraftAudit/s);
  assert.match(viewerSource, /pointCount: state\.draftObject\?\.tool === 'pen'/);
});

test('Pen pointer drag creates symmetric curve handles and updates the compact anchor inspector', () => {
  const penSource = sourceBetween('function startPenPointInteraction(event)', 'function resizeRectWithModifiers(');
  const pointerDownSource = sourceBetween("el.sceneStage.addEventListener('pointerdown'", "el.sceneStage.addEventListener('contextmenu'");

  assert.match(penSource, /function updatePenHandleDrag\(event\)/);
  assert.match(penSource, /controlOut = \{ x: roundMetric\(pointer\.worldX\), y: roundMetric\(pointer\.worldY\) \}/);
  assert.match(penSource, /\(drag\.anchorX \* 2\) - controlOut\.x/);
  assert.match(penSource, /mirrorMode: 'NONE'/);
  assert.match(penSource, /syncProvisionalPenObject\(draft,\s*\{/);
  assert.match(pointerDownSource, /startPenPointInteraction\(event\)/);
  assert.ok(pointerDownSource.indexOf('startPenPointInteraction(event)') < pointerDownSource.indexOf('const penPointEl'));
  assert.match(viewerSource, /if \(state\.penHandleDrag\) \{\s*return updatePenHandleDrag\(event\)/s);
  assert.match(viewerSource, /if \(finishPenHandleDrag\(event\)\)/);
  assert.match(viewerSource, /state\.localVectorEditObjectId = null;\s*state\.localVectorEditCompanionObjectIds = \[\]/s);
  assert.match(viewerCss, /\.local-pen-control-line\s*\{/);
  assert.match(viewerCss, /\.local-pen-control-handle\s*\{/);
  assert.match(viewerSource, /const coexist = !!\(state\.activeTool === 'pen' && state\.localVectorEditObjectId && state\.localVectorEditObjectId === state\.activeLocalObjectId\)/);
  const toolbar = toolbarHarness({ activeTool: 'pen', vector: { visible: true, coexist: true, activeTool: 'move' } });
  try { assert.match(toolbar.markup(), /quick-toolbar-vector-coexist-mode/); }
  finally { toolbar.state().disconnect(); }
  assert.match(viewerSource, /finalizePenDraft\(false, \{ returnToMove: true \}\)/);
});

// Execute the installed native reader and local parent-relative point metrics,
// then render the real typed store/component. Geometry remains native-owned.
function vectorPositionSnapshot({ indices = [0], draft = false } = {}) {
  const parent = { id: 'parent', type: 'FRAME', x: 30, y: 40 };
  const node = { id: 'pen', parentId: 'parent', kind: 'pen', points: [
    { x: 75, y: 195, cornerRadius: 8, mirrorMode: 'ANGLE' },
    { x: 145, y: 170, cornerRadius: 0, mirrorMode: 'NONE' },
  ] };
  const selection = { isMulti: false, primary: { inspectorNode: node }, entries: [{ inspectorNode: node }] };
  const state = { selectedVectorPointIndices: indices, vectorPointMirrorMode: 'NONE',
    draftObject: draft ? { tool: 'pen', localObjectId: node.id, points: structuredClone(node.points) } : null };
  const env = {
    state, readInspectorPositionSelection: () => ({ node, selection }),
    getInspectorPositionContext: () => ({ available: true }),
    inspectorPositionPresentation: createPositionTestPresentation(),
    isTextDesignSelection: () => false, isDocumentVectorEditMode: () => false,
    localVectorEditSourceObject: () => node, localVectorEditModeActive: () => true,
    viewerSessionAllowsMutation: () => true, inspectorNodeForLocalObject: value => value,
    designInspectorPositionParent: () => parent, designSelectionHasVariantOwner: () => false,
    utils: { formatMetric: String }, roundMetric: value => Math.round(value * 1000) / 1000,
  };
  env.localVectorPointInspectorValues = Function('env', `with(env){${sourceBetween('function localVectorPointInspectorValues(', 'function syncLocalVectorPointInspectorDom(')};return localVectorPointInspectorValues;}`)(env);
  return Function('env', `with(env){${sourceBetween('function readInspectorPositionPresentation()', 'function readInspectorPositionTarget(')};return readInspectorPositionPresentation();}`)(env);
}

test('local Vector inspector owns one compact Figma geometry block', () => {
  const vectorMarkup = renderPositionSnapshot(vectorPositionSnapshot());
  const vectorRoute = sourceBetween("if (firstSectionRoute === 'local-vector')", "if (firstSectionRoute === 'local-section')");

  assert.match(vectorMarkup, /design-vector-header-row/);
  assert.match(vectorMarkup, /design-vector-geometry design-position/);
  assert.doesNotMatch(vectorMarkup, /designPositionConstraintsPreviewMarkup/);
  assert.doesNotMatch(vectorMarkup, /designPositionConstraintSelectMarkup/);
  assert.equal((vectorMarkup.match(/role="radio"/g) || []).length, 3);
  for (const label of ['No mirroring', 'Mirror angle', 'Mirror angle and length']) assert.ok(vectorMarkup.includes(`aria-label="${label}"`));
  assert.match(vectorMarkup, /role="radio" aria-checked=/);
  assert.match(vectorMarkup, /aria-label="Corner radius"/);
  assert.match(vectorMarkup, /data-inspector-position-field="cornerRadius"[^>]*value="8"/);
  assert.doesNotMatch(vectorMarkup, /design-position-constraints-row|design-position-constraint-select/);
  assert.match(vectorRoute, /!localVectorEditModeActive\(designTarget\)/);
  assert.match(vectorRoute, /localCompletedVectorPathSectionMarkup\(designTarget\)/);
  assert.match(vectorRoute, /inspectorPositionSlotMarkup\(\)/);
  assert.match(vectorRoute, /inspectorLayoutSlotMarkup\(\)/);
  assert.match(vectorRoute, /figmaAppearanceSectionMarkup\(designTarget\)/);
  assert.match(vectorRoute, /designEffectsSectionMarkup\(designTarget\)/);
  assert.match(vectorRoute, /inspectorExportSlotMarkup\(\)/);
  assert.doesNotMatch(vectorRoute, /localVectorMirroringSectionMarkup/);
  assert.doesNotMatch(vectorRoute, /localVectorCornerRadiusSectionMarkup/);
  assert.match(viewerCss, /\.design-vector-header-row\s*\{[^}]*min-height:\s*40px/s);
  assert.match(viewerCss, /\.design-vector-mirroring-options\s*\{[^}]*width:\s*184px/s);
});

test('Vector mirroring follows the active Pen point or every selected completed-path anchor', () => {
  const source = sourceBetween('function setNodeChoice(action, property, value)', "if (action === 'focus-mixed-text-content')");
  const pointInspectorSource = sourceBetween('function syncLocalVectorPointInspectorDom(', 'function patchActivePenDraftDom(');
  const vectorMarkup = renderPositionSnapshot(vectorPositionSnapshot({ indices: [] }));

  assert.match(source, /action === 'set-vector-mirroring'/);
  assert.match(source, /state\.vectorPointMirrorMode = mirrorMode/);
  assert.match(source, /activePenDraft\.points\.length - 1/);
  assert.match(source, /\{ \.\.\.point, mirrorMode \}/);
  assert.match(source, /syncProvisionalPenObject\(activePenDraft\)/);
  assert.match(source, /selectedPointIndices\.length/);
  assert.match(source, /const activePointIndices = new Set\(selectedPointIndices\)/);
  assert.match(source, /points: node\.points\.map/);
  assert.match(source, /historyLabel: 'vector point mirroring'/);
  assert.match(source, /commitSelectedNodeMutation\(\(node\) => \(\{ \.\.\.node, mirrorMode \}\)/);
  assert.match(viewerSource, /'mirrorMode',\s*\n\s*'constraints'/);
  assert.match(pointInspectorSource, /publishInspectorSections\(\)/);
  assert.match(vectorMarkup, /aria-label="X-position"[^>]*readOnly=""[^>]*aria-disabled="true"/);
  assert.match(vectorMarkup, /aria-label="Corner radius"[^>]*readOnly=""/);
  assert.equal(vectorPositionSnapshot().vector.mirrorMode, 'ANGLE');
  assert.equal(vectorPositionSnapshot({ indices: [], draft: true }).vector.source, 'pen-draft');
  assert.equal(vectorPositionSnapshot({ indices: [], draft: true }).fields.find(field => field.property === 'x').value, 115);
  assert.match(viewerSource, /mirrorMode: 'NONE'/);
});

test('active Pen endpoint edits stay in the draft through finalization', () => {
  assert.match(viewerSource, /state\.draftObject\.strokeStartCap = choiceNode\.strokeStartCap/);
  assert.match(viewerSource, /state\.draftObject\.strokeEndCap = choiceNode\.strokeEndCap/);
  assert.match(viewerSource, /strokeStartCap: String\(draft\.strokeStartCap \|\| draft\.strokeCap \|\| 'NONE'\)/);
  assert.match(viewerSource, /strokeEndCap: String\(draft\.strokeEndCap \|\| draft\.strokeCap \|\| 'NONE'\)/);
});

test('Enter completes Pen creation into Move while Escape keeps the editing lifecycle', () => {
  const commandSource = sourceBetween("case 'pen.finalize':", "case 'layer.navigate-down':");
  const finalizeSource = sourceBetween('function finalizePenDraft(', 'function startPenPointInteraction(');

  assert.match(commandSource, /finalizePenDraft\(false, \{ returnToMove: true \}\)/);
  assert.match(commandSource, /case 'pen.escape-finalize':[\s\S]*finalizePenDraft\(false\);[\s\S]*state\.activeTool = 'pen'/);
  assert.match(viewerSource, /state\.activeTool !== 'pen' \|\| options\.returnToMove === true/);
  assert.match(finalizeSource, /state\.draftObject = null;\s*state\.selectedVectorPointIndices = \[\];/);
});

test('completed local paths enter and exit point editing with one Figma keyboard step', () => {
  const shortcutSource = sourceBetween('function shortcutCommandForKeydown(event)', 'function runLayerNavigationShortcutCommand(');
  const commandSource = sourceBetween("case 'vector.enter-edit':", "case 'arrange.bring-forward':");
  const clearSource = sourceBetween("case 'selection.clear':", "case 'selection.delete':");

  assert.match(shortcutSource, /localVectorEditSourceObject\(selectedLocalInspectorTarget\(\)\?\.node\)/);
  assert.match(shortcutSource, /return 'vector\.enter-local-edit'/);
  assert.ok(
    shortcutSource.indexOf("return 'vector.enter-local-edit'")
      < shortcutSource.indexOf("return 'layer.expand-or-enter'"),
    'selected-local point editing must win over Layers expansion for Enter',
  );
  assert.match(commandSource, /case 'vector\.enter-local-edit':[\s\S]*setLocalVectorEditMode\(state\.activeLocalObjectId, true\)/);
  assert.match(clearSource, /state\.localVectorEditObjectId[\s\S]*setLocalVectorEditMode\(state\.localVectorEditObjectId, false\)/);
  assert.doesNotMatch(clearSource, /localVectorEditObjectId,\s*\n\s*\}/);
  const editModeSource = sourceBetween('function setLocalVectorEditMode(objectId, enabled)', 'function localCompletedVectorPathSectionMarkup(node)');
  assert.match(editModeSource, /setActiveTool\('move'/);
  assert.doesNotMatch(editModeSource, /enabled \? 'pen' : 'move'/);
});

test('completed vector point selection owns geometry fields and preserves point metadata while moving', () => {
  const snapshot = vectorPositionSnapshot();
  const pointDrag = sourceBetween('function startLocalPointDrag(objectId, pointIndex, event)', 'function cancelLocalPointDrag(event = null)');
  const movePoint = sourceBetween('function movePenPoint(item, pointIndex, worldX, worldY)', 'function localResizeHandlesMarkup(item)');
  const numericMutation = sourceBetween('function applyInspectorPositionValue(', 'function finishInspectorPosition(');

  assert.deepEqual(snapshot.fields.map(field => [field.property, field.value, field.editable]), [['x', 45, true], ['y', 155, true], ['cornerRadius', 8, true]]);
  assert.equal(vectorPositionSnapshot({ indices: [0, 1] }).fields[0].display, 'Mixed');
  assert.ok(vectorPositionSnapshot({ indices: [] }).fields.every(field => !field.editable));
  assert.match(pointDrag, /state\.selectedVectorPointIndices = Array\.from\(selectedSet\)/);
  assert.match(numericMutation, /captured\.vector\.source !== 'local'/);
  assert.match(numericMutation, /designInspectorPositionParent\(current\.node\)/);
  assert.match(numericMutation, /points: record\.points\.map/);
  assert.match(numericMutation, /const activeIndices = new Set\(captured\.pointIndices\)/);
  assert.match(numericMutation, /activeIndices\.has\(index\)/);
  assert.match(numericMutation, /interactive: true/);
  assert.match(numericMutation, /pushLocalObjectsHistorySnapshot\('inspector position', lifecycle\)/);
  assert.match(movePoint, /\(item\.points\?\.\[index\] \|\| \{\}\)/);
  assert.match(movePoint, /\.\.\.point,\s*\n\s*x:/);
  assert.match(viewerCss, /\.local-object\.is-vector-editing\s*\{[^}]*z-index:\s*3/s);
});

test('local vector-point undo restores its object and inspector without a full surface rebuild', () => {
  const restoreSource = sourceBetween('function restoreLocalObjectsHistorySnapshot(snapshot, options = {})', 'function restoreDocumentNodeChangesHistorySnapshot(');
  const setLocalObjectsSource = sourceBetween('function setLocalObjects(nextObjects, options = {})', 'function setComments(');

  assert.match(setLocalObjectsSource, /options\.historySnapshotKind === 'local-objects'/);
  assert.match(setLocalObjectsSource, /pushLocalObjectsHistorySnapshot/);
  assert.match(restoreSource, /syncLocalObjectsDom\(\[vectorEditObjectId\]\)/);
  assert.match(restoreSource, /syncSelectedLocalVectorInspectorDom\(\)/);
  assert.match(restoreSource, /patchSelectedLocalDesignInspectorSection\('fill'\)/);
  assert.match(restoreSource, /syncLocalSelectionDom\(\)/);
  assert.ok(restoreSource.indexOf('syncSelectedLocalVectorInspectorDom()') < restoreSource.indexOf('renderSidebarPanel()'));
});

test('completed open Pen paths expose both endpoint controls through the shared Stroke path', () => {
  const mutation = sourceBetween('function localObjectFromInspectorDraft(currentObject, draftNode)', 'function reflowLocalAutoLayoutObjects(');
  const completedHeader = sourceBetween('function localCompletedVectorPathSectionMarkup(node)', 'function designSelectionPanelTitle(node)');

  assert.match(localObjectRecordSource, /points: Array\.isArray\(item\.points\)/);
  assert.match(localObjectRecordSource, /closed: item\.closed === true/);
  assert.match(mutation, /'strokeStartCap'/);
  assert.match(mutation, /'strokeEndCap'/);
  assert.match(completedHeader, /selectionHeaderSlotMarkup\(node\)/);
  for (const [title, expected] of [['Arrow', 'Arrow'], ['Line', 'Vector path']]) {
    const html = renderHeader({ports: {route: () => 'local-vector', vector: () => ({ editable: true, editing: false }), localVectorTitle: () => title }});
    assert.ok(html.includes('>' + expected + '</h1>'));
    assert.match(html, /data-design-action="toggle-local-vector-edit-mode"/);
  }
  assert.match(viewerSource, /const startCap = action === 'set-stroke-start-cap' \? cap : currentStartCap/);
  assert.match(viewerSource, /const endCap = action === 'set-stroke-end-cap' \? cap : currentEndCap/);
});

test('Draw Brush records retain advanced Brush settings through local inspector mutations', () => {
  const mutation = sourceBetween('function localObjectFromInspectorDraft(currentObject, draftNode)', 'function reflowLocalAutoLayoutObjects(');
  const creation = sourceBetween('function buildLocalObjectFromDraft(draft)', 'function localVectorPointInspectorValues(');

  assert.match(localObjectRecordSource, /strokeType: item\.strokeType \|\| defaults\.strokeType \|\| \(drawBrush \? 'BRUSH' : 'BASIC'\)/);
  assert.match(localObjectRecordSource, /strokeBrush: item\.strokeBrush \|\| defaults\.strokeBrush \|\| drawBrush\?\.label \|\| 'Heist'/);
  assert.match(mutation, /'strokeDynamicFrequency'/);
  assert.match(mutation, /'strokeBrushAngularJitter'/);
  assert.match(mutation, /nextObject\.brushPreset = nextBrushPreset\.id/);
  assert.match(creation, /strokeType: 'BRUSH'/);
  assert.match(creation, /nativeLineBrushPresetNodeFields\(brushName\)/);
});

test('vector Lasso owns its pressed state, exact cursor, lightweight path, and anchor selection', () => {
  const lassoSource = sourceBetween('function vectorLassoPointEntries()', 'function draftRectWithModifiers(');
  const scenePointSource = sourceBetween('function paintedSceneRootCoordinateMetrics()', 'const {\n      syncCanvasScrollbars');
  const clientPointSource = sourceBetween('function clientPointFromWorld(worldX, worldY)', 'function dispatchMultiplayerCursorViewportChange()');
  const toolbarClick = sourceBetween('function executeQuickToolbarVectorCommand(command)', 'async function executeQuickToolbarCommand(');
  const subtoolOwner = sourceBetween('function activateVectorEditSubtool(toolId, options = {})', 'function documentVectorPathFromPoints(');

  assert.ok(lassoCursor.length > 1000);
  assert.match(toolbarClick, /activateVectorEditSubtool\(tool, \{ label \}\)/);
  const calls = [];
  const execute = Function('state', 'isStrokeWidthProfileEditMode', 'isDocumentVectorEditMode', 'activateVectorEditSubtool', `${toolbarClick};return executeQuickToolbarVectorCommand;`)(
    { localVectorEditObjectId: 'pen' }, () => false, () => false, (...args) => { calls.push(args); return true; },
  );
  assert.equal(execute({ kind: 'vector-tool', tool: 'lasso' }), true);
  assert.deepEqual(calls, [['lasso', { label: 'Lasso' }]]);
  assert.match(subtoolOwner, /state\.activeVectorEditTool = nextTool/);
  assert.match(subtoolOwner, /publishScenePerformanceAuditSnapshot\(\)/);
  assert.match(subtoolOwner, /nextTool === 'lasso'/);
  assert.match(lassoSource, /function pointInsideVectorLasso/);
  assert.match(lassoSource, /function syncVectorLassoDom/);
  assert.match(lassoSource, /function mountVectorLassoDom/);
  assert.match(lassoSource, /board\.insertAdjacentHTML\('beforeend'/);
  assert.match(lassoSource, /vectorLassoAudit\.directPatches \+= 1/);
  assert.match(lassoSource, /syncSelectedLocalVectorInspectorDom\(\)/);
  assert.match(lassoSource, /vectorLassoAudit\.inspectorPatches \+= 1/);
  assert.doesNotMatch(lassoSource, /renderQuickToolbar\(\);\s*\n\s*if \(!syncLocalSelectionDom/);
  assert.match(lassoSource, /publishScenePerformanceAuditSnapshot\(\)/);
  assert.match(lassoSource, /state\.selectedVectorPointIndices = nextSelected/);
  assert.match(scenePointSource, /document\.getElementById\('scene-root'\)/);
  assert.match(scenePointSource, /new DOMMatrixReadOnly\(rootTransform\)/);
  assert.match(scenePointSource, /function paintedSceneRootCoordinateMetrics\(\)/);
  assert.match(scenePointSource, /\(clientX - rect\.left\) \/ paintedMetrics\.scaleX/);
  assert.match(scenePointSource, /coordinateOwner: paintedMetrics \? 'scene-root' : 'viewport-fallback'/);
  assert.match(clientPointSource, /paintedSceneRootCoordinateMetrics\(\)/);
  assert.match(clientPointSource, /paintedMetrics\.rect\.left/);
  assert.match(clientPointSource, /paintedMetrics\.scaleX/);
  assert.match(viewerSource, /coordinatePipeline: sceneCoordinatePipelineAuditSnapshot\(\)/);
  assert.match(viewerSource, /roundTripErrorPx:/);
  assert.match(viewerSource, /vectorLasso:\s*\{\s*\.\.\.vectorLassoAudit/s);
  assert.match(viewerSource, /if \(startVectorLasso\(event\)\)/);
  assert.match(viewerSource, /finishVectorLasso\(event\)/);
  assert.match(viewerCss, /\.viewport\.is-vector-edit-lasso[\s\S]*data:image\/png;base64/);
  assert.match(viewerCss, /\.vector-lasso-path\s*\{/);
});

test('vector Lasso Escape clears anchors before returning the subtool to Move', () => {
  const shortcutSource = sourceBetween('function shortcutCommandForKeydown(event)', 'function runLayerNavigationShortcutCommand(');
  const commandSource = sourceBetween('function runEditorShortcutCommand(commandId, event = null)', 'function shortcutCommandForKeydown(event)');
  const clearSource = sourceBetween('function clearVectorEditPointSelection()', 'function enterDocumentVectorEditMode(');

  assert.ok(shortcutSource.indexOf("return 'vector.clear-point-selection'") < shortcutSource.indexOf("return 'vector.activate-move'"));
  assert.match(commandSource, /case 'vector.clear-point-selection':\s*return clearVectorEditPointSelection\(\)/);
  assert.match(clearSource, /state\.selectedVectorPointIndices = \[\]/);
  assert.match(clearSource, /syncSelectedLocalVectorInspectorDom\(\)/);
  assert.match(clearSource, /syncLocalSelectionDom\(\)/);
  assert.match(clearSource, /vectorLassoAudit\.escapeSelectionClears \+= 1/);
  assert.doesNotMatch(clearSource, /renderQuickToolbar\(/);
});

test('vector Paint owns the Figma cursor, Move handoff, enclosed-region fill, and audit path', () => {
  const paintSource = sourceBetween('function activeVectorPaintRegion()', 'function draftRectWithModifiers(');
  const subtoolOwner = sourceBetween('function activateVectorEditSubtool(toolId, options = {})', 'function documentVectorPathFromPoints(');

  assert.ok(paintCursor.length > 1000);
  assert.match(viewerCss, /\.viewport\.is-vector-edit-paint[\s\S]*data:image\/png;base64/);
  assert.match(viewerCss, /16 16, auto/);
  assert.match(subtoolOwner, /state\.activeTool = 'move'/);
  assert.match(subtoolOwner, /state\.activeMoveTool = 'move'/);
  assert.match(paintSource, /state\.activeVectorEditTool !== 'paint'/);
  assert.match(paintSource, /pointInsideVectorLasso/);
  assert.match(paintSource, /localSolidPaint\('#D9D9D9'\)/);
  assert.match(paintSource, /historyLabel: 'paint vector region'/);
  assert.match(paintSource, /state\.vectorPaintSelectedRegionKey = `\$\{region\.owner\}:\$\{region\.node\.id\}`/);
  assert.match(paintSource, /patchSelectedLocalDesignInspectorSection\('fill'\)/);
  assert.match(paintSource, /vectorPaintAudit\.inspectorPatches \+= 1/);
  assert.match(paintSource, /vectorPaintAudit\.mutations \+= 1/);
  assert.match(viewerSource, /if \(paintActiveVectorRegion\(event\)\)/);
  assert.match(viewerSource, /vectorPaint:\s*\{\s*\.\.\.vectorPaintAudit/s);
  assert.match(viewerSource, /local-object-pen-paint-region/);
  assert.match(viewerSource, /state\.vectorPaintSelectedRegionKey === `local:\$\{item\.id\}`/);
  assert.match(viewerSource, /const vectorPointRadius = roundMetric\(3 \/ vectorChromeScale\)/);
  assert.match(viewerSource, /id="\$\{paintRegionPatternId\}" width="6" height="6"/);
  assert.match(viewerSource, /stroke-width="1" vector-effect="non-scaling-stroke"/);
  assert.match(viewerSource, /state\.activeVectorEditTool === 'paint' \|\| showVectorEditWireframe \|\| showVariableWidthWireframe \? '' : `[\s\S]*local-object-pen-selection-stroke/);
  assert.match(viewerSource, /const showBendSelectionBox = isSelected && editsCompletedPath && state\.activeVectorEditTool === 'bend'/);
});

test('Zoom to Selection frames local and mixed vectors through the shared selection model', () => {
  const zoomSource = sourceBetween("case 'view.zoom-selection':", "case 'view.previous-page':");

  assert.match(zoomSource, /selectedInspectorSelectionModel\(\)/);
  assert.match(zoomSource, /selectionVisibleWorldBounds\(/);
  assert.match(zoomSource, /inspectorMultiSelectionBounds\(selection\)/);
  assert.match(zoomSource, /selection\.entries\.some\(\(entry\) => entry\.pageId === page\.id\)/);
  assert.match(zoomSource, /rectInSceneSpace\(selectedBounds, pageBounds\(page\)\)/);
  assert.doesNotMatch(zoomSource, /selectedNode\(\)/);
  assert.match(
    viewerSource,
    /function visibleRectForNode\(node,[\s\S]*?visibleRect = vectorRenderableWorldRect\(node, auditTimings\);[\s\S]*?: clipRectFromNode\(node\);/,
  );
});

test('vector Bend owns the Figma cursor and canonical smooth-segment interaction', () => {
  const bendSource = sourceBetween('function cloneVectorPathPoints(', 'function draftRectWithModifiers(');

  assert.ok(bendCursor.length > 1000);
  assert.match(viewerCss, /\.viewport\.is-vector-edit-bend[\s\S]*data:image\/png;base64/);
  assert.match(bendSource, /function vectorSegmentHitAtPoint/);
  assert.match(bendSource, /function startVectorBend/);
  assert.match(bendSource, /function updateVectorBend/);
  assert.match(bendSource, /controlIn:/);
  assert.match(bendSource, /controlOut:/);
  assert.doesNotMatch(bendSource, /points\.splice\(drag\.segmentIndex \+ 1, 0, bendPoint\)/);
  assert.match(bendSource, /start\.controlOut =/);
  assert.match(bendSource, /end\.controlIn =/);
  assert.match(bendSource, /state\.vectorBendSelectedSegmentIndex = hit\.index/);
  assert.match(bendSource, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(bendSource, /source: 'canvas-vector-bend'/);
  assert.match(bendSource, /phase: 'update'/);
  assert.match(bendSource, /phase: 'cancel'/);
  assert.match(sourceBetween('function finishVectorBend(', 'function cancelVectorBend('), /if \(drag\.owner === 'document'\)/);
  assert.match(viewerSource, /const hideFillForActiveBend = state\.activeVectorEditTool === 'bend' && vectorHasBentControls/);
  assert.match(viewerSource, /localVectorSegmentPathData\(relativePoints, state\.vectorBendSelectedSegmentIndex\)/);
  assert.match(viewerSource, /local-object-pen-bend-active-segment/);
  assert.match(viewerSource, /localPenControlHandlesMarkup\(point, \{ objectId: item\.id, pointIndex: index \}\)/);
  assert.match(viewerCss, /\.local-object-pen-bend-wireframe\s*\{[^}]*stroke:\s*#b3b3b3/s);
  assert.match(viewerCss, /\.local-object-pen-bend-active-segment\s*\{[^}]*stroke:\s*#8bcfff/s);
  assert.match(viewerSource, /if \(startVectorBend\(event\)\)/);
  assert.match(viewerSource, /finishVectorBend\(event\)/);
  assert.match(viewerSource, /vectorBend:\s*\{\s*\.\.\.vectorBendAudit/s);
  assert.match(viewerSource, /segments\.push\(`C \$\{roundMetric\(control1\.x\)\}/);
});

test('vector Cut owns the exact cursor and inserts a selected curve-preserving anchor before returning to Move', () => {
  const cutSource = sourceBetween('function splitVectorSegmentAt(', 'function draftRectWithModifiers(');

  assert.ok(cutCursor.length > 1000);
  assert.match(viewerCss, /\.viewport\.is-vector-edit-cut[\s\S]*data:image\/png;base64/);
  assert.match(cutSource, /function cutVectorSegment/);
  assert.match(cutSource, /vectorPointBetween\(a, b, splitT\)/);
  assert.match(cutSource, /nextPoints\.splice\(insertedIndex, 0, inserted\)/);
  assert.match(cutSource, /vectorCutAudit\.lastTopology = 'open-closed-contour'/);
  assert.match(cutSource, /vectorCutAudit\.lastTopology = 'split-open-path'/);
  assert.match(cutSource, /setLocalObjectCommandSelection\(resultObjectIds/);
  assert.match(cutSource, /state\.selectedVectorPointIndices = \[0, openedPoints\.length - 1\]/);
  assert.match(cutSource, /state\.vectorCutMarkers = nextCutMarkers/);
  assert.match(cutSource, /syncSelectedLocalVectorInspectorDom\(\)/);
  assert.match(cutSource, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(cutSource, /syncLocalObjectCollectionRecordsFast\(\[/);
  assert.match(cutSource, /insertAfterId: leftObject\.id/);
  assert.match(cutSource, /vectorCutAudit\.directPatches \+= publication\.surfaceResults\.canvas/);
  assert.match(cutSource, /state\.activeVectorEditTool = 'move'/);
  assert.match(cutSource, /pushLocalObjectsHistorySnapshot\('cut vector segment'\)/);
  assert.match(viewerSource, /if \(cutVectorSegment\(event\)\)/);
  assert.match(viewerSource, /vectorCut:\s*\{\s*\.\.\.vectorCutAudit/s);
  assert.match(viewerSource, /const showCutWireframe = isSelected && editsCompletedPath/);
  assert.match(viewerSource, /cutMarker: cutMarkerIndices\.includes\(index\)/);
  assert.match(viewerCss, /\.local-object-pen-point\.is-cut-marker\s*\{[^}]*fill:\s*#ff00c7/s);
});

test('Shape builder joins a closed local vector network and selects the built region without a scene rebuild', () => {
  const shapeBuilderSource = [
    sourceBetween('function vectorPathAnchorsMatch(', 'function documentShapeBuilderPathData('),
    sourceBetween('function buildActiveLocalShapeRegion(', 'function localVectorEditObjectForEvent('),
  ].join('\n');

  assert.ok(shapeBuilderCursor.length > 1000);
  assert.match(viewerCss, /\.viewport\.is-vector-edit-shape-builder[\s\S]*data:image\/png;base64/);
  assert.match(shapeBuilderSource, /function joinedLocalShapeBuilderPoints/);
  assert.match(shapeBuilderSource, /reversePenContinuationPoints\(source\)/);
  assert.match(shapeBuilderSource, /function flattenedLocalShapeBuilderPoints/);
  assert.match(shapeBuilderSource, /pointInsideVectorLasso\(\{ x: point\.worldX, y: point\.worldY \}, region\.hitPolygon\)/);
  assert.match(shapeBuilderSource, /pushLocalObjectsHistorySnapshot\('shape builder region'\)/);
  assert.match(shapeBuilderSource, /closed: true/);
  assert.match(shapeBuilderSource, /state\.localVectorEditCompanionObjectIds = \[\]/);
  assert.match(shapeBuilderSource, /state\.vectorShapeBuilderSelectedRegionKey = `local:\$\{result\.id\}`/);
  assert.match(shapeBuilderSource, /syncLocalObjectsDom\(sourceIds\)/);
  assert.doesNotMatch(shapeBuilderSource, /renderCanvas\(/);
  assert.match(viewerSource, /if \(buildActiveDocumentShapeRegion\(event\) \|\| buildActiveLocalShapeRegion\(event\)\)/);
  assert.match(viewerSource, /const showShapeBuilderWireframe = isSelected && editsCompletedPath/);
  assert.match(viewerSource, /state\.vectorShapeBuilderSelectedRegionKey === `local:\$\{item\.id\}`/);
  assert.match(viewerSource, /const shapeBuilderHatchStep = roundMetric\(10 \/ vectorChromeScale\)/);
  assert.match(viewerSource, /vectorShapeBuilder:\s*\{\s*\.\.\.vectorShapeBuilderAudit/s);
  assert.match(viewerCss, /\.local-object-pen-shape-builder-region\s*\{[^}]*opacity:\s*1/s);
});

test('Variable width owns segment hover, canonical drag publication, persistence, cancel restore, and audit timing', () => {
  const interactionSource = sourceBetween('function activeLocalVariableWidthObject()', 'function startVectorBend(event)');
  const renderSource = sourceBetween('function localVectorWidthControls(item)', 'function localTextFontFamily(item)');
  const penMarkupSource = sourceBetween("if (item.kind === 'pen')", 'const baseStyle =');
  const modeSource = ['enterStrokeWidthProfileEditMode','exitStrokeWidthProfileEditMode'].map(name=>viewerFunctionSource(viewerSource,name)).join('\n');

  assert.match(interactionSource, /function updateVectorWidthHover\(event\)/);
  assert.match(interactionSource, /function startVectorWidthDrag\(event\)/);
  assert.match(interactionSource, /function updateVectorWidthDrag\(event\)/);
  assert.match(interactionSource, /pushLocalObjectsHistorySnapshot\('adjust variable width'\)/);
  assert.match(interactionSource, /vectorWidthControls: controls/);
  assert.match(interactionSource, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(interactionSource, /interactionId: drag\.interactionId/);
  assert.match(interactionSource, /phase: 'update'/);
  assert.match(interactionSource, /phase: 'cancel'/);
  assert.match(interactionSource, /function finishVectorWidthDrag\(event = null\)/);
  assert.match(interactionSource, /persistLocalScene\(\)/);
  assert.match(interactionSource, /function cancelVectorWidthDrag\(event = null\)/);
  assert.match(interactionSource, /normalizeLocalObjectRecord\(drag\.snapshot\)/);
  assert.match(interactionSource, /function deleteSelectedVectorWidthControl\(\)/);
  assert.match(interactionSource, /pushLocalObjectsHistorySnapshot\('delete variable width'\)/);
  assert.match(interactionSource, /vectorWidthControls: nextControls/);
  assert.match(interactionSource, /state\.vectorWidthHover = deletedGeometry \? \{/);
  assert.match(interactionSource, /segmentIndex: deletedControl\.segmentIndex/);
  assert.match(interactionSource, /syncLocalObjectsDom\(\[target\.id\]\)/);
  assert.match(renderSource, /function localVariableWidthOutlinePathData/);
  assert.match(renderSource, /variableWidthOutlineContours/);
  assert.match(renderSource, /contours\.right\.toReversed\(\)/);
  assert.match(renderSource, /const vectorChromeInverseScale = 1 \/ vectorChromeScale/);
  assert.match(renderSource, /const oppositeHandleX = geometry\.x -/);
  assert.match(renderSource, /class="local-vector-width-control-line"[\s\S]*oppositeHandleX/);
  assert.match(renderSource, /badgeCenterX = handleX \+ \(geometry\.normalX \* side \* 17 \* vectorChromeInverseScale\)/);
  assert.match(renderSource, /local-vector-width-control-badge/);
  assert.match(penMarkupSource, /const showVariableWidthWireframe = isSelected && editsCompletedPath/);
  assert.match(penMarkupSource, /isStrokeWidthProfileEditMode\(\) && state\.localVectorEditObjectId === item\.id/);
  assert.match(penMarkupSource, /showVariableWidthWireframe \? `[\s\S]*local-object-pen-bend-wireframe/);
  assert.match(penMarkupSource, /showVectorEditWireframe \|\| showVariableWidthWireframe/);
  assert.match(penMarkupSource, /local-object-pen-variable-width/);
  assert.match(penMarkupSource, /localVariableWidthOverlayMarkup\(item, relativePoints\)/);
  assert.match(modeSource, /cancelVectorWidthDrag\(\)/);
  assert.match(viewerSource, /if \(startVectorWidthDrag\(event\)\)/);
  assert.match(viewerSource, /if \(state\.vectorWidthDrag\) \{\s*return updateVectorWidthDrag\(event\)/s);
  assert.match(viewerSource, /if \(finishVectorWidthDrag\(event\)\)/);
  assert.match(viewerSource, /case 'vector\.delete-width-control':[\s\S]*deleteSelectedVectorWidthControl\(\)/);
  assert.match(viewerSource, /isStrokeWidthProfileEditMode\(\)[\s\S]*state\.vectorWidthSelectedControl[\s\S]*return 'vector\.delete-width-control'/);
  assert.match(viewerSource, /vectorWidth:\s*\{\s*\.\.\.vectorWidthAudit/s);
  assert.match(viewerSource, /selectedControlIndex: Number\.isInteger\(state\.vectorWidthSelectedControl/);
  assert.match(viewerCss, /\.local-object-pen-variable-width\s*\{/);
  assert.match(viewerCss, /\.local-vector-width-control-badge text\s*\{/);
});

import { viewerFactoryPortSource } from './viewer-function-test-support.mjs';
import { renderHeader } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeTypeSource = readFileSync(new URL('./node-type-utils.js', import.meta.url), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing ${name}`);
  const next = viewerSource.indexOf('\n    function ', start + 1);
  return viewerSource.slice(start, next === -1 ? viewerSource.length : next);
}

test('new Boolean groups own Figma appearance and a composed visual result', () => {
  const create = functionSource('createBooleanOperationSelection');
  assert.match(create, /operation === 'SUBTRACT' \? orderedIds\[orderedIds\.length - 1\] : orderedIds\[0\]/);
  assert.match(create, /booleanVisualResult: true/);
  assert.match(create, /booleanStyleOwned: true/);
  assert.match(create, /name: booleanOperationNodeName\(operation\)/);
  assert.match(create, /fills: clonePaintList\(appearanceSource\?\.fills \|\| \[\]\)/);
  assert.match(create, /strokes: clonePaintList\(appearanceSource\?\.strokes \|\| \[\]\)/);
  assert.match(create, /effects: cloneEffectList\(appearanceSource\?\.effects \|\| \[\]\)/);
  assert.match(create, /plan\.partitions\.forEach\(\(partition, partitionIndex\) =>/);
  assert.match(create, /groupSelectionWrapperMemberIds\(/);
  assert.match(create, /mirrorNodeMutationBatchToRealtime\(mutationEntries, previousNodesById\)/);
  assert.match(create, /setDocumentCommandSelection\(\[/);
  assert.doesNotMatch(create, /same-parent shape selections/);
  assert.match(nodeTypeSource, /hasVectorData\?\.\(node\) \|\| node\.booleanVisualResult === true/);
});

test('Boolean creation requires two supported roots overall while preserving one operand per multi-edit parent', () => {
  const roots = functionSource('booleanShapeRootIdsForSelection');
  const plan = functionSource('booleanOperationSelectionPlan');
  const create = functionSource('createBooleanOperationSelection');
  const canCreate = functionSource('canCreateBooleanOperation');
  const setSelection = functionSource('setBooleanOperationSelection');
  const command = functionSource('booleanOperationSelectionCommand');
  const release = functionSource('releaseBooleanOperationSelectionCommand');
  const inspector = functionSource('designMultiSelectionPanelMarkup');
  const actions = functionSource('inspectorSelectionActionMenuItems');

  assert.match(roots, /const roots = documentCommandRootIdsForSelection\(ids\)/);
  assert.match(roots, /roots\.some\(\(id\) => !booleanShapeNodeEligible\(nodeById\.get\(id\)\)\)/);
  assert.match(roots, /return \[\]/);
  assert.match(plan, /planDocumentGroupSelection\(\{ nodeById, childrenById, selectedIds: roots \}\)/);
  assert.match(plan, /roots\.length >= 2/);
  assert.match(plan, /plan\.partitions\.every\(\(partition\) => partition\.memberIds\.length >= 1\)/);
  assert.match(create, /if \(roots\.length < 2\)/);
  assert.match(create, /Select at least two editable shape, vector, or text layers\./);
  assert.match(create, /orderedIds\.length === 1 && firstNode\?\.type === 'TEXT'/);
  assert.match(create, /sceneTextDecodedGlyphInkBounds\(firstNode\)/);
  assert.match(create, /width: decodedInkBounds\.width/);
  assert.match(create, /height: decodedInkBounds\.height/);
  assert.match(create, /const autoLayoutSizingByNodeId = new Map\(\)/);
  assert.match(create, /effectiveLayoutSizingModeForAxis\(cursor, 'height', layout\)/);
  assert.match(create, /layoutSizingByNodeId: autoLayoutSizingByNodeId/);
  assert.match(canCreate, /booleanOperationSelectionPlan\(ids\)\.valid/);
  assert.match(actions, /const booleanCreationAvailable = canCreateBooleanOperation\('UNION'\)/);
  assert.match(actions, /label: 'Union'[\s\S]*disabled: !booleanCreationAvailable/);
  assert.match(inspector, /selectionHeaderSlotMarkup\(aggregate/);
  assert.match(viewerFactoryPortSource(viewerSource, 'createSelectionHeaderPresentation', 'mixed'),
    /booleanAvailable: canCreateBooleanOperation\('UNION'\)/);
  for (const booleanAvailable of [true, false]) {
    const header = renderHeader({ports: {route: () => 'mixed-selection', mixed: () => ({count: 2, booleanAvailable})}});
    assert.equal(header.includes('data-design-menu-trigger="boolean-operations"'), booleanAvailable);
  }
  assert.match(setSelection, /commitInspectorSelectionMutation\(/);
  assert.match(command, /selectedIds\.every\(\(id\) => isBooleanGroupNode\(nodeById\.get\(id\)\)\)/);
  assert.match(release, /ungroupLayerSelections\(layerIds, primaryLayerId\)/);
});

test('Boolean renderer implements union, subtract, intersect, and recursive xor masks', () => {
  const composite = functionSource('booleanCompositeMaskMarkup');
  const render = functionSource('renderBooleanOperationSvgNode');
  assert.match(composite, /operation === 'UNION'/);
  assert.match(composite, /operation === 'INTERSECT'/);
  assert.match(composite, /operation === 'SUBTRACT'/);
  assert.match(composite, /xor-current-/);
  assert.match(composite, /mask-type:luminance/);
  assert.match(render, /booleanStrokeRingMarkup/);
  assert.match(render, /data-boolean-operation=/);
  assert.match(functionSource('renderSceneDocumentNode'), /booleanResultNeedsComposedRendering\(node\)/);
  assert.match(functionSource('hasBooleanOperationAncestor'), /booleanOperationOwnsVisualResult\(cursor\) && hasVectorData\(cursor\)/);
  assert.match(functionSource('hasBooleanOperationAncestor'), /booleanResultOperandNodes\(cursor\)\.length >= 2/);
});

test('Boolean flatten stores one persistent vector result and removes the live branch', () => {
  const geometry = functionSource('flattenedBooleanGeometryForNode');
  const nested = functionSource('booleanMaterializedOperandForFlatten');
  const vector = functionSource('vectorNodeFromGeometry');
  const flatten = functionSource('flattenNodeSelection');
  assert.match(geometry, /materializeBooleanPath\(window\.paper/);
  assert.match(geometry, /vectorPaths: cloneVectorPathList\(materialized\.vectorPaths\)/);
  assert.match(nested, /booleanMaterializedOperandForFlatten\(child, targetBounds, nextSeen\)/);
  assert.match(vector, /flattenedBooleanOperands: undefined/);
  assert.doesNotMatch(viewerSource, /function booleanOperandSnapshotForFlatten/);
  assert.match(flatten, /await flattenedBooleanGeometryForNode\(node\)/);
  assert.match(flatten, /const flattenedName = isBooleanGroupNode\(node\)/);
  assert.match(flatten, /deleteNodeBranch\(node\.id\)/);
  assert.doesNotMatch(viewerSource, /Flatten to one vector requires path boolean math and is not available/);
  assert.match(viewerSource, /label: 'Flatten boolean'/);
});

test('text participates in Boolean selection as documented by Figma', () => {
  const eligible = functionSource('booleanShapeNodeEligible');
  assert.match(eligible, /'BOOLEAN_OPERATION', 'TEXT'/);
  assert.doesNotMatch(eligible, /node\.type === 'TEXT'/);
});

test('compound Boolean contours remain point-editable after Flatten', () => {
  const parse = functionSource('parseEditableVectorPath');
  const move = functionSource('editableVectorPathWithMovedHandles');
  const geometry = functionSource('editableDocumentVectorGeometry');
  assert.match(parse, /const subpaths = \[\]/);
  assert.match(parse, /compound: subpaths\.length > 1/);
  assert.match(parse, /subpaths\.every\(\(subpath\) => subpath\.closed === true\)/);
  assert.match(move, /for \(const subpath of pathGeometry\.subpaths \|\| \[\]\)/);
  assert.match(geometry, /compound: pathGeometry\.compound/);
});

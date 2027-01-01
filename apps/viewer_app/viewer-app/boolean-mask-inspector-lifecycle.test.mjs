import { renderHeader } from './react-chrome-test-support.mjs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createNodeTypeUtils } from './node-type-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startText, endText) {
  const name=/^function\s+([\w$]+)\s*\(/.exec(startText)?.[1];
  if(name)return viewerFunctionSource(viewerSource,name);

  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

const IOS_BOOLEAN_MASK = {
  id: '1173:8513',
  name: 'Mask',
  type: 'BOOLEAN_OPERATION',
  booleanOperation: 'SUBTRACT',
  mask: true,
  visible: false,
  parentId: '1324:19278',
  pageId: '1002:6666',
  width: 393,
  height: 320,
};

const IOS_BOOLEAN_EXCLUDE = {
  id: '1307:19062',
  name: 'Background',
  type: 'BOOLEAN_OPERATION',
  booleanOperation: 'XOR',
  childCount: 2,
  mask: false,
  visible: true,
  parentId: '1180:10552',
  pageId: '5:54',
};

const VIDEOS_BOOLEAN_UNION = {
  id: '223:1882',
  name: 'Plus icon',
  type: 'BOOLEAN_OPERATION',
  booleanOperation: 'UNION',
  childCount: 2,
  visible: true,
  parentId: '223:1880',
  pageId: '32:1262',
};

const COMMUNITY_BOOLEAN_INTERSECT = {
  id: '1:8756',
  name: 'Middle',
  type: 'BOOLEAN_OPERATION',
  booleanOperation: 'INTERSECT',
  childCount: 2,
  visible: true,
  parentId: '1:8749',
  pageId: '0:2',
};

function booleanFixtureUtils() {
  const nodeById = new Map([[IOS_BOOLEAN_MASK.id, IOS_BOOLEAN_MASK]]);
  return createNodeTypeUtils({
    nodeById,
    childrenById: new Map(),
    state: { activeTool: 'move', activeShape: 'rectangle' },
    hasVectorData: () => true,
    BOOLEAN_OPERATION_VALUES: new Set(['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE']),
    SHAPE_TOOL_CONFIG: {},
    currentShapeTool: () => null,
  });
}

test('real iOS, Videos, and Community fixtures cover all four canonical Boolean operations', () => {
  const { layerIconKey, normalizeBooleanOperation, booleanOperationLabel } = booleanFixtureUtils();

  assert.equal(layerIconKey(IOS_BOOLEAN_MASK), 'mask');
  assert.equal(normalizeBooleanOperation(VIDEOS_BOOLEAN_UNION.booleanOperation), 'UNION');
  assert.equal(normalizeBooleanOperation(IOS_BOOLEAN_MASK.booleanOperation), 'SUBTRACT');
  assert.equal(normalizeBooleanOperation(COMMUNITY_BOOLEAN_INTERSECT.booleanOperation), 'INTERSECT');
  assert.equal(normalizeBooleanOperation(IOS_BOOLEAN_EXCLUDE.booleanOperation), 'EXCLUDE');
  assert.equal(booleanOperationLabel(IOS_BOOLEAN_EXCLUDE.booleanOperation), 'Exclude');
  assert.equal(VIDEOS_BOOLEAN_UNION.childCount, 2);
  assert.equal(COMMUNITY_BOOLEAN_INTERSECT.childCount, 2);
  assert.equal(IOS_BOOLEAN_EXCLUDE.childCount, 2);
});

test('Boolean masks expose the checked Remove mask action and hide the creation split button', () => {
  const { booleanOperationLabel, normalizeBooleanOperation } = booleanFixtureUtils();
  const ports = {
    primitiveFamily: () => 'boolean', primitiveTitle: node => node.name, isBoolean: () => true,
    booleanValue: node => normalizeBooleanOperation(node.booleanOperation), booleanLabel: booleanOperationLabel,
    childCount: node => node.childCount, booleanInitiallyOpen: () => true, booleanBodyId: () => 'operation',
    booleanOptions: () => ['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE'].map(value => ({ value, label: booleanOperationLabel(value) })),
  };
  const mask = renderHeader({ node: IOS_BOOLEAN_MASK, ports });
  assert.match(mask, /title="Remove mask" aria-label="Remove mask" role="checkbox" aria-checked="true" data-design-action="toggle-mask-selection"/);
  assert.doesNotMatch(mask, /design-frame-boolean-group/);
  const group = renderHeader({ node: VIDEOS_BOOLEAN_UNION, ports });
  assert.match(group, /aria-label="Use as mask" role="checkbox" aria-checked="false"/);
  assert.match(group, /design-frame-boolean-group/);
});

test('mask commands preserve sibling order, selection, history, persistence, and realtime ingress', () => {
  const creation = sourceBetween(
    'function createDocumentMaskSelection(ids = selectedDocumentCommandIds())',
    'function toggleDocumentMaskSelection(ids = selectedDocumentCommandIds())',
  );
  const removal = sourceBetween(
    'function removeDocumentMaskSelection(rootIds)',
    'function createDocumentMaskSelection(ids = selectedDocumentCommandIds())',
  );
  const selection = sourceBetween(
    'function finalizeDocumentMaskSelection(maskNodeIds, maskPlan, wrapperIds = [])',
    'function removeDocumentMaskSelection(rootIds)',
  );
  const realtimeIngress = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );

  assert.match(creation, /pushLocalHistorySnapshot\('use as mask', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(creation, /childrenById\.set\(partition\.parentId, nextSiblingIds\)/);
  assert.match(creation, /childrenById\.set\(wrapperId, partition\.sceneMemberIds\.slice\(\)\)/);
  assert.match(creation, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(removal, /pushLocalHistorySnapshot\('remove mask', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(removal, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(selection, /setDocumentCommandSelection\(orderedMaskIds, \{[\s\S]*scroll: true,[\s\S]*forceInspector: true/);
  assert.match(selection, /persistLocalScene\(\)/);
  assert.match(realtimeIngress, /nextNode = applyNodeStyleRefs\(clone\)/);
  assert.match(realtimeIngress, /syncNodeRecord\(nextNode\.id, nextNode\)/);
});

test('mask and Boolean inspector changes retain same-frame canvas and Layers refresh owners', () => {
  const choice = sourceBetween(
    'function setNodeChoice(action, property, value)',
    'function createDefaultLayoutGuide(overrides = {})',
  );
  const layerSync = sourceBetween(
    'function syncLayerRowMaskPresentation(node)',
    'function escapeHtml(value)',
  );
  const booleanSetter = sourceBetween(
    'function setBooleanOperation(nodeId, mode)',
    'function setBooleanOperationSelection(nodeIds, mode)',
  );
  const nodeMutation = sourceBetween(
    'function updateNodeById(nodeId, mutator, options = {})',
    'function updateSelectedNode(mutator, options = {})',
  );

  assert.match(choice, /toggleDocumentMaskSelection\(selectedIds\)/);
  assert.match(choice, /action === 'toggle-mask-selection' \|\| action === 'set-mask-type'/);
  assert.match(choice, /syncLayerRowMaskPresentation\(choiceNode\)/);
  assert.match(choice, /renderInspectorForDiscreteLiveMutation\(\)/);
  assert.match(layerSync, /row\.classList\.toggle\('has-trail', masked\)/);
  assert.match(layerSync, /layerIconKey\(node\)/);
  assert.match(layerSync, /<span>Mask<\/span>/);
  assert.match(booleanSetter, /historyLabel: 'change boolean operation'/);
  assert.match(booleanSetter, /preserveSceneDocumentRaster: true/);
  assert.match(booleanSetter, /preservePendingSceneDocumentRaster: true/);
  assert.match(
    nodeMutation,
    /preserveCurrentCanvasOnPendingRaster: options\.preserveCurrentCanvasOnPendingRaster !== false/,
  );
});

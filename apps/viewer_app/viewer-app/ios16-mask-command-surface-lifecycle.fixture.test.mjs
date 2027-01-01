import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { planDocumentGroupSelection } from './group-selection-utils.js';
import {
  maskCommandSelectionIds,
  planDocumentMaskSelection,
} from './mask-group-utils.js';

const manifest = JSON.parse(fs.readFileSync(
  new URL('../../converter_app/jobs/c31caf952c934ce0b30ef79a06014d9e/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixtureNodeById = new Map(manifest.nodes.map((node) => [node.id, node]));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('decoded iOS fixtures retain nested Boolean and vector mask geometry', () => {
  const booleanMask = fixtureNodeById.get('1319:26241');
  const vectorMask = fixtureNodeById.get('1514:16466');
  const vectorTarget = fixtureNodeById.get('1514:16467');

  assert.deepEqual(
    {
      booleanMask: [
        booleanMask?.name,
        booleanMask?.type,
        booleanMask?.mask,
        booleanMask?.parentId,
        booleanMask?.width,
        booleanMask?.height,
      ],
      vectorMask: [
        vectorMask?.name,
        vectorMask?.type,
        vectorMask?.mask,
        vectorMask?.parentId,
        vectorMask?.width,
        vectorMask?.height,
      ],
      vectorTarget: [
        vectorTarget?.name,
        vectorTarget?.type,
        vectorTarget?.parentId,
      ],
    },
    {
      booleanMask: ['Mask', 'BOOLEAN_OPERATION', true, '1319:26239', 811.73, 518.34],
      vectorMask: ['Mask', 'VECTOR', true, '1514:16465', 393, 222],
      vectorTarget: ['Blur', 'VECTOR', '1514:16465'],
    },
  );
});

test('the flattened iOS Boolean mask does not alpha-union its editable operands back into the result', () => {
  const booleanMask = fixtureNodeById.get('1319:26241');
  const maskTreeSource = sourceBetween(
    'function sceneDocumentMaskTreeMarkup(',
    'function sceneDocumentMaskBundle(maskNode, sceneBounds)',
  );

  assert.ok(booleanMask?.vectorPaths?.length > 0);
  assert.equal(booleanMask?.booleanOperation, 'SUBTRACT');
  assert.match(maskTreeSource, /booleanOperationOwnsVisualResult\(maskNode\)/);
  assert.match(maskTreeSource, /booleanResultNeedsComposedRendering\(maskNode\)/);
  assert.match(maskTreeSource, /\? ''\s*: prototypePlaybackMaskChildrenIds\(maskNode\.id\)/);
});

test('the iOS vector mask and target retain natural sibling scope without a new wrapper', () => {
  const mask = fixtureNodeById.get('1514:16466');
  const target = fixtureNodeById.get('1514:16467');
  const nodeById = new Map([[mask.id, mask], [target.id, target]]);
  const childrenById = new Map([[mask.parentId, [mask.id, target.id]]]);
  const groupPlan = planDocumentGroupSelection({
    nodeById,
    childrenById,
    selectedIds: [mask.id, target.id],
  });
  const maskPlan = planDocumentMaskSelection({ groupPlan, nodeById });

  assert.equal(maskPlan.valid, true);
  assert.deepEqual(maskPlan.maskNodeIds, [mask.id]);
  assert.deepEqual(maskPlan.partitions[0].naturalScopeIds, [target.id]);
  assert.equal(maskPlan.partitions[0].requiresWrapper, false);
});

test('Canvas and Layers mask commands preserve the clicked multi-selection', () => {
  const selected = ['1319:26240', '1319:26241', '1319:26244'];

  assert.deepEqual(maskCommandSelectionIds('1319:26241', selected), selected);
  assert.deepEqual(maskCommandSelectionIds('1514:16466', selected), ['1514:16466']);

  const contextDispatch = sourceBetween(
    "contextAction === 'remove-auto-layout' || contextAction === 'add-auto-layout'",
    "contextAction === 'create-component'",
  );
  assert.match(
    contextDispatch,
    /const maskIds = maskCommandSelectionIds\(id, selectedDocumentNodeIds\(\)\)/,
  );
  assert.match(
    contextDispatch,
    /setDocumentCommandSelection\(maskIds, \{ scroll: false, center: false \}\)/,
  );
  assert.match(contextDispatch, /toggleDocumentMaskSelection\(maskIds\)/);
  assert.doesNotMatch(contextDispatch, /toggleNodeMask\(id\)/);
});

test('toolbar mask command uses the same full selection owner', () => {
  const choiceSource = sourceBetween(
    'function setNodeChoice(action, property, value)',
    "if (action === 'set-vector-mirroring')",
  );

  assert.match(choiceSource, /const selectedIds = selectedDocumentCommandIds\(\)/);
  assert.match(choiceSource, /toggleDocumentMaskSelection\(selectedIds\)/);
});

test('creation and release remain atomic history, structure, selection, persistence, and mirror batches', () => {
  const createSource = sourceBetween(
    'function createDocumentMaskSelection(ids = selectedDocumentCommandIds())',
    'function toggleDocumentMaskSelection(ids = selectedDocumentCommandIds())',
  );
  const removeSource = sourceBetween(
    'function removeDocumentMaskSelection(rootIds)',
    'function createDocumentMaskSelection(ids = selectedDocumentCommandIds())',
  );
  const finalizeSource = sourceBetween(
    'function finalizeDocumentMaskSelection(maskNodeIds, maskPlan, wrapperIds = [])',
    'function removeDocumentMaskSelection(rootIds)',
  );

  assert.match(createSource, /pushLocalHistorySnapshot\('use as mask', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(createSource, /childrenById\.set\(wrapperId, partition\.sceneMemberIds\.slice\(\)\)/);
  assert.match(createSource, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(removeSource, /pushLocalHistorySnapshot\('remove mask', \{ historyDomain: 'layers-structure' \}\)/);
  assert.match(removeSource, /mask: false, isMask: false/);
  assert.match(removeSource, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(finalizeSource, /setDocumentCommandSelection\(orderedMaskIds, \{/);
  assert.match(finalizeSource, /forceInspector: true/);
  assert.match(finalizeSource, /persistLocalScene\(\)/);
});

test('locked nodes and invalid selections fail before any mask history mutation', () => {
  const eligibilitySource = sourceBetween(
    'function canUseNodeAsMask(node)',
    'function documentMaskSelectionPlan',
  );
  const createSource = sourceBetween(
    'function createDocumentMaskSelection(ids = selectedDocumentCommandIds())',
    'function toggleDocumentMaskSelection(ids = selectedDocumentCommandIds())',
  );

  assert.match(eligibilitySource, /!nodeEffectivelyLocked\(node\)/);
  assert.ok(
    createSource.indexOf('if (!valid)') < createSource.indexOf("pushLocalHistorySnapshot('use as mask'"),
    'invalid or effectively locked selections must exit before capturing history',
  );
});

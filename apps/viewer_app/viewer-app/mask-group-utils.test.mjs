import assert from 'node:assert/strict';
import test from 'node:test';

import { planDocumentGroupSelection } from './group-selection-utils.js';
import {
  maskCommandSelectionIds,
  nodeStopsMaskScope,
  planDocumentMaskSelection,
} from './mask-group-utils.js';

function plan({ nodes, children, selectedIds, pageParentIds = [], displayOrderParentIds = [] }) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const childrenById = new Map(Object.entries(children));
  const groupPlan = planDocumentGroupSelection({ nodeById, childrenById, selectedIds });
  return planDocumentMaskSelection({
    groupPlan,
    nodeById,
    pageParentIds,
    displayOrderParentIds,
  });
}

test('mask commands preserve a clicked multi-selection and isolate an outside click', () => {
  assert.deepEqual(
    maskCommandSelectionIds('mask', ['target', 'mask', 'target']),
    ['target', 'mask'],
  );
  assert.deepEqual(
    maskCommandSelectionIds('outside', ['target', 'mask']),
    ['outside'],
  );
  assert.deepEqual(maskCommandSelectionIds('', ['target', 'mask']), []);
});

test('page-root selections always get an exact Mask group in scene order', () => {
  const result = plan({
    nodes: [
      { id: 'target', parentId: 'page' },
      { id: 'mask', parentId: 'page' },
      { id: 'other', parentId: 'page' },
    ],
    children: { page: ['target', 'mask', 'other'] },
    selectedIds: ['mask', 'target'],
    pageParentIds: ['page'],
  });
  assert.equal(result.valid, true);
  assert.deepEqual(result.maskNodeIds, ['mask']);
  assert.deepEqual(result.partitions[0].sceneMemberIds, ['mask', 'target']);
  assert.equal(result.partitions[0].requiresWrapper, true);
  assert.equal(result.partitions[0].wrapperInsertionIndex, 0);
});

test('a single page-root mask creates a one-child Mask group', () => {
  const result = plan({
    nodes: [
      { id: 'target', parentId: 'page' },
      { id: 'mask', parentId: 'page' },
    ],
    children: { page: ['target', 'mask'] },
    selectedIds: ['mask'],
    pageParentIds: ['page'],
  });
  assert.deepEqual(result.partitions[0].sceneMemberIds, ['mask']);
  assert.equal(result.partitions[0].requiresWrapper, true);
  assert.equal(result.partitions[0].wrapperInsertionIndex, 1);
});

test('a nested selection matching the natural upward mask scope stays in place', () => {
  const result = plan({
    nodes: [
      { id: 'mask', parentId: 'frame' },
      { id: 'target', parentId: 'frame' },
    ],
    children: { frame: ['mask', 'target'] },
    selectedIds: ['mask', 'target'],
  });
  assert.deepEqual(result.partitions[0].naturalScopeIds, ['target']);
  assert.equal(result.partitions[0].matchesNaturalScope, true);
  assert.equal(result.partitions[0].requiresWrapper, false);
});

test('a noncontiguous nested mask selection is isolated at its frontmost selected slot', () => {
  const result = plan({
    nodes: [
      { id: 'mask', parentId: 'frame' },
      { id: 'middle', parentId: 'frame' },
      { id: 'target', parentId: 'frame' },
    ],
    children: { frame: ['mask', 'middle', 'target'] },
    selectedIds: ['mask', 'target'],
  });
  assert.deepEqual(result.partitions[0].naturalScopeIds, ['middle', 'target']);
  assert.equal(result.partitions[0].requiresWrapper, true);
  assert.equal(result.partitions[0].wrapperInsertionIndex, 1);
});

test('unselected siblings behind a nested mask do not force a wrapper', () => {
  const result = plan({
    nodes: [
      { id: 'behind', parentId: 'frame' },
      { id: 'mask', parentId: 'frame' },
      { id: 'target', parentId: 'frame' },
    ],
    children: { frame: ['behind', 'mask', 'target'] },
    selectedIds: ['mask', 'target'],
  });
  assert.equal(result.partitions[0].requiresWrapper, false);
});

test('unselected siblings above the selected target force an isolating wrapper', () => {
  const result = plan({
    nodes: [
      { id: 'mask', parentId: 'frame' },
      { id: 'target', parentId: 'frame' },
      { id: 'unselected-front', parentId: 'frame' },
    ],
    children: { frame: ['mask', 'target', 'unselected-front'] },
    selectedIds: ['mask', 'target'],
  });
  assert.equal(result.partitions[0].requiresWrapper, true);
  assert.equal(result.partitions[0].wrapperInsertionIndex, 0);
});

test('an existing mask or clipped frame terminates the natural scope', () => {
  for (const boundary of [
    { id: 'boundary', type: 'ELLIPSE', mask: true },
    { id: 'boundary', type: 'FRAME', clipsContent: true },
    { id: 'boundary', type: 'GROUP', isMaskGroup: true },
  ]) {
    const result = plan({
      nodes: [
        { id: 'mask', parentId: 'frame' },
        { id: 'target', parentId: 'frame' },
        { ...boundary, parentId: 'frame' },
        { id: 'outside-scope', parentId: 'frame' },
      ],
      children: { frame: ['mask', 'target', 'boundary', 'outside-scope'] },
      selectedIds: ['mask', 'target'],
    });
    assert.deepEqual(result.partitions[0].naturalScopeIds, ['target']);
    assert.equal(result.partitions[0].requiresWrapper, false);
  }
});

test('cross-parent plans resolve one mask independently per parent', () => {
  const result = plan({
    nodes: [
      { id: 'mask-a', parentId: 'a' },
      { id: 'target-a', parentId: 'a' },
      { id: 'mask-b', parentId: 'b' },
      { id: 'target-b', parentId: 'b' },
    ],
    children: {
      a: ['mask-a', 'target-a'],
      b: ['mask-b', 'target-b'],
    },
    selectedIds: ['target-a', 'mask-a', 'target-b', 'mask-b'],
  });
  assert.equal(result.valid, true);
  assert.deepEqual(result.maskNodeIds, ['mask-a', 'mask-b']);
  assert.equal(result.partitions.every((partition) => !partition.requiresWrapper), true);
});

test('mask scope boundaries are evidence-bounded to masks and clipping containers', () => {
  assert.equal(nodeStopsMaskScope({ mask: true }), true);
  assert.equal(nodeStopsMaskScope({ isMask: true }), true);
  assert.equal(nodeStopsMaskScope({ isMaskGroup: true }), true);
  assert.equal(nodeStopsMaskScope({ type: 'FRAME', clipsContent: true }), true);
  assert.equal(nodeStopsMaskScope({ type: 'GROUP', clipsContent: true }), false);
  assert.equal(nodeStopsMaskScope({ type: 'FRAME', clipsContent: false }), false);
});

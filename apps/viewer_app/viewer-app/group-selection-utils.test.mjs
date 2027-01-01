import assert from 'node:assert/strict';
import test from 'node:test';

import {
  groupSelectionWrapperMemberIds,
  planDocumentGroupSelection,
} from './group-selection-utils.js';

function fixture() {
  const nodes = [
    { id: 'page', type: 'PAGE' },
    { id: 'frame-a', parentId: 'page' },
    { id: 'a-1', parentId: 'frame-a' },
    { id: 'a-2', parentId: 'frame-a' },
    { id: 'a-3', parentId: 'frame-a' },
    { id: 'frame-b', parentId: 'page' },
    { id: 'b-1', parentId: 'frame-b' },
    { id: 'b-2', parentId: 'frame-b' },
  ];
  return {
    nodeById: new Map(nodes.map((node) => [node.id, node])),
    childrenById: new Map([
      ['page', ['frame-a', 'frame-b']],
      ['frame-a', ['a-1', 'a-2', 'a-3']],
      ['frame-b', ['b-1', 'b-2']],
    ]),
  };
}

test('group planning repeats the operation in every selected parent without dropping roots', () => {
  const { nodeById, childrenById } = fixture();
  const plan = planDocumentGroupSelection({
    nodeById,
    childrenById,
    selectedIds: ['b-1', 'a-3', 'a-1'],
  });

  assert.equal(plan.valid, true);
  assert.deepEqual(plan.rootIds, ['b-1', 'a-3', 'a-1']);
  assert.equal(plan.primaryRootId, 'b-1');
  assert.deepEqual(plan.partitions, [
    {
      parentId: 'frame-b',
      memberIds: ['b-1'],
      siblingIds: ['b-1', 'b-2'],
      remainingSiblingIds: ['b-2'],
      insertionIndex: 0,
      containsPrimary: true,
    },
    {
      parentId: 'frame-a',
      memberIds: ['a-1', 'a-3'],
      siblingIds: ['a-1', 'a-2', 'a-3'],
      remainingSiblingIds: ['a-2'],
      insertionIndex: 0,
      containsPrimary: false,
    },
  ]);
});

test('group planning omits a selected descendant when its ancestor is already a selected root', () => {
  const { nodeById, childrenById } = fixture();
  const plan = planDocumentGroupSelection({
    nodeById,
    childrenById,
    selectedIds: ['frame-a', 'a-1', 'b-1'],
  });

  assert.equal(plan.valid, true);
  assert.deepEqual(plan.rootIds, ['frame-a', 'b-1']);
  assert.deepEqual(plan.partitions.map((partition) => partition.memberIds), [['frame-a'], ['b-1']]);
});

test('group planning fails closed when a selected root is absent from its parent child list', () => {
  const { nodeById, childrenById } = fixture();
  childrenById.set('frame-b', ['b-2']);
  const plan = planDocumentGroupSelection({
    nodeById,
    childrenById,
    selectedIds: ['a-1', 'b-1'],
  });

  assert.equal(plan.valid, false);
  assert.deepEqual(plan.invalidIds, ['b-1']);
  assert.deepEqual(plan.rootIds, ['a-1', 'b-1']);
});

test('wrapper member conversion reverses display/flow storage but preserves nested scene storage', () => {
  const partition = { memberIds: ['front', 'middle', 'back'] };
  assert.deepEqual(groupSelectionWrapperMemberIds(partition, true), ['back', 'middle', 'front']);
  assert.deepEqual(groupSelectionWrapperMemberIds(partition, false), ['front', 'middle', 'back']);
  assert.deepEqual(partition.memberIds, ['front', 'middle', 'back']);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import { planLocalObjectCollectionInsertions } from './local-object-collection-insertion.js';

const equivalent = (left, right) => JSON.stringify(left) === JSON.stringify(right);

test('local collection insertion replaces one record and inserts its sibling without reordering peers', () => {
  const before = [
    { id: 'before', value: 1 },
    { id: 'path', points: [0, 1, 2] },
    { id: 'after', value: 2 },
  ];
  const left = { id: 'path', points: [0, 1] };
  const right = { id: 'path-right', points: [1, 2] };
  const plan = planLocalObjectCollectionInsertions(before, [
    { objectId: left.id, object: left },
    { objectId: right.id, object: right, insertAfterId: left.id },
  ], equivalent);

  assert.equal(plan.valid, true);
  assert.deepEqual(plan.records.map((record) => record.id), [
    'before',
    'path',
    'path-right',
    'after',
  ]);
  assert.equal(plan.records[0], before[0]);
  assert.equal(plan.records[3], before[2]);
  assert.deepEqual(plan.insertedTargetIds, ['path-right']);
  assert.deepEqual(plan.changes, [
    {
      owner: 'local',
      targetId: 'path',
      previousRecord: before[1],
      record: left,
    },
    {
      owner: 'local',
      targetId: 'path-right',
      previousRecord: null,
      record: right,
    },
  ]);
});

test('local collection insertion permits multiple ordered siblings at one existing anchor', () => {
  const before = [{ id: 'path' }, { id: 'after' }];
  const first = { id: 'first' };
  const second = { id: 'second' };
  const plan = planLocalObjectCollectionInsertions(before, [
    { objectId: first.id, object: first, insertAfterId: 'path' },
    { objectId: second.id, object: second, insertAfterId: 'path' },
  ]);

  assert.equal(plan.valid, true);
  assert.deepEqual(plan.records.map((record) => record.id), [
    'path',
    'first',
    'second',
    'after',
  ]);
});

test('local collection insertion rejects unknown anchors and cannot anchor through a new sibling', () => {
  const before = [{ id: 'path' }];
  const right = { id: 'right' };
  const trailing = { id: 'trailing' };

  assert.deepEqual(
    planLocalObjectCollectionInsertions(before, [
      { objectId: right.id, object: right, insertAfterId: 'missing' },
    ]).reason,
    'invalid-insertion-anchor',
  );
  assert.deepEqual(
    planLocalObjectCollectionInsertions(before, [
      { objectId: right.id, object: right, insertAfterId: 'path' },
      { objectId: trailing.id, object: trailing, insertAfterId: right.id },
    ]).reason,
    'invalid-insertion-anchor',
  );
});

test('local collection insertion rejects duplicate or mismatched target identities', () => {
  const before = [{ id: 'path' }];
  const right = { id: 'right' };

  assert.equal(
    planLocalObjectCollectionInsertions(before, [
      { objectId: right.id, object: right, insertAfterId: 'path' },
      { objectId: right.id, object: right, insertAfterId: 'path' },
    ]).valid,
    false,
  );
  assert.equal(
    planLocalObjectCollectionInsertions(before, [
      { objectId: 'wrong', object: right, insertAfterId: 'path' },
    ]).valid,
    false,
  );
});

test('equivalent replacements stay referentially stable and insertions remain explicit changes', () => {
  const path = { id: 'path', points: [0, 1] };
  const right = { id: 'right', points: [1, 2] };
  const plan = planLocalObjectCollectionInsertions([path], [
    { objectId: path.id, object: structuredClone(path) },
    { objectId: right.id, object: right, insertAfterId: path.id },
  ], equivalent);

  assert.equal(plan.valid, true);
  assert.equal(plan.records[0], path);
  assert.deepEqual(plan.changes, [{
    owner: 'local',
    targetId: right.id,
    previousRecord: null,
    record: right,
  }]);
});

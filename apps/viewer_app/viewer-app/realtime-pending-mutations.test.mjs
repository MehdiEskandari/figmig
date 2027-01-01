import assert from 'node:assert/strict';
import test from 'node:test';

import {
  acknowledgePendingRealtimeMutations,
  applyPendingRealtimeNodePatch,
  createPendingRealtimeNodePatch,
  pendingRealtimeNodeIdsForMutations,
  pendingRealtimeNodePatchForMutations,
  registerPendingRealtimeMutation,
  removePendingRealtimeNodes,
  replacePendingRealtimeMutation,
  restorePendingRealtimeMutations,
  serializePendingRealtimeMutations,
} from './realtime-pending-mutations.js';

test('acknowledging one mutation preserves a newer pending edit to the same node', () => {
  const mutations = new Map();
  registerPendingRealtimeMutation(mutations, ['node-a'], 'edit-1');
  registerPendingRealtimeMutation(mutations, ['node-a', 'node-b'], 'edit-2');

  assert.deepEqual(acknowledgePendingRealtimeMutations(mutations, ['edit-1']), ['edit-1']);
  assert.deepEqual([...pendingRealtimeNodeIdsForMutations(mutations)].sort(), ['node-a', 'node-b']);

  assert.deepEqual(acknowledgePendingRealtimeMutations(mutations, ['edit-2']), ['edit-2']);
  assert.deepEqual([...pendingRealtimeNodeIdsForMutations(mutations)], []);
});

test('recovery consolidates only the selected pending nodes into its ACK token', () => {
  const mutations = new Map();
  registerPendingRealtimeMutation(mutations, ['node-a', 'node-b'], 'old-batch');
  registerPendingRealtimeMutation(mutations, ['node-c'], 'other-edit');

  replacePendingRealtimeMutation(mutations, ['node-a', 'node-b'], 'recovery-batch');

  assert.deepEqual(serializePendingRealtimeMutations(mutations), [
    { token: 'other-edit', nodeIds: ['node-c'] },
    { token: 'recovery-batch', nodeIds: ['node-a', 'node-b'] },
  ]);
});

test('pending mutation state round-trips and legacy node ids remain recoverable', () => {
  const restored = restorePendingRealtimeMutations([
    { token: 'edit-1', nodeIds: ['node-a', 'node-a', ''] },
  ]);
  assert.deepEqual(serializePendingRealtimeMutations(restored), [
    { token: 'edit-1', nodeIds: ['node-a'] },
  ]);

  const legacy = restorePendingRealtimeMutations([], ['node-old']);
  assert.deepEqual([...pendingRealtimeNodeIdsForMutations(legacy)], ['node-old']);
  removePendingRealtimeNodes(legacy, ['node-old']);
  assert.equal(legacy.size, 0);
});

test('pending field intent round-trips and ACK removes only its own node patch', () => {
  const mutations = new Map();
  registerPendingRealtimeMutation(
    mutations,
    ['9:1606'],
    'edit-x',
    new Map([[
      '9:1606',
      createPendingRealtimeNodePatch(
        { id: '9:1606', x: 10, locked: false },
        { id: '9:1606', x: 24, locked: false },
      ),
    ]]),
  );
  registerPendingRealtimeMutation(
    mutations,
    ['9:1606'],
    'edit-lock',
    new Map([[
      '9:1606',
      createPendingRealtimeNodePatch(
        { id: '9:1606', x: 24, locked: false },
        { id: '9:1606', x: 24, locked: true },
      ),
    ]]),
  );

  const restored = restorePendingRealtimeMutations(
    serializePendingRealtimeMutations(mutations),
  );
  assert.deepEqual(
    applyPendingRealtimeNodePatch(
      { id: '9:1606', x: 10, locked: false, name: 'Peer name' },
      { id: '9:1606', x: 24, locked: true },
      pendingRealtimeNodePatchForMutations(restored, '9:1606'),
    ),
    { id: '9:1606', x: 24, locked: true, name: 'Peer name' },
  );

  acknowledgePendingRealtimeMutations(restored, ['edit-x']);
  assert.deepEqual(
    applyPendingRealtimeNodePatch(
      { id: '9:1606', x: 31, locked: false, name: 'New peer name' },
      { id: '9:1606', x: 24, locked: true },
      pendingRealtimeNodePatchForMutations(restored, '9:1606'),
    ),
    { id: '9:1606', x: 31, locked: true, name: 'New peer name' },
  );
});

test('recovery-token consolidation preserves every still-pending field patch', () => {
  const mutations = new Map();
  registerPendingRealtimeMutation(
    mutations,
    ['9:1606'],
    'edit-x',
    { '9:1606': { operation: 'update', fields: { x: { value: 24 } } } },
  );
  registerPendingRealtimeMutation(
    mutations,
    ['9:1606'],
    'edit-opacity',
    { '9:1606': { operation: 'update', fields: { opacity: { value: 0.5 } } } },
  );

  replacePendingRealtimeMutation(mutations, ['9:1606'], 'recovery');

  assert.deepEqual(serializePendingRealtimeMutations(mutations), [{
    token: 'recovery',
    nodeIds: ['9:1606'],
    patches: {
      '9:1606': {
        operation: 'update',
        fields: {
          x: { value: 24 },
          opacity: { value: 0.5 },
        },
      },
    },
  }]);
});

test('pending field metadata stays bounded when a recovered record owns bulk paint data', () => {
  const largeImageRef = `image-${'a'.repeat(100_000)}`;
  const previous = { id: '9:1606', fills: [] };
  const recovered = {
    id: '9:1606',
    fills: [{ type: 'IMAGE', imageRef: largeImageRef }],
  };
  const mutations = new Map();
  registerPendingRealtimeMutation(
    mutations,
    ['9:1606'],
    'edit-image',
    { '9:1606': createPendingRealtimeNodePatch(previous, recovered) },
  );

  const serialized = serializePendingRealtimeMutations(mutations);
  assert.ok(JSON.stringify(serialized).length < 300);
  assert.deepEqual(serialized[0].patches['9:1606'], {
    operation: 'update',
    fields: { fills: { valueFromRecord: true } },
  });
  assert.deepEqual(
    applyPendingRealtimeNodePatch(
      { id: '9:1606', fills: [], name: 'Peer name' },
      recovered,
      pendingRealtimeNodePatchForMutations(serialized, '9:1606'),
    ),
    { ...recovered, name: 'Peer name' },
  );
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildComponentNestedExposureCandidates,
  collectExposedComponentNestedInstances,
  componentNestedExposureUpdateRecords,
} from './component-nested-exposure.js';

function fixture() {
  const nodes = new Map([
    ['set', { id: 'set', type: 'FRAME' }],
    ['variant-2', { id: 'variant-2', type: 'SYMBOL' }],
    ['variant-4', { id: 'variant-4', type: 'SYMBOL' }],
    ['variant-3', { id: 'variant-3', type: 'SYMBOL' }],
    ['v2-0', { id: 'v2-0', type: 'INSTANCE', name: '_option', ownerId: 'option-set' }],
    ['v2-1', { id: 'v2-1', type: 'INSTANCE', name: '_option', ownerId: 'option-set' }],
    ['v4-0', { id: 'v4-0', type: 'INSTANCE', name: '_option', ownerId: 'option-set' }],
    ['v4-1', { id: 'v4-1', type: 'INSTANCE', name: '_option', ownerId: 'option-set', propsAreBubbled: true }],
    ['v4-2', { id: 'v4-2', type: 'INSTANCE', name: '_option', ownerId: 'option-set' }],
    ['v4-3', { id: 'v4-3', type: 'INSTANCE', name: '_option', ownerId: 'option-set' }],
    ['v3-0', { id: 'v3-0', type: 'INSTANCE', name: '_option', ownerId: 'option-set' }],
    ['v3-1', { id: 'v3-1', type: 'INSTANCE', name: '_option', ownerId: 'option-set', propsAreBubbled: true }],
    ['v3-2', { id: 'v3-2', type: 'INSTANCE', name: '_option', ownerId: 'option-set' }],
    ['decorative', { id: 'decorative', type: 'INSTANCE', name: 'No properties' }],
  ]);
  const children = new Map([
    ['variant-2', ['v2-0', 'v2-1']],
    ['variant-4', ['v4-0', 'v4-1', 'v4-2', 'v4-3', 'decorative']],
    ['variant-3', ['v3-0', 'v3-1', 'v3-2']],
  ]);
  return {
    nodes,
    candidates: buildComponentNestedExposureCandidates({
      rootIds: ['variant-2', 'variant-4', 'variant-3'],
      getNodeById: (id) => nodes.get(id),
      getChildIds: (id) => children.get(id) || [],
      propertyOwnerIdForInstance: (node) => node.ownerId || '',
    }),
  };
}

test('component sets expose the maximum recursive nested-instance shape without duplicating variant peers', () => {
  const { candidates } = fixture();
  assert.equal(candidates.length, 4);
  assert.deepEqual(candidates.map((entry) => entry.name), ['_option', '_option', '_option', '_option']);
  assert.deepEqual(candidates[0].nodeIds, ['v4-0', 'v2-0', 'v3-0']);
  assert.deepEqual(candidates[1].nodeIds, ['v4-1', 'v2-1', 'v3-1']);
  assert.deepEqual(candidates[3].nodeIds, ['v4-3']);
  assert.equal(candidates[1].checked, false);
  assert.equal(candidates[1].partiallyChecked, true);
});

test('exposure toggles every structural peer and leaves unchanged records alone', () => {
  const { nodes, candidates } = fixture();
  const records = componentNestedExposureUpdateRecords(candidates[1], true, (id) => nodes.get(id));
  assert.deepEqual(records.map((entry) => entry.nodeId), ['v2-1']);
  assert.equal(records[0].node.propsAreBubbled, true);
  assert.equal(nodes.get('v2-1').propsAreBubbled, undefined);
});

test('instance Inspector discovery keeps recursive exposed peers in document order and excludes unexposed instances', () => {
  const nodes = new Map([
    ['root', { id: 'root', type: 'SYMBOL' }],
    ['frame', { id: 'frame', type: 'FRAME' }],
    ['first', { id: 'first', type: 'INSTANCE', name: '_option', ownerId: 'option-set', propsAreBubbled: true }],
    ['nested-frame', { id: 'nested-frame', type: 'FRAME' }],
    ['second', { id: 'second', type: 'INSTANCE', name: 'Nested option', ownerId: 'option-set', propsAreBubbled: true }],
    ['hidden', { id: 'hidden', type: 'INSTANCE', name: 'Not exposed', ownerId: 'option-set', propsAreBubbled: false }],
    ['no-properties', { id: 'no-properties', type: 'INSTANCE', name: 'No properties', propsAreBubbled: true }],
  ]);
  const children = new Map([
    ['root', ['frame', 'hidden']],
    ['frame', ['first', 'nested-frame']],
    ['nested-frame', ['second', 'no-properties']],
  ]);

  assert.deepEqual(collectExposedComponentNestedInstances({
    rootId: 'root',
    getNodeById: (id) => nodes.get(id),
    getChildIds: (id) => children.get(id) || [],
    propertyOwnerIdForInstance: (node) => node.ownerId || '',
  }), [
    { id: 'first', name: '_option', ownerId: 'option-set' },
    { id: 'second', name: 'Nested option', ownerId: 'option-set' },
  ]);
});

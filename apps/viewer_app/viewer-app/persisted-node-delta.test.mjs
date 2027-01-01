import assert from 'node:assert/strict';
import test from 'node:test';

import {
  compactPersistedNodeRecord,
  expandPersistedNodeRecord,
  isPersistedNodeDelta,
} from './persisted-node-delta.js';

test('a nested instance edit persists only changed top-level fields', () => {
  const expensiveDerivedSnapshot = Array.from({ length: 20000 }, (_, index) => ({
    id: `derived-${index}`,
    glyphs: ['M0 0L1 1', 'M1 0L0 1'],
  }));
  const baseline = {
    id: '1310:29333',
    type: 'INSTANCE',
    name: 'TabBar',
    instanceDerived: expensiveDerivedSnapshot,
    instanceOverrides: [{ path: [0], componentPropAssignments: [] }],
  };
  const current = {
    ...baseline,
    instanceOverrides: [{
      path: [0],
      componentPropAssignments: [{
        propId: 'label',
        value: { strValue: 'Today', variableId: 'catalog:ios27:colors:mode' },
      }],
    }],
  };

  const delta = compactPersistedNodeRecord(baseline, current);

  assert.equal(isPersistedNodeDelta(delta), true);
  assert.equal(delta.id, baseline.id);
  assert.equal(delta.type, baseline.type);
  assert.deepEqual(delta.instanceOverrides, current.instanceOverrides);
  assert.equal(Object.hasOwn(delta, 'instanceDerived'), false);
  assert.ok(JSON.stringify(delta).length < JSON.stringify(current).length / 100);
  assert.deepEqual(expandPersistedNodeRecord(delta, baseline), current);
});

test('node deltas preserve field removal and explicit null values', () => {
  const baseline = {
    id: 'node-1',
    type: 'RECTANGLE',
    name: 'Before',
    description: 'remove me',
    opacity: 0.5,
  };
  const current = {
    id: 'node-1',
    type: 'RECTANGLE',
    name: null,
    opacity: 0.5,
  };

  const delta = compactPersistedNodeRecord(baseline, current);
  const expanded = expandPersistedNodeRecord(delta, baseline);

  assert.equal(delta.name, null);
  assert.equal(Object.hasOwn(expanded, 'description'), false);
  assert.equal(expanded.name, null);
  assert.equal(expanded.opacity, 0.5);
});

test('legacy whole-node persistence records remain readable', () => {
  const legacy = { id: 'node-2', type: 'TEXT', text: 'Legacy' };
  assert.equal(isPersistedNodeDelta(legacy), false);
  assert.deepEqual(
    expandPersistedNodeRecord(legacy, { id: 'node-2', type: 'TEXT', text: 'Baseline' }),
    legacy,
  );
});

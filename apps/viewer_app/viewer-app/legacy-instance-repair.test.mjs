import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isLegacyEmptyDetachedInstance,
  repairLegacyEmptyDetachedInstance,
} from './legacy-instance-repair.js';

const baseline = {
  id: '1307:2085',
  type: 'INSTANCE',
  kind: 'INSTANCE',
  symbolId: '453:2266',
  componentPropAssignments: [{ id: 'theme', value: 'light' }],
  instanceOverrides: [{ pathKey: '451:2369', opacity: 0.8 }],
  instanceDerived: [{ pathKey: '451:2369', width: 624 }],
};

test('repairs the legacy empty-detach shape by restoring canonical component linkage', () => {
  const legacy = {
    id: '1307:2085',
    type: 'FRAME',
    kind: 'INSTANCE',
    name: 'Scrolling homepage',
    childCount: 0,
    width: 624,
    height: 421,
  };

  assert.equal(isLegacyEmptyDetachedInstance(legacy, baseline), true);
  assert.deepEqual(repairLegacyEmptyDetachedInstance(legacy, baseline), {
    ...legacy,
    type: 'INSTANCE',
    kind: 'INSTANCE',
    symbolId: '453:2266',
    componentPropAssignments: [{ id: 'theme', value: 'light' }],
    instanceOverrides: [{ pathKey: '451:2369', opacity: 0.8 }],
    instanceDerived: [{ pathKey: '451:2369', width: 624 }],
    instanceDerivedData: null,
  });
});

test('does not relink a real detached frame that owns materialized children', () => {
  const detached = {
    id: '1307:2085',
    type: 'FRAME',
    kind: 'FRAME',
    childCount: 9,
  };
  assert.equal(isLegacyEmptyDetachedInstance(detached, baseline), false);
  assert.equal(repairLegacyEmptyDetachedInstance(detached, baseline), detached);
});

test('does not infer linkage without a canonical instance baseline', () => {
  const frame = {
    id: '1307:2085',
    type: 'FRAME',
    kind: 'INSTANCE',
    childCount: 0,
  };
  assert.equal(repairLegacyEmptyDetachedInstance(frame, {
    id: '1307:2085',
    type: 'FRAME',
  }), frame);
});

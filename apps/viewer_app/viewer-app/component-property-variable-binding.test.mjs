import assert from 'node:assert/strict';
import test from 'node:test';

import {
  componentPropertyValueWithVariableBinding,
  componentPropertyValueWithoutVariableBinding,
  componentPropertyVariableBindingTarget,
  componentPropertyVariableContextFromMenuId,
  componentPropertyVariableId,
  componentPropertyVariableMenuId,
  componentPropertyVariableResolvedType,
  resolveComponentPropertyVariableValue,
} from './component-property-variable-binding.js';

test('component-property variable menus round-trip outer and nested identities', () => {
  const outer = componentPropertyVariableMenuId('2867368399:502577844');
  const nested = componentPropertyVariableMenuId(
    '1149:15',
    '8:870/8:855/8:861',
  );

  assert.deepEqual(componentPropertyVariableContextFromMenuId(outer), {
    propId: '2867368399:502577844',
    nestedPathKey: '',
  });
  assert.deepEqual(componentPropertyVariableContextFromMenuId(nested), {
    propId: '1149:15',
    nestedPathKey: '8:870/8:855/8:861',
  });
  assert.equal(componentPropertyVariableContextFromMenuId('text-variable'), null);
  assert.equal(componentPropertyVariableContextFromMenuId('component-property-variable:broken'), null);
});

test('only Figma component-property scalar families expose compatible variable targets', () => {
  assert.equal(componentPropertyVariableResolvedType('VARIANT'), 'STRING');
  assert.equal(componentPropertyVariableResolvedType('TEXT'), 'STRING');
  assert.equal(componentPropertyVariableResolvedType('BOOLEAN'), 'BOOLEAN');
  assert.equal(componentPropertyVariableBindingTarget('VARIANT'), 'component-property-variant');
  assert.equal(componentPropertyVariableBindingTarget('TEXT_DATA'), 'component-property-string');
  assert.equal(componentPropertyVariableBindingTarget('BOOLEAN'), 'component-property-boolean');
  assert.equal(componentPropertyVariableBindingTarget('INSTANCE_SWAP'), '');
});

test('component-property bindings preserve resolved scalars and detachable provenance', () => {
  const label = componentPropertyValueWithVariableBinding('TEXT', 'Today', 'label-variable');
  const badge = componentPropertyValueWithVariableBinding('BOOLEAN', false, 'badge-variable');

  assert.deepEqual(label, {
    type: 'STRING',
    boolValue: null,
    symbolId: null,
    text: 'Today',
    numberValue: null,
    resolvedType: 'STRING',
    aliasId: 'label-variable',
    componentPropertyVariableId: 'label-variable',
  });
  assert.equal(componentPropertyVariableId(label), 'label-variable');
  assert.equal(badge.boolValue, false);
  assert.equal(componentPropertyVariableId(badge), 'badge-variable');
  assert.deepEqual(componentPropertyValueWithoutVariableBinding(badge), {
    type: 'BOOLEAN',
    boolValue: false,
    symbolId: null,
    text: null,
    numberValue: null,
  });
});

test('bound component properties re-resolve modes without accepting a mismatched scalar', () => {
  const boundLabel = componentPropertyValueWithVariableBinding('TEXT', 'Today', 'label-variable');
  const boundBadge = componentPropertyValueWithVariableBinding('BOOLEAN', false, 'badge-variable');

  assert.equal(
    resolveComponentPropertyVariableValue(boundLabel, 'TEXT', () => 'Games').text,
    'Games',
  );
  assert.equal(
    resolveComponentPropertyVariableValue(boundBadge, 'BOOLEAN', () => true).boolValue,
    true,
  );
  assert.equal(
    resolveComponentPropertyVariableValue(boundBadge, 'BOOLEAN', () => 'true'),
    boundBadge,
  );
  assert.equal(
    resolveComponentPropertyVariableValue(boundLabel, 'TEXT', () => undefined),
    boundLabel,
  );
});

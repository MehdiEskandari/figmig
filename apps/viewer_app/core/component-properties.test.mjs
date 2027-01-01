import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createComponentPropertyHelpers,
  materializedInstanceEntryVisibility,
  materializedNestedSwapUsesDestinationRootVisuals,
} from './component-properties.js';

test('materialized instance visibility honors explicit overrides before master defaults', () => {
  assert.equal(materializedInstanceEntryVisibility(false, { visible: true }), true);
  assert.equal(materializedInstanceEntryVisibility(true, { visible: false }), false);
  assert.equal(materializedInstanceEntryVisibility(false, null, { visible: true }), true);
  assert.equal(materializedInstanceEntryVisibility(true, null, { visible: false }), false);
  assert.equal(
    materializedInstanceEntryVisibility(false, { visible: true }, { visible: false }),
    true,
  );
  assert.equal(materializedInstanceEntryVisibility(false), false);
  assert.equal(materializedInstanceEntryVisibility(true), true);
});

test('a materialized nested swap keeps the destination root visuals', () => {
  const sourceInstance = {
    id: 'nested-instance',
    type: 'INSTANCE',
    symbolId: 'dictation-symbol',
  };
  const swappedTarget = {
    id: 'virtual:outer:nested-instance',
    type: 'INSTANCE',
    sourceNodeId: sourceInstance.id,
    originInstanceId: 'outer-instance',
    symbolId: 'send-symbol',
    fills: [],
  };

  assert.equal(
    materializedNestedSwapUsesDestinationRootVisuals(swappedTarget, sourceInstance),
    true,
  );
  assert.equal(
    materializedNestedSwapUsesDestinationRootVisuals(
      { ...swappedTarget, symbolId: sourceInstance.symbolId },
      sourceInstance,
    ),
    false,
  );
  assert.equal(
    materializedNestedSwapUsesDestinationRootVisuals(
      { ...swappedTarget, originInstanceId: '' },
      sourceInstance,
    ),
    false,
  );
});

test('component property values expose typed, comparable, and input-normalized forms', () => {
  const helpers = createComponentPropertyHelpers({});

  assert.equal(helpers.hasComponentPropValue({ boolValue: false }), true);
  assert.equal(helpers.hasComponentPropValue({ text: '' }), true);
  assert.equal(helpers.hasComponentPropValue({ symbolId: 'symbol-1' }), true);
  assert.equal(helpers.hasComponentPropValue({ numberValue: 0 }), true);
  assert.equal(helpers.hasComponentPropValue({}), false);
  assert.equal(helpers.hasComponentPropValue(null), false);

  assert.equal(helpers.componentPropValueText({ text: 'Label' }), 'Label');
  assert.equal(helpers.componentPropValueText({ text: 12 }), null);
  assert.equal(helpers.componentPropValueBoolean({ boolValue: false }), false);
  assert.equal(helpers.componentPropValueBoolean({ boolValue: 'false' }), null);
  assert.equal(helpers.componentPropValueSymbolId({ symbolId: 'symbol-1' }), 'symbol-1');
  assert.equal(helpers.componentPropValueSymbolId({ symbolId: null }), null);
  assert.equal(helpers.componentPropValueVariant({ text: 'State=Hover' }), 'State=Hover');

  assert.equal(helpers.componentPropComparableValue({ text: 'Primary' }), 'Primary');
  assert.equal(helpers.componentPropComparableValue({ text: '', boolValue: true }), 'True');
  assert.equal(helpers.componentPropComparableValue({ boolValue: false }), 'False');
  assert.equal(helpers.componentPropComparableValue({ numberValue: 12.5 }), '12.5');
  assert.equal(helpers.componentPropComparableValue({ numberValue: Number.NaN }), null);
  assert.equal(helpers.componentPropComparableValue({ symbolId: 'symbol-1' }), null);

  assert.deepEqual(
    helpers.componentPropValueFromInput('boolean', 'ignored', true),
    { type: 'BOOLEAN', boolValue: true, symbolId: null, text: null, numberValue: null },
  );
  assert.deepEqual(
    helpers.componentPropValueFromInput('instance_swap', 'symbol-2'),
    { type: 'SYMBOL_ID', boolValue: null, symbolId: 'symbol-2', text: null, numberValue: null },
  );
  assert.deepEqual(
    helpers.componentPropValueFromInput('float', '12.75px'),
    { type: 'NUMBER', boolValue: null, symbolId: null, text: null, numberValue: 12.75 },
  );
  assert.deepEqual(
    helpers.componentPropValueFromInput('number', 'not-a-number'),
    { type: 'NUMBER', boolValue: null, symbolId: null, text: null, numberValue: null },
  );
  assert.deepEqual(
    helpers.componentPropValueFromInput('text_data', null),
    { type: 'TEXT_DATA', boolValue: null, symbolId: null, text: '', numberValue: null },
  );
  assert.deepEqual(
    helpers.componentPropValueFromInput('variant', 'Large'),
    { type: 'STRING', boolValue: null, symbolId: null, text: 'Large', numberValue: null },
  );
});

test('canonical component property ids follow parent definitions and populate the shared cache', () => {
  const componentPropCanonicalCache = new Map([['pre-cached', 'cached-root']]);
  const componentPropDefById = new Map([
    ['root', { id: 'root' }],
    ['middle', { id: 'middle', parentPropDefId: 'root' }],
    ['leaf', { id: 'leaf', parentPropDefId: 'middle' }],
    ['cycle-a', { id: 'cycle-a', parentPropDefId: 'cycle-b' }],
    ['cycle-b', { id: 'cycle-b', parentPropDefId: 'cycle-a' }],
  ]);
  const helpers = createComponentPropertyHelpers({
    componentPropCanonicalCache,
    componentPropDefById,
  });

  assert.equal(helpers.canonicalComponentPropId('leaf'), 'root');
  assert.equal(componentPropCanonicalCache.get('leaf'), 'root');
  assert.equal(componentPropCanonicalCache.get('middle'), 'root');
  assert.equal(componentPropCanonicalCache.get('root'), 'root');
  assert.equal(helpers.canonicalComponentPropId('pre-cached'), 'cached-root');
  assert.equal(helpers.canonicalComponentPropId('unknown'), 'unknown');
  assert.equal(componentPropCanonicalCache.get('unknown'), 'unknown');
  assert.equal(helpers.canonicalComponentPropId(''), '');

  assert.equal(helpers.canonicalComponentPropId('cycle-a'), 'cycle-b');
  assert.equal(componentPropCanonicalCache.get('cycle-a'), 'cycle-b');
  assert.equal(componentPropCanonicalCache.get('cycle-b'), 'cycle-b');
});

test('component property entries merge and upsert by canonical id without mutating input records', () => {
  const componentPropDefById = new Map([
    ['root', { id: 'root' }],
    ['alias', { id: 'alias', parentPropDefId: 'root' }],
    ['other', { id: 'other' }],
  ]);
  const helpers = createComponentPropertyHelpers({ componentPropDefById });
  const originalRootValue = { text: 'Base' };
  const base = new Map([
    ['root', originalRootValue],
    ['other', { boolValue: false }],
  ]);

  const merged = helpers.mergeComponentPropEntries(base, [
    { defId: 'alias', value: { text: 'Override' } },
    { defId: 'missing-value', value: null },
    { defId: '', value: { text: 'Ignored' } },
  ]);
  assert.notEqual(merged, base);
  assert.equal(base.get('root'), originalRootValue);
  assert.deepEqual(merged.get('root'), { text: 'Override' });
  assert.deepEqual(merged.get('other'), { boolValue: false });
  assert.equal(merged.has('missing-value'), false);

  const customMerged = helpers.mergeComponentPropEntries(
    null,
    [{ propertyId: 'alias', resolved: { numberValue: 8 } }],
    'resolved',
    'propertyId',
  );
  assert.deepEqual(customMerged.get('root'), { numberValue: 8 });

  const node = {
    id: 'instance-1',
    componentPropAssignments: [
      { defId: 'alias', value: { text: 'Old' }, metadata: { retainedOnlyOnInput: true } },
      { defId: 'other', value: { boolValue: false } },
    ],
  };
  const updated = helpers.upsertComponentPropAssignment(node, 'root', { text: 'New' });
  assert.notEqual(updated, node);
  assert.notEqual(updated.componentPropAssignments, node.componentPropAssignments);
  assert.deepEqual(node.componentPropAssignments[0].value, { text: 'Old' });
  assert.deepEqual(updated.componentPropAssignments, [
    { defId: 'alias', value: { text: 'New' } },
    { defId: 'other', value: { boolValue: false } },
  ]);

  const inserted = helpers.upsertComponentPropAssignment(updated, 'new-prop', { symbolId: 'symbol-3' });
  assert.deepEqual(inserted.componentPropAssignments.at(-1), {
    defId: 'new-prop',
    value: { symbolId: 'symbol-3' },
  });

  const removed = helpers.upsertComponentPropAssignment(inserted, 'alias', null);
  assert.deepEqual(removed.componentPropAssignments, [
    { defId: 'other', value: { boolValue: false } },
    { defId: 'new-prop', value: { symbolId: 'symbol-3' } },
  ]);

  const variant = {
    id: 'variant-1',
    name: 'Root=Default, Other=False',
    variantProps: [
      { defId: 'alias', value: 'Default' },
      { defId: 'other', value: 'False' },
    ],
  };
  const renamedVariant = helpers.upsertVariantPropValue(variant, 'root', 'Hover');
  assert.notEqual(renamedVariant, variant);
  assert.deepEqual(variant.variantProps[0], { defId: 'alias', value: 'Default' });
  assert.deepEqual(renamedVariant.variantProps, [
    { defId: 'alias', value: 'Hover' },
    { defId: 'other', value: 'False' },
  ]);
  assert.equal(renamedVariant.name, 'root=Hover, other=False');
});

test('nested instances inherit only component properties explicitly referenced on that instance', () => {
  const componentPropDefById = new Map([
    ['outer-type', { id: 'outer-type' }],
    ['visible-root', { id: 'visible-root' }],
    ['visible-alias', { id: 'visible-alias', parentPropDefId: 'visible-root' }],
  ]);
  const helpers = createComponentPropertyHelpers({ componentPropDefById });
  const inherited = new Map([
    ['outer-type', { text: 'Pressed' }],
    ['visible-root', { boolValue: false }],
  ]);

  assert.deepEqual(
    helpers.inheritedComponentPropStateForNode({ type: 'INSTANCE' }, inherited),
    new Map(),
  );
  assert.deepEqual(
    helpers.inheritedComponentPropStateForNode({
      type: 'INSTANCE',
      componentPropRefs: [{ defId: 'visible-alias', field: 'VISIBLE' }],
    }, inherited),
    new Map([['visible-root', { boolValue: false }]]),
  );
});

test('component property chip labels preserve compact bounded output', () => {
  const helpers = createComponentPropertyHelpers({});

  assert.deepEqual(
    helpers.componentPropChipLabels(['Size', '', null, 'State', 'Icon', 'Label', 'Tone'], 3),
    ['Size', 'State', 'Icon', '+2'],
  );
  assert.deepEqual(helpers.componentPropChipLabels(['Size', 'State'], 4), ['Size', 'State']);
  assert.deepEqual(helpers.componentPropChipLabels(null), []);


});

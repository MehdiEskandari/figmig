import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createVariableResolver } from './variable-resolver.js';
import {
  componentPropsWithVariableVariantBinding,
  variableVariantBindingMapEntries,
} from './variable-variant-binding.js';
import { prototypeVariableScalar } from '../viewer-app/prototype-variable-actions.js';

const require = createRequire(import.meta.url);
const kiwi = require('kiwi-schema');
const {
  decodeFigFile,
  guidKey,
  summarizeVariableDataValue,
} = require('../../../parse_canvas.cjs');

const fixtureRoot = new URL(
  '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/',
  import.meta.url,
);
const fixtureManifest = JSON.parse(await readFile(new URL('manifest.json', fixtureRoot), 'utf8'));
const fixtureRaw = decodeFigFile(await readFile(new URL('input/canvas.fig', fixtureRoot)));
const fixtureMessage = kiwi.compileSchema(fixtureRaw.schema).decodeMessage(fixtureRaw.messageBytes);
const fixtureNodeById = new Map(fixtureManifest.nodes.map((node) => [node.id, node]));
const fixtureDefinitionById = new Map(fixtureManifest.nodes.flatMap((node) => (
  (node.componentPropDefs || []).map((definition) => [definition.id, definition])
)));
const fixtureResolver = createVariableResolver(fixtureManifest);
const fixtureVariantBindings = [];

for (const node of fixtureMessage.nodeChanges || []) {
  for (const entry of node.variableConsumptionMap?.entries || []) {
    if (entry.variableField !== 'VARIANT_PROPERTIES') continue;
    fixtureVariantBindings.push({
      nodeId: guidKey(node.guid),
      nodeType: node.type,
      value: summarizeVariableDataValue(entry.variableData),
    });
  }
}

function variantBinding(value) {
  return [{ field: 'VARIANT_PROPERTIES', value }];
}

function fixtureBindingOptions(activeModes = null, runtimeValues = null) {
  return {
    activeModes,
    resolvePropertyId: (entry) => (
      fixtureDefinitionById.get(entry?.guidKey)?.type === 'VARIANT'
        ? entry.guidKey
        : ''
    ),
    resolveScalar: (value, modeMap) => prototypeVariableScalar(value, {
      resolveVariable: (aliasId) => (
        runtimeValues instanceof Map && runtimeValues.has(aliasId)
          ? runtimeValues.get(aliasId)
          : fixtureResolver.resolveValue(aliasId, modeMap)
      ),
    }),
  };
}

function exactFixtureVariantSymbolId(node, componentProps) {
  const symbol = fixtureNodeById.get(node?.symbolId);
  const componentSet = fixtureNodeById.get(symbol?.parentId);
  if (!symbol || !componentSet?.componentPropDefs?.length) {
    return node?.symbolId || '';
  }
  const targetValues = new Map(Array.from(componentProps || []).map(([propertyId, value]) => [
    propertyId,
    value?.text,
  ]));
  const candidate = fixtureManifest.nodes.find((entry) => (
    entry.parentId === componentSet.id
    && (entry.variantProps || []).every((property) => (
      !targetValues.has(property.defId)
      || targetValues.get(property.defId) === property.value
    ))
    && Array.from(targetValues).every(([propertyId, value]) => (
      (entry.variantProps || []).some((property) => (
        property.defId === propertyId && property.value === value
      ))
    ))
  ));
  return candidate?.id || node.symbolId;
}

test('all ten imported RESOLVE_VARIANT bindings preserve their complete MAP entry', () => {
  assert.equal(fixtureVariantBindings.length, 10);
  assert.deepEqual(
    Object.fromEntries(['added', 'color', 'enabled', 'selected'].map((key) => [
      key,
      fixtureVariantBindings.filter(({ value }) => (
        variableVariantBindingMapEntries(value)[0]?.key === key
      )).length,
    ])),
    { added: 2, color: 4, enabled: 2, selected: 2 },
  );

  for (const { nodeId, value } of fixtureVariantBindings) {
    const entries = variableVariantBindingMapEntries(value);
    assert.equal(entries.length, 1, `${nodeId} should retain its one decoded MAP entry`);
    assert.ok(entries[0].key, `${nodeId} should retain the property name`);
    assert.ok(entries[0].guidKey, `${nodeId} should retain the component-property identity`);
    assert.ok(
      entries[0].value?.aliasId || entries[0].value?.expression?.arguments?.[0]?.aliasId,
      `${nodeId} should retain the nested variable identity`,
    );
  }
});

test('the six imported instances materialize variant component properties while four detached frames fail closed', () => {
  const materialized = [];
  const detached = [];

  for (const fixtureBinding of fixtureVariantBindings) {
    const source = fixtureNodeById.get(fixtureBinding.nodeId);
    const node = {
      ...source,
      variableBindings: variantBinding(fixtureBinding.value),
    };
    const base = new Map();
    const next = componentPropsWithVariableVariantBinding(
      node,
      base,
      fixtureBindingOptions(),
    );
    if (node.type === 'INSTANCE') {
      assert.notEqual(next, base, `${node.id} should enter component-property resolution`);
      const [propertyId, propertyValue] = Array.from(next.entries())[0] || [];
      assert.equal(propertyId, variableVariantBindingMapEntries(fixtureBinding.value)[0].guidKey);
      assert.equal(typeof propertyValue?.text, 'string');
      materialized.push(node.id);
    } else {
      assert.equal(next, base, `${node.id} is detached and must not synthesize an instance owner`);
      detached.push(node.id);
    }
  }

  assert.deepEqual(materialized, ['85:1488', '94:1901', '94:1926', '94:1945', '94:1959', '94:1960']);
  assert.deepEqual(detached, ['96:3559', '96:3561', '96:3565', '96:3567']);
});

test('the five set-owned imported instances reach their exact runtime variant while the legacy standalone symbol does not guess', () => {
  const runtimeValues = new Map([
    ['85:1483', { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: true }],
    ['85:1411', { type: 'STRING', resolvedType: 'STRING', stringValue: 'gray' }],
    ['85:1461', { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: true }],
  ]);
  const expected = new Map([
    ['85:1488', '85:1481'],
    ['94:1901', '94:2014'],
    ['94:1926', '94:2014'],
    ['94:1945', '94:2037'],
    ['94:1959', '94:2031'],
    ['94:1960', '94:2023'],
  ]);

  for (const fixtureBinding of fixtureVariantBindings.filter(({ nodeType }) => nodeType === 'INSTANCE')) {
    const source = fixtureNodeById.get(fixtureBinding.nodeId);
    const node = {
      ...source,
      variableBindings: variantBinding(fixtureBinding.value),
    };
    const componentProps = componentPropsWithVariableVariantBinding(
      node,
      new Map(),
      fixtureBindingOptions(null, runtimeValues),
    );
    assert.equal(
      exactFixtureVariantSymbolId(node, componentProps),
      expected.get(node.id),
      `${node.id} should resolve only through its evidenced component-set relationship`,
    );
  }
});

test('mode-specific alias terminals propagate without adding an absent mode', () => {
  const data = {
    variableCollections: [
      {
        id: 'selector-set',
        defaultModeId: 'light',
        modes: [{ id: 'light' }, { id: 'dark' }],
      },
      {
        id: 'terminal-set',
        defaultModeId: 'default',
        modes: [{ id: 'default' }],
      },
    ],
    variables: [
      {
        id: 'selector',
        collectionId: 'selector-set',
        values: [
          { modeId: 'light', value: { type: 'ALIAS', aliasId: 'light-terminal' } },
          { modeId: 'dark', value: { type: 'ALIAS', aliasId: 'dark-terminal' } },
        ],
      },
      {
        id: 'light-terminal',
        collectionId: 'terminal-set',
        values: [{ modeId: 'default', value: { stringValue: 'rest' } }],
      },
      {
        id: 'dark-terminal',
        collectionId: 'terminal-set',
        values: [{ modeId: 'default', value: { stringValue: 'pressed' } }],
      },
    ],
  };
  const resolver = createVariableResolver(data);
  const node = {
    id: 'instance',
    type: 'INSTANCE',
    symbolId: 'rest-symbol',
    variableBindings: variantBinding({
      type: 'EXPRESSION',
      resolvedType: 'SYMBOL_ID',
      expression: {
        function: 'RESOLVE_VARIANT',
        arguments: [{
          type: 'MAP',
          resolvedType: 'MAP',
          mapEntries: [{
            key: 'state',
            guidKey: 'state-property',
            value: { type: 'ALIAS', resolvedType: 'STRING', aliasId: 'selector' },
          }],
        }],
      },
    }),
  };
  const resolve = (activeModes) => componentPropsWithVariableVariantBinding(node, new Map(), {
    activeModes,
    resolvePropertyId: (entry) => entry.guidKey,
    resolveScalar: (value, modeMap) => prototypeVariableScalar(value, {
      resolveVariable: (aliasId) => resolver.resolveValue(aliasId, modeMap),
    }),
  }).get('state-property')?.text;

  assert.equal(resolve(new Map([['selector-set', 'light']])), 'rest');
  assert.equal(resolve(new Map([['selector-set', 'dark']])), 'pressed');
  assert.equal(resolve(new Map([['selector-set', 'absent-mode']])), 'rest');
  assert.deepEqual(
    resolver.getCollectionModes('selector-set').map((mode) => mode.id),
    ['light', 'dark'],
    'an absent override must retain fallback semantics without synthesizing a mode',
  );
});

test('alias cycles, missing properties, and unsupported expressions retain the original component state', () => {
  const resolver = createVariableResolver({
    variableCollections: [{ id: 'set', modes: [{ id: 'default' }] }],
    variables: [
      {
        id: 'cycle-a',
        collectionId: 'set',
        values: [{ modeId: 'default', value: { type: 'ALIAS', aliasId: 'cycle-b' } }],
      },
      {
        id: 'cycle-b',
        collectionId: 'set',
        values: [{ modeId: 'default', value: { type: 'ALIAS', aliasId: 'cycle-a' } }],
      },
    ],
  });
  const base = new Map([['existing', { type: 'STRING', text: 'rest' }]]);
  const node = {
    type: 'INSTANCE',
    symbolId: 'rest-symbol',
    variableBindings: variantBinding({
      type: 'EXPRESSION',
      expression: {
        function: 'RESOLVE_VARIANT',
        arguments: [{
          type: 'MAP',
          mapEntries: [{
            key: 'state',
            guidKey: 'state-property',
            value: { type: 'ALIAS', aliasId: 'cycle-a' },
          }],
        }],
      },
    }),
  };
  const options = {
    resolvePropertyId: (entry) => entry.guidKey,
    resolveScalar: (value) => prototypeVariableScalar(value, {
      resolveVariable: (aliasId) => resolver.resolveValue(aliasId),
    }),
  };

  assert.equal(componentPropsWithVariableVariantBinding(node, base, options), base);
  assert.equal(
    componentPropsWithVariableVariantBinding(node, base, {
      ...options,
      resolvePropertyId: () => '',
      resolveScalar: () => 'pressed',
    }),
    base,
  );
  assert.equal(
    componentPropsWithVariableVariantBinding({
      ...node,
      variableBindings: variantBinding({
        type: 'EXPRESSION',
        expression: { function: 'UNSUPPORTED', arguments: [] },
      }),
    }, base, options),
    base,
  );
});

test('viewer component state feeds resolved variant properties into the existing variant selector', async () => {
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const stateStart = viewerSource.indexOf('function componentPropStateForInstanceNode(');
  const stateEnd = viewerSource.indexOf('\n    function componentVariantLabel(', stateStart);
  const componentStateSource = viewerSource.slice(stateStart, stateEnd);
  assert.match(viewerSource, /import\s*\{\s*componentPropsWithVariableVariantBinding,\s*\}\s*from '\.\/data\/variable-variant-binding\.js';/);
  assert.ok(stateStart >= 0 && stateEnd > stateStart);
  assert.match(componentStateSource, /activeVariableModesForNode\(node\)/);
  assert.match(componentStateSource, /componentPropsWithVariableVariantBinding\(node, state,/);
  assert.match(componentStateSource, /prototypePlaybackVariableRecord\(aliasId, modeMap\)/);
  assert.match(
    viewerSource,
    /const initialComponentProps = componentPropStateForInstanceNode\([\s\S]*const effectiveSymbolId = resolveVariantSymbolId\(symbolId, initialComponentProps\)/,
  );
  assert.match(
    viewerSource,
    /function resolveVariantSymbolId\([\s\S]*componentPropComparableValue\([\s\S]*candidateValue === targetValue/,
  );
});

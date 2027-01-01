import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('./variable-resolver.js', import.meta.url), 'utf8');
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const {
  createVariableCollectionIdentityMap,
  createVariableIdentityMap,
  createVariableResolver,
  variableCollectionIdentityKeys,
  variableIdentityKeys,
  VariableScopes,
} = await import(moduleUrl);

const data = {
  variableCollections: [
    { id: 'primitive', modes: [{ id: 'primitive-default', name: 'Default' }] },
    { id: 'tokens', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] },
  ],
  variables: [
    {
      id: 'surface',
      collectionId: 'tokens',
      resolvedType: 'COLOR',
      values: [
        { modeId: 'light', value: { aliasId: 'white' } },
        { modeId: 'dark', value: { aliasId: 'gray-1100' } },
      ],
    },
    {
      id: 'white',
      collectionId: 'primitive',
      resolvedType: 'COLOR',
      values: [{ modeId: 'primitive-default', value: { color: 'rgba(255, 255, 255, 1)' } }],
    },
    {
      id: 'gray-1100',
      collectionId: 'primitive',
      resolvedType: 'COLOR',
      values: [{ modeId: 'primitive-default', value: { color: 'rgba(51, 39, 44, 1)' } }],
    },
    {
      id: 'cycle-a',
      collectionId: 'tokens',
      resolvedType: 'COLOR',
      values: [{ modeId: 'light', value: { aliasId: 'cycle-b' } }],
    },
    {
      id: 'cycle-b',
      collectionId: 'tokens',
      resolvedType: 'COLOR',
      values: [{ modeId: 'light', value: { aliasId: 'cycle-a' } }],
    },
  ],
};

test('resolves the same component token independently in light and dark contexts', () => {
  const resolver = createVariableResolver(data);
  assert.equal(
    resolver.resolveColor('surface', new Map([['tokens', 'light']])),
    'rgba(255, 255, 255, 1)',
  );
  assert.equal(
    resolver.resolveColor('surface', new Map([['tokens', 'dark']])),
    'rgba(51, 39, 44, 1)',
  );
});

test('uses each aliased variable collection mode instead of reusing the source mode id', () => {
  const resolver = createVariableResolver(data);
  assert.equal(
    resolver.resolveColor('surface', new Map([
      ['tokens', 'dark'],
      ['primitive', 'primitive-default'],
    ])),
    'rgba(51, 39, 44, 1)',
  );
});

test('accepts the official VariableAlias id carrier case-insensitively', () => {
  const resolver = createVariableResolver({
    ...data,
    variables: [
      ...data.variables,
      {
        id: 'official-alias',
        collectionId: 'tokens',
        values: [{ modeId: 'light', value: { type: 'variable_alias', id: 'white' } }],
      },
    ],
  });
  assert.equal(resolver.resolveColor('official-alias', new Map([['tokens', 'light']])), 'rgba(255, 255, 255, 1)');
});

test('falls back deterministically and terminates alias cycles', () => {
  const resolver = createVariableResolver(data);
  assert.equal(resolver.resolveColor('surface'), 'rgba(255, 255, 255, 1)');
  assert.equal(resolver.resolveValue('cycle-a'), null);
});

test('does not invent a color when a legacy alias record has no variable identity', () => {
  const resolver = createVariableResolver({
    variableCollections: [{
      id: 'legacy',
      modes: [{ id: 'light' }],
    }],
    variables: [{
      id: 'legacy-surface',
      collectionId: 'legacy',
      resolvedType: 'COLOR',
      values: [{
        modeId: 'light',
        value: { type: 'ALIAS', resolvedType: 'COLOR' },
      }],
    }],
  });

  assert.deepEqual(
    resolver.resolveValue('legacy-surface'),
    { type: 'ALIAS', resolvedType: 'COLOR' },
  );
  assert.equal(resolver.resolveColor('legacy-surface'), '');
});

test('preserves direct falsy values in compatibility manifests', () => {
  const resolver = createVariableResolver({
    variableCollections: [{
      id: 'legacy',
      modes: [{ id: 'fallback' }, { id: 'selected' }],
    }],
    variables: [
      {
        id: 'zero',
        collectionId: 'legacy',
        values: [
          { modeId: 'fallback', value: 1 },
          { modeId: 'selected', value: 0 },
        ],
      },
      {
        id: 'false',
        collectionId: 'legacy',
        values: [
          { modeId: 'fallback', value: true },
          { modeId: 'selected', value: false },
        ],
      },
      {
        id: 'empty',
        collectionId: 'legacy',
        values: [
          { modeId: 'fallback', value: 'fallback' },
          { modeId: 'selected', value: '' },
        ],
      },
    ],
  });
  const selectedMode = new Map([['legacy', 'selected']]);

  assert.equal(resolver.resolveValue('zero', selectedMode), 0);
  assert.equal(resolver.resolveValue('false', selectedMode), false);
  assert.equal(resolver.resolveValue('empty', selectedMode), '');
});

test('preserves collection mode values when top-level variable summaries omit them', () => {
  const resolver = createVariableResolver({
    variableCollections: [{
      id: 'language',
      modes: [{ id: 'english' }, { id: 'portuguese' }],
      variables: [{
        id: 'home-label',
        name: 'Tab Bar/Home',
        resolvedType: 'STRING',
        values: [
          { modeId: 'english', value: { stringValue: 'Home' } },
          { modeId: 'portuguese', value: { stringValue: 'Casa' } },
        ],
      }],
    }],
    variables: [{
      id: 'home-label',
      name: 'Tab Bar/Home',
      collectionId: 'language',
      resolvedType: 'STRING',
      sortPosition: 'summary-only',
    }],
  });

  assert.equal(resolver.resolveValue('home-label', new Map([['language', 'english']])).stringValue, 'Home');
  assert.equal(resolver.resolveValue('home-label', new Map([['language', 'portuguese']])).stringValue, 'Casa');
  assert.equal(resolver.getVariable('home-label').values.length, 2);
  assert.equal(resolver.getVariable('home-label').sortPosition, 'summary-only');
});

test('resolves remote variables through their asset-key collection reference without duplicating the collection', () => {
  const resolver = createVariableResolver({
    variableCollections: [{
      id: 'subscribed-local-id',
      key: 'published-collection-key',
      remote: true,
      modes: [{ id: 'remote-default' }],
    }],
    variables: [{
      id: 'subscribed-variable-id',
      collectionId: 'published-collection-key',
      remote: true,
      values: [{ modeId: 'remote-default', value: 34 }],
    }],
  });

  assert.equal(resolver.getCollection('published-collection-key')?.id, 'subscribed-local-id');
  assert.equal(resolver.resolveValue('subscribed-variable-id'), 34);
  assert.equal(resolver.getAllCollections().length, 1);
  assert.equal(resolver.getCollectionCount(), 1);
});

test('indexes variable ids, asset keys, publish ids, and provider aliases without inflating counts', () => {
  const variable = {
    id: 'subscribed-variable-id',
    key: 'published-variable-key',
    publishId: '4191:2527',
    identityAliases: ['catalog:simple:responsive:device-width'],
    collectionId: 'remote-set',
    resolvedType: 'FLOAT',
    values: [
      { modeId: 'remote-default', value: { numberValue: 1200 } },
      { modeId: 'remote-compact', value: { numberValue: 800 } },
    ],
  };
  const collection = {
    id: 'remote-set',
    key: 'published-set-key',
    publishId: '4191:2500',
    identityAliases: ['catalog:simple:responsive'],
    modes: [{ id: 'remote-default' }, { id: 'remote-compact' }],
    defaultModeId: 'remote-default',
  };
  const resolver = createVariableResolver({
    variableCollections: [collection],
    variables: [variable],
  });

  assert.deepEqual(variableIdentityKeys(variable), [
    'subscribed-variable-id',
    'published-variable-key',
    '4191:2527',
    'catalog:simple:responsive:device-width',
  ]);
  for (const identity of variableIdentityKeys(variable)) {
    assert.equal(resolver.getVariable(identity)?.id, variable.id);
    assert.deepEqual(resolver.resolveValue(identity), { numberValue: 1200 });
  }
  assert.equal(resolver.getVariableCount(), 1);
  assert.equal(resolver.getAllVariables().length, 1);
  assert.equal(createVariableIdentityMap([variable]).size, 4);
  assert.deepEqual(variableCollectionIdentityKeys(collection), [
    'remote-set',
    'published-set-key',
    '4191:2500',
    'catalog:simple:responsive',
  ]);
  for (const identity of variableCollectionIdentityKeys(collection)) {
    assert.equal(resolver.getCollection(identity)?.id, collection.id);
  }
  assert.deepEqual(
    resolver.resolveValue(variable.id, new Map([['catalog:simple:responsive', 'remote-compact']])),
    { numberValue: 800 },
  );
  assert.equal(createVariableCollectionIdentityMap([collection]).size, 4);
});

test('primary ids win over secondary aliases and ambiguous secondary aliases fail closed', () => {
  const primary = {
    id: '4191:2527',
    collectionId: 'set',
    values: [{ modeId: 'default', value: 68 }],
  };
  const remote = {
    id: 'remote-copy',
    publishId: '4191:2527',
    key: 'ambiguous-key',
    collectionId: 'set',
    values: [{ modeId: 'default', value: 1200 }],
  };
  const collision = {
    id: 'other-copy',
    key: 'ambiguous-key',
    collectionId: 'set',
    values: [{ modeId: 'default', value: 40 }],
  };
  const resolver = createVariableResolver({
    variableCollections: [
      { id: 'set', modes: [{ id: 'default' }] },
      { id: 'published-set-key', name: 'Primary set' },
      { id: 'remote-set', key: 'published-set-key', name: 'Remote set' },
      { id: 'ambiguous-a', key: 'ambiguous-set' },
      { id: 'ambiguous-b', key: 'ambiguous-set' },
    ],
    variables: [primary, remote, collision],
  });

  assert.equal(resolver.getVariable('4191:2527')?.id, primary.id);
  assert.equal(resolver.resolveValue('4191:2527'), 68);
  assert.equal(resolver.resolveValue('remote-copy'), 1200);
  assert.equal(resolver.getVariable('ambiguous-key'), null);
  assert.equal(resolver.getVariableCount(), 3);
  assert.equal(resolver.getCollection('published-set-key')?.name, 'Primary set');
  assert.equal(resolver.getCollection('ambiguous-set'), null);
  assert.equal(resolver.getCollectionCount(), 5);
});

test('exports the current official variable scope vocabulary plus the legacy radius alias', () => {
  for (const scope of [
    'ALL_SCOPES', 'TEXT_CONTENT', 'CORNER_RADIUS', 'WIDTH_HEIGHT', 'GAP',
    'ALL_FILLS', 'FRAME_FILL', 'SHAPE_FILL', 'TEXT_FILL', 'STROKE_COLOR',
    'EFFECT_COLOR', 'STROKE_FLOAT', 'EFFECT_FLOAT', 'OPACITY', 'FONT_FAMILY',
    'FONT_STYLE', 'FONT_WEIGHT', 'FONT_SIZE', 'LINE_HEIGHT', 'LETTER_SPACING',
    'PARAGRAPH_SPACING', 'PARAGRAPH_INDENT',
  ]) {
    assert.equal(VariableScopes[scope], scope);
  }
  assert.equal(VariableScopes.RADIUS, 'RADIUS');
});

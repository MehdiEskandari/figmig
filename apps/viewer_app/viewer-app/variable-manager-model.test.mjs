import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildVariableManagerRows,
  variableManagerGroups,
  variableManagerModeContextActionState,
  variableManagerNameInGroup,
  variableManagerSummary,
  variableManagerTableRows,
  variableManagerVisibleCollectionRows,
  variableManagerVariablesForGroup,
  variableManagerColorScopesAfterToggle,
  variableManagerScopeOptionsForType,
  variableManagerScopesAfterToggle,
  variableManagerValueForMode,
  variableManagerValueRecord,
} from './variable-manager-model.js';

test('mode context actions respect default, boundary, and writable collection state', () => {
  const collection = {
    id: 'local-variable-collection-1',
    defaultModeId: 'light',
    modes: [
      { id: 'light', name: 'Light' },
      { id: 'dark', name: 'Dark' },
      { id: 'contrast', name: 'Contrast' },
    ],
  };
  assert.deepEqual(variableManagerModeContextActionState(collection, 'light', true), {
    modeIndex: 0,
    canSetDefault: false,
    canMoveLeft: false,
    canMoveRight: true,
  });
  assert.deepEqual(variableManagerModeContextActionState(collection, 'dark', true), {
    modeIndex: 1,
    canSetDefault: true,
    canMoveLeft: true,
    canMoveRight: true,
  });
  assert.deepEqual(variableManagerModeContextActionState(collection, 'contrast', true), {
    modeIndex: 2,
    canSetDefault: true,
    canMoveLeft: true,
    canMoveRight: false,
  });
  assert.deepEqual(variableManagerModeContextActionState(collection, 'dark', false), {
    modeIndex: 1,
    canSetDefault: false,
    canMoveLeft: false,
    canMoveRight: false,
  });
  assert.deepEqual(variableManagerModeContextActionState(collection, 'missing', true), {
    modeIndex: -1,
    canSetDefault: false,
    canMoveLeft: false,
    canMoveRight: false,
  });
});

test('collection visibility preserves decoder order, filters remote libraries, and sorts stably on command', () => {
  const rows = buildVariableManagerRows([
    { id: 'z-local', name: 'Zulu 10', modes: [{ id: 'light' }] },
    { id: 'remote', name: 'Alpha library', remote: true, modes: [{ id: 'light' }] },
    { id: 'a-local', name: 'Zulu 2', modes: [{ id: 'light' }] },
  ], [
    { id: 'z', collectionId: 'z-local' },
    { id: 'r', collectionId: 'remote' },
    { id: 'a', collectionId: 'a-local' },
  ]);

  assert.deepEqual(variableManagerVisibleCollectionRows(rows, { scope: 'LOCAL' }).map((row) => row.id), [
    'z-local',
    'a-local',
  ]);
  assert.deepEqual(variableManagerVisibleCollectionRows(rows, { scope: 'ALL' }).map((row) => row.id), [
    'z-local',
    'remote',
    'a-local',
  ]);
  assert.deepEqual(variableManagerVisibleCollectionRows(rows, {
    scope: 'ALL',
    sortAscending: true,
  }).map((row) => row.id), [
    'remote',
    'a-local',
    'z-local',
  ]);
});

test('preserves provider ownership metadata for exact library filtering', () => {
  const [row] = buildVariableManagerRows([
    {
      id: 'catalog-colors',
      name: 'Colors',
      remote: true,
      catalogOnly: true,
      sourceLibraryKey: 'provider-library-key',
      modes: [{ id: 'default' }],
    },
  ], [{ id: 'accent', collectionId: 'catalog-colors' }]);

  assert.equal(row.remote, true);
  assert.equal(row.catalogOnly, true);
  assert.equal(row.sourceLibraryKey, 'provider-library-key');
});

test('hides decoder-only deleted and empty alias sets while retaining local empty collections', () => {
  const collections = [
    { id: 'tokens', name: 'Tokens', modes: [{ id: 'light' }], isPublishable: true },
    { id: 'alias-set', name: 'Tokens copy', modes: [{ id: 'light' }], isPublishable: false },
    { id: 'deleted', name: 'Deleted', modes: [{ id: 'light' }], isSoftDeleted: true },
    { id: 'local', name: 'Collection', modes: [] },
  ];
  const variables = [
    { id: 'surface', collectionId: 'tokens' },
    { id: 'old', collectionId: 'tokens', isSoftDeleted: true },
    { id: 'deleted-value', collectionId: 'deleted' },
    { id: 'orphan-alias', isPublishable: false },
  ];
  const rows = buildVariableManagerRows(collections, variables);

  assert.deepEqual(rows.map((row) => row.id), ['tokens', 'local']);
  assert.deepEqual(rows[0].variables.map((variable) => variable.id), ['surface']);
  assert.deepEqual(variableManagerSummary(rows), { collectionCount: 2, variableCount: 1 });
});

test('retains a non-publishable collection when it owns an active decoded variable', () => {
  const rows = buildVariableManagerRows(
    [{ id: 'private', name: 'Private', isPublishable: false, modes: [{ id: 'default' }] }],
    [{ id: 'private-token', collectionId: 'private', isPublishable: false }],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].variables[0].id, 'private-token');
});

test('retains a legacy empty local collection even when an old snapshot marked it non-publishable', () => {
  const rows = buildVariableManagerRows(
    [{
      id: 'local-variable-collection-legacy',
      name: 'Local tokens',
      isPublishable: false,
      modes: [],
    }],
    [],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Local tokens');
});

test('shows only publishable unassigned definitions', () => {
  const rows = buildVariableManagerRows([], [
    { id: 'visible-orphan', isPublishable: true },
    { id: 'hidden-orphan', isPublishable: false },
  ]);
  assert.deepEqual(rows.map((row) => row.id), ['unassigned']);
  assert.deepEqual(rows[0].variables.map((variable) => variable.id), ['visible-orphan']);
});

test('normalizes decoded mode scalars and aliases without falling back to another mode', () => {
  assert.deepEqual(variableManagerValueRecord({ value: { numberValue: 8 } }), {
    kind: 'number', value: 8, aliasId: '', color: '',
  });
  assert.equal(variableManagerValueRecord({ value: { boolValue: false } }).value, false);
  assert.equal(variableManagerValueRecord({ value: { stringValue: 'Casa' } }).value, 'Casa');
  assert.equal(variableManagerValueRecord({ value: { color: 'rgba(1, 2, 3, 1)' } }).kind, 'color');
  assert.equal(variableManagerValueRecord({ value: { aliasId: 'primitive-white' } }).aliasId, 'primitive-white');
  assert.equal(variableManagerValueRecord({ value: { type: 'variable_alias', id: 'primitive-black' } }).aliasId, 'primitive-black');
  assert.equal(variableManagerValueRecord({ value: { fontStyle: { stringValue: 'Semi Bold' } } }).value, 'Semi Bold');
});

test('selects only the requested mode value', () => {
  const variable = {
    values: [
      { modeId: 'light', value: { stringValue: 'Light' } },
      { modeId: 'dark', value: { stringValue: 'Dark' } },
    ],
  };
  assert.equal(variableManagerValueForMode(variable, 'dark')?.value?.stringValue, 'Dark');
  assert.equal(variableManagerValueForMode(variable, 'missing'), null);
  assert.equal(variableManagerValueForMode(variable, ''), null);
});

test('color scope toggles expand group ownership without confusing absent and explicit-empty scopes', () => {
  assert.deepEqual(variableManagerColorScopesAfterToggle([], 'FRAME_FILL', false, { implicitAll: true }), [
    'SHAPE_FILL',
    'TEXT_FILL',
    'STROKE_COLOR',
    'EFFECT_COLOR',
  ]);
  assert.deepEqual(variableManagerColorScopesAfterToggle([], 'FRAME_FILL', true), ['FRAME_FILL']);
  assert.deepEqual(variableManagerColorScopesAfterToggle(['ALL_FILLS', 'STROKE_COLOR'], 'SHAPE_FILL', false), [
    'FRAME_FILL',
    'TEXT_FILL',
    'STROKE_COLOR',
  ]);
  assert.deepEqual(variableManagerColorScopesAfterToggle(['FRAME_FILL'], 'ALL_FILLS', true), ['ALL_FILLS']);
  assert.deepEqual(variableManagerColorScopesAfterToggle(['FRAME_FILL'], 'ALL_SCOPES', true), ['ALL_SCOPES']);
  assert.deepEqual(variableManagerColorScopesAfterToggle(['ALL_SCOPES'], 'ALL_SCOPES', false), [
    'ALL_FILLS',
    'STROKE_COLOR',
    'EFFECT_COLOR',
  ]);
});

test('scope options follow the official COLOR, FLOAT, and STRING vocabularies only', () => {
  const numberScopes = [
    'ALL_SCOPES',
    'TEXT_CONTENT',
    'CORNER_RADIUS',
    'WIDTH_HEIGHT',
    'GAP',
    'OPACITY',
    'STROKE_FLOAT',
    'EFFECT_FLOAT',
    'FONT_WEIGHT',
    'FONT_SIZE',
    'LINE_HEIGHT',
    'LETTER_SPACING',
    'PARAGRAPH_SPACING',
    'PARAGRAPH_INDENT',
  ];
  assert.deepEqual(
    variableManagerScopeOptionsForType('FLOAT').map((option) => option.value),
    numberScopes,
  );
  assert.deepEqual(
    variableManagerScopeOptionsForType('NUMBER').map((option) => option.value),
    numberScopes,
  );
  assert.deepEqual(
    variableManagerScopeOptionsForType('STRING', ['TEXT_CONTENT']).map((option) => [
      option.value,
      option.checked,
    ]),
    [
      ['ALL_SCOPES', false],
      ['TEXT_CONTENT', true],
      ['FONT_FAMILY', false],
      ['FONT_STYLE', false],
    ],
  );
  assert.deepEqual(variableManagerScopeOptionsForType('BOOLEAN'), []);
  assert.deepEqual(variableManagerScopeOptionsForType('TIMING'), []);
});

test('non-color scope toggles preserve explicit-empty state and never emit another type vocabulary', () => {
  assert.deepEqual(
    variableManagerScopesAfterToggle([], 'FLOAT', 'WIDTH_HEIGHT', true),
    ['WIDTH_HEIGHT'],
  );
  assert.deepEqual(
    variableManagerScopesAfterToggle([], 'NUMBER', 'FONT_SIZE', true),
    ['FONT_SIZE'],
  );
  assert.deepEqual(
    variableManagerScopesAfterToggle(
      ['ALL_SCOPES'],
      'FLOAT',
      'WIDTH_HEIGHT',
      false,
    ),
    [
      'TEXT_CONTENT',
      'CORNER_RADIUS',
      'GAP',
      'OPACITY',
      'STROKE_FLOAT',
      'EFFECT_FLOAT',
      'FONT_WEIGHT',
      'FONT_SIZE',
      'LINE_HEIGHT',
      'LETTER_SPACING',
      'PARAGRAPH_SPACING',
      'PARAGRAPH_INDENT',
    ],
  );
  assert.deepEqual(
    variableManagerScopesAfterToggle([], 'STRING', 'ALL_SCOPES', false, {
      implicitAll: true,
    }),
    ['TEXT_CONTENT', 'FONT_FAMILY', 'FONT_STYLE'],
  );
  assert.deepEqual(
    variableManagerScopesAfterToggle([], 'STRING', 'FONT_STYLE', true),
    ['FONT_STYLE'],
  );
  assert.deepEqual(
    variableManagerScopesAfterToggle([], 'BOOLEAN', 'TEXT_CONTENT', true),
    [],
  );
});

test('builds recursive slash groups and filters descendants without flattening their names', () => {
  const variables = [
    { id: 'a', name: 'Colors/Surface/Text/Title' },
    { id: 'c', name: 'Spacing/Small' },
    { id: 'b', name: 'Colors/Surface/Fill' },
  ];
  assert.deepEqual(variableManagerGroups(variables), [
    { path: 'Colors', name: 'Colors', depth: 0, count: 2 },
    { path: 'Colors/Surface', name: 'Surface', depth: 1, count: 2 },
    { path: 'Colors/Surface/Text', name: 'Text', depth: 2, count: 1 },
    { path: 'Spacing', name: 'Spacing', depth: 0, count: 1 },
  ]);
  assert.deepEqual(variableManagerVariablesForGroup(variables, 'Colors/Surface').map((item) => item.id), ['a', 'b']);
  assert.equal(variableManagerNameInGroup(variables[0], 'Colors/Surface'), 'Text/Title');
  assert.equal(variableManagerNameInGroup(variables[1], 'Colors/Surface'), 'Spacing/Small');
});

test('All-groups table rows insert full-path separators without reordering filtered variables', () => {
  const variables = [
    { id: 'a', name: 'Buttons/Color/Background Color/Primary' },
    { id: 'b', name: 'Buttons/Color/Background Color/Secondary' },
    { id: 'c', name: 'Loose' },
    { id: 'd', name: 'Buttons/Color/Background Color/Hover' },
    { id: 'deleted', name: 'Buttons/Color/Border Color/Old', isSoftDeleted: true },
  ];
  const rows = variableManagerTableRows(variables);
  assert.deepEqual(rows.map((row) => row.kind === 'group' ? `group:${row.path}` : row.variable.id), [
    'group:Buttons/Color/Background Color',
    'a',
    'b',
    'c',
    'group:Buttons/Color/Background Color',
    'd',
  ]);
  assert.deepEqual(rows[0], {
    kind: 'group',
    path: 'Buttons/Color/Background Color',
    prefix: 'Buttons / Color',
    name: 'Background Color',
  });
  assert.deepEqual(variableManagerTableRows(variables, { showGroupHeaders: false }).map((row) => row.variable.id), [
    'a',
    'b',
    'c',
    'd',
  ]);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addVariableModeDefinition,
  cloneVariableDefinitionState,
  createVariableCollectionDefinition,
  createVariableDefinition,
  defaultVariableModeValueDefinition,
  deleteVariableCollectionDefinition,
  deleteVariableDefinition,
  deleteVariableModeDefinition,
  duplicateVariableDefinition,
  localVariableDefinitionState,
  mergePersistedLocalVariableDefinitionState,
  renameVariableCollectionDefinition,
  renameVariableDefinition,
  renameVariableModeDefinition,
  reorderVariableModeDefinition,
  setVariableDescriptionDefinition,
  setVariableCodeSyntaxDefinition,
  setVariableModeValueDefinition,
  setVariablePublishabilityDefinition,
  setVariableScopesDefinition,
  variableCollectionAvailableForBinding,
  variableDefinitionAvailableForBinding,
  variableDefinitionPersistenceState,
  variableDefinitionStateSignature,
} from './variable-lifecycle.js';

const baseState = {
  collections: [{
    id: 'mapped',
    name: 'Mapped',
    modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }],
  }],
  variables: [{
    id: 'existing',
    name: 'Variable',
    collectionId: 'mapped',
    resolvedType: 'FLOAT',
    values: [{ modeId: 'light', value: { numberValue: 8 } }],
  }],
};

test('new-binding availability excludes soft-deleted definitions and owning collections only', () => {
  const collections = [
    { id: 'active', name: 'Active' },
    { id: 'deleted', name: 'Deleted', isSoftDeleted: true },
  ];
  const collectionById = new Map(collections.map((collection) => [collection.id, collection]));

  assert.equal(variableCollectionAvailableForBinding(collections[0]), true);
  assert.equal(variableCollectionAvailableForBinding(collections[1]), false);
  assert.equal(variableCollectionAvailableForBinding(null), false);
  assert.equal(variableDefinitionAvailableForBinding({
    id: 'local-unpublished',
    collectionId: 'active',
    isPublishable: false,
  }, collectionById), true);
  assert.equal(variableDefinitionAvailableForBinding({
    id: 'soft-variable',
    collectionId: 'active',
    isSoftDeleted: true,
  }, collectionById), false);
  assert.equal(variableDefinitionAvailableForBinding({
    id: 'hidden-by-collection',
    collectionId: 'deleted',
  }, collectionById), false);
  assert.equal(variableDefinitionAvailableForBinding({
    id: 'remote-without-local-collection',
    collectionId: 'provider-only',
  }, collectionById), true);
  assert.equal(variableDefinitionAvailableForBinding(null, collectionById), false);
});

test('creates a collection with Figma’s required initial mode and default-mode owner', () => {
  const result = createVariableCollectionDefinition(baseState, {
    id: 'local-collection',
    modeId: 'local-mode-1',
  });
  assert.equal(result.reason, '');
  assert.deepEqual(result.collection, {
    id: 'local-collection',
    name: 'Collection',
    modes: [{ id: 'local-mode-1', name: 'Mode 1' }],
    defaultModeId: 'local-mode-1',
  });
  assert.deepEqual(result.state.variables, baseState.variables);
  assert.equal(baseState.collections.length, 1);
});

test('requires unique collection and initial-mode identities and names', () => {
  const collision = createVariableCollectionDefinition({
    collections: [{ id: 'one', name: 'Collection' }],
    variables: [],
  }, { id: 'two', modeId: 'two-mode' });
  assert.equal(collision.reason, 'duplicate-name');
  assert.equal(collision.collection, null);
  assert.equal(createVariableCollectionDefinition(baseState, { id: 'mapped', modeId: 'new-mode' }).reason, 'invalid-id');
  assert.equal(createVariableCollectionDefinition(baseState, { id: '', modeId: 'new-mode' }).reason, 'invalid-id');
  assert.equal(createVariableCollectionDefinition(baseState, { id: 'new', modeId: '' }).reason, 'invalid-mode-id');
  assert.equal(createVariableCollectionDefinition(baseState, { id: 'new', modeId: 'light' }).reason, 'invalid-mode-id');
});

test('local rename safety is immutable; blank and duplicate live semantics remain unclaimed', () => {
  const created = createVariableCollectionDefinition(baseState, { id: 'new-collection', modeId: 'new-mode' });
  const before = variableDefinitionStateSignature(created.state);
  const renamed = renameVariableCollectionDefinition(created.state, 'new-collection', 'Primitives');
  assert.equal(renamed.reason, '');
  assert.equal(renamed.collection.name, 'Primitives');
  assert.equal(variableDefinitionStateSignature(created.state), before);
  assert.equal(renameVariableCollectionDefinition(created.state, 'new-collection', 'Mapped').reason, 'duplicate-name');
  assert.equal(renameVariableCollectionDefinition(created.state, 'new-collection', ' ').reason, 'invalid-name');
});

test('clones collection and variable definitions at history and persistence boundaries', () => {
  const cloned = cloneVariableDefinitionState(baseState);
  cloned.collections[0].name = 'Changed';
  cloned.variables[0].values[0].value.numberValue = 16;
  assert.equal(baseState.collections[0].name, 'Mapped');
  assert.equal(baseState.variables[0].values[0].value.numberValue, 8);
});

test('persists evidence-bounded local collections and local variables in imported collections', () => {
  const state = {
    collections: [
      ...baseState.collections,
      { id: 'local-variable-collection-1', name: 'Local tokens', modes: [] },
    ],
    variables: [
      ...baseState.variables,
      { id: 'local-variable-1', collectionId: 'local-variable-collection-1', resolvedType: 'COLOR' },
      { id: 'local-variable-imported-owner', collectionId: 'mapped', resolvedType: 'COLOR' },
    ],
  };
  assert.deepEqual(localVariableDefinitionState(state), {
    collections: [{ id: 'local-variable-collection-1', name: 'Local tokens', modes: [] }],
    variables: [
      { id: 'local-variable-1', collectionId: 'local-variable-collection-1', resolvedType: 'COLOR' },
      { id: 'local-variable-imported-owner', collectionId: 'mapped', resolvedType: 'COLOR' },
    ],
  });
});

test('legacy local publishability markers cannot hide an empty persisted collection', () => {
  assert.deepEqual(localVariableDefinitionState({
    collections: [{
      id: 'local-variable-collection-legacy',
      name: 'Local tokens',
      isPublishable: false,
      modes: [],
    }],
    variables: [],
  }).collections, [{
    id: 'local-variable-collection-legacy',
    name: 'Local tokens',
    modes: [],
  }]);
});

test('reload merges local definitions without replacing fresh imported modes or values', () => {
  const staleFullSnapshot = {
    collections: [
      { id: 'mapped', name: 'Stale mapped', modes: [{ id: 'old', name: 'Old' }] },
      { id: 'local-variable-collection-1', name: 'Local tokens', modes: [] },
    ],
    variables: [
      { id: 'existing', name: 'Stale', collectionId: 'mapped', values: [] },
      { id: 'local-variable-1', collectionId: 'local-variable-collection-1', resolvedType: 'STRING' },
      { id: 'local-variable-imported-owner', collectionId: 'mapped', resolvedType: 'COLOR' },
    ],
  };
  const merged = mergePersistedLocalVariableDefinitionState(baseState, staleFullSnapshot);
  assert.deepEqual(merged.collections[0], baseState.collections[0]);
  assert.deepEqual(merged.variables[0], baseState.variables[0]);
  assert.equal(merged.collections[1].name, 'Local tokens');
  assert.equal(merged.variables[1].id, 'local-variable-1');
  assert.equal(merged.variables[2].id, 'local-variable-imported-owner');
});

test('signature-gated persistence restores imported edits only onto their exact baseline', () => {
  const current = {
    collections: [
      { ...baseState.collections[0], name: 'Mapped edited' },
      { id: 'local-variable-collection-1', name: 'Local', modes: [] },
    ],
    variables: [
      { ...baseState.variables[0], name: 'Variable edited', values: [{ modeId: 'light', value: { numberValue: 10 } }] },
      { id: 'local-variable-1', name: 'Local variable', collectionId: 'local-variable-collection-1', resolvedType: 'STRING', values: [] },
    ],
  };
  const persisted = variableDefinitionPersistenceState(baseState, current);
  assert.equal(persisted.version, 2);
  assert.equal(persisted.collectionOverrides[0].name, 'Mapped edited');
  assert.equal(persisted.variableOverrides[0].name, 'Variable edited');
  assert.equal(persisted.localState.collections[0].id, 'local-variable-collection-1');
  assert.deepEqual(mergePersistedLocalVariableDefinitionState(baseState, persisted), current);

  const freshImported = {
    collections: [{ ...baseState.collections[0], name: 'Fresh manifest name' }],
    variables: [{ ...baseState.variables[0], name: 'Fresh manifest variable' }],
  };
  const staleMerge = mergePersistedLocalVariableDefinitionState(freshImported, persisted);
  assert.equal(staleMerge.collections[0].name, 'Fresh manifest name');
  assert.equal(staleMerge.variables[0].name, 'Fresh manifest variable');
  assert.equal(staleMerge.collections[1].id, 'local-variable-collection-1');
  assert.equal(staleMerge.variables[1].id, 'local-variable-1');
});

test('signature-gated persistence carries imported deletions without deleting fresh baselines', () => {
  const persisted = variableDefinitionPersistenceState(baseState, { collections: [], variables: [] });
  assert.deepEqual(persisted.deletedImportedCollectionIds, ['mapped']);
  assert.deepEqual(persisted.deletedImportedVariableIds, ['existing']);
  assert.deepEqual(mergePersistedLocalVariableDefinitionState(baseState, persisted), { collections: [], variables: [] });

  const freshImported = {
    collections: [{ ...baseState.collections[0], description: 'new revision' }],
    variables: baseState.variables,
  };
  assert.deepEqual(mergePersistedLocalVariableDefinitionState(freshImported, persisted), freshImported);
});

test('deletes one collection and its owned variables without mutating sibling definitions', () => {
  const state = {
    collections: [
      ...baseState.collections,
      { id: 'local-variable-collection-1', name: 'Local tokens', modes: [] },
    ],
    variables: [
      ...baseState.variables,
      { id: 'local-variable-1', collectionId: 'local-variable-collection-1', resolvedType: 'COLOR' },
    ],
  };
  const result = deleteVariableCollectionDefinition(state, 'local-variable-collection-1');
  assert.equal(result.reason, '');
  assert.equal(result.collection.name, 'Local tokens');
  assert.equal(result.variables[0].id, 'local-variable-1');
  assert.deepEqual(result.state, baseState);
  assert.equal(state.collections.length, 2);
  assert.equal(deleteVariableCollectionDefinition(state, 'missing').reason, 'missing-collection');
});

test('adds a caller-named mode and clones every owned first-column value', () => {
  const before = variableDefinitionStateSignature(baseState);
  const result = addVariableModeDefinition(baseState, 'mapped', {
    id: 'local-variable-mode-high-contrast',
    name: 'High contrast',
  });
  assert.equal(result.reason, '');
  assert.deepEqual(result.mode, { id: 'local-variable-mode-high-contrast', name: 'High contrast' });
  assert.deepEqual(result.collection.modes.map((mode) => mode.name), ['Light', 'Dark', 'High contrast']);
  assert.deepEqual(result.state.variables[0].values, [
    { modeId: 'light', value: { numberValue: 8 } },
    { modeId: 'local-variable-mode-high-contrast', value: { numberValue: 8 } },
  ]);
  assert.equal(variableDefinitionStateSignature(baseState), before);
});

test('duplicates from an explicit mode while requiring IDs and committed unique names', () => {
  const state = {
    collections: baseState.collections,
    variables: [{
      ...baseState.variables[0],
      values: [
        ...baseState.variables[0].values,
        { modeId: 'dark', value: { numberValue: 12 } },
      ],
    }],
  };
  const duplicate = addVariableModeDefinition(state, 'mapped', {
    id: 'local-variable-mode-dark-copy',
    name: 'Dark copy',
    sourceModeId: 'dark',
  });
  assert.equal(duplicate.state.variables[0].values[2].value.numberValue, 12);
  assert.equal(addVariableModeDefinition(state, 'mapped', { id: '', name: 'Copy' }).reason, 'invalid-id');
  assert.equal(addVariableModeDefinition(state, 'mapped', { id: 'copy', name: '' }).reason, 'invalid-name');
  assert.equal(addVariableModeDefinition(state, 'mapped', { id: 'copy', name: 'dark' }).reason, 'duplicate-name');
  assert.equal(addVariableModeDefinition(state, 'mapped', {
    id: 'copy', name: 'Copy', sourceModeId: 'missing',
  }).reason, 'missing-source-mode');
});

test('renames one mode immutably and rejects blank or duplicate names', () => {
  const renamed = renameVariableModeDefinition(baseState, 'mapped', 'dark', 'Dim');
  assert.equal(renamed.reason, '');
  assert.equal(renamed.mode.name, 'Dim');
  assert.equal(renamed.collection.modes[0].name, 'Light');
  assert.equal(baseState.collections[0].modes[1].name, 'Dark');
  assert.equal(renameVariableModeDefinition(baseState, 'mapped', 'dark', 'light').reason, 'duplicate-name');
  assert.equal(renameVariableModeDefinition(baseState, 'mapped', 'dark', ' ').reason, 'invalid-name');
  assert.equal(renameVariableModeDefinition(baseState, 'mapped', 'missing', 'Name').reason, 'missing-mode');
});

test('reorders modes and owned values while promoting the left-most mode to default', () => {
  const state = {
    collections: [{
      id: 'mapped',
      name: 'Mapped',
      defaultModeId: 'light',
      modes: [
        { id: 'light', name: 'Light' },
        { id: 'dark', name: 'Dark' },
        { id: 'contrast', name: 'Contrast' },
      ],
    }],
    variables: [{
      id: 'existing',
      collectionId: 'mapped',
      resolvedType: 'FLOAT',
      values: [
        { modeId: 'contrast', value: { numberValue: 20 } },
        { modeId: 'orphan', value: { numberValue: 99 } },
        { modeId: 'light', value: { numberValue: 8 } },
        { modeId: 'dark', value: { numberValue: 12 } },
      ],
    }],
  };
  const before = variableDefinitionStateSignature(state);
  const result = reorderVariableModeDefinition(state, 'mapped', 'contrast', 0);
  assert.equal(result.reason, '');
  assert.deepEqual(result.collection.modes.map((mode) => mode.id), ['contrast', 'light', 'dark']);
  assert.equal(result.collection.defaultModeId, 'contrast');
  assert.deepEqual(result.state.variables[0].values.map((entry) => entry.modeId), [
    'contrast',
    'light',
    'dark',
    'orphan',
  ]);
  const movedDefaultRight = reorderVariableModeDefinition(state, 'mapped', 'light', 1);
  assert.deepEqual(movedDefaultRight.collection.modes.map((mode) => mode.id), ['dark', 'light', 'contrast']);
  assert.equal(movedDefaultRight.collection.defaultModeId, 'dark');
  const movedLeft = reorderVariableModeDefinition(state, 'mapped', 'dark', 0);
  assert.deepEqual(movedLeft.collection.modes.map((mode) => mode.id), ['dark', 'light', 'contrast']);
  assert.equal(movedLeft.collection.defaultModeId, 'dark');
  const movedRight = reorderVariableModeDefinition(state, 'mapped', 'dark', 2);
  assert.deepEqual(movedRight.collection.modes.map((mode) => mode.id), ['light', 'contrast', 'dark']);
  assert.equal(movedRight.collection.defaultModeId, 'light');
  const leftBoundary = reorderVariableModeDefinition(state, 'mapped', 'light', -1);
  assert.equal(variableDefinitionStateSignature(leftBoundary.state), before);
  const rightBoundary = reorderVariableModeDefinition(state, 'mapped', 'contrast', 3);
  assert.equal(variableDefinitionStateSignature(rightBoundary.state), before);
  assert.equal(variableDefinitionStateSignature(state), before);
  assert.equal(reorderVariableModeDefinition(state, 'mapped', 'missing', 0).reason, 'missing-mode');
  assert.equal(reorderVariableModeDefinition(state, 'mapped', 'dark', Number.NaN).reason, 'invalid-target-index');
});

test('deletes a mode and every owned value while preserving unrelated collections', () => {
  const state = {
    collections: [
      ...baseState.collections,
      { id: 'other', name: 'Other', modes: [{ id: 'other-mode', name: 'Value' }] },
    ],
    variables: [
      {
        ...baseState.variables[0],
        values: [
          ...baseState.variables[0].values,
          { modeId: 'dark', value: { numberValue: 12 } },
        ],
      },
      { id: 'other-variable', collectionId: 'other', values: [{ modeId: 'other-mode', value: { numberValue: 3 } }] },
    ],
  };
  const result = deleteVariableModeDefinition(state, 'mapped', 'dark');
  assert.equal(result.reason, '');
  assert.equal(result.mode.name, 'Dark');
  assert.deepEqual(result.collection.modes.map((mode) => mode.id), ['light']);
  assert.deepEqual(result.state.variables[0].values.map((entry) => entry.modeId), ['light']);
  assert.deepEqual(result.state.collections[1], state.collections[1]);
  assert.deepEqual(result.state.variables[1], state.variables[1]);
  assert.equal(deleteVariableModeDefinition(state, 'mapped', 'missing').reason, 'missing-mode');
  assert.equal(deleteVariableModeDefinition({
    collections: [{ id: 'only', name: 'Only', modes: [{ id: 'one', name: 'Mode 1' }] }],
    variables: [],
  }, 'only', 'one').reason, 'last-mode');
});

test('creates an explicitly named variable and fills every missing mode with the Figma type default', () => {
  const result = createVariableDefinition(baseState, 'mapped', {
    id: 'local-variable-spacing',
    name: 'Spacing/Large',
    resolvedType: 'FLOAT',
    description: 'Large spacing',
    scopes: ['GAP', 'WIDTH_HEIGHT'],
    isPublishable: true,
    values: [{ modeId: 'light', value: { numberValue: 24 } }],
  });
  assert.equal(result.reason, '');
  assert.deepEqual(result.variable, {
    id: 'local-variable-spacing',
    name: 'Spacing/Large',
    collectionId: 'mapped',
    resolvedType: 'FLOAT',
    description: 'Large spacing',
    scopes: ['GAP', 'WIDTH_HEIGHT'],
    isPublishable: true,
    values: [
      { modeId: 'light', value: { numberValue: 24 } },
      { modeId: 'dark', value: { numberValue: 0 } },
    ],
  });
  assert.equal(baseState.variables.length, 1);
  assert.equal(createVariableDefinition(baseState, 'mapped', { id: '', name: 'Name', resolvedType: 'FLOAT' }).reason, 'invalid-id');
  assert.equal(createVariableDefinition(baseState, 'mapped', { id: 'new', name: '', resolvedType: 'FLOAT' }).reason, 'invalid-name');
  assert.equal(createVariableDefinition(baseState, 'mapped', { id: 'new', name: 'Name', resolvedType: '' }).reason, 'invalid-type');
  assert.equal(createVariableDefinition(baseState, 'mapped', {
    id: 'new', name: 'Name', resolvedType: 'FLOAT', values: [{ modeId: 'missing', value: 1 }],
  }).reason, 'invalid-mode-value');
  assert.equal(createVariableDefinition(baseState, 'mapped', {
    id: 'new', name: 'Bad.Name', resolvedType: 'FLOAT',
  }).reason, 'invalid-name-characters');
  assert.deepEqual(defaultVariableModeValueDefinition('COLOR'), { color: 'rgba(0, 0, 0, 1)' });
  assert.deepEqual(defaultVariableModeValueDefinition('BOOLEAN'), { boolValue: false });
  assert.deepEqual(defaultVariableModeValueDefinition('NUMBER'), { numberValue: 0 });
  assert.deepEqual(defaultVariableModeValueDefinition('STRING'), { stringValue: '' });
});

test('duplicates metadata and existing values while completing any missing collection mode', () => {
  const source = {
    ...baseState,
    variables: [
      {
        ...baseState.variables[0],
        description: 'Original',
        scopes: ['GAP'],
        values: [{ modeId: 'light', value: { type: 'VARIABLE_ALIAS', id: 'primitive-8' } }],
      },
      {
        id: 'primitive-8',
        name: 'Primitive 8',
        collectionId: 'mapped',
        resolvedType: 'FLOAT',
        values: [{ modeId: 'light', value: { numberValue: 8 } }],
      },
    ],
  };
  const result = duplicateVariableDefinition(source, 'existing', {
    id: 'local-variable-copy',
    name: 'Variable copy',
  });
  assert.equal(result.reason, '');
  assert.equal(result.source.id, 'existing');
  assert.equal(result.variable.id, 'local-variable-copy');
  assert.equal(result.variable.name, 'Variable copy');
  assert.deepEqual(result.variable.values, [
    ...source.variables[0].values,
    { modeId: 'dark', value: { numberValue: 0 } },
  ]);
  result.variable.values[0].value.id = 'changed';
  assert.equal(source.variables[0].values[0].value.id, 'primitive-8');
  assert.equal(duplicateVariableDefinition(source, 'missing', { id: 'x', name: 'Copy' }).reason, 'missing-variable');
});

test('renames and updates variable editor metadata without touching values', () => {
  const renamed = renameVariableDefinition(baseState, 'existing', 'Spacing/Base');
  assert.equal(renamed.reason, '');
  assert.equal(renamed.variable.name, 'Spacing/Base');
  assert.deepEqual(renamed.variable.values, baseState.variables[0].values);
  assert.equal(renameVariableDefinition({
    ...baseState,
    variables: [...baseState.variables, { id: 'other', name: 'Taken', collectionId: 'mapped' }],
  }, 'existing', 'taken').reason, 'duplicate-name');

  const described = setVariableDescriptionDefinition(baseState, 'existing', 'Used for spacing');
  assert.equal(described.variable.description, 'Used for spacing');
  const scoped = setVariableScopesDefinition(described.state, 'existing', ['all_fills', 'EFFECT_COLOR', 'all_fills']);
  assert.deepEqual(scoped.variable.scopes, ['ALL_FILLS', 'EFFECT_COLOR']);
  const hidden = setVariablePublishabilityDefinition(scoped.state, 'existing', false);
  assert.equal(hidden.variable.isPublishable, false);
  assert.deepEqual(hidden.variable.values, baseState.variables[0].values);
});

test('sets one mode value exactly and supports aliases without changing sibling modes', () => {
  const aliasState = {
    ...baseState,
    variables: [
      ...baseState.variables,
      {
        id: 'primitive-12',
        name: 'Primitive 12',
        collectionId: 'mapped',
        resolvedType: 'FLOAT',
        values: [{ modeId: 'light', value: { numberValue: 12 } }],
      },
    ],
  };
  const first = setVariableModeValueDefinition(aliasState, 'existing', 'dark', {
    type: 'VARIABLE_ALIAS',
    id: 'primitive-12',
  });
  assert.equal(first.reason, '');
  assert.deepEqual(first.variable.values, [
    { modeId: 'light', value: { numberValue: 8 } },
    { modeId: 'dark', value: { type: 'VARIABLE_ALIAS', id: 'primitive-12' } },
  ]);
  const replaced = setVariableModeValueDefinition(first.state, 'existing', 'light', { numberValue: 10 });
  assert.deepEqual(replaced.variable.values, [
    { modeId: 'light', value: { numberValue: 10 } },
    { modeId: 'dark', value: { type: 'VARIABLE_ALIAS', id: 'primitive-12' } },
  ]);
  assert.equal(setVariableModeValueDefinition(baseState, 'existing', 'missing', 1).reason, 'missing-mode');
});

test('retargeting and resetting an imported alias preserves its decoded carrier and exact baseline', () => {
  const imported = {
    collections: [
      {
        id: 'semantic',
        modes: [{ id: 'light' }, { id: 'dark' }],
      },
      {
        id: 'primitive',
        modes: [{ id: 'value' }],
      },
    ],
    variables: [
      {
        id: 'surface',
        collectionId: 'semantic',
        resolvedType: 'COLOR',
        values: [
          {
            modeId: 'light',
            value: {
              type: 'ALIAS',
              resolvedType: 'COLOR',
              aliasId: 'gray-light',
            },
          },
          {
            modeId: 'dark',
            value: {
              type: 'ALIAS',
              resolvedType: 'COLOR',
              aliasId: 'gray-dark',
            },
          },
        ],
      },
      {
        id: 'gray-light',
        collectionId: 'primitive',
        resolvedType: 'COLOR',
        values: [{ modeId: 'value', value: { color: 'rgba(209, 211, 217, 1)' } }],
      },
      {
        id: 'gray-dark',
        collectionId: 'primitive',
        resolvedType: 'COLOR',
        values: [{ modeId: 'value', value: { color: 'rgba(73, 72, 75, 1)' } }],
      },
    ],
  };
  const edited = setVariableModeValueDefinition(
    imported,
    'surface',
    'dark',
    { type: 'VARIABLE_ALIAS', id: 'gray-light' },
  );
  assert.equal(edited.reason, '');
  assert.deepEqual(edited.value.value, {
    type: 'ALIAS',
    resolvedType: 'COLOR',
    aliasId: 'gray-light',
  });
  assert.equal(edited.variable.values[0].value.aliasId, 'gray-light');

  const reset = setVariableModeValueDefinition(
    edited.state,
    'surface',
    'dark',
    { type: 'VARIABLE_ALIAS', id: 'gray-dark' },
  );
  assert.deepEqual(reset.value.value, imported.variables[0].values[1].value);
  assert.equal(
    variableDefinitionStateSignature(reset.state),
    variableDefinitionStateSignature(imported),
  );
  assert.deepEqual(
    variableDefinitionPersistenceState(imported, reset.state).variableOverrides,
    [],
  );
});

test('rejects missing, self, mismatched, and circular aliases at the shared value boundary', () => {
  const state = {
    collections: [
      ...baseState.collections,
      {
        id: 'deleted-collection',
        name: 'Deleted',
        isSoftDeleted: true,
        modes: [{ id: 'light', name: 'Light' }],
      },
    ],
    variables: [
      ...baseState.variables,
      { id: 'color', name: 'Color', collectionId: 'mapped', resolvedType: 'COLOR', values: [] },
      { id: 'b', name: 'B', collectionId: 'mapped', resolvedType: 'FLOAT', values: [] },
      { id: 'c', name: 'C', collectionId: 'mapped', resolvedType: 'FLOAT', values: [{ modeId: 'light', value: { aliasId: 'existing' } }] },
      { id: 'deleted-variable', name: 'Deleted variable', collectionId: 'mapped', resolvedType: 'FLOAT', isSoftDeleted: true, values: [] },
      { id: 'hidden-by-collection', name: 'Hidden by collection', collectionId: 'deleted-collection', resolvedType: 'FLOAT', values: [] },
    ],
  };
  assert.equal(setVariableModeValueDefinition(state, 'existing', 'light', { aliasId: 'missing' }).reason, 'missing-alias');
  assert.equal(setVariableModeValueDefinition(state, 'existing', 'light', { aliasId: 'deleted-variable' }).reason, 'missing-alias');
  assert.equal(setVariableModeValueDefinition(state, 'existing', 'light', { aliasId: 'hidden-by-collection' }).reason, 'missing-alias');
  assert.equal(setVariableModeValueDefinition(state, 'existing', 'light', { aliasId: 'existing' }).reason, 'alias-self');
  assert.equal(setVariableModeValueDefinition(state, 'existing', 'light', { aliasId: 'color' }).reason, 'alias-type-mismatch');
  const bToC = setVariableModeValueDefinition(state, 'b', 'light', { aliasId: 'c' });
  assert.equal(bToC.reason, '');
  assert.equal(setVariableModeValueDefinition(bToC.state, 'existing', 'light', { aliasId: 'b' }).reason, 'alias-cycle');
  assert.equal(setVariableModeValueDefinition(state, 'existing', 'light', { stringValue: 'wrong' }).reason, 'invalid-value-type');
});

test('code syntax stores only the three Figma platforms and removes empty definitions', () => {
  const web = setVariableCodeSyntaxDefinition(baseState, 'existing', 'web', '--spacing-base');
  assert.deepEqual(web.variable.codeSyntax, { WEB: '--spacing-base' });
  const android = setVariableCodeSyntaxDefinition(web.state, 'existing', 'ANDROID', 'spacingBase');
  const ios = setVariableCodeSyntaxDefinition(android.state, 'existing', 'ios', 'spacingBase');
  assert.deepEqual(ios.variable.codeSyntax, {
    WEB: '--spacing-base',
    ANDROID: 'spacingBase',
    iOS: 'spacingBase',
  });
  assert.equal(setVariableCodeSyntaxDefinition(ios.state, 'existing', 'desktop', 'x').reason, 'invalid-platform');
  const cleared = setVariableCodeSyntaxDefinition(ios.state, 'existing', 'WEB', '');
  assert.deepEqual(cleared.variable.codeSyntax, { ANDROID: 'spacingBase', iOS: 'spacingBase' });
});

test('deletes one variable without mutating collection modes or siblings', () => {
  const state = {
    ...baseState,
    variables: [...baseState.variables, { id: 'other', name: 'Other', collectionId: 'mapped', values: [] }],
  };
  const result = deleteVariableDefinition(state, 'existing');
  assert.equal(result.reason, '');
  assert.equal(result.variable.id, 'existing');
  assert.deepEqual(result.state.collections, baseState.collections);
  assert.deepEqual(result.state.variables, [state.variables[1]]);
  assert.equal(deleteVariableDefinition(state, 'missing').reason, 'missing-variable');
});

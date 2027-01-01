import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BUILTIN_VARIABLE_LIBRARY_CATALOGS,
  VARIABLE_LIBRARY_KEYS,
  mergeVariableLibraryCatalogs,
} from './variable-library-catalogs.js';
import { createVariableResolver } from '../data/variable-resolver.js';

test('built-in provider catalogs reproduce audited number/color values and listed string paths', () => {
  const byKey = new Map(BUILTIN_VARIABLE_LIBRARY_CATALOGS.map((catalog) => [catalog.library.key, catalog]));
  const ios = byKey.get(VARIABLE_LIBRARY_KEYS.ios27);
  const material = byKey.get(VARIABLE_LIBRARY_KEYS.material3);
  const simple = byKey.get(VARIABLE_LIBRARY_KEYS.simple);

  assert.equal(ios.variables.length, 104);
  assert.deepEqual(ios.collections.map((collection) => collection.name), ['Dimensions', 'Kit', 'Colors', 'Icons']);
  assert.equal(ios.variables.filter((variable) => variable.resolvedType === 'FLOAT').length, 39);
  assert.equal(ios.variables.filter((variable) => variable.resolvedType === 'COLOR').length, 63);
  assert.deepEqual(
    ios.variables.filter((variable) => variable.resolvedType === 'STRING').map((variable) => [
      ios.collections.find((collection) => collection.id === variable.collectionId)?.name,
      variable.name,
      variable.catalogValueStatus,
      variable.values,
    ]),
    [
      ['Colors', 'Mode', 'unobserved', []],
      ['Icons', 'Mode', 'unobserved', []],
    ],
  );
  assert.equal(ios.variables.find((variable) => variable.name === 'Home Indicator/Portrait Width')?.values[0].value.numberValue, 144);
  assert.equal(ios.variables.find((variable) => variable.name === 'Liquid Glass/Frost - Regular')?.values[0].value.numberValue, 6);
  assert.equal(ios.variables.find((variable) => variable.name === 'Fills/Secondary')?.values[0].value.color, 'rgba(120, 120, 128, 0.16)');
  assert.equal(material.variables.length, 49);
  assert.deepEqual(material.collections.map((collection) => collection.name), ['Schemes']);
  assert.equal(material.variables.find((variable) => variable.name === 'Primary')?.values[0].value.color, 'rgba(103, 80, 164, 1)');
  assert.equal(simple.variables.length, 47);
  assert.deepEqual(simple.collections.map((collection) => collection.name), [
    'Responsive', 'Size', 'Text/Default', 'Text/Neutral', 'Text/Brand', 'Text/Positive',
    'Text/Warning', 'Text/Danger', 'Text/Disabled', 'Text/Utilities',
    'Typography',
  ]);
  assert.equal(simple.variables.find((variable) => variable.name === 'Blur/100')?.values[0].value.numberValue, 4);
  assert.equal(simple.variables.find((variable) => variable.collectionId === 'catalog:simple:text-utilities' && variable.name === 'Text On Measurement')?.values[0].value.color, 'rgba(138, 34, 111, 1)');
  assert.deepEqual(
    simple.variables.filter((variable) => variable.resolvedType === 'STRING').map((variable) => [
      simple.collections.find((collection) => collection.id === variable.collectionId)?.name,
      variable.name,
      variable.catalogValueStatus,
      variable.values,
    ]),
    [
      ['Responsive', 'Device', 'unobserved', []],
      ['Typography', 'Body', 'unobserved', []],
      ['Typography', 'Font Style Italic', 'unobserved', []],
    ],
  );
  assert.ok([...ios.variables, ...material.variables, ...simple.variables].every((variable) => variable.remote === true && variable.sourceLibraryKey));
  assert.ok([...ios.variables, ...simple.variables]
    .filter((variable) => variable.resolvedType === 'FLOAT')
    .every((variable) => variable.scopes?.includes('WIDTH_HEIGHT')));
  assert.ok(simple.variables
    .filter((variable) => variable.resolvedType === 'COLOR')
    .every((variable) => variable.scopes?.includes('TEXT_FILL')));
});

test('catalog merge adds provider variables without replacing archive-owned definitions', () => {
  const result = mergeVariableLibraryCatalogs({
    variableCollections: [{ id: 'local-set', name: 'Local', modes: [{ id: 'local-mode', name: 'Default' }] }],
    variables: [{ id: 'local-variable', name: 'Spacing', collectionId: 'local-set', resolvedType: 'FLOAT' }],
    variableLibraries: [{ key: 'archive-library', importedOnly: true }],
  });

  assert.deepEqual(result.variableCollections, [{ id: 'local-set', name: 'Local', modes: [{ id: 'local-mode', name: 'Default' }] }]);
  assert.deepEqual(result.variables, [{ id: 'local-variable', name: 'Spacing', collectionId: 'local-set', resolvedType: 'FLOAT' }]);
  assert.equal(result.variableLibraryCatalogVariables.filter((variable) => variable.sourceLibraryKey === VARIABLE_LIBRARY_KEYS.ios27).length, 104);
  assert.equal(result.variableLibraryCatalogVariables.filter((variable) => variable.sourceLibraryKey === VARIABLE_LIBRARY_KEYS.material3).length, 49);
  assert.equal(result.variableLibraryCatalogVariables.filter((variable) => variable.sourceLibraryKey === VARIABLE_LIBRARY_KEYS.simple).length, 47);
  assert.ok(result.variableLibraryCatalogVariables.every((variable) => variable.catalogOnly === true && variable.remote === true));
  assert.equal(
    result.variableLibraryCatalogCollections.find((collection) => collection.id === 'catalog:ios27:colors')?.sourceLibraryName,
    'iOS and iPadOS 27',
  );
  assert.equal(result.variableLibraries.find((library) => library.key === VARIABLE_LIBRARY_KEYS.material3)?.catalogStatus, 'complete-for-types');
  assert.equal(result.variableLibraries.find((library) => library.key === VARIABLE_LIBRARY_KEYS.material3)?.importedOnly, false);
  assert.equal(result.variableLibraries.find((library) => library.key === 'archive-library')?.importedOnly, true);
});

test('manifest catalog replaces the built-in snapshot for the same library key', () => {
  const collectionId = 'provider:ios:exact-set';
  const result = mergeVariableLibraryCatalogs({
    variableLibraryCatalogs: [{
      schemaVersion: 1,
      provider: { id: 'exact-api', kind: 'api' },
      library: {
        key: VARIABLE_LIBRARY_KEYS.ios27,
        name: 'iOS and iPadOS 27',
        catalogStatus: 'complete',
        completeVariableTypes: ['FLOAT', 'COLOR'],
      },
      collections: [{ id: collectionId, key: 'published-set-key', name: 'Exact', modes: [{ id: 'exact-mode', name: 'Default' }] }],
      variables: [{ id: 'provider:ios:exact-variable', key: 'published-variable-key', name: 'Exact/Width', collectionId, resolvedType: 'FLOAT', values: [{ modeId: 'exact-mode', value: { numberValue: 88 } }] }],
    }],
  });

  const iosVariables = result.variableLibraryCatalogVariables.filter((variable) => variable.sourceLibraryKey === VARIABLE_LIBRARY_KEYS.ios27 || variable.id.startsWith('catalog:ios27:'));
  assert.deepEqual(iosVariables.map((variable) => variable.id), ['provider:ios:exact-variable']);
  assert.equal(result.variableLibraryCatalogVariables.find((variable) => variable.id === 'provider:ios:exact-variable')?.key, 'published-variable-key');
  assert.equal(result.variableLibraryCatalogVariables.find((variable) => variable.id === 'provider:ios:exact-variable')?.catalogOnly, true);
  assert.equal(result.variableLibraryCatalogCollections.find((collection) => collection.id === collectionId)?.key, 'published-set-key');
  assert.equal(result.variableLibraries.find((library) => library.key === VARIABLE_LIBRARY_KEYS.ios27)?.catalogProvider.id, 'exact-api');
});

test('exact catalog replacement preserves stable bindings while exposing published identities', () => {
  const stableId = 'catalog:simple:responsive:device-width';
  const result = mergeVariableLibraryCatalogs({
    variableLibraryCatalogs: [{
      schemaVersion: 1,
      provider: { id: 'exact-api', kind: 'api', identity: 'published-id' },
      library: {
        key: VARIABLE_LIBRARY_KEYS.simple,
        name: 'Simple Design System',
        catalogStatus: 'complete-for-types',
        completeVariableTypes: ['FLOAT'],
        observedScopes: ['WIDTH_HEIGHT'],
      },
      collections: [{
        id: 'published-responsive-id',
        key: 'published-responsive-key',
        name: 'Responsive',
        modes: [{ id: 'published-mode', name: 'Default' }],
        defaultModeId: 'published-mode',
      }],
      variables: [{
        id: 'published-device-width-id',
        key: 'published-device-width-key',
        publishId: '4191:2527',
        name: 'Device Width',
        collectionId: 'published-responsive-id',
        resolvedType: 'FLOAT',
        scopes: ['WIDTH_HEIGHT'],
        values: [{ modeId: 'published-mode', value: { numberValue: 1200 } }],
      }],
    }],
  });
  const exactVariable = result.variableLibraryCatalogVariables.find((variable) => variable.id === 'published-device-width-id');
  const exactCollection = result.variableLibraryCatalogCollections.find((collection) => collection.id === 'published-responsive-id');
  const resolver = createVariableResolver({
    variableCollections: result.variableLibraryCatalogCollections,
    variables: result.variableLibraryCatalogVariables,
  });

  assert.deepEqual(exactVariable.identityAliases, [stableId]);
  assert.deepEqual(exactCollection.identityAliases, ['catalog:simple:responsive']);
  assert.equal(result.variableLibraryCatalogVariables.some((variable) => variable.id === stableId), false);
  for (const identity of [stableId, exactVariable.id, exactVariable.key, exactVariable.publishId]) {
    assert.equal(resolver.getVariable(identity)?.id, exactVariable.id);
    assert.deepEqual(resolver.resolveValue(identity), { numberValue: 1200 });
  }
  for (const identity of ['catalog:simple:responsive', exactCollection.id, exactCollection.key]) {
    assert.equal(resolver.getCollection(identity)?.id, exactCollection.id);
  }
  assert.equal(resolver.getVariableCount(), 154);
});

test('invalid manifest catalogs fail closed and do not suppress built-ins', () => {
  const result = mergeVariableLibraryCatalogs({
    variableLibraryCatalogs: [
      { schemaVersion: 2, library: { key: VARIABLE_LIBRARY_KEYS.ios27 }, collections: [], variables: [] },
      { schemaVersion: 1, library: {}, collections: [], variables: [] },
    ],
  });

  assert.equal(result.variableLibraryCatalogVariables.filter((variable) => variable.sourceLibraryKey === VARIABLE_LIBRARY_KEYS.ios27).length, 104);
  assert.equal(result.resolvedVariableLibraryCatalogs.length, 3);
});

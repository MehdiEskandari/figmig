import assert from 'node:assert/strict';
import test from 'node:test';

import {
  COLOR_VARIABLE_LIBRARY_FILTER_ALL,
  COLOR_VARIABLE_LIBRARY_FILTER_LOCAL,
  canonicalColorVariableId,
  colorVariableCollectionsForFilter,
  colorVariableLibraryFilterOptions,
  colorVariableLibraryGridToggleLabel,
  colorVariableLibraryMenuSelectedOffset,
  colorVariableLibraryProviderControlWidth,
  normalizeColorVariableLibraryFilter,
} from './color-variable-library-picker.js';

test('library filter options expose exact enabled providers without invented team rows', () => {
  const options = colorVariableLibraryFilterOptions([
    { key: 'ios-key', name: 'iOS and iPadOS 27' },
    { key: 'material-key', name: 'Material 3 Design Kit' },
    { key: 'simple-key', name: 'Simple Design System' },
    { key: 'simple-key', name: 'Duplicate' },
  ]);

  assert.deepEqual(options, [
    { value: 'all', label: 'All libraries' },
    { value: 'local', label: 'Created in this file', separatorBefore: true },
    { value: 'ios-key', label: 'iOS and iPadOS 27', separatorBefore: true },
    { value: 'material-key', label: 'Material 3 Design Kit' },
    { value: 'simple-key', label: 'Simple Design System' },
  ]);
  assert.equal(normalizeColorVariableLibraryFilter('simple-key', options), 'simple-key');
  assert.equal(normalizeColorVariableLibraryFilter('retired-placeholder', options), COLOR_VARIABLE_LIBRARY_FILTER_ALL);
});

test('collection filtering separates file-owned and exact provider collections', () => {
  const rows = [
    { id: 'local' },
    { id: 'remote-use', remote: true, sourceLibraryKey: 'ios-key' },
    { id: 'ios-catalog', remote: true, catalogOnly: true, sourceLibraryKey: 'ios-key' },
    { id: 'simple-catalog', remote: true, catalogOnly: true, sourceLibraryKey: 'simple-key' },
  ];

  assert.deepEqual(colorVariableCollectionsForFilter(rows, COLOR_VARIABLE_LIBRARY_FILTER_ALL).map((row) => row.id), [
    'local', 'remote-use', 'ios-catalog', 'simple-catalog',
  ]);
  assert.deepEqual(colorVariableCollectionsForFilter(rows, COLOR_VARIABLE_LIBRARY_FILTER_LOCAL).map((row) => row.id), ['local']);
  assert.deepEqual(colorVariableCollectionsForFilter(rows, 'ios-key').map((row) => row.id), ['remote-use', 'ios-catalog']);
  assert.deepEqual(colorVariableCollectionsForFilter(rows, 'simple-key').map((row) => row.id), ['simple-catalog']);
});

test('active binding aliases canonicalize and grid toggle labels describe the next view', () => {
  const canonical = { id: 'published-variable' };
  const identities = new Map([
    ['stable-path-variable', canonical],
    ['published-variable', canonical],
  ]);

  assert.equal(canonicalColorVariableId(identities, 'stable-path-variable'), 'published-variable');
  assert.equal(canonicalColorVariableId(identities, 'unknown'), 'unknown');
  assert.equal(colorVariableLibraryGridToggleLabel(false), 'Show as grid');
  assert.equal(colorVariableLibraryGridToggleLabel(true), 'Show as list');
});

test('open library menu keeps each selected row aligned with the variable-set control', () => {
  const options = colorVariableLibraryFilterOptions([
    { key: 'ios-key', name: 'iOS and iPadOS 27' },
    { key: 'material-key', name: 'Material 3 Design Kit' },
    { key: 'simple-key', name: 'Simple Design System' },
  ]);

  assert.equal(colorVariableLibraryMenuSelectedOffset(options, 'all'), 0);
  assert.equal(colorVariableLibraryMenuSelectedOffset(options, 'local'), 39);
  assert.equal(colorVariableLibraryMenuSelectedOffset(options, 'ios-key'), 78);
  assert.equal(colorVariableLibraryMenuSelectedOffset(options, 'material-key'), 102);
  assert.equal(colorVariableLibraryMenuSelectedOffset(options, 'simple-key'), 126);
});

test('audited provider controls preserve their live Figma widths', () => {
  assert.equal(colorVariableLibraryProviderControlWidth('iOS and iPadOS 27'), 156.90625);
  assert.equal(colorVariableLibraryProviderControlWidth('Material 3 Design Kit'), 167.875);
  assert.equal(colorVariableLibraryProviderControlWidth('Simple Design System'), 175.546875);
  assert.equal(colorVariableLibraryProviderControlWidth('Unmeasured provider'), null);
});

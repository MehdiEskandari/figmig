import assert from 'node:assert/strict';
import test from 'node:test';

import {
  nodeWithVariableAliasBindings,
  nodeWithoutVariableBindingFields,
  variableBindingAliasIdForField,
  variableBindingForField,
} from './variable-binding-records.js';

test('looks up decoded alias carriers case-insensitively', () => {
  const node = { variableBindings: [{ field: 'TEXT_DATA', value: { aliasId: 'copy' } }] };
  assert.equal(variableBindingForField(node, 'text_data'), node.variableBindings[0]);
  assert.equal(variableBindingAliasIdForField(node, 'TEXT_DATA'), 'copy');
  assert.equal(variableBindingAliasIdForField({
    variableBindings: [{ field: 'font_style', value: { type: 'variable_alias', id: 'style' } }],
  }, 'FONT_STYLE'), 'style');
  assert.equal(variableBindingAliasIdForField({
    variableBindings: [{
      field: 'FONT_STYLE',
      value: {
        type: 'FONT_STYLE',
        resolvedType: 'FONT_STYLE',
        fontStyle: { type: 'ALIAS', resolvedType: 'STRING', aliasId: 'nested-style' },
      },
    }],
  }, 'FONT_STYLE'), 'nested-style');
});

test('upserts one or more bindings without dropping unrelated carriers', () => {
  const node = {
    variableBindings: [
      { field: 'TEXT_DATA', value: { aliasId: 'old-copy' } },
      { field: 'WIDTH', value: { aliasId: 'width' } },
    ],
  };
  const next = nodeWithVariableAliasBindings(node, ['TEXT_DATA'], 'new-copy', 'STRING');
  assert.deepEqual(next.variableBindings, [
    node.variableBindings[1],
    { field: 'TEXT_DATA', value: { type: 'ALIAS', resolvedType: 'STRING', aliasId: 'new-copy' } },
  ]);
});

test('detaches only the requested fields and removes an empty carrier array', () => {
  const node = {
    variableBindings: [
      { field: 'FONT_STYLE', value: { aliasId: 'style' } },
      { field: 'TEXT_DATA', value: { aliasId: 'copy' } },
    ],
  };
  assert.deepEqual(nodeWithoutVariableBindingFields(node, ['FONT_STYLE']).variableBindings, [node.variableBindings[1]]);
  assert.equal(nodeWithoutVariableBindingFields({ variableBindings: [node.variableBindings[0]] }, ['FONT_STYLE']).variableBindings, undefined);
});

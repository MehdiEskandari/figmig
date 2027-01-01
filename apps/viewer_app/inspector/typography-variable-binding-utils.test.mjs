import assert from 'node:assert/strict';
import test from 'node:test';

import {
  nodeWithoutTypographyVariableBindings,
  typographyVariableBindingForProperty,
  typographyVariableFieldsForProperty,
  typographyVariableMenuIdForProperty,
  typographyVariablePropertyFromMenuId,
} from './typography-variable-binding-utils.js';

test('Typography metrics map to the decoded Figma binding fields and menu ids', () => {
  assert.deepEqual(typographyVariableFieldsForProperty('lineHeight'), ['LINE_HEIGHT']);
  assert.deepEqual(typographyVariableFieldsForProperty('letterSpacing'), ['LETTER_SPACING']);
  assert.deepEqual(typographyVariableFieldsForProperty('fontFamily'), ['FONT_FAMILY']);
  assert.deepEqual(typographyVariableFieldsForProperty('fontSize'), ['FONT_SIZE']);
  assert.deepEqual(typographyVariableFieldsForProperty('fontStyle'), ['FONT_STYLE']);
  assert.deepEqual(typographyVariableFieldsForProperty('fontWeight'), ['FONT_WEIGHT']);
  assert.deepEqual(typographyVariableFieldsForProperty('paragraphSpacing'), ['PARAGRAPH_SPACING']);
  assert.deepEqual(typographyVariableFieldsForProperty('paragraphIndent'), ['PARAGRAPH_INDENT']);
  assert.equal(typographyVariableMenuIdForProperty('lineHeight'), 'typography-lineHeight-variable');
  assert.equal(typographyVariableMenuIdForProperty('fontSize'), 'typography-fontSize-variable');
  assert.equal(typographyVariablePropertyFromMenuId('typography-letterSpacing-variable'), 'letterSpacing');
  assert.equal(typographyVariablePropertyFromMenuId('typography-paragraphIndent-variable'), 'paragraphIndent');
  assert.equal(typographyVariablePropertyFromMenuId('layout-width-variable'), '');
});

test('Typography binding lookup is owner-safe and requires one complete alias', () => {
  const node = {
    id: 'text-1',
    variableBindings: [
      { field: 'LINE_HEIGHT', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'line-13' } },
      { field: 'WIDTH', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'width-100' } },
    ],
  };
  assert.deepEqual(typographyVariableBindingForProperty(node, 'lineHeight'), {
    property: 'lineHeight',
    fields: ['LINE_HEIGHT'],
    bindings: [node.variableBindings[0]],
    binding: node.variableBindings[0],
    aliasId: 'line-13',
    resolvedType: 'FLOAT',
  });
  assert.equal(typographyVariableBindingForProperty({ ...node, sourceLocalObjectId: 'local-1' }, 'lineHeight'), null);
  assert.equal(typographyVariableBindingForProperty(node, 'letterSpacing'), null);
  assert.equal(typographyVariableBindingForProperty({
    variableBindings: [{
      field: 'font_weight',
      value: { type: 'variable_alias', id: 'weight-strong', resolvedType: 'FLOAT' },
    }],
  }, 'fontWeight')?.aliasId, 'weight-strong');
  assert.deepEqual(typographyVariableBindingForProperty({
    variableBindings: [{
      field: 'FONT_STYLE',
      value: {
        type: 'FONT_STYLE',
        resolvedType: 'FONT_STYLE',
        fontStyle: {
          type: 'ALIAS',
          resolvedType: 'STRING',
          aliasId: 'style-medium',
        },
      },
    }],
  }, 'fontStyle'), {
    property: 'fontStyle',
    fields: ['FONT_STYLE'],
    bindings: [{
      field: 'FONT_STYLE',
      value: {
        type: 'FONT_STYLE',
        resolvedType: 'FONT_STYLE',
        fontStyle: {
          type: 'ALIAS',
          resolvedType: 'STRING',
          aliasId: 'style-medium',
        },
      },
    }],
    binding: {
      field: 'FONT_STYLE',
      value: {
        type: 'FONT_STYLE',
        resolvedType: 'FONT_STYLE',
        fontStyle: {
          type: 'ALIAS',
          resolvedType: 'STRING',
          aliasId: 'style-medium',
        },
      },
    },
    aliasId: 'style-medium',
    resolvedType: 'STRING',
  });
});

test('direct metric editing detaches only the edited Typography binding', () => {
  const node = {
    id: 'text-1',
    variableBindings: [
      { field: 'LINE_HEIGHT', value: { aliasId: 'line-13' } },
      { field: 'LETTER_SPACING', value: { aliasId: 'tracking-1' } },
      { field: 'TEXT_DATA', value: { aliasId: 'copy' } },
    ],
  };
  assert.deepEqual(nodeWithoutTypographyVariableBindings(node, 'lineHeight').variableBindings, [
    node.variableBindings[1],
    node.variableBindings[2],
  ]);
  assert.deepEqual(nodeWithoutTypographyVariableBindings(node, 'letterSpacing').variableBindings, [
    node.variableBindings[0],
    node.variableBindings[2],
  ]);
  assert.equal(nodeWithoutTypographyVariableBindings({ ...node, variableBindings: [node.variableBindings[0]] }, 'lineHeight').variableBindings, undefined);
  assert.deepEqual(nodeWithoutTypographyVariableBindings({
    variableBindings: [
      { field: 'line_height', value: { aliasId: 'line-13' } },
      node.variableBindings[2],
    ],
  }, 'lineHeight').variableBindings, [node.variableBindings[2]]);
});

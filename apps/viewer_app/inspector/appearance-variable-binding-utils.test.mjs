import assert from 'node:assert/strict';
import test from 'node:test';

import {
  appearanceVariableBindingForProperty,
  nodeWithoutAppearanceVariableBindings,
} from './appearance-variable-binding-utils.js';

const radiusNode = {
  variableBindings: [
    'TOP_LEFT', 'TOP_RIGHT', 'BOTTOM_RIGHT', 'BOTTOM_LEFT',
  ].map((corner) => ({
    field: `RECTANGLE_${corner}_CORNER_RADIUS`,
    value: { aliasId: 'radius-large' },
  })).concat({ field: 'HEIGHT', value: { aliasId: 'height' } }),
};

test('recognizes the live four-corner carrier as one uniform radius binding', () => {
  const binding = appearanceVariableBindingForProperty(radiusNode, 'cornerRadius');
  assert.equal(binding?.aliasId, 'radius-large');
  assert.equal(binding?.fields.length, 4);
});

test('does not invent a uniform binding when individual corners disagree', () => {
  const node = {
    ...radiusNode,
    variableBindings: radiusNode.variableBindings.map((binding, index) => (
      index === 1 ? { ...binding, value: { aliasId: 'radius-small' } } : binding
    )),
  };
  assert.equal(appearanceVariableBindingForProperty(node, 'cornerRadius'), null);
  assert.equal(appearanceVariableBindingForProperty(node, 'topLeft')?.aliasId, 'radius-large');
  assert.equal(appearanceVariableBindingForProperty(node, 'topRight')?.aliasId, 'radius-small');
});

test('detaching the aggregate radius preserves unrelated bindings', () => {
  assert.deepEqual(nodeWithoutAppearanceVariableBindings(radiusNode, 'cornerRadius').variableBindings, [
    radiusNode.variableBindings[4],
  ]);
});

test('supports generic radius and opacity carriers', () => {
  const node = { variableBindings: [
    { field: 'CORNER_RADIUS', value: { aliasId: 'radius' } },
    { field: 'OPACITY', value: { aliasId: 'opacity' } },
  ] };
  assert.equal(appearanceVariableBindingForProperty(node, 'cornerRadius')?.aliasId, 'radius');
  assert.equal(appearanceVariableBindingForProperty(node, 'opacity')?.aliasId, 'opacity');
  assert.equal(nodeWithoutAppearanceVariableBindings(node, 'opacity').variableBindings.length, 1);
  assert.equal(appearanceVariableBindingForProperty({ variableBindings: [{
    field: 'opacity',
    value: { type: 'variable_alias', id: 'official-opacity' },
  }] }, 'opacity')?.aliasId, 'official-opacity');
});

test('recognizes and detaches the official VISIBLE boolean carrier without disturbing other bindings', () => {
  const node = {
    variableBindings: [
      { field: 'VISIBLE', value: { type: 'ALIAS', resolvedType: 'BOOLEAN', aliasId: 'controls-visible' } },
      { field: 'OPACITY', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'surface-opacity' } },
    ],
  };

  assert.equal(appearanceVariableBindingForProperty(node, 'visibility')?.aliasId, 'controls-visible');
  assert.deepEqual(nodeWithoutAppearanceVariableBindings(node, 'visibility').variableBindings, [
    node.variableBindings[1],
  ]);
});

test('recognizes four matching individual stroke bindings as one bound weight', () => {
  const node = {
    variableBindings: [
      { field: 'BORDER_TOP_WEIGHT', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'border-width' } },
      { field: 'BORDER_RIGHT_WEIGHT', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'border-width' } },
      { field: 'BORDER_BOTTOM_WEIGHT', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'border-width' } },
      { field: 'BORDER_LEFT_WEIGHT', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'border-width' } },
      { field: 'HEIGHT', value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'button-height' } },
    ],
  };

  assert.equal(appearanceVariableBindingForProperty(node, 'strokeWeight')?.aliasId, 'border-width');
  assert.equal(appearanceVariableBindingForProperty(node, 'strokeTopWeight')?.aliasId, 'border-width');
  assert.deepEqual(
    nodeWithoutAppearanceVariableBindings(node, 'strokeTopWeight').variableBindings.map((binding) => binding.field),
    ['BORDER_RIGHT_WEIGHT', 'BORDER_BOTTOM_WEIGHT', 'BORDER_LEFT_WEIGHT', 'HEIGHT'],
  );
  assert.deepEqual(
    nodeWithoutAppearanceVariableBindings(node, 'strokeWeight').variableBindings,
    [node.variableBindings[4]],
  );
});

test('editing one side detaches a uniform stroke carrier without disturbing unrelated bindings', () => {
  const node = {
    variableBindings: [
      { field: 'STROKE_WEIGHT', value: { type: 'VARIABLE_ALIAS', id: 'border-width' } },
      { field: 'STACK_SPACING', value: { type: 'VARIABLE_ALIAS', id: 'button-gap' } },
    ],
  };

  assert.equal(appearanceVariableBindingForProperty(node, 'strokeLeftWeight')?.aliasId, 'border-width');
  assert.deepEqual(
    nodeWithoutAppearanceVariableBindings(node, 'strokeLeftWeight').variableBindings,
    [node.variableBindings[1]],
  );
});

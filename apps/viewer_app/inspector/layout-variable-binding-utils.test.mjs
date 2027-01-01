import assert from 'node:assert/strict';
import test from 'node:test';

import {
  layoutVariableBindingForProperty,
  layoutVariableFieldsForProperty,
  layoutVariableMenuIdForProperty,
  layoutVariableNumericDetachIsWired,
  layoutVariablePropertyFromMenuId,
} from './layout-variable-binding-utils.js';

const imported = {
  id: '3201:18697',
  variableBindings: [
    { field: 'STACK_PADDING_LEFT', value: { aliasId: 'spacing-m', resolvedType: 'FLOAT' } },
    { field: 'STACK_PADDING_RIGHT', value: { aliasId: 'spacing-m', resolvedType: 'FLOAT' } },
    { field: 'STACK_PADDING_TOP', value: { aliasId: 'button-large', resolvedType: 'FLOAT' } },
    { field: 'STACK_PADDING_BOTTOM', value: { aliasId: 'button-large', resolvedType: 'FLOAT' } },
    { field: 'STACK_SPACING', value: { aliasId: 'gap-m', resolvedType: 'FLOAT' } },
    { field: 'STACK_COUNTER_SPACING', value: { aliasId: 'row-gap-m', resolvedType: 'FLOAT' } },
    { field: 'HEIGHT', value: { aliasId: 'button-size', resolvedType: 'FLOAT' } },
    { field: 'MIN_WIDTH', value: { aliasId: 'min-width', resolvedType: 'FLOAT' } },
    { field: 'MAX_WIDTH', value: { aliasId: 'max-width', resolvedType: 'FLOAT' } },
    { field: 'MIN_HEIGHT', value: { aliasId: 'min-height', resolvedType: 'FLOAT' } },
    { field: 'MAX_HEIGHT', value: { aliasId: 'max-height', resolvedType: 'FLOAT' } },
    { field: 'GRID_COLUMN_GAP', value: { aliasId: 'grid-column-gap', resolvedType: 'FLOAT' } },
    { field: 'GRID_ROW_GAP', value: { aliasId: 'grid-row-gap', resolvedType: 'FLOAT' } },
  ],
};

test('maps imported Auto Layout dimensions, paired padding, sides, and spacing to decoder fields', () => {
  assert.deepEqual(layoutVariableFieldsForProperty('height'), ['HEIGHT']);
  assert.deepEqual(layoutVariableFieldsForProperty('horizontal'), ['STACK_PADDING_LEFT', 'STACK_PADDING_RIGHT']);
  assert.deepEqual(layoutVariableFieldsForProperty('vertical'), ['STACK_PADDING_TOP', 'STACK_PADDING_BOTTOM']);
  assert.deepEqual(layoutVariableFieldsForProperty('itemSpacing'), ['STACK_SPACING']);
  assert.deepEqual(layoutVariableFieldsForProperty('counterAxisSpacing'), ['STACK_COUNTER_SPACING']);
  assert.deepEqual(layoutVariableFieldsForProperty('minWidth'), ['MIN_WIDTH']);
  assert.deepEqual(layoutVariableFieldsForProperty('maxHeight'), ['MAX_HEIGHT']);
  assert.deepEqual(layoutVariableFieldsForProperty('gridColumnGap'), ['GRID_COLUMN_GAP']);
  assert.deepEqual(layoutVariableFieldsForProperty('gridRowGap'), ['GRID_ROW_GAP']);

  assert.equal(layoutVariableBindingForProperty(imported, 'height')?.aliasId, 'button-size');
  assert.equal(layoutVariableBindingForProperty(imported, 'horizontal')?.aliasId, 'spacing-m');
  assert.equal(layoutVariableBindingForProperty(imported, 'vertical')?.aliasId, 'button-large');
  assert.equal(layoutVariableBindingForProperty(imported, 'paddingLeft')?.aliasId, 'spacing-m');
  assert.equal(layoutVariableBindingForProperty(imported, 'itemSpacing')?.aliasId, 'gap-m');
  assert.equal(layoutVariableBindingForProperty(imported, 'counterAxisSpacing')?.aliasId, 'row-gap-m');
  assert.equal(layoutVariableBindingForProperty(imported, 'minWidth')?.aliasId, 'min-width');
  assert.equal(layoutVariableBindingForProperty(imported, 'maxHeight')?.aliasId, 'max-height');
  assert.equal(layoutVariableBindingForProperty(imported, 'gridColumnGap')?.aliasId, 'grid-column-gap');
  assert.equal(layoutVariableBindingForProperty(imported, 'gridRowGap')?.aliasId, 'grid-row-gap');
});

test('paired padding is bound only when both decoder fields exist and agree', () => {
  const missingRight = {
    variableBindings: imported.variableBindings.filter((binding) => binding.field !== 'STACK_PADDING_RIGHT'),
  };
  const mismatchedRight = {
    variableBindings: imported.variableBindings.map((binding) => (
      binding.field === 'STACK_PADDING_RIGHT'
        ? { ...binding, value: { ...binding.value, aliasId: 'spacing-l' } }
        : binding
    )),
  };

  assert.equal(layoutVariableBindingForProperty(missingRight, 'horizontal'), null);
  assert.equal(layoutVariableBindingForProperty(mismatchedRight, 'horizontal'), null);
});

test('layout binding lookup accepts case-insensitive official alias records', () => {
  const node = { variableBindings: [{
    field: 'min_width',
    value: { type: 'variable_alias', id: 'minimum', resolvedType: 'FLOAT' },
  }] };
  assert.equal(layoutVariableBindingForProperty(node, 'minWidth')?.aliasId, 'minimum');
});

test('viewer-local nodes never inherit imported variable carrier semantics', () => {
  assert.equal(layoutVariableBindingForProperty({ ...imported, sourceLocalObjectId: 'local-frame' }, 'height'), null);
  assert.equal(layoutVariableBindingForProperty({ id: 'local-frame' }, 'height'), null);
});

test('reports every mapped Auto Layout numeric detachment path as wired', () => {
  assert.equal(layoutVariableNumericDetachIsWired('width'), true);
  assert.equal(layoutVariableNumericDetachIsWired('height'), true);
  assert.equal(layoutVariableNumericDetachIsWired('itemSpacing'), true);
  assert.equal(layoutVariableNumericDetachIsWired('horizontal'), true);
  assert.equal(layoutVariableNumericDetachIsWired('paddingTop'), true);
  assert.equal(layoutVariableNumericDetachIsWired('counterAxisSpacing'), true);
  assert.equal(layoutVariableNumericDetachIsWired('minWidth'), true);
  assert.equal(layoutVariableNumericDetachIsWired('maxHeight'), true);
  assert.equal(layoutVariableNumericDetachIsWired('gridColumnGap'), true);
  assert.equal(layoutVariableNumericDetachIsWired('gridRowGap'), true);
});

test('round-trips only supported variable picker menu ids', () => {
  assert.equal(layoutVariableMenuIdForProperty('height'), 'layout-height-variable');
  assert.equal(layoutVariableMenuIdForProperty('horizontal'), 'layout-horizontal-variable');
  assert.equal(layoutVariableMenuIdForProperty('itemSpacing'), 'layout-itemSpacing-variable');
  assert.equal(layoutVariablePropertyFromMenuId('layout-height-variable'), 'height');
  assert.equal(layoutVariablePropertyFromMenuId('layout-horizontal-variable'), 'horizontal');
  assert.equal(layoutVariablePropertyFromMenuId('layout-itemSpacing-variable'), 'itemSpacing');
  assert.equal(layoutVariableMenuIdForProperty('counterAxisSpacing'), 'layout-counterAxisSpacing-variable');
  assert.equal(layoutVariablePropertyFromMenuId('layout-counterAxisSpacing-variable'), 'counterAxisSpacing');
  assert.equal(layoutVariablePropertyFromMenuId('layout-minWidth-variable'), 'minWidth');
  assert.equal(layoutVariablePropertyFromMenuId('layout-gridColumnGap-variable'), 'gridColumnGap');
  assert.equal(layoutVariablePropertyFromMenuId('fill-color-variable'), '');
});

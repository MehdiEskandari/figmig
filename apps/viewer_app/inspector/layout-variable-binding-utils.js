import { variableBindingForField } from '../data/variable-binding-records.js';

const LAYOUT_VARIABLE_FIELDS_BY_PROPERTY = Object.freeze({
  width: Object.freeze(['WIDTH']),
  height: Object.freeze(['HEIGHT']),
  minWidth: Object.freeze(['MIN_WIDTH']),
  maxWidth: Object.freeze(['MAX_WIDTH']),
  minHeight: Object.freeze(['MIN_HEIGHT']),
  maxHeight: Object.freeze(['MAX_HEIGHT']),
  itemSpacing: Object.freeze(['STACK_SPACING']),
  counterAxisSpacing: Object.freeze(['STACK_COUNTER_SPACING']),
  gridColumnGap: Object.freeze(['GRID_COLUMN_GAP']),
  gridRowGap: Object.freeze(['GRID_ROW_GAP']),
  horizontal: Object.freeze(['STACK_PADDING_LEFT', 'STACK_PADDING_RIGHT']),
  vertical: Object.freeze(['STACK_PADDING_TOP', 'STACK_PADDING_BOTTOM']),
  paddingLeft: Object.freeze(['STACK_PADDING_LEFT']),
  paddingTop: Object.freeze(['STACK_PADDING_TOP']),
  paddingRight: Object.freeze(['STACK_PADDING_RIGHT']),
  paddingBottom: Object.freeze(['STACK_PADDING_BOTTOM']),
});

function bindingAliasId(binding) {
  const value = binding?.value;
  const aliasType = String(value?.type || '').trim().toUpperCase();
  return String(
    value?.aliasId
    || (aliasType === 'VARIABLE_ALIAS' || aliasType === 'ALIAS' ? value?.id : '')
    || '',
  ).trim();
}

export function layoutVariableFieldsForProperty(property) {
  return LAYOUT_VARIABLE_FIELDS_BY_PROPERTY[property] || Object.freeze([]);
}

export function layoutVariableBindingForProperty(node, property) {
  if (!node || node.sourceLocalObjectId || !Array.isArray(node.variableBindings)) {
    return null;
  }
  const fields = layoutVariableFieldsForProperty(property);
  if (!fields.length) {
    return null;
  }
  const bindings = fields.map((field) => (
    variableBindingForField(node, field)
  ));
  if (bindings.some((binding) => !bindingAliasId(binding))) {
    return null;
  }
  const aliasId = bindingAliasId(bindings[0]);
  if (bindings.some((binding) => bindingAliasId(binding) !== aliasId)) {
    return null;
  }
  return {
    property,
    fields: [...fields],
    bindings,
    binding: bindings[0],
    aliasId,
    resolvedType: String(bindings[0]?.value?.resolvedType || '').trim().toUpperCase(),
  };
}

export function layoutVariableNumericDetachIsWired(property) {
  return layoutVariableFieldsForProperty(property).length > 0;
}

export function layoutVariableMenuIdForProperty(property) {
  return layoutVariableFieldsForProperty(property).length
    ? `layout-${property}-variable`
    : '';
}

export function layoutVariablePropertyFromMenuId(menuId) {
  const match = String(menuId || '').match(/^layout-(.+)-variable$/);
  const property = match?.[1] || '';
  return layoutVariableFieldsForProperty(property).length ? property : '';
}

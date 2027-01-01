import {
  nodeWithoutVariableBindingFields,
  variableBindingForField,
} from '../data/variable-binding-records.js';

const CORNER_FIELDS = Object.freeze([
  'RECTANGLE_TOP_LEFT_CORNER_RADIUS',
  'RECTANGLE_TOP_RIGHT_CORNER_RADIUS',
  'RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS',
  'RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS',
]);

const INDIVIDUAL_CORNER_FIELD = Object.freeze({
  topLeft: 'RECTANGLE_TOP_LEFT_CORNER_RADIUS',
  topRight: 'RECTANGLE_TOP_RIGHT_CORNER_RADIUS',
  bottomRight: 'RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS',
  bottomLeft: 'RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS',
});

const UNIFORM_STROKE_FIELDS = Object.freeze([
  'BORDER_WEIGHT',
  'STROKE_WEIGHT',
]);

const INDIVIDUAL_STROKE_FIELD = Object.freeze({
  strokeTopWeight: 'BORDER_TOP_WEIGHT',
  strokeRightWeight: 'BORDER_RIGHT_WEIGHT',
  strokeBottomWeight: 'BORDER_BOTTOM_WEIGHT',
  strokeLeftWeight: 'BORDER_LEFT_WEIGHT',
});

const ALL_STROKE_FIELDS = Object.freeze([
  ...UNIFORM_STROKE_FIELDS,
  ...Object.values(INDIVIDUAL_STROKE_FIELD),
]);

function aliasId(binding) {
  const value = binding?.value;
  const aliasType = String(value?.type || '').trim().toUpperCase();
  return String(
    value?.aliasId
    || (aliasType === 'VARIABLE_ALIAS' || aliasType === 'ALIAS' ? value?.id : '')
    || '',
  ).trim();
}

export function appearanceVariableBindingForProperty(node, property) {
  if (!node || node.sourceLocalObjectId) {
    return null;
  }
  if (property === 'visibility') {
    const binding = variableBindingForField(node, 'VISIBLE');
    return aliasId(binding) ? { property, fields: ['VISIBLE'], bindings: [binding], binding, aliasId: aliasId(binding) } : null;
  }
  if (property === 'opacity') {
    const binding = variableBindingForField(node, 'OPACITY');
    return aliasId(binding) ? { property, fields: ['OPACITY'], bindings: [binding], binding, aliasId: aliasId(binding) } : null;
  }
  if (property === 'strokeWeight') {
    const uniform = UNIFORM_STROKE_FIELDS
      .map((field) => variableBindingForField(node, field))
      .find((binding) => aliasId(binding));
    if (uniform) {
      return { property, fields: [uniform.field], bindings: [uniform], binding: uniform, aliasId: aliasId(uniform) };
    }
    const bindings = Object.values(INDIVIDUAL_STROKE_FIELD)
      .map((field) => variableBindingForField(node, field));
    const firstAlias = aliasId(bindings[0]);
    if (firstAlias && bindings.every((binding) => aliasId(binding) === firstAlias)) {
      return {
        property,
        fields: Object.values(INDIVIDUAL_STROKE_FIELD),
        bindings,
        binding: bindings[0],
        aliasId: firstAlias,
      };
    }
    return null;
  }
  const individualStrokeField = INDIVIDUAL_STROKE_FIELD[property];
  if (individualStrokeField) {
    const binding = variableBindingForField(node, individualStrokeField)
      || UNIFORM_STROKE_FIELDS
        .map((field) => variableBindingForField(node, field))
        .find((entry) => aliasId(entry));
    return aliasId(binding)
      ? { property, fields: [binding.field], bindings: [binding], binding, aliasId: aliasId(binding) }
      : null;
  }
  if (property === 'cornerRadius') {
    const uniform = variableBindingForField(node, 'CORNER_RADIUS')
      || variableBindingForField(node, 'RECTANGLE_CORNER_RADIUS');
    if (aliasId(uniform)) {
      return { property, fields: [uniform.field], bindings: [uniform], binding: uniform, aliasId: aliasId(uniform) };
    }
    const bindings = CORNER_FIELDS.map((field) => variableBindingForField(node, field));
    const firstAlias = aliasId(bindings[0]);
    if (firstAlias && bindings.every((binding) => aliasId(binding) === firstAlias)) {
      return { property, fields: [...CORNER_FIELDS], bindings, binding: bindings[0], aliasId: firstAlias };
    }
    return null;
  }
  const field = INDIVIDUAL_CORNER_FIELD[property];
  if (!field) {
    return null;
  }
  const binding = variableBindingForField(node, field)
    || variableBindingForField(node, 'CORNER_RADIUS')
    || variableBindingForField(node, 'RECTANGLE_CORNER_RADIUS');
  return aliasId(binding) ? { property, fields: [binding.field], bindings: [binding], binding, aliasId: aliasId(binding) } : null;
}

export function nodeWithoutAppearanceVariableBindings(node, property) {
  if (property === 'visibility') {
    return nodeWithoutVariableBindingFields(node, ['VISIBLE']);
  }
  if (property === 'opacity') {
    return nodeWithoutVariableBindingFields(node, ['OPACITY']);
  }
  if (property === 'strokeWeight') {
    return nodeWithoutVariableBindingFields(node, ALL_STROKE_FIELDS);
  }
  const individualStrokeField = INDIVIDUAL_STROKE_FIELD[property];
  if (individualStrokeField) {
    return nodeWithoutVariableBindingFields(node, [
      ...UNIFORM_STROKE_FIELDS,
      individualStrokeField,
    ]);
  }
  if (property === 'cornerRadius') {
    return nodeWithoutVariableBindingFields(node, [
      'CORNER_RADIUS',
      'RECTANGLE_CORNER_RADIUS',
      ...CORNER_FIELDS,
    ]);
  }
  const field = INDIVIDUAL_CORNER_FIELD[property];
  return field
    ? nodeWithoutVariableBindingFields(node, ['CORNER_RADIUS', 'RECTANGLE_CORNER_RADIUS', field])
    : node;
}

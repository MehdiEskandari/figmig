import {
  nodeWithoutVariableBindingFields,
  variableAliasIdFromBindingValue,
  variableBindingForField,
} from '../data/variable-binding-records.js';

const TYPOGRAPHY_VARIABLE_FIELDS_BY_PROPERTY = Object.freeze({
  fontFamily: Object.freeze(['FONT_FAMILY']),
  fontSize: Object.freeze(['FONT_SIZE']),
  fontStyle: Object.freeze(['FONT_STYLE']),
  fontWeight: Object.freeze(['FONT_WEIGHT']),
  lineHeight: Object.freeze(['LINE_HEIGHT']),
  letterSpacing: Object.freeze(['LETTER_SPACING']),
  paragraphSpacing: Object.freeze(['PARAGRAPH_SPACING']),
  paragraphIndent: Object.freeze(['PARAGRAPH_INDENT']),
});

function bindingAliasId(binding) {
  return variableAliasIdFromBindingValue(binding?.value);
}

function bindingResolvedType(binding) {
  const value = binding?.value;
  const nestedValue = value?.fontStyle || value?.fontStyleValue || value;
  return String(nestedValue?.resolvedType || value?.resolvedType || '').trim().toUpperCase();
}

export function typographyVariableFieldsForProperty(property) {
  return TYPOGRAPHY_VARIABLE_FIELDS_BY_PROPERTY[property] || Object.freeze([]);
}

export function typographyVariableBindingForProperty(node, property) {
  if (!node || node.sourceLocalObjectId || !Array.isArray(node.variableBindings)) {
    return null;
  }
  const fields = typographyVariableFieldsForProperty(property);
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
    resolvedType: bindingResolvedType(bindings[0]),
  };
}

export function typographyVariableMenuIdForProperty(property) {
  return typographyVariableFieldsForProperty(property).length
    ? `typography-${property}-variable`
    : '';
}

export function typographyVariablePropertyFromMenuId(menuId) {
  const match = String(menuId || '').match(/^typography-(fontFamily|fontSize|fontStyle|fontWeight|lineHeight|letterSpacing|paragraphSpacing|paragraphIndent)-variable$/);
  const property = match?.[1] || '';
  return typographyVariableFieldsForProperty(property).length ? property : '';
}

export function nodeWithoutTypographyVariableBindings(node, property) {
  return nodeWithoutVariableBindingFields(node, typographyVariableFieldsForProperty(property));
}

export function variableBindingForField(node, field) {
  const normalizedField = String(field || '').trim().toUpperCase();
  if (!normalizedField || !Array.isArray(node?.variableBindings)) {
    return null;
  }
  return node.variableBindings.find((binding) => (
    String(binding?.field || '').trim().toUpperCase() === normalizedField
  )) || null;
}

export function variableAliasIdFromBindingValue(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 4) {
    return '';
  }
  const aliasType = String(value.type || '').trim().toUpperCase();
  const directAliasId = String(
    value.aliasId
    || (aliasType === 'VARIABLE_ALIAS' || aliasType === 'ALIAS' ? value.id : '')
    || '',
  ).trim();
  if (directAliasId) {
    return directAliasId;
  }
  for (const key of ['fontStyle', 'fontStyleValue', 'value']) {
    const nestedAliasId = variableAliasIdFromBindingValue(value[key], depth + 1);
    if (nestedAliasId) {
      return nestedAliasId;
    }
  }
  return '';
}

export function variableBindingAliasIdForField(node, field) {
  const value = variableBindingForField(node, field)?.value;
  return variableAliasIdFromBindingValue(value);
}

export function nodeWithoutVariableBindingFields(node, fields = []) {
  if (!node || !Array.isArray(node.variableBindings)) {
    return node;
  }
  const normalizedFields = new Set(fields.map((field) => String(field || '').trim().toUpperCase()).filter(Boolean));
  if (!normalizedFields.size) {
    return node;
  }
  const variableBindings = node.variableBindings.filter((binding) => (
    !normalizedFields.has(String(binding?.field || '').trim().toUpperCase())
  ));
  if (variableBindings.length === node.variableBindings.length) {
    return node;
  }
  const next = { ...node };
  if (variableBindings.length) {
    next.variableBindings = variableBindings;
  } else {
    delete next.variableBindings;
  }
  return next;
}

export function nodeWithVariableAliasBindings(node, fields, variableId, resolvedType = '') {
  const normalizedFields = fields.map((field) => String(field || '').trim().toUpperCase()).filter(Boolean);
  const aliasId = String(variableId || '').trim();
  if (!node || !normalizedFields.length || !aliasId) {
    return node;
  }
  const unbound = nodeWithoutVariableBindingFields(node, normalizedFields);
  return {
    ...unbound,
    variableBindings: [
      ...(Array.isArray(unbound.variableBindings) ? unbound.variableBindings : []),
      ...normalizedFields.map((field) => ({
        field,
        value: {
          type: 'ALIAS',
          ...(resolvedType ? { resolvedType: String(resolvedType).trim().toUpperCase() } : {}),
          aliasId,
        },
      })),
    ],
  };
}

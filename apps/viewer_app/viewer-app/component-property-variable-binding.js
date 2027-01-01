const COMPONENT_PROPERTY_VARIABLE_MENU_PREFIX = 'component-property-variable:';

function normalizedType(value) {
  return String(value || '').trim().toUpperCase();
}

export function componentPropertyVariableResolvedType(propertyType) {
  const type = normalizedType(propertyType);
  if (type === 'BOOLEAN' || type === 'BOOL') {
    return 'BOOLEAN';
  }
  if (type === 'VARIANT' || type === 'TEXT' || type === 'TEXT_DATA' || type === 'STRING') {
    return 'STRING';
  }
  return '';
}

export function componentPropertyVariableBindingTarget(propertyType) {
  if (normalizedType(propertyType) === 'VARIANT') {
    return 'component-property-variant';
  }
  const resolvedType = componentPropertyVariableResolvedType(propertyType);
  return resolvedType ? `component-property-${resolvedType.toLowerCase()}` : '';
}

export function componentPropertyVariableId(value) {
  return String(value?.componentPropertyVariableId || value?.variableId || value?.aliasId || '').trim();
}

export function componentPropertyVariableMenuId(propId, nestedPathKey = '') {
  const normalizedPropId = String(propId || '').trim();
  if (!normalizedPropId) {
    return '';
  }
  return `${COMPONENT_PROPERTY_VARIABLE_MENU_PREFIX}${encodeURIComponent(String(nestedPathKey || ''))}:${encodeURIComponent(normalizedPropId)}`;
}

export function componentPropertyVariableContextFromMenuId(menuId) {
  const normalizedMenuId = String(menuId || '');
  if (!normalizedMenuId.startsWith(COMPONENT_PROPERTY_VARIABLE_MENU_PREFIX)) {
    return null;
  }
  const encodedContext = normalizedMenuId.slice(COMPONENT_PROPERTY_VARIABLE_MENU_PREFIX.length);
  const separatorIndex = encodedContext.indexOf(':');
  if (separatorIndex < 0) {
    return null;
  }
  try {
    const nestedPathKey = decodeURIComponent(encodedContext.slice(0, separatorIndex));
    const propId = decodeURIComponent(encodedContext.slice(separatorIndex + 1));
    return propId ? { propId, nestedPathKey } : null;
  } catch (_) {
    return null;
  }
}

export function componentPropertyValueWithVariableBinding(
  propertyType,
  scalar,
  variableId,
) {
  const resolvedType = componentPropertyVariableResolvedType(propertyType);
  const normalizedVariableId = String(variableId || '').trim();
  if (!resolvedType || !normalizedVariableId) {
    return null;
  }
  const base = resolvedType === 'BOOLEAN'
    ? {
        type: 'BOOLEAN',
        boolValue: !!scalar,
        symbolId: null,
        text: null,
        numberValue: null,
      }
    : {
        type: normalizedType(propertyType) === 'TEXT_DATA' ? 'TEXT_DATA' : 'STRING',
        boolValue: null,
        symbolId: null,
        text: String(scalar ?? ''),
        numberValue: null,
      };
  return {
    ...base,
    resolvedType,
    aliasId: normalizedVariableId,
    componentPropertyVariableId: normalizedVariableId,
  };
}

export function componentPropertyValueWithoutVariableBinding(value) {
  if (!value || typeof value !== 'object') {
    return value;
  }
  const next = { ...value };
  delete next.aliasId;
  delete next.variableId;
  delete next.componentPropertyVariableId;
  delete next.resolvedType;
  return next;
}

export function resolveComponentPropertyVariableValue(
  value,
  propertyType,
  resolveScalar,
) {
  const variableId = componentPropertyVariableId(value);
  const resolvedType = componentPropertyVariableResolvedType(propertyType);
  if (!variableId || !resolvedType || typeof resolveScalar !== 'function') {
    return value;
  }
  const scalar = resolveScalar(variableId, resolvedType);
  if (scalar === null || typeof scalar === 'undefined') {
    return value;
  }
  if (resolvedType === 'BOOLEAN' && typeof scalar !== 'boolean') {
    return value;
  }
  return componentPropertyValueWithVariableBinding(propertyType, scalar, variableId) || value;
}

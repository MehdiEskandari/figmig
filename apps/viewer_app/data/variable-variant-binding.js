function normalizedType(value) {
  return String(value || '').trim().toUpperCase();
}

function resolveVariantExpressionMapEntries(value) {
  const expression = value?.expression || null;
  if (normalizedType(value?.type) !== 'EXPRESSION' || normalizedType(expression?.function) !== 'RESOLVE_VARIANT') {
    return null;
  }
  const mapArgument = (Array.isArray(expression?.arguments) ? expression.arguments : [])
    .find((argument) => normalizedType(argument?.type) === 'MAP');
  return Array.isArray(mapArgument?.mapEntries) && mapArgument.mapEntries.length
    ? mapArgument.mapEntries
    : null;
}

/**
 * Materialize the component-property values carried by Figma's decoded
 * VARIANT_PROPERTIES = RESOLVE_VARIANT(MAP(...)) binding.
 *
 * Variant selection remains with the existing component-set resolver. This
 * helper only merges the resolved property values into that resolver's input.
 */
export function componentPropsWithVariableVariantBinding(
  node,
  componentProps,
  options = {},
) {
  const base = componentProps instanceof Map ? componentProps : new Map(componentProps || []);
  if (normalizedType(node?.type) !== 'INSTANCE' || !node?.symbolId) {
    return base;
  }

  const bindings = (Array.isArray(node?.variableBindings) ? node.variableBindings : [])
    .filter((binding) => normalizedType(binding?.field) === 'VARIANT_PROPERTIES');
  if (!bindings.length || typeof options.resolveScalar !== 'function') {
    return base;
  }

  const resolvedEntries = [];
  for (const binding of bindings) {
    const entries = resolveVariantExpressionMapEntries(binding?.value);
    if (!entries) {
      return base;
    }
    for (const entry of entries) {
      const propertyId = String(options.resolvePropertyId?.(entry, node) || '').trim();
      if (!propertyId) {
        return base;
      }
      const scalar = options.resolveScalar(entry?.value, options.activeModes);
      if (scalar === null || typeof scalar === 'undefined') {
        return base;
      }
      resolvedEntries.push([propertyId, {
        type: 'STRING',
        resolvedType: 'STRING',
        boolValue: null,
        symbolId: null,
        text: String(scalar),
        numberValue: null,
      }]);
    }
  }

  if (!resolvedEntries.length) {
    return base;
  }
  const next = new Map(base);
  for (const [propertyId, value] of resolvedEntries) {
    next.set(propertyId, value);
  }
  return next;
}

export function variableVariantBindingMapEntries(value) {
  return resolveVariantExpressionMapEntries(value)?.map((entry) => ({
    ...entry,
    value: entry?.value && typeof entry.value === 'object'
      ? JSON.parse(JSON.stringify(entry.value))
      : entry?.value,
  })) || [];
}

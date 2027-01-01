function componentPropertyType(definition) {
  return String(definition?.type || '').trim().toUpperCase();
}

function compareSortPosition(left, right) {
  const leftValue = String(left || '');
  const rightValue = String(right || '');
  if (leftValue === rightValue) return 0;
  return leftValue < rightValue ? -1 : 1;
}

export function compareComponentPropertyDefinitions(left, right) {
  const leftVariant = componentPropertyType(left) === 'VARIANT';
  const rightVariant = componentPropertyType(right) === 'VARIANT';
  if (leftVariant !== rightVariant) {
    return leftVariant ? -1 : 1;
  }
  return compareSortPosition(left?.sortPosition, right?.sortPosition)
    || String(left?.name || '').localeCompare(String(right?.name || ''));
}

export function orderedComponentPropertyDefinitions(definitions = []) {
  return definitions.slice().sort(compareComponentPropertyDefinitions);
}

export function orderedComponentPropertyEntries(entries = [], definitionForId = () => null) {
  return entries
    .map((entry, index) => ({
      entry,
      index,
      definition: definitionForId(entry?.[0]) || null,
    }))
    .sort((left, right) => {
      if (!left.definition && !right.definition) {
        return left.index - right.index;
      }
      if (!left.definition) return 1;
      if (!right.definition) return -1;
      return compareComponentPropertyDefinitions(left.definition, right.definition)
        || left.index - right.index;
    })
    .map(({ entry }) => entry);
}

export function componentVariantBooleanValues(values = []) {
  if (!Array.isArray(values) || values.length !== 2) {
    return null;
  }
  const valueByToken = new Map(values.map((value) => [
    String(value || '').trim().toLowerCase(),
    String(value || ''),
  ]));
  if (valueByToken.size !== 2 || !valueByToken.has('true') || !valueByToken.has('false')) {
    return null;
  }
  return {
    trueValue: valueByToken.get('true'),
    falseValue: valueByToken.get('false'),
  };
}

export function buildComponentVariantValueMenuOptions(
  values = [],
  propertyId = '',
  options = {},
) {
  const optionValues = Array.isArray(values) ? values : [];
  const menuOptions = optionValues.map((variantValue) => ({
    label: variantValue || 'Default',
    value: variantValue,
    action: 'set-component-variant-value',
    property: propertyId,
  }));
  if (options.allowAuthoring !== true) {
    return menuOptions;
  }
  const renameCurrentValue = options.authoringAction === 'rename';
  return [
    ...menuOptions,
    { divider: true },
    {
      label: renameCurrentValue ? 'Rename…' : 'Add new…',
      value: renameCurrentValue
        ? '__rename_component_variant_value__'
        : '__add_component_variant_value__',
      action: renameCurrentValue
        ? 'rename-component-variant-value'
        : 'add-component-variant-value',
      property: propertyId,
    },
  ];
}

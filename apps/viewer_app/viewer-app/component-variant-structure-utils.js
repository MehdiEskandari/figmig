const DEFAULT_COMPONENT_SET_PADDING = 20;
const DEFAULT_COMPONENT_SET_GAP = 20;

function finiteNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizedNameParts(name) {
  return String(name || 'Component')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
}

export function componentVariantName(propDefs, variantProps) {
  const propNameById = new Map((propDefs || []).map((propDef) => [propDef?.id, propDef?.name]));
  return (variantProps || [])
    .map((variantProp) => {
      const propName = propNameById.get(variantProp?.defId) || variantProp?.defId || '';
      return propName ? `${propName}=${String(variantProp?.value ?? '')}` : '';
    })
    .filter(Boolean)
    .join(', ');
}

export function standaloneComponentVariantBlueprint(sourceName, createId) {
  if (typeof createId !== 'function') {
    throw new TypeError('standaloneComponentVariantBlueprint requires an id factory');
  }
  const parts = normalizedNameParts(sourceName);
  const setName = parts[0] || 'Component';
  const authoredValues = parts.slice(1);
  const propertyCount = Math.max(authoredValues.length, 1);
  const propDefs = Array.from({ length: propertyCount }, (_, index) => ({
    id: createId(),
    name: `Property ${index + 1}`,
    type: 'VARIANT',
    sortPosition: String(index + 1).padStart(4, '0'),
    defaultValue: {
      type: 'STRING',
      boolValue: null,
      symbolId: null,
      text: authoredValues[index] || (index === 0 ? 'Default' : ''),
      numberValue: null,
    },
  }));
  const sourceVariantProps = propDefs.map((propDef, index) => ({
    defId: propDef.id,
    value: authoredValues[index] || (index === 0 ? 'Default' : ''),
  }));
  const addedVariantProps = sourceVariantProps.map((variantProp, index) => ({
    ...variantProp,
    value: index === 0 ? 'Variant2' : variantProp.value,
  }));
  return {
    setName,
    propDefs,
    sourceVariantProps,
    addedVariantProps,
    sourceVariantName: componentVariantName(propDefs, sourceVariantProps),
    addedVariantName: componentVariantName(propDefs, addedVariantProps),
  };
}

export function nextComponentVariantValue(values) {
  const normalized = new Set((values || []).map((value) => String(value || '').trim()).filter(Boolean));
  let suffix = 2;
  while (normalized.has(`Variant${suffix}`)) {
    suffix += 1;
  }
  return `Variant${suffix}`;
}

export function componentSetBoundsForChildren(children, options = {}) {
  const padding = Math.max(finiteNumber(options.padding, DEFAULT_COMPONENT_SET_PADDING), 0);
  const rects = (children || [])
    .map((child) => ({
      x: finiteNumber(child?.x),
      y: finiteNumber(child?.y),
      width: Math.max(finiteNumber(child?.width, 1), 1),
      height: Math.max(finiteNumber(child?.height, 1), 1),
    }));
  if (!rects.length) {
    return null;
  }
  const minX = Math.min(...rects.map((rect) => rect.x));
  const minY = Math.min(...rects.map((rect) => rect.y));
  const maxX = Math.max(...rects.map((rect) => rect.x + rect.width));
  const maxY = Math.max(...rects.map((rect) => rect.y + rect.height));
  return {
    x: minX - padding,
    y: minY - padding,
    width: Math.max(maxX - minX + (padding * 2), 1),
    height: Math.max(maxY - minY + (padding * 2), 1),
    padding,
  };
}

export function nextComponentVariantPlacement(children, source, options = {}) {
  const gap = Math.max(finiteNumber(options.gap, DEFAULT_COMPONENT_SET_GAP), 0);
  const sourceX = finiteNumber(source?.x);
  const sourceY = finiteNumber(source?.y);
  const sourceHeight = Math.max(finiteNumber(source?.height, 1), 1);
  const visibleChildren = (children || []).filter(Boolean);
  const bottom = visibleChildren.length
    ? Math.max(...visibleChildren.map((child) => (
        finiteNumber(child?.y) + Math.max(finiteNumber(child?.height, 1), 1)
      )))
    : sourceY + sourceHeight;
  return {
    x: sourceX,
    y: bottom + gap,
    dx: 0,
    dy: (bottom + gap) - sourceY,
    gap,
  };
}

export const COMPONENT_VARIANT_DEFAULTS = Object.freeze({
  padding: DEFAULT_COMPONENT_SET_PADDING,
  gap: DEFAULT_COMPONENT_SET_GAP,
});

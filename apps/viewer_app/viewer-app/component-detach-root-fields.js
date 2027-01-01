export const DETACHED_INSTANCE_ROOT_PLACEMENT_FIELDS = Object.freeze([
  'constraints',
  'constraintHorizontal',
  'constraintVertical',
  'horizontalConstraint',
  'verticalConstraint',
  'layoutAlign',
  'layoutGrow',
  'layoutPositioning',
  'layoutSizingHorizontal',
  'layoutSizingVertical',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
]);

function clonePlacementValue(value) {
  if (Array.isArray(value)) {
    return value.map(clonePlacementValue);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, clonePlacementValue(entry)]),
    );
  }
  return value;
}

export function detachedInstanceRootWithPlacementFields(materializedRoot, instance) {
  if (!materializedRoot || !instance) {
    return materializedRoot;
  }
  const next = { ...materializedRoot };
  DETACHED_INSTANCE_ROOT_PLACEMENT_FIELDS.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(instance, field)) {
      next[field] = clonePlacementValue(instance[field]);
    } else {
      delete next[field];
    }
  });
  return next;
}

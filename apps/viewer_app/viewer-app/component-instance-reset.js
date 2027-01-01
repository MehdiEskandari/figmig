export function componentInstanceHasResettableOverrides(node) {
  return !!(
    String(node?.type || '').trim().toUpperCase() === 'INSTANCE'
    && (
      (Array.isArray(node?.componentPropAssignments) && node.componentPropAssignments.length)
      || (Array.isArray(node?.instanceOverrides) && node.instanceOverrides.length)
    )
  );
}

export function componentInstanceWithResetOverrides(node) {
  if (!componentInstanceHasResettableOverrides(node)) {
    return node;
  }
  return {
    ...node,
    componentPropAssignments: [],
    instanceOverrides: [],
  };
}

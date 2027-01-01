export function selectionUsesPeerChrome({
  entries = [],
  nodeById,
  isVariantNode,
  isComponentSetNode,
} = {}) {
  if (!Array.isArray(entries) || entries.length <= 1) {
    return false;
  }
  // Layers focus routes keyboard navigation; it does not remove the normal
  // multi-selection transform carrier. Only a proven peer family owns peers.
  if (
    !nodeById?.get
    || typeof isVariantNode !== 'function'
    || typeof isComponentSetNode !== 'function'
  ) {
    return false;
  }
  const nodes = entries.map((entry) => entry?.node || null);
  const parentId = String(nodes[0]?.parentId || '');
  if (
    !parentId
    || !isComponentSetNode(nodeById.get(parentId))
  ) {
    return false;
  }
  return nodes.every((node) => (
    isVariantNode(node)
    && String(node?.parentId || '') === parentId
  ));
}

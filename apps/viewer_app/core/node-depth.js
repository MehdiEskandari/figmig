export function createNodeDepthUtils({ getNodeById, depthCache = new Map() }) {
  const nodeDepth = (nodeId) => {
    if (depthCache.has(nodeId)) {
      return depthCache.get(nodeId);
    }
    const node = getNodeById(nodeId);
    if (!node || !node.parentId || node.parentId === node.pageId) {
      depthCache.set(nodeId, 0);
      return 0;
    }
    const value = nodeDepth(node.parentId) + 1;
    depthCache.set(nodeId, value);
    return value;
  };

  return {
    nodeDepth,
  };
}

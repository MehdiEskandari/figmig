export function createNodeOrderUtils({ getNodeById, orderPathCache = new Map() }) {
  if (typeof getNodeById !== 'function') {
    throw new TypeError('createNodeOrderUtils requires getNodeById');
  }

  const comparePositionValue = (left, right) => {
    if (left && right && left !== right) {
      return left < right ? -1 : 1;
    }
    if (left && !right) {
      return -1;
    }
    if (!left && right) {
      return 1;
    }
    return 0;
  };

  const nodeOrderPath = (nodeId) => {
    if (orderPathCache.has(nodeId)) {
      return orderPathCache.get(nodeId);
    }
    const node = getNodeById(nodeId);
    if (!node) {
      return [];
    }
    const prefix = node.parentId && node.parentId !== node.pageId
      ? nodeOrderPath(node.parentId)
      : [];
    const segment = node.parentPosition || `idx:${String(node.index ?? 0).padStart(8, '0')}`;
    const path = prefix.concat(segment);
    orderPathCache.set(nodeId, path);
    return path;
  };

  const orderPathForNode = (node) => {
    if (!node) {
      return [];
    }
    if (Array.isArray(node.virtualOrderPath)) {
      return node.virtualOrderPath;
    }
    return nodeOrderPath(node.id);
  };

  const compareNodeTreeOrder = (left, right) => {
    if (!left || !right) {
      return 0;
    }
    const leftPath = orderPathForNode(left);
    const rightPath = orderPathForNode(right);
    const length = Math.min(leftPath.length, rightPath.length);
    for (let index = 0; index < length; index += 1) {
      const value = comparePositionValue(leftPath[index], rightPath[index]);
      if (value) {
        return value;
      }
    }
    return (
      (leftPath.length - rightPath.length) ||
      ((left.index ?? 0) - (right.index ?? 0)) ||
      ((left.y ?? 0) - (right.y ?? 0)) ||
      ((left.x ?? 0) - (right.x ?? 0))
    );
  };

  const renderOrderComparatorWithAncestorPriority = (nodesByIdMap, options = {}) => {
    const reverseChildrenForNode = typeof options.reverseChildrenForNode === 'function'
      ? options.reverseChildrenForNode
      : null;
    const ancestorChainCache = new Map();
    const ancestorIdSetCache = new Map();
    const resolveNode = (nodeId) => {
      if (!nodeId) {
        return null;
      }
      return nodesByIdMap?.get(nodeId) || getNodeById(nodeId) || null;
    };

    const isDescendantOf = (node, ancestorId) => {
      if (!node || !ancestorId) {
        return false;
      }
      // Sorting calls this predicate many times for the same wide decoded
      // records. Build each ancestry chain once and reuse its id set instead of
      // walking parent links and allocating a Set on every comparison.
      ancestorChain(node);
      return ancestorIdSetCache.get(node.id)?.has(ancestorId) === true
        && node.id !== ancestorId;
    };

    const ancestorChain = (node) => {
      if (ancestorChainCache.has(node?.id)) {
        return ancestorChainCache.get(node.id);
      }
      const chain = [];
      const seen = new Set();
      let cursor = node;
      while (cursor && !seen.has(cursor.id)) {
        chain.push(cursor);
        seen.add(cursor.id);
        cursor = cursor.parentId ? resolveNode(cursor.parentId) : null;
      }
      if (node?.id) {
        ancestorChainCache.set(node.id, chain);
        ancestorIdSetCache.set(node.id, new Set(chain.map((entry) => entry.id)));
      }
      return chain;
    };

    const sharedPaintParent = (left, right) => {
      const leftChain = ancestorChain(left);
      const rightChain = ancestorChain(right);
      const rightIds = ancestorIdSetCache.get(right?.id)
        || new Set(rightChain.map((node) => node.id));
      return leftChain.find((node) => rightIds.has(node.id)) || null;
    };

    return (left, right) => {
      if (!left || !right) {
        return 0;
      }
      if (isDescendantOf(left, right.id)) {
        return 1;
      }
      if (isDescendantOf(right, left.id)) {
        return -1;
      }
      const treeOrder = compareNodeTreeOrder(left, right);
      if (!treeOrder) {
        return treeOrder;
      }
      if (!reverseChildrenForNode) {
        return treeOrder;
      }
      const paintParent = sharedPaintParent(left, right);
      return paintParent && reverseChildrenForNode(paintParent) ? -treeOrder : treeOrder;
    };
  };

  return {
    compareNodeTreeOrder,
    renderOrderComparatorWithAncestorPriority,
    orderPathForNode,
    comparePositionValue,
  };
}

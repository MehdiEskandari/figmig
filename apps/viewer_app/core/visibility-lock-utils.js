export function createVisibilityLockUtils({
  getNodeById,
  getPages = () => [],
  sortPagesLikeFigma = (pages) => pages,
  resolveNodeVariablePaints = (node) => node,
}) {
  if (typeof getNodeById !== 'function') {
    throw new TypeError('createVisibilityLockUtils requires getNodeById');
  }

  const isUserVisiblePage = (page) => {
    if (!page?.id || page.visible === false) {
      return false;
    }
    const pageNode = getNodeById(page.id);
    return pageNode ? pageNode.visible !== false : true;
  };

  const userVisiblePages = () => sortPagesLikeFigma(
    (getPages() || []).filter((page) => isUserVisiblePage(page)),
    {
      resolvePagePosition: (page) => (
        page?.parentPosition
        ?? getNodeById(page?.id)?.parentPosition
        ?? ''
      ),
    },
  );

  const nodeWithResolvedVisibility = (node) => (
    Array.isArray(node?.variableBindings)
    && node.variableBindings.some((binding) => binding?.field === 'VISIBLE')
      ? resolveNodeVariablePaints(node)
      : node
  );

  const nodeVisibilityState = (node) => {
    if (!node) {
      return {
        directVisible: false,
        inheritedVisible: false,
        effectiveVisible: false,
        hiddenAncestorId: null,
      };
    }
    const resolvedNode = nodeWithResolvedVisibility(node);
    const directVisible = resolvedNode.visible !== false;
    if (!directVisible) {
      return {
        directVisible,
        inheritedVisible: true,
        effectiveVisible: false,
        hiddenAncestorId: resolvedNode.id || null,
      };
    }
    if (!getNodeById(resolvedNode.id) && resolvedNode.originInstanceId) {
      const ownerState = nodeVisibilityState(getNodeById(resolvedNode.originInstanceId));
      return {
        directVisible,
        inheritedVisible: ownerState.effectiveVisible,
        effectiveVisible: ownerState.effectiveVisible,
        hiddenAncestorId: ownerState.hiddenAncestorId,
      };
    }
    const seen = new Set([resolvedNode.id]);
    let parentId = resolvedNode.parentId || null;
    let guard = 0;
    while (parentId && guard++ < 128) {
      if (seen.has(parentId)) {
        break;
      }
      seen.add(parentId);
      const parent = nodeWithResolvedVisibility(getNodeById(parentId));
      if (!parent) {
        break;
      }
      if (parent.visible === false) {
        return {
          directVisible,
          inheritedVisible: false,
          effectiveVisible: false,
          hiddenAncestorId: parent.id,
        };
      }
      parentId = parent.parentId || null;
    }
    return {
      directVisible,
      inheritedVisible: true,
      effectiveVisible: true,
      hiddenAncestorId: null,
    };
  };

  const nodeEffectivelyVisible = (node) => nodeVisibilityState(node).effectiveVisible;

  const nodeLockState = (node) => {
    if (!node) {
      return {
        directLocked: false,
        inheritedLocked: false,
        effectiveLocked: false,
        lockedAncestorId: null,
      };
    }
    const directLocked = node.locked === true;
    if (directLocked) {
      return {
        directLocked,
        inheritedLocked: false,
        effectiveLocked: true,
        lockedAncestorId: node.id || null,
      };
    }
    if (!getNodeById(node.id) && node.originInstanceId) {
      const ownerState = nodeLockState(getNodeById(node.originInstanceId));
      return {
        directLocked,
        inheritedLocked: ownerState.effectiveLocked,
        effectiveLocked: ownerState.effectiveLocked,
        lockedAncestorId: ownerState.lockedAncestorId,
      };
    }
    const seen = new Set([node.id]);
    let parentId = node.parentId || null;
    let guard = 0;
    while (parentId && guard++ < 128) {
      if (seen.has(parentId)) {
        break;
      }
      seen.add(parentId);
      const parent = getNodeById(parentId);
      if (!parent) {
        break;
      }
      if (parent.locked === true) {
        return {
          directLocked,
          inheritedLocked: true,
          effectiveLocked: true,
          lockedAncestorId: parent.id,
        };
      }
      parentId = parent.parentId || null;
    }
    return {
      directLocked,
      inheritedLocked: false,
      effectiveLocked: false,
      lockedAncestorId: null,
    };
  };

  const nodeEffectivelyLocked = (node) => nodeLockState(node).effectiveLocked;

  const layerNodeVisibilityState = (node, lookup = null) => {
    if (!node) {
      return {
        directVisible: false,
        inheritedVisible: false,
        effectiveVisible: false,
        hiddenAncestorId: null,
      };
    }
    const resolvedNode = nodeWithResolvedVisibility(node);
    const directVisible = resolvedNode.visible !== false;
    if (!directVisible) {
      return {
        directVisible,
        inheritedVisible: true,
        effectiveVisible: false,
        hiddenAncestorId: resolvedNode.id || null,
      };
    }
    const resolveLookupNode = (nodeId) => {
      if (lookup?.get) {
        const item = lookup.get(nodeId);
        if (item) {
          return item;
        }
      }
      return getNodeById(nodeId);
    };
    const seen = new Set([resolvedNode.id]);
    let parentId = resolvedNode.parentId || null;
    let guard = 0;
    while (parentId && guard++ < 128) {
      if (seen.has(parentId)) {
        break;
      }
      seen.add(parentId);
      const parent = nodeWithResolvedVisibility(resolveLookupNode(parentId));
      if (!parent) {
        break;
      }
      if (parent.visible === false) {
        return {
          directVisible,
          inheritedVisible: false,
          effectiveVisible: false,
          hiddenAncestorId: parent.id,
        };
      }
      parentId = parent.parentId || null;
    }
    return {
      directVisible,
      inheritedVisible: true,
      effectiveVisible: true,
      hiddenAncestorId: null,
    };
  };

  const layerNodeLockState = (node, lookup = null) => {
    if (!node) {
      return {
        directLocked: false,
        inheritedLocked: false,
        effectiveLocked: false,
        lockedAncestorId: null,
      };
    }
    const directLocked = node.locked === true;
    if (directLocked) {
      return {
        directLocked,
        inheritedLocked: false,
        effectiveLocked: true,
        lockedAncestorId: node.id || null,
      };
    }
    const resolveLookupNode = (nodeId) => {
      if (lookup?.get) {
        const item = lookup.get(nodeId);
        if (item) {
          return item;
        }
      }
      return getNodeById(nodeId);
    };
    const seen = new Set([node.id]);
    let parentId = node.parentId || null;
    let guard = 0;
    while (parentId && guard++ < 128) {
      if (seen.has(parentId)) {
        break;
      }
      seen.add(parentId);
      const parent = resolveLookupNode(parentId);
      if (!parent) {
        break;
      }
      if (parent.locked === true) {
        return {
          directLocked,
          inheritedLocked: true,
          effectiveLocked: true,
          lockedAncestorId: parent.id,
        };
      }
      parentId = parent.parentId || null;
    }
    return {
      directLocked,
      inheritedLocked: false,
      effectiveLocked: false,
      lockedAncestorId: null,
    };
  };

  return {
    isUserVisiblePage,
    userVisiblePages,
    nodeWithResolvedVisibility,
    nodeVisibilityState,
    nodeEffectivelyVisible,
    nodeLockState,
    nodeEffectivelyLocked,
    layerNodeVisibilityState,
    layerNodeLockState,
  };
}

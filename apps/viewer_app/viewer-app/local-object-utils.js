export function createLocalObjectUtils({
  state,
  nodeById,
  nodeDepth,
  layerTreeLocalId,
  setLocalObjects,
  currentPage,
}) {
  function sanitizeLocalObjectParentId(parentId, objectId = '') {
    const normalized = typeof parentId === 'string' ? parentId.trim() : '';
    return normalized && normalized !== objectId ? normalized : null;
  }

  function localObjectForId(objectId) {
    return (state.localObjects || []).find((item) => item.id === objectId) || null;
  }

  function localObjectAcceptsChildren(item) {
    return !!item && ['frame', 'section', 'slice'].includes(item.kind);
  }

  function documentNodeAcceptsLocalChildren(node) {
    return !!node && ['FRAME', 'GROUP', 'SECTION', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'].includes(node.type);
  }

  function localObjectLookupForPage(pageId) {
    return new Map(
      (state.localObjects || [])
        .filter((item) => item.pageId === pageId)
        .map((item) => [item.id, item]),
    );
  }

  function localObjectBranchIds(rootId, objects = state.localObjects) {
    if (!rootId) {
      return [];
    }
    const childrenByParentId = new Map();
    (objects || []).forEach((item) => {
      const parentId = sanitizeLocalObjectParentId(item?.parentId, item?.id || '') || '';
      if (!childrenByParentId.has(parentId)) {
        childrenByParentId.set(parentId, []);
      }
      childrenByParentId.get(parentId).push(item.id);
    });
    const branchIds = [];
    const seen = new Set();
    const queue = [rootId];
    while (queue.length) {
      const nextId = queue.shift();
      if (!nextId || seen.has(nextId)) {
        continue;
      }
      seen.add(nextId);
      branchIds.push(nextId);
      for (const childId of childrenByParentId.get(nextId) || []) {
        queue.push(childId);
      }
    }
    return branchIds;
  }

  function removeLocalObjectBranch(objectId) {
    const branchIds = new Set(localObjectBranchIds(objectId));
    if (!branchIds.size) {
      return false;
    }
    if (typeof setLocalObjects !== 'function') {
      return false;
    }
    setLocalObjects((state.localObjects || []).filter((item) => !branchIds.has(item.id)));
    return true;
  }

  function localObjectEffectivelyVisible(item, localLookup = null) {
    if (!item || item.visible === false) {
      return false;
    }
    const lookup = localLookup || localObjectLookupForPage(item.pageId);
    let parentId = sanitizeLocalObjectParentId(item.parentId, item.id);
    const seen = new Set([item.id]);
    while (parentId) {
      if (seen.has(parentId)) {
        break;
      }
      seen.add(parentId);
      const localParent = lookup.get(parentId);
      if (localParent) {
        if (localParent.visible === false) {
          return false;
        }
        parentId = sanitizeLocalObjectParentId(localParent.parentId, localParent.id);
        continue;
      }
      let documentParent = nodeById.get(parentId) || null;
      while (documentParent) {
        if (documentParent.visible === false) {
          return false;
        }
        documentParent = documentParent.parentId ? nodeById.get(documentParent.parentId) : null;
      }
      break;
    }
    return true;
  }

  function localObjectEffectivelyLocked(item, localLookup = null) {
    if (!item) {
      return false;
    }
    if (item.locked === true) {
      return true;
    }
    const lookup = localLookup || localObjectLookupForPage(item.pageId);
    let parentId = sanitizeLocalObjectParentId(item.parentId, item.id);
    const seen = new Set([item.id]);
    while (parentId) {
      if (seen.has(parentId)) {
        break;
      }
      seen.add(parentId);
      const localParent = lookup.get(parentId);
      if (localParent) {
        if (localParent.locked === true) {
          return true;
        }
        parentId = sanitizeLocalObjectParentId(localParent.parentId, localParent.id);
        continue;
      }
      let documentParent = nodeById.get(parentId) || null;
      while (documentParent) {
        if (documentParent.locked === true) {
          return true;
        }
        documentParent = documentParent.parentId ? nodeById.get(documentParent.parentId) : null;
      }
      break;
    }
    return false;
  }

  function localObjectSelectableForMove(item, localLookup = null) {
    return !!(
      item &&
      localObjectEffectivelyVisible(item, localLookup) &&
      !localObjectEffectivelyLocked(item, localLookup)
    );
  }

  function localObjectContainerDepth(item, localLookup = null) {
    if (!item) {
      return 0;
    }
    const lookup = localLookup || localObjectLookupForPage(item.pageId);
    const seen = new Set([item.id]);
    let depth = 0;
    let parentId = sanitizeLocalObjectParentId(item.parentId, item.id);
    while (parentId) {
      if (seen.has(parentId)) {
        break;
      }
      seen.add(parentId);
      const localParent = lookup.get(parentId);
      if (localParent) {
        depth += 1;
        parentId = sanitizeLocalObjectParentId(localParent.parentId, localParent.id);
        continue;
      }
      const documentParent = nodeById.get(parentId);
      if (documentParent) {
        depth += nodeDepth(documentParent.id) + 1;
      }
      break;
    }
    return depth;
  }

  function resolvedLocalObjectLayerParentId(item, page = currentPage ? currentPage() : null, localLookup = null) {
    const parentId = sanitizeLocalObjectParentId(item?.parentId, item?.id || '');
    const pageId = page?.id || item?.pageId || '';
    if (!parentId || !pageId) {
      return null;
    }
    const lookup = localLookup || localObjectLookupForPage(pageId);
    const localParent = lookup.get(parentId);
    if (localParent && localParent.pageId === pageId && localObjectAcceptsChildren(localParent)) {
      return layerTreeLocalId(localParent.id);
    }
    const documentParent = nodeById.get(parentId);
    return documentParent && documentParent.pageId === pageId && documentNodeAcceptsLocalChildren(documentParent)
      ? documentParent.id
      : null;
  }

  return {
    sanitizeLocalObjectParentId,
    localObjectForId,
    localObjectAcceptsChildren,
    documentNodeAcceptsLocalChildren,
    localObjectLookupForPage,
    localObjectBranchIds,
    removeLocalObjectBranch,
    localObjectEffectivelyVisible,
    localObjectEffectivelyLocked,
    localObjectSelectableForMove,
    localObjectContainerDepth,
    resolvedLocalObjectLayerParentId,
  };
}

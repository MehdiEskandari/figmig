export function createParentResolutionUtils({
  state,
  nodeById,
  pageNodeIds,
  normalizedInteractionRect,
  rectContainsRect,
  rectArea,
  worldRectForItem,
  displayRectForNode,
  localObjectLookupForPage,
  localObjectAcceptsChildren,
  localObjectEffectivelyVisible,
  localObjectContainerDepth,
  documentNodeAcceptsLocalChildren,
  nodeEffectivelyVisible,
  nodeDepth,
}) {
  function containmentRect(sourceRect) {
    const normalized = normalizedInteractionRect(sourceRect);
    return normalized ? {
      x: normalized.x,
      y: normalized.y,
      width: normalized.w,
      height: normalized.h,
    } : null;
  }

  function sortParentCandidates(left, right) {
    const areaDelta = left.area - right.area;
    if (Math.abs(areaDelta) > 0.01) {
      return areaDelta;
    }
    const depthDelta = right.depth - left.depth;
    if (depthDelta) {
      return depthDelta;
    }
    if (left.kind && right.kind && left.kind !== right.kind) {
      return left.kind === 'local' ? -1 : 1;
    }
    return right.order - left.order;
  }

  function bestLocalObjectParentIdForRect(pageId, rect, options = {}) {
    const targetRect = containmentRect(rect);
    if (!pageId || !targetRect) {
      return null;
    }
    const excludeId = options.excludeId || '';
    const localLookup = localObjectLookupForPage(pageId);
    const candidates = [];

    (state.localObjects || [])
      .filter((item) => (
        item.pageId === pageId &&
        item.id !== excludeId &&
        localObjectAcceptsChildren(item) &&
        localObjectEffectivelyVisible(item, localLookup)
      ))
      .forEach((item, index) => {
        const bounds = containmentRect(worldRectForItem(item));
        if (!rectContainsRect(bounds, targetRect, 0.5)) {
          return;
        }
        candidates.push({
          id: item.id,
          kind: 'local',
          area: rectArea(bounds),
          depth: localObjectContainerDepth(item, localLookup),
          order: index,
        });
      });

    (pageNodeIds.get(pageId) || [])
      .map((nodeId) => nodeById.get(nodeId))
      .filter((node) => (
        documentNodeAcceptsLocalChildren(node) &&
        nodeEffectivelyVisible(node)
      ))
      .forEach((node, index) => {
        const bounds = containmentRect(displayRectForNode(node));
        if (!rectContainsRect(bounds, targetRect, 0.5)) {
          return;
        }
        candidates.push({
          id: node.id,
          kind: 'document',
          area: rectArea(bounds),
          depth: nodeDepth(node.id),
          order: index,
        });
      });

    candidates.sort(sortParentCandidates);
    return candidates[0]?.id || null;
  }

  function bestDocumentParentIdForRect(pageId, rect, options = {}) {
    const targetRect = containmentRect(rect);
    if (!pageId || !targetRect) {
      return pageId || null;
    }
    const excludeId = options.excludeId || '';
    const candidates = (pageNodeIds.get(pageId) || [])
      .map((nodeId, index) => ({ node: nodeById.get(nodeId), index }))
      .filter(({ node }) => (
        node &&
        node.id !== excludeId &&
        documentNodeAcceptsLocalChildren(node) &&
        nodeEffectivelyVisible(node)
      ))
      .map(({ node, index }) => {
        const bounds = containmentRect(displayRectForNode(node));
        return bounds ? {
          id: node.id,
          area: rectArea(bounds),
          depth: nodeDepth(node.id),
          order: index,
          bounds,
        } : null;
      })
      .filter((entry) => entry && rectContainsRect(entry.bounds, targetRect, 0.5))
      .sort(sortParentCandidates);
    return candidates[0]?.id || pageId;
  }

  function bestSceneParentForRect(pageId, rect, options = {}) {
    const targetRect = containmentRect(rect);
    if (!pageId || !targetRect) {
      return pageId ? { id: pageId, owner: 'document' } : null;
    }
    const excludeId = options.excludeId || '';
    const localLookup = localObjectLookupForPage(pageId);
    const candidates = [];

    (state.localObjects || [])
      .filter((item) => (
        item.pageId === pageId &&
        item.id !== excludeId &&
        localObjectAcceptsChildren(item) &&
        localObjectEffectivelyVisible(item, localLookup)
      ))
      .forEach((item, index) => {
        const bounds = containmentRect(worldRectForItem(item));
        if (!rectContainsRect(bounds, targetRect, 0.5)) return;
        candidates.push({
          id: item.id,
          owner: 'local',
          kind: 'local',
          area: rectArea(bounds),
          depth: localObjectContainerDepth(item, localLookup),
          order: index,
        });
      });

    (pageNodeIds.get(pageId) || [])
      .map((nodeId) => nodeById.get(nodeId))
      .filter((node) => (
        node &&
        node.id !== excludeId &&
        documentNodeAcceptsLocalChildren(node) &&
        nodeEffectivelyVisible(node)
      ))
      .forEach((node, index) => {
        const bounds = containmentRect(displayRectForNode(node));
        if (!rectContainsRect(bounds, targetRect, 0.5)) return;
        candidates.push({
          id: node.id,
          owner: 'document',
          kind: 'document',
          area: rectArea(bounds),
          depth: nodeDepth(node.id),
          order: index,
        });
      });

    candidates.sort(sortParentCandidates);
    const best = candidates[0];
    return best
      ? { id: best.id, owner: best.owner }
      : { id: pageId, owner: 'document' };
  }

  return {
    bestLocalObjectParentIdForRect,
    bestDocumentParentIdForRect,
    bestSceneParentForRect,
  };
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizedRect(value) {
  if (!value || typeof value !== 'object') return null;
  const x = finiteNumber(value.x);
  const y = finiteNumber(value.y);
  const width = finiteNumber(value.width ?? value.w);
  const height = finiteNumber(value.height ?? value.h);
  if (x == null || y == null || width == null || height == null || width < 0 || height < 0) {
    return null;
  }
  return { x, y, width, height };
}

export function intersectSceneRects(leftValue, rightValue) {
  const left = normalizedRect(leftValue);
  const right = normalizedRect(rightValue);
  if (!left) return right ? { ...right } : null;
  if (!right) return { ...left };
  const x = Math.max(left.x, right.x);
  const y = Math.max(left.y, right.y);
  const rightEdge = Math.min(left.x + left.width, right.x + right.width);
  const bottomEdge = Math.min(left.y + left.height, right.y + right.height);
  if (rightEdge <= x || bottomEdge <= y) return null;
  return {
    x,
    y,
    width: rightEdge - x,
    height: bottomEdge - y,
  };
}

function defaultDocumentAnchorId(sceneNode) {
  return sceneNode?.sourceNode?.originInstanceId
    || sceneNode?.sourceNode?.layerSelectionTargetId
    || sceneNode?.sourceId
    || sceneNode?.interactionSourceId
    || sceneNode?.sourceNode?.id
    || '';
}

function localSceneNodes(adapted) {
  if (Array.isArray(adapted)) return adapted.filter(Boolean);
  return adapted ? [adapted] : [];
}

/**
 * Projects an owner-qualified hierarchy into one bottom-to-top scene paint list.
 * Document nodes remain grouped by their hierarchy anchor while committed local
 * records are adapted at their exact sibling slot.
 */
export function projectMixedSceneHierarchy(options = {}) {
  const hierarchy = options.hierarchyModel;
  const documentSceneNodes = Array.isArray(options.documentSceneNodes)
    ? options.documentSceneNodes.filter(Boolean)
    : [];
  const adaptLocalRecord = typeof options.adaptLocalRecord === 'function'
    ? options.adaptLocalRecord
    : () => null;
  const documentAnchorId = typeof options.documentAnchorId === 'function'
    ? options.documentAnchorId
    : defaultDocumentAnchorId;
  const clipRectForEntry = typeof options.clipRectForEntry === 'function'
    ? options.clipRectForEntry
    : () => null;
  const paintChildKeys = typeof options.paintChildKeys === 'function'
    ? options.paintChildKeys
    : (_entry, childKeys) => childKeys;

  if (!hierarchy || typeof hierarchy.entry !== 'function' || typeof hierarchy.childKeys !== 'function') {
    return {
      sceneNodes: documentSceneNodes.map((sceneNode, sortOrder) => ({ ...sceneNode, sortOrder })),
      committedLocalIds: new Set(),
    };
  }

  const documentGroups = new Map();
  documentSceneNodes.forEach((sceneNode, sourceIndex) => {
    const anchorId = documentAnchorId(sceneNode, sourceIndex);
    if (anchorId == null || anchorId === '') return;
    const key = String(anchorId);
    if (!documentGroups.has(key)) documentGroups.set(key, []);
    documentGroups.get(key).push({ sceneNode, sourceIndex });
  });

  const claimedDocumentIndices = new Set();
  const committedLocalIds = new Set();
  const projected = [];
  const visiting = new Set();

  const appendSceneNode = (sceneNode) => {
    projected.push({ ...sceneNode, sortOrder: projected.length });
  };

  const visit = (key, inheritedClipRect) => {
    if (!key || visiting.has(key)) return;
    const entry = hierarchy.entry(key);
    if (!entry) return;
    visiting.add(key);

    if (entry.owner === 'document') {
      const group = documentGroups.get(String(entry.id)) || [];
      group.forEach(({ sceneNode, sourceIndex }) => {
        claimedDocumentIndices.add(sourceIndex);
        appendSceneNode(sceneNode);
      });
    } else if (entry.owner === 'local') {
      const adaptedNodes = localSceneNodes(adaptLocalRecord(entry.record, {
        entry,
        key,
        inheritedClipRect: inheritedClipRect ? { ...inheritedClipRect } : null,
      }));
      adaptedNodes.forEach((sceneNode) => {
        const baseVisibleBounds = normalizedRect(sceneNode.visibleWorldBounds)
          || normalizedRect(sceneNode.worldBounds);
        const visibleWorldBounds = inheritedClipRect
          ? intersectSceneRects(baseVisibleBounds, inheritedClipRect)
          : baseVisibleBounds;
        appendSceneNode({ ...sceneNode, visibleWorldBounds });
      });
      if (adaptedNodes.length) committedLocalIds.add(String(entry.id));
    }

    const ownClipRect = normalizedRect(clipRectForEntry(entry, {
      key,
      inheritedClipRect: inheritedClipRect ? { ...inheritedClipRect } : null,
    }));
    const descendantClipRect = ownClipRect
      ? intersectSceneRects(inheritedClipRect, ownClipRect)
      : inheritedClipRect;
    const structuralChildKeys = hierarchy.childKeys(key);
    const orderedChildKeys = paintChildKeys(entry, structuralChildKeys.slice());
    (Array.isArray(orderedChildKeys) ? orderedChildKeys : structuralChildKeys)
      .forEach((childKey) => visit(childKey, descendantClipRect));
    visiting.delete(key);
  };

  hierarchy.childKeys('').forEach((key) => visit(key, null));

  documentSceneNodes.forEach((sceneNode, sourceIndex) => {
    if (!claimedDocumentIndices.has(sourceIndex)) appendSceneNode(sceneNode);
  });

  return { sceneNodes: projected, committedLocalIds };
}

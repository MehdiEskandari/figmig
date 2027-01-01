function cloneStartingPoint(value, cloneValue) {
  if (typeof cloneValue === 'function') {
    return cloneValue(value);
  }
  return structuredClone(value);
}

export function prototypeFlowStartingPointDropDestinationId({
  sourceNodeId = '',
  hitNodeId = '',
  pageId = '',
  getNodeById,
} = {}) {
  const sourceId = String(sourceNodeId || '');
  const targetPageId = String(pageId || '');
  let nodeId = String(hitNodeId || '');
  if (!sourceId || !targetPageId || !nodeId || typeof getNodeById !== 'function') {
    return '';
  }
  const visited = new Set();
  while (nodeId && !visited.has(nodeId)) {
    visited.add(nodeId);
    const node = getNodeById(nodeId);
    if (!node?.id) return '';
    if (String(node.parentId || '') === targetPageId) {
      return (
        String(node.type || '').toUpperCase() === 'FRAME'
        && String(node.pageId || targetPageId) === targetPageId
        && String(node.id) !== sourceId
      )
        ? String(node.id)
        : '';
    }
    nodeId = String(node.parentId || '');
  }
  return '';
}

export function prototypeFlowStartingPointMoveRecords(
  source,
  destination,
  { cloneValue } = {},
) {
  if (
    !source?.id
    || !destination?.id
    || String(source.id) === String(destination.id)
    || !source.prototypeStartingPoint
    || typeof source.prototypeStartingPoint !== 'object'
  ) {
    return null;
  }
  const sourceAfter = { ...source };
  delete sourceAfter.prototypeStartingPoint;
  return {
    sourceAfter,
    destinationAfter: {
      ...destination,
      prototypeStartingPoint: cloneStartingPoint(
        source.prototypeStartingPoint,
        cloneValue,
      ),
    },
  };
}

export function prototypeFirstFlowStartingPointOwner({
  sourceNode,
  page,
  startingPoints = [],
  getNodeById = () => null,
} = {}) {
  if (
    !sourceNode?.id
    || !page?.id
    || (Array.isArray(startingPoints) && startingPoints.length > 0)
  ) {
    return null;
  }
  let cursor = sourceNode;
  const seen = new Set();
  while (cursor?.id && !seen.has(String(cursor.id))) {
    seen.add(String(cursor.id));
    if (
      String(cursor.parentId || '') === String(page.id)
      && String(cursor.type || '').toUpperCase() === 'FRAME'
    ) {
      return cursor;
    }
    cursor = cursor.parentId ? getNodeById(String(cursor.parentId)) : null;
  }
  return null;
}

export function prototypeNodeWithFlowStartingPoint(node, name = 'Flow 1') {
  if (
    !node?.id
    || (node.prototypeStartingPoint && typeof node.prototypeStartingPoint === 'object')
  ) {
    return node;
  }
  const normalizedName = String(name || '').trim() || 'Flow 1';
  return {
    ...node,
    prototypeStartingPoint: {
      name: normalizedName,
    },
  };
}

export function prototypeFlowStartingPointWithName(node, name) {
  if (
    !node?.id
    || !node.prototypeStartingPoint
    || typeof node.prototypeStartingPoint !== 'object'
  ) {
    return node;
  }
  const normalizedName = String(name || '').trim();
  const currentName = String(node.prototypeStartingPoint.name || '').trim();
  if (!normalizedName || normalizedName === currentName) {
    return node;
  }
  return {
    ...node,
    prototypeStartingPoint: {
      ...node.prototypeStartingPoint,
      name: normalizedName,
    },
  };
}

export function prototypeFlowRenameCommitNodeId(activeNodeId, inputNodeId) {
  const active = String(activeNodeId || '').trim();
  const input = String(inputNodeId || '').trim();
  return active && input === active ? active : '';
}

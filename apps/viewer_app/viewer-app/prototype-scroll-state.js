function normalizedLayerName(value) {
  return String(value ?? '').normalize('NFC');
}

export function prototypeTopLevelFrameScrollMatchKey(name) {
  const normalized = normalizedLayerName(name);
  if (!normalized) {
    return '';
  }
  const slashIndex = normalized.indexOf('/');
  if (slashIndex < 0) {
    return JSON.stringify(['exact', normalized]);
  }
  const prefix = normalized.slice(0, slashIndex).trim();
  return prefix
    ? JSON.stringify(['prefix', prefix])
    : JSON.stringify(['exact', normalized]);
}

function sameNameSiblingOrdinal(node, parent, getSiblingNodes) {
  if (!parent || typeof getSiblingNodes !== 'function') {
    return 0;
  }
  const nodeId = String(node?.id ?? '');
  const name = normalizedLayerName(node?.name);
  let ordinal = 0;
  for (const sibling of getSiblingNodes(parent) || []) {
    if (String(sibling?.id ?? '') === nodeId) {
      return ordinal;
    }
    if (normalizedLayerName(sibling?.name) === name) {
      ordinal += 1;
    }
  }
  return ordinal;
}

export function prototypeScrollStatePathKey(
  node,
  {
    getParentNode,
    getSiblingNodes,
  } = {},
) {
  if (!node || typeof getParentNode !== 'function') {
    return '';
  }
  const path = [];
  const seen = new Set();
  let cursor = node;
  let topLevelFrame = null;

  while (cursor) {
    const cursorId = String(cursor.id ?? '');
    if (!cursorId || seen.has(cursorId)) {
      return '';
    }
    seen.add(cursorId);
    const parent = getParentNode(cursor) || null;
    const parentType = String(parent?.type ?? '').toUpperCase();
    if (!parent || parentType === 'CANVAS' || parentType === 'DOCUMENT') {
      topLevelFrame = cursor;
      break;
    }
    const name = normalizedLayerName(cursor.name);
    if (!name) {
      return '';
    }
    path.push([
      name,
      sameNameSiblingOrdinal(cursor, parent, getSiblingNodes),
    ]);
    cursor = parent;
  }

  const frameKey = prototypeTopLevelFrameScrollMatchKey(topLevelFrame?.name);
  if (!frameKey) {
    return '';
  }
  path.reverse();
  return JSON.stringify(['prototype-scroll-state-v1', frameKey, path]);
}

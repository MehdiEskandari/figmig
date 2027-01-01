export function normalizeUrlImportCoordinates(payload) {
  if (!payload || payload.sourceKind !== 'url-import' || payload?.meta?.urlImport?.coordinateSpace !== 'local') {
    return payload;
  }
  const nodes = Array.isArray(payload.nodes) ? payload.nodes : [];
  if (!nodes.length) {
    return payload;
  }
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const resolved = new Map();
  function resolveNodeWorldPosition(node) {
    if (!node?.id) {
      return { x: Number(node?.x) || 0, y: Number(node?.y) || 0 };
    }
    if (resolved.has(node.id)) {
      return resolved.get(node.id);
    }
    const parent = node.parentId ? nodeById.get(node.parentId) : null;
    if (!parent || !String(parent.id || '').startsWith('url-box:')) {
      const point = { x: Number(node.x) || 0, y: Number(node.y) || 0 };
      resolved.set(node.id, point);
      return point;
    }
    const parentPoint = resolveNodeWorldPosition(parent);
    const point = {
      x: (Number(node.x) || 0) + parentPoint.x,
      y: (Number(node.y) || 0) + parentPoint.y,
    };
    resolved.set(node.id, point);
    return point;
  }
  for (const node of nodes) {
    const point = resolveNodeWorldPosition(node);
    node.x = Math.round(point.x * 1000) / 1000;
    node.y = Math.round(point.y * 1000) / 1000;
  }
  if (payload.meta?.urlImport) {
    payload.meta.urlImport.coordinateSpace = 'world';
  }
  return payload;
}

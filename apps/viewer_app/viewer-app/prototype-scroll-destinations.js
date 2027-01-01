const SCROLL_DIRECTIONS = new Set(['HORIZONTAL', 'VERTICAL', 'BOTH']);

export function prototypeScrollDestinationNodes({
  sourceNode = null,
  topLevelFrameIdForNode = () => '',
  getNodeById = () => null,
  getChildrenById = () => [],
  scrollDirectionForNode = () => 'NONE',
} = {}) {
  const topLevelFrameId = String(topLevelFrameIdForNode(sourceNode) || '');
  const topLevelFrame = topLevelFrameId ? getNodeById(topLevelFrameId) : null;
  if (!sourceNode?.id || !topLevelFrame?.id) {
    return [];
  }

  const destinations = [];
  const destinationIds = new Set();
  const visited = new Set();
  const pending = [topLevelFrame];
  while (pending.length) {
    const node = pending.shift();
    const nodeId = String(node?.id || '');
    if (!nodeId || visited.has(nodeId)) {
      continue;
    }
    visited.add(nodeId);
    const children = (getChildrenById(nodeId) || [])
      .map((childId) => getNodeById(String(childId || '')))
      .filter(Boolean);
    if (SCROLL_DIRECTIONS.has(
      String(scrollDirectionForNode(node) || '').trim().toUpperCase(),
    )) {
      for (const child of children) {
        const childId = String(child.id || '');
        if (childId && !destinationIds.has(childId)) {
          destinationIds.add(childId);
          destinations.push(child);
        }
      }
    }
    pending.push(...children);
  }
  return destinations;
}

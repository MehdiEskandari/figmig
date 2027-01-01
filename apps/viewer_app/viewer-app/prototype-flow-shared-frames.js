import { orderedPrototypeFlowStartingPoints } from './prototype-flow-list.js';

const FRAME_TYPES = new Set(['FRAME', 'SYMBOL', 'COMPONENT']);

function id(value) {
  return String(value || '').trim();
}

function nodeIndex(nodes = []) {
  return new Map(
    (Array.isArray(nodes) ? nodes : [])
      .filter((node) => node?.id)
      .map((node) => [id(node.id), node]),
  );
}

function childrenIndex(nodes = []) {
  const childrenById = new Map();
  for (const node of Array.isArray(nodes) ? nodes : []) {
    const parentId = id(node?.parentId);
    if (!parentId || !node?.id) continue;
    if (!childrenById.has(parentId)) childrenById.set(parentId, []);
    childrenById.get(parentId).push(id(node.id));
  }
  return childrenById;
}

function topLevelFrameIds(page, getNodeById) {
  return (Array.isArray(page?.topLevelIds) ? page.topLevelIds : [])
    .map(id)
    .filter((nodeId) => FRAME_TYPES.has(
      id(getNodeById(nodeId)?.type).toUpperCase(),
    ));
}

function topLevelOwnerId(nodeId, topLevelIds, getNodeById) {
  let cursor = getNodeById(id(nodeId)) || null;
  const seen = new Set();
  while (cursor?.id && !seen.has(id(cursor.id))) {
    const cursorId = id(cursor.id);
    seen.add(cursorId);
    if (topLevelIds.has(cursorId)) return cursorId;
    cursor = getNodeById(id(cursor.parentId)) || null;
  }
  return '';
}

function descendantIds(rootId, childrenById) {
  const descendants = [];
  const pending = [id(rootId)];
  while (pending.length) {
    const nodeId = pending.pop();
    descendants.push(nodeId);
    for (const childId of childrenById.get(nodeId) || []) {
      pending.push(childId);
    }
  }
  return descendants;
}

export function prototypeFlowStartingPointsForPage({
  nodes = [],
  page = null,
} = {}) {
  if (!page?.id) return [];
  const byId = nodeIndex(nodes);
  return orderedPrototypeFlowStartingPoints(
    topLevelFrameIds(page, (nodeId) => byId.get(nodeId) || null)
    .map((nodeId) => byId.get(nodeId) || null)
    .filter((node) => (
      node?.pageId === page.id
      && node.prototypeStartingPoint
      && typeof node.prototypeStartingPoint === 'object'
    )),
  );
}

export function prototypeFlowReachableFrameIds({
  nodes = [],
  page = null,
  startFrameId = '',
} = {}) {
  if (!page?.id || !startFrameId) return [];
  const byId = nodeIndex(nodes);
  const orderedFrameIds = topLevelFrameIds(
    page,
    (nodeId) => byId.get(nodeId) || null,
  );
  const topLevelIds = new Set(orderedFrameIds);
  const normalizedStartId = id(startFrameId);
  if (!topLevelIds.has(normalizedStartId)) return [];

  const childrenById = childrenIndex(nodes);
  const edgesByFrameId = new Map(
    orderedFrameIds.map((frameId) => [frameId, new Set()]),
  );
  for (const sourceFrameId of orderedFrameIds) {
    for (const nodeId of descendantIds(sourceFrameId, childrenById)) {
      const node = byId.get(nodeId) || null;
      for (const interaction of Array.isArray(node?.prototypeInteractions)
        ? node.prototypeInteractions
        : []) {
        for (const action of Array.isArray(interaction?.actions)
          ? interaction.actions
          : []) {
          if (id(action?.navigationType).toUpperCase() !== 'NAVIGATE') continue;
          const destinationFrameId = topLevelOwnerId(
            action?.destinationId,
            topLevelIds,
            (candidateId) => byId.get(candidateId) || null,
          );
          if (destinationFrameId) {
            edgesByFrameId.get(sourceFrameId)?.add(destinationFrameId);
          }
        }
      }
    }
  }

  const reachable = new Set([normalizedStartId]);
  const pending = [normalizedStartId];
  while (pending.length) {
    for (const destinationId of edgesByFrameId.get(pending.pop()) || []) {
      if (reachable.has(destinationId)) continue;
      reachable.add(destinationId);
      pending.push(destinationId);
    }
  }
  return orderedFrameIds.filter((frameId) => reachable.has(frameId));
}

export function prototypePlaybackFlowSidebarModel({
  nodes = [],
  page = null,
  activeStartFrameId = '',
} = {}) {
  const normalizedActiveId = id(activeStartFrameId);
  const flows = prototypeFlowStartingPointsForPage({ nodes, page })
    .map((node) => {
      const startingPoint = node.prototypeStartingPoint;
      return {
        nodeId: id(node.id),
        pageId: id(node.pageId),
        name: id(startingPoint.name) || 'Untitled flow',
        text: String(startingPoint.description || '')
          .replace(/\u00a0/g, ' ')
          .trim(),
        html: String(startingPoint.descriptionHtml || '').trim(),
        active: id(node.id) === normalizedActiveId,
        frameIds: prototypeFlowReachableFrameIds({
          nodes,
          page,
          startFrameId: node.id,
        }),
      };
    });
  return {
    flows,
    active: flows.find((flow) => flow.active) || null,
  };
}

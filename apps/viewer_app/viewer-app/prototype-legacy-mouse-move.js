export const LEGACY_MOUSE_MOVE_INSIDE_EVENT = 'MOUSE_IN';
export const LEGACY_MOUSE_MOVE_OUTSIDE_EVENT = 'MOUSE_OUT';

function normalizedEventType(value) {
  return String(value || '').trim().toUpperCase();
}

function pointInsideRect(point, rect) {
  const worldX = Number(point?.worldX);
  const worldY = Number(point?.worldY);
  const x = Number(rect?.x);
  const y = Number(rect?.y);
  const width = Number(rect?.width ?? rect?.w);
  const height = Number(rect?.height ?? rect?.h);
  return (
    Number.isFinite(worldX)
    && Number.isFinite(worldY)
    && Number.isFinite(x)
    && Number.isFinite(y)
    && width > 0
    && height > 0
    && worldX >= x
    && worldX <= x + width
    && worldY >= y
    && worldY <= y + height
  );
}

export function prototypeNodeOwnsLegacyMouseMove(node, eventType) {
  const expectedType = normalizedEventType(eventType);
  if (
    expectedType !== LEGACY_MOUSE_MOVE_INSIDE_EVENT
    && expectedType !== LEGACY_MOUSE_MOVE_OUTSIDE_EVENT
  ) {
    return false;
  }
  return (Array.isArray(node?.prototypeInteractions) ? node.prototypeInteractions : [])
    .some((interaction) => (
      normalizedEventType(interaction?.event?.interactionType) === expectedType
    ));
}

export function prototypeLegacyMouseMoveOutsideSources(
  nodes,
  point,
  displayRectForNode = (node) => node,
  ownerIdForNode = (node) => String(node?.id || ''),
  excludedOwnerIds = [],
) {
  const excluded = new Set(
    (Array.isArray(excludedOwnerIds) ? excludedOwnerIds : [])
      .map((value) => String(value || ''))
      .filter(Boolean),
  );
  const seenOwners = new Set();
  const outsideSources = [];
  for (const node of (Array.isArray(nodes) ? nodes : []).slice().reverse()) {
    if (!prototypeNodeOwnsLegacyMouseMove(
      node,
      LEGACY_MOUSE_MOVE_OUTSIDE_EVENT,
    )) {
      continue;
    }
    const ownerId = String(ownerIdForNode(node) || node?.id || '');
    if (!ownerId || seenOwners.has(ownerId) || excluded.has(ownerId)) {
      continue;
    }
    seenOwners.add(ownerId);
    if (!pointInsideRect(point, displayRectForNode(node))) {
      outsideSources.push(node);
    }
  }
  return outsideSources;
}

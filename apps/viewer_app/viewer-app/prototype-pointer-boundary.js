const CURRENT_MOUSE_BOUNDARY_EVENTS = new Set([
  'MOUSE_ENTER',
  'MOUSE_LEAVE',
]);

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

export function prototypeNodeOwnsCurrentMouseBoundary(node) {
  return (Array.isArray(node?.prototypeInteractions) ? node.prototypeInteractions : [])
    .some((interaction) => CURRENT_MOUSE_BOUNDARY_EVENTS.has(
      normalizedEventType(interaction?.event?.interactionType),
    ));
}

export function prototypeMouseBoundaryHitNode(
  nodes,
  point,
  displayRectForNode = (node) => node,
) {
  return (Array.isArray(nodes) ? nodes : []).slice().reverse().find((node) => (
    prototypeNodeOwnsCurrentMouseBoundary(node)
    && pointInsideRect(point, displayRectForNode(node))
  )) || null;
}

export function prototypeMouseBoundaryTransition(
  previousNode,
  nextNode,
  ownerIdForNode = (node) => String(node?.id || ''),
) {
  const previousOwnerId = previousNode ? String(ownerIdForNode(previousNode) || '') : '';
  const nextOwnerId = nextNode ? String(ownerIdForNode(nextNode) || '') : '';
  if (previousOwnerId === nextOwnerId) {
    return {
      activeNode: previousNode || nextNode || null,
      enterNode: null,
      leaveNode: null,
      changed: false,
    };
  }
  return {
    activeNode: nextNode || null,
    enterNode: nextNode || null,
    leaveNode: previousNode || null,
    changed: true,
  };
}

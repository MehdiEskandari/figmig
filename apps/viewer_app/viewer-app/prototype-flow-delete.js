function normalizedLocationId(value) {
  return String(value || '').trim().replace(/:/g, '-');
}

export function prototypeNodeWithoutFlowStartingPoint(node) {
  if (!node || typeof node !== 'object') return null;
  const next = { ...node };
  delete next.prototypeStartingPoint;
  return next;
}

export function prototypeFlowRemovalUrl(href, nodeId) {
  let url;
  try {
    url = new URL(String(href || ''));
  } catch {
    return '';
  }
  const removedId = normalizedLocationId(nodeId);
  const params = new URLSearchParams(String(url.hash || '').replace(/^#/, ''));
  if (normalizedLocationId(params.get('flow')) === removedId) {
    params.delete('flow');
  }
  url.hash = params.toString();
  return url.toString();
}

export function prototypeFlowStartingPointDragOutcome({
  didDrag = false,
  insideViewport = false,
  ownerRect = null,
  worldPoint = null,
  hitNodeId = '',
} = {}) {
  if (!didDrag || !insideViewport || !ownerRect || !worldPoint || hitNodeId) {
    return 'cancel';
  }
  const x = Number(worldPoint.x);
  const y = Number(worldPoint.y);
  const left = Number(ownerRect.x);
  const top = Number(ownerRect.y);
  const right = left + Math.max(Number(ownerRect.width ?? ownerRect.w) || 0, 0);
  const bottom = top + Math.max(Number(ownerRect.height ?? ownerRect.h) || 0, 0);
  if (![x, y, left, top, right, bottom].every(Number.isFinite)) return 'cancel';
  return x < left || x > right || y < top || y > bottom
    ? 'delete'
    : 'cancel';
}

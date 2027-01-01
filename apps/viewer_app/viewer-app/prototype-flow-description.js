export function prototypeStartingPointWithDescription(
  startingPoint,
  { text = '', html = '' } = {},
) {
  const next = {
    ...(startingPoint && typeof startingPoint === 'object' ? startingPoint : {}),
  };
  const normalizedText = String(text || '').replace(/\u00a0/g, ' ').trim();
  const normalizedHtml = String(html || '').trim();
  if (normalizedText) next.description = normalizedText;
  else delete next.description;
  if (normalizedText && normalizedHtml) next.descriptionHtml = normalizedHtml;
  else delete next.descriptionHtml;
  return next;
}

export function prototypeFlowDescriptionModel(node) {
  const startingPoint = node?.prototypeStartingPoint;
  if (!startingPoint || typeof startingPoint !== 'object') return null;
  return {
    nodeId: String(node.id || ''),
    name: String(startingPoint.name || '').trim() || 'Untitled flow',
    text: String(startingPoint.description || '').replace(/\u00a0/g, ' ').trim(),
    html: String(startingPoint.descriptionHtml || '').trim(),
  };
}

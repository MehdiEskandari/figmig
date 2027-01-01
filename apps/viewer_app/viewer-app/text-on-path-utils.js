const TAU = Math.PI * 2;

export function isTextOnPathNode(node) {
  return !!(
    node &&
    node.type === 'TEXT' &&
    (node.textOnPath === true || String(node.shapeType || '').toUpperCase() === 'TEXT_ON_PATH')
  );
}

export function textOnPathSourceEligible(node) {
  if (!node || node.visible === false || node.locked === true || isTextOnPathNode(node)) {
    return false;
  }
  const type = String(node.type || '').toUpperCase();
  return [
    'ELLIPSE',
    'LINE',
    'VECTOR',
    'REGULAR_POLYGON',
    'POLYGON',
    'STAR',
    'RECTANGLE',
    'ROUNDED_RECTANGLE',
  ].includes(type);
}

export function normalizeTextPathAngle(value) {
  const angle = Number(value) || 0;
  return ((angle % TAU) + TAU) % TAU;
}

export function textPathAngleAtWorldPoint(node, worldX, worldY) {
  const width = Math.max(Number(node?.width) || 1, 1);
  const height = Math.max(Number(node?.height) || 1, 1);
  const centerX = (Number(node?.x) || 0) + (width * 0.5);
  const centerY = (Number(node?.y) || 0) + (height * 0.5);
  const normalizedX = (Number(worldX) - centerX) / Math.max(width * 0.5, 0.0001);
  const normalizedY = (Number(worldY) - centerY) / Math.max(height * 0.5, 0.0001);
  return normalizeTextPathAngle(Math.atan2(normalizedY, normalizedX));
}

export function ellipseTextPathData(widthValue, heightValue, startAngleValue = -Math.PI / 2, reverse = false) {
  const width = Math.max(Number(widthValue) || 1, 1);
  const height = Math.max(Number(heightValue) || 1, 1);
  const radiusX = width * 0.5;
  const radiusY = height * 0.5;
  const centerX = radiusX;
  const centerY = radiusY;
  const startAngle = normalizeTextPathAngle(startAngleValue);
  const oppositeAngle = startAngle + Math.PI;
  const round = (value) => Number(Number(value).toFixed(6));
  const point = (angle) => ({
    x: round(centerX + (Math.cos(angle) * radiusX)),
    y: round(centerY + (Math.sin(angle) * radiusY)),
  });
  const start = point(startAngle);
  const opposite = point(oppositeAngle);
  const sweepFlag = reverse ? 0 : 1;
  return [
    `M ${start.x} ${start.y}`,
    `A ${radiusX} ${radiusY} 0 1 ${sweepFlag} ${opposite.x} ${opposite.y}`,
    `A ${radiusX} ${radiusY} 0 1 ${sweepFlag} ${start.x} ${start.y}`,
  ].join(' ');
}

export function textOnPathData(node) {
  if (!node) {
    return '';
  }
  const sourceType = String(node.textPathSourceType || node.textPathKind || '').toUpperCase();
  if (sourceType === 'ELLIPSE') {
    return ellipseTextPathData(node.width, node.height, node.textPathStartAngle, node.textPathFlipped === true);
  }
  const storedPath = String(node.textPathData || '').trim();
  if (storedPath) {
    return storedPath;
  }
  const storedVectorPath = (node.textPathVectorPaths || [])
    .map((entry) => String(entry?.svgPath || '').trim())
    .find(Boolean);
  if (storedVectorPath) {
    return storedVectorPath;
  }
  if (sourceType === 'LINE') {
    const width = Math.max(Number(node.width) || 1, 1);
    const height = Math.max(Number(node.height) || 0, 0);
    const startX = Number.isFinite(Number(node.textPathLocalStartX)) ? Number(node.textPathLocalStartX) : 0;
    const startY = Number.isFinite(Number(node.textPathLocalStartY)) ? Number(node.textPathLocalStartY) : height * 0.5;
    const endX = Number.isFinite(Number(node.textPathLocalEndX)) ? Number(node.textPathLocalEndX) : width;
    const endY = Number.isFinite(Number(node.textPathLocalEndY)) ? Number(node.textPathLocalEndY) : height * 0.5;
    return `M ${startX} ${startY} L ${endX} ${endY}`;
  }
  return '';
}

// SVG anchors the middle/end of a run at startOffset. Leaving it at
// zero clips half or all of an aligned label. Use the same fraction in the
// live editor, the saved SVG and the drag handle, until the user positions it.
export function textPathAnchorOffset(node, totalLength) {
  const offset = Number(node.textPathStartOffset) || 0;
  if (offset !== 0 || node.textPathStartManual === true) return offset;
  const alignment = String(node.textAlignHorizontal || '').trim().toUpperCase();
  const fraction = alignment === 'CENTER' ? 0.5 : alignment === 'RIGHT' ? 1 : 0;
  return totalLength == null ? `${fraction * 100}%` : fraction * totalLength;
}

export function textPathBaselineOffset(node) {
  const alignment = String(node?.textAlignVertical || 'TOP').trim().toUpperCase();
  if (alignment === 'BOTTOM') {
    return '0.85em';
  }
  if (alignment === 'CENTER' || alignment === 'MIDDLE') {
    return '0.425em';
  }
  return '0em';
}

export function textOnPathSourceSnapshot(node, worldPoint = null) {
  if (!textOnPathSourceEligible(node)) {
    return null;
  }
  const sourceType = String(node.type || '').toUpperCase();
  const startAngle = sourceType === 'ELLIPSE' && worldPoint
    ? textPathAngleAtWorldPoint(node, worldPoint.x, worldPoint.y)
    : undefined;
  const sourceVectorPaths = Array.isArray(node.vectorPaths)
    ? node.vectorPaths.map((entry) => ({ ...entry }))
    : [];
  const firstPath = sourceVectorPaths.map((entry) => String(entry?.svgPath || '').trim()).find(Boolean) || '';
  return {
    textPathSourceType: sourceType,
    textPathStartAngle: startAngle,
    textPathData: sourceType === 'ELLIPSE' ? '' : firstPath,
    textPathVectorPaths: sourceVectorPaths,
    textPathLocalStartX: node.localLineStartX,
    textPathLocalStartY: node.localLineStartY,
    textPathLocalEndX: node.localLineEndX,
    textPathLocalEndY: node.localLineEndY,
  };
}

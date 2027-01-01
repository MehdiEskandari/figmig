export const NATIVE_SHAPE_CLICK_SIZE = 100;
export const NATIVE_SECTION_CLICK_SIZE = 496;

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function roundMetric(value) {
  return Math.round(value * 100) / 100;
}

export function nativeShapeClickCreationRect(options = {}) {
  const kind = String(options.kind || '').trim().toLowerCase();
  if (!['frame', 'section', 'slice', 'rectangle', 'ellipse'].includes(kind)) {
    return null;
  }
  const anchorX = finiteNumber(options.anchorX);
  const anchorY = finiteNumber(options.anchorY);
  const startClientX = finiteNumber(options.startClientX);
  const startClientY = finiteNumber(options.startClientY);
  const endClientX = finiteNumber(options.endClientX);
  const endClientY = finiteNumber(options.endClientY);
  if (
    anchorX == null ||
    anchorY == null ||
    startClientX == null ||
    startClientY == null ||
    endClientX == null ||
    endClientY == null
  ) {
    return null;
  }
  const threshold = Math.max(finiteNumber(options.dragThreshold) ?? 0, 0);
  if (Math.hypot(endClientX - startClientX, endClientY - startClientY) >= threshold) {
    return null;
  }
  // Figma's Section tool is drag-only. A click must leave the document
  // unchanged instead of fabricating a default region around the pointer.
  if (kind === 'section') {
    return null;
  }
  const defaultSize = kind === 'section' ? NATIVE_SECTION_CLICK_SIZE : NATIVE_SHAPE_CLICK_SIZE;
  const width = Math.max(finiteNumber(options.size) ?? defaultSize, 1);
  const height = width;
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  return {
    startX: roundMetric(anchorX - halfWidth),
    startY: roundMetric(anchorY - halfHeight),
    endX: roundMetric(anchorX + halfWidth),
    endY: roundMetric(anchorY + halfHeight),
    width: roundMetric(width),
    height: roundMetric(height),
  };
}

export function nativeCountableShapeKind(node) {
  const tokens = [node?.nativeToolKind, node?.shapeType, node?.type]
    .map((value) => String(value || '').trim().toUpperCase());
  if (tokens.includes('STAR')) {
    return 'star';
  }
  if (tokens.includes('POLYGON') || tokens.includes('REGULAR_POLYGON')) {
    return 'polygon';
  }
  return '';
}

export function nativeCountableShapePatch(node, value) {
  const kind = nativeCountableShapeKind(node);
  if (!kind) {
    return null;
  }
  const pointCount = Math.max(Math.round(Number(value) || 0), 3);
  return {
    ...node,
    appearanceCount: pointCount,
    count: pointCount,
    pointCount,
    ...(kind === 'star' ? { starPointCount: pointCount } : { polygonSides: pointCount, sides: pointCount }),
  };
}

export function nativeStarRatioValue(node) {
  if (nativeCountableShapeKind(node) !== 'star') {
    return null;
  }
  const candidates = [node?.innerRatio, node?.starInnerRatio, node?.ratio];
  for (const candidate of candidates) {
    const numeric = Number(candidate);
    if (Number.isFinite(numeric)) {
      return Math.max(0, Math.min(numeric, 1));
    }
  }
  return 0.382;
}

export function nativeStarRatioPatch(node, percentValue) {
  if (nativeCountableShapeKind(node) !== 'star') {
    return null;
  }
  const percent = Math.max(0, Math.min(Number(percentValue) || 0, 100));
  const innerRatio = percent / 100;
  return {
    ...node,
    innerRatio,
    starInnerRatio: innerRatio,
    ratio: innerRatio,
  };
}

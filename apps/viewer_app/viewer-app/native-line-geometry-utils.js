function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function round(value, precision = 6) {
  const factor = 10 ** precision;
  return Math.round((finiteNumber(value) + Number.EPSILON) * factor) / factor;
}

export function isFigmaNativeLineNode(node) {
  const type = String(node?.type || '').toUpperCase();
  const nativeToolKind = String(node?.nativeToolKind || '').toLowerCase();
  return !!(
    node
    && type === 'LINE'
    && (!nativeToolKind || nativeToolKind === 'line' || nativeToolKind === 'arrow')
  );
}

export function nativeLineGeometryFromEndpoints(startX, startY, endX, endY) {
  const x = finiteNumber(startX);
  const y = finiteNumber(startY);
  const dx = finiteNumber(endX) - x;
  const dy = finiteNumber(endY) - y;
  const width = Math.hypot(dx, dy);
  if (!(width > 0.000001)) {
    return null;
  }
  const rotation = round(-(Math.atan2(dy, dx) * 180 / Math.PI));
  const x2 = x + dx;
  const y2 = y + dy;
  return {
    x: round(x),
    y: round(y),
    width: round(width),
    height: 0,
    rotation,
    localStartX: 0,
    localStartY: 0,
    localEndX: round(width),
    localEndY: 0,
    bounds: {
      x: round(Math.min(x, x2)),
      y: round(Math.min(y, y2)),
      width: round(Math.abs(dx)),
      height: round(Math.abs(dy)),
    },
  };
}

export function nativeLineCreationParentId(initialParentId, options = {}) {
  const pageId = String(options.pageId || '');
  const lookup = options.nodeById;
  const isAutoLayout = typeof options.isAutoLayout === 'function'
    ? options.isAutoLayout
    : () => false;
  let parentId = String(initialParentId || pageId);
  const visited = new Set();

  while (parentId && parentId !== pageId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = lookup?.get?.(parentId) || null;
    if (!parent || !isAutoLayout(parent)) {
      return parentId;
    }
    parentId = String(parent.parentId || pageId);
  }

  return pageId || parentId;
}

export function nativeLineConstrainedEndpoint(startX, startY, endX, endY) {
  const x = finiteNumber(startX);
  const y = finiteNumber(startY);
  const dx = finiteNumber(endX) - x;
  const dy = finiteNumber(endY) - y;
  if (!(Math.hypot(dx, dy) > 0.000001)) {
    return { x: round(x), y: round(y) };
  }
  const snap = Math.PI / 4;
  const snappedAngle = Math.round(Math.atan2(dy, dx) / snap) * snap;
  const unitX = Math.cos(snappedAngle);
  const unitY = Math.sin(snappedAngle);
  const projectedLength = (dx * unitX) + (dy * unitY);
  return {
    x: round(x + (unitX * projectedLength)),
    y: round(y + (unitY * projectedLength)),
  };
}

export function nativeLineDraftEndpoints(anchorX, anchorY, currentX, currentY, options = {}) {
  const anchor = {
    x: finiteNumber(anchorX),
    y: finiteNumber(anchorY),
  };
  const end = options.keepAspect === true
    ? nativeLineConstrainedEndpoint(anchor.x, anchor.y, currentX, currentY)
    : { x: finiteNumber(currentX), y: finiteNumber(currentY) };
  const dx = end.x - anchor.x;
  const dy = end.y - anchor.y;
  return {
    start: options.fromCenter === true
      ? { x: round(anchor.x - dx), y: round(anchor.y - dy) }
      : { x: round(anchor.x), y: round(anchor.y) },
    end: { x: round(end.x), y: round(end.y) },
  };
}

export function nativeLineWorldEndpoints(node) {
  if (!isFigmaNativeLineNode(node)) {
    return null;
  }
  const startX = finiteNumber(node.x);
  const startY = finiteNumber(node.y);
  const metrics = nativeLineLocalMetrics(node);
  const width = Math.max(finiteNumber(node.width), 0);
  const height = Math.max(finiteNumber(node.height), 0);
  const localPoint = (x, y) => ({
    x: node.flipHorizontal === true ? width - x : x,
    y: node.flipVertical === true ? height - y : y,
  });
  const localStart = localPoint(metrics.x1, metrics.y1);
  const localEnd = localPoint(metrics.x2, metrics.y2);
  const visualRadians = -finiteNumber(node.rotation) * Math.PI / 180;
  const cos = Math.cos(visualRadians);
  const sin = Math.sin(visualRadians);
  const transformPoint = (x, y) => ({
    x: round(startX + (cos * x) - (sin * y)),
    y: round(startY + (sin * x) + (cos * y)),
  });
  return {
    start: transformPoint(localStart.x, localStart.y),
    end: transformPoint(localEnd.x, localEnd.y),
  };
}

function nativeLineRecordFromWorldEndpoints(node, start, end) {
  const geometry = nativeLineGeometryFromEndpoints(start?.x, start?.y, end?.x, end?.y);
  if (!geometry) {
    return null;
  }
  return {
    ...node,
    ...geometry,
    localWidth: geometry.width,
    localHeight: 0,
    vectorViewWidth: geometry.width,
    vectorViewHeight: 0,
    flipHorizontal: false,
    flipVertical: false,
    absoluteTransform: node?.absoluteTransform && typeof node.absoluteTransform === 'object'
      ? {
          ...node.absoluteTransform,
          m02: geometry.x,
          m12: geometry.y,
        }
      : node?.absoluteTransform,
  };
}

export function rotateNativeLineRecord(node, rotation) {
  const endpoints = nativeLineWorldEndpoints(node);
  const targetRotation = Number(rotation);
  if (!endpoints || !Number.isFinite(targetRotation)) {
    return null;
  }
  const centerX = (endpoints.start.x + endpoints.end.x) * 0.5;
  const centerY = (endpoints.start.y + endpoints.end.y) * 0.5;
  const halfLength = Math.hypot(
    endpoints.end.x - endpoints.start.x,
    endpoints.end.y - endpoints.start.y,
  ) * 0.5;
  const visualRadians = -targetRotation * Math.PI / 180;
  const halfX = Math.cos(visualRadians) * halfLength;
  const halfY = Math.sin(visualRadians) * halfLength;
  return nativeLineRecordFromWorldEndpoints(
    node,
    { x: centerX - halfX, y: centerY - halfY },
    { x: centerX + halfX, y: centerY + halfY },
  );
}

export function flipNativeLineRecord(node, direction) {
  const endpoints = nativeLineWorldEndpoints(node);
  if (!endpoints || !['horizontal', 'vertical'].includes(direction)) {
    return null;
  }
  const centerX = (endpoints.start.x + endpoints.end.x) * 0.5;
  const centerY = (endpoints.start.y + endpoints.end.y) * 0.5;
  const reflect = (point) => direction === 'horizontal'
    ? { x: (2 * centerX) - point.x, y: point.y }
    : { x: point.x, y: (2 * centerY) - point.y };
  return nativeLineRecordFromWorldEndpoints(
    node,
    reflect(endpoints.start),
    reflect(endpoints.end),
  );
}

export function nativeLineWorldBounds(node, minimumThickness = 0.01) {
  const endpoints = nativeLineWorldEndpoints(node);
  if (!endpoints) {
    return null;
  }
  const halfThickness = Math.max(finiteNumber(minimumThickness, 0.01), 0.01) * 0.5;
  const minX = Math.min(endpoints.start.x, endpoints.end.x);
  const minY = Math.min(endpoints.start.y, endpoints.end.y);
  const maxX = Math.max(endpoints.start.x, endpoints.end.x);
  const maxY = Math.max(endpoints.start.y, endpoints.end.y);
  return {
    x: round(minX - halfThickness),
    y: round(minY - halfThickness),
    width: round(Math.max(maxX - minX, 0) + halfThickness * 2),
    height: round(Math.max(maxY - minY, 0) + halfThickness * 2),
  };
}

export function nativeLineLocalMetrics(node) {
  if (!isFigmaNativeLineNode(node)) {
    return null;
  }
  const width = Math.max(finiteNumber(node.width), 0);
  const height = Math.max(finiteNumber(node.height), 0);
  const stored = [
    node.localLineStartX,
    node.localLineStartY,
    node.localLineEndX,
    node.localLineEndY,
  ].map(Number);
  if (stored.every(Number.isFinite)) {
    return {
      x1: round(stored[0]),
      y1: round(stored[1]),
      x2: round(stored[2]),
      y2: round(stored[3]),
    };
  }
  return {
    x1: 0,
    y1: 0,
    x2: round(width),
    y2: round(height),
  };
}

export function nativeLinePointHit(node, worldX, worldY, tolerance = 0) {
  const endpoints = nativeLineWorldEndpoints(node);
  if (!endpoints) {
    return false;
  }
  const px = finiteNumber(worldX);
  const py = finiteNumber(worldY);
  const vx = endpoints.end.x - endpoints.start.x;
  const vy = endpoints.end.y - endpoints.start.y;
  const lengthSquared = vx * vx + vy * vy;
  if (!(lengthSquared > 0)) {
    return false;
  }
  const projection = Math.max(0, Math.min(1, ((px - endpoints.start.x) * vx + (py - endpoints.start.y) * vy) / lengthSquared));
  const closestX = endpoints.start.x + projection * vx;
  const closestY = endpoints.start.y + projection * vy;
  return Math.hypot(px - closestX, py - closestY) <= Math.max(finiteNumber(tolerance), 0);
}

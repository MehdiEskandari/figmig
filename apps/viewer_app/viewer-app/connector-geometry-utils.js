export const FIGMA_CONNECTOR_ENDPOINT_GAP = 4;
export const FIGMA_CONNECTOR_CORNER_RADIUS = 24;
export const FIGMA_CONNECTOR_STROKE_WEIGHT = 3;
export const FIGMA_CONNECTOR_STROKE_COLOR = 'rgba(179, 179, 179, 1)';

const AXIS_EPSILON = 0.000001;

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function round(value, precision = 6) {
  const factor = 10 ** precision;
  const result = Math.round((finiteNumber(value) + Number.EPSILON) * factor) / factor;
  return Object.is(result, -0) ? 0 : result;
}

function point(x, y) {
  return { x: round(x), y: round(y) };
}

function pointDistance(left, right) {
  return Math.hypot(
    finiteNumber(right?.x) - finiteNumber(left?.x),
    finiteNumber(right?.y) - finiteNumber(left?.y),
  );
}

function pointsEqual(left, right, epsilon = AXIS_EPSILON) {
  return !!(
    left &&
    right &&
    Math.abs(finiteNumber(left.x) - finiteNumber(right.x)) <= epsilon &&
    Math.abs(finiteNumber(left.y) - finiteNumber(right.y)) <= epsilon
  );
}

function lookupNode(nodeLookup, nodeId) {
  if (!nodeId || !nodeLookup) {
    return null;
  }
  if (typeof nodeLookup === 'function') {
    return nodeLookup(nodeId) || null;
  }
  if (typeof nodeLookup.get === 'function') {
    return nodeLookup.get(nodeId) || null;
  }
  return nodeLookup[nodeId] || null;
}

function nodeLocalSize(node) {
  return {
    width: Math.max(finiteNumber(node?.localWidth, finiteNumber(node?.width)), 0),
    height: Math.max(finiteNumber(node?.localHeight, finiteNumber(node?.height)), 0),
  };
}

function nodeAffineMatrix(node) {
  const matrix = node?.absoluteTransform;
  if (
    matrix &&
    ['m00', 'm01', 'm02', 'm10', 'm11', 'm12'].every((key) => Number.isFinite(Number(matrix[key])))
  ) {
    return {
      m00: Number(matrix.m00),
      m01: Number(matrix.m01),
      m02: Number(matrix.m02),
      m10: Number(matrix.m10),
      m11: Number(matrix.m11),
      m12: Number(matrix.m12),
    };
  }
  return {
    m00: 1,
    m01: 0,
    m02: finiteNumber(node?.x),
    m10: 0,
    m11: 1,
    m12: finiteNumber(node?.y),
  };
}

function transformLocalPoint(node, localPoint) {
  const matrix = nodeAffineMatrix(node);
  const x = finiteNumber(localPoint?.x);
  const y = finiteNumber(localPoint?.y);
  return point(
    (matrix.m00 * x) + (matrix.m01 * y) + matrix.m02,
    (matrix.m10 * x) + (matrix.m11 * y) + matrix.m12,
  );
}

function invertAffineMatrix(matrix) {
  const determinant = (matrix.m00 * matrix.m11) - (matrix.m01 * matrix.m10);
  if (Math.abs(determinant) <= AXIS_EPSILON) {
    return null;
  }
  const inverseDeterminant = 1 / determinant;
  return {
    m00: matrix.m11 * inverseDeterminant,
    m01: -matrix.m01 * inverseDeterminant,
    m02: ((matrix.m01 * matrix.m12) - (matrix.m11 * matrix.m02)) * inverseDeterminant,
    m10: -matrix.m10 * inverseDeterminant,
    m11: matrix.m00 * inverseDeterminant,
    m12: ((matrix.m10 * matrix.m02) - (matrix.m00 * matrix.m12)) * inverseDeterminant,
  };
}

function transformPointWithMatrix(matrix, localPoint) {
  const x = finiteNumber(localPoint?.x);
  const y = finiteNumber(localPoint?.y);
  return point(
    (matrix.m00 * x) + (matrix.m01 * y) + matrix.m02,
    (matrix.m10 * x) + (matrix.m11 * y) + matrix.m12,
  );
}

function transformVectorWithMatrix(matrix, localVector) {
  const x = finiteNumber(localVector?.x);
  const y = finiteNumber(localVector?.y);
  return point(
    (matrix.m00 * x) + (matrix.m01 * y),
    (matrix.m10 * x) + (matrix.m11 * y),
  );
}

function multiplyAffineMatrices(left, right) {
  return {
    m00: round((left.m00 * right.m00) + (left.m01 * right.m10)),
    m01: round((left.m00 * right.m01) + (left.m01 * right.m11)),
    m02: round((left.m00 * right.m02) + (left.m01 * right.m12) + left.m02),
    m10: round((left.m10 * right.m00) + (left.m11 * right.m10)),
    m11: round((left.m10 * right.m01) + (left.m11 * right.m11)),
    m12: round((left.m10 * right.m02) + (left.m11 * right.m12) + left.m12),
  };
}

function endpointLocalPoint(node, worldPoint) {
  const inverse = invertAffineMatrix(nodeAffineMatrix(node));
  return inverse ? transformPointWithMatrix(inverse, worldPoint) : null;
}

function nearestEndpointMagnet(node, localPoint) {
  const { width, height } = nodeLocalSize(node);
  const distances = [
    ['TOP', Math.abs(localPoint.y)],
    ['RIGHT', Math.abs(width - localPoint.x)],
    ['BOTTOM', Math.abs(height - localPoint.y)],
    ['LEFT', Math.abs(localPoint.x)],
  ];
  distances.sort((left, right) => left[1] - right[1]);
  return distances[0][0];
}

function endpointNodeId(endpoint) {
  return endpoint?.nodeId || endpoint?.endpointNodeId || endpoint?.endpointNodeID || '';
}

export function connectorEndpointIsAttached(endpoint) {
  return !!endpointNodeId(endpoint);
}

export function connectorCanMoveWhole(connector) {
  return !!(
    connector &&
    !connectorEndpointIsAttached(connector.connectorStart) &&
    !connectorEndpointIsAttached(connector.connectorEnd)
  );
}

export function connectorEndpointForWorldPoint(worldPoint, targetNode = null, options = {}) {
  const resolvedWorldPoint = point(worldPoint?.x, worldPoint?.y);
  if (!targetNode?.id) {
    return {
      magnet: 'NONE',
      position: resolvedWorldPoint,
    };
  }
  const localPoint = endpointLocalPoint(targetNode, resolvedWorldPoint);
  if (!localPoint) {
    return {
      magnet: 'NONE',
      position: resolvedWorldPoint,
    };
  }
  if (options.freePosition === true) {
    return {
      nodeId: targetNode.id,
      magnet: 'NONE',
      position: localPoint,
    };
  }
  return {
    nodeId: targetNode.id,
    magnet: nearestEndpointMagnet(targetNode, localPoint),
    position: { x: 0, y: 0 },
  };
}

function normalizedVector(x, y) {
  const length = Math.hypot(x, y);
  if (!(length > AXIS_EPSILON)) {
    return null;
  }
  return { x: x / length, y: y / length };
}

function endpointDirectionForMagnet(node, magnet) {
  const matrix = nodeAffineMatrix(node);
  const localX = normalizedVector(matrix.m00, matrix.m10) || { x: 1, y: 0 };
  const localY = normalizedVector(matrix.m01, matrix.m11) || { x: 0, y: 1 };
  if (magnet === 'TOP') return { x: -localY.x, y: -localY.y };
  if (magnet === 'BOTTOM') return localY;
  if (magnet === 'LEFT') return { x: -localX.x, y: -localX.y };
  if (magnet === 'RIGHT') return localX;
  return null;
}

function endpointLocalAnchor(node, magnet) {
  const { width, height } = nodeLocalSize(node);
  if (magnet === 'TOP') return { x: width * 0.5, y: 0 };
  if (magnet === 'BOTTOM') return { x: width * 0.5, y: height };
  if (magnet === 'LEFT') return { x: 0, y: height * 0.5 };
  if (magnet === 'RIGHT') return { x: width, y: height * 0.5 };
  return { x: width * 0.5, y: height * 0.5 };
}

function automaticMagnet(node, otherPoint) {
  if (!node || !otherPoint) {
    return 'NONE';
  }
  const center = transformLocalPoint(node, endpointLocalAnchor(node, 'NONE'));
  const dx = finiteNumber(otherPoint.x) - center.x;
  const dy = finiteNumber(otherPoint.y) - center.y;
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx >= 0 ? 'RIGHT' : 'LEFT';
  }
  return dy >= 0 ? 'BOTTOM' : 'TOP';
}

export function connectorEndpointDescriptor(endpoint, nodeLookup, options = {}) {
  if (!endpoint || typeof endpoint !== 'object') {
    return null;
  }
  const node = lookupNode(nodeLookup, endpoint.nodeId || endpoint.endpointNodeId || endpoint.endpointNodeID);
  let magnet = String(endpoint.magnet || 'NONE').trim().toUpperCase();
  if (magnet === 'AUTO') {
    magnet = automaticMagnet(node, options.otherPoint);
  }
  const explicitPosition = endpoint.position &&
    Number.isFinite(Number(endpoint.position.x)) &&
    Number.isFinite(Number(endpoint.position.y));
  if (magnet === 'NONE') {
    const resolvedPoint = explicitPosition
      ? (node ? transformLocalPoint(node, endpoint.position) : point(endpoint.position.x, endpoint.position.y))
      : (node ? transformLocalPoint(node, endpointLocalAnchor(node, 'NONE')) : null);
    return resolvedPoint ? { point: resolvedPoint, direction: null, magnet, node } : null;
  }
  if (!node) {
    const resolvedPoint = explicitPosition ? point(endpoint.position.x, endpoint.position.y) : null;
    return resolvedPoint ? { point: resolvedPoint, direction: null, magnet, node: null } : null;
  }
  const anchor = transformLocalPoint(node, endpointLocalAnchor(node, magnet));
  const direction = endpointDirectionForMagnet(node, magnet);
  const gap = Math.max(finiteNumber(options.gap, FIGMA_CONNECTOR_ENDPOINT_GAP), 0);
  return {
    point: direction
      ? point(anchor.x + (direction.x * gap), anchor.y + (direction.y * gap))
      : anchor,
    direction,
    magnet,
    node,
  };
}

function connectorFallbackEndpoints(connector) {
  const x = finiteNumber(connector?.x);
  const y = finiteNumber(connector?.y);
  const width = finiteNumber(connector?.width);
  const height = finiteNumber(connector?.height);
  return {
    start: point(x, y),
    end: point(x + width, y + height),
  };
}

function connectorEndpointNodeCenter(endpoint, nodeLookup) {
  const node = lookupNode(nodeLookup, endpoint?.nodeId || endpoint?.endpointNodeId || endpoint?.endpointNodeID);
  return node ? transformLocalPoint(node, endpointLocalAnchor(node, 'NONE')) : null;
}

export function connectorEndpointAnchorPoints(connector, nodeLookup) {
  if (!connector) {
    return { start: null, end: null };
  }
  const fallback = connectorFallbackEndpoints(connector);
  const startOtherCenter = connectorEndpointNodeCenter(connector.connectorEnd, nodeLookup) || fallback.end;
  const endOtherCenter = connectorEndpointNodeCenter(connector.connectorStart, nodeLookup) || fallback.start;
  const startDescriptor = connectorEndpointDescriptor(connector.connectorStart, nodeLookup, {
    gap: 0,
    otherPoint: startOtherCenter,
  });
  const endDescriptor = connectorEndpointDescriptor(connector.connectorEnd, nodeLookup, {
    gap: 0,
    otherPoint: endOtherCenter,
  });
  return {
    start: startDescriptor?.point || fallback.start,
    end: endDescriptor?.point || fallback.end,
  };
}

function connectorControlPointWorldPoints(connector) {
  return (connector?.connectorControlPoints || [])
    .map((controlPoint) => controlPoint?.position)
    .filter((position) => position && Number.isFinite(Number(position.x)) && Number.isFinite(Number(position.y)))
    .map((position) => transformLocalPoint(connector, position));
}

function appendUnique(points, candidate) {
  if (!candidate || (points.length && pointsEqual(points[points.length - 1], candidate))) {
    return;
  }
  points.push(point(candidate.x, candidate.y));
}

function simplifyOrthogonalPoints(points) {
  const unique = [];
  for (const candidate of points || []) {
    appendUnique(unique, candidate);
  }
  if (unique.length < 3) {
    return unique;
  }
  const simplified = [unique[0]];
  for (let index = 1; index < unique.length - 1; index += 1) {
    const previous = simplified[simplified.length - 1];
    const current = unique[index];
    const next = unique[index + 1];
    const sameX = Math.abs(previous.x - current.x) <= AXIS_EPSILON && Math.abs(current.x - next.x) <= AXIS_EPSILON;
    const sameY = Math.abs(previous.y - current.y) <= AXIS_EPSILON && Math.abs(current.y - next.y) <= AXIS_EPSILON;
    if (!sameX && !sameY) {
      simplified.push(current);
    }
  }
  simplified.push(unique[unique.length - 1]);
  return simplified;
}

function rayIntersection(start, startDirection, end, endDirection) {
  if (!startDirection || !endDirection) {
    return null;
  }
  const startVertical = Math.abs(startDirection.y) > Math.abs(startDirection.x);
  const endVertical = Math.abs(endDirection.y) > Math.abs(endDirection.x);
  if (startVertical === endVertical) {
    return null;
  }
  const intersection = startVertical
    ? point(start.x, end.y)
    : point(end.x, start.y);
  const startT = startVertical
    ? (intersection.y - start.y) / (startDirection.y || 1)
    : (intersection.x - start.x) / (startDirection.x || 1);
  const endT = endVertical
    ? (intersection.y - end.y) / (endDirection.y || 1)
    : (intersection.x - end.x) / (endDirection.x || 1);
  return startT >= -AXIS_EPSILON && endT >= -AXIS_EPSILON ? intersection : null;
}

function sameAxisRoute(start, startDirection, end, endDirection, clearance) {
  const vertical = Math.abs(startDirection.y) > Math.abs(startDirection.x);
  const startAxisDirection = vertical ? startDirection.y : startDirection.x;
  const endAxisDirection = vertical ? endDirection.y : endDirection.x;
  const startAxis = vertical ? start.y : start.x;
  const endAxis = vertical ? end.y : end.x;
  if (startAxisDirection * endAxisDirection < 0) {
    const middleAxis = (startAxis + endAxis) * 0.5;
    const startT = (middleAxis - startAxis) / startAxisDirection;
    const endT = (middleAxis - endAxis) / endAxisDirection;
    if (startT >= -AXIS_EPSILON && endT >= -AXIS_EPSILON) {
      return vertical
        ? [start, point(start.x, middleAxis), point(end.x, middleAxis), end]
        : [start, point(middleAxis, start.y), point(middleAxis, end.y), end];
    }
  }
  if (startAxisDirection === endAxisDirection) {
    const routeAxis = startAxisDirection > 0
      ? Math.max(startAxis, endAxis) + clearance
      : Math.min(startAxis, endAxis) - clearance;
    return vertical
      ? [start, point(start.x, routeAxis), point(end.x, routeAxis), end]
      : [start, point(routeAxis, start.y), point(routeAxis, end.y), end];
  }
  const startEscape = point(
    start.x + (startDirection.x * clearance),
    start.y + (startDirection.y * clearance),
  );
  const endEscape = point(
    end.x + (endDirection.x * clearance),
    end.y + (endDirection.y * clearance),
  );
  const middleAxis = vertical
    ? (startEscape.x + endEscape.x) * 0.5
    : (startEscape.y + endEscape.y) * 0.5;
  return vertical
    ? [start, startEscape, point(middleAxis, startEscape.y), point(middleAxis, endEscape.y), endEscape, end]
    : [start, startEscape, point(startEscape.x, middleAxis), point(endEscape.x, middleAxis), endEscape, end];
}

function routeWithOneDirectedEndpoint(start, startDirection, end, endDirection) {
  if (startDirection) {
    const vertical = Math.abs(startDirection.y) > Math.abs(startDirection.x);
    return vertical
      ? [start, point(start.x, end.y), end]
      : [start, point(end.x, start.y), end];
  }
  if (endDirection) {
    const vertical = Math.abs(endDirection.y) > Math.abs(endDirection.x);
    return vertical
      ? [start, point(end.x, start.y), end]
      : [start, point(start.x, end.y), end];
  }
  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  if (dx >= dy) {
    const middleX = (start.x + end.x) * 0.5;
    return [start, point(middleX, start.y), point(middleX, end.y), end];
  }
  const middleY = (start.y + end.y) * 0.5;
  return [start, point(start.x, middleY), point(end.x, middleY), end];
}

export function connectorRoutePoints(connector, nodeLookup, options = {}) {
  if (!connector) {
    return [];
  }
  const fallback = connectorFallbackEndpoints(connector);
  const startOtherCenter = connectorEndpointNodeCenter(connector.connectorEnd, nodeLookup) || fallback.end;
  const endOtherCenter = connectorEndpointNodeCenter(connector.connectorStart, nodeLookup) || fallback.start;
  const startDescriptor = connectorEndpointDescriptor(connector.connectorStart, nodeLookup, {
    gap: options.gap,
    otherPoint: startOtherCenter,
  });
  const endDescriptor = connectorEndpointDescriptor(connector.connectorEnd, nodeLookup, {
    gap: options.gap,
    otherPoint: endOtherCenter,
  });
  const start = startDescriptor?.point || fallback.start;
  const end = endDescriptor?.point || fallback.end;
  if (String(connector.connectorLineStyle || 'ELBOWED').trim().toUpperCase() === 'STRAIGHT') {
    return simplifyOrthogonalPoints([start, end]);
  }
  const authoredControlPoints = connectorControlPointWorldPoints(connector);
  if (authoredControlPoints.length) {
    return simplifyOrthogonalPoints([start, ...authoredControlPoints, end]);
  }
  const startDirection = startDescriptor?.direction || null;
  const endDirection = endDescriptor?.direction || null;
  let route = null;
  if (startDirection && endDirection) {
    const startVertical = Math.abs(startDirection.y) > Math.abs(startDirection.x);
    const endVertical = Math.abs(endDirection.y) > Math.abs(endDirection.x);
    if (startVertical !== endVertical) {
      const intersection = rayIntersection(start, startDirection, end, endDirection);
      route = intersection
        ? [start, intersection, end]
        : null;
    } else {
      route = sameAxisRoute(
        start,
        startDirection,
        end,
        endDirection,
        Math.max(finiteNumber(options.clearance, connector?.cornerRadius || FIGMA_CONNECTOR_CORNER_RADIUS), 1),
      );
    }
  }
  if (!route) {
    route = routeWithOneDirectedEndpoint(start, startDirection, end, endDirection);
  }
  return simplifyOrthogonalPoints(route);
}

function roundedCornerMetrics(points, radius) {
  const metrics = points.map(() => 0);
  for (let index = 1; index < points.length - 1; index += 1) {
    metrics[index] = Math.min(
      radius,
      pointDistance(points[index - 1], points[index]),
      pointDistance(points[index], points[index + 1]),
    );
  }
  for (let index = 1; index < points.length - 2; index += 1) {
    const sharedLength = pointDistance(points[index], points[index + 1]);
    const consumed = metrics[index] + metrics[index + 1];
    if (consumed > sharedLength && consumed > AXIS_EPSILON) {
      const scale = sharedLength / consumed;
      metrics[index] *= scale;
      metrics[index + 1] *= scale;
    }
  }
  return metrics;
}

function pointToward(origin, target, distance) {
  const length = pointDistance(origin, target);
  if (!(length > AXIS_EPSILON)) {
    return point(origin.x, origin.y);
  }
  const ratio = Math.min(Math.max(distance / length, 0), 1);
  return point(
    origin.x + ((target.x - origin.x) * ratio),
    origin.y + ((target.y - origin.y) * ratio),
  );
}

export function connectorRoundedPathData(routePoints, radius = FIGMA_CONNECTOR_CORNER_RADIUS) {
  const points = simplifyOrthogonalPoints(routePoints);
  if (points.length < 2) {
    return '';
  }
  const safeRadius = Math.max(finiteNumber(radius), 0);
  const cornerRadii = roundedCornerMetrics(points, safeRadius);
  const commands = [`M ${round(points[0].x)} ${round(points[0].y)}`];
  for (let index = 1; index < points.length - 1; index += 1) {
    const current = points[index];
    const cornerRadius = cornerRadii[index];
    if (!(cornerRadius > AXIS_EPSILON)) {
      commands.push(`L ${round(current.x)} ${round(current.y)}`);
      continue;
    }
    const entry = pointToward(current, points[index - 1], cornerRadius);
    const exit = pointToward(current, points[index + 1], cornerRadius);
    commands.push(`L ${round(entry.x)} ${round(entry.y)}`);
    commands.push(`Q ${round(current.x)} ${round(current.y)} ${round(exit.x)} ${round(exit.y)}`);
  }
  const last = points[points.length - 1];
  commands.push(`L ${round(last.x)} ${round(last.y)}`);
  return commands.join(' ');
}

export function connectorRouteBounds(routePoints, padding = 0) {
  const points = (routePoints || []).filter(Boolean);
  if (!points.length) {
    return null;
  }
  const safePadding = Math.max(finiteNumber(padding), 0);
  const xs = points.map((entry) => finiteNumber(entry.x));
  const ys = points.map((entry) => finiteNumber(entry.y));
  const minX = Math.min(...xs) - safePadding;
  const minY = Math.min(...ys) - safePadding;
  const maxX = Math.max(...xs) + safePadding;
  const maxY = Math.max(...ys) + safePadding;
  return {
    x: round(minX),
    y: round(minY),
    width: round(Math.max(maxX - minX, 0.01)),
    height: round(Math.max(maxY - minY, 0.01)),
  };
}

function rebaseConnectorControlPoints(connector, nextAbsoluteTransform) {
  if (!Array.isArray(connector?.connectorControlPoints) || !connector.connectorControlPoints.length) {
    return connector?.connectorControlPoints;
  }
  const sourceTransform = nodeAffineMatrix(connector);
  const targetInverse = invertAffineMatrix(nextAbsoluteTransform);
  if (!targetInverse) {
    return connector.connectorControlPoints.map((controlPoint) => ({ ...controlPoint }));
  }
  return connector.connectorControlPoints.map((controlPoint) => {
    const nextControlPoint = { ...controlPoint };
    if (controlPoint?.position) {
      const worldPosition = transformPointWithMatrix(sourceTransform, controlPoint.position);
      nextControlPoint.position = transformPointWithMatrix(targetInverse, worldPosition);
    }
    if (controlPoint?.axis) {
      const worldAxis = transformVectorWithMatrix(sourceTransform, controlPoint.axis);
      nextControlPoint.axis = transformVectorWithMatrix(targetInverse, worldAxis);
    }
    return nextControlPoint;
  });
}

export function connectorNodeWithEndpoint(connector, endpointName, endpoint, nodeLookup) {
  if (!connector || (endpointName !== 'start' && endpointName !== 'end') || !endpoint) {
    return connector;
  }
  const endpointKey = endpointName === 'start' ? 'connectorStart' : 'connectorEnd';
  const endpointDraft = {
    ...connector,
    [endpointKey]: {
      ...endpoint,
      position: endpoint.position ? { ...endpoint.position } : endpoint.position,
    },
  };
  const routeBounds = connectorRouteBounds(connectorRoutePoints(endpointDraft, nodeLookup));
  if (!routeBounds) {
    return endpointDraft;
  }
  const absoluteTransform = {
    m00: 1,
    m01: 0,
    m02: routeBounds.x,
    m10: 0,
    m11: 1,
    m12: routeBounds.y,
  };
  const parent = lookupNode(nodeLookup, connector.parentId);
  const parentInverse = parent ? invertAffineMatrix(nodeAffineMatrix(parent)) : null;
  const localTransform = parentInverse
    ? multiplyAffineMatrices(parentInverse, absoluteTransform)
    : { ...absoluteTransform };
  return {
    ...endpointDraft,
    x: routeBounds.x,
    y: routeBounds.y,
    width: routeBounds.width,
    height: routeBounds.height,
    localWidth: routeBounds.width,
    localHeight: routeBounds.height,
    absoluteTransform,
    localTransform,
    connectorControlPoints: rebaseConnectorControlPoints(connector, absoluteTransform),
  };
}

function translatedDetachedEndpoint(endpoint, dx, dy) {
  if (!endpoint || connectorEndpointIsAttached(endpoint) || !endpoint.position) {
    return endpoint ? { ...endpoint } : endpoint;
  }
  return {
    ...endpoint,
    position: point(
      finiteNumber(endpoint.position.x) + dx,
      finiteNumber(endpoint.position.y) + dy,
    ),
  };
}

export function connectorNodeTranslated(connector, dx, dy, nodeLookup) {
  if (!connector) {
    return connector;
  }
  const deltaX = finiteNumber(dx);
  const deltaY = finiteNumber(dy);
  const sourceAbsoluteTransform = nodeAffineMatrix(connector);
  const absoluteTransform = {
    ...sourceAbsoluteTransform,
    m02: round(sourceAbsoluteTransform.m02 + deltaX),
    m12: round(sourceAbsoluteTransform.m12 + deltaY),
  };
  const parent = lookupNode(nodeLookup, connector.parentId);
  const parentInverse = parent ? invertAffineMatrix(nodeAffineMatrix(parent)) : null;
  return {
    ...connector,
    x: round(finiteNumber(connector.x) + deltaX),
    y: round(finiteNumber(connector.y) + deltaY),
    absoluteTransform,
    localTransform: parentInverse
      ? multiplyAffineMatrices(parentInverse, absoluteTransform)
      : { ...absoluteTransform },
    connectorStart: translatedDetachedEndpoint(connector.connectorStart, deltaX, deltaY),
    connectorEnd: translatedDetachedEndpoint(connector.connectorEnd, deltaX, deltaY),
  };
}

function pointToSegmentDistance(target, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = (dx * dx) + (dy * dy);
  if (!(lengthSquared > AXIS_EPSILON)) {
    return pointDistance(target, start);
  }
  const scalar = Math.max(0, Math.min(1,
    (((target.x - start.x) * dx) + ((target.y - start.y) * dy)) / lengthSquared,
  ));
  return Math.hypot(
    target.x - (start.x + (dx * scalar)),
    target.y - (start.y + (dy * scalar)),
  );
}

export function connectorRoutePointDistance(routePoints, worldX, worldY) {
  const points = simplifyOrthogonalPoints(routePoints);
  if (points.length < 2) {
    return Number.POSITIVE_INFINITY;
  }
  const target = { x: finiteNumber(worldX), y: finiteNumber(worldY) };
  let minimum = Number.POSITIVE_INFINITY;
  for (let index = 1; index < points.length; index += 1) {
    minimum = Math.min(minimum, pointToSegmentDistance(target, points[index - 1], points[index]));
  }
  return minimum;
}

export function connectorPointHit(connector, nodeLookup, worldX, worldY, tolerance = 5) {
  return connectorRoutePointDistance(
    connectorRoutePoints(connector, nodeLookup),
    worldX,
    worldY,
  ) <= Math.max(finiteNumber(tolerance), 0);
}

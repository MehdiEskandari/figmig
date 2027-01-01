import { DOCUMENT_RESIZE_MIN_SIZE } from './constants.js';

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function roundMetric(value) {
  return Number.isFinite(value)
    ? Math.round(value * 100) / 100
    : value;
}

export function normalizeRect(rect) {
  if (!rect) {
    return null;
  }
  return {
    x: Number(rect.x) || 0,
    y: Number(rect.y) || 0,
    w: Math.max(Number(rect.w ?? rect.width) || 0, 1),
    h: Math.max(Number(rect.h ?? rect.height) || 0, 1),
  };
}

export function normalizeInteractionRect(rect) {
  if (!rect) {
    return null;
  }
  return {
    x: Number(rect.x) || 0,
    y: Number(rect.y) || 0,
    w: Math.max(Number(rect.w ?? rect.width) || 0, 0.01),
    h: Math.max(Number(rect.h ?? rect.height) || 0, 0.01),
  };
}

export function normalizeWorldRectValues(startX, startY, endX, endY) {
  const safeStartX = Number(startX) || 0;
  const safeStartY = Number(startY) || 0;
  const safeEndX = Number(endX) || 0;
  const safeEndY = Number(endY) || 0;
  return {
    x: roundMetric(Math.min(safeStartX, safeEndX)),
    y: roundMetric(Math.min(safeStartY, safeEndY)),
    width: roundMetric(Math.abs(safeEndX - safeStartX)),
    height: roundMetric(Math.abs(safeEndY - safeStartY)),
  };
}

export function draftRectWithModifiersValues(anchorX, anchorY, currentX, currentY, options = {}) {
  const safeAnchorX = Number(anchorX) || 0;
  const safeAnchorY = Number(anchorY) || 0;
  let startX = safeAnchorX;
  let startY = safeAnchorY;
  let endX = Number(currentX) || 0;
  let endY = Number(currentY) || 0;
  const keepSquare = options.keepSquare === true;
  const fromCenter = options.fromCenter === true;

  if (keepSquare) {
    const dx = endX - startX;
    const dy = endY - startY;
    const signX = dx < 0 ? -1 : 1;
    const signY = dy < 0 ? -1 : 1;
    const size = Math.max(Math.abs(dx), Math.abs(dy), DOCUMENT_RESIZE_MIN_SIZE);
    endX = startX + size * signX;
    endY = startY + size * signY;
  }

  if (fromCenter) {
    const dx = endX - startX;
    const dy = endY - startY;
    startX = safeAnchorX - dx;
    startY = safeAnchorY - dy;
  }

  return {
    startX: roundMetric(startX),
    startY: roundMetric(startY),
    endX: roundMetric(endX),
    endY: roundMetric(endY),
  };
}

export function constrainLineEndpointValues(startX, startY, endX, endY) {
  const safeStartX = Number(startX) || 0;
  const safeStartY = Number(startY) || 0;
  const dx = (Number(endX) || 0) - safeStartX;
  const dy = (Number(endY) || 0) - safeStartY;
  if (!(Math.hypot(dx, dy) > Number.EPSILON)) {
    return { x: roundMetric(safeStartX), y: roundMetric(safeStartY) };
  }
  const snap = Math.PI / 4;
  const snappedAngle = Math.round(Math.atan2(dy, dx) / snap) * snap;
  const unitX = Math.cos(snappedAngle);
  const unitY = Math.sin(snappedAngle);
  const projectedLength = (dx * unitX) + (dy * unitY);
  return {
    x: roundMetric(safeStartX + (unitX * projectedLength)),
    y: roundMetric(safeStartY + (unitY * projectedLength)),
  };
}

export function translateWorldRectValues(rect, deltaX, deltaY) {
  const safeRect = normalizeRect(rect) || { x: 0, y: 0, w: 1, h: 1 };
  return {
    x: roundMetric(safeRect.x + (Number(deltaX) || 0)),
    y: roundMetric(safeRect.y + (Number(deltaY) || 0)),
    width: roundMetric(safeRect.w),
    height: roundMetric(safeRect.h),
  };
}

export function translateLineSegmentValues(line, deltaX, deltaY) {
  const offsetX = Number(deltaX) || 0;
  const offsetY = Number(deltaY) || 0;
  return {
    x1: roundMetric((Number(line?.x1) || 0) + offsetX),
    y1: roundMetric((Number(line?.y1) || 0) + offsetY),
    x2: roundMetric((Number(line?.x2) || 0) + offsetX),
    y2: roundMetric((Number(line?.y2) || 0) + offsetY),
  };
}

export function flattenPathPoints(points) {
  return Array.isArray(points)
    ? points.flatMap((point) => [Number(point?.x) || 0, Number(point?.y) || 0])
    : [];
}

export function inflatePathPoints(flatPoints) {
  const points = [];
  const list = Array.from(flatPoints || []);
  for (let index = 0; index + 1 < list.length; index += 2) {
    points.push({
      x: roundMetric(Number(list[index]) || 0),
      y: roundMetric(Number(list[index + 1]) || 0),
    });
  }
  return points;
}

export function signedPolygonArea(points) {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    area += (current.x * next.y) - (next.x * current.y);
  }
  return area / 2;
}

export function pointInTriangle(point, a, b, c) {
  const area = (p1, p2, p3) => (
    ((p2.x - p1.x) * (p3.y - p1.y)) -
    ((p2.y - p1.y) * (p3.x - p1.x))
  );
  const ab = area(a, b, point);
  const bc = area(b, c, point);
  const ca = area(c, a, point);
  const hasNegative = ab < -0.001 || bc < -0.001 || ca < -0.001;
  const hasPositive = ab > 0.001 || bc > 0.001 || ca > 0.001;
  return !(hasNegative && hasPositive);
}

export function polygonLooksConvex(points, winding) {
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const c = points[(index + 2) % points.length];
    const cross = ((b.x - a.x) * (c.y - b.y)) - ((b.y - a.y) * (c.x - b.x));
    if (Math.abs(cross) < 0.001) {
      continue;
    }
    if (Math.sign(cross) !== winding) {
      return false;
    }
  }
  return true;
}

export function sanitizeTriangulationPoints(points, maxPoints = 144) {
  const cleaned = [];
  for (const point of points || []) {
    const next = {
      x: roundMetric(Number(point?.x) || 0),
      y: roundMetric(Number(point?.y) || 0),
    };
    if (!Number.isFinite(next.x) || !Number.isFinite(next.y)) {
      return [];
    }
    const previous = cleaned[cleaned.length - 1];
    if (previous && Math.abs(previous.x - next.x) <= 0.001 && Math.abs(previous.y - next.y) <= 0.001) {
      continue;
    }
    cleaned.push(next);
  }
  if (
    cleaned.length > 1 &&
    Math.abs(cleaned[0].x - cleaned[cleaned.length - 1].x) <= 0.001 &&
    Math.abs(cleaned[0].y - cleaned[cleaned.length - 1].y) <= 0.001
  ) {
    cleaned.pop();
  }
  return cleaned.length >= 3 && cleaned.length <= maxPoints ? cleaned : [];
}

export function triangulateSimplePolygonValues(points, maxPoints = 144) {
  const cleaned = sanitizeTriangulationPoints(points, maxPoints);
  if (cleaned.length < 3) {
    return null;
  }
  const area = signedPolygonArea(cleaned);
  if (Math.abs(area) < 0.01) {
    return null;
  }
  const winding = Math.sign(area);
  const triangles = [];
  if (polygonLooksConvex(cleaned, winding)) {
    for (let index = 1; index < cleaned.length - 1; index += 1) {
      triangles.push([cleaned[0], cleaned[index], cleaned[index + 1]]);
    }
    return triangles;
  }
  const vertices = cleaned.map((_, index) => index);
  let guard = 0;
  while (vertices.length > 3 && guard < cleaned.length * cleaned.length) {
    let clipped = false;
    for (let vertexIndex = 0; vertexIndex < vertices.length; vertexIndex += 1) {
      const previousIndex = vertices[(vertexIndex + vertices.length - 1) % vertices.length];
      const currentIndex = vertices[vertexIndex];
      const nextIndex = vertices[(vertexIndex + 1) % vertices.length];
      const a = cleaned[previousIndex];
      const b = cleaned[currentIndex];
      const c = cleaned[nextIndex];
      const cross = ((b.x - a.x) * (c.y - b.y)) - ((b.y - a.y) * (c.x - b.x));
      if (Math.abs(cross) < 0.001 || Math.sign(cross) !== winding) {
        continue;
      }
      let containsPoint = false;
      for (const candidateIndex of vertices) {
        if (candidateIndex === previousIndex || candidateIndex === currentIndex || candidateIndex === nextIndex) {
          continue;
        }
        if (pointInTriangle(cleaned[candidateIndex], a, b, c)) {
          containsPoint = true;
          break;
        }
      }
      if (containsPoint) {
        continue;
      }
      triangles.push([a, b, c]);
      vertices.splice(vertexIndex, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      return null;
    }
    guard += 1;
  }
  if (vertices.length === 3) {
    triangles.push([cleaned[vertices[0]], cleaned[vertices[1]], cleaned[vertices[2]]]);
  }
  return triangles.length ? triangles : null;
}

export function pointInPolygonEvenOdd(point, contour) {
  let inside = false;
  let previous = contour[contour.length - 1];
  for (const current of contour) {
    const crosses = (current.y > point.y) !== (previous.y > point.y);
    if (crosses) {
      const denominator = previous.y - current.y;
      if (Math.abs(denominator) > 0.000001) {
        const x = current.x + ((point.y - current.y) * (previous.x - current.x)) / denominator;
        if (point.x < x) {
          inside = !inside;
        }
      }
    }
    previous = current;
  }
  return inside;
}

export function pointInPolygonNonZero(point, contour) {
  let windingNumber = 0;
  for (let index = 0; index < contour.length; index += 1) {
    const a = contour[index];
    const b = contour[(index + 1) % contour.length];
    const cross = ((b.x - a.x) * (point.y - a.y)) - ((point.x - a.x) * (b.y - a.y));
    if (a.y <= point.y) {
      if (b.y > point.y && cross > 0) {
        windingNumber += 1;
      }
    } else if (b.y <= point.y && cross < 0) {
      windingNumber -= 1;
    }
  }
  return windingNumber !== 0;
}

export function triangleCentroid(a, b, c) {
  return {
    x: (a.x + b.x + c.x) / 3,
    y: (a.y + b.y + c.y) / 3,
  };
}

export function triangulateCompoundPolygonValues(points, contourLengths, fillRule = 'NONZERO') {
  const flatPoints = flattenPathPoints(points);
  const lengths = Array.isArray(contourLengths) ? contourLengths.map((value) => Math.max(Math.round(Number(value) || 0), 0)) : [];
  if (flatPoints.length < 6 || !lengths.length || lengths.length > 32) {
    return null;
  }
  const contours = [];
  let cursor = 0;
  for (const length of lengths) {
    const valueCount = length * 2;
    if (length < 3 || length > 144 || cursor + valueCount > flatPoints.length) {
      return null;
    }
    const contour = sanitizeTriangulationPoints(inflatePathPoints(flatPoints.slice(cursor, cursor + valueCount)), 144);
    if (contour.length < 3 || Math.abs(signedPolygonArea(contour)) < 0.01) {
      return null;
    }
    contours.push(contour);
    cursor += valueCount;
  }
  if (cursor !== flatPoints.length) {
    return null;
  }
  const evenOdd = String(fillRule || 'NONZERO').toUpperCase() === 'ODD';
  const output = [];
  for (const contour of contours) {
    const triangles = triangulateSimplePolygonValues(contour, 144);
    if (!triangles?.length) {
      return null;
    }
    for (const triangle of triangles) {
      const centroid = triangleCentroid(triangle[0], triangle[1], triangle[2]);
      const filled = evenOdd
        ? contours.filter((candidate) => pointInPolygonEvenOdd(centroid, candidate)).length % 2 === 1
        : contours.some((candidate) => pointInPolygonNonZero(centroid, candidate));
      if (filled) {
        output.push(triangle);
      }
    }
  }
  return output.length ? output : null;
}

export function pathBoundsFromFlatPointsValues(flatPoints) {
  const points = inflatePathPoints(flatPoints);
  if (!points.length) {
    return null;
  }
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: roundMetric(minX),
    y: roundMetric(minY),
    width: roundMetric(Math.max(maxX - minX, 1)),
    height: roundMetric(Math.max(maxY - minY, 1)),
  };
}

export function updatePointInFlatPathValues(flatPoints, pointIndex, worldX, worldY) {
  return inflatePathPoints(
    flattenPathPoints(inflatePathPoints(flatPoints)).map((value, index) => {
      const targetOffset = Math.max(Math.round(Number(pointIndex) || 0), 0) * 2;
      if (index === targetOffset) {
        return roundMetric(Number(worldX) || 0);
      }
      if (index === targetOffset + 1) {
        return roundMetric(Number(worldY) || 0);
      }
      return roundMetric(Number(value) || 0);
    }),
  );
}

export function translatePathPointsValues(flatPoints, deltaX, deltaY) {
  const offsetX = Number(deltaX) || 0;
  const offsetY = Number(deltaY) || 0;
  return inflatePathPoints(
    flattenPathPoints(inflatePathPoints(flatPoints)).map((value, index) => (
      roundMetric(Number(value) || 0) + (index % 2 === 0 ? offsetX : offsetY)
    )),
  );
}

export function penDraftClickActionValues(flatPoints, nextX, nextY, zoom) {
  const points = inflatePathPoints(flatPoints);
  const safeNextX = roundMetric(Number(nextX) || 0);
  const safeNextY = roundMetric(Number(nextY) || 0);
  if (points.length >= 3) {
    const firstPoint = points[0];
    const closeThreshold = Math.max(12 / Math.max(Number(zoom) || 0.001, 0.001), 6);
    const closingDistance = Math.hypot(safeNextX - firstPoint.x, safeNextY - firstPoint.y);
    if (closingDistance <= closeThreshold) {
      return { kind: 'close', x: safeNextX, y: safeNextY };
    }
  }
  if (points.length) {
    const lastPoint = points[points.length - 1];
    const duplicateDistance = Math.hypot(safeNextX - lastPoint.x, safeNextY - lastPoint.y);
    if (duplicateDistance < 0.8) {
      return { kind: 'ignore', x: safeNextX, y: safeNextY };
    }
  }
  return { kind: 'append', x: safeNextX, y: safeNextY };
}

export function relativePathPointsValues(flatPoints, originX, originY) {
  const offsetX = Number(originX) || 0;
  const offsetY = Number(originY) || 0;
  return inflatePathPoints(
    flattenPathPoints(inflatePathPoints(flatPoints)).map((value, index) => (
      roundMetric((Number(value) || 0) - (index % 2 === 0 ? offsetX : offsetY))
    )),
  );
}

export function lineBoxMetricsValues(startX, startY, endX, endY) {
  const safeStartX = Number(startX) || 0;
  const safeStartY = Number(startY) || 0;
  const safeEndX = Number(endX) || 0;
  const safeEndY = Number(endY) || 0;
  const minX = Math.min(safeStartX, safeEndX);
  const minY = Math.min(safeStartY, safeEndY);
  return {
    x: roundMetric(minX),
    y: roundMetric(minY),
    width: roundMetric(Math.max(Math.abs(safeEndX - safeStartX), 1)),
    height: roundMetric(Math.max(Math.abs(safeEndY - safeStartY), 1)),
    localStartX: roundMetric(safeStartX - minX),
    localStartY: roundMetric(safeStartY - minY),
    localEndX: roundMetric(safeEndX - minX),
    localEndY: roundMetric(safeEndY - minY),
  };
}

export function commitPathPointsValues(flatPoints, minPoints = 2) {
  const points = inflatePathPoints(flatPoints);
  return points.length >= Math.max(Math.round(Number(minPoints) || 0), 0)
    ? points
    : [];
}

export function commitLineSegmentValues(startX, startY, endX, endY, minLength = 8) {
  const dx = (Number(endX) || 0) - (Number(startX) || 0);
  const dy = (Number(endY) || 0) - (Number(startY) || 0);
  if (Math.hypot(dx, dy) < Math.max(Number(minLength) || 0, 0)) {
    return null;
  }
  return {
    startX: roundMetric(Number(startX) || 0),
    startY: roundMetric(Number(startY) || 0),
    endX: roundMetric(Number(endX) || 0),
    endY: roundMetric(Number(endY) || 0),
  };
}

export function commitRectValues(startX, startY, endX, endY, minWidth = 8, minHeight = 8) {
  const rect = normalizeWorldRectValues(startX, startY, endX, endY);
  return rect.width >= Math.max(Number(minWidth) || 0, 0) && rect.height >= Math.max(Number(minHeight) || 0, 0)
    ? rect
    : null;
}

export function scaleUniformCornerRadiusValue(radius, originW, originH, nextW, nextH) {
  const safeOriginW = Math.max(Number(originW) || 0, 1);
  const safeOriginH = Math.max(Number(originH) || 0, 1);
  const safeNextW = Math.max(Number(nextW) || 0, 1);
  const safeNextH = Math.max(Number(nextH) || 0, 1);
  const scale = Math.min(safeNextW / safeOriginW, safeNextH / safeOriginH);
  return roundMetric(Math.max(Math.min((Number(radius) || 0) * scale, safeNextW / 2, safeNextH / 2), 0));
}

export function scaleCornerRadiiValues(radii, originW, originH, nextW, nextH) {
  const safeOriginW = Math.max(Number(originW) || 0, 1);
  const safeOriginH = Math.max(Number(originH) || 0, 1);
  const safeNextW = Math.max(Number(nextW) || 0, 1);
  const safeNextH = Math.max(Number(nextH) || 0, 1);
  const scale = Math.min(safeNextW / safeOriginW, safeNextH / safeOriginH);
  const list = Array.isArray(radii) ? radii : [0, 0, 0, 0];
  return [0, 1, 2, 3].map((index) =>
    roundMetric(Math.max(Math.min((Number(list[index]) || 0) * scale, safeNextW / 2, safeNextH / 2), 0))
  );
}

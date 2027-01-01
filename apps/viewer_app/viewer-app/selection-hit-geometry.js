function finiteMetric(value, fallback = 0) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function finiteAffineMatrix(matrix) {
  if (!matrix || typeof matrix !== 'object') return null;
  const values = {
    m00: Number(matrix.m00),
    m01: Number(matrix.m01),
    m02: Number(matrix.m02),
    m10: Number(matrix.m10),
    m11: Number(matrix.m11),
    m12: Number(matrix.m12),
  };
  return Object.values(values).every(Number.isFinite) ? values : null;
}

function affinePoint(matrix, x, y) {
  return {
    x: (matrix.m00 * x) + (matrix.m01 * y) + matrix.m02,
    y: (matrix.m10 * x) + (matrix.m11 * y) + matrix.m12,
  };
}

function affineCorners(matrix, width, height) {
  return [
    affinePoint(matrix, 0, 0),
    affinePoint(matrix, width, 0),
    affinePoint(matrix, width, height),
    affinePoint(matrix, 0, height),
  ];
}

function boundsForPoints(points) {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const right = Math.max(...xs);
  const bottom = Math.max(...ys);
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function decodedBoundsMatch(record, bounds, tolerance) {
  const expected = {
    x: Number(record?.x),
    y: Number(record?.y),
    width: Number(record?.width),
    height: Number(record?.height),
  };
  if (!Object.values(expected).every(Number.isFinite)) return false;
  const allowed = Math.max(
    Number(tolerance) || 0.05,
    Math.max(expected.width, expected.height) * 0.0001,
  );
  return (
    Math.abs(bounds.x - expected.x) <= allowed
    && Math.abs(bounds.y - expected.y) <= allowed
    && Math.abs(bounds.width - expected.width) <= allowed
    && Math.abs(bounds.height - expected.height) <= allowed
  );
}

export function selectionAffineGeometry(record, options = {}) {
  const matrix = finiteAffineMatrix(record?.absoluteTransform);
  const width = finiteMetric(record?.localWidth, 0);
  const height = finiteMetric(record?.localHeight, 0);
  if (!matrix || !(width > 0) || !(height > 0)) return null;
  const determinant = (matrix.m00 * matrix.m11) - (matrix.m01 * matrix.m10);
  if (Math.abs(determinant) <= 0.000001) return null;
  const corners = affineCorners(matrix, width, height);
  const bounds = boundsForPoints(corners);
  if (
    record?.affineTransformOwned !== true
    && !decodedBoundsMatch(record, bounds, options.tolerance)
  ) {
    return null;
  }
  return { matrix, width, height, corners, bounds };
}

export function selectionAffineLocalPoint(record, worldX, worldY, options = {}) {
  const geometry = selectionAffineGeometry(record, options);
  if (!geometry) return null;
  const { matrix } = geometry;
  const determinant = (matrix.m00 * matrix.m11) - (matrix.m01 * matrix.m10);
  if (Math.abs(determinant) <= 0.000001) return null;
  const dx = Number(worldX) - matrix.m02;
  const dy = Number(worldY) - matrix.m12;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  return {
    x: ((matrix.m11 * dx) - (matrix.m01 * dy)) / determinant,
    y: ((-matrix.m10 * dx) + (matrix.m00 * dy)) / determinant,
  };
}

export function selectionAffinePointHit(record, worldX, worldY, options = {}) {
  const geometry = selectionAffineGeometry(record, options);
  if (!geometry) return null;
  const point = selectionAffineLocalPoint(record, worldX, worldY, options);
  if (!point) return false;
  return (
    point.x >= 0
    && point.y >= 0
    && point.x <= geometry.width
    && point.y <= geometry.height
  );
}

function projectionsOverlap(leftPoints, rightPoints, axis) {
  const project = (point) => (point.x * axis.x) + (point.y * axis.y);
  const left = leftPoints.map(project);
  const right = rightPoints.map(project);
  return Math.max(...left) >= Math.min(...right) && Math.max(...right) >= Math.min(...left);
}

export function selectionAffineRectIntersects(record, rect, options = {}) {
  const geometry = selectionAffineGeometry(record, options);
  if (!geometry) return null;
  const x = Number(rect?.x);
  const y = Number(rect?.y);
  const width = Number(rect?.width ?? rect?.w);
  const height = Number(rect?.height ?? rect?.h);
  if (![x, y, width, height].every(Number.isFinite) || !(width > 0) || !(height > 0)) {
    return false;
  }
  const rectCorners = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
  const axes = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    {
      x: -(geometry.corners[1].y - geometry.corners[0].y),
      y: geometry.corners[1].x - geometry.corners[0].x,
    },
    {
      x: -(geometry.corners[3].y - geometry.corners[0].y),
      y: geometry.corners[3].x - geometry.corners[0].x,
    },
  ];
  return axes.every((axis) => projectionsOverlap(geometry.corners, rectCorners, axis));
}

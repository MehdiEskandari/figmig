function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizedRect(rect) {
  if (!rect) {
    return null;
  }
  const rawWidth = finite(rect.width ?? rect.w, 0);
  const rawHeight = finite(rect.height ?? rect.h, 0);
  const rawX = finite(rect.x, 0);
  const rawY = finite(rect.y, 0);
  const x = rawWidth < 0 ? rawX + rawWidth : rawX;
  const y = rawHeight < 0 ? rawY + rawHeight : rawY;
  const width = Math.abs(rawWidth);
  const height = Math.abs(rawHeight);
  return {
    x,
    y,
    width,
    height,
    right: x + width,
    bottom: y + height,
  };
}

function overlapMidpoint(startA, endA, startB, endB) {
  const start = Math.max(startA, startB);
  const end = Math.min(endA, endB);
  return start <= end ? (start + end) * 0.5 : null;
}

function roundedDistance(value) {
  return Math.round(Math.max(finite(value, 0), 0) * 100) / 100;
}

function horizontalSegment(from, to, cross, kind = 'gap') {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const value = roundedDistance(end - start);
  return value > 0 ? {
    axis: 'x',
    start,
    end,
    cross,
    value,
    kind,
  } : null;
}

function verticalSegment(from, to, cross, kind = 'gap') {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const value = roundedDistance(end - start);
  return value > 0 ? {
    axis: 'y',
    start,
    end,
    cross,
    value,
    kind,
  } : null;
}

/**
 * Return the same useful distance classes exposed by Figma Dev Mode:
 * external gaps when layers are separated and edge insets when they overlap
 * or one layer is nested inside the other.
 */
export function devModeMeasurementsBetweenRects(sourceRect, targetRect) {
  const source = normalizedRect(sourceRect);
  const target = normalizedRect(targetRect);
  if (!source || !target) {
    return [];
  }

  const measurements = [];
  const verticalOverlap = overlapMidpoint(source.y, source.bottom, target.y, target.bottom);
  const horizontalOverlap = overlapMidpoint(source.x, source.right, target.x, target.right);
  let hasExternalRelation = false;

  if (source.right <= target.x) {
    hasExternalRelation = true;
    measurements.push(horizontalSegment(
      source.right,
      target.x,
      verticalOverlap ?? ((source.bottom + target.y) * 0.5),
    ));
  } else if (target.right <= source.x) {
    hasExternalRelation = true;
    measurements.push(horizontalSegment(
      target.right,
      source.x,
      verticalOverlap ?? ((target.bottom + source.y) * 0.5),
    ));
  }

  if (source.bottom <= target.y) {
    hasExternalRelation = true;
    measurements.push(verticalSegment(
      source.bottom,
      target.y,
      horizontalOverlap ?? ((source.right + target.x) * 0.5),
    ));
  } else if (target.bottom <= source.y) {
    hasExternalRelation = true;
    measurements.push(verticalSegment(
      target.bottom,
      source.y,
      horizontalOverlap ?? ((target.right + source.x) * 0.5),
    ));
  }

  if (!hasExternalRelation) {
    const overlapCenterY = verticalOverlap ?? ((source.y + source.bottom) * 0.5);
    const overlapCenterX = horizontalOverlap ?? ((source.x + source.right) * 0.5);
    measurements.push(
      horizontalSegment(source.x, target.x, overlapCenterY, 'edge'),
      horizontalSegment(source.right, target.right, overlapCenterY, 'edge'),
      verticalSegment(source.y, target.y, overlapCenterX, 'edge'),
      verticalSegment(source.bottom, target.bottom, overlapCenterX, 'edge'),
    );
  }

  const seen = new Set();
  return measurements.filter((measurement) => {
    if (!measurement) {
      return false;
    }
    const key = [measurement.axis, measurement.start, measurement.end, measurement.cross].join(':');
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

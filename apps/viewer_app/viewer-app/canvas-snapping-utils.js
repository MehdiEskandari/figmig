const ALWAYS_PIXEL_GRID_NODE_TYPES = new Set([
  'FRAME',
  'SECTION',
  'COMPONENT',
  'COMPONENT_SET',
  'SYMBOL',
]);

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function roundedMetric(value) {
  return Math.round(finiteNumber(value) * 10000) / 10000 || 0;
}

export function canvasNodeAlwaysSnapsToPixelGrid(nodeOrType) {
  const type = typeof nodeOrType === 'string'
    ? nodeOrType
    : nodeOrType?.type || nodeOrType?.shapeType || '';
  return ALWAYS_PIXEL_GRID_NODE_TYPES.has(String(type || '').trim().toUpperCase());
}

// Each move or resize owns an immutable snapshot. Index it once and discard
// the index with the gesture, even if the gesture is cancelled on blur.
const guideIndexes = new WeakMap();

export function snapGuideIndex(candidates, axis, pointsForRect) {
  let indexes = guideIndexes.get(candidates);
  if (!indexes) {
    const distinct = { x: new Map(), y: new Map() };
    for (const candidate of candidates) {
      const points = pointsForRect(candidate?.rect);
      if (!points) continue;
      for (const key of ['x', 'y']) {
        const values = distinct[key];
        for (const { value, priority } of points[key]) {
          if (!Number.isFinite(value)) continue;
          const current = values.get(value);
          if (!current || priority < current.priority || (priority === current.priority
            && String(candidate.id).localeCompare(String(current.candidate.id)) < 0)) {
            values.set(value, { value, priority, candidate });
          }
        }
      }
    }
    const sorted = map => [...map.values()].sort((a, b) => a.value - b.value);
    indexes = { x: sorted(distinct.x), y: sorted(distinct.y) };
    guideIndexes.set(candidates, indexes);
  }
  return indexes[axis];
}

export function firstSnapGuideAtOrAfter(guides, value) {
  let lo = 0;
  let hi = guides.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (guides[mid].value < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function snapMoveDeltaToPixelGrid(originRect, dx, dy, options = {}) {
  const next = {
    dx: roundedMetric(dx),
    dy: roundedMetric(dy),
    snappedX: false,
    snappedY: false,
  };
  if ((!options.enabled && !options.force) || !originRect) {
    return next;
  }
  const originX = Number(originRect.x);
  const originY = Number(originRect.y);
  // Keep the original subpixel coordinate on an untouched or locked axis.
  if (
    next.dx !== 0
    && options.allowX !== false
    && options.blockX !== true
    && Number.isFinite(originX)
  ) {
    next.dx = roundedMetric(Math.round(originX + next.dx) - originX);
    next.snappedX = true;
  }
  if (
    next.dy !== 0
    && options.allowY !== false
    && options.blockY !== true
    && Number.isFinite(originY)
  ) {
    next.dy = roundedMetric(Math.round(originY + next.dy) - originY);
    next.snappedY = true;
  }
  return next;
}

export function snapPointToPixelGrid(point, options = {}) {
  const next = {
    x: roundedMetric(point?.x),
    y: roundedMetric(point?.y),
    snappedX: false,
    snappedY: false,
  };
  if ((!options.enabled && !options.force) || !point) {
    return next;
  }
  if (options.allowX !== false && options.blockX !== true) {
    next.x = Math.round(next.x);
    next.snappedX = true;
  }
  if (options.allowY !== false && options.blockY !== true) {
    next.y = Math.round(next.y);
    next.snappedY = true;
  }
  return next;
}

export function snapAlignmentMatchesFinalGeometry(snap, tolerance = 0.0001) {
  const delta = Number(snap?.delta);
  const maximumDifference = Math.max(finiteNumber(tolerance, 0.0001), 0);
  return Number.isFinite(delta) && Math.abs(delta) <= maximumDifference;
}

function nearestGeometryAxisSnap(axis, movedPoint, candidates, threshold) {
  let best = null;
  for (const candidate of candidates || []) {
    const candidateValue = Number(candidate?.[axis]);
    if (!Number.isFinite(candidateValue)) {
      continue;
    }
    const delta = roundedMetric(candidateValue - movedPoint[axis]);
    const distance = Math.abs(delta);
    if (distance > threshold) {
      continue;
    }
    if (
      !best
      || distance < best.distance - 0.0001
      || (
        Math.abs(distance - best.distance) <= 0.0001
        && String(candidate.id || '').localeCompare(String(best.candidate?.id || '')) < 0
      )
    ) {
      best = { candidate, delta, distance };
    }
  }
  return best;
}

export function snapVectorPointDeltaToGeometry(
  origin,
  dx,
  dy,
  candidates = [],
  options = {},
) {
  const next = {
    dx: roundedMetric(dx),
    dy: roundedMetric(dy),
    guides: [],
    snappedX: false,
    snappedY: false,
  };
  if (
    options.enabled === false
    || options.temporaryDisabled === true
    || !origin
    || !Array.isArray(candidates)
    || !candidates.length
  ) {
    return next;
  }
  const threshold = Math.max(finiteNumber(options.threshold), 0);
  const moved = {
    x: roundedMetric(finiteNumber(origin.x) + next.dx),
    y: roundedMetric(finiteNumber(origin.y) + next.dy),
  };
  const snapX = nearestGeometryAxisSnap('x', moved, candidates, threshold);
  if (snapX) {
    next.dx = roundedMetric(next.dx + snapX.delta);
    next.snappedX = true;
    next.guides.push({
      axis: 'x',
      value: roundedMetric(snapX.candidate.x),
      start: roundedMetric(Math.min(moved.y, finiteNumber(snapX.candidate.y))),
      end: roundedMetric(Math.max(moved.y, finiteNumber(snapX.candidate.y))),
    });
  }
  const movedAfterX = {
    x: roundedMetric(finiteNumber(origin.x) + next.dx),
    y: moved.y,
  };
  const snapY = nearestGeometryAxisSnap('y', movedAfterX, candidates, threshold);
  if (snapY) {
    next.dy = roundedMetric(next.dy + snapY.delta);
    next.snappedY = true;
    next.guides.push({
      axis: 'y',
      value: roundedMetric(snapY.candidate.y),
      start: roundedMetric(Math.min(movedAfterX.x, finiteNumber(snapY.candidate.x))),
      end: roundedMetric(Math.max(movedAfterX.x, finiteNumber(snapY.candidate.x))),
    });
  }
  return next;
}

export function vectorPointInspectorCoordinates(node, points = []) {
  const selectedPoints = Array.isArray(points) ? points.filter(Boolean) : [];
  const sharedValue = (property) => {
    if (!selectedPoints.length) {
      return '';
    }
    const origin = finiteNumber(node?.[property]);
    const values = selectedPoints.map((point) => (
      roundedMetric(origin + finiteNumber(point?.[property]))
    ));
    return values.every((value) => Math.abs(value - values[0]) <= 0.0005)
      ? values[0]
      : 'Mixed';
  };
  return {
    x: sharedValue('x'),
    y: sharedValue('y'),
  };
}

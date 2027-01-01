function finiteNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function translatedPoint(point, anchor, opposite, mirrorMode, roundMetric) {
  const next = {
    x: roundMetric(finiteNumber(point?.x, anchor.x)),
    y: roundMetric(finiteNumber(point?.y, anchor.y)),
  };
  if (!opposite || !['ANGLE', 'ANGLE_AND_LENGTH'].includes(mirrorMode)) {
    return { next, reflected: opposite };
  }
  const deltaX = next.x - anchor.x;
  const deltaY = next.y - anchor.y;
  const nextLength = Math.hypot(deltaX, deltaY);
  if (nextLength < 0.0001) {
    return { next, reflected: opposite };
  }
  const oppositeLength = mirrorMode === 'ANGLE_AND_LENGTH'
    ? nextLength
    : Math.max(
      Math.hypot(
        finiteNumber(opposite.x, anchor.x) - anchor.x,
        finiteNumber(opposite.y, anchor.y) - anchor.y,
      ),
      0.0001,
    );
  return {
    next,
    reflected: {
      x: roundMetric(anchor.x - ((deltaX / nextLength) * oppositeLength)),
      y: roundMetric(anchor.y - ((deltaY / nextLength) * oppositeLength)),
    },
  };
}

export function localVectorWithDraggedControlHandle(
  item,
  pointIndex,
  controlKind,
  worldPoint,
  options = {},
) {
  if (!item || item.kind !== 'pen' || !Array.isArray(item.points)) {
    return item;
  }
  const index = Number(pointIndex);
  const kind = String(controlKind || '').toLowerCase();
  const key = kind === 'in' ? 'controlIn' : kind === 'out' ? 'controlOut' : '';
  const oppositeKey = key === 'controlIn' ? 'controlOut' : 'controlIn';
  const point = Number.isInteger(index) ? item.points[index] : null;
  if (!point || !key || !point[key]) {
    return item;
  }
  const roundMetric = typeof options.roundMetric === 'function'
    ? options.roundMetric
    : (value) => value;
  const anchor = {
    x: finiteNumber(point.x),
    y: finiteNumber(point.y),
  };
  const mirrorMode = ['ANGLE', 'ANGLE_AND_LENGTH'].includes(
    String(point.mirrorMode || '').toUpperCase(),
  )
    ? String(point.mirrorMode).toUpperCase()
    : 'NONE';
  const { next, reflected } = translatedPoint(
    worldPoint,
    anchor,
    point[oppositeKey],
    mirrorMode,
    roundMetric,
  );
  return {
    ...item,
    points: item.points.map((candidate, candidateIndex) => candidateIndex === index ? {
      ...candidate,
      [key]: next,
      ...(point[oppositeKey] && reflected ? { [oppositeKey]: reflected } : {}),
    } : candidate),
  };
}

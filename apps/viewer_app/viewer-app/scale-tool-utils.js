const ANCHOR_COLUMNS = [0, 0.5, 1];
const ANCHOR_ROWS = [0, 0.5, 1];

export const SCALE_ANCHORS = [
  { id: 0, label: 'Align top left', x: 0, y: 0 },
  { id: 1, label: 'Align top center', x: 0.5, y: 0 },
  { id: 2, label: 'Align top right', x: 1, y: 0 },
  { id: 3, label: 'Align left', x: 0, y: 0.5 },
  { id: 4, label: 'Align center', x: 0.5, y: 0.5 },
  { id: 5, label: 'Align right', x: 1, y: 0.5 },
  { id: 6, label: 'Align bottom left', x: 0, y: 1 },
  { id: 7, label: 'Align bottom center', x: 0.5, y: 1 },
  { id: 8, label: 'Align bottom right', x: 1, y: 1 },
];

export function scaleAnchorForIndex(index = 4) {
  return SCALE_ANCHORS[Number.isInteger(Number(index)) ? Number(index) : 4] || SCALE_ANCHORS[4];
}

export function scaleAnchorIndexForHandle(handle) {
  const opposite = {
    nw: 8,
    n: 7,
    ne: 6,
    e: 3,
    se: 0,
    s: 1,
    sw: 2,
    w: 5,
    start: 8,
    end: 0,
  };
  return opposite[handle] ?? 4;
}

export function scaleToolTargetEligible(options = {}) {
  return (
    options.effectivelyVisible !== false
    && options.effectivelyLocked !== true
    && options.nestedInInstance !== true
  );
}

export function scaleRectFromFactor(rect, factor, anchorIndex = 4, minSize = 0.01) {
  if (!rect) {
    return null;
  }
  const safeFactor = Math.max(Number(factor) || 0, 0.0001);
  const width = Math.max(Number(rect.width ?? rect.w) || minSize, minSize);
  const height = Math.max(Number(rect.height ?? rect.h) || minSize, minSize);
  const anchor = scaleAnchorForIndex(anchorIndex);
  const anchorX = (Number(rect.x) || 0) + width * anchor.x;
  const anchorY = (Number(rect.y) || 0) + height * anchor.y;
  const nextWidth = Math.max(width * safeFactor, minSize);
  const nextHeight = Math.max(height * safeFactor, minSize);
  return {
    x: anchorX - nextWidth * anchor.x,
    y: anchorY - nextHeight * anchor.y,
    width: nextWidth,
    height: nextHeight,
  };
}

function scaledNumber(value, factor, minimum = null) {
  if (!Number.isFinite(Number(value))) {
    return value;
  }
  const scaled = Number(value) * factor;
  return minimum == null ? scaled : Math.max(scaled, minimum);
}

function scalePixelMetric(value, factor) {
  if (Number.isFinite(Number(value))) {
    return Number(value) * factor;
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const unit = String(value.unit || value.units || '').toUpperCase();
  if (unit && unit !== 'PIXELS' && unit !== 'PX') {
    return value;
  }
  if (!Number.isFinite(Number(value.value))) {
    return value;
  }
  return { ...value, value: Number(value.value) * factor };
}

function scaleEffects(effects, factor) {
  if (!Array.isArray(effects)) {
    return effects;
  }
  return effects.map((effect) => {
    if (!effect || typeof effect !== 'object') {
      return effect;
    }
    return {
      ...effect,
      radius: scaledNumber(effect.radius, factor, 0),
      spread: scaledNumber(effect.spread, factor),
      offset: effect.offset && typeof effect.offset === 'object'
        ? {
            ...effect.offset,
            x: scaledNumber(effect.offset.x, factor),
            y: scaledNumber(effect.offset.y, factor),
          }
        : effect.offset,
    };
  });
}

function scaleStrokePaints(strokes, factor) {
  if (!Array.isArray(strokes)) {
    return strokes;
  }
  return strokes.map((stroke) => {
    if (!stroke || typeof stroke !== 'object') {
      return stroke;
    }
    return {
      ...stroke,
      strokeWeight: scaledNumber(stroke.strokeWeight, factor, 0.01),
      weight: scaledNumber(stroke.weight, factor, 0.01),
    };
  });
}

function scaleLayoutGrids(layoutGrids, factor) {
  if (!Array.isArray(layoutGrids)) {
    return layoutGrids;
  }
  const metricKeys = ['sectionSize', 'gutterSize', 'offset', 'size'];
  return layoutGrids.map((grid) => {
    if (!grid || typeof grid !== 'object') {
      return grid;
    }
    const next = { ...grid };
    metricKeys.forEach((key) => {
      if (Number.isFinite(Number(grid[key]))) {
        next[key] = scaledNumber(grid[key], factor, 0);
      }
    });
    return next;
  });
}

function scaleVectorWidthControls(controls, factor) {
  if (!Array.isArray(controls)) {
    return controls;
  }
  return controls.map((control) => {
    if (!control || typeof control !== 'object') {
      return control;
    }
    return {
      ...control,
      width: scaledNumber(control.width, factor),
    };
  });
}

function scaledStyleMetrics(record, factor) {
  const next = { ...record };
  const positiveMetrics = [
    'strokeWeight',
    'strokeTopWeight',
    'strokeRightWeight',
    'strokeBottomWeight',
    'strokeLeftWeight',
    'fontSize',
    'paragraphSpacing',
    'paragraphIndent',
    'cornerRadius',
    'itemSpacing',
    'counterAxisSpacing',
    'primaryAxisSpacing',
    'stackSpacing',
    'padding',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'horizontalPadding',
    'verticalPadding',
    'stackHorizontalPadding',
    'stackVerticalPadding',
  ];
  positiveMetrics.forEach((key) => {
    if (Number.isFinite(Number(record[key]))) {
      next[key] = scaledNumber(record[key], factor, key.includes('stroke') ? 0.01 : 0);
    }
  });
  if (Number.isFinite(Number(record.letterSpacing))) {
    next.letterSpacing = Number(record.letterSpacing) * factor;
  } else if (record.letterSpacing && typeof record.letterSpacing === 'object') {
    next.letterSpacing = scalePixelMetric(record.letterSpacing, factor);
  }
  next.lineHeight = scalePixelMetric(record.lineHeight, factor);
  next.lineHeightPx = scaledNumber(record.lineHeightPx, factor, 0);
  if (Array.isArray(record.cornerRadii)) {
    next.cornerRadii = record.cornerRadii.map((radius) => scaledNumber(radius, factor, 0));
  } else if (record.cornerRadii && typeof record.cornerRadii === 'object') {
    next.cornerRadii = Object.fromEntries(
      Object.entries(record.cornerRadii).map(([key, value]) => [key, scaledNumber(value, factor, 0)]),
    );
  }
  if (Array.isArray(record.dashPattern)) {
    next.dashPattern = record.dashPattern.map((value) => scaledNumber(value, factor, 0));
  }
  next.effects = scaleEffects(record.effects, factor);
  next.strokes = scaleStrokePaints(record.strokes, factor);
  next.layoutGrids = scaleLayoutGrids(record.layoutGrids, factor);
  next.vectorWidthControls = scaleVectorWidthControls(record.vectorWidthControls, factor);
  return next;
}

function scaleLocalMetricCoordinates(record, next, factor) {
  const metricKeys = [
    'localLineStartX',
    'localLineStartY',
    'localLineEndX',
    'localLineEndY',
    'textPathLocalStartX',
    'textPathLocalStartY',
    'textPathLocalEndX',
    'textPathLocalEndY',
    'textPathStartOffset',
  ];
  metricKeys.forEach((key) => {
    if (Number.isFinite(Number(record[key]))) {
      next[key] = Number(record[key]) * factor;
    }
  });
  return next;
}

function rounded(value, roundMetric) {
  return typeof roundMetric === 'function' ? roundMetric(value) : value;
}

export function scaleDocumentRecord(record, factor, anchorPoint, options = {}) {
  if (!record) {
    return record;
  }
  const safeFactor = Math.max(Number(factor) || 0, 0.0001);
  const roundMetric = options.roundMetric;
  const next = scaleLocalMetricCoordinates(record, scaledStyleMetrics(record, safeFactor), safeFactor);
  next.x = rounded(anchorPoint.x + ((Number(record.x) || 0) - anchorPoint.x) * safeFactor, roundMetric);
  next.y = rounded(anchorPoint.y + ((Number(record.y) || 0) - anchorPoint.y) * safeFactor, roundMetric);
  if (Number.isFinite(Number(record.width))) {
    next.width = rounded(Math.max(Number(record.width) * safeFactor, options.minSize || 0.01), roundMetric);
  }
  if (Number.isFinite(Number(record.height))) {
    next.height = rounded(Math.max(Number(record.height) * safeFactor, options.minSize || 0.01), roundMetric);
  }
  return next;
}

export function scaleDocumentBranchSnapshots(snapshotById, rootBefore, rootAfter, options = {}) {
  if (!(snapshotById instanceof Map) || !rootBefore || !rootAfter) {
    return [];
  }
  const beforeWidth = Math.max(Number(rootBefore.width) || options.minSize || 0.01, options.minSize || 0.01);
  const factor = Math.max(Number(rootAfter.width) / beforeWidth, 0.0001);
  const anchor = scaleAnchorForIndex(options.anchorIndex ?? 4);
  const anchorPoint = {
    x: (Number(rootBefore.x) || 0) + beforeWidth * anchor.x,
    y: (Number(rootBefore.y) || 0) + Math.max(Number(rootBefore.height) || 0.01, 0.01) * anchor.y,
  };
  const entries = [];
  snapshotById.forEach((snapshot, nodeId) => {
    const next = scaleDocumentRecord(snapshot, factor, anchorPoint, options);
    if (nodeId === rootBefore.id) {
      next.x = rootAfter.x;
      next.y = rootAfter.y;
      next.width = rootAfter.width;
      next.height = rootAfter.height;
    }
    entries.push({ nodeId, node: next });
  });
  return entries;
}

export function scaleLocalObjectRecord(record, factor, anchorPoint, options = {}) {
  if (!record) {
    return record;
  }
  const safeFactor = Math.max(Number(factor) || 0, 0.0001);
  const roundMetric = options.roundMetric;
  const scalePoint = (point) => {
    if (!point || typeof point !== 'object') {
      return point;
    }
    const scaleControl = (control) => control && typeof control === 'object'
      ? {
          ...control,
          x: rounded(anchorPoint.x + ((Number(control.x) || 0) - anchorPoint.x) * safeFactor, roundMetric),
          y: rounded(anchorPoint.y + ((Number(control.y) || 0) - anchorPoint.y) * safeFactor, roundMetric),
        }
      : control;
    return {
      ...point,
      x: rounded(anchorPoint.x + ((Number(point.x) || 0) - anchorPoint.x) * safeFactor, roundMetric),
      y: rounded(anchorPoint.y + ((Number(point.y) || 0) - anchorPoint.y) * safeFactor, roundMetric),
      controlIn: scaleControl(point.controlIn),
      controlOut: scaleControl(point.controlOut),
    };
  };
  const next = scaleLocalMetricCoordinates(record, scaledStyleMetrics(record, safeFactor), safeFactor);
  if (Number.isFinite(Number(record.x))) {
    next.x = rounded(anchorPoint.x + (Number(record.x) - anchorPoint.x) * safeFactor, roundMetric);
  }
  if (Number.isFinite(Number(record.y))) {
    next.y = rounded(anchorPoint.y + (Number(record.y) - anchorPoint.y) * safeFactor, roundMetric);
  }
  if (Number.isFinite(Number(record.width))) {
    next.width = rounded(Math.max(Number(record.width) * safeFactor, options.minSize || 0.01), roundMetric);
  }
  if (Number.isFinite(Number(record.height))) {
    next.height = rounded(Math.max(Number(record.height) * safeFactor, options.minSize || 0.01), roundMetric);
  }
  if (Number.isFinite(Number(record.x1))) {
    next.x1 = rounded(anchorPoint.x + (Number(record.x1) - anchorPoint.x) * safeFactor, roundMetric);
    next.y1 = rounded(anchorPoint.y + (Number(record.y1) - anchorPoint.y) * safeFactor, roundMetric);
    next.x2 = rounded(anchorPoint.x + (Number(record.x2) - anchorPoint.x) * safeFactor, roundMetric);
    next.y2 = rounded(anchorPoint.y + (Number(record.y2) - anchorPoint.y) * safeFactor, roundMetric);
  }
  if (Array.isArray(record.points)) {
    next.points = record.points.map(scalePoint);
  }
  return next;
}

export function scaleAnchorGridCoordinates(index) {
  const safeIndex = Math.max(0, Math.min(Number(index) || 0, 8));
  return {
    column: ANCHOR_COLUMNS[safeIndex % 3],
    row: ANCHOR_ROWS[Math.floor(safeIndex / 3)],
  };
}

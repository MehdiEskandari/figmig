const CORNER_KEYS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];

function finiteMetric(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(value, maximum));
}

function roundPathMetric(value) {
  const rounded = Math.round(finiteMetric(value) * 100) / 100;
  return Math.abs(rounded) < 0.005 ? 0 : rounded;
}

function pathMetric(value) {
  return String(roundPathMetric(value));
}

function normalizedInputRadii(cornerRadii = {}) {
  if (typeof cornerRadii === 'number') {
    const radius = Math.max(finiteMetric(cornerRadii), 0);
    return [radius, radius, radius, radius];
  }
  return CORNER_KEYS.map((key) => Math.max(finiteMetric(cornerRadii?.[key]), 0));
}

export function decodedCornerRadiiValues(node) {
  const cornerRadii = node?.cornerRadii || {};
  const hasIndependentCornerRadii = CORNER_KEYS.some(
    (key) => typeof cornerRadii[key] === 'number' && Number.isFinite(cornerRadii[key]),
  );
  const fallback = hasIndependentCornerRadii
    ? 0
    : (typeof node?.cornerRadius === 'number' && Number.isFinite(node.cornerRadius) ? node.cornerRadius : 0);
  return {
    topLeft: typeof cornerRadii.topLeft === 'number' && Number.isFinite(cornerRadii.topLeft) ? cornerRadii.topLeft : fallback,
    topRight: typeof cornerRadii.topRight === 'number' && Number.isFinite(cornerRadii.topRight) ? cornerRadii.topRight : fallback,
    bottomRight: typeof cornerRadii.bottomRight === 'number' && Number.isFinite(cornerRadii.bottomRight) ? cornerRadii.bottomRight : fallback,
    bottomLeft: typeof cornerRadii.bottomLeft === 'number' && Number.isFinite(cornerRadii.bottomLeft) ? cornerRadii.bottomLeft : fallback,
  };
}

function cornerBudgetNeighbors(width, height) {
  return [
    [{ index: 1, length: width }, { index: 3, length: height }],
    [{ index: 0, length: width }, { index: 2, length: height }],
    [{ index: 1, length: height }, { index: 3, length: width }],
    [{ index: 2, length: width }, { index: 0, length: height }],
  ];
}

// Figma divides each shared edge proportionally between its two corners. The
// largest radii claim their budget first so asymmetric corners cannot cross.
function distributedCornerBudgets(width, height, radii) {
  const budgets = new Array(4).fill(undefined);
  const neighbors = cornerBudgetNeighbors(width, height);
  const order = radii
    .map((radius, index) => ({ radius, index }))
    .sort((left, right) => right.radius - left.radius || left.index - right.index);

  for (const { radius, index } of order) {
    let budget = Number.POSITIVE_INFINITY;
    for (const side of neighbors[index]) {
      const adjacentBudget = budgets[side.index];
      if (Number.isFinite(adjacentBudget)) {
        budget = Math.min(budget, Math.max(side.length - adjacentBudget, 0));
        continue;
      }
      const adjacentRadius = radii[side.index];
      const radiusTotal = radius + adjacentRadius;
      const proportionalBudget = radiusTotal > 0
        ? (radius / radiusTotal) * side.length
        : side.length * 0.5;
      budget = Math.min(budget, proportionalBudget);
    }
    budgets[index] = Math.max(Number.isFinite(budget) ? budget : 0, 0);
  }
  return budgets;
}

function smoothedCornerMetrics(radius, smoothing, budget) {
  const boundedRadius = Math.min(Math.max(radius, 0), Math.max(budget, 0));
  if (!(boundedRadius > 0)) {
    return null;
  }

  const authoredSmoothing = clamp(finiteMetric(smoothing), 0, 1);
  const maximumSmoothing = Math.max((budget / boundedRadius) - 1, 0);
  const effectiveSmoothing = Math.min(authoredSmoothing, maximumSmoothing);
  const p = Math.min((1 + effectiveSmoothing) * boundedRadius, budget);
  const arcMeasure = 90 * (1 - effectiveSmoothing);
  const alpha = (90 - arcMeasure) * 0.5;
  const beta = 45 * effectiveSmoothing;
  const degreesToRadians = Math.PI / 180;
  const arcSectionLength = Math.sin((arcMeasure * 0.5) * degreesToRadians)
    * boundedRadius
    * Math.SQRT2;
  const p3ToP4 = boundedRadius * Math.tan((alpha * 0.5) * degreesToRadians);
  const c = p3ToP4 * Math.cos(beta * degreesToRadians);
  const d = c * Math.tan(beta * degreesToRadians);
  const b = Math.max((p - arcSectionLength - c - d) / 3, 0);
  const a = 2 * b;
  const k = p - a - b - c;
  const arcRadians = arcMeasure * degreesToRadians;
  const arcHandle = arcMeasure > 0
    ? (4 / 3) * Math.tan(arcRadians / 4) * boundedRadius
    : 0;
  const startAngle = (180 + alpha) * degreesToRadians;
  const endAngle = (270 - alpha) * degreesToRadians;
  const start = { x: d, y: k };
  const end = { x: k, y: d };

  return {
    p,
    firstControl: { x: 0, y: p - a },
    secondControl: { x: 0, y: p - a - b },
    arcStart: start,
    arcControlStart: {
      x: start.x + (-Math.sin(startAngle) * arcHandle),
      y: start.y + (Math.cos(startAngle) * arcHandle),
    },
    arcControlEnd: {
      x: end.x - (-Math.sin(endAngle) * arcHandle),
      y: end.y - (Math.cos(endAngle) * arcHandle),
    },
    arcEnd: end,
    penultimateControl: { x: k + c, y: 0 },
    finalControl: { x: p - a, y: 0 },
    end: { x: p, y: 0 },
  };
}

function transformCornerPoint(point, cornerIndex, left, top, right, bottom) {
  if (cornerIndex === 1) {
    return { x: right - point.y, y: top + point.x };
  }
  if (cornerIndex === 2) {
    return { x: right - point.x, y: bottom - point.y };
  }
  if (cornerIndex === 3) {
    return { x: left + point.y, y: bottom - point.x };
  }
  return { x: left + point.x, y: top + point.y };
}

function appendPoint(command, point) {
  return `${command} ${pathMetric(point.x)} ${pathMetric(point.y)}`;
}

function appendCubic(points) {
  return `C ${points.map((point) => `${pathMetric(point.x)} ${pathMetric(point.y)}`).join(' ')}`;
}

function rectangularPathData(left, top, right, bottom) {
  return [
    `M ${pathMetric(left)} ${pathMetric(top)}`,
    `L ${pathMetric(right)} ${pathMetric(top)}`,
    `L ${pathMetric(right)} ${pathMetric(bottom)}`,
    `L ${pathMetric(left)} ${pathMetric(bottom)}`,
    'Z',
  ].join(' ');
}

export function smoothedRectPathData({
  x = 0,
  y = 0,
  width = 0.01,
  height = 0.01,
  cornerRadii = {},
  cornerSmoothing = 0,
} = {}) {
  const safeWidth = Math.max(finiteMetric(width, 0.01), 0.01);
  const safeHeight = Math.max(finiteMetric(height, 0.01), 0.01);
  const left = finiteMetric(x);
  const top = finiteMetric(y);
  const right = left + safeWidth;
  const bottom = top + safeHeight;
  const smoothing = clamp(finiteMetric(cornerSmoothing), 0, 1);
  const radii = normalizedInputRadii(cornerRadii);
  if (radii.every((radius) => radius < 0.01)) {
    return rectangularPathData(left, top, right, bottom);
  }

  const budgets = distributedCornerBudgets(safeWidth, safeHeight, radii);
  const corners = radii.map((radius, index) => smoothedCornerMetrics(radius, smoothing, budgets[index]));
  const commands = [];
  let initialPoint = null;

  corners.forEach((corner, cornerIndex) => {
    if (!corner) {
      const cornerPoint = [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
      ][cornerIndex];
      if (!initialPoint) initialPoint = cornerPoint;
      commands.push(appendPoint(commands.length ? 'L' : 'M', cornerPoint));
      return;
    }
    const start = transformCornerPoint({ x: 0, y: corner.p }, cornerIndex, left, top, right, bottom);
    if (!initialPoint) initialPoint = start;
    commands.push(appendPoint(commands.length ? 'L' : 'M', start));
    commands.push(appendCubic([
      corner.firstControl,
      corner.secondControl,
      corner.arcStart,
    ].map((point) => transformCornerPoint(point, cornerIndex, left, top, right, bottom))));
    commands.push(appendCubic([
      corner.arcControlStart,
      corner.arcControlEnd,
      corner.arcEnd,
    ].map((point) => transformCornerPoint(point, cornerIndex, left, top, right, bottom))));
    commands.push(appendCubic([
      corner.penultimateControl,
      corner.finalControl,
      corner.end,
    ].map((point) => transformCornerPoint(point, cornerIndex, left, top, right, bottom))));
  });

  if (initialPoint) commands.push(appendPoint('L', initialPoint));
  commands.push('Z');
  return commands.join(' ');
}

export function smoothedRectPathSegmentCount(cornerRadii = {}) {
  const roundedCornerCount = normalizedInputRadii(cornerRadii)
    .filter((radius) => radius >= 0.01)
    .length;
  return 2 + (roundedCornerCount * 3) + Math.max(roundedCornerCount, 1);
}

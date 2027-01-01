const BOOLEAN_OPERATIONS = new Set(['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE']);

function finiteMetric(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizedOperation(value) {
  const operation = String(value || 'UNION').trim().toUpperCase();
  return BOOLEAN_OPERATIONS.has(operation) ? operation : 'UNION';
}

function normalizedMatrix(matrix) {
  const source = Array.isArray(matrix)
    ? matrix
    : [matrix?.a, matrix?.b, matrix?.c, matrix?.d, matrix?.tx, matrix?.ty];
  if (source.length !== 6 || source.some((value) => !Number.isFinite(Number(value)))) {
    return [1, 0, 0, 1, 0, 0];
  }
  return source.map(Number);
}

function pathItem(scope, record) {
  const svgPath = String(record?.svgPath || '').trim();
  if (!svgPath) return null;
  const item = new scope.CompoundPath({
    pathData: svgPath,
    fillRule: String(record?.windingRule || '').toUpperCase() === 'ODD' ? 'evenodd' : 'nonzero',
    insert: false,
  });
  if (!item?.children?.length) {
    item.remove();
    return null;
  }
  return item;
}

function combine(scope, left, right, operation) {
  if (!left) return right;
  if (!right) return left;
  let result = null;
  if (operation === 'SUBTRACT') {
    result = left.subtract(right, { insert: false, trace: true });
  } else if (operation === 'INTERSECT') {
    result = left.intersect(right, { insert: false, trace: true });
  } else if (operation === 'EXCLUDE') {
    result = left.exclude(right, { insert: false, trace: true });
  } else {
    result = left.unite(right, { insert: false, trace: true });
  }
  left.remove();
  right.remove();
  return result;
}

function operandItem(scope, operand) {
  const matrix = new scope.Matrix(...normalizedMatrix(operand?.matrix));
  let result = null;
  for (const record of Array.isArray(operand?.vectorPaths) ? operand.vectorPaths : []) {
    const item = pathItem(scope, record);
    if (!item) continue;
    item.transform(matrix);
    result = combine(scope, result, item, 'UNION');
  }
  return result;
}

function pathItems(item) {
  if (!item) return [];
  if (item.className === 'Path') return [item];
  return (item.children || []).flatMap((child) => pathItems(child));
}

function formattedMetric(value, precision) {
  const scale = 10 ** precision;
  const rounded = Math.round(finiteMetric(value) * scale) / scale;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function absoluteEditablePathData(item, precision = 6) {
  const contours = [];
  for (const path of pathItems(item)) {
    const segments = Array.from(path?.segments || []);
    if (segments.length < 2) continue;
    const pointToken = (point) => `${formattedMetric(point?.x, precision)} ${formattedMetric(point?.y, precision)}`;
    const commands = [`M ${pointToken(segments[0].point)}`];
    const segmentCount = path.closed ? segments.length : segments.length - 1;
    for (let index = 0; index < segmentCount; index += 1) {
      const start = segments[index];
      const end = segments[(index + 1) % segments.length];
      const control1 = start.point.add(start.handleOut);
      const control2 = end.point.add(end.handleIn);
      if (start.handleOut.isZero() && end.handleIn.isZero()) {
        commands.push(`L ${pointToken(end.point)}`);
      } else {
        commands.push(`C ${pointToken(control1)} ${pointToken(control2)} ${pointToken(end.point)}`);
      }
    }
    if (path.closed) commands.push('Z');
    contours.push(commands.join(' '));
  }
  return contours.join(' ');
}

export function materializeBooleanPath(paperApi, options = {}) {
  if (typeof paperApi?.PaperScope !== 'function') {
    throw new TypeError('Boolean path materialization requires Paper.js.');
  }
  const operands = (Array.isArray(options.operands) ? options.operands : [])
    .filter((operand) => Array.isArray(operand?.vectorPaths) && operand.vectorPaths.length);
  if (operands.length < 2) return null;

  const scope = new paperApi.PaperScope();
  scope.setup(new scope.Size(1, 1));
  let result = null;
  try {
    const items = operands.map((operand) => operandItem(scope, operand)).filter(Boolean);
    if (items.length < 2) {
      items.forEach((item) => item.remove());
      return null;
    }
    const operation = normalizedOperation(options.operation);
    if (operation === 'SUBTRACT') {
      const base = items.pop();
      const subtractors = items.reduce((combined, item) => combine(scope, combined, item, 'UNION'), null);
      result = combine(scope, base, subtractors, 'SUBTRACT');
    } else {
      result = items.reduce((combined, item) => combine(scope, combined, item, operation), null);
    }
    if (!result || result.isEmpty?.()) return null;
    result.reorient?.(true);
    const bounds = result.bounds;
    if (!bounds || !(bounds.width > 0.000001 && bounds.height > 0.000001)) return null;
    result.translate(new scope.Point(-bounds.x, -bounds.y));
    const svgPath = absoluteEditablePathData(result, Math.max(0, Math.min(Number(options.precision) || 6, 12)));
    if (!svgPath) return null;
    return {
      x: finiteMetric(bounds.x),
      y: finiteMetric(bounds.y),
      width: finiteMetric(bounds.width),
      height: finiteMetric(bounds.height),
      vectorPaths: [{ svgPath, windingRule: 'NONZERO' }],
      contourCount: pathItems(result).length,
    };
  } finally {
    result?.remove?.();
    scope.project?.remove?.();
  }
}

export const booleanPathGeometryInternals = Object.freeze({
  absoluteEditablePathData,
  normalizedMatrix,
  normalizedOperation,
});

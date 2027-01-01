import {
  absoluteEditablePathData,
  finiteMetric,
  normalizedMatrix,
  pathItem,
  pathItems,
  pathPrecision,
} from './editable-path-geometry.js';

const BOOLEAN_OPERATIONS = new Set(['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE']);

function normalizedOperation(value) {
  const operation = String(value || 'UNION').trim().toUpperCase();
  return BOOLEAN_OPERATIONS.has(operation) ? operation : 'UNION';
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
    const item = pathItem(scope, record, matrix);
    if (!item) continue;
    result = combine(scope, result, item, 'UNION');
  }
  return result;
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
    const svgPath = absoluteEditablePathData(result, pathPrecision(options.precision));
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

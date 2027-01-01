import { vectorPathSimplifyInternals } from './vector-path-simplify.js';

function finiteMetric(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function roundedMetric(value) {
  return Math.round(finiteMetric(value) * 1_000_000) / 1_000_000;
}

function pathItems(item) {
  if (!item) return [];
  if (item.className === 'Path') return [item];
  return (item.children || []).flatMap((child) => pathItems(child));
}

export function normalizedVectorOffsetJoin(value) {
  return String(value || '').trim().toLowerCase() === 'round' ? 'round' : 'miter';
}

export function vectorOffsetRange(width, height) {
  const minimumSpan = Math.max(
    Math.min(Math.abs(finiteMetric(width)), Math.abs(finiteMetric(height))),
    1,
  );
  return {
    min: -Math.max(1, Math.floor(minimumSpan / 2)),
    max: Math.max(1, Math.round(minimumSpan)),
  };
}

export function normalizedVectorOffsetAmount(value, range) {
  const bounds = range || { min: -1000, max: 1000 };
  const rounded = Math.round(finiteMetric(value) * 100) / 100;
  return Math.max(finiteMetric(bounds.min, -1000), Math.min(finiteMetric(bounds.max, 1000), rounded));
}

export function offsetEditableVectorPath(paperApi, paperOffsetApi, svgPath, options = {}) {
  if (typeof paperApi?.PaperScope !== 'function') {
    throw new TypeError('Vector offset requires Paper.js.');
  }
  const offsetOwner = paperOffsetApi?.PaperOffset || paperOffsetApi;
  if (typeof offsetOwner?.offset !== 'function') {
    throw new TypeError('Vector offset requires PaperOffset.');
  }
  const pathData = String(svgPath || '').trim();
  if (!pathData) return null;

  const scope = new paperApi.PaperScope();
  scope.setup(new scope.Size(1, 1));
  let source = null;
  let result = null;
  try {
    source = new scope.CompoundPath({ pathData, insert: false });
    const sourcePaths = pathItems(source);
    const beforePointCount = sourcePaths.reduce((count, path) => count + (path.segments?.length || 0), 0);
    if (!sourcePaths.length || beforePointCount < 2) return null;
    const range = vectorOffsetRange(source.bounds?.width, source.bounds?.height);
    const amount = normalizedVectorOffsetAmount(options.amount, range);
    const join = normalizedVectorOffsetJoin(options.join);
    result = Math.abs(amount) < 0.000001
      ? source.clone({ insert: false })
      : offsetOwner.offset(source, amount, {
          join,
          limit: 10,
          insert: false,
        });
    if (!result || result.isEmpty?.()) return null;
    const paths = pathItems(result);
    const afterPointCount = paths.reduce((count, path) => count + (path.segments?.length || 0), 0);
    if (!paths.length || afterPointCount < 2) return null;
    const precision = Math.max(0, Math.min(Math.round(finiteMetric(options.precision, 6)), 12));
    const path = vectorPathSimplifyInternals.absoluteEditablePathData(result, precision);
    const bounds = result.bounds;
    if (!path || !bounds || !(bounds.width > 0.000001 && bounds.height > 0.000001)) return null;
    return {
      path,
      amount,
      join,
      range,
      beforePointCount,
      afterPointCount,
      contourCount: paths.length,
      bounds: {
        x: roundedMetric(bounds.x),
        y: roundedMetric(bounds.y),
        width: roundedMetric(bounds.width),
        height: roundedMetric(bounds.height),
      },
    };
  } finally {
    result?.remove?.();
    source?.remove?.();
    scope.project?.remove?.();
  }
}

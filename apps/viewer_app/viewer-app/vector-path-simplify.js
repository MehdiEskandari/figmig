const MIN_SIMPLIFY_THRESHOLD = -2;
const MAX_SIMPLIFY_THRESHOLD = 3;

function finiteMetric(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function formattedMetric(value, precision = 6) {
  const scale = 10 ** precision;
  const rounded = Math.round(finiteMetric(value) * scale) / scale;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function pathItems(item) {
  if (!item) return [];
  if (item.className === 'Path') return [item];
  return (item.children || []).flatMap((child) => pathItems(child));
}

function absoluteEditablePathData(item, precision = 6) {
  const contours = [];
  for (const path of pathItems(item)) {
    const segments = Array.from(path?.segments || []);
    if (segments.length < 2) continue;
    const pointToken = (point) => (
      `${formattedMetric(point?.x, precision)} ${formattedMetric(point?.y, precision)}`
    );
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

export function normalizedVectorSimplifyThreshold(value) {
  return Math.max(
    MIN_SIMPLIFY_THRESHOLD,
    Math.min(
      MAX_SIMPLIFY_THRESHOLD,
      Math.round(finiteMetric(value, MAX_SIMPLIFY_THRESHOLD) * 10) / 10,
    ),
  );
}

// Figma opens Simplify at the detail-preserving end of a logarithmic -2..3
// threshold. Moving left progressively removes more points. Paper's tolerance
// runs in the opposite direction, so mirror that scale while keeping the
// endpoints bounded for small icon paths.
export function vectorSimplifyTolerance(value) {
  const threshold = normalizedVectorSimplifyThreshold(value);
  return 0.01 * (4 ** (MAX_SIMPLIFY_THRESHOLD - threshold));
}

export function simplifyEditableVectorPath(paperApi, svgPath, options = {}) {
  if (typeof paperApi?.PaperScope !== 'function') {
    throw new TypeError('Vector simplification requires Paper.js.');
  }
  const pathData = String(svgPath || '').trim();
  if (!pathData) return null;

  const scope = new paperApi.PaperScope();
  scope.setup(new scope.Size(1, 1));
  let item = null;
  try {
    item = new scope.CompoundPath({
      pathData,
      insert: false,
    });
    const paths = pathItems(item);
    const beforePointCount = paths.reduce((count, path) => count + (path.segments?.length || 0), 0);
    if (!paths.length || beforePointCount < 2) return null;

    const threshold = normalizedVectorSimplifyThreshold(options.threshold);
    const rawTolerance = vectorSimplifyTolerance(threshold);
    const bounds = item.bounds;
    const positiveSpans = [Number(bounds?.width), Number(bounds?.height)]
      .filter((span) => Number.isFinite(span) && span > 0.000001);
    const maximumStableTolerance = positiveSpans.length
      ? Math.max(0.25, Math.min(...positiveSpans) / 2)
      : rawTolerance;
    const tolerance = Math.min(rawTolerance, maximumStableTolerance);
    paths.forEach((path) => path.simplify(tolerance));
    const afterPaths = pathItems(item);
    const afterPointCount = afterPaths.reduce((count, path) => count + (path.segments?.length || 0), 0);
    if (!afterPaths.length || afterPointCount < 2) return null;

    const precision = Math.max(0, Math.min(Math.round(finiteMetric(options.precision, 6)), 12));
    const path = absoluteEditablePathData(item, precision);
    if (!path) return null;
    return {
      path,
      threshold,
      tolerance,
      beforePointCount,
      afterPointCount,
      contourCount: afterPaths.length,
    };
  } finally {
    item?.remove?.();
    scope.project?.remove?.();
  }
}

export const vectorPathSimplifyInternals = Object.freeze({
  absoluteEditablePathData,
  pathItems,
});

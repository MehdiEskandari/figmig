export function finiteMetric(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

export function normalizedMatrix(matrix) {
  const source = Array.isArray(matrix)
    ? matrix
    : [matrix?.a, matrix?.b, matrix?.c, matrix?.d, matrix?.tx, matrix?.ty];
  if (source.length !== 6 || source.some((value) => !Number.isFinite(Number(value)))) {
    return [1, 0, 0, 1, 0, 0];
  }
  return source.map(Number);
}

export function pathItem(scope, record, matrix) {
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
  item.transform(matrix);
  return item;
}

export function pathItems(item) {
  if (!item) return [];
  if (item.className === 'Path') return [item];
  return (item.children || []).flatMap((child) => pathItems(child));
}

export function pathPrecision(value) {
  return Math.max(0, Math.min(Number(value) || 6, 12));
}

function formattedMetric(value, precision) {
  const scale = 10 ** precision;
  const rounded = Math.round(finiteMetric(value) * scale) / scale;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function absoluteEditablePathData(item, precision = 6) {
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

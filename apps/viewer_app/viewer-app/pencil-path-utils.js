export function smoothPencilPathData(points, roundMetric = (value) => value) {
  const finitePoints = Array.isArray(points)
    ? points.filter((point) => Number.isFinite(Number(point?.x)) && Number.isFinite(Number(point?.y)))
    : [];
  if (!finitePoints.length) {
    return '';
  }
  const rounded = (value) => roundMetric(Number(value));
  if (finitePoints.length === 1) {
    return `M ${rounded(finitePoints[0].x)} ${rounded(finitePoints[0].y)}`;
  }
  const parts = [`M ${rounded(finitePoints[0].x)} ${rounded(finitePoints[0].y)}`];
  for (let index = 0; index < finitePoints.length - 1; index += 1) {
    const previous = finitePoints[index - 1] || finitePoints[index];
    const start = finitePoints[index];
    const end = finitePoints[index + 1];
    const next = finitePoints[index + 2] || end;
    const controlStart = {
      x: Number(start.x) + (Number(end.x) - Number(previous.x)) / 6,
      y: Number(start.y) + (Number(end.y) - Number(previous.y)) / 6,
    };
    const controlEnd = {
      x: Number(end.x) - (Number(next.x) - Number(start.x)) / 6,
      y: Number(end.y) - (Number(next.y) - Number(start.y)) / 6,
    };
    parts.push(`C ${rounded(controlStart.x)} ${rounded(controlStart.y)} ${rounded(controlEnd.x)} ${rounded(controlEnd.y)} ${rounded(end.x)} ${rounded(end.y)}`);
  }
  return parts.join(' ');
}

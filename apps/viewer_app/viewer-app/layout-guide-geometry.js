function finiteMetric(primary, fallback, defaultValue = 0) {
  const primaryValue = Number(primary);
  if (Number.isFinite(primaryValue)) {
    return primaryValue;
  }
  const fallbackValue = Number(fallback);
  return Number.isFinite(fallbackValue) ? fallbackValue : defaultValue;
}

export function layoutGuideAxisBands(guide = {}, span = 0, scale = 1) {
  const safeSpan = Math.max(Number(span) || 0, 0);
  const safeScale = Math.max(Number(scale) || 0, 0);
  const count = Math.max(
    Math.round(finiteMetric(guide.count, guide.sectionCount, 1)),
    1,
  );
  const gutter = Math.max(
    finiteMetric(guide.gutterSize, guide.gutter, 0) * safeScale,
    0,
  );
  const offset = Math.max(
    finiteMetric(guide.offset, guide.margin, 0) * safeScale,
    0,
  );
  const alignment = String(guide.alignment || 'STRETCH').trim().toUpperCase();
  const fixedSectionSize = Math.max(
    finiteMetric(guide.sectionSize, guide.size, 0) * safeScale,
    0,
  );
  const sectionSize = alignment === 'STRETCH'
    ? Math.max(
        (safeSpan - (offset * 2) - (gutter * Math.max(count - 1, 0))) / count,
        0,
      )
    : fixedSectionSize;
  const totalSize = (sectionSize * count) + (gutter * Math.max(count - 1, 0));
  const firstStart = alignment === 'MAX'
    ? safeSpan - offset - totalSize
    : alignment === 'CENTER'
      ? (safeSpan - totalSize) / 2
      : offset;

  const bands = [];
  for (let index = 0; index < count; index += 1) {
    const rawStart = firstStart + (index * (sectionSize + gutter));
    const start = Math.max(rawStart, 0);
    const end = Math.min(rawStart + sectionSize, safeSpan);
    if (end > start) {
      bands.push({ start, size: end - start });
    }
  }
  return bands;
}

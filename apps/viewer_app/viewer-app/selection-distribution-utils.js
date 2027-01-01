function finiteRect(rect) {
  if (!rect) return null;
  const x = Number(rect.x);
  const y = Number(rect.y);
  const width = Number(rect.width ?? rect.w);
  const height = Number(rect.height ?? rect.h);
  if (![x, y, width, height].every(Number.isFinite) || width < 0 || height < 0) {
    return null;
  }
  return { x, y, width, height };
}

export function selectionDistributionTranslations(entries, axis = 'horizontal', options = {}) {
  const vertical = axis === 'vertical';
  const coord = vertical ? 'y' : 'x';
  const size = vertical ? 'height' : 'width';
  const roundMetric = typeof options.roundMetric === 'function'
    ? options.roundMetric
    : (value) => value;
  const ordered = (entries || [])
    .flatMap((entry) => {
      const rect = finiteRect(entry?.rect);
      return entry?.key && rect ? [{ key: entry.key, rect }] : [];
    })
    .sort((left, right) => left.rect[coord] - right.rect[coord]);
  if (ordered.length < 3) {
    return [];
  }

  const first = ordered[0].rect;
  const last = ordered[ordered.length - 1].rect;
  const start = first[coord];
  const end = last[coord] + last[size];
  const totalSize = ordered.reduce((sum, entry) => sum + entry.rect[size], 0);
  const gap = (end - start - totalSize) / (ordered.length - 1);
  let cursor = start;
  const translations = [];
  ordered.forEach((entry, index) => {
    const currentStart = entry.rect[coord];
    const targetStart = index === 0 || index === ordered.length - 1
      ? currentStart
      : cursor;
    const delta = roundMetric(targetStart - currentStart);
    if (Math.abs(delta) > 0.001) {
      translations.push({
        key: entry.key,
        dx: vertical ? 0 : delta,
        dy: vertical ? delta : 0,
      });
    }
    cursor = targetStart + entry.rect[size] + gap;
  });
  return translations;
}

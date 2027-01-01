const INTERACTIVE_LAYOUT_PREVIEW_GEOMETRY_FIELDS = new Set([
  'x',
  'y',
  'width',
  'height',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'localTransform',
  'absoluteTransform',
  'relativeTransform',
  'itemSpacing',
  'primaryAxisSpacing',
  'counterAxisSpacing',
  'stackSpacing',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'paddingBottom',
  'primaryAxisSizingMode',
  'counterAxisSizingMode',
  'layoutSizingHorizontal',
  'layoutSizingVertical',
  'primaryAxisAlignItems',
  'counterAxisAlignItems',
  'counterAxisAlignContent',
  'layoutMode',
  'layoutWrap',
  'layoutAlign',
  'layoutGrow',
  'layoutPositioning',
]);

function finiteMetric(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function geometryEntryMap(entries = []) {
  const map = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const id = String(entry?.id || '').trim();
    const x = finiteMetric(entry?.x);
    const y = finiteMetric(entry?.y);
    const width = finiteMetric(entry?.width ?? entry?.w);
    const height = finiteMetric(entry?.height ?? entry?.h);
    if (!id || x === null || y === null || width === null || height === null || map.has(id)) {
      return null;
    }
    map.set(id, { id, x, y, width, height });
  }
  return map.size ? map : null;
}

function roundedTransformMetric(value) {
  const rounded = Math.round(Number(value) * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function interactiveLayoutPreviewRecordChangesAreGeometryOnly(
  recordChanges = [],
  recordsEquivalent = Object.is,
) {
  if (!Array.isArray(recordChanges) || !recordChanges.length || typeof recordsEquivalent !== 'function') {
    return false;
  }
  return recordChanges.every((change) => {
    const previousRecord = change?.previousRecord;
    const record = change?.record;
    if (!previousRecord || !record || String(previousRecord.id || '') !== String(record.id || '')) {
      return false;
    }
    const fields = new Set([
      ...Object.keys(previousRecord),
      ...Object.keys(record),
    ]);
    for (const field of fields) {
      if (INTERACTIVE_LAYOUT_PREVIEW_GEOMETRY_FIELDS.has(field)) {
        continue;
      }
      const previousValue = previousRecord[field];
      const nextValue = record[field];
      if (Object.is(previousValue, nextValue)) {
        continue;
      }
      if (!recordsEquivalent(previousValue, nextValue)) {
        return false;
      }
    }
    return true;
  });
}

export function interactiveLayoutPreviewGeometryDeltas(
  previousEntries = [],
  nextEntries = [],
  options = {},
) {
  const previousById = geometryEntryMap(previousEntries);
  const nextById = geometryEntryMap(nextEntries);
  if (!previousById || !nextById || previousById.size !== nextById.size) {
    return null;
  }
  const epsilon = Math.max(Number(options.epsilon) || 0.01, 0.0001);
  const maxResizedNodes = Math.max(Number(options.maxResizedNodes) || 4, 0);
  const entries = [];
  const resizedIds = [];
  for (const [id, previous] of previousById) {
    const next = nextById.get(id);
    if (!next) {
      return null;
    }
    const resized = (
      Math.abs(next.width - previous.width) > epsilon ||
      Math.abs(next.height - previous.height) > epsilon
    );
    if (resized) {
      resizedIds.push(id);
      if (resizedIds.length > maxResizedNodes) {
        return null;
      }
    }
    entries.push({
      id,
      dx: roundedTransformMetric(next.x - previous.x),
      dy: roundedTransformMetric(next.y - previous.y),
      resized,
      previous,
      next,
    });
  }
  return { entries, resizedIds };
}

export function translatedLayoutPreviewTransform(transform, dx = 0, dy = 0) {
  const match = String(transform || '').trim().match(
    /^translate\(\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)\s*(?:,|\s)\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)\s*\)$/i,
  );
  if (!match) {
    return '';
  }
  const x = Number(match[1]);
  const y = Number(match[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return '';
  }
  return `translate(${roundedTransformMetric(x + Number(dx || 0))} ${roundedTransformMetric(y + Number(dy || 0))})`;
}

const HANDLE_AXIS_DEGREES = Object.freeze({
  e: 0,
  w: 0,
  nw: 45,
  se: 45,
  n: 90,
  s: 90,
  ne: 135,
  sw: 135,
});

const CURSOR_BY_AXIS_BUCKET = Object.freeze([
  'var(--figma-cursor-resize-ew)',
  'var(--figma-cursor-resize-nwse)',
  'var(--figma-cursor-resize-ns)',
  'var(--figma-cursor-resize-nesw)',
]);

export function selectionTransformRotationDegrees(transform) {
  if (transform && typeof transform === 'object') {
    const a = Number(transform.m00 ?? transform.a);
    const b = Number(transform.m10 ?? transform.b);
    if (Number.isFinite(a) && Number.isFinite(b) && Math.hypot(a, b) > 0.000001) {
      return Math.atan2(b, a) * 180 / Math.PI;
    }
    return 0;
  }
  const match = String(transform || '').match(/matrix\(\s*([^,\s]+)[,\s]+([^,\s]+)/i);
  if (!match) {
    return 0;
  }
  const a = Number(match[1]);
  const b = Number(match[2]);
  return Number.isFinite(a) && Number.isFinite(b) && Math.hypot(a, b) > 0.000001
    ? Math.atan2(b, a) * 180 / Math.PI
    : 0;
}

export function transformedResizeCursor(handle, rotationDegrees = 0) {
  const baseDegrees = HANDLE_AXIS_DEGREES[String(handle || '').toLowerCase()];
  if (!Number.isFinite(baseDegrees)) {
    return '';
  }
  const rotatedDegrees = baseDegrees + (Number(rotationDegrees) || 0);
  const normalizedDegrees = ((rotatedDegrees % 180) + 180) % 180;
  const bucket = Math.round(normalizedDegrees / 45) % CURSOR_BY_AXIS_BUCKET.length;
  return CURSOR_BY_AXIS_BUCKET[bucket];
}

const DEFAULT_LINEAR_GRADIENT_ATTRS = Object.freeze({
  x1: 0,
  y1: 0.5,
  x2: 1,
  y2: 0.5,
});

const IDENTITY_GRADIENT_TRANSFORM = Object.freeze({
  m00: 1,
  m01: 0,
  m02: 0,
  m10: 0,
  m11: 1,
  m12: 0,
});

export function gradientTransformForPaint(paint) {
  const source = paint?.transform;
  if (!source) {
    return { ...IDENTITY_GRADIENT_TRANSFORM };
  }
  const transform = {
    m00: Number(source.m00),
    m01: Number(source.m01),
    m02: Number(source.m02),
    m10: Number(source.m10),
    m11: Number(source.m11),
    m12: Number(source.m12),
  };
  return Object.values(transform).every(Number.isFinite)
    ? transform
    : { ...IDENTITY_GRADIENT_TRANSFORM };
}

export function invertGradientTransformForPaint(paint) {
  const transform = gradientTransformForPaint(paint);
  const determinant = (transform.m00 * transform.m11) - (transform.m01 * transform.m10);
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 0.000000000001) {
    return null;
  }
  const inverseDeterminant = 1 / determinant;
  const m00 = transform.m11 * inverseDeterminant;
  const m01 = -transform.m01 * inverseDeterminant;
  const m10 = -transform.m10 * inverseDeterminant;
  const m11 = transform.m00 * inverseDeterminant;
  return {
    m00,
    m01,
    m02: -((m00 * transform.m02) + (m01 * transform.m12)),
    m10,
    m11,
    m12: -((m10 * transform.m02) + (m11 * transform.m12)),
  };
}

export function gradientSpacePointAt(paint, x, y) {
  const transform = gradientTransformForPaint(paint);
  return {
    x: (transform.m00 * x) + (transform.m01 * y) + transform.m02,
    y: (transform.m10 * x) + (transform.m11 * y) + transform.m12,
  };
}

/**
 * Evaluate Figma's canonical non-linear gradient after applying the complete
 * object-to-gradient affine. The canonical radial and diamond radius is 0.5;
 * angular zero begins on the positive gradient-space x axis.
 */
export function nonLinearGradientProjectionAt(paint, x, y) {
  const point = gradientSpacePointAt(paint, x, y);
  const dx = point.x - 0.5;
  const dy = point.y - 0.5;
  const type = String(paint?.type || 'GRADIENT_RADIAL').toUpperCase();
  if (type === 'GRADIENT_ANGULAR') {
    return ((Math.atan2(dy, dx) / (Math.PI * 2)) + 1) % 1;
  }
  if (type === 'GRADIENT_DIAMOND') {
    return 2 * (Math.abs(dx) + Math.abs(dy));
  }
  return 2 * Math.hypot(dx, dy);
}

/**
 * Convert Figma's object-to-gradient affine into two object-space points whose
 * ordinary line projection produces the same linear-gradient scalar.
 *
 * For a linear paint, Figma's interpolation coordinate is the first affine
 * row: t = m00*x + m01*y + m02. Inverting the full matrix into visible handle
 * endpoints is only equivalent when the second axis is orthogonal and
 * uniformly scaled. Imported fig-kiwi transforms can contain independent
 * cross-axis scale/shear, so renderers must preserve the first-row plane.
 */
export function linearGradientProjectionAttrs(paint) {
  if (!paint?.transform) {
    return { ...DEFAULT_LINEAR_GRADIENT_ATTRS };
  }
  const transform = paint.transform;
  const a = Number(transform.m00);
  const b = Number(transform.m01);
  const c = Number(transform.m02);
  const normSquared = (a * a) + (b * b);
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(c) ||
    !Number.isFinite(normSquared) ||
    normSquared < 0.000000000001
  ) {
    return { ...DEFAULT_LINEAR_GRADIENT_ATTRS };
  }
  const startFactor = -c / normSquared;
  const stepFactor = 1 / normSquared;
  return {
    x1: a * startFactor,
    y1: b * startFactor,
    x2: a * (startFactor + stepFactor),
    y2: b * (startFactor + stepFactor),
  };
}

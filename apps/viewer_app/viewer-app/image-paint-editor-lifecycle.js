function cloneImagePaint(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function imagePaintSignature(paint) {
  return JSON.stringify(paint ?? null);
}

export const IDENTITY_IMAGE_PAINT_TRANSFORM = Object.freeze({
  m00: 1,
  m01: 0,
  m02: 0,
  m10: 0,
  m11: 1,
  m12: 0,
});

const IMAGE_CROP_TRANSFORM_PRECISION = 1_000_000;

function finiteTransformValue(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function cleanTransformValue(value) {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

export function normalizedImagePaintTransform(transform = null) {
  return {
    m00: finiteTransformValue(transform?.m00, 1),
    m01: finiteTransformValue(transform?.m01, 0),
    m02: finiteTransformValue(transform?.m02, 0),
    m10: finiteTransformValue(transform?.m10, 0),
    m11: finiteTransformValue(transform?.m11, 1),
    m12: finiteTransformValue(transform?.m12, 0),
  };
}

function roundImageCropTransformValue(value) {
  return Math.round(value * IMAGE_CROP_TRANSFORM_PRECISION) / IMAGE_CROP_TRANSFORM_PRECISION;
}

export function normalizedImageCropTransform(transform = null) {
  const value = normalizedImagePaintTransform(transform);
  if (!imagePaintTransformIsSimpleCrop(value)) {
    return {
      m00: roundImageCropTransformValue(value.m00),
      m01: roundImageCropTransformValue(value.m01),
      m02: roundImageCropTransformValue(value.m02),
      m10: roundImageCropTransformValue(value.m10),
      m11: roundImageCropTransformValue(value.m11),
      m12: roundImageCropTransformValue(value.m12),
    };
  }
  const rawScaleX = Math.abs(value.m00) > 0.0001 ? Math.abs(value.m00) : 1;
  const rawScaleY = Math.abs(value.m11) > 0.0001 ? Math.abs(value.m11) : 1;
  const scaleX = Math.max(0.02, Math.min(rawScaleX, 1));
  const scaleY = Math.max(0.02, Math.min(rawScaleY, 1));
  return {
    m00: roundImageCropTransformValue(scaleX),
    m01: roundImageCropTransformValue(value.m01),
    m02: roundImageCropTransformValue(Math.max(0, Math.min(value.m02, Math.max(1 - rawScaleX, 0)))),
    m10: roundImageCropTransformValue(value.m10),
    m11: roundImageCropTransformValue(scaleY),
    m12: roundImageCropTransformValue(Math.max(0, Math.min(value.m12, Math.max(1 - rawScaleY, 0)))),
  };
}

export function imageCropTransformForZoomValue(value) {
  const zoom = Math.max(0, Math.min((Number(value) || 0) / 100, 1));
  const sampleRatio = Math.max(1 / 3, Math.min(1 / (1 + zoom * 2), 1));
  const roundedRatio = roundImageCropTransformValue(sampleRatio);
  const offset = roundImageCropTransformValue((1 - roundedRatio) * 0.5);
  return {
    m00: roundedRatio,
    m01: 0,
    m02: offset,
    m10: 0,
    m11: roundedRatio,
    m12: offset,
  };
}

export function imagePaintTransformIsIdentity(transform, tolerance = 0.000001) {
  const value = normalizedImagePaintTransform(transform);
  return (
    Math.abs(value.m00 - 1) <= tolerance
    && Math.abs(value.m01) <= tolerance
    && Math.abs(value.m02) <= tolerance
    && Math.abs(value.m10) <= tolerance
    && Math.abs(value.m11 - 1) <= tolerance
    && Math.abs(value.m12) <= tolerance
  );
}

export function imagePaintTransformIsSimpleCrop(transform, tolerance = 0.000001) {
  const value = normalizedImagePaintTransform(transform);
  return (
    value.m00 > tolerance
    && value.m11 > tolerance
    && Math.abs(value.m01) <= tolerance
    && Math.abs(value.m10) <= tolerance
  );
}

export function imagePaintViewportMatrix(transform, width, height) {
  const value = normalizedImagePaintTransform(transform);
  const safeWidth = Math.max(Math.abs(Number(width)) || 1, 0.000001);
  const safeHeight = Math.max(Math.abs(Number(height)) || 1, 0.000001);
  const determinant = (value.m00 * value.m11) - (value.m01 * value.m10);
  if (Math.abs(determinant) < 1e-12) {
    return {
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: 0,
      f: 0,
    };
  }
  const inverse00 = value.m11 / determinant;
  const inverse01 = -value.m01 / determinant;
  const inverse02 = ((value.m01 * value.m12) - (value.m11 * value.m02)) / determinant;
  const inverse10 = -value.m10 / determinant;
  const inverse11 = value.m00 / determinant;
  const inverse12 = ((value.m10 * value.m02) - (value.m00 * value.m12)) / determinant;
  return {
    a: cleanTransformValue(inverse00),
    b: cleanTransformValue((safeHeight / safeWidth) * inverse10),
    c: cleanTransformValue((safeWidth / safeHeight) * inverse01),
    d: cleanTransformValue(inverse11),
    e: cleanTransformValue(safeWidth * inverse02),
    f: cleanTransformValue(safeHeight * inverse12),
  };
}

export function imagePaintTransformAfterQuarterTurns(transform, quarterTurns = 1) {
  let value = normalizedImagePaintTransform(transform);
  const turns = ((Math.round(Number(quarterTurns) || 0) % 4) + 4) % 4;
  for (let index = 0; index < turns; index += 1) {
    value = {
      m00: cleanTransformValue(value.m10),
      m01: cleanTransformValue(value.m11),
      m02: cleanTransformValue(value.m12),
      m10: cleanTransformValue(-value.m00),
      m11: cleanTransformValue(-value.m01),
      m12: cleanTransformValue(1 - value.m02),
    };
  }
  return value;
}

export function imageCropTransformForSourceOffset(transform, offsetX, offsetY) {
  const value = normalizedImagePaintTransform(transform);
  const dx = Number(offsetX) || 0;
  const dy = Number(offsetY) || 0;
  const next = {
    ...value,
    m02: value.m02 - ((value.m00 * dx) + (value.m01 * dy)),
    m12: value.m12 - ((value.m10 * dx) + (value.m11 * dy)),
  };
  if (imagePaintTransformIsSimpleCrop(value)) {
    next.m02 = Math.max(0, Math.min(next.m02, Math.max(1 - value.m00, 0)));
    next.m12 = Math.max(0, Math.min(next.m12, Math.max(1 - value.m11, 0)));
  }
  next.m02 = cleanTransformValue(next.m02);
  next.m12 = cleanTransformValue(next.m12);
  return next;
}

export function imagePaintForScaleMode(paint, scaleMode) {
  if (!paint || typeof paint !== 'object') {
    return paint;
  }
  const currentMode = String(
    paint.imageScaleMode || paint.scaleMode || 'FILL',
  ).trim().toUpperCase();
  const requested = String(scaleMode || 'FILL').trim().toUpperCase();
  const mode = ['FILL', 'FIT', 'CROP', 'TILE'].includes(requested) ? requested : 'FILL';
  const next = {
    ...paint,
    scaleMode: mode,
    imageScaleMode: mode,
  };
  if (mode === 'CROP' && currentMode !== 'CROP' && currentMode !== 'STRETCH') {
    next.transform = imagePaintTransformAfterQuarterTurns(
      IDENTITY_IMAGE_PAINT_TRANSFORM,
      Math.round((Number(paint.rotation) || 0) / 90),
    );
  } else if (mode === 'CROP' && !paint.transform) {
    next.transform = { ...IDENTITY_IMAGE_PAINT_TRANSFORM };
  }
  return next;
}

export function imagePaintForTileScalePercent(paint, percent) {
  const parsed = Number(percent);
  if (!paint || typeof paint !== 'object' || !Number.isFinite(parsed)) {
    return paint;
  }
  return {
    ...imagePaintForScaleMode(paint, 'TILE'),
    scale: Math.max(0.01, Math.min(parsed / 100, 10)),
  };
}

export function imagePaintAfterQuarterTurn(paint, quarterTurns = 1) {
  if (!paint || typeof paint !== 'object') {
    return paint;
  }
  const mode = String(
    paint.imageScaleMode || paint.scaleMode || 'FILL',
  ).trim().toUpperCase();
  const legacyQuarterTurns = Math.round((Number(paint.imageTransformRotation) || 0) / 90);
  const next = mode === 'CROP' || mode === 'STRETCH'
    ? {
        ...paint,
        transform: imagePaintTransformAfterQuarterTurns(
          paint.transform,
          legacyQuarterTurns + quarterTurns,
        ),
      }
    : {
        ...paint,
        rotation: (
          (
            (Number(paint.rotation) || 0)
            + ((legacyQuarterTurns + quarterTurns) * 90)
          ) % 360
          + 360
        ) % 360,
      };
  delete next.imageTransformRotation;
  return next;
}

export function captureImagePaintEditSession({
  nodeId,
  collection = 'fills',
  index,
  paint,
  historyCursor = null,
} = {}) {
  if (!nodeId || !Number.isInteger(index) || !paint) {
    return null;
  }
  return {
    nodeId: String(nodeId),
    collection: String(collection || 'fills'),
    index,
    paint: cloneImagePaint(paint),
    historyCursor: historyCursor
      ? {
          undoLength: Math.max(Number(historyCursor.undoLength) || 0, 0),
          redo: Array.isArray(historyCursor.redo) ? historyCursor.redo.slice() : [],
        }
      : null,
  };
}

export function imageCropPaintForTransform(paint, transform) {
  if (!paint || typeof paint !== 'object') {
    return paint;
  }
  return {
    ...imagePaintForScaleMode(paint, 'CROP'),
    transform: cloneImagePaint(transform),
  };
}

export function imagePaintForCropReset(paint) {
  return imageCropPaintForTransform(paint, IDENTITY_IMAGE_PAINT_TRANSFORM);
}

export function imagePaintRestorationForSession(session, currentPaint) {
  if (!session?.paint) {
    return null;
  }
  if (imagePaintSignature(session.paint) === imagePaintSignature(currentPaint)) {
    return null;
  }
  return cloneImagePaint(session.paint);
}

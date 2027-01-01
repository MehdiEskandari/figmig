import {
  imagePaintTransformIsSimpleCrop,
  imagePaintViewportMatrix,
} from './image-paint-editor-lifecycle.js';

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function positive(value, fallback = 1) {
  return Math.max(finite(value, fallback), 0.0001);
}

export function prototypeVideoElementLayout(paint, width, height) {
  const boxWidth = positive(width);
  const boxHeight = positive(height);
  const mode = String(paint?.imageScaleMode || paint?.scaleMode || 'FILL').toUpperCase();
  if (mode === 'CROP' || mode === 'STRETCH') {
    const transform = paint?.transform || {};
    if (!imagePaintTransformIsSimpleCrop(transform)) {
      const matrix = imagePaintViewportMatrix(transform, boxWidth, boxHeight);
      return {
        mode,
        objectFit: 'fill',
        left: 0,
        top: 0,
        width: boxWidth,
        height: boxHeight,
        transform: `matrix(${matrix.a},${matrix.b},${matrix.c},${matrix.d},${matrix.e},${matrix.f})`,
        transformOrigin: '0 0',
      };
    }
    const scaleX = Math.abs(finite(transform.m00, 1)) > 0.0001
      ? Math.abs(finite(transform.m00, 1))
      : 1;
    const scaleY = Math.abs(finite(transform.m11, 1)) > 0.0001
      ? Math.abs(finite(transform.m11, 1))
      : 1;
    const offsetX = finite(transform.m02);
    const offsetY = finite(transform.m12);
    return {
      mode,
      objectFit: 'fill',
      left: -((offsetX * boxWidth) / scaleX),
      top: -((offsetY * boxHeight) / scaleY),
      width: boxWidth / scaleX,
      height: boxHeight / scaleY,
    };
  }
  const rawRotation = finite(paint?.rotation ?? paint?.imageTransformRotation);
  const normalizedRotation = ((rawRotation % 360) + 360) % 360;
  const visualRotation = Math.abs(normalizedRotation) < 0.01
    || Math.abs(normalizedRotation - 360) < 0.01
    ? 0
    : -normalizedRotation;
  const layout = {
    mode,
    objectFit: mode === 'FIT' ? 'contain' : mode === 'TILE' ? 'none' : 'cover',
    left: 0,
    top: 0,
    width: boxWidth,
    height: boxHeight,
  };
  if (visualRotation) {
    layout.transform = `rotate(${visualRotation}deg)`;
    layout.transformOrigin = '50% 50%';
  }
  return layout;
}

export function cssAffineMatrixFromPoints({
  topLeft,
  topRight,
  bottomLeft,
  width,
  height,
} = {}) {
  const localWidth = positive(width);
  const localHeight = positive(height);
  const tl = { x: finite(topLeft?.x), y: finite(topLeft?.y) };
  const tr = { x: finite(topRight?.x, tl.x + localWidth), y: finite(topRight?.y, tl.y) };
  const bl = { x: finite(bottomLeft?.x, tl.x), y: finite(bottomLeft?.y, tl.y + localHeight) };
  return [
    (tr.x - tl.x) / localWidth,
    (tr.y - tl.y) / localWidth,
    (bl.x - tl.x) / localHeight,
    (bl.y - tl.y) / localHeight,
    tl.x,
    tl.y,
  ];
}

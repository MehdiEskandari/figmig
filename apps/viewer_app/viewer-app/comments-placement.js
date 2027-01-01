import { resolveCommentComposerPlacement } from './local-comment-controller.js';

const finiteRect = (value, allowZeroHeight = false) =>
  value &&
  ['left', 'top', 'right', 'bottom', 'width', 'height'].every((key) =>
    Number.isFinite(value[key]),
  ) &&
  value.width > 0 &&
  (allowZeroHeight ? value.height >= 0 : value.height > 0);
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** The former native placement policies with their DOM reads/writes removed.
 * Canvas anchors/camera still belong to native code; React only supplies the
 * measured screen rectangles for its own transient chrome. */
export function resolveCommentsSurfacePlacement(measurement, { viewport, player = false } = {}) {
  if (
    !finiteRect(viewport) ||
    !finiteRect(measurement?.anchor) ||
    !finiteRect(measurement?.surface)
  )
    return null;
  const { anchor: pin, surface, kind } = measurement;
  const margin = 16,
    gap = 16;
  if (kind === 'composer') {
    if (!player) {
      const result = resolveCommentComposerPlacement({
        anchorX: pin.left - viewport.left,
        anchorY: pin.bottom - viewport.top,
        viewportWidth: viewport.width,
        viewportHeight: viewport.height,
        composerWidth: surface.width,
        composerHeight: surface.height,
        pinSize: pin.height,
      });
      return result
        ? Object.freeze({ side: result.side, offsetX: result.offsetX, offsetY: result.offsetY })
        : null;
    }
    const x = pin.left - viewport.left,
      y = pin.top - viewport.top;
    const right = pin.right - viewport.left + gap,
      left = x - gap - surface.width;
    const side =
      right + surface.width <= viewport.width - margin || left < margin ? 'right' : 'left';
    return Object.freeze({
      side,
      offsetX:
        clamp(
          side === 'right' ? right : left,
          margin,
          Math.max(viewport.width - surface.width - margin, margin),
        ) - x,
      offsetY:
        clamp(y - 64, margin, Math.max(viewport.height - surface.height - margin, margin)) - y,
    });
  }
  if (kind === 'thread') {
    const right = pin.right + gap,
      left = pin.left - gap - surface.width;
    const side =
      right + surface.width <= viewport.right - margin || left < viewport.left + margin
        ? 'right'
        : 'left';
    return Object.freeze({
      side,
      offsetX:
        clamp(
          side === 'right' ? right : left,
          viewport.left + margin,
          Math.max(viewport.right - surface.width - margin, viewport.left + margin),
        ) - pin.left,
      offsetY:
        clamp(
          pin.top - surface.height,
          viewport.top + margin,
          Math.max(viewport.bottom - surface.height - margin, viewport.top + margin),
        ) - pin.top,
    });
  }
  // Empty reaction rows contain only absolutely positioned controls, so their
  // real CSS containing block legitimately has zero height. Its anchor and
  // picker still require nonzero measured dimensions.
  if (kind !== 'reaction' || !finiteRect(measurement.container, true)) return null;
  const scaleX = Math.max(measurement.scaleX || 1, 0.001),
    scaleY = Math.max(measurement.scaleY || 1, 0.001);
  const above = pin.top - viewport.top - margin,
    below = viewport.bottom - pin.bottom - margin;
  const useBelow = surface.height <= below || (surface.height > above && below > above);
  // These are the existing CSS candidate positions (bottom:40px / top:40px).
  // `surface.left` is measured before the previously applied translation, so a
  // repeated resize/camera publication cannot accumulate a clamp offset.
  const top = useBelow
    ? measurement.container.top + 40 * scaleY
    : measurement.container.bottom - 40 * scaleY - surface.height;
  const bottom = top + surface.height;
  const dx =
    surface.left < viewport.left + margin
      ? viewport.left + margin - surface.left
      : surface.right > viewport.right - margin
        ? viewport.right - margin - surface.right
        : 0;
  const dy =
    top < viewport.top + margin
      ? viewport.top + margin - top
      : bottom > viewport.bottom - margin
        ? viewport.bottom - margin - bottom
        : 0;
  return Object.freeze({
    side: useBelow ? 'below' : 'above',
    offsetX: dx / scaleX,
    offsetY: dy / scaleY,
  });
}

export const AUTO_LAYOUT_GAP_HIT_TARGET_PX = 8;
export const AUTO_LAYOUT_GAP_VISUAL_TARGET_PX = 1;

function finiteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizedRect(rect) {
  if (!rect) return null;
  const x = finiteNumber(rect.x);
  const y = finiteNumber(rect.y);
  const width = Math.max(finiteNumber(rect.width ?? rect.w), 0);
  const height = Math.max(finiteNumber(rect.height ?? rect.h), 0);
  return { x, y, width, height };
}

function clampSpan(start, end, limitStart, limitEnd) {
  const clampedStart = Math.max(start, limitStart);
  const clampedEnd = Math.min(end, limitEnd);
  return clampedEnd > clampedStart
    ? [clampedStart, clampedEnd]
    : null;
}

/**
 * Resolves separate visual and pointer geometry for an Auto Layout gap.
 *
 * A zero or negative gap has no document-space area, but it must still remain
 * reachable on the canvas. The pointer target therefore has a fixed minimum
 * screen-space size while the painted marker stays one screen pixel thick.
 */
export function autoLayoutGapGeometry({
  mode,
  previousRect,
  nextRect,
  selectedRect,
  viewportScale = 1,
  hitTargetPx = AUTO_LAYOUT_GAP_HIT_TARGET_PX,
  visualTargetPx = AUTO_LAYOUT_GAP_VISUAL_TARGET_PX,
} = {}) {
  const direction = String(mode || '').toUpperCase();
  if (direction !== 'VERTICAL' && direction !== 'HORIZONTAL') return null;

  const previous = normalizedRect(previousRect);
  const next = normalizedRect(nextRect);
  const selected = normalizedRect(selectedRect);
  if (!previous || !next || !selected) return null;

  const scale = Math.max(Math.abs(finiteNumber(viewportScale, 1)), 0.0001);
  const minimumHitWorld = Math.max(finiteNumber(hitTargetPx, 0), 0) / scale;
  const minimumVisualWorld = Math.max(finiteNumber(visualTargetPx, 0), 0) / scale;

  if (direction === 'VERTICAL') {
    const previousEnd = previous.y + previous.height;
    const nextStart = next.y;
    const signedGap = nextStart - previousEnd;
    const center = previousEnd + (signedGap * 0.5);
    const crossSpan = clampSpan(
      Math.min(previous.x, next.x),
      Math.max(previous.x + previous.width, next.x + next.width),
      selected.x,
      selected.x + selected.width,
    );
    if (!crossSpan) return null;

    const visualSize = Math.max(signedGap, minimumVisualWorld);
    const hitSize = Math.max(signedGap, minimumHitWorld);
    const visualStart = center - (visualSize * 0.5);
    const hitStart = center - (hitSize * 0.5);
    const axisSpan = clampSpan(
      hitStart,
      hitStart + hitSize,
      selected.y,
      selected.y + selected.height,
    );
    if (!axisSpan) return null;

    return {
      signedGap,
      center,
      hitRect: {
        x: crossSpan[0],
        y: axisSpan[0],
        width: crossSpan[1] - crossSpan[0],
        height: axisSpan[1] - axisSpan[0],
      },
      visualRect: {
        x: crossSpan[0],
        y: visualStart,
        width: crossSpan[1] - crossSpan[0],
        height: visualSize,
      },
    };
  }

  const previousEnd = previous.x + previous.width;
  const nextStart = next.x;
  const signedGap = nextStart - previousEnd;
  const center = previousEnd + (signedGap * 0.5);
  const crossSpan = clampSpan(
    Math.min(previous.y, next.y),
    Math.max(previous.y + previous.height, next.y + next.height),
    selected.y,
    selected.y + selected.height,
  );
  if (!crossSpan) return null;

  const visualSize = Math.max(signedGap, minimumVisualWorld);
  const hitSize = Math.max(signedGap, minimumHitWorld);
  const visualStart = center - (visualSize * 0.5);
  const hitStart = center - (hitSize * 0.5);
  const axisSpan = clampSpan(
    hitStart,
    hitStart + hitSize,
    selected.x,
    selected.x + selected.width,
  );
  if (!axisSpan) return null;

  return {
    signedGap,
    center,
    hitRect: {
      x: axisSpan[0],
      y: crossSpan[0],
      width: axisSpan[1] - axisSpan[0],
      height: crossSpan[1] - crossSpan[0],
    },
    visualRect: {
      x: visualStart,
      y: crossSpan[0],
      width: visualSize,
      height: crossSpan[1] - crossSpan[0],
    },
  };
}

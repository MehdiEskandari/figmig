function finiteMetric(value) {
  const metric = Number(value);
  return Number.isFinite(metric) ? metric : null;
}

const PUSH_OFFSETS = {
  PUSH_FROM_LEFT: (width) => ({ x: -width, y: 0 }),
  PUSH_FROM_RIGHT: (width) => ({ x: width, y: 0 }),
  PUSH_FROM_TOP: (_width, height) => ({ x: 0, y: -height }),
  PUSH_FROM_BOTTOM: (_width, height) => ({ x: 0, y: height }),
};

export const PROTOTYPE_PUSH_DRAG_COMMIT_THRESHOLD_PX = 20;

export function prototypePushTransitionGeometry(action, frameRect) {
  const transitionType = String(action?.transitionType || '').trim().toUpperCase();
  const offsetForTransition = Object.hasOwn(PUSH_OFFSETS, transitionType)
    ? PUSH_OFFSETS[transitionType]
    : null;
  const x = finiteMetric(frameRect?.x);
  const y = finiteMetric(frameRect?.y);
  const width = finiteMetric(frameRect?.width ?? frameRect?.w);
  const height = finiteMetric(frameRect?.height ?? frameRect?.h);
  if (
    !offsetForTransition
    || x === null
    || y === null
    || width === null
    || height === null
    || width <= 0
    || height <= 0
  ) {
    return null;
  }
  const offset = offsetForTransition(width, height);
  return {
    type: transitionType,
    clip: { x, y, width, height },
    source: {
      fromX: 0,
      fromY: 0,
      toX: offset.x ? -offset.x : 0,
      toY: offset.y ? -offset.y : 0,
    },
    destination: {
      fromX: offset.x,
      fromY: offset.y,
      toX: 0,
      toY: 0,
    },
  };
}

function clampedProgress(value) {
  const progress = Number(value);
  if (!Number.isFinite(progress)) {
    return 0;
  }
  return Math.min(Math.max(progress, 0), 1);
}

function interpolatedMetric(from, to, progress) {
  return from + ((to - from) * progress);
}

export function prototypePushTransitionFrameAtProgress(action, frameRect, progress) {
  const geometry = prototypePushTransitionGeometry(action, frameRect);
  if (!geometry) {
    return null;
  }
  const normalizedProgress = clampedProgress(progress);
  return {
    geometry,
    progress: normalizedProgress,
    source: {
      x: interpolatedMetric(
        geometry.source.fromX,
        geometry.source.toX,
        normalizedProgress,
      ),
      y: interpolatedMetric(
        geometry.source.fromY,
        geometry.source.toY,
        normalizedProgress,
      ),
    },
    destination: {
      x: interpolatedMetric(
        geometry.destination.fromX,
        geometry.destination.toX,
        normalizedProgress,
      ),
      y: interpolatedMetric(
        geometry.destination.fromY,
        geometry.destination.toY,
        normalizedProgress,
      ),
    },
  };
}

export function prototypePushDragContinuum(
  action,
  frameRect,
  {
    deltaX = 0,
    deltaY = 0,
  } = {},
) {
  const geometry = prototypePushTransitionGeometry(action, frameRect);
  if (!geometry) {
    return null;
  }
  const axisX = geometry.source.toX - geometry.source.fromX;
  const axisY = geometry.source.toY - geometry.source.fromY;
  const axisLengthSquared = (axisX * axisX) + (axisY * axisY);
  if (!(axisLengthSquared > 0)) {
    return null;
  }
  const axisLength = Math.sqrt(axisLengthSquared);
  const progress = clampedProgress(
    (((Number(deltaX) || 0) * axisX) + ((Number(deltaY) || 0) * axisY))
      / axisLengthSquared,
  );
  const frame = prototypePushTransitionFrameAtProgress(action, frameRect, progress);
  return frame ? {
    ...frame,
    axisLength,
    commit: (progress * axisLength) > PROTOTYPE_PUSH_DRAG_COMMIT_THRESHOLD_PX,
    commitThresholdPx: PROTOTYPE_PUSH_DRAG_COMMIT_THRESHOLD_PX,
  } : null;
}

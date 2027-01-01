function finiteMetric(value) {
  const metric = Number(value);
  return Number.isFinite(metric) ? metric : null;
}

const MOVE_IN_OFFSETS = {
  MOVE_FROM_LEFT: (width) => ({ x: -width, y: 0 }),
  MOVE_FROM_RIGHT: (width) => ({ x: width, y: 0 }),
  MOVE_FROM_TOP: (_width, height) => ({ x: 0, y: -height }),
  MOVE_FROM_BOTTOM: (_width, height) => ({ x: 0, y: height }),
};

export function prototypeMoveInTransitionGeometry(action, frameRect) {
  const transitionType = String(action?.transitionType || '').trim().toUpperCase();
  const offsetForTransition = Object.hasOwn(MOVE_IN_OFFSETS, transitionType)
    ? MOVE_IN_OFFSETS[transitionType]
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
      toX: 0,
      toY: 0,
    },
    destination: {
      fromX: offset.x,
      fromY: offset.y,
      toX: 0,
      toY: 0,
    },
  };
}

function finiteMetric(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function prototypeSwapDissolvePlan({
  action,
  transition,
  screenRect,
} = {}) {
  const navigationType = String(action?.navigationType || '').trim().toUpperCase();
  const transitionType = String(action?.transitionType || '').trim().toUpperCase();
  const durationMs = Math.max(Math.round(finiteMetric(transition?.durationMs)), 0);
  const width = Math.max(finiteMetric(screenRect?.width ?? screenRect?.w), 0);
  const height = Math.max(finiteMetric(screenRect?.height ?? screenRect?.h), 0);
  if (
    navigationType !== 'SWAP_STATE'
    || transitionType !== 'DISSOLVE'
    || durationMs <= 0
    || width <= 0
    || height <= 0
  ) {
    return null;
  }
  return {
    type: 'DISSOLVE',
    durationMs,
    easing: String(transition?.easing || 'ease'),
    rect: {
      x: finiteMetric(screenRect?.x),
      y: finiteMetric(screenRect?.y),
      width,
      height,
    },
    cleanupDelayMs: durationMs + 34,
  };
}

export function prototypeSwapDissolveSourceStyle(plan) {
  if (!plan?.rect || !Number.isFinite(Number(plan.durationMs))) {
    return '';
  }
  const { rect } = plan;
  return [
    `left:${finiteMetric(rect.x)}px`,
    `top:${finiteMetric(rect.y)}px`,
    `width:${Math.max(finiteMetric(rect.width), 0)}px`,
    `height:${Math.max(finiteMetric(rect.height), 0)}px`,
    `--prototype-dissolve-duration:${Math.max(Math.round(finiteMetric(plan.durationMs)), 1)}ms`,
    `--prototype-dissolve-easing:${String(plan.easing || 'ease')}`,
  ].join(';');
}

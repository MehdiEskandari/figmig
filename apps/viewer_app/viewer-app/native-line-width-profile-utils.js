const NATIVE_LINE_WIDTH_PROFILES = new Set([
  'UNIFORM',
  'WEDGE',
  'TAPER',
  'QUARTER_TAPER',
  'EYE',
  'MIRRORED_TAPER',
]);

export function normalizedNativeLineWidthProfile(value) {
  const profile = String(value || 'UNIFORM').trim().toUpperCase();
  return NATIVE_LINE_WIDTH_PROFILES.has(profile) ? profile : 'UNIFORM';
}

export function nativeLineWidthProfileFactor(profileValue, progressValue) {
  const profile = normalizedNativeLineWidthProfile(profileValue);
  const progress = Math.max(0, Math.min(Number(progressValue) || 0, 1));
  if (profile === 'WEDGE') {
    return 1 - progress;
  }
  if (profile === 'TAPER') {
    return 1 - (0.7 * Math.pow(progress, 1.5));
  }
  if (profile === 'QUARTER_TAPER') {
    if (progress < 0.18) {
      return 0.2 + (0.8 * Math.pow(progress / 0.18, 0.55));
    }
    if (progress <= 0.5) {
      return 1;
    }
    return 1 - (0.7 * Math.pow((progress - 0.5) / 0.5, 1.5));
  }
  if (profile === 'EYE') {
    return Math.pow(Math.sin(Math.PI * progress), 0.72);
  }
  if (profile === 'MIRRORED_TAPER') {
    return 0.3 + (0.7 * Math.pow(Math.sin(Math.PI * progress), 0.55));
  }
  return 1;
}

export function nativeLineWidthProfileOutlinePoints(metrics, strokeWeight, profileValue, flipped = false, sampleCount = 32) {
  const start = {
    x: Number(metrics?.localStartX) || 0,
    y: Number(metrics?.localStartY) || 0,
  };
  const end = {
    x: Number(metrics?.localEndX) || 0,
    y: Number(metrics?.localEndY) || 0,
  };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) {
    return [];
  }
  const normalX = -dy / length;
  const normalY = dx / length;
  const halfStroke = Math.max(Number(strokeWeight) || 0, 0) * 0.5;
  const steps = Math.max(4, Math.round(Number(sampleCount) || 32));
  const edgePoints = (side) => Array.from({ length: steps + 1 }, (_unused, index) => {
    const progress = index / steps;
    const profileProgress = flipped ? 1 - progress : progress;
    const halfWidth = halfStroke * nativeLineWidthProfileFactor(profileValue, profileProgress);
    return {
      x: start.x + (dx * progress) + (normalX * halfWidth * side),
      y: start.y + (dy * progress) + (normalY * halfWidth * side),
    };
  });
  return [
    ...edgePoints(1),
    ...edgePoints(-1).reverse(),
  ];
}

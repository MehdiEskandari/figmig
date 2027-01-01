function clampPercent(value, fallback) {
  const number = Number(value);
  return Math.max(0, Math.min(Number.isFinite(number) ? number : fallback, 100));
}

function dynamicStrokeWave(progress, cycles, smoothen) {
  const phase = progress * cycles * Math.PI * 2;
  const sine = Math.sin(phase);
  const triangle = (2 / Math.PI) * Math.asin(sine);
  const smoothing = clampPercent(smoothen, 50) / 100;
  return triangle + ((sine - triangle) * smoothing);
}

export function nativeLineDynamicStrokeOutlinePoints(metrics, strokeWeight, options = {}) {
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
  const frequency = clampPercent(options.frequency, 75);
  const wiggle = clampPercent(options.wiggle, 30);
  const smoothen = clampPercent(options.smoothen, 50);
  const cycles = 2 + ((100 - frequency) * 0.08);
  const amplitude = halfStroke * (wiggle / 100);
  const requestedSamples = Math.round(Number(options.sampleCount) || Math.max(48, cycles * 16));
  const steps = Math.max(16, requestedSamples);
  const edgePoints = (side) => Array.from({ length: steps + 1 }, (_unused, index) => {
    const progress = index / steps;
    const centerOffset = amplitude * dynamicStrokeWave(progress, cycles, smoothen);
    const edgeOffset = centerOffset + (halfStroke * side);
    return {
      x: start.x + (dx * progress) + (normalX * edgeOffset),
      y: start.y + (dy * progress) + (normalY * edgeOffset),
    };
  });
  return [
    ...edgePoints(1),
    ...edgePoints(-1).reverse(),
  ];
}

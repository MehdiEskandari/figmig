import { nativeLineWidthProfileFactor } from './native-line-width-profile-utils.js';
import { nativeLineBrushIsScatter, nativeLineBrushPreset } from './native-line-brush-presets.js';

function hashString(value) {
  let hash = 2166136261;
  for (const character of String(value || '')) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function unitNoise(seed, index, channel = 0) {
  let value = (seed + Math.imul(index + 1, 0x9e3779b1) + Math.imul(channel + 1, 0x85ebca6b)) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967295;
}

function normalizedLineMetrics(metrics) {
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
    return null;
  }
  return {
    start,
    dx,
    dy,
    length,
    normalX: -dy / length,
    normalY: dx / length,
  };
}

function brushRoughness(brush) {
  const explicit = {
    Heist: 0.09,
    Blockbuster: 0.055,
    Grindhouse: 0.18,
    Biopic: 0.075,
    Slasher: 0.2,
    Hardboiled: 0.13,
    Noir: 0.11,
    Propaganda: 0.16,
  }[brush];
  return explicit ?? (0.07 + ((hashString(brush) % 9) * 0.01));
}

function profileFactor(options, progress) {
  const profileProgress = options.profileFlipped === true ? 1 - progress : progress;
  return nativeLineWidthProfileFactor(options.widthProfile || 'UNIFORM', profileProgress);
}

function stretchBrushGeometry(line, halfStroke, brush, options, seed) {
  const steps = Math.max(32, Math.min(Math.round(line.length / 1.5), 320));
  const roughness = brushRoughness(brush);
  const reverse = String(options.direction || 'FORWARD').toUpperCase() === 'REVERSE';
  const edgePoints = (side, channel) => Array.from({ length: steps + 1 }, (_unused, index) => {
    const progress = index / steps;
    const textureIndex = reverse ? steps - index : index;
    const previous = unitNoise(seed, Math.max(textureIndex - 1, 0), channel);
    const current = unitNoise(seed, textureIndex, channel);
    const next = unitNoise(seed, Math.min(textureIndex + 1, steps), channel);
    const noise = (((previous * 0.2) + (current * 0.6) + (next * 0.2)) * 2) - 1;
    const halfWidth = halfStroke * profileFactor(options, progress);
    const edgeOffset = (halfWidth + (halfStroke * roughness * noise)) * side;
    return {
      x: line.start.x + (line.dx * progress) + (line.normalX * edgeOffset),
      y: line.start.y + (line.dy * progress) + (line.normalY * edgeOffset),
    };
  });
  return {
    outlinePoints: [...edgePoints(1, 1), ...edgePoints(-1, 2).reverse()],
    coreOutlinePoints: [],
    dots: [],
  };
}

function scatterBrushGeometry(line, halfStroke, brush, options, seed) {
  const reverse = String(options.direction || 'FORWARD').toUpperCase() === 'REVERSE';
  const preset = nativeLineBrushPreset(brush);
  const gap = Math.max(Number(options.gap ?? preset.gap) || 0, 25);
  const wiggle = Math.max(Number(options.wiggle ?? preset.wiggle) || 0, 0);
  const sizeJitter = Math.max(0, Math.min(Number(options.sizeJitter ?? preset.sizeJitter) || 0, 300));
  const rawAngularJitter = Number(options.angularJitter ?? preset.angularJitter) || 0;
  const angularJitter = rawAngularJitter <= -180 ? 180 : Math.min(rawAngularJitter, 180);
  const rotation = Math.max(-180, Math.min(Number(options.rotation ?? preset.rotation) || 0, 180));
  const density = brush === 'Bubblegum' ? 1.8 : brush === 'Witch house' ? 1.45 : 1.1 + ((hashString(brush) % 5) * 0.18);
  const gapDensity = gap <= 0 ? 2.2 : Math.max(0.12, Math.min(25 / gap, 2.2));
  const count = Math.max(16, Math.min(Math.round(line.length * density * gapDensity), 520));
  const spread = brush === 'Bubblegum' ? 1.05 : brush === 'Witch house' ? 1.2 : 0.9 + ((hashString(brush) % 7) * 0.06);
  const radiusScale = brush === 'Bubblegum' ? 0.55 : brush === 'Witch house' ? 0.8 : 0.65;
  const dots = Array.from({ length: count }, (_unused, index) => {
    const sequence = reverse ? count - 1 - index : index;
    const progress = Math.max(0, Math.min((index + unitNoise(seed, sequence, 3)) / count, 1));
    const halfWidth = halfStroke * profileFactor(options, progress);
    const wigglePhase = progress * Math.PI * 2 * 3;
    const wiggleOffset = Math.sin(wigglePhase) * halfStroke * (wiggle / 100);
    const normalOffset = (((unitNoise(seed, sequence, 4) * 2) - 1) * Math.max(halfWidth, halfStroke * 0.15) * spread) + wiggleOffset;
    const jitterScale = 1 + (((unitNoise(seed, sequence, 5) * 2) - 1) * (sizeJitter / 100));
    const radius = Math.max(0.18, halfWidth * radiusScale * (0.35 + (unitNoise(seed, sequence, 6) * 0.9)) * Math.max(jitterScale, 0.05));
    const stampRotation = rotation + (((unitNoise(seed, sequence, 7) * 2) - 1) * angularJitter);
    return {
      x: line.start.x + (line.dx * progress) + (line.normalX * normalOffset),
      y: line.start.y + (line.dy * progress) + (line.normalY * normalOffset),
      radius,
      radiusX: radius * (brush === 'Bubblegum' ? 1 : brush === 'Witch house' ? 1.6 : 1.9),
      radiusY: radius * (brush === 'Bubblegum' || brush === 'Witch house' ? 1 : 0.55),
      rotation: stampRotation,
    };
  });
  const coreRatio = brush === 'Witch house' ? 0.22 : brush === 'Drone' ? 0.35 : 0;
  const coreOutlinePoints = coreRatio > 0
    ? [
        {
          x: line.start.x + (line.normalX * halfStroke * coreRatio),
          y: line.start.y + (line.normalY * halfStroke * coreRatio),
        },
        {
          x: line.start.x + line.dx + (line.normalX * halfStroke * coreRatio),
          y: line.start.y + line.dy + (line.normalY * halfStroke * coreRatio),
        },
        {
          x: line.start.x + line.dx - (line.normalX * halfStroke * coreRatio),
          y: line.start.y + line.dy - (line.normalY * halfStroke * coreRatio),
        },
        {
          x: line.start.x - (line.normalX * halfStroke * coreRatio),
          y: line.start.y - (line.normalY * halfStroke * coreRatio),
        },
      ]
    : [];
  return {
    outlinePoints: [],
    coreOutlinePoints,
    dots,
  };
}

export function nativeLineBrushStrokeGeometry(metrics, strokeWeight, options = {}) {
  const line = normalizedLineMetrics(metrics);
  if (!line) {
    return { outlinePoints: [], coreOutlinePoints: [], dots: [] };
  }
  const brush = String(options.brush || 'Heist');
  const halfStroke = Math.max(Number(strokeWeight) || 0, 0) * 0.5;
  const seed = hashString(`${brush}:${options.seedKey || ''}`);
  return nativeLineBrushIsScatter(brush)
    ? scatterBrushGeometry(line, halfStroke, brush, options, seed)
    : stretchBrushGeometry(line, halfStroke, brush, options, seed);
}

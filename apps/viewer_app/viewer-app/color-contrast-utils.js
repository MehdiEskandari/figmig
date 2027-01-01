const D65_WHITE = [0.95047, 1, 1.08883];
const SRGB_TO_XYZ_D65 = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041],
];
const XYZ_D65_TO_SRGB = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
];
const LAB_EPSILON = 216 / 24389;
const LAB_KAPPA = 24389 / 27;
const CONTRAST_SAFETY_MARGIN = 0.03;
const IN_GAMUT_CHROMA_FADE_PER_TONE = 0.0032;

function clamp(value, min = 0, max = 1) {
  return Math.min(Math.max(Number(value) || 0, min), max);
}

function normalizeRgb(color) {
  if (typeof color === 'string') {
    const raw = color.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(raw)) {
      return {
        r: Number.parseInt(raw[0] + raw[0], 16),
        g: Number.parseInt(raw[1] + raw[1], 16),
        b: Number.parseInt(raw[2] + raw[2], 16),
      };
    }
    if (/^[0-9a-f]{6}$/i.test(raw)) {
      return {
        r: Number.parseInt(raw.slice(0, 2), 16),
        g: Number.parseInt(raw.slice(2, 4), 16),
        b: Number.parseInt(raw.slice(4, 6), 16),
      };
    }
  }
  return {
    r: clamp(color?.r, 0, 255),
    g: clamp(color?.g, 0, 255),
    b: clamp(color?.b, 0, 255),
  };
}

function srgbChannelToLinear(value) {
  const channel = clamp(value / 255);
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

function linearChannelToSrgb(value) {
  return value <= 0.0031308
    ? value * 12.92
    : (1.055 * (Math.max(value, 0) ** (1 / 2.4))) - 0.055;
}

export function relativeLuminance(color) {
  const { r, g, b } = normalizeRgb(color);
  return (0.2126 * srgbChannelToLinear(r))
    + (0.7152 * srgbChannelToLinear(g))
    + (0.0722 * srgbChannelToLinear(b));
}

export function contrastRatio(foreground, background) {
  const foregroundLuminance = relativeLuminance(foreground);
  const backgroundLuminance = relativeLuminance(background);
  return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
    / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
}

export function normalizedContrastCategory(category = 'auto', context = {}) {
  const normalized = String(category || 'auto').toLowerCase();
  if (normalized !== 'auto') {
    return ['graphics', 'large-text', 'normal-text'].includes(normalized)
      ? normalized
      : 'graphics';
  }
  if (context.isText !== true) {
    return 'graphics';
  }
  const fontSize = Math.max(Number(context.fontSize) || 0, 0);
  const fontWeight = Math.max(Number(context.fontWeight) || 400, 1);
  return fontSize >= 24 || (fontSize >= (14 * 96 / 72) && fontWeight >= 700)
    ? 'large-text'
    : 'normal-text';
}

export function contrastCategoryLabel(category = 'auto', context = {}) {
  const resolved = normalizedContrastCategory(category, context);
  if (String(category || 'auto').toLowerCase() === 'auto') {
    return `Auto (${resolved === 'graphics' ? 'Graphics' : resolved === 'large-text' ? 'Large text' : 'Normal text'})`;
  }
  return resolved === 'graphics' ? 'Graphics' : resolved === 'large-text' ? 'Large text' : 'Normal text';
}

export function contrastLevelAvailable(level = 'AA', category = 'auto', context = {}) {
  return String(level || 'AA').toUpperCase() !== 'AAA'
    || normalizedContrastCategory(category, context) !== 'graphics';
}

export function contrastThresholdForCategory(category = 'auto', context = {}, level = 'AA') {
  const resolved = normalizedContrastCategory(category, context);
  if (String(level || 'AA').toUpperCase() === 'AAA') {
    if (resolved === 'normal-text') return 7;
    if (resolved === 'large-text') return 4.5;
    return Number.POSITIVE_INFINITY;
  }
  return resolved === 'normal-text' ? 4.5 : 3;
}

export function contrastLevelLabel(level = 'AA', category = 'auto', context = {}) {
  const normalizedLevel = String(level || 'AA').toUpperCase();
  if (normalizedLevel === 'AAA' && !contrastLevelAvailable(normalizedLevel, category, context)) {
    return 'AAA · Only for text';
  }
  const threshold = contrastThresholdForCategory(category, context, normalizedLevel);
  return `${normalizedLevel} · ${normalizedLevel === 'AAA' ? 'Highest' : 'Essential'} (${threshold} : 1)`;
}

export function contrastPasses(foreground, background, category = 'auto', context = {}, level = 'AA') {
  return contrastRatio(foreground, background) >= contrastThresholdForCategory(category, context, level);
}

function multiplyMatrixVector(matrix, vector) {
  return matrix.map((row) => row.reduce((sum, value, index) => sum + (value * vector[index]), 0));
}

function labForward(value) {
  return value > LAB_EPSILON
    ? Math.cbrt(value)
    : ((LAB_KAPPA * value) + 16) / 116;
}

function labInverse(value) {
  const cubed = value ** 3;
  return cubed > LAB_EPSILON
    ? cubed
    : ((116 * value) - 16) / LAB_KAPPA;
}

function rgbToLch(color) {
  const { r, g, b } = normalizeRgb(color);
  const xyz = multiplyMatrixVector(SRGB_TO_XYZ_D65, [
    srgbChannelToLinear(r),
    srgbChannelToLinear(g),
    srgbChannelToLinear(b),
  ]).map((value, index) => value / D65_WHITE[index]);
  const [fx, fy, fz] = xyz.map(labForward);
  const lightness = (116 * fy) - 16;
  const a = 500 * (fx - fy);
  const labB = 200 * (fy - fz);
  return {
    lightness,
    chroma: Math.hypot(a, labB),
    hue: Math.atan2(labB, a),
  };
}

function rawLchToSrgb(lightness, chroma, hue) {
  const a = Math.cos(hue) * chroma;
  const labB = Math.sin(hue) * chroma;
  const fy = (lightness + 16) / 116;
  const xyz = [fy + (a / 500), fy, fy - (labB / 200)]
    .map((value, index) => labInverse(value) * D65_WHITE[index]);
  return multiplyMatrixVector(XYZ_D65_TO_SRGB, xyz).map(linearChannelToSrgb);
}

function inSrgbGamut(channels) {
  return channels.every((value) => Number.isFinite(value) && value >= 0 && value <= 1);
}

function quantizedRgb(channels) {
  // Figma's correction stays safely beyond the WCAG boundary. Truncating the
  // recovered gamut-mapped tone reproduces that conservative 8-bit step.
  return {
    r: clamp(Math.floor((channels[0] * 255) + 1e-7), 0, 255),
    g: clamp(Math.floor((channels[1] * 255) + 1e-7), 0, 255),
    b: clamp(Math.floor((channels[2] * 255) + 1e-7), 0, 255),
  };
}

function srgbRayAtLightness(source, lightness, direction) {
  const endpoint = direction < 0 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  let lower = 0;
  let upper = 1;
  let candidate = source;
  for (let iteration = 0; iteration < 30; iteration += 1) {
    const amount = (lower + upper) / 2;
    candidate = {
      r: source.r + ((endpoint.r - source.r) * amount),
      g: source.g + ((endpoint.g - source.g) * amount),
      b: source.b + ((endpoint.b - source.b) * amount),
    };
    const candidateLightness = rgbToLch(candidate).lightness;
    const passedTone = direction < 0
      ? candidateLightness <= lightness
      : candidateLightness >= lightness;
    if (passedTone) {
      upper = amount;
    } else {
      lower = amount;
    }
  }
  return [candidate.r / 255, candidate.g / 255, candidate.b / 255];
}

function correctedCandidate(source, sourceLch, lightness, direction) {
  const safeLightness = clamp(lightness, 0, 100);
  const fullChroma = rawLchToSrgb(safeLightness, sourceLch.chroma, sourceLch.hue);
  if (!inSrgbGamut(fullChroma)) {
    return quantizedRgb(srgbRayAtLightness(source, safeLightness, direction));
  }
  const toneDistance = Math.abs(sourceLch.lightness - safeLightness);
  const retainedChroma = sourceLch.chroma * Math.max(
    0,
    1 - (toneDistance * IN_GAMUT_CHROMA_FADE_PER_TONE),
  );
  return quantizedRgb(rawLchToSrgb(safeLightness, retainedChroma, sourceLch.hue));
}

function findCorrectionInDirection(foreground, background, threshold, direction) {
  const source = normalizeRgb(foreground);
  const sourceLch = rgbToLch(foreground);
  const endpoint = direction < 0 ? 0 : 100;
  const endpointColor = correctedCandidate(source, sourceLch, endpoint, direction);
  if (contrastRatio(endpointColor, background) < threshold) {
    return null;
  }
  let failingLightness = sourceLch.lightness;
  let passingLightness = endpoint;
  for (let iteration = 0; iteration < 34; iteration += 1) {
    const candidateLightness = (failingLightness + passingLightness) / 2;
    const candidateColor = correctedCandidate(source, sourceLch, candidateLightness, direction);
    if (contrastRatio(candidateColor, background) >= threshold) {
      passingLightness = candidateLightness;
    } else {
      failingLightness = candidateLightness;
    }
  }
  let result = correctedCandidate(source, sourceLch, passingLightness, direction);
  // Quantization plateaus can straddle the binary boundary. Walk a bounded
  // perceptual-tone increment toward the safe side until the published byte
  // color clears the same target used for the search.
  for (let step = 0; step < 100 && contrastRatio(result, background) < threshold; step += 1) {
    passingLightness += direction * 0.01;
    result = correctedCandidate(source, sourceLch, passingLightness, direction);
  }
  return {
    color: result,
    distance: Math.abs(sourceLch.lightness - passingLightness),
  };
}

export function autocorrectColorForContrast(foreground, background, threshold) {
  const source = normalizeRgb(foreground);
  const target = Math.max(Number(threshold) || 0, 1);
  if (contrastRatio(source, background) >= target) {
    return source;
  }
  const safeTarget = target + CONTRAST_SAFETY_MARGIN;
  const darker = findCorrectionInDirection(source, background, safeTarget, -1);
  const lighter = findCorrectionInDirection(source, background, safeTarget, 1);
  const correction = !darker
    ? lighter
    : !lighter
      ? darker
      : darker.distance <= lighter.distance ? darker : lighter;
  return correction?.color || source;
}

export function rgbHex(color) {
  const { r, g, b } = normalizeRgb(color);
  return [r, g, b]
    .map((value) => Math.round(value).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function finitePositive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

export function decodedGlyphLineMetrics(glyphs, sourceText, options = {}) {
  const baselineTolerance = finitePositive(options.baselineTolerance) || 0.01;
  const source = String(sourceText || '');
  const entries = (Array.isArray(glyphs) ? glyphs : [])
    .filter((glyph) => (
      Number.isInteger(Number(glyph?.firstCharacter))
      && Number.isFinite(Number(glyph?.x))
      && Number.isFinite(Number(glyph?.y))
      && Number.isFinite(Number(glyph?.advance))
      && Number.isFinite(Number(glyph?.fontSize))
      && Math.abs(Number(glyph?.rotation) || 0) <= 0.000001
    ))
    .sort((left, right) => Number(left.firstCharacter) - Number(right.firstCharacter));
  if (!entries.length) {
    return [];
  }
  const groups = [];
  for (const glyph of entries) {
    const baselineY = Number(glyph.y);
    let line = groups[groups.length - 1] || null;
    if (!line || Math.abs(line.baselineY - baselineY) > baselineTolerance) {
      line = {
        startCharacter: Number(glyph.firstCharacter),
        baselineX: Number(glyph.x),
        baselineY,
        lineEndX: Number(glyph.x),
      };
      groups.push(line);
    }
    line.startCharacter = Math.min(line.startCharacter, Number(glyph.firstCharacter));
    line.baselineX = Math.min(line.baselineX, Number(glyph.x));
    line.lineEndX = Math.max(
      line.lineEndX,
      Number(glyph.x) + Math.max(Number(glyph.advance) * Number(glyph.fontSize), 0),
    );
  }
  return groups.map((line, index) => {
    const endCharacter = index + 1 < groups.length
      ? groups[index + 1].startCharacter
      : source.length;
    return {
      startCharacter: line.startCharacter,
      endCharacter,
      text: source.slice(line.startCharacter, endCharacter).replace(/[\r\n]+$/g, ''),
      baselineX: Math.round(line.baselineX * 100) / 100,
      baselineY: Math.round(line.baselineY * 100) / 100,
      lineWidth: Math.round(Math.max(line.lineEndX - line.baselineX, 0) * 100) / 100,
    };
  }).filter((line) => line.text.length > 0 && line.lineWidth > 0);
}

/**
 * Resolve one horizontal scale for a native textarea from Figma's decoded
 * per-line advances. The textarea keeps native caret/selection behavior; its
 * layout width is divided by this value and the whole editor is scaled back to
 * the authored width. This makes wrapping and painted advances share one
 * coordinate system even when Chromium has to use a metrically different font
 * face while editing.
 */
export function resolveTextEditorMetricScale(measurements, options = {}) {
  const minScale = finitePositive(options.minScale) || 0.8;
  const maxScale = finitePositive(options.maxScale) || 1.25;
  const maxRelativeSpread = finitePositive(options.maxRelativeSpread) || 0.04;
  const minimumAdjustment = finitePositive(options.minimumAdjustment) || 0.002;
  const candidates = (Array.isArray(measurements) ? measurements : [])
    .map((entry) => {
      const measuredWidth = finitePositive(entry?.measuredWidth);
      const targetWidth = finitePositive(entry?.targetWidth);
      const glyphCount = Math.max(Number(entry?.glyphCount) || 0, 0);
      const scale = measuredWidth && targetWidth ? targetWidth / measuredWidth : 0;
      return {
        scale,
        weight: Math.max(glyphCount - 1, 1),
      };
    })
    .filter((entry) => (
      Number.isFinite(entry.scale)
      && entry.scale >= minScale
      && entry.scale <= maxScale
    ))
    .sort((left, right) => left.scale - right.scale);
  if (!candidates.length) {
    return 1;
  }

  const totalWeight = candidates.reduce((sum, entry) => sum + entry.weight, 0);
  const midpoint = totalWeight * 0.5;
  let cumulativeWeight = 0;
  let scale = candidates[candidates.length - 1].scale;
  for (const candidate of candidates) {
    cumulativeWeight += candidate.weight;
    if (cumulativeWeight >= midpoint) {
      scale = candidate.scale;
      break;
    }
  }
  const inconsistent = candidates.some((candidate) => (
    Math.abs(candidate.scale - scale) / Math.max(scale, 0.001) > maxRelativeSpread
  ));
  if (inconsistent || Math.abs(scale - 1) < minimumAdjustment) {
    return 1;
  }
  return Math.round(scale * 1_000_000) / 1_000_000;
}

export function resolveTextEditorMetricTrackingAdjustment(measurements, options = {}) {
  const maxAbsoluteAdjustmentPx = finitePositive(options.maxAbsoluteAdjustmentPx) || 0.75;
  const maxSpreadPx = finitePositive(options.maxSpreadPx) || 0.08;
  const minimumAdjustmentPx = finitePositive(options.minimumAdjustmentPx) || 0.002;
  const minimumInlierWeightRatio = finitePositive(options.minimumInlierWeightRatio) || 0.75;
  const candidates = (Array.isArray(measurements) ? measurements : [])
    .map((entry) => {
      const measuredWidth = finitePositive(entry?.measuredWidth);
      const targetWidth = finitePositive(entry?.targetWidth);
      const glyphCount = Math.max(Number(entry?.glyphCount) || 0, 0);
      const gapCount = Math.max(glyphCount - 1, 0);
      return {
        adjustment: measuredWidth && targetWidth && gapCount
          ? (targetWidth - measuredWidth) / gapCount
          : Number.NaN,
        weight: gapCount,
      };
    })
    .filter((entry) => (
      Number.isFinite(entry.adjustment)
      && entry.weight > 0
      && Math.abs(entry.adjustment) <= maxAbsoluteAdjustmentPx
    ))
    .sort((left, right) => left.adjustment - right.adjustment);
  if (!candidates.length) {
    return 0;
  }

  const totalWeight = candidates.reduce((sum, entry) => sum + entry.weight, 0);
  const midpoint = totalWeight * 0.5;
  let cumulativeWeight = 0;
  let adjustment = candidates[candidates.length - 1].adjustment;
  for (const candidate of candidates) {
    cumulativeWeight += candidate.weight;
    if (cumulativeWeight >= midpoint) {
      adjustment = candidate.adjustment;
      break;
    }
  }
  const inliers = candidates.filter((candidate) => (
    Math.abs(candidate.adjustment - adjustment) <= maxSpreadPx
  ));
  const inlierWeight = inliers.reduce((sum, entry) => sum + entry.weight, 0);
  if (
    (candidates.length > 1 && inlierWeight / totalWeight < minimumInlierWeightRatio)
    || Math.abs(adjustment) < minimumAdjustmentPx
  ) {
    return 0;
  }
  return Math.round(adjustment * 1_000_000) / 1_000_000;
}

/**
 * Preserve the native glyph outline whenever decoded line advances differ by
 * one consistent amount per grapheme gap. Tracking corrects that uniform
 * metric drift without stretching every glyph. Only fall back to scaleX when
 * the decoded lines do not support a safe tracking correction.
 */
export function resolveTextEditorMetricCalibration(measurements, options = {}) {
  const letterSpacingAdjustmentPx = resolveTextEditorMetricTrackingAdjustment(
    measurements,
    options,
  );
  if (letterSpacingAdjustmentPx) {
    return {
      scaleX: 1,
      letterSpacingAdjustmentPx,
    };
  }
  return {
    scaleX: resolveTextEditorMetricScale(measurements, options),
    letterSpacingAdjustmentPx: 0,
  };
}

export function normalizedTextMetricScaleX(value, options = {}) {
  const minScale = finitePositive(options.minScale) || 0.8;
  const maxScale = finitePositive(options.maxScale) || 1.25;
  const scale = Number(value);
  return Number.isFinite(scale) && scale >= minScale && scale <= maxScale
    ? Math.round(scale * 1_000_000) / 1_000_000
    : 1;
}

export function normalizedTextMetricLetterSpacingAdjustmentPx(value, options = {}) {
  const maxAbsoluteAdjustmentPx = finitePositive(options.maxAbsoluteAdjustmentPx) || 1;
  const adjustment = Number(value);
  return Number.isFinite(adjustment) && Math.abs(adjustment) <= maxAbsoluteAdjustmentPx
    ? Math.round(adjustment * 1_000_000) / 1_000_000
    : 0;
}

/**
 * Recover Figma's effective line advance from decoded baselines. Empty source
 * lines do not have glyph records, so a gap can be two or more line advances;
 * accept those integer multiples instead of averaging them into a taller line.
 */
export function decodedTextLineHeight(lines, fallback = 0, options = {}) {
  const tolerance = finitePositive(options.integerMultipleTolerance) || 0.025;
  const baselines = (Array.isArray(lines) ? lines : [])
    .map((line) => Number(line?.baselineY))
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  const deltas = baselines.slice(1)
    .map((baseline, index) => baseline - baselines[index])
    .filter((delta) => delta > 0.01)
    .sort((left, right) => left - right);
  if (deltas.length) {
    const base = deltas[0];
    const consistent = deltas.every((delta) => {
      const multiple = Math.max(Math.round(delta / base), 1);
      return Math.abs(delta - (base * multiple)) / Math.max(base, 0.001) <= tolerance;
    });
    if (consistent) {
      return Math.round(base * 100) / 100;
    }
  }
  const safeFallback = finitePositive(fallback);
  return safeFallback ? Math.round(safeFallback * 100) / 100 : 0;
}

export const TEXT_STYLE_RUN_FIELDS = Object.freeze([
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'fontSize',
  'lineHeight',
  'lineHeightPx',
  'lineHeightUnit',
  'lineHeightPercent',
  'letterSpacing',
  'letterSpacingUnit',
  'textDecoration',
  'textDecorationStyle',
  'textDecorationThickness',
  'textDecorationOffset',
  'textDecorationSkipInk',
  'textCase',
  'fills',
]);

function cloneRunValue(value) {
  if (Array.isArray(value)) {
    return value.map(cloneRunValue);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, cloneRunValue(entry)]),
    );
  }
  return value;
}

function styleValueSignature(value) {
  if (value && typeof value === 'object') {
    return JSON.stringify(value);
  }
  return `${typeof value}:${String(value)}`;
}

function stylesEqual(left, right) {
  const leftKeys = Object.keys(left || {}).sort();
  const rightKeys = Object.keys(right || {}).sort();
  return (
    leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => (
      key === rightKeys[index]
      && styleValueSignature(left[key]) === styleValueSignature(right[key])
    ))
  );
}

function runStyle(run) {
  const style = {};
  for (const field of TEXT_STYLE_RUN_FIELDS) {
    if (run && Object.prototype.hasOwnProperty.call(run, field) && run[field] !== undefined) {
      style[field] = cloneRunValue(run[field]);
    }
  }
  return style;
}

function normalizedLength(textLength) {
  return Math.max(Number.isFinite(Number(textLength)) ? Math.trunc(Number(textLength)) : 0, 0);
}

function normalizedIndex(value, textLength) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(Math.trunc(numeric), textLength));
}

export function normalizeTextStyleRuns(runs, textLength) {
  const length = normalizedLength(textLength);
  if (!length || !Array.isArray(runs) || !runs.length) {
    return [];
  }
  const candidates = runs
    .map((run, order) => ({
      start: normalizedIndex(run?.start ?? run?.startCharacter, length),
      end: normalizedIndex(run?.end ?? run?.endCharacter, length),
      order,
      style: runStyle(run),
    }))
    .filter((run) => run.end > run.start && Object.keys(run.style).length);
  if (!candidates.length) {
    return [];
  }
  const boundaries = [...new Set(candidates.flatMap((run) => [run.start, run.end]))].sort((a, b) => a - b);
  const normalized = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    if (end <= start) continue;
    const style = {};
    for (const candidate of candidates) {
      if (candidate.start <= start && candidate.end >= end) {
        Object.assign(style, cloneRunValue(candidate.style));
      }
    }
    if (!Object.keys(style).length) continue;
    const previous = normalized[normalized.length - 1];
    if (previous && previous.end === start && stylesEqual(runStyle(previous), style)) {
      previous.end = end;
    } else {
      normalized.push({ start, end, ...style });
    }
  }
  return normalized;
}

export function textStyleAtIndex(runs, index, textLength) {
  const length = normalizedLength(textLength);
  if (!length) return {};
  const position = Math.max(0, Math.min(Math.trunc(Number(index) || 0), length - 1));
  const style = {};
  for (const run of normalizeTextStyleRuns(runs, length)) {
    if (run.start <= position && run.end > position) {
      Object.assign(style, runStyle(run));
    }
  }
  return style;
}

export function textStyleSegments(text, runs, baseStyle = {}) {
  const source = String(text || '');
  if (!source.length) return [];
  const normalized = normalizeTextStyleRuns(runs, source.length);
  const boundaries = [...new Set([0, source.length, ...normalized.flatMap((run) => [run.start, run.end])])]
    .sort((a, b) => a - b);
  return boundaries.slice(0, -1).map((start, index) => {
    const end = boundaries[index + 1];
    const style = { ...cloneRunValue(baseStyle) };
    const override = normalized.find((run) => run.start <= start && run.end >= end);
    if (override) Object.assign(style, runStyle(override));
    return { start, end, text: source.slice(start, end), style };
  }).filter((segment) => segment.end > segment.start);
}

export function applyTextStylePatch(runs, startValue, endValue, patch, textLength) {
  const length = normalizedLength(textLength);
  const start = normalizedIndex(Math.min(Number(startValue) || 0, Number(endValue) || 0), length);
  const end = normalizedIndex(Math.max(Number(startValue) || 0, Number(endValue) || 0), length);
  if (!length || end <= start || !patch || typeof patch !== 'object') {
    return normalizeTextStyleRuns(runs, length);
  }
  const normalized = normalizeTextStyleRuns(runs, length);
  const boundaries = [...new Set([
    0,
    length,
    start,
    end,
    ...normalized.flatMap((run) => [run.start, run.end]),
  ])].sort((a, b) => a - b);
  const next = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const segmentStart = boundaries[index];
    const segmentEnd = boundaries[index + 1];
    if (segmentEnd <= segmentStart) continue;
    const style = textStyleAtIndex(normalized, segmentStart, length);
    if (segmentStart >= start && segmentEnd <= end) {
      for (const field of TEXT_STYLE_RUN_FIELDS) {
        if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
        if (patch[field] === null || patch[field] === undefined) {
          delete style[field];
        } else {
          style[field] = cloneRunValue(patch[field]);
        }
      }
    }
    if (Object.keys(style).length) {
      next.push({ start: segmentStart, end: segmentEnd, ...style });
    }
  }
  return normalizeTextStyleRuns(next, length);
}

export function textStyleRangeValue(runs, startValue, endValue, property, textLength, fallback) {
  const length = normalizedLength(textLength);
  const start = normalizedIndex(Math.min(Number(startValue) || 0, Number(endValue) || 0), length);
  const end = normalizedIndex(Math.max(Number(startValue) || 0, Number(endValue) || 0), length);
  if (!property || end <= start) {
    return { value: fallback, mixed: false, empty: true };
  }
  const values = textStyleSegments(' '.repeat(length), runs)
    .filter((segment) => segment.end > start && segment.start < end)
    .map((segment) => (
      Object.prototype.hasOwnProperty.call(segment.style, property)
        ? segment.style[property]
        : fallback
    ));
  const first = values[0];
  const firstSignature = styleValueSignature(first);
  const mixed = values.some((value) => styleValueSignature(value) !== firstSignature);
  return { value: mixed ? undefined : first, mixed, empty: false };
}

export function remapTextStyleRuns(previousText, nextText, runs) {
  const before = String(previousText || '');
  const after = String(nextText || '');
  const normalized = normalizeTextStyleRuns(runs, before.length);
  if (before === after || !normalized.length) {
    return normalizeTextStyleRuns(normalized, after.length);
  }
  let prefix = 0;
  const sharedLimit = Math.min(before.length, after.length);
  while (prefix < sharedLimit && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < before.length - prefix
    && suffix < after.length - prefix
    && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const removedEnd = before.length - suffix;
  const insertedEnd = after.length - suffix;
  const delta = (insertedEnd - prefix) - (removedEnd - prefix);
  const inheritIndex = removedEnd === prefix && prefix > 0 ? prefix - 1 : prefix;
  const inherited = before.length
    ? textStyleAtIndex(normalized, Math.min(inheritIndex, before.length - 1), before.length)
    : {};
  const next = [];
  for (const run of normalized) {
    const style = runStyle(run);
    if (run.start < prefix) {
      next.push({ start: run.start, end: Math.min(run.end, prefix), ...style });
    }
    if (run.end > removedEnd) {
      next.push({
        start: Math.max(run.start, removedEnd) + delta,
        end: run.end + delta,
        ...style,
      });
    }
  }
  if (insertedEnd > prefix && Object.keys(inherited).length) {
    next.push({ start: prefix, end: insertedEnd, ...inherited });
  }
  return normalizeTextStyleRuns(next, after.length);
}

export function textStyleRunsFromDecodedSegments(segments, textLength) {
  const length = normalizedLength(textLength);
  if (!length || !Array.isArray(segments)) return [];
  return normalizeTextStyleRuns(segments.map((segment) => ({
    start: segment?.startCharacter,
    end: segment?.endCharacter,
    ...runStyle(segment),
  })), length);
}

export function textStylePatchFromNodeDiff(source, draft) {
  const patch = {};
  for (const field of TEXT_STYLE_RUN_FIELDS) {
    const sourceHas = Object.prototype.hasOwnProperty.call(source || {}, field);
    const draftHas = Object.prototype.hasOwnProperty.call(draft || {}, field);
    if (sourceHas === draftHas && styleValueSignature(source?.[field]) === styleValueSignature(draft?.[field])) {
      continue;
    }
    patch[field] = draftHas ? cloneRunValue(draft[field]) : null;
  }
  return patch;
}

export function hasTextStylePatch(patch) {
  return !!patch && TEXT_STYLE_RUN_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(patch, field));
}

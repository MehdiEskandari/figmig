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

function appendRun(target, start, end, style) {
  if (end <= start || !Object.keys(style).length) return;
  const previous = target[target.length - 1];
  if (previous?.end === start && stylesEqual(runStyle(previous), style)) {
    previous.end = end;
  } else {
    target.push({ start, end, ...style });
  }
}

export function normalizeTextStyleRuns(runs, textLength) {
  const length = normalizedLength(textLength);
  if (!length || !Array.isArray(runs) || !runs.length) {
    return [];
  }
  const candidates = runs
    .map((run) => ({
      start: normalizedIndex(run?.start ?? run?.startCharacter, length),
      end: normalizedIndex(run?.end ?? run?.endCharacter, length),
      style: runStyle(run),
    }))
    .filter((run) => run.end > run.start && Object.keys(run.style).length);
  if (!candidates.length) {
    return [];
  }
  const normalized = [];
  // The live editor supplies already ordered, disjoint ranges on each input.
  // Only overlapping or unsorted layers need the full override resolution.
  if (candidates.every((run, i) => !i || candidates[i - 1].end <= run.start)) {
    for (const { start, end, style } of candidates) appendRun(normalized, start, end, style);
    return normalized;
  }
  const boundaries = [...new Set(candidates.flatMap((run) => [run.start, run.end]))].sort((a, b) => a - b);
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
    appendRun(normalized, start, end, style);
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
  let cursor = 0;
  return boundaries.slice(0, -1).map((start, index) => {
    const end = boundaries[index + 1];
    const style = { ...cloneRunValue(baseStyle) };
    while (cursor < normalized.length && normalized[cursor].end <= start) cursor += 1;
    const override = normalized[cursor];
    if (override && override.start <= start) Object.assign(style, runStyle(override));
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
  let cursor = 0;
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const segmentStart = boundaries[index];
    const segmentEnd = boundaries[index + 1];
    if (segmentEnd <= segmentStart) continue;
    while (cursor < normalized.length && normalized[cursor].end <= segmentStart) cursor += 1;
    const run = normalized[cursor];
    const style = run && run.start <= segmentStart ? runStyle(run) : {};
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
    appendRun(next, segmentStart, segmentEnd, style);
  }
  return next;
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

export function textStyleEditSpan(previousText, nextText, hint = null) {
  const before = String(previousText || '');
  const after = String(nextText || '');
  // Equal characters on either side of the edit make a string diff ambiguous.
  // Trust native UTF-16 offsets only when both unchanged sides still match.
  if (hint && before !== after) {
    const delta = after.length - before.length;
    const { selectionStart, selectionEnd = selectionStart, inputType, caretAfter } = hint;
    const matches = (start, removedEnd) => {
      const insertedEnd = removedEnd + delta;
      return start >= 0 && start <= removedEnd && removedEnd <= before.length
        && insertedEnd >= start && before.slice(0, start) === after.slice(0, start)
        && before.slice(removedEnd) === after.slice(insertedEnd)
        ? { start, removedEnd, insertedEnd } : null;
    };
    if (Number.isInteger(selectionStart) && Number.isInteger(selectionEnd)) {
      let start = selectionStart;
      let end = selectionEnd;
      if (start === end && delta < 0) {
        if (inputType?.endsWith('Backward')) start += delta;
        if (inputType?.endsWith('Forward')) end -= delta;
      }
      const change = matches(start, end);
      if (change) return change;
    }
    if (Number.isInteger(caretAfter)) {
      const change = matches(caretAfter - Math.max(delta, 0), caretAfter - delta);
      if (change) return change;
    }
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
  return { start: prefix, removedEnd: before.length - suffix, insertedEnd: after.length - suffix };
}

export function remapTextStyleRuns(previousText, nextText, runs, hint = null) {
  const before = String(previousText || '');
  const after = String(nextText || '');
  const normalized = normalizeTextStyleRuns(runs, before.length);
  if (before === after || !normalized.length) return normalized;
  const { start: prefix, removedEnd, insertedEnd } = textStyleEditSpan(before, after, hint);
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

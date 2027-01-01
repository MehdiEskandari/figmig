const AXES = new Set(['column', 'row']);
const MODES = new Set(['FIXED', 'HUG', 'FILL']);

function finiteNumber(value, fallback = null) {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return fallback;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function nonNegative(value, fallback = 0) {
  return Math.max(finiteNumber(value, fallback), 0);
}

function normalizeAxis(axis) {
  const token = String(axis || '').trim().toLowerCase();
  if (token === 'columns') return 'column';
  if (token === 'rows') return 'row';
  if (!AXES.has(token)) {
    throw new TypeError(`Grid track axis must be "column" or "row"; received ${String(axis)}`);
  }
  return token;
}

function entryAxis(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const candidate = entry.axis ?? entry.trackAxis ?? entry.dimension;
  if (candidate == null || candidate === '') return null;
  try {
    return normalizeAxis(candidate);
  } catch {
    return null;
  }
}

function parseValue(value) {
  if (typeof value === 'string') {
    const token = value.trim().toLowerCase();
    if (token === 'hug' || token === 'auto' || token === 'max-content') {
      return { mode: 'HUG', value: null };
    }
    if (token === 'fill' || token === 'stretch') {
      return { mode: 'FILL', value: 1 };
    }
    const match = token.match(/^(-?(?:\d+\.?\d*|\.\d+))\s*(px|fr)?$/);
    if (match) {
      const numeric = Number(match[1]);
      return {
        mode: match[2] === 'fr' ? 'FILL' : 'FIXED',
        value: numeric,
      };
    }
  }
  const numeric = finiteNumber(value);
  return numeric == null ? null : { mode: 'FIXED', value: numeric };
}

function normalizeMode(value, parsedValue = null, unit = '') {
  const token = String(value || '').trim().toUpperCase().replace(/[ -]+/g, '_');
  if (MODES.has(token)) return token;
  if (['AUTO', 'HUG_CONTENT', 'MAX_CONTENT'].includes(token)) return 'HUG';
  if (['STRETCH', 'FLEX', 'FRACTION', 'FRACTIONAL'].includes(token)) return 'FILL';
  if (String(unit || '').trim().toLowerCase() === 'fr') return 'FILL';
  return parsedValue?.mode || 'FIXED';
}

function defaultResolvedSize(node, axis, options) {
  const upper = axis === 'column' ? 'Column' : 'Row';
  const optionCandidates = axis === 'column'
    ? [options.resolvedColumnSize, options.currentResolvedColumnSize]
    : [options.resolvedRowSize, options.currentResolvedRowSize];
  const nodeCandidates = [
    node?.[`grid${upper}ResolvedSize`],
    node?.[`resolvedGrid${upper}Size`],
    node?.[`grid${upper}ComputedSize`],
  ];
  const candidate = [...optionCandidates, options.resolvedSize, ...nodeCandidates]
    .map((value) => finiteNumber(value))
    .find((value) => value != null && value >= 0);
  return candidate ?? 0;
}

function canonicalTrack(entry, axis, index, fallbackResolvedSize) {
  const source = entry && typeof entry === 'object' && !Array.isArray(entry)
    ? entry
    : { value: entry };
  const parsedValue = parseValue(source.value ?? source.trackSize ?? source.size ?? source.width);
  const mode = normalizeMode(
    source.mode ?? source.sizingMode ?? source.sizing ?? source.type,
    parsedValue,
    source.unit,
  );
  const explicitResolved = finiteNumber(
    source.resolvedSize ?? source.computedSize ?? source.actualSize ?? source.resolvedValue,
  );
  let value;
  if (mode === 'FILL') {
    value = Math.max(finiteNumber(parsedValue?.value ?? source.fraction ?? source.flex ?? source.weight, 1), 0.001);
  } else if (mode === 'HUG') {
    value = nonNegative(parsedValue?.value, explicitResolved ?? fallbackResolvedSize);
  } else {
    value = nonNegative(parsedValue?.value, explicitResolved ?? 0);
  }
  const resolvedSize = nonNegative(
    explicitResolved,
    mode === 'FILL' ? fallbackResolvedSize : value,
  );
  const rawId = source.id ?? source.trackId ?? source.key;
  return {
    id: rawId == null || String(rawId).trim() === '' ? `grid-${axis}-${index + 1}` : String(rawId),
    axis,
    mode,
    value,
    resolvedSize,
  };
}

function uniqueTrackIds(tracks, axis) {
  const used = new Set();
  return tracks.map((track, index) => {
    const base = String(track.id || `grid-${axis}-${index + 1}`);
    let id = base;
    let suffix = 2;
    while (used.has(id)) {
      id = `${base}-${suffix}`;
      suffix += 1;
    }
    used.add(id);
    return id === track.id ? track : { ...track, id };
  });
}

function axisTracksFromGridTracks(gridTracks, axis) {
  if (Array.isArray(gridTracks)) {
    const qualified = gridTracks.filter((entry) => entryAxis(entry) === axis);
    if (qualified.length) return qualified;
    return gridTracks.some((entry) => entryAxis(entry)) ? [] : gridTracks;
  }
  if (!gridTracks || typeof gridTracks !== 'object') return null;
  return gridTracks[axis]
    ?? gridTracks[`${axis}s`]
    ?? gridTracks[axis === 'column' ? 'gridColumns' : 'gridRows']
    ?? null;
}

function explicitTracks(node, axis) {
  const direct = node?.[axis === 'column' ? 'gridColumnTracks' : 'gridRowTracks'];
  if (Array.isArray(direct)) return direct;
  const alias = node?.[axis === 'column' ? 'gridColumns' : 'gridRows'];
  if (Array.isArray(alias)) return alias;
  return axisTracksFromGridTracks(node?.gridTracks, axis);
}

function legacyTracks(node, axis, resolvedSize) {
  const upper = axis === 'column' ? 'Column' : 'Row';
  const aliasCount = node?.[axis === 'column' ? 'gridColumns' : 'gridRows'];
  const count = Math.max(Math.trunc(finiteNumber(node?.[`grid${upper}Count`] ?? aliasCount, 1)), 1);
  const scalar = finiteNumber(
    node?.[`grid${upper}TrackSize`]
      ?? node?.[`grid${upper}Size`]
      ?? node?.[axis === 'column' ? 'columnTrackSize' : 'rowTrackSize'],
  );
  if (scalar != null && scalar >= 0) {
    // Legacy scalar fields are resolved sizes, not sizing-mode ownership.
    // Figma can expose 207/109.62 while the tracks remain Fill/Hug.
    return axis === 'column'
      ? Array.from({ length: count }, () => ({ mode: 'FILL', value: 1, resolvedSize: scalar }))
      : Array.from({ length: count }, () => ({ mode: 'HUG', value: scalar, resolvedSize: scalar }));
  }
  if (axis === 'column') {
    return Array.from({ length: count }, () => ({ mode: 'FILL', value: 1, resolvedSize }));
  }
  return Array.from({ length: count }, () => ({ mode: 'HUG', value: resolvedSize, resolvedSize }));
}

/**
 * Returns canonical tracks without retaining mutable references to the node.
 * FIXED values are pixels, FILL values are fractional weights, and HUG values
 * are the track's current resolved pixel size.
 */
export function normalizeGridTracksForNode(node, axis, options = {}) {
  const normalizedAxis = normalizeAxis(axis);
  const resolvedSize = defaultResolvedSize(node, normalizedAxis, options || {});
  const explicit = explicitTracks(node, normalizedAxis);
  const source = Array.isArray(explicit) && explicit.length
    ? explicit
    : legacyTracks(node, normalizedAxis, resolvedSize);
  const tracks = source.map((track, index) => canonicalTrack(track, normalizedAxis, index, resolvedSize));
  return uniqueTrackIds(tracks, normalizedAxis);
}

export function createDefaultGridTracks(axis, count = 1, options = {}) {
  const normalizedAxis = normalizeAxis(axis);
  const resolvedSize = defaultResolvedSize(null, normalizedAxis, options || {});
  const trackCount = Math.max(Math.trunc(finiteNumber(count, 1)), 1);
  const tracks = Array.from({ length: trackCount }, (_, index) => canonicalTrack({
    mode: 'FILL',
    value: 1,
    resolvedSize,
  }, normalizedAxis, index, resolvedSize));
  return uniqueTrackIds(tracks, normalizedAxis);
}

function trackIndex(tracks, idOrIndex) {
  if (Number.isInteger(idOrIndex)) return idOrIndex;
  return tracks.findIndex((track) => String(track?.id) === String(idOrIndex));
}

export function updateGridTrack(tracks, idOrIndex, patch) {
  const source = Array.isArray(tracks) ? tracks : [];
  const index = trackIndex(source, idOrIndex);
  if (index < 0 || index >= source.length) return source.slice();
  const current = source[index];
  const nextInput = typeof patch === 'function' ? patch({ ...current }) : { ...current, ...(patch || {}) };
  if (!nextInput || typeof nextInput !== 'object') return source.slice();
  const axis = normalizeAxis(nextInput.axis || current.axis);
  const normalized = canonicalTrack({ ...current, ...nextInput, id: current.id }, axis, index, current.resolvedSize);
  return source.map((track, trackPosition) => trackPosition === index ? normalized : track);
}

function nextTrackId(tracks, axis) {
  const used = new Set(tracks.map((track) => String(track?.id)));
  let index = tracks.length + 1;
  while (used.has(`grid-${axis}-${index}`)) index += 1;
  return `grid-${axis}-${index}`;
}

export function addGridTrack(tracks, axis, track = null, options = {}) {
  const source = Array.isArray(tracks) ? tracks : [];
  const normalizedAxis = normalizeAxis(axis);
  const fallbackResolvedSize = defaultResolvedSize(null, normalizedAxis, options || {});
  const fallback = { mode: 'FILL', value: 1, resolvedSize: fallbackResolvedSize };
  const candidate = canonicalTrack({ ...fallback, ...(track || {}) }, normalizedAxis, source.length, fallbackResolvedSize);
  const id = track?.id == null || String(track.id).trim() === ''
    ? nextTrackId(source, normalizedAxis)
    : candidate.id;
  return uniqueTrackIds([...source, { ...candidate, id }], normalizedAxis);
}

export function removeGridTrack(tracks, idOrIndex) {
  const source = Array.isArray(tracks) ? tracks : [];
  const index = trackIndex(source, idOrIndex);
  return index < 0 || index >= source.length
    ? source.slice()
    : source.filter((_, trackPosition) => trackPosition !== index);
}

export function moveGridTrack(tracks, fromIdOrIndex, toIndex) {
  const source = Array.isArray(tracks) ? tracks : [];
  const fromIndex = trackIndex(source, fromIdOrIndex);
  const destination = Math.trunc(finiteNumber(toIndex, -1));
  if (
    fromIndex < 0 ||
    fromIndex >= source.length ||
    destination < 0 ||
    destination >= source.length ||
    destination === fromIndex
  ) {
    return source.slice();
  }
  const next = source.slice();
  const [track] = next.splice(fromIndex, 1);
  next.splice(destination, 0, track);
  return next;
}

export function gridTrackNumericValue(track) {
  return nonNegative(track?.value, 0);
}

export function gridTrackModeLabel(track) {
  const mode = normalizeMode(track?.mode, parseValue(track?.value), track?.unit);
  return mode === 'HUG' ? 'Hug' : mode === 'FILL' ? 'Fill' : 'Fixed';
}

export function gridTrackValue(track) {
  const mode = normalizeMode(track?.mode, parseValue(track?.value), track?.unit);
  if (mode === 'HUG') return 'Hug';
  const value = gridTrackNumericValue(track);
  return `${Number.isInteger(value) ? value : Number(value.toFixed(3))}${mode === 'FILL' ? 'fr' : 'px'}`;
}

export const gridTrackLabel = gridTrackValue;
export const gridTrackValueLabel = gridTrackValue;

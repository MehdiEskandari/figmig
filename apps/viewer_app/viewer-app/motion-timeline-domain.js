const DEFAULT_DURATION_MS = 2000;
const MIN_DURATION_MS = 100;
const MAX_DURATION_MS = 60000;
const MIN_ZOOM_PERCENT = 25;
const MAX_ZOOM_PERCENT = 400;
const MOTION_FRAME_PROPERTIES = Object.freeze([
  'x',
  'y',
  'scaleX',
  'scaleY',
  'rotation',
  'width',
  'height',
  'opacity',
  'cornerRadius',
  'fill',
  'strokePaint',
  'strokeWeight',
  'dropShadow',
]);

const MOTION_PROPERTY_LABELS = Object.freeze({
  x: 'Position X',
  y: 'Position Y',
  scaleX: 'Scale X',
  scaleY: 'Scale Y',
  rotation: 'Rotation',
  width: 'Width',
  height: 'Height',
  opacity: 'Opacity',
  cornerRadius: 'Corner Radius',
  fill: 'Fill',
  strokePaint: 'Stroke Paint',
  strokeWeight: 'Stroke Weight',
  dropShadow: 'Drop Shadow',
});

export const MOTION_ANIMATION_STYLES = Object.freeze([
  Object.freeze({ id: 'fade-in', label: 'Fade in' }),
  Object.freeze({ id: 'fade-out', label: 'Fade out' }),
  Object.freeze({ id: 'move-in', label: 'Move in' }),
  Object.freeze({ id: 'move-out', label: 'Move out' }),
  Object.freeze({ id: 'scale-in', label: 'Scale in' }),
  Object.freeze({ id: 'scale-out', label: 'Scale out' }),
  Object.freeze({ id: 'rotate', label: 'Rotate' }),
  Object.freeze({ id: 'resize', label: 'Resize' }),
]);

function numberOr(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function normalizeMotionDuration(value) {
  return Math.round(Math.min(MAX_DURATION_MS, Math.max(MIN_DURATION_MS, numberOr(value, DEFAULT_DURATION_MS))));
}

export function normalizeMotionTime(value, duration = DEFAULT_DURATION_MS) {
  return Math.min(normalizeMotionDuration(duration), Math.max(0, numberOr(value, 0)));
}

export function formatMotionTime(value) {
  return String(Math.round(Math.max(0, numberOr(value, 0)))).padStart(4, '0');
}

export function formatMotionPrototypeTimestamp(valueSeconds) {
  const totalSeconds = Math.max(0, numberOr(valueSeconds, 0));
  const wholeMinutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds - (wholeMinutes * 60);
  return `${String(wholeMinutes).padStart(2, '0')}:${seconds.toFixed(6).padStart(9, '0')}`;
}

export function parseMotionPrototypeTimestamp(value, fallbackSeconds = 0) {
  const source = String(value ?? '').trim();
  if (!source) return Math.max(0, numberOr(fallbackSeconds, 0));
  const match = source.match(/^(\d+):([0-5]?\d(?:\.\d{0,6})?)$/);
  if (match) {
    return Math.max(0, (Number(match[1]) * 60) + Number(match[2]));
  }
  const seconds = Number(source);
  return Number.isFinite(seconds)
    ? Math.max(0, seconds)
    : Math.max(0, numberOr(fallbackSeconds, 0));
}

export function normalizeMotionZoom(value) {
  return Math.round(Math.min(MAX_ZOOM_PERCENT, Math.max(MIN_ZOOM_PERCENT, numberOr(value, 100))));
}

export function motionTimelineTicks(duration = DEFAULT_DURATION_MS) {
  const normalizedDuration = normalizeMotionDuration(duration);
  const targetStep = normalizedDuration <= 2500 ? 500 : normalizedDuration <= 10000 ? 1000 : 5000;
  const values = [];
  for (let value = 0; value < normalizedDuration; value += targetStep) {
    values.push(value);
  }
  if (!values.length || values[values.length - 1] !== normalizedDuration) {
    values.push(normalizedDuration);
  }
  return values;
}

export function upsertMotionKeyframe(store, nodeId, property, time, value) {
  const safeNodeId = String(nodeId || '').trim();
  const safeProperty = String(property || '').trim();
  if (!safeNodeId || !safeProperty) return false;
  const root = store && typeof store === 'object' ? store : {};
  const nodeTracks = root[safeNodeId] || (root[safeNodeId] = {});
  const track = Array.isArray(nodeTracks[safeProperty]) ? nodeTracks[safeProperty] : [];
  const normalizedTime = Math.round(Math.max(0, numberOr(time, 0)));
  const next = track.filter((keyframe) => Math.round(numberOr(keyframe?.time, -1)) !== normalizedTime);
  next.push({ time: normalizedTime, value });
  next.sort((left, right) => left.time - right.time);
  nodeTracks[safeProperty] = next;
  return true;
}

function cloneMotionValue(value) {
  if (value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((entry) => cloneMotionValue(entry));
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, cloneMotionValue(entry)]));
}

function interpolatedMotionValue(left, right, progress) {
  if (Number.isFinite(Number(left)) && Number.isFinite(Number(right))) {
    return {
      supported: true,
      value: Number(left) + ((Number(right) - Number(left)) * progress),
    };
  }
  if (Array.isArray(left) && Array.isArray(right) && left.length === right.length) {
    const entries = left.map((entry, index) => interpolatedMotionValue(entry, right[index], progress));
    if (entries.every((entry) => entry.supported)) {
      return { supported: true, value: entries.map((entry) => entry.value) };
    }
    return { supported: false, value: cloneMotionValue(left) };
  }
  if (
    left && right &&
    typeof left === 'object' && typeof right === 'object' &&
    !Array.isArray(left) && !Array.isArray(right)
  ) {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    const value = {};
    for (const key of keys) {
      if (!(key in left) || !(key in right)) {
        value[key] = cloneMotionValue(left[key] ?? right[key]);
        continue;
      }
      const entry = interpolatedMotionValue(left[key], right[key], progress);
      value[key] = entry.supported ? entry.value : cloneMotionValue(left[key]);
    }
    return { supported: true, value };
  }
  return { supported: false, value: cloneMotionValue(left) };
}

export function motionTrackValueAtTime(track, time) {
  const keyframes = Array.isArray(track)
    ? track.filter((keyframe) => Number.isFinite(Number(keyframe?.time))).slice().sort((left, right) => left.time - right.time)
    : [];
  if (!keyframes.length) return null;
  const target = numberOr(time, 0);
  if (target <= keyframes[0].time) return cloneMotionValue(keyframes[0].value);
  if (target >= keyframes[keyframes.length - 1].time) return cloneMotionValue(keyframes[keyframes.length - 1].value);
  const rightIndex = keyframes.findIndex((keyframe) => keyframe.time >= target);
  const left = keyframes[Math.max(0, rightIndex - 1)];
  const right = keyframes[rightIndex];
  const leftValue = Number(left.value);
  const rightValue = Number(right.value);
  if (right.time === left.time) return cloneMotionValue(left.value);
  const progress = (target - left.time) / (right.time - left.time);
  if (Number.isFinite(leftValue) && Number.isFinite(rightValue)) {
    return leftValue + ((rightValue - leftValue) * progress);
  }
  const structured = interpolatedMotionValue(left.value, right.value, progress);
  return structured.supported ? structured.value : cloneMotionValue(left.value);
}

function motionNodeId(state, node) {
  return String(
    node?.sourceLocalObjectId ||
    node?.id ||
    state?.activeLocalObjectId ||
    state?.selectedId ||
    '',
  );
}

function firstVisibleMotionPaint(entries) {
  const paints = Array.isArray(entries) ? entries : [];
  return cloneMotionValue(paints.find((paint) => paint && paint.visible !== false) || paints[0] || null);
}

function firstMotionDropShadow(entries) {
  const effects = Array.isArray(entries) ? entries : [];
  return cloneMotionValue(effects.find((effect) => (
    effect && effect.visible !== false && String(effect.type || '').toUpperCase() === 'DROP_SHADOW'
  )) || null);
}

export function motionNodeBaseValue(node, property) {
  const bounds = node?.absoluteBoundingBox || node?.bounds || node?.worldBounds || {};
  const map = {
    x: node?.x ?? bounds.x ?? bounds.left ?? 0,
    y: node?.y ?? bounds.y ?? bounds.top ?? 0,
    scaleX: 100,
    scaleY: 100,
    rotation: node?.rotation ?? 0,
    width: node?.width ?? bounds.width ?? 0,
    height: node?.height ?? bounds.height ?? 0,
    opacity: numberOr(node?.opacity, 1) * 100,
    cornerRadius: node?.cornerRadius ?? node?.radius ?? 0,
    fill: firstVisibleMotionPaint(node?.fills) || cloneMotionValue(node?.fill || null),
    strokePaint: firstVisibleMotionPaint(node?.strokes) || cloneMotionValue(node?.stroke || null),
    strokeWeight: node?.strokeWeight ?? node?.strokeWidth ?? 0,
    dropShadow: firstMotionDropShadow(node?.effects),
  };
  if (property === 'fill' || property === 'strokePaint' || property === 'dropShadow') {
    return cloneMotionValue(map[property]);
  }
  return numberOr(map[property], 0);
}

function motionValue(state, node, property) {
  const nodeId = motionNodeId(state, node);
  const sampled = motionTrackValueAtTime(
    state?.motionKeyframes?.[nodeId]?.[property],
    state?.motionCurrentTimeMs,
  );
  if (sampled !== null) return sampled;
  const stored = state?.motionValuesByNode?.[nodeId]?.[property];
  return stored === undefined ? motionNodeBaseValue(node, property) : stored;
}

export function motionFrameAtTime(state, node, time = state?.motionCurrentTimeMs) {
  const nodeId = motionNodeId(state, node);
  const normalizedTime = normalizeMotionTime(time, state?.motionDurationMs);
  const tracks = state?.motionKeyframes?.[nodeId] || {};
  const storedValues = state?.motionValuesByNode?.[nodeId] || {};
  const base = {};
  const values = {};
  const trackedProperties = [];
  const authoredProperties = [];
  MOTION_FRAME_PROPERTIES.forEach((property) => {
    base[property] = motionNodeBaseValue(node, property);
    const track = Array.isArray(tracks[property]) ? tracks[property] : [];
    const sampled = motionTrackValueAtTime(track, normalizedTime);
    if (track.length) trackedProperties.push(property);
    if (track.length || storedValues[property] !== undefined) authoredProperties.push(property);
    values[property] = sampled !== null
      ? sampled
      : (storedValues[property] === undefined ? base[property] : storedValues[property]);
  });
  return Object.freeze({
    nodeId,
    time: normalizedTime,
    base: Object.freeze(base),
    values: Object.freeze(values),
    trackedProperties: Object.freeze(trackedProperties),
    authoredProperties: Object.freeze(authoredProperties),
  });
}

export {
  DEFAULT_DURATION_MS,
  MIN_DURATION_MS,
  MAX_DURATION_MS,
  MIN_ZOOM_PERCENT,
  MAX_ZOOM_PERCENT,
  MOTION_FRAME_PROPERTIES,
  MOTION_PROPERTY_LABELS,
  numberOr,
  escapeHtml,
  cloneMotionValue,
  motionNodeId,
  motionValue,
};

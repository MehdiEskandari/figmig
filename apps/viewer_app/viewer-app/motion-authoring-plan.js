import {
  MOTION_ANIMATION_STYLES,
  MOTION_FRAME_PROPERTIES,
  MOTION_PROPERTY_LABELS,
  cloneMotionValue,
  motionNodeBaseValue,
  motionNodeId,
  motionValue,
  normalizeMotionDuration,
  normalizeMotionTime,
  numberOr,
  upsertMotionKeyframe,
} from './motion-timeline-domain.js';

// Deliberate input tightening: the former value setter accepted any nonempty
// property. Only the nine installed numeric fields and native strokeWeight
// accept numeric authoring now; unknown imported tracks remain untouched.
export const MOTION_NUMERIC_AUTHORING_PROPERTIES = Object.freeze([
  'x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height',
  'opacity', 'cornerRadius', 'strokeWeight',
]);

function clonedRoots(state, nodeId) {
  const keyframes = state.motionKeyframes ?? {};
  const valuesByNode = state.motionValuesByNode ?? {};
  if (
    !keyframes || typeof keyframes !== 'object' || Array.isArray(keyframes)
    || !valuesByNode || typeof valuesByNode !== 'object' || Array.isArray(valuesByNode)
  ) return null;
  for (const root of [keyframes, valuesByNode]) {
    if (Object.prototype.hasOwnProperty.call(root, nodeId) && root[nodeId] != null && (
      typeof root[nodeId] !== 'object' || Array.isArray(root[nodeId])
    )) return null;
  }
  return {
    keyframes: cloneMotionValue(keyframes),
    valuesByNode: cloneMotionValue(valuesByNode),
  };
}

/** Plans complete private native Motion successors. The caller owns canonical
 * source/permission/history/installation/ACK; this function owns none of them.
 * An explicit source ID must match the supplied sampler node (including local
 * sourceLocalObjectId). It never falls back to a newly selected target. */
export function planMotionAuthoring(state, node, nodeId, command) {
  if (
    !state || typeof state !== 'object' || Array.isArray(state)
    || !node || typeof node !== 'object' || Array.isArray(node)
    || typeof nodeId !== 'string' || !nodeId.trim() || nodeId !== nodeId.trim()
    || motionNodeId({}, node) !== nodeId
    || !command || typeof command !== 'object' || Array.isArray(command)
  ) return null;

  let entries;
  let metadata;
  let currentTimeMs = numberOr(state.motionCurrentTimeMs, 0);
  let statusText = '';

  if (command.type === 'keyframe') {
    const properties = Array.from(new Set((Array.isArray(command.properties)
      ? command.properties : [command.properties])
      .map((property) => String(property || '').trim())
      .filter((property) => MOTION_FRAME_PROPERTIES.includes(property))));
    if (!properties.length) return null;
    const explicitValues = command.values && typeof command.values === 'object'
      ? command.values : {};
    entries = properties.map((property) => ({
      property,
      time: currentTimeMs,
      value: cloneMotionValue(Object.prototype.hasOwnProperty.call(explicitValues, property)
        ? explicitValues[property] : motionValue(state, node, property)),
    }));
    const label = String(command.label || properties
      .map((property) => MOTION_PROPERTY_LABELS[property] || property).join(' / '));
    metadata = { type: 'keyframe', nodeId, properties, label };
    statusText = `${label} keyframe${properties.length === 1 ? '' : 's'} added at ${Math.round(currentTimeMs)} ms.`;
  } else if (command.type === 'animation-style') {
    const style = MOTION_ANIMATION_STYLES.find((entry) => entry.id === command.styleId);
    if (!style) return null;
    const duration = normalizeMotionDuration(state.motionDurationMs);
    const styleDuration = Math.min(600, duration);
    const start = Math.min(normalizeMotionTime(currentTimeMs, duration), Math.max(0, duration - styleDuration));
    const end = Math.min(duration, start + styleDuration);
    const base = (property) => motionNodeBaseValue(node, property);
    const tracks = {
      'fade-in': { opacity: [0, base('opacity')] },
      'fade-out': { opacity: [base('opacity'), 0] },
      'move-in': { y: [numberOr(base('y'), 0) + 40, base('y')] },
      'move-out': { y: [base('y'), numberOr(base('y'), 0) - 40] },
      'scale-in': { scaleX: [80, 100], scaleY: [80, 100] },
      'scale-out': { scaleX: [100, 80], scaleY: [100, 80] },
      rotate: { rotation: [base('rotation'), numberOr(base('rotation'), 0) + 360] },
      resize: {
        width: [Math.max(0.01, numberOr(base('width'), 1) * 0.75), base('width')],
        height: [Math.max(0.01, numberOr(base('height'), 1) * 0.75), base('height')],
      },
    }[style.id];
    if (!tracks) return null;
    const properties = Object.keys(tracks);
    entries = properties.flatMap((property) => [
      { property, time: start, value: cloneMotionValue(tracks[property][0]) },
      { property, time: end, value: cloneMotionValue(tracks[property][1]) },
    ]);
    currentTimeMs = start;
    metadata = { type: 'animation-style', nodeId, properties, label: style.label };
    statusText = `${style.label} applied from ${Math.round(start)} to ${Math.round(end)} ms.`;
  } else if (command.type === 'value') {
    const property = command.property;
    if (!MOTION_NUMERIC_AUTHORING_PROPERTIES.includes(property)) return null;
    // Preserve the actual native parser, including its empty/non-numeric -> 0
    // behavior. Do not replace it with a UI display-rounded Number conversion.
    const parsed = Number(String(command.value).replace(/[^0-9+-.]/g, ''));
    if (!Number.isFinite(parsed)) return null;
    entries = [{ property, time: currentTimeMs, value: parsed }];
    metadata = { type: 'value', nodeId, properties: [property], label: MOTION_PROPERTY_LABELS[property] || property };
  } else {
    return null;
  }

  const roots = clonedRoots(state, nodeId);
  if (!roots) return null;
  // The native upsert uses ordinary keyed objects. Its target must be an owned
  // private clone property even for imported IDs such as "__proto__"; never let
  // a missing entry resolve to a shared inherited object.
  const authorKeyframes = command.type !== 'value' || state.motionAutoKeyframe;
  for (const root of authorKeyframes
    ? [roots.keyframes, roots.valuesByNode] : [roots.valuesByNode]) {
    if (!Object.prototype.hasOwnProperty.call(root, nodeId) || root[nodeId] == null) {
      Object.defineProperty(root, nodeId, {
        value: {}, enumerable: true, writable: true, configurable: true,
      });
    }
  }
  const values = roots.valuesByNode[nodeId];
  for (const { property, time, value } of entries) {
    if (authorKeyframes) {
      upsertMotionKeyframe(roots.keyframes, nodeId, property, time, cloneMotionValue(value));
    }
    values[property] = cloneMotionValue(value);
  }
  return { ...roots, currentTimeMs, metadata, statusText };
}

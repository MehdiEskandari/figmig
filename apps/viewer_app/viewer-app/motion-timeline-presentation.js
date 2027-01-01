import {
  MOTION_PROPERTY_LABELS,
  formatMotionTime,
  motionNodeBaseValue,
  motionTimelineTicks,
  motionTrackValueAtTime,
  normalizeMotionDuration,
  normalizeMotionTime,
  normalizeMotionZoom,
  numberOr,
} from './motion-timeline-domain.js';

const NUMERIC_FIELDS = [
  { property: 'x', group: 'transform', label: 'X', suffix: '' },
  { property: 'y', group: 'transform', label: 'Y', suffix: '' },
  { property: 'scaleX', group: 'transform', label: '↔', suffix: '%' },
  { property: 'scaleY', group: 'transform', label: '↕', suffix: '%' },
  { property: 'rotation', group: 'transform', label: '∟', suffix: '°' },
  { property: 'width', group: 'layout', label: 'W', suffix: '' },
  { property: 'height', group: 'layout', label: 'H', suffix: '' },
  { property: 'opacity', group: 'appearance', label: '□', suffix: '%' },
  { property: 'cornerRadius', group: 'appearance', label: '⌜', suffix: '' },
];
const ADVANCED_FIELDS = [
  { property: 'fill', group: 'fill', label: 'Fill paint' },
  { property: 'strokePaint', group: 'stroke', label: 'Stroke paint' },
  { property: 'strokeWeight', group: 'stroke', label: 'Stroke weight' },
  { property: 'dropShadow', group: 'effects', label: 'Drop shadow' },
];
const TARGET_KINDS = ['document', 'local', 'page', 'none', 'unsupported'];

function ownValue(object, key) {
  return object && typeof object === 'object'
    && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined;
}

function counter(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value) : 0;
}

function numericDisplay(value) {
  // Match the original numeric field rounding and scalar string display. Native
  // structured paint/effect objects and functions never become display payloads.
  if (value != null && (typeof value === 'object' || typeof value === 'function')) return '';
  const number = Number(value);
  return Number.isFinite(number)
    ? String(Math.round(number * 100) / 100) : String(value ?? '');
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Read-only scalar projection. The explicit target descriptor is supplied by
 * the private native source; node/selection fields do not infer its owner, ID
 * or permissions. Structured sampled values stay private. No native state is
 * normalized in place and no authority is conferred by this display object. */
export function readMotionTimelinePresentation({
  state = {}, node = null, target = {}, available = false, editable = false,
  timelineVisible = false, inspectorVisible = false,
  displayVersion = 0, frameVersion = 0,
} = {}) {
  const nativeState = state && typeof state === 'object' ? state : {};
  const descriptor = target && typeof target === 'object' ? target : {};
  const id = typeof descriptor.id === 'string' ? descriptor.id : '';
  const kind = TARGET_KINDS.includes(descriptor.kind) ? descriptor.kind : 'unsupported';
  const sourceTarget = {
    kind, id,
    title: typeof descriptor.title === 'string' && descriptor.title
      ? descriptor.title : 'Current selection',
    selectionCount: counter(descriptor.selectionCount),
    primaryOnly: descriptor.primaryOnly === true,
  };
  const isAvailable = available === true;
  const isEditable = isAvailable && editable === true;
  const canAuthor = isEditable && !!id.trim() && (kind === 'document' || kind === 'local');
  const durationMs = normalizeMotionDuration(nativeState.motionDurationMs);
  const currentTimeMs = normalizeMotionTime(nativeState.motionCurrentTimeMs, durationMs);
  const zoomPercent = normalizeMotionZoom(nativeState.motionZoomPercent);
  const tracks = ownValue(nativeState.motionKeyframes, id) || {};
  const values = ownValue(nativeState.motionValuesByNode, id) || {};
  const trackFor = (property) => {
    const track = ownValue(tracks, property);
    return Array.isArray(track) ? track : [];
  };
  const keyframeActive = (property) => trackFor(property).some((keyframe) => (
    Math.round(numberOr(keyframe?.time, -1)) === Math.round(currentTimeMs)
  ));
  const valueFor = (property) => {
    const sampled = motionTrackValueAtTime(trackFor(property), currentTimeMs);
    const stored = ownValue(values, property);
    return sampled !== null ? sampled
      : stored === undefined ? motionNodeBaseValue(node, property) : stored;
  };

  const numericFields = NUMERIC_FIELDS.map((field) => ({
    ...field,
    valueText: numericDisplay(valueFor(field.property)),
    keyframeLabel: `Add ${MOTION_PROPERTY_LABELS[field.property]} keyframe`,
    keyframeActive: keyframeActive(field.property),
    canSetValue: canAuthor,
    canAddKeyframe: canAuthor,
  }));
  const advancedFields = ADVANCED_FIELDS.map((field) => {
    const keyframeCount = trackFor(field.property).length;
    return {
      ...field, keyframeCount,
      stateText: keyframeCount ? `${keyframeCount} keyframe${keyframeCount === 1 ? '' : 's'}` : 'Ready',
      keyframeLabel: `Add ${MOTION_PROPERTY_LABELS[field.property]} keyframe`,
      keyframeActive: keyframeActive(field.property),
      canAddKeyframe: canAuthor,
    };
  });
  const projectedTracks = Object.entries(tracks)
    .filter(([, track]) => Array.isArray(track) && track.length)
    .map(([property, track], rowIndex) => ({
      property,
      label: ownValue(MOTION_PROPERTY_LABELS, property) || property,
      count: track.length,
      markers: track.flatMap((keyframe) => {
        const timeMs = Number(keyframe?.time);
        if (!Number.isFinite(timeMs)) return [];
        return [{
          timeMs, label: `${property} · ${Math.round(timeMs)} ms`, rowIndex,
          xRatio: Math.min(1, Math.max(0, timeMs / durationMs)),
        }];
      }),
    }));
  const ticks = motionTimelineTicks(durationMs).map((timeMs) => ({
    timeMs, label: String(timeMs), xRatio: timeMs / durationMs,
  }));

  return deepFreeze({
    visible: timelineVisible === true || inspectorVisible === true,
    timelineVisible: timelineVisible === true,
    inspectorVisible: inspectorVisible === true,
    available: isAvailable,
    editable: isEditable,
    target: sourceTarget,
    transport: {
      playing: !!nativeState.motionPlaying,
      currentTimeMs, currentTimeText: formatMotionTime(currentTimeMs),
      durationMs, durationText: String(durationMs), zoomPercent,
      loop: !!nativeState.motionLoop, autoKeyframe: !!nativeState.motionAutoKeyframe,
    },
    controls: {
      play: isAvailable, seek: isAvailable, duration: isAvailable,
      zoom: isAvailable, loop: isAvailable, auto: isAvailable,
      collapse: isAvailable, addAnimation: canAuthor,
    },
    numericFields, advancedFields, tracks: projectedTracks, ticks,
    progressRatio: currentTimeMs / durationMs, stageWidthPercent: zoomPercent,
    displayVersion: counter(displayVersion), frameVersion: counter(frameVersion),
  });
}

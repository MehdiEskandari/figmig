import { applyMotionClipboardPayload } from './copy-paste-as-utils.js';
import { cloneMotionValue, motionNodeId, normalizeMotionDuration, normalizeMotionTime } from './motion-timeline-domain.js';

/** Clipboard installation uses the same native grammar on private cloned
 * Motion slots; structural Paste to replace retains its existing batch owner. */
export function planMotionPasteAuthoring(state, node, nodeId, payload) {
  if (!state || !node || typeof nodeId !== 'string' || !nodeId || motionNodeId({}, node) !== nodeId
    || !payload || payload.type !== 'figma-viewer/animation' || !payload.tracks) return null;
  const copied = cloneMotionValue(payload);
  const working = { motionKeyframes: cloneMotionValue(state.motionKeyframes || {}),
    motionValuesByNode: cloneMotionValue(state.motionValuesByNode || {}),
    motionDurationMs: state.motionDurationMs, motionCurrentTimeMs: state.motionCurrentTimeMs };
  if (!working.motionKeyframes || typeof working.motionKeyframes !== 'object' || Array.isArray(working.motionKeyframes)
    || !working.motionValuesByNode || typeof working.motionValuesByNode !== 'object' || Array.isArray(working.motionValuesByNode)) return null;
  // Own this key even when an imported ID happens to name an inherited slot.
  for (const root of [working.motionKeyframes, working.motionValuesByNode]) {
    if (!Object.hasOwn(root, nodeId)) Object.defineProperty(root, nodeId,
      { value: {}, enumerable: true, writable: true, configurable: true });
  }
  if (!applyMotionClipboardPayload(working, nodeId, copied)) return null;
  const durationMs = normalizeMotionDuration(working.motionDurationMs);
  return { keyframes: working.motionKeyframes, valuesByNode: working.motionValuesByNode,
    durationMs, currentTimeMs: normalizeMotionTime(working.motionCurrentTimeMs, durationMs),
    metadata: { type: 'paste-animation', nodeId, properties: Object.keys(copied.tracks), label: 'Animation' },
    statusText: 'Animation pasted.' };
}

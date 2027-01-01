import {
  DEFAULT_DURATION_MS, MOTION_PROPERTY_LABELS, numberOr,
  motionFrameAtTime, normalizeMotionDuration,
  normalizeMotionTime, normalizeMotionZoom,
} from './motion-timeline-domain.js';
import { planMotionAuthoring } from './motion-authoring-plan.js';
import { planMotionPasteAuthoring } from './motion-paste-plan.js';
export * from './motion-timeline-domain.js';













export function createMotionTimelineController(options = {}) {
  const state = options.state || {};
  const root = options.root || null;
  const app = options.app || null;
  const windowRef = options.windowRef || globalThis.window;
  const getActiveNodeId = typeof options.getActiveNodeId === 'function' ? options.getActiveNodeId : () => String(state.selectedId || '');
  const getActiveNode = typeof options.getActiveNode === 'function' ? options.getActiveNode : () => null;
  const getNodeById = typeof options.getNodeById === 'function' ? options.getNodeById : () => null;
  const onInspectorChange = typeof options.onInspectorChange === 'function' ? options.onInspectorChange : () => {};
  const onPreviewFrame = typeof options.onPreviewFrame === 'function' ? options.onPreviewFrame : () => {};
  const onPreviewEnd = typeof options.onPreviewEnd === 'function' ? options.onPreviewEnd : () => {};
  const onStatus = typeof options.onStatus === 'function' ? options.onStatus : () => {};
  const onBeforeCommit = typeof options.onBeforeCommit === 'function' ? options.onBeforeCommit : null;
  const commitAuthoring = typeof options.commitAuthoring === 'function' ? options.commitAuthoring : null;
  const onCommit = typeof options.onCommit === 'function' ? options.onCommit : () => {};
  const onPresentation = typeof options.onPresentation === 'function' ? options.onPresentation : null;
  let frameId = 0;
  let playbackStartedAt = 0;
  let playbackStartTime = 0;
  let prototypeNodeId = '';
  let prototypeSavedTime = null;

  state.motionDurationMs = normalizeMotionDuration(state.motionDurationMs || DEFAULT_DURATION_MS);
  state.motionCurrentTimeMs = normalizeMotionTime(state.motionCurrentTimeMs, state.motionDurationMs);
  state.motionZoomPercent = normalizeMotionZoom(state.motionZoomPercent);
  state.motionLoop = Boolean(state.motionLoop);
  state.motionAutoKeyframe = Boolean(state.motionAutoKeyframe);
  state.motionPlaying = false;
  state.motionKeyframes = state.motionKeyframes && typeof state.motionKeyframes === 'object' ? state.motionKeyframes : {};
  state.motionValuesByNode = state.motionValuesByNode && typeof state.motionValuesByNode === 'object' ? state.motionValuesByNode : {};
  state.motionPrototypeTargetId = '';



  function activeNodeId() {
    return prototypeNodeId || String(getActiveNodeId() || '');
  }

  function activeNode() {
    return prototypeNodeId ? getNodeById(prototypeNodeId) : getActiveNode();
  }

  function previewEnabled() {
    return state.activeToolbarMode === 'motion' || !!prototypeNodeId;
  }

  function currentNodeTracks() {
    return state.motionKeyframes[activeNodeId()] || {};
  }

  function emitPreviewFrame() {
    if (!previewEnabled()) return null;
    const node = activeNode();
    if (!node) return null;
    const frame = motionFrameAtTime(state, node, state.motionCurrentTimeMs);
    onPreviewFrame(frame, node);
    return frame;
  }

  function render() {
    const active = state.activeToolbarMode === 'motion';
    if (root) root.hidden = !active;
    app?.classList?.toggle('motion-mode', active);
    if (active) {
      state.motionDurationMs = normalizeMotionDuration(state.motionDurationMs);
      state.motionCurrentTimeMs = normalizeMotionTime(state.motionCurrentTimeMs, state.motionDurationMs);
      state.motionZoomPercent = normalizeMotionZoom(state.motionZoomPercent);
    }
    onPresentation?.();
  }

  function stopPlayback({ reset = false } = {}) {
    if (frameId) windowRef.cancelAnimationFrame?.(frameId);
    frameId = 0;
    state.motionPlaying = false;
    if (reset) state.motionCurrentTimeMs = 0;
    render();
    if (reset) emitPreviewFrame();
  }

  function playbackFrame(now) {
    if (!state.motionPlaying || !previewEnabled()) return;
    const duration = normalizeMotionDuration(state.motionDurationMs);
    const elapsed = Math.max(0, now - playbackStartedAt);
    let next = playbackStartTime + elapsed;
    if (next >= duration) {
      if (state.motionLoop) {
        next %= duration;
        playbackStartedAt = now;
        playbackStartTime = next;
      } else {
        state.motionCurrentTimeMs = duration;
        emitPreviewFrame();
        stopPlayback();
        return;
      }
    }
    state.motionCurrentTimeMs = next;
    render();
    emitPreviewFrame();
    frameId = windowRef.requestAnimationFrame?.(playbackFrame) || 0;
  }

  function togglePlayback() {
    if (state.motionPlaying) {
      stopPlayback();
      return;
    }
    if (state.motionCurrentTimeMs >= state.motionDurationMs) state.motionCurrentTimeMs = 0;
    state.motionPlaying = true;
    playbackStartTime = state.motionCurrentTimeMs;
    playbackStartedAt = windowRef.performance?.now?.() || Date.now();
    render();
    emitPreviewFrame();
    frameId = windowRef.requestAnimationFrame?.(playbackFrame) || 0;
  }

  function setCurrentTime(value) {
    state.motionCurrentTimeMs = normalizeMotionTime(value, state.motionDurationMs);
    if (state.motionPlaying) {
      playbackStartTime = state.motionCurrentTimeMs;
      playbackStartedAt = windowRef.performance?.now?.() || Date.now();
    }
    render();
    emitPreviewFrame();
    onInspectorChange();
  }

  function setDuration(value) {
    state.motionDurationMs = normalizeMotionDuration(value);
    state.motionCurrentTimeMs = normalizeMotionTime(state.motionCurrentTimeMs, state.motionDurationMs);
    render();
    emitPreviewFrame();
  }

  function setZoom(value) {
    state.motionZoomPercent = normalizeMotionZoom(value);
    render();
  }

  function setLoop(value) { state.motionLoop = !!value;render(); }

  function setAutoKeyframe(value) { state.motionAutoKeyframe = !!value;render(); }

  function author(command, operation = null) {
    let planned = null, published = false;
    const createPlan = (source = null) => {
      const captured = source || { state, node: getActiveNode(), nodeId: String(getActiveNodeId() || '') };
      planned = command.type === 'paste-animation'
        ? planMotionPasteAuthoring(captured.state, captured.node, captured.nodeId, captured.copiedAnimation ?? command.payload)
        : planMotionAuthoring(captured.state, captured.node, captured.nodeId, command);
      return planned;
    };
    const publish = plan => {
      if (!plan || plan !== planned || published || state.motionKeyframes !== plan.keyframes
        || state.motionValuesByNode !== plan.valuesByNode || state.motionCurrentTimeMs !== plan.currentTimeMs
        || Object.hasOwn(plan, 'durationMs') && state.motionDurationMs !== plan.durationMs) return false;
      published = true;
      render();emitPreviewFrame();onInspectorChange();
      if (plan.statusText) onStatus(plan.statusText);
      return true;
    };
    let accepted;
    if (commitAuthoring) {
      accepted = commitAuthoring({ createPlan, publish, operation }) === true;
    } else {
      // Standalone/headless consumers retain authoring. An explicitly provided
      // legacy guard must acknowledge permission; undefined is also a denial.
      const plan = createPlan();
      if (!plan || onBeforeCommit && onBeforeCommit(plan.metadata) !== true) return false;
      state.motionKeyframes = plan.keyframes;state.motionValuesByNode = plan.valuesByNode;
      state.motionCurrentTimeMs = plan.currentTimeMs;
      if (Object.hasOwn(plan, 'durationMs')) state.motionDurationMs = plan.durationMs;
      accepted = publish(plan);
    }
    if (!accepted || !planned || !published) return false;
    // Persistence follows the native transaction's final acceptance point.
    onCommit(planned.metadata);
    return true;
  }

  function addKeyframes(properties, options = {}, operation = null) {
    return author({ type: 'keyframe', properties, values: options.values, label: options.label }, operation);
  }

  function addKeyframe(property, value, operation = null) {
    const hasExplicitValue = arguments.length > 1;
    return addKeyframes([property], {
      label: MOTION_PROPERTY_LABELS[property] || property,
      values: hasExplicitValue ? { [property]: value } : undefined,
    }, operation);
  }

  function applyAnimationStyle(styleId, operation = null) {
    return author({ type: 'animation-style', styleId }, operation);
  }

  function setMotionValue(property, value, operation = null) {
    return author({ type: 'value', property, value }, operation);
  }

  function pasteAnimation(payload, operation = null) {
    return author({ type: 'paste-animation', payload }, operation);
  }

  function setActive(active) {
    if (!active) {
      if (state.motionPlaying) stopPlayback();
      onPreviewEnd();
    }
    render();
    if (active) emitPreviewFrame();
  }

  function applyPrototypeAction(action = {}) {
    const timelineAction = String(action.animationTimelineAction || '').trim().toUpperCase();
    const targetId = String(action.animationTimelineDefId || '').trim();
    const target = targetId ? getNodeById(targetId) : null;
    if (
      !target
      || !['PLAY', 'PAUSE', 'TOGGLE_PLAY_PAUSE', 'SET_PLAYHEAD'].includes(timelineAction)
    ) {
      return false;
    }
    if (prototypeNodeId !== targetId) {
      if (prototypeNodeId) onPreviewEnd();
      if (prototypeSavedTime === null) prototypeSavedTime = state.motionCurrentTimeMs;
      prototypeNodeId = targetId;
      state.motionPrototypeTargetId = targetId;
    }
    if (timelineAction === 'SET_PLAYHEAD') {
      setCurrentTime(numberOr(action.animationSkipToTime, 0) * 1000);
      return true;
    }
    if (timelineAction === 'PAUSE') {
      stopPlayback();
      emitPreviewFrame();
      return true;
    }
    if (timelineAction === 'PLAY') {
      if (!state.motionPlaying) togglePlayback();
      else emitPreviewFrame();
      return true;
    }
    togglePlayback();
    return true;
  }

  function endPrototypePlayback({ restoreTime = true } = {}) {
    if (!prototypeNodeId && prototypeSavedTime === null) return false;
    if (frameId) windowRef.cancelAnimationFrame?.(frameId);
    frameId = 0;
    state.motionPlaying = false;
    prototypeNodeId = '';
    state.motionPrototypeTargetId = '';
    if (restoreTime && prototypeSavedTime !== null) {
      state.motionCurrentTimeMs = normalizeMotionTime(prototypeSavedTime, state.motionDurationMs);
    }
    prototypeSavedTime = null;
    onPreviewEnd();
    render();
    return true;
  }





  return Object.freeze({
    render,
    setActive,
    stopPlayback,
    togglePlayback,
    setCurrentTime,
    setDuration,
    setZoom,
    setLoop,
    setAutoKeyframe,
    addKeyframe,
    addKeyframes,
    applyAnimationStyle,
    setMotionValue,
    pasteAnimation,
    applyPrototypeAction,
    endPrototypePlayback,
    refreshPreview: emitPreviewFrame,
    snapshot: () => ({
      active: state.activeToolbarMode === 'motion',
      currentTimeMs: state.motionCurrentTimeMs,
      durationMs: state.motionDurationMs,
      zoomPercent: state.motionZoomPercent,
      playing: state.motionPlaying,
      loop: state.motionLoop,
      autoKeyframe: state.motionAutoKeyframe,
      tracks: currentNodeTracks(),
      prototypeTargetId: prototypeNodeId,
      frame: previewEnabled()
        ? motionFrameAtTime(state, activeNode(), state.motionCurrentTimeMs)
        : null,
    }),
  });
}

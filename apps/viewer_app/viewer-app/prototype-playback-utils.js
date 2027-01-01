import {
  documentRecordsEquivalent,
} from '../core/document-records.js';

const FRAME_TYPES = new Set(['FRAME', 'SECTION', 'SYMBOL', 'COMPONENT']);
const OVERLAY_POSITION_TYPES = new Set([
  'CENTER',
  'TOP_LEFT',
  'TOP_CENTER',
  'TOP_RIGHT',
  'BOTTOM_LEFT',
  'BOTTOM_CENTER',
  'BOTTOM_RIGHT',
  'MANUAL',
]);

export function normalizePrototypeEventType(value) {
  return String(value || '').trim().toUpperCase();
}

export function prototypePointerDownTriggersInteraction(event = {}) {
  const button = Number(event?.button);
  return event?.isPrimary !== false
    && (!Number.isFinite(button) || button === 0);
}

export function prototypePointerUpTriggersInteraction(event = {}) {
  return prototypePointerDownTriggersInteraction(event);
}

export function prototypePointerGestureUsesDrag({
  moved = false,
  overflowScrollActive = false,
  dragSource = null,
} = {}) {
  return overflowScrollActive === true || (moved === true && !!dragSource);
}

export function prototypePointerCancelOwnsInteraction(event = {}, pointerStart = null) {
  if (!pointerStart || event?.isPrimary === false) {
    return false;
  }
  const activePointerId = Number(pointerStart.pointerId);
  const cancelledPointerId = Number(event?.pointerId);
  return !Number.isFinite(activePointerId)
    || !Number.isFinite(cancelledPointerId)
    || activePointerId === cancelledPointerId;
}

export function formatPrototypeMediaTimestamp(value) {
  const totalHundredths = Math.max(Math.round((Number(value) || 0) * 100), 0);
  const minutes = Math.floor(totalHundredths / 6000);
  const seconds = Math.floor((totalHundredths % 6000) / 100);
  const hundredths = totalHundredths % 100;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function parsePrototypeMediaTimestamp(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(value, 0);
  }
  const match = String(value || '').trim().match(/^(\d+):([0-5]\d)(?:[.:](\d{1,2}))?$/);
  if (!match) {
    return Math.max(Number(fallback) || 0, 0);
  }
  const hundredths = Number(String(match[3] || '').padEnd(2, '0')) || 0;
  return (Number(match[1]) * 60) + Number(match[2]) + (hundredths / 100);
}

export function prototypeMediaInteractionsCrossed(node, previousTime, currentTime) {
  const previous = Math.max(Number(previousTime) || 0, 0);
  const current = Math.max(Number(currentTime) || 0, 0);
  if (current < previous) {
    return [];
  }
  return prototypeInteractionsForEvent(node, 'ON_MEDIA_HIT').filter((interaction) => {
    const hitTime = Math.max(Number(interaction?.event?.mediaHitTime) || 0, 0);
    return hitTime > previous && hitTime <= current;
  });
}

export function prototypeMediaInteractionsBeyondDuration(node, duration) {
  const mediaDuration = Number(duration);
  if (!Number.isFinite(mediaDuration) || mediaDuration < 0) {
    return [];
  }
  return prototypeInteractionsForEvent(node, 'ON_MEDIA_HIT').filter((interaction) => {
    const hitTime = Math.max(Number(interaction?.event?.mediaHitTime) || 0, 0);
    return hitTime > mediaDuration;
  });
}

export function prototypeVideoStateMatchKey({
  node,
  frameId,
  videoRef,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const rootId = String(frameId || '');
  const assetRef = String(videoRef || '');
  if (!node?.id || !rootId || !assetRef || String(node.id) === rootId) {
    return '';
  }
  const path = [];
  let cursor = node;
  const seen = new Set();
  while (cursor?.id && String(cursor.id) !== rootId && !seen.has(String(cursor.id))) {
    const cursorId = String(cursor.id);
    seen.add(cursorId);
    const parentId = String(cursor.parentId || '');
    const parent = parentId ? getNodeById(parentId) : null;
    if (!parent) {
      return '';
    }
    const layerName = String(cursor.name || '');
    const sameNameSiblings = (getChildrenById(parentId) || [])
      .map((siblingId) => getNodeById(String(siblingId)))
      .filter((sibling) => sibling && String(sibling.name || '') === layerName);
    const duplicateIndex = Math.max(
      sameNameSiblings.findIndex((sibling) => String(sibling.id) === cursorId),
      0,
    );
    path.unshift([layerName, duplicateIndex]);
    cursor = parent;
  }
  if (String(cursor?.id || '') !== rootId || !path.length) {
    return '';
  }
  return JSON.stringify([assetRef, path]);
}

export function prototypeVideoHandoffTime(handoff, startTime = 0, duration = NaN) {
  const authoredStart = Math.max(Number(startTime) || 0, 0);
  const sharedTime = Number(handoff?.currentTime);
  const requested = Number.isFinite(sharedTime) ? Math.max(sharedTime, 0) : authoredStart;
  const mediaDuration = Number(duration);
  return Number.isFinite(mediaDuration) && mediaDuration >= 0
    ? Math.min(requested, mediaDuration)
    : requested;
}

export function prototypeVideoRuntimePlaybackState(runtime, playback = {}) {
  const sharedRuntime = runtime && typeof runtime === 'object'
    ? runtime
    : null;
  return {
    paused: sharedRuntime
      ? sharedRuntime.paused !== false
      : playback?.autoplay !== true,
    muted: sharedRuntime
      ? sharedRuntime.muted === true
      : playback?.muted === true,
    playbackRate: Math.max(
      Number(sharedRuntime?.playbackRate)
      || Number(playback?.playbackRate)
      || 1,
      0.01,
    ),
  };
}

export function prototypeVideoRuntimeForDestination({
  handoff = null,
  retainedRuntime = null,
  playback = {},
} = {}) {
  if (!handoff) {
    return retainedRuntime;
  }
  // Frame navigation applies the destination video's authored playback
  // settings. An interactive-component Change-to is different: once its
  // destination has not explicitly opted into autoplay, the matching video
  // continues the component-owned runtime so timed variants can animate one
  // uninterrupted media run. A destination with autoplay still starts even
  // when the source variant was paused.
  return handoff.preservePlaybackState === true && playback?.autoplay !== true
    ? handoff
    : null;
}

export function prototypeVideoShouldRetryMutedPlayback(error, {
  shouldPlay = false,
  muted = false,
} = {}) {
  return shouldPlay === true
    && muted !== true
    && String(error?.name || '') === 'NotAllowedError';
}

export function prototypeScrollOffsetAfterDelta({
  direction = 'NONE',
  current = { x: 0, y: 0 },
  deltaX = 0,
  deltaY = 0,
  minX = 0,
  minY = 0,
} = {}) {
  const normalizedDirection = String(direction || 'NONE').trim().toUpperCase();
  const currentX = Number(current?.x) || 0;
  const currentY = Number(current?.y) || 0;
  let requestedDeltaX = Number(deltaX) || 0;
  let requestedDeltaY = Number(deltaY) || 0;
  if (normalizedDirection === 'HORIZONTAL' && Math.abs(requestedDeltaX) < 0.01) {
    requestedDeltaX = requestedDeltaY;
  }
  const clampOffset = (value, minimum) => Math.min(
    Math.max(value, Math.min(Number(minimum) || 0, 0)),
    0,
  );
  return {
    x: normalizedDirection === 'HORIZONTAL' || normalizedDirection === 'BOTH'
      ? clampOffset(currentX - requestedDeltaX, minX)
      : currentX,
    y: normalizedDirection === 'VERTICAL' || normalizedDirection === 'BOTH'
      ? clampOffset(currentY - requestedDeltaY, minY)
      : currentY,
  };
}

export function prototypeSmoothScrollStep({
  current = { x: 0, y: 0 },
  target = { x: 0, y: 0 },
  elapsedMs = 16.667,
  timeConstantMs = 48,
  snapDistance = 0.1,
} = {}) {
  const currentX = Number(current?.x) || 0;
  const currentY = Number(current?.y) || 0;
  const targetX = Number(target?.x) || 0;
  const targetY = Number(target?.y) || 0;
  const elapsed = Math.min(Math.max(Number(elapsedMs) || 0, 0), 250);
  const timeConstant = Math.max(Number(timeConstantMs) || 0, 1);
  const alpha = 1 - Math.exp(-elapsed / timeConstant);
  const x = currentX + ((targetX - currentX) * alpha);
  const y = currentY + ((targetY - currentY) * alpha);
  const threshold = Math.max(Number(snapDistance) || 0, 0.01);
  const done = Math.max(Math.abs(targetX - x), Math.abs(targetY - y)) <= threshold;
  return {
    x: done ? targetX : x,
    y: done ? targetY : y,
    done,
  };
}

export function prototypeVideoStateHandoffAllowed(action = {}) {
  return !!(
    action?.resetVideoPosition !== true
    && (
      action?.shareMatchingVideoState === true
      || String(action?.transitionType || '').trim().toUpperCase() === 'SMART_ANIMATE'
    )
  );
}

export function prototypeOverflowScrollGestureDelta({
  pointerType = '',
  direction = 'NONE',
  startClientX = 0,
  startClientY = 0,
  previousClientX = startClientX,
  previousClientY = startClientY,
  clientX = previousClientX,
  clientY = previousClientY,
  active = false,
  threshold = 4,
} = {}) {
  if (String(pointerType || '').trim().toLowerCase() !== 'touch') {
    return null;
  }
  const normalizedDirection = String(direction || 'NONE').trim().toUpperCase();
  if (!['HORIZONTAL', 'VERTICAL', 'BOTH'].includes(normalizedDirection)) {
    return null;
  }
  const startX = Number(startClientX) || 0;
  const startY = Number(startClientY) || 0;
  const nextX = Number(clientX) || 0;
  const nextY = Number(clientY) || 0;
  const totalX = nextX - startX;
  const totalY = nextY - startY;
  if (!active) {
    if (Math.hypot(totalX, totalY) <= Math.max(Number(threshold) || 0, 0)) {
      return null;
    }
    if (
      normalizedDirection === 'HORIZONTAL'
      && Math.abs(totalX) <= Math.abs(totalY)
    ) {
      return null;
    }
    if (
      normalizedDirection === 'VERTICAL'
      && Math.abs(totalY) <= Math.abs(totalX)
    ) {
      return null;
    }
  }
  return {
    deltaX: (Number(previousClientX) || 0) - nextX,
    deltaY: (Number(previousClientY) || 0) - nextY,
    clientX: nextX,
    clientY: nextY,
  };
}

export function prototypeScrollRangeFromRects(containerRect, contentRects = []) {
  if (!containerRect) {
    return { minX: 0, minY: 0 };
  }
  const containerX = Number(containerRect.x) || 0;
  const containerY = Number(containerRect.y) || 0;
  const containerWidth = Math.max(
    Number(containerRect.width ?? containerRect.w) || 0,
    0,
  );
  const containerHeight = Math.max(
    Number(containerRect.height ?? containerRect.h) || 0,
    0,
  );
  let contentRight = containerX + containerWidth;
  let contentBottom = containerY + containerHeight;
  for (const rect of contentRects || []) {
    if (!rect) continue;
    const rectX = Number(rect.x) || 0;
    const rectY = Number(rect.y) || 0;
    const rectWidth = Math.max(Number(rect.width ?? rect.w) || 0, 0);
    const rectHeight = Math.max(Number(rect.height ?? rect.h) || 0, 0);
    contentRight = Math.max(contentRight, rectX + rectWidth);
    contentBottom = Math.max(contentBottom, rectY + rectHeight);
  }
  return {
    minX: Math.min((containerX + containerWidth) - contentRight, 0),
    minY: Math.min((containerY + containerHeight) - contentBottom, 0),
  };
}

export function prototypePagedVariantDestinationId({
  currentId = '',
  variants = [],
  deltaX = 0,
  deltaY = 0,
  pageSize = 0,
} = {}) {
  const verticalDelta = Number(deltaY) || 0;
  const horizontalDelta = Number(deltaX) || 0;
  const step = Math.max(Number(pageSize) || 0, 0);
  if (
    !currentId
    || !step
    || Math.abs(verticalDelta) <= Math.max(Math.abs(horizontalDelta), 4)
  ) {
    return '';
  }
  const candidates = (Array.isArray(variants) ? variants : [])
    .map((variant) => ({
      id: String(variant?.id || ''),
      offset: Number(variant?.offset),
    }))
    .filter((variant) => variant.id && Number.isFinite(variant.offset));
  const current = candidates.find((variant) => variant.id === String(currentId));
  if (!current) {
    return '';
  }
  const requestedOffset = current.offset + (verticalDelta < 0 ? -step : step);
  const destination = candidates
    .filter((variant) => variant.id !== current.id)
    .map((variant) => ({
      ...variant,
      distance: Math.abs(variant.offset - requestedOffset),
    }))
    .sort((left, right) => left.distance - right.distance)[0] || null;
  return destination && destination.distance <= Math.max(step * 0.08, 2)
    ? destination.id
    : '';
}

export function prototypeSwappedVariantTransform({
  target = null,
  source = null,
  destination = null,
} = {}) {
  const sourceWidth = Math.max(Number(source?.width) || 0, 0);
  const sourceHeight = Math.max(Number(source?.height) || 0, 0);
  const destinationWidth = Math.max(Number(destination?.width) || 0, 0);
  const destinationHeight = Math.max(Number(destination?.height) || 0, 0);
  const targetWidth = Math.max(Number(target?.width) || 0, 0);
  const targetHeight = Math.max(Number(target?.height) || 0, 0);
  if (
    !sourceWidth
    || !sourceHeight
    || !destinationWidth
    || !destinationHeight
    || !targetWidth
    || !targetHeight
  ) {
    return null;
  }
  const scaleX = targetWidth / sourceWidth;
  const scaleY = targetHeight / sourceHeight;
  const width = destinationWidth * scaleX;
  const height = destinationHeight * scaleY;
  const x = (Number(target?.x) || 0) + ((targetWidth - width) / 2);
  const y = (Number(target?.y) || 0) + ((targetHeight - height) / 2);
  return {
    scaleX,
    scaleY,
    offsetX: x - ((Number(destination?.x) || 0) * scaleX),
    offsetY: y - ((Number(destination?.y) || 0) * scaleY),
    x,
    y,
    width,
    height,
  };
}

export function normalizePrototypeScrollPosition(value) {
  const normalized = String(value || 'SCROLLS').trim().toUpperCase();
  if (normalized === 'STICKY') {
    return 'STICKY_SCROLLS';
  }
  return [
    'SCROLLS',
    'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME',
    'STICKY_SCROLLS',
  ].includes(normalized)
    ? normalized
    : 'SCROLLS';
}

function prototypeRectMetrics(rect) {
  if (!rect) {
    return null;
  }
  const x = Number(rect.x) || 0;
  const y = Number(rect.y) || 0;
  const width = Math.max(Number(rect.width ?? rect.w) || 0, 0);
  const height = Math.max(Number(rect.height ?? rect.h) || 0, 0);
  return {
    x,
    y,
    width,
    height,
    right: x + width,
    bottom: y + height,
  };
}

/**
 * Resolve the translation owned by one scrolling ancestor.
 *
 * Figma's Fixed contract cancels the nearest scrolling ancestor's movement.
 * Sticky keeps horizontal movement, follows vertical movement until the
 * owner's top reaches the scrolling frame's top, and then remains there until
 * the bottom of a nested direct parent pushes it out.
 */
export function prototypeScrollPositionTranslation({
  behavior = 'SCROLLS',
  direction = 'NONE',
  scrollOffset = { x: 0, y: 0 },
  ownerRect = null,
  containerRect = null,
  directParentRect = null,
} = {}) {
  const normalizedBehavior = normalizePrototypeScrollPosition(behavior);
  const normalizedDirection = String(direction || 'NONE').trim().toUpperCase();
  const offsetX = Number(scrollOffset?.x) || 0;
  const offsetY = Number(scrollOffset?.y) || 0;
  if (normalizedBehavior === 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME') {
    return { x: 0, y: 0 };
  }
  if (
    normalizedBehavior !== 'STICKY_SCROLLS'
    || !['VERTICAL', 'BOTH'].includes(normalizedDirection)
  ) {
    return { x: offsetX, y: offsetY };
  }

  const owner = prototypeRectMetrics(ownerRect);
  const container = prototypeRectMetrics(containerRect);
  if (!owner || !container) {
    return { x: offsetX, y: offsetY };
  }

  // Scroll normally until the authored top would cross the viewport edge.
  let stickyY = Math.max(offsetY, container.y - owner.y);
  const directParent = prototypeRectMetrics(directParentRect);
  if (directParent) {
    // A sticky object nested inside another layer cannot escape that direct
    // parent's moving bottom edge. Once the parent leaves the viewport, the
    // sticky branch leaves with it.
    stickyY = Math.min(
      stickyY,
      (directParent.bottom + offsetY) - owner.height - owner.y,
    );
  }
  return { x: offsetX, y: stickyY };
}

export function prototypeMediaPaintStack(nodes = [], hasVideo = () => false, compareNodes = null) {
  const entries = [];
  let mediaLayer = 0;
  let overlayNodes = [];
  const flushOverlay = () => {
    if (!overlayNodes.length || mediaLayer < 1) return;
    entries.push({
      kind: 'overlay',
      layer: mediaLayer,
      nodes: overlayNodes,
    });
    overlayNodes = [];
  };
  const orderedNodes = Array.isArray(nodes) ? nodes.slice() : [];
  if (typeof compareNodes === 'function') {
    orderedNodes.sort(compareNodes);
  }
  for (const node of orderedNodes) {
    if (hasVideo(node)) {
      flushOverlay();
      mediaLayer += 1;
      entries.push({
        kind: 'media',
        layer: mediaLayer,
        node,
      });
    } else if (mediaLayer > 0) {
      overlayNodes.push(node);
    }
  }
  flushOverlay();
  return entries;
}

export function prototypeTopVisibleVideoPaint(paints = []) {
  const visiblePaints = Array.isArray(paints)
    ? paints.filter((paint) => paint?.visible !== false)
    : [];
  // Figma stores fills in document paint order (bottom first). Prototype
  // playback owns one HTMLMediaElement per node, so it must bind the last
  // visible video paint—the same topmost fill Figma presents.
  return [...visiblePaints].reverse().find((paint) => (
    String(paint?.type || '').toUpperCase() === 'VIDEO'
  )) || null;
}

export function applyPrototypeMediaAction(media, action, retainedRuntime = null) {
  if (!media || !action) {
    return false;
  }
  const mediaAction = String(action.mediaAction || '').trim().toUpperCase();
  const retainedDuration = Number(retainedRuntime?.duration);
  const mediaDuration = Number(media.duration);
  const duration = Number.isFinite(mediaDuration) && mediaDuration >= 0
    ? mediaDuration
    : retainedDuration;
  const retainedCurrentTime = Number(retainedRuntime?.currentTime);
  const syncRetainedPlayhead = () => {
    if (!Number.isFinite(retainedCurrentTime)) {
      return true;
    }
    const targetTime = Number.isFinite(duration) && duration >= 0
      ? Math.min(Math.max(retainedCurrentTime, 0), duration)
      : Math.max(retainedCurrentTime, 0);
    if (Math.abs((Number(media.currentTime) || 0) - targetTime) <= 0.001) {
      return true;
    }
    try {
      media.currentTime = targetTime;
      return true;
    } catch {
      return false;
    }
  };
  const play = () => {
    try {
      const currentTime = Number.isFinite(Number(retainedRuntime?.currentTime))
        ? Math.max(Number(retainedRuntime.currentTime), 0)
        : Math.max(Number(media.currentTime) || 0, 0);
      const reachedEnd = retainedRuntime?.ended === true || media.ended === true || (
        Number.isFinite(duration)
        && duration > 0
        && currentTime >= duration - 0.001
      );
      if (reachedEnd) {
        const trimmedStart = Math.max(
          (Number(media.dataset?.prototypeVideoStartMs) || 0) / 1000,
          0,
        );
        media.currentTime = Number.isFinite(duration)
          ? Math.min(trimmedStart, duration)
          : trimmedStart;
      } else if (!syncRetainedPlayhead()) {
        return false;
      }
      const pending = media.play?.();
      pending?.catch?.(() => {});
      return true;
    } catch {
      return false;
    }
  };
  if (mediaAction === 'PLAY') return play();
  if (mediaAction === 'PAUSE') {
    if (!syncRetainedPlayhead()) return false;
    media.pause?.();
    return true;
  }
  if (mediaAction === 'TOGGLE_PLAY_PAUSE') {
    const paused = typeof retainedRuntime?.paused === 'boolean'
      ? retainedRuntime.paused
      : media.paused;
    if (paused) return play();
    if (!syncRetainedPlayhead()) return false;
    media.pause?.();
    return true;
  }
  if (mediaAction === 'MUTE') {
    if (!syncRetainedPlayhead()) return false;
    media.muted = true;
    return true;
  }
  if (mediaAction === 'UNMUTE') {
    if (!syncRetainedPlayhead()) return false;
    media.muted = false;
    return true;
  }
  if (mediaAction === 'TOGGLE_MUTE_UNMUTE') {
    const muted = typeof retainedRuntime?.muted === 'boolean'
      ? retainedRuntime.muted
      : media.muted;
    if (!syncRetainedPlayhead()) return false;
    media.muted = !muted;
    return true;
  }
  if (mediaAction === 'SET_PLAYBACK_RATE') {
    const rate = Number(action.mediaPlaybackRate);
    if (!Number.isFinite(rate) || rate <= 0) return false;
    if (!syncRetainedPlayhead()) return false;
    media.playbackRate = rate;
    return true;
  }
  if (!['SKIP_TO', 'SKIP_FORWARD', 'SKIP_BACKWARD'].includes(mediaAction)) {
    return false;
  }
  const currentTime = Number.isFinite(Number(retainedRuntime?.currentTime))
    ? Math.max(Number(retainedRuntime.currentTime), 0)
    : Math.max(Number(media.currentTime) || 0, 0);
  const requested = mediaAction === 'SKIP_TO'
    ? Math.max(Number(action.mediaSkipToTime) || 0, 0)
    : currentTime + (
      Math.max(Number(action.mediaSkipByAmount) || 0, 0)
      * (mediaAction === 'SKIP_BACKWARD' ? -1 : 1)
    );
  media.currentTime = Number.isFinite(duration) && duration >= 0
    ? Math.min(Math.max(requested, 0), duration)
    : Math.max(requested, 0);
  return true;
}

const PROTOTYPE_KEY_MODIFIERS = [
  { codes: [16], option: 'shiftKey' },
  { codes: [17], option: 'ctrlKey' },
  { codes: [18], option: 'altKey' },
  { codes: [91, 92, 93, 224], option: 'metaKey' },
];

function prototypeKeyCodeIsModifier(keyCode) {
  return PROTOTYPE_KEY_MODIFIERS.some(({ codes }) => codes.includes(keyCode));
}

export function prototypeKeyboardTriggerMatches(event, options = {}) {
  const expectedDevice = String(
    event?.keyTrigger?.triggerDevice || 'KEYBOARD',
  ).trim().toUpperCase();
  const inputDevice = String(
    options.triggerDevice || 'KEYBOARD',
  ).trim().toUpperCase();
  if (expectedDevice !== inputDevice) {
    return false;
  }
  const keyCodes = Array.isArray(event?.keyTrigger?.keyCodes)
    ? event.keyTrigger.keyCodes
      .map(Number)
      .filter((value) => Number.isInteger(value) && value > 0)
    : [];
  const keyCode = Number(options.keyCode);
  if (!keyCodes.length || !Number.isFinite(keyCode)) {
    return true;
  }
  if (options.repeat === true) {
    return false;
  }
  for (const { codes, option } of PROTOTYPE_KEY_MODIFIERS) {
    const expectsModifier = codes.some((code) => keyCodes.includes(code));
    const hasModifier = options[option] === true || codes.includes(keyCode);
    if (expectsModifier !== hasModifier) {
      return false;
    }
  }
  const primaryCodes = keyCodes.filter((code) => !prototypeKeyCodeIsModifier(code));
  return primaryCodes.length
    ? primaryCodes.includes(keyCode)
    : keyCodes.includes(keyCode);
}

export function prototypeInteractionsForEvent(node, eventType, options = {}) {
  const expectedType = normalizePrototypeEventType(eventType);
  return (Array.isArray(node?.prototypeInteractions) ? node.prototypeInteractions : [])
    .filter((interaction) => {
      const event = interaction?.event || {};
      if (normalizePrototypeEventType(event.interactionType) !== expectedType) {
        return false;
      }
      return expectedType !== 'ON_KEY_DOWN'
        || prototypeKeyboardTriggerMatches(event, options);
    });
}

export function prototypeTemporaryTriggerReleaseEvent(
  node,
  activeTriggerType,
  getNodeById = () => null,
) {
  const triggerType = normalizePrototypeEventType(activeTriggerType);
  if (
    triggerType === 'ON_PRESS'
    && prototypeInteractionsForEvent(node, triggerType).length
  ) {
    for (const interaction of prototypeInteractionsForEvent(node, triggerType)) {
      for (const action of interaction.actions || []) {
        if (String(action?.navigationType || '').toUpperCase() !== 'SWAP_STATE') {
          continue;
        }
        const destination = getNodeById(String(action?.destinationId || '')) || null;
        if (prototypeInteractionsForEvent(destination, 'MOUSE_UP').length) {
          // Some component libraries model the pressed state as a Change-to
          // variant whose authored Mouse-up completes the interaction.
          return 'MOUSE_UP';
        }
      }
    }
    // Older temporary component states use a NONE interaction on the
    // destination variant for their automatic return.
    return 'NONE';
  }
  return '';
}

export function prototypeInteractionOwnerId(node) {
  return String(
    node?.prototypePlaybackInstanceId
    || node?.originInstanceId
    || (String(node?.type || '').toUpperCase() === 'INSTANCE' ? node?.id : '')
    || node?.id
    || '',
  );
}

export function prototypeInteractionOwnerHitNode(
  nodes,
  point,
  ownerId,
  displayRectForNode = (node) => node,
) {
  const expectedOwnerId = String(ownerId || '');
  const worldX = Number(point?.worldX);
  const worldY = Number(point?.worldY);
  if (
    !expectedOwnerId
    || !Number.isFinite(worldX)
    || !Number.isFinite(worldY)
  ) {
    return null;
  }
  return (Array.isArray(nodes) ? nodes : []).slice().reverse().find((node) => {
    if (prototypeInteractionOwnerId(node) !== expectedOwnerId) {
      return false;
    }
    const rect = displayRectForNode(node);
    const x = Number(rect?.x);
    const y = Number(rect?.y);
    const width = Number(rect?.width ?? rect?.w);
    const height = Number(rect?.height ?? rect?.h);
    return Number.isFinite(x) && Number.isFinite(y) && width > 0 && height > 0
      && worldX >= x && worldX <= x + width
      && worldY >= y && worldY <= y + height;
  }) || null;
}

export function prototypeImplicitHoverReturnAction({
  sourceNode,
  swappedDestinationId,
  baselineDestinationId,
} = {}) {
  const currentDestinationId = String(swappedDestinationId || '');
  const returnDestinationId = String(baselineDestinationId || '');
  if (
    !currentDestinationId
    || !returnDestinationId
    || currentDestinationId === returnDestinationId
  ) {
    return null;
  }
  for (const interaction of prototypeInteractionsForEvent(sourceNode, 'ON_HOVER')) {
    for (const action of interaction.actions || []) {
      if (
        String(action?.navigationType || '').toUpperCase() === 'SWAP_STATE'
        && String(action?.destinationId || '') === currentDestinationId
      ) {
        return {
          ...action,
          destinationId: returnDestinationId,
          connectionType: action.connectionType || 'INTERNAL_NODE',
        };
      }
    }
  }
  return null;
}

export function prototypeImplicitPressReturnAction({
  sourceNode,
  swappedDestinationId,
  baselineDestinationId,
} = {}) {
  const currentDestinationId = String(swappedDestinationId || '');
  const returnDestinationId = String(baselineDestinationId || '');
  if (
    !currentDestinationId
    || !returnDestinationId
    || currentDestinationId === returnDestinationId
  ) {
    return null;
  }
  for (const interaction of prototypeInteractionsForEvent(sourceNode, 'ON_PRESS')) {
    for (const action of interaction.actions || []) {
      if (
        String(action?.navigationType || '').toUpperCase() === 'SWAP_STATE'
        && String(action?.destinationId || '') === currentDestinationId
      ) {
        return {
          ...action,
          destinationId: returnDestinationId,
          connectionType: action.connectionType || 'INTERNAL_NODE',
        };
      }
    }
  }
  return null;
}

export function mergePrototypeInteractions(primaryInteractions, fallbackInteractions) {
  const merged = [];
  const seenIds = new Set();
  for (const interaction of [
    ...(Array.isArray(primaryInteractions) ? primaryInteractions : []),
    ...(Array.isArray(fallbackInteractions) ? fallbackInteractions : []),
  ]) {
    if (!interaction || typeof interaction !== 'object') continue;
    const interactionId = String(interaction.id || '');
    if (interactionId && seenIds.has(interactionId)) continue;
    if (interactionId) seenIds.add(interactionId);
    merged.push(interaction);
  }
  return merged;
}

export function resolvePrototypeInstanceInteractions(
  node,
  getNodeById = () => null,
  getInitialNodeById = () => null,
) {
  const interactions = Array.isArray(node?.prototypeInteractions)
    ? node.prototypeInteractions
    : [];
  if (
    String(node?.type || '').toUpperCase() !== 'INSTANCE'
    || !node?.symbolId
  ) {
    return [...interactions];
  }
  const source = getNodeById(String(node.symbolId)) || null;
  if (!source) {
    return [...interactions];
  }
  const sourceInteractions = Array.isArray(source.prototypeInteractions)
    ? source.prototypeInteractions
    : [];
  const sourceById = new Map(
    sourceInteractions
      .filter((interaction) => interaction?.id)
      .map((interaction) => [String(interaction.id), interaction]),
  );
  const initialSource = getInitialNodeById(String(node.symbolId)) || null;
  const initialSourceById = new Map(
    (Array.isArray(initialSource?.prototypeInteractions)
      ? initialSource.prototypeInteractions
      : [])
      .filter((interaction) => interaction?.id)
      .map((interaction) => [String(interaction.id), interaction]),
  );
  const resolved = [];
  const seenIds = new Set();
  for (const interaction of interactions) {
    if (!interaction || typeof interaction !== 'object') continue;
    const interactionId = String(interaction.id || '');
    if (!interactionId) {
      resolved.push(interaction);
      continue;
    }
    const sourceInteraction = sourceById.get(interactionId) || null;
    const initialSourceInteraction = initialSourceById.get(interactionId) || null;
    if (sourceInteraction) {
      const inheritedCopy = initialSourceInteraction
        ? documentRecordsEquivalent(interaction, initialSourceInteraction)
        : documentRecordsEquivalent(interaction, sourceInteraction);
      resolved.push(inheritedCopy ? sourceInteraction : interaction);
      seenIds.add(interactionId);
      continue;
    }
    if (
      initialSourceInteraction
      && documentRecordsEquivalent(interaction, initialSourceInteraction)
    ) {
      // The main component removed an interaction that this instance had only
      // inherited. Do not revive the stale decoded copy after history,
      // realtime, or persisted-scene recovery.
      seenIds.add(interactionId);
      continue;
    }
    resolved.push(interaction);
    seenIds.add(interactionId);
  }
  for (const interaction of sourceInteractions) {
    const interactionId = String(interaction?.id || '');
    if (interactionId && seenIds.has(interactionId)) continue;
    if (interactionId) seenIds.add(interactionId);
    if (interaction && typeof interaction === 'object') {
      resolved.push(interaction);
    }
  }
  return resolved;
}

export function partitionPrototypeInstanceInteractions(
  node,
  getNodeById = () => null,
  getInitialNodeById = () => null,
) {
  const interactions = resolvePrototypeInstanceInteractions(
    node,
    getNodeById,
    getInitialNodeById,
  );
  if (
    String(node?.type || '').toUpperCase() !== 'INSTANCE'
    || !node?.symbolId
  ) {
    return { own: [...interactions].reverse(), inherited: [] };
  }
  const source = getNodeById(String(node.symbolId)) || null;
  const inheritedIds = new Set(
    (Array.isArray(source?.prototypeInteractions)
      ? source.prototypeInteractions
      : [])
      .map((interaction) => String(interaction?.id || ''))
      .filter(Boolean),
  );
  if (!inheritedIds.size) {
    return { own: interactions, inherited: [] };
  }
  return {
    own: interactions.filter((interaction) => (
      !inheritedIds.has(String(interaction?.id || ''))
    )).reverse(),
    inherited: interactions.filter((interaction) => (
      inheritedIds.has(String(interaction?.id || ''))
    )).reverse(),
  };
}

const PROTOTYPE_KEY_CODE_LABELS = new Map([
  [8, 'Backspace'],
  [9, 'Tab'],
  [13, 'Enter'],
  [16, 'Shift'],
  [17, 'Control'],
  [18, 'Alt'],
  [27, 'Escape'],
  [32, 'Space'],
  [37, 'Left arrow'],
  [38, 'Up arrow'],
  [39, 'Right arrow'],
  [40, 'Down arrow'],
  [46, 'Delete'],
]);

export function prototypeKeyboardTriggerValueLabel(event) {
  const codes = Array.isArray(event?.keyTrigger?.keyCodes)
    ? event.keyTrigger.keyCodes
    : [];
  const labels = codes
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .map((value) => {
      if (PROTOTYPE_KEY_CODE_LABELS.has(value)) {
        return PROTOTYPE_KEY_CODE_LABELS.get(value);
      }
      if (value >= 48 && value <= 57) {
        return String.fromCharCode(value);
      }
      if (value >= 65 && value <= 90) {
        return String.fromCharCode(value);
      }
      return `Code ${value}`;
    });
  return labels.length ? labels.join(' + ') : 'Key/gamepad';
}

export function prototypeKeyboardTriggerLabel(event) {
  const valueLabel = prototypeKeyboardTriggerValueLabel(event);
  return valueLabel === 'Key/gamepad' ? valueLabel : `Key (${valueLabel})`;
}

export function prototypeSwapInstanceId({
  sourceNode,
  destination,
  getNodeById = () => null,
} = {}) {
  const candidates = [];
  const addCandidate = (id, symbolId = '') => {
    const normalizedId = String(id || '');
    if (!normalizedId || candidates.some((candidate) => candidate.id === normalizedId)) return;
    const instance = getNodeById(normalizedId) || null;
    candidates.push({
      id: normalizedId,
      symbolId: String(symbolId || instance?.symbolId || ''),
    });
  };
  addCandidate(
    sourceNode?.prototypePlaybackInstanceId,
    sourceNode?.prototypePlaybackInstanceSymbolId,
  );
  addCandidate(sourceNode?.originInstanceId);
  if (String(sourceNode?.type || '').toUpperCase() === 'INSTANCE') {
    addCandidate(sourceNode.id, sourceNode.symbolId);
  }
  const destinationId = String(destination?.id || '');
  const destinationParentId = String(destination?.parentId || '');
  const matchingCandidate = candidates.find((candidate) => {
    if (!candidate.symbolId) return false;
    if (candidate.symbolId === destinationId) return true;
    const baselineSymbol = getNodeById(candidate.symbolId) || null;
    return !!(
      destinationParentId
      && baselineSymbol
      && String(baselineSymbol.parentId || '') === destinationParentId
    );
  });
  return matchingCandidate?.id || candidates[0]?.id || '';
}

export function prototypeSwapTransitionInstance({
  instanceId,
  sourceNode,
  renderableNodes = [],
  getNodeById = () => null,
} = {}) {
  const normalizedInstanceId = String(instanceId || '');
  if (!normalizedInstanceId) return null;
  const decodedInstance = getNodeById(normalizedInstanceId) || null;
  if (decodedInstance) return decodedInstance;
  const materializedRoot = (Array.isArray(renderableNodes) ? renderableNodes : [])
    .find((candidate) => (
      candidate?.virtualSymbolRoot === true
      && String(candidate.prototypePlaybackInstanceId || '') === normalizedInstanceId
    )) || null;
  const geometrySource = materializedRoot || sourceNode || null;
  const symbolId = String(
    materializedRoot?.prototypePlaybackInstanceSymbolId
    || sourceNode?.prototypePlaybackInstanceSymbolId
    || '',
  );
  if (!geometrySource || !symbolId) return null;
  return {
    ...geometrySource,
    id: normalizedInstanceId,
    type: 'INSTANCE',
    symbolId,
  };
}

export function prototypeMatchingVariantNodeIds({
  sourceRoot,
  destinationRoot,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const matches = new Map();
  if (!sourceRoot?.id || !destinationRoot?.id) return matches;
  const walk = (source, destination) => {
    if (!source?.id || !destination?.id || matches.has(String(source.id))) return;
    matches.set(String(source.id), String(destination.id));
    const sourceChildren = (getChildrenById(String(source.id)) || [])
      .map((id) => getNodeById(String(id)))
      .filter(Boolean);
    const destinationChildren = (getChildrenById(String(destination.id)) || [])
      .map((id) => getNodeById(String(id)))
      .filter(Boolean);
    const sourceNameCounts = new Map();
    for (const sourceChild of sourceChildren) {
      const name = String(sourceChild.name || '');
      const duplicateIndex = sourceNameCounts.get(name) || 0;
      sourceNameCounts.set(name, duplicateIndex + 1);
      const destinationChild = destinationChildren
        .filter((candidate) => String(candidate.name || '') === name)
        [duplicateIndex] || null;
      if (destinationChild) {
        walk(sourceChild, destinationChild);
      }
    }
  };
  walk(sourceRoot, destinationRoot);
  return matches;
}

export function prototypeVariantGeometryOwnedDestinationIds({
  matchingIds,
  getNodeById = () => null,
  tolerance = 0.01,
} = {}) {
  const owned = new Set();
  if (!(matchingIds instanceof Map) || !matchingIds.size) {
    return owned;
  }
  const differs = (left, right) => (
    Math.abs((Number(left) || 0) - (Number(right) || 0)) > tolerance
  );
  for (const [sourceId, destinationId] of matchingIds) {
    const source = getNodeById(String(sourceId)) || null;
    const destination = getNodeById(String(destinationId)) || null;
    if (!source || !destination) continue;
    let ownsGeometry = (
      differs(source.width, destination.width)
      || differs(source.height, destination.height)
      || differs(source.rotation, destination.rotation)
    );
    const sourceParent = source.parentId
      ? getNodeById(String(source.parentId)) || null
      : null;
    const destinationParent = destination.parentId
      ? getNodeById(String(destination.parentId)) || null
      : null;
    const parentsMatch = !!(
      sourceParent
      && destinationParent
      && matchingIds.get(String(sourceParent.id)) === String(destinationParent.id)
    );
    if (parentsMatch) {
      ownsGeometry = ownsGeometry
        || differs(
          (Number(source.x) || 0) - (Number(sourceParent.x) || 0),
          (Number(destination.x) || 0) - (Number(destinationParent.x) || 0),
        )
        || differs(
          (Number(source.y) || 0) - (Number(sourceParent.y) || 0),
          (Number(destination.y) || 0) - (Number(destinationParent.y) || 0),
        );
    }
    if (ownsGeometry) {
      owned.add(String(destinationId));
    }
  }
  return owned;
}

export function remapPrototypeInstanceEntryMap(entryMap, nodeIdMap) {
  const remapped = new Map(entryMap instanceof Map ? entryMap : []);
  if (!(entryMap instanceof Map) || !(nodeIdMap instanceof Map) || !nodeIdMap.size) {
    return remapped;
  }
  for (const entry of entryMap.values()) {
    const sourcePath = Array.isArray(entry?.path)
      ? entry.path.map(String)
      : String(entry?.pathKey || '').split('/').filter(Boolean);
    const destinationPath = sourcePath.map((segment) => nodeIdMap.get(segment) || segment);
    if (
      !destinationPath.length
      || destinationPath.every((segment, index) => segment === sourcePath[index])
    ) {
      continue;
    }
    const pathKey = destinationPath.join('/');
    remapped.set(pathKey, {
      ...entry,
      path: destinationPath,
      pathKey,
    });
  }
  return remapped;
}

export function prototypeInteractionHitNode(nodes, point, eventType, options = {}, displayRectForNode = (node) => node) {
  const worldX = Number(point?.worldX);
  const worldY = Number(point?.worldY);
  if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) {
    return null;
  }
  return (Array.isArray(nodes) ? nodes : []).slice().reverse().find((node) => {
    if (!prototypeInteractionsForEvent(node, eventType, options).length) {
      return false;
    }
    const rect = displayRectForNode(node);
    const x = Number(rect?.x);
    const y = Number(rect?.y);
    const width = Number(rect?.width ?? rect?.w);
    const height = Number(rect?.height ?? rect?.h);
    return Number.isFinite(x) && Number.isFinite(y) && width > 0 && height > 0
      && worldX >= x && worldX <= x + width
      && worldY >= y && worldY <= y + height;
  }) || null;
}

export function prototypePrimaryAction(interaction) {
  return (Array.isArray(interaction?.actions) ? interaction.actions : [])
    .find((action) => action && typeof action === 'object') || null;
}

export function normalizePrototypeOpenUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return '';
  }
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw)
    ? raw
    : `https://${raw.replace(/^\/\//, '')}`;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.href
      : '';
  } catch {
    return '';
  }
}

export function prototypeOpenLinkLabel(value) {
  const normalized = normalizePrototypeOpenUrl(value);
  if (!normalized) {
    return '';
  }
  const parsed = new URL(normalized);
  const pathname = parsed.pathname === '/' ? '' : parsed.pathname;
  return `${parsed.host}${pathname}${parsed.search}${parsed.hash}`;
}

export function openPrototypeLink(action, options = {}) {
  const href = normalizePrototypeOpenUrl(action?.url);
  if (!href) {
    return false;
  }
  if (action?.openInNewTab !== false) {
    const openWindow = options.openWindow
      || (typeof window !== 'undefined' && typeof window.open === 'function'
        ? window.open.bind(window)
        : null);
    if (!openWindow) {
      return false;
    }
    const opened = openWindow(href, '_blank', 'noopener,noreferrer');
    if (opened && typeof opened === 'object') {
      try {
        opened.opener = null;
      } catch {
        // Cross-origin handles can reject assignments; noopener remains set.
      }
    }
    return true;
  }
  const navigateCurrent = options.navigateCurrent
    || (typeof window !== 'undefined' && window.location
      ? (url) => window.location.assign(url)
      : null);
  if (!navigateCurrent) {
    return false;
  }
  navigateCurrent(href);
  return true;
}

function normalizedRect(rect) {
  const x = Number(rect?.x);
  const y = Number(rect?.y);
  const width = Number(rect?.width ?? rect?.w);
  const height = Number(rect?.height ?? rect?.h);
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    return null;
  }
  return { x, y, width, height };
}

export function normalizePrototypeOverlayPositionType(value) {
  const normalized = String(value || '').trim().toUpperCase();
  return OVERLAY_POSITION_TYPES.has(normalized) ? normalized : 'CENTER';
}

export function prototypeOverlaySettings(destination) {
  const appearance = destination?.overlayBackgroundAppearance || {};
  const backgroundType = String(appearance.backgroundType || 'NONE').trim().toUpperCase();
  return {
    positionType: normalizePrototypeOverlayPositionType(destination?.overlayPositionType),
    closeOnClickOutside: String(destination?.overlayBackgroundInteraction || 'NONE')
      .trim()
      .toUpperCase() === 'CLOSE_ON_CLICK_OUTSIDE',
    backgroundType: backgroundType === 'SOLID_COLOR' ? 'SOLID_COLOR' : 'NONE',
    backgroundColor: backgroundType === 'SOLID_COLOR'
      ? String(appearance.backgroundColor || 'rgba(0, 0, 0, 0.25)')
      : '',
  };
}

export function prototypeOverlayPlacement(options = {}) {
  const container = normalizedRect(options.containerRect);
  const overlay = normalizedRect(options.overlayRect);
  if (!container || !overlay) {
    return null;
  }
  const positionType = normalizePrototypeOverlayPositionType(options.positionType);
  const horizontal = positionType.endsWith('_LEFT')
    ? 'left'
    : positionType.endsWith('_RIGHT')
      ? 'right'
      : 'center';
  const vertical = positionType.startsWith('TOP_')
    ? 'top'
    : positionType.startsWith('BOTTOM_')
      ? 'bottom'
      : 'center';
  let x = horizontal === 'left'
    ? container.x
    : horizontal === 'right'
      ? container.x + container.width - overlay.width
      : container.x + ((container.width - overlay.width) / 2);
  let y = vertical === 'top'
    ? container.y
    : vertical === 'bottom'
      ? container.y + container.height - overlay.height
      : container.y + ((container.height - overlay.height) / 2);

  if (positionType === 'MANUAL') {
    const source = normalizedRect(options.sourceRect) || container;
    const relative = options.relativePosition || {};
    const relativeX = Number(relative.x);
    const relativeY = Number(relative.y);
    x = source.x + (Number.isFinite(relativeX) ? relativeX : 0);
    y = source.y + (Number.isFinite(relativeY) ? relativeY : 0);
  }
  const fixedX = Number(options.fixedPosition?.x);
  const fixedY = Number(options.fixedPosition?.y);
  if (Number.isFinite(fixedX) && Number.isFinite(fixedY)) {
    x = fixedX;
    y = fixedY;
  }
  return {
    x,
    y,
    width: overlay.width,
    height: overlay.height,
    dx: x - overlay.x,
    dy: y - overlay.y,
    positionType,
  };
}

export function prototypeOverlayContainsPoint(rect, point) {
  const normalized = normalizedRect(rect);
  const x = Number(point?.x ?? point?.worldX);
  const y = Number(point?.y ?? point?.worldY);
  return !!(
    normalized
    && Number.isFinite(x)
    && Number.isFinite(y)
    && x >= normalized.x
    && x <= normalized.x + normalized.width
    && y >= normalized.y
    && y <= normalized.y + normalized.height
  );
}

export function prototypeOverlayInputLayerOwnsNode(node, overlayDepth = 0) {
  const depth = Math.max(Math.floor(Number(overlayDepth) || 0), 0);
  return depth === 0
    || Number(node?.prototypePlaybackOverlayLayer) === depth * 2;
}

const PROTOTYPE_SPRING_PRESET_DEFINITIONS = new Map([
  ['GENTLE_SPRING', {
    label: 'Gentle',
    transitionDuration: 1.277617,
    easingFunction: [1, 64, 12, 0],
  }],
  ['SPRING_PRESET_ONE', {
    label: 'Quick',
    transitionDuration: 0.372128,
    easingFunction: [1, 1200, 40, 0],
  }],
  ['SPRING_PRESET_TWO', {
    label: 'Bouncy',
    transitionDuration: 0.958217,
    easingFunction: [1, 600, 15, 0],
  }],
]);

const PROTOTYPE_SPRING_EASING_LABELS = new Map([
  ['SPRING', 'Spring'],
  ['GENTLE_SPRING', 'Gentle'],
  ['CUSTOM_SPRING', 'Custom spring'],
  ['SPRING_PRESET_ONE', 'Quick'],
  ['SPRING_PRESET_TWO', 'Bouncy'],
  ['SPRING_PRESET_THREE', 'Slow'],
]);

export function prototypeSpringEasingLabel(easingType) {
  return PROTOTYPE_SPRING_EASING_LABELS.get(
    String(easingType || '').trim().toUpperCase(),
  ) || '';
}

export function prototypeSpringPresetDefinition(easingType) {
  const normalized = String(easingType || '').trim().toUpperCase();
  const definition = PROTOTYPE_SPRING_PRESET_DEFINITIONS.get(normalized);
  return definition
    ? {
        easingType: normalized,
        label: definition.label,
        transitionDuration: definition.transitionDuration,
        easingFunction: [...definition.easingFunction],
      }
    : null;
}

export function prototypeSpringParameters(action) {
  const easingType = String(action?.easingType || '').trim().toUpperCase();
  if (!easingType.includes('SPRING')) return null;
  const authored = Array.isArray(action?.easingFunction)
    ? action.easingFunction.map(Number).slice(0, 4)
    : [];
  const values = authored.length === 4 && authored.every(Number.isFinite)
    ? authored
    : prototypeSpringPresetDefinition(easingType)?.easingFunction || [];
  if (values.length !== 4) return null;
  const [mass, stiffness, damping, initialVelocity] = values;
  if (mass <= 0 || stiffness <= 0 || damping < 0) return null;
  return {
    mass,
    stiffness,
    damping,
    initialVelocity,
  };
}

function prototypeSpringProgressAtTime(parameters, timeSeconds) {
  const {
    mass,
    stiffness,
    damping,
    initialVelocity,
  } = parameters;
  const time = Math.max(Number(timeSeconds) || 0, 0);
  const angularFrequency = Math.sqrt(stiffness / mass);
  const dampingRatio = damping / (2 * Math.sqrt(stiffness * mass));
  let displacement;
  if (dampingRatio < 1) {
    const dampedFrequency = angularFrequency * Math.sqrt(1 - (dampingRatio ** 2));
    const decay = dampingRatio * angularFrequency;
    const sineCoefficient = (decay - initialVelocity) / dampedFrequency;
    displacement = Math.exp(-decay * time) * (
      Math.cos(dampedFrequency * time)
      + (sineCoefficient * Math.sin(dampedFrequency * time))
    );
  } else if (Math.abs(dampingRatio - 1) < 0.000001) {
    displacement = Math.exp(-angularFrequency * time) * (
      1 + ((angularFrequency - initialVelocity) * time)
    );
  } else {
    const root = Math.sqrt((dampingRatio ** 2) - 1);
    const firstRate = -angularFrequency * (dampingRatio - root);
    const secondRate = -angularFrequency * (dampingRatio + root);
    const firstCoefficient = (-initialVelocity - secondRate) / (firstRate - secondRate);
    const secondCoefficient = 1 - firstCoefficient;
    displacement = (
      firstCoefficient * Math.exp(firstRate * time)
      + secondCoefficient * Math.exp(secondRate * time)
    );
  }
  const progress = 1 - displacement;
  return Number.isFinite(progress) ? progress : 0;
}

export function prototypeSpringProgress(action, progress) {
  const parameters = prototypeSpringParameters(action);
  if (!parameters) return null;
  const normalizedProgress = Math.min(Math.max(Number(progress) || 0, 0), 1);
  if (normalizedProgress <= 0) return 0;
  if (normalizedProgress >= 1) return 1;
  const duration = Math.max(Number(action?.transitionDuration) || 0, 0);
  if (duration <= 0) return normalizedProgress;
  return prototypeSpringProgressAtTime(
    parameters,
    normalizedProgress * duration,
  );
}

export function prototypeSpringCssEasing(action, sampleCount = 60) {
  if (!prototypeSpringParameters(action)) return null;
  const samples = Math.min(Math.max(Math.round(Number(sampleCount) || 60), 2), 120);
  const values = [];
  for (let index = 0; index <= samples; index += 1) {
    const value = prototypeSpringProgress(action, index / samples);
    const rounded = Math.round((Number(value) || 0) * 1_000_000) / 1_000_000;
    values.push(Object.is(rounded, -0) ? 0 : rounded);
  }
  return `linear(${values.join(',')})`;
}

export function prototypeTransitionCss(action) {
  const durationMs = Math.max(Math.round((Number(action?.transitionDuration) || 0) * 1000), 0);
  const easingFunction = Array.isArray(action?.easingFunction)
    ? action.easingFunction.map(Number).filter(Number.isFinite).slice(0, 4)
    : [];
  const easingType = String(action?.easingType || '').trim().toUpperCase();
  const springEasing = prototypeSpringCssEasing(action);
  const easing = springEasing
    || (easingFunction.length === 4
    ? `cubic-bezier(${easingFunction.join(',')})`
    : easingType.includes('LINEAR')
      ? 'linear'
      : easingType.startsWith('INOUT')
        ? 'cubic-bezier(0.42,0,0.58,1)'
        : easingType.startsWith('IN')
          ? 'cubic-bezier(0.42,0,1,1)'
          : easingType.startsWith('OUT')
            ? 'cubic-bezier(0,0,0.58,1)'
            : 'ease');
  return {
    durationMs,
    easing,
    type: String(action?.transitionType || 'INSTANT_TRANSITION').trim().toUpperCase(),
  };
}

function prototypeCubicBezierProgress(progress, points) {
  if (
    points.length !== 4
    || points.some((point) => !Number.isFinite(point))
    || points[0] < 0
    || points[0] > 1
    || points[2] < 0
    || points[2] > 1
  ) {
    return null;
  }
  const [x1, y1, x2, y2] = points;
  const sample = (parameter, first, second) => {
    const inverse = 1 - parameter;
    return (3 * inverse * inverse * parameter * first)
      + (3 * inverse * parameter * parameter * second)
      + (parameter * parameter * parameter);
  };
  let low = 0;
  let high = 1;
  let parameter = progress;
  for (let index = 0; index < 20; index += 1) {
    const x = sample(parameter, x1, x2);
    if (Math.abs(x - progress) < 0.000001) {
      break;
    }
    if (x < progress) {
      low = parameter;
    } else {
      high = parameter;
    }
    parameter = (low + high) / 2;
  }
  return sample(parameter, y1, y2);
}

export function prototypeEasingProgress(action, progress) {
  const value = Math.min(Math.max(Number(progress) || 0, 0), 1);
  const springProgress = prototypeSpringProgress(action, value);
  if (springProgress !== null) {
    return springProgress;
  }
  const easingFunction = Array.isArray(action?.easingFunction)
    ? action.easingFunction.map(Number).slice(0, 4)
    : [];
  const customProgress = prototypeCubicBezierProgress(value, easingFunction);
  if (customProgress !== null) {
    return customProgress;
  }
  const easingType = String(action?.easingType || '').trim().toUpperCase();
  if (easingType === 'LINEAR') {
    return value;
  }
  if (easingType === 'IN_CUBIC') {
    return value ** 3;
  }
  if (easingType === 'INOUT_CUBIC') {
    return value < 0.5
      ? 4 * (value ** 3)
      : 1 - (((-2 * value) + 2) ** 3) / 2;
  }
  if (easingType === 'IN_BACK_CUBIC') {
    const overshoot = 1.70158;
    return ((overshoot + 1) * (value ** 3)) - (overshoot * (value ** 2));
  }
  if (easingType === 'OUT_BACK_CUBIC') {
    const overshoot = 1.70158;
    return 1 + ((overshoot + 1) * ((value - 1) ** 3)) + (overshoot * ((value - 1) ** 2));
  }
  if (easingType === 'INOUT_BACK_CUBIC') {
    const overshoot = 1.70158 * 1.525;
    return value < 0.5
      ? (((2 * value) ** 2) * (((overshoot + 1) * 2 * value) - overshoot)) / 2
      : ((((2 * value - 2) ** 2) * (((overshoot + 1) * ((2 * value) - 2)) + overshoot)) + 2) / 2;
  }
  // Figma's Scroll-to Animate preset defaults to Ease out.
  return 1 - ((1 - value) ** 3);
}

export function prototypePresentationFrameForNode(
  node,
  {
    pages = [],
    pageId = null,
    getNodeById = () => null,
    getParentNode = null,
  } = {},
) {
  const frames = [];
  let cursor = node || null;
  const seen = new Set();
  while (cursor?.id && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    if (FRAME_TYPES.has(String(cursor.type || '').trim().toUpperCase())) {
      frames.push(cursor);
    }
    cursor = typeof getParentNode === 'function'
      ? getParentNode(cursor)
      : (cursor.parentId ? getNodeById(cursor.parentId) : null);
  }
  const page = pages.find((entry) => (
    entry?.id === (node?.pageId || pageId)
  )) || pages.find((entry) => entry?.id === pageId) || pages[0] || null;
  const topLevelIds = new Set(
    Array.isArray(page?.topLevelIds) ? page.topLevelIds.map(String) : [],
  );
  return frames.find((frame) => (
    topLevelIds.has(String(frame?.id || ''))
  )) || frames.at(-1) || null;
}

export function choosePrototypeStartingFrame({
  nodes = [],
  pages = [],
  selectedId = null,
  pageId = null,
  getNodeById = () => null,
} = {}) {
  const selectedNode = selectedId ? getNodeById(selectedId) : null;
  const page = pages.find((entry) => (
    String(entry?.id || '') === String(pageId || '')
  )) || pages.find((entry) => (
    String(entry?.id || '') === String(selectedNode?.pageId || '')
  )) || pages[0] || null;
  if (!page?.id) {
    return null;
  }
  const topLevelIds = new Set(
    Array.isArray(page.topLevelIds) ? page.topLevelIds.map(String) : [],
  );
  const isCurrentPageTopLevelFrame = (node) => (
    String(node?.type || '').trim().toUpperCase() === 'FRAME'
    && topLevelIds.has(String(node?.id || ''))
  );
  const selectedFrame = prototypePresentationFrameForNode(selectedNode, {
    pages: [page],
    pageId: page.id,
    getNodeById,
  });
  if (isCurrentPageTopLevelFrame(selectedFrame)) {
    return selectedFrame;
  }

  const pageStartingPoint = nodes.find((node) => (
    node?.prototypeStartingPoint
    && isCurrentPageTopLevelFrame(node)
  ));
  if (pageStartingPoint) {
    return pageStartingPoint;
  }

  return Array.from(topLevelIds)
    .map((id) => getNodeById(id))
    .find(isCurrentPageTopLevelFrame) || null;
}

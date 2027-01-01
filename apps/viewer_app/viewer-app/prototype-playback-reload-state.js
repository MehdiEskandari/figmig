import {
  normalizePrototypePresentContentScaling,
  normalizePrototypePresentScaleMode,
} from './prototype-present-scaling.js';

const PROTOTYPE_PLAYBACK_RELOAD_VERSION = 1;
const MAX_RUNTIME_ENTRIES = 512;

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function id(value) {
  return String(value || '').trim();
}

function jsonClone(value, fallback = null) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return fallback;
  }
}

function boundedMapEntries(value, limit = MAX_RUNTIME_ENTRIES) {
  const entries = value instanceof Map
    ? Array.from(value.entries())
    : Array.isArray(value)
      ? value
      : [];
  return entries.slice(0, limit);
}

function serializeMap(value) {
  return boundedMapEntries(value)
    .map(([key, entry]) => [id(key), jsonClone(entry)])
    .filter(([key, entry]) => key && entry !== null);
}

function serializeNestedMap(value) {
  return boundedMapEntries(value)
    .map(([key, nested]) => [id(key), serializeMap(nested)])
    .filter(([key, entries]) => key && entries.length);
}

function finiteMetric(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeOffsetEntries(value) {
  return boundedMapEntries(value)
    .map(([key, offset]) => [
      id(key),
      {
        x: finiteMetric(offset?.x),
        y: finiteMetric(offset?.y),
      },
    ])
    .filter(([key]) => key);
}

function transientHoverSwapInstanceId(state) {
  const hoveredNode = record(state?.prototypePlaybackHoveredNode);
  const instanceId = id(
    hoveredNode.prototypePlaybackInstanceId
    || hoveredNode.originInstanceId
    || (
      String(hoveredNode.type || '').toUpperCase() === 'INSTANCE'
        ? hoveredNode.id
        : ''
    ),
  );
  const swappedDestinationId = instanceId && state?.prototypePlaybackSwaps instanceof Map
    ? id(state.prototypePlaybackSwaps.get(instanceId))
    : '';
  if (!instanceId || !swappedDestinationId) {
    return '';
  }
  const ownsCurrentHoverSwap = (Array.isArray(hoveredNode.prototypeInteractions)
    ? hoveredNode.prototypeInteractions
    : [])
    .some((interaction) => (
      String(interaction?.event?.interactionType || '').toUpperCase() === 'ON_HOVER'
      && (Array.isArray(interaction?.actions) ? interaction.actions : []).some((action) => (
        String(action?.navigationType || '').toUpperCase() === 'SWAP_STATE'
        && id(action?.destinationId) === swappedDestinationId
      ))
    ));
  return ownsCurrentHoverSwap ? instanceId : '';
}

function transientPressSwapInstanceId(state) {
  const pointerStart = record(state?.prototypePlaybackPointerStart);
  const sourceNode = record(pointerStart.source);
  const instanceId = id(
    sourceNode.prototypePlaybackInstanceId
    || sourceNode.originInstanceId
    || (
      String(sourceNode.type || '').toUpperCase() === 'INSTANCE'
        ? sourceNode.id
        : ''
    ),
  );
  const swappedDestinationId = instanceId && state?.prototypePlaybackSwaps instanceof Map
    ? id(state.prototypePlaybackSwaps.get(instanceId))
    : '';
  if (!instanceId || !swappedDestinationId) {
    return '';
  }
  const ownsCurrentPressSwap = (Array.isArray(sourceNode.prototypeInteractions)
    ? sourceNode.prototypeInteractions
    : [])
    .some((interaction) => (
      String(interaction?.event?.interactionType || '').toUpperCase() === 'ON_PRESS'
      && (Array.isArray(interaction?.actions) ? interaction.actions : []).some((action) => (
        String(action?.navigationType || '').toUpperCase() === 'SWAP_STATE'
        && id(action?.destinationId) === swappedDestinationId
      ))
    ));
  return ownsCurrentPressSwap ? instanceId : '';
}

function transientLegacyMouseMoveSwapInstanceIds(state) {
  return new Set(
    (state?.prototypePlaybackLegacyMouseMoveSwapInstanceIds instanceof Set
      ? Array.from(state.prototypePlaybackLegacyMouseMoveSwapInstanceIds)
      : [])
      .map(id)
      .filter(Boolean),
  );
}

function normalizeMediaEntries(value, hasNode) {
  return boundedMapEntries(value)
    .map(([key, media]) => {
      const nodeId = id(key);
      const source = record(media);
      return [
        nodeId,
        {
          currentTime: Math.max(finiteMetric(source.currentTime), 0),
          duration: Math.max(finiteMetric(source.duration), 0),
          ended: source.ended === true,
          paused: source.paused !== false,
          muted: source.muted === true,
          playbackRate: Math.max(finiteMetric(source.playbackRate, 1), 0.01),
        },
      ];
    })
    .filter(([nodeId]) => nodeId && hasNode(nodeId));
}

function normalizeEntries(value, keyAllowed, valueAllowed = () => true) {
  return boundedMapEntries(value)
    .map(([key, entry]) => [id(key), jsonClone(entry)])
    .filter(([key, entry]) => (
      key
      && entry !== null
      && keyAllowed(key)
      && valueAllowed(entry)
    ));
}

function normalizeNestedEntries(value, outerAllowed, innerAllowed) {
  return boundedMapEntries(value)
    .map(([outerKey, nested]) => [
      id(outerKey),
      normalizeEntries(nested, innerAllowed),
    ])
    .filter(([outerKey, entries]) => outerKey && outerAllowed(outerKey) && entries.length);
}

export function prototypePlaybackReloadStorageKey(identity) {
  const normalizedIdentity = id(identity) || 'viewer';
  return `figma-viewer:prototype-playback:${normalizedIdentity}`;
}

export function prototypePlaybackReloadRouteDecision(snapshot, {
  requestedPageId = '',
  requestedStartFrameId = '',
  snapshotPageId = '',
} = {}) {
  const routedPageId = id(requestedPageId);
  const routedStartFrameId = id(requestedStartFrameId);
  const restoredPageId = id(snapshotPageId);
  const restoredStartFrameId = id(snapshot?.startFrameId);
  if (
    routedPageId
    && restoredPageId
    && routedPageId !== restoredPageId
  ) {
    return 'restart';
  }
  if (
    routedStartFrameId
    && restoredStartFrameId
    && routedStartFrameId !== restoredStartFrameId
  ) {
    return 'restart';
  }
  return 'restore';
}

export function createPrototypePlaybackReloadSnapshot({
  state,
  scrollOffsets,
  sharedScrollOffsets,
  mediaRuntimeState,
} = {}) {
  if (state?.prototypePlaybackActive !== true) {
    return null;
  }
  const startFrameId = id(state.prototypePlaybackStartFrameId);
  const frameId = id(state.prototypePlaybackFrameId);
  if (!startFrameId || !frameId) {
    return null;
  }
  const transientSwapInstanceIds = new Set([
    transientHoverSwapInstanceId(state),
    transientPressSwapInstanceId(state),
    ...transientLegacyMouseMoveSwapInstanceIds(state),
  ].filter(Boolean));
  return {
    version: PROTOTYPE_PLAYBACK_RELOAD_VERSION,
    active: true,
    mode: state.prototypeViewMode === 'preview' ? 'preview' : 'present',
    scaleMode: normalizePrototypePresentScaleMode(state.prototypePlaybackScaleMode),
    contentScaling: normalizePrototypePresentContentScaling(
      state.prototypePlaybackContentScaling,
    ),
    showDeviceFrame: state.prototypePlaybackShowDeviceFrame !== false,
    startFrameId,
    frameId,
    history: (Array.isArray(state.prototypePlaybackHistory)
      ? state.prototypePlaybackHistory
      : [])
      .map(id)
      .filter(Boolean)
      .slice(0, MAX_RUNTIME_ENTRIES),
    historyIndex: Number.isInteger(state.prototypePlaybackHistoryIndex)
      ? state.prototypePlaybackHistoryIndex
      : undefined,
    swaps: serializeMap(state.prototypePlaybackSwaps)
      .filter(([instanceId]) => !transientSwapInstanceIds.has(instanceId)),
    overlays: jsonClone(
      Array.isArray(state.prototypePlaybackOverlays)
        ? state.prototypePlaybackOverlays.slice(0, MAX_RUNTIME_ENTRIES)
        : [],
      [],
    ),
    scrollOffsets: normalizeOffsetEntries(scrollOffsets),
    sharedScrollOffsets: normalizeOffsetEntries(sharedScrollOffsets),
    mediaRuntimeState: normalizeMediaEntries(mediaRuntimeState, () => true),
    variableValues: serializeMap(state.prototypePlaybackVariableValues),
    variableModes: serializeNestedMap(state.prototypePlaybackVariableModes),
  };
}

export function parsePrototypePlaybackReloadSnapshot(raw, {
  hasFrame = () => true,
  hasNode = () => true,
  hasSwapInstance = null,
  hasPage = () => true,
  hasVariable = () => true,
  hasVariableCollection = () => true,
} = {}) {
  let source = raw;
  if (typeof source === 'string') {
    if (!source || source.length > 1024 * 1024) {
      return null;
    }
    try {
      source = JSON.parse(source);
    } catch {
      return null;
    }
  }
  source = record(source);
  const startFrameId = id(source.startFrameId);
  const frameId = id(source.frameId);
  if (
    source.version !== PROTOTYPE_PLAYBACK_RELOAD_VERSION
    || source.active !== true
    || !startFrameId
    || !frameId
    || !hasFrame(startFrameId)
    || !hasFrame(frameId)
  ) {
    return null;
  }
  const history = (Array.isArray(source.history) ? source.history : [])
    .map(id)
    .filter((frameEntryId) => frameEntryId && hasFrame(frameEntryId))
    .slice(0, MAX_RUNTIME_ENTRIES);
  if (!history.length || history[0] !== startFrameId) {
    history.unshift(startFrameId);
  }
  let historyIndex = Number(source.historyIndex);
  if (
    !Number.isInteger(historyIndex)
    || historyIndex < 0
    || historyIndex >= history.length
    || history[historyIndex] !== frameId
  ) {
    historyIndex = history.lastIndexOf(frameId);
  }
  if (historyIndex < 0) {
    history.push(frameId);
    historyIndex = history.length - 1;
  }
  const hasSwapOwner = typeof hasSwapInstance === 'function'
    ? hasSwapInstance
    : hasNode;
  const overlays = (Array.isArray(source.overlays) ? source.overlays : [])
    .slice(0, MAX_RUNTIME_ENTRIES)
    .map((entry) => {
      const normalized = jsonClone(entry);
      if (!normalized || !hasNode(id(normalized.destinationId))) {
        return null;
      }
      normalized.transitionPending = false;
      return normalized;
    })
    .filter(Boolean);
  return {
    version: PROTOTYPE_PLAYBACK_RELOAD_VERSION,
    active: true,
    mode: source.mode === 'preview' ? 'preview' : 'present',
    scaleMode: typeof source.scaleMode === 'string' && source.scaleMode.trim()
      ? normalizePrototypePresentScaleMode(source.scaleMode)
      : '',
    contentScaling: normalizePrototypePresentContentScaling(source.contentScaling),
    showDeviceFrame: source.showDeviceFrame !== false,
    startFrameId,
    frameId,
    history,
    historyIndex,
    swaps: normalizeEntries(
      source.swaps,
      hasSwapOwner,
      (destinationId) => hasNode(id(destinationId)),
    ),
    overlays,
    scrollOffsets: normalizeOffsetEntries(source.scrollOffsets),
    sharedScrollOffsets: normalizeOffsetEntries(source.sharedScrollOffsets),
    mediaRuntimeState: normalizeMediaEntries(source.mediaRuntimeState, hasNode),
    variableValues: normalizeEntries(source.variableValues, hasVariable),
    variableModes: normalizeNestedEntries(
      source.variableModes,
      hasPage,
      hasVariableCollection,
    ),
  };
}

function replaceMap(target, entries) {
  target.clear();
  for (const [key, value] of entries) {
    target.set(key, jsonClone(value));
  }
}

export function applyPrototypePlaybackReloadSnapshot(snapshot, {
  state,
  scrollOffsets,
  sharedScrollOffsets,
  mediaRuntimeState,
} = {}) {
  if (!snapshot || !state) {
    return false;
  }
  state.prototypeViewMode = snapshot.mode;
  if (snapshot.scaleMode) {
    state.prototypePlaybackScaleMode = normalizePrototypePresentScaleMode(snapshot.scaleMode);
  }
  state.prototypePlaybackContentScaling = normalizePrototypePresentContentScaling(
    snapshot.contentScaling,
  );
  state.prototypePlaybackShowDeviceFrame = snapshot.showDeviceFrame !== false;
  state.prototypePlaybackActive = true;
  state.prototypePlaybackStartFrameId = snapshot.startFrameId;
  state.prototypePlaybackFrameId = snapshot.frameId;
  state.prototypePlaybackHistory = snapshot.history.slice();
  state.prototypePlaybackHistoryIndex = snapshot.historyIndex;
  state.prototypePlaybackSwaps = new Map(snapshot.swaps);
  state.prototypePlaybackOverlays = jsonClone(snapshot.overlays, []);
  state.prototypePlaybackVariableValues = new Map(snapshot.variableValues);
  state.prototypePlaybackVariableModes = new Map(
    snapshot.variableModes.map(([pageId, entries]) => [pageId, new Map(entries)]),
  );
  if (scrollOffsets instanceof Map) {
    replaceMap(scrollOffsets, snapshot.scrollOffsets);
  }
  if (sharedScrollOffsets instanceof Map) {
    replaceMap(sharedScrollOffsets, snapshot.sharedScrollOffsets);
  }
  if (mediaRuntimeState instanceof Map) {
    replaceMap(mediaRuntimeState, snapshot.mediaRuntimeState);
  }
  return true;
}

export { PROTOTYPE_PLAYBACK_RELOAD_VERSION };

const RESET_VIDEO_NAVIGATION_TYPES = new Set(['NAVIGATE', 'SWAP_STATE']);
const RESET_SCROLL_NAVIGATION_TYPES = new Set([
  'NAVIGATE',
  'OVERLAY',
  'SWAP',
  'SWAP_STATE',
]);

export function prototypeResetScrollPositionAvailable(action) {
  return RESET_SCROLL_NAVIGATION_TYPES.has(
    String(action?.navigationType || '').toUpperCase(),
  );
}

export function prototypeResetScrollPositionAuthoringAvailable(action, {
  legacyStateManagement = false,
} = {}) {
  const navigationType = String(action?.navigationType || '').toUpperCase();
  return prototypeResetScrollPositionAvailable(action)
    && !(legacyStateManagement === true && navigationType === 'SWAP_STATE');
}

export function prototypeActionResetsScrollPosition(action) {
  return (
    prototypeResetScrollPositionAvailable(action)
    && action?.preserveScroll !== true
  );
}

export function prototypeActionWithResetScrollPosition(action, enabled) {
  if (!prototypeResetScrollPositionAvailable(action)) {
    return action;
  }
  return {
    ...action,
    preserveScroll: enabled !== true,
  };
}

export function resetPrototypeScrollOffsetsForContainers({
  directOffsets,
  sharedOffsets,
  containers,
  getStateKey = () => '',
} = {}) {
  if (!(directOffsets instanceof Map) || !(sharedOffsets instanceof Map)) {
    return { direct: 0, shared: 0 };
  }
  let direct = 0;
  let shared = 0;
  for (const container of Array.isArray(containers) ? containers : []) {
    const containerId = String(container?.id || '');
    if (containerId && directOffsets.delete(containerId)) {
      direct += 1;
    }
    const stateKey = String(getStateKey(container) || '');
    if (stateKey && sharedOffsets.delete(stateKey)) {
      shared += 1;
    }
  }
  return { direct, shared };
}

export function prototypeResetVideoStateAvailable(action) {
  const navigationType = String(action?.navigationType || '').toUpperCase();
  return (
    RESET_VIDEO_NAVIGATION_TYPES.has(navigationType)
    && typeof action?.resetVideoPosition === 'boolean'
  );
}

export function prototypeActionWithResetVideoState(action, enabled) {
  if (!prototypeResetVideoStateAvailable(action)) {
    return action;
  }
  return {
    ...action,
    resetVideoPosition: enabled === true,
  };
}

export function prototypeResetVideoDestinationNodeIds({
  action,
  nodes,
  getNodeById = () => null,
  isVideoNode = () => false,
} = {}) {
  if (action?.resetVideoPosition !== true) {
    return [];
  }
  const destinationId = String(action?.destinationId || '');
  if (!destinationId) {
    return [];
  }
  const result = [];
  const seen = new Set();
  for (const node of Array.isArray(nodes) ? nodes : []) {
    const nodeId = String(node?.id || '');
    if (!nodeId || seen.has(nodeId) || !isVideoNode(node)) {
      continue;
    }
    let cursor = node;
    let guard = 0;
    while (cursor && guard++ < 128) {
      const cursorId = String(cursor.id || '');
      if (cursorId === destinationId) {
        seen.add(nodeId);
        result.push(nodeId);
        break;
      }
      cursor = cursor.parentId ? getNodeById(String(cursor.parentId)) : null;
    }
  }
  return result;
}

export function prototypeVideoRuntimeKeyMatchesResetScope(
  runtimeKey,
  {
    videoNodeIds,
    instanceId = '',
  } = {},
) {
  const key = String(runtimeKey || '');
  const targetIds = new Set(
    (Array.isArray(videoNodeIds) ? videoNodeIds : [])
      .map((id) => String(id || ''))
      .filter(Boolean),
  );
  if (!key || !targetIds.size) {
    return false;
  }
  const normalizedInstanceId = String(instanceId || '');
  if (normalizedInstanceId) {
    for (const nodeId of targetIds) {
      if (key === `virtual:${normalizedInstanceId}:${nodeId}`) {
        return true;
      }
    }
    return false;
  }
  return targetIds.has(key);
}

export function resetPrototypeVideoRuntimeStateForScope(runtimeState, scope = {}) {
  if (!(runtimeState instanceof Map)) {
    return 0;
  }
  let removed = 0;
  for (const runtimeKey of runtimeState.keys()) {
    if (prototypeVideoRuntimeKeyMatchesResetScope(runtimeKey, scope)) {
      runtimeState.delete(runtimeKey);
      removed += 1;
    }
  }
  return removed;
}

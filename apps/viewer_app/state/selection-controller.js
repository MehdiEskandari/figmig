const TARGET_KINDS = new Set(['doc', 'local', 'page']);

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function normalizeId(value) {
  return value == null || value === '' ? null : value;
}

function normalizeLayerIds(value, primaryId) {
  const ids = [];
  const seen = new Set();
  for (const id of Array.isArray(value) ? value : []) {
    const normalizedId = normalizeId(id);
    if (normalizedId == null || seen.has(normalizedId)) {
      continue;
    }
    seen.add(normalizedId);
    ids.push(normalizedId);
  }
  if (primaryId != null && !seen.has(primaryId)) {
    ids.unshift(primaryId);
  }
  return ids;
}

function inferTargetKind(state) {
  if (normalizeId(state.activeLocalObjectId) != null) {
    return 'local';
  }
  const selectedId = normalizeId(state.selectedId);
  if (selectedId != null && selectedId === normalizeId(state.pageId)) {
    return 'page';
  }
  return selectedId == null ? null : 'doc';
}

function snapshotsEqual(left, right) {
  if (!left || !right) {
    return false;
  }
  const scalarKeys = [
    'targetKind',
    'selectedId',
    'activeLocalObjectId',
    'selectedLayerTreeId',
    'layerSelectionAnchorId',
    'layerKeyboardNavigationActive',
    'pendingScrollNodeId',
    'pendingCenterNodeId',
    'hoveredId',
    'activeCommentId',
  ];
  if (scalarKeys.some((key) => left[key] !== right[key])) {
    return false;
  }
  const leftIds = Array.isArray(left.selectedLayerTreeIds) ? left.selectedLayerTreeIds : [];
  const rightIds = Array.isArray(right.selectedLayerTreeIds) ? right.selectedLayerTreeIds : [];
  return leftIds.length === rightIds.length && leftIds.every((id, index) => id === rightIds[index]);
}

function selectionIdentityEqual(left, right) {
  const keys = ['targetKind', 'selectedId', 'activeLocalObjectId', 'selectedLayerTreeId'];
  return keys.every(key => left[key] === right[key])
    && left.selectedLayerTreeIds.length === right.selectedLayerTreeIds.length
    && left.selectedLayerTreeIds.every((id, index) => id === right.selectedLayerTreeIds[index]);
}

export function createSelectionController(state, options = {}) {
  if (!state || typeof state !== 'object') {
    throw new TypeError('createSelectionController requires a state object');
  }

  let preparingCommit = false;
  let commitSequence = 0;

  function snapshot() {
    return {
      targetKind: inferTargetKind(state),
      selectedId: normalizeId(state.selectedId),
      activeLocalObjectId: normalizeId(state.activeLocalObjectId),
      selectedLayerTreeId: normalizeId(state.selectedLayerTreeId),
      selectedLayerTreeIds: Array.isArray(state.selectedLayerTreeIds)
        ? state.selectedLayerTreeIds.slice()
        : [],
      layerSelectionAnchorId: normalizeId(state.layerSelectionAnchorId),
      layerKeyboardNavigationActive: state.layerKeyboardNavigationActive === true,
      pendingScrollNodeId: normalizeId(state.pendingScrollNodeId),
      pendingCenterNodeId: normalizeId(state.pendingCenterNodeId),
      hoveredId: normalizeId(state.hoveredId),
      activeCommentId: normalizeId(state.activeCommentId),
    };
  }

  function changed(previousSnapshot) {
    return !snapshotsEqual(previousSnapshot, snapshot());
  }

  function commit(selection) {
    if (!selection || typeof selection !== 'object') {
      throw new TypeError('selection commit requires an object');
    }
    const targetKind = selection.targetKind;
    if (!TARGET_KINDS.has(targetKind)) {
      throw new TypeError(`unsupported selection target kind: ${String(targetKind)}`);
    }

    const before = snapshot();
    let selectedId = null;
    let activeLocalObjectId = null;
    let defaultLayerTreeId = null;

    if (targetKind === 'doc') {
      selectedId = normalizeId(selection.selectedId);
      if (selectedId == null) {
        throw new TypeError('document selection requires selectedId');
      }
      defaultLayerTreeId = selectedId;
    } else if (targetKind === 'local') {
      activeLocalObjectId = normalizeId(selection.activeLocalObjectId);
      if (activeLocalObjectId == null) {
        throw new TypeError('local selection requires activeLocalObjectId');
      }
    } else {
      selectedId = hasOwn(selection, 'selectedId')
        ? normalizeId(selection.selectedId)
        : normalizeId(state.pageId);
      if (selectedId == null) {
        throw new TypeError('page selection requires selectedId or state.pageId');
      }
    }

    const selectedLayerTreeId = targetKind === 'page'
      ? null
      : (hasOwn(selection, 'selectedLayerTreeId')
          ? normalizeId(selection.selectedLayerTreeId)
          : defaultLayerTreeId);
    const selectedLayerTreeIds = targetKind === 'page'
      ? []
      : normalizeLayerIds(
          hasOwn(selection, 'selectedLayerTreeIds')
            ? selection.selectedLayerTreeIds
            : (selectedLayerTreeId == null ? [] : [selectedLayerTreeId]),
          selectedLayerTreeId,
        );

    const proposed = {
      targetKind,
      selectedId,
      activeLocalObjectId,
      selectedLayerTreeId,
      selectedLayerTreeIds,
      layerSelectionAnchorId: targetKind === 'page'
        ? null
        : (hasOwn(selection, 'layerSelectionAnchorId')
            ? normalizeId(selection.layerSelectionAnchorId)
            : selectedLayerTreeId),
      layerKeyboardNavigationActive: targetKind !== 'page' && selection.layerKeyboardNavigationActive === true,
      pendingScrollNodeId: targetKind === 'page' || !hasOwn(selection, 'pendingScrollNodeId')
        ? null : normalizeId(selection.pendingScrollNodeId),
      pendingCenterNodeId: targetKind === 'page' || !hasOwn(selection, 'pendingCenterNodeId')
        ? null : normalizeId(selection.pendingCenterNodeId),
      hoveredId: null,
      activeCommentId: null,
    };
    const cancelled = () => ({ before, after: snapshot(), changed: false, cancelled: true });
    // Cancellation can synchronously render or publish. A nested selection request
    // cannot write until that cancellation returns, nor can the older request
    // overwrite a target that changed during it.
    const ticket = ++commitSequence;
    if (preparingCommit) return cancelled();
    if (!selectionIdentityEqual(before, proposed) && typeof options.beforeCommit === 'function') {
      const pageId = state.pageId;
      const detached = value => Object.freeze({
        ...value, selectedLayerTreeIds: Object.freeze(value.selectedLayerTreeIds.slice()),
      });
      preparingCommit = true;
      let accepted;
      try {
        accepted = options.beforeCommit(Object.freeze({
          before: detached(before), after: detached(proposed), changed: true,
        })) !== false;
      } finally { preparingCommit = false; }
      if (!accepted || ticket !== commitSequence || state.pageId !== pageId
        || !selectionIdentityEqual(before, snapshot())) return cancelled();
    }
    const { targetKind: ignoredTargetKind, ...fields } = proposed;
    Object.assign(state, fields);

    const after = snapshot();
    const result = {
      before,
      after,
      changed: !snapshotsEqual(before, after),
    };
    if (result.changed && typeof options.onCommit === 'function') {
      options.onCommit(result);
    }
    return result;
  }

  return {
    snapshot,
    changed,
    commit,
  };
}

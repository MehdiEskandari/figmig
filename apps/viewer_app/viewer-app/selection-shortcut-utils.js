export function siblingSelectionTarget(selectedIds, siblingIds, offset) {
  const selectedSet = new Set((selectedIds || []).filter(Boolean));
  const orderedSelectedIds = (siblingIds || []).filter((id) => selectedSet.has(id));
  if (orderedSelectedIds.length > 1) {
    return Number(offset || 0) < 0
      ? orderedSelectedIds[0]
      : orderedSelectedIds[orderedSelectedIds.length - 1];
  }
  const currentId = orderedSelectedIds[0] || (selectedIds || []).find((id) => siblingIds?.includes(id));
  const currentIndex = (siblingIds || []).indexOf(currentId);
  if (currentIndex === -1 || (siblingIds || []).length < 2) {
    return null;
  }
  const nextIndex = (
    currentIndex
    + Number(offset || 0)
    + siblingIds.length
  ) % siblingIds.length;
  return siblingIds[nextIndex] || null;
}

export function layerTreeNavigationCommandForKey(key) {
  const commands = {
    ArrowDown: 'layer.navigate-down',
    ArrowUp: 'layer.navigate-up',
    ArrowRight: 'layer.expand-or-enter',
    ArrowLeft: 'layer.collapse-or-parent',
    Home: 'layer.navigate-first',
    End: 'layer.navigate-last',
  };
  return commands[String(key || '')] || '';
}

export function layerTreeRovingFocusId(visibleIds, currentId = '') {
  const ids = Array.isArray(visibleIds) ? visibleIds.filter(Boolean) : [];
  return currentId && ids.includes(currentId) ? currentId : (ids[0] || '');
}

export function concreteSingleDocumentSelectionId(state, nodeById, page) {
  if (state?.activeLocalObjectId || !page?.id || !(nodeById instanceof Map)) {
    return '';
  }
  const selectedLayerTreeIds = [...new Set(
    (Array.isArray(state?.selectedLayerTreeIds) ? state.selectedLayerTreeIds : [])
      .filter(Boolean),
  )];
  if (selectedLayerTreeIds.length !== 1) {
    return '';
  }
  const nodeId = selectedLayerTreeIds[0];
  if (
    (state.selectedLayerTreeId && state.selectedLayerTreeId !== nodeId)
    || (state.selectedId && state.selectedId !== nodeId)
  ) {
    return '';
  }
  const record = nodeById.get(nodeId);
  return record?.pageId === page.id ? nodeId : '';
}

export function createSelectionShortcutUtils({
  state,
  isCommentsComposing = () => false,
  buildLayerTreeForPage,
  currentPage,
  selectedDocumentNodeIds,
  nodeById,
  localObjectForId,
  localObjectEffectivelyLocked,
  isShellRenaming = () => false,
}) {
  function viewerKeyboardIsTextInputTarget(target) {
    if (!target || typeof target !== 'object') return false;
    if (target.getAttribute?.('role') === 'application') return false;
    const tag = String(target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (target.isContentEditable) return true;
    return false;
  }

  function viewerKeyboardHasTextEditingMode() {
    return !!(
      state.localTextEditor
      || isCommentsComposing()
      || isShellRenaming()
      || state.renamingStyleId
    );
  }

  function viewerShortcutEditableTarget(target) {
    return viewerKeyboardIsTextInputTarget(target) || viewerKeyboardHasTextEditingMode();
  }

  function viewerShortcutCanvasApplicationTarget(target) {
    return target?.getAttribute?.('role') === 'application';
  }

  function viewerShortcutLayerNavigationTarget(target) {
    return !!(
      state.sidebarTab === 'layers'
      && target?.closest?.('#sidebar-panel .layer-tree[role="treegrid"][aria-label="Layers"]')
    );
  }

  function viewerShortcutIsMacPlatform() {
    const platform = String(
      globalThis.navigator?.userAgentData?.platform
      || globalThis.navigator?.platform
      || '',
    ).toLowerCase();
    return platform.includes('mac') || platform.includes('iphone') || platform.includes('ipad') || platform.includes('ipod');
  }

  function viewerShortcutPrimaryModifier(event) {
    return viewerShortcutIsMacPlatform()
      ? !!event?.metaKey && !event?.ctrlKey
      : !!event?.ctrlKey && !event?.metaKey;
  }

  function viewerShortcutNoPrimaryModifier(event) {
    return !event?.metaKey && !event?.ctrlKey;
  }

  function viewerShortcutLayerNavigationOptions(event) {
    return { range: !!event?.shiftKey };
  }

  function viewerShortcutDirectionalKey(event) {
    const key = String(event?.key || '');
    const code = String(event?.code || '');
    const directionalKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    if (directionalKeys.includes(key)) return key;
    // SafariDriver 26.5 emits a trusted modifier+arrow event with the correct
    // `code` but a C0 control character in `key`. Restrict the fallback to
    // that malformed shape so keyboard-layout semantics remain key-owned.
    return /^[\u0000-\u001f]$/.test(key) && directionalKeys.includes(code)
      ? code
      : '';
  }

  function viewerShortcutCanRenameSelectedLayer() {
    if (state.sidebarTab !== 'layers') {
      return false;
    }
    const selectedLayerIds = [...new Set((state.selectedLayerTreeIds || []).filter(Boolean))];
    const layerNodeId = selectedLayerIds[0] || state.selectedLayerTreeId || state.selectedId || '';
    if (!layerNodeId || selectedLayerIds.length > 1) {
      return false;
    }
    const layerTree = buildLayerTreeForPage(currentPage());
    const layerNode = layerTree?.byId?.get(layerNodeId) || null;
    return !!layerNode;
  }

  function viewerShortcutLayerRenameCommand(event) {
    const key = String(event?.key || '').toLowerCase();
    const code = String(event?.code || '');
    return viewerShortcutPrimaryModifier(event)
      && !event?.altKey
      && !event?.shiftKey
      && (key === 'r' || code === 'KeyR')
      && viewerShortcutCanRenameSelectedLayer()
      ? 'layer.rename-selected'
      : '';
  }

  function selectedDocumentCommandIds() {
    const selectedLayerTreeIds = [...new Set((state.selectedLayerTreeIds || []).filter(Boolean))];
    // Concrete Layers rows use the canonical document node id directly. That
    // is the overwhelmingly common canvas/Inspector path and does not need a
    // full instance-expanded Layers tree just to recover the same ids. Keep
    // the tree fallback for virtual instance rows and mixed local selections,
    // whose row ids must still be mapped through layerSelectionTargetId.
    if (
      selectedLayerTreeIds.length &&
      selectedLayerTreeIds.every((nodeId) => nodeById.has(nodeId))
    ) {
      return selectedLayerTreeIds;
    }
    const activeLayerTree = buildLayerTreeForPage(currentPage());
    const ids = selectedDocumentNodeIds(activeLayerTree);
    if (ids.length) {
      return ids;
    }
    return state.selectedId && nodeById.has(state.selectedId) ? [state.selectedId] : [];
  }

  function selectedPrimaryDocumentCommandId() {
    return selectedDocumentCommandIds()[0] || null;
  }

  function selectedLocalCommandId() {
    const object = state.activeLocalObjectId ? localObjectForId(state.activeLocalObjectId) : null;
    return object && !localObjectEffectivelyLocked(object)
      ? state.activeLocalObjectId
      : null;
  }

  function selectedLocalCommandIds(layerTree = buildLayerTreeForPage(currentPage())) {
    const ids = [];
    const seen = new Set();
    for (const treeId of (state.selectedLayerTreeIds || [])) {
      const treeNode = layerTree?.byId?.get(treeId);
      const objectId = treeNode?.layerSelectionKind === 'local'
        ? treeNode.layerLocalObjectId
        : '';
      const object = objectId ? localObjectForId(objectId) : null;
      if (object && !localObjectEffectivelyLocked(object) && !seen.has(object.id)) {
        seen.add(object.id);
        ids.push(object.id);
      }
    }
    const activeId = selectedLocalCommandId();
    if (activeId && !seen.has(activeId)) {
      ids.push(activeId);
    }
    return ids;
  }

  return {
    viewerKeyboardIsTextInputTarget,
    viewerKeyboardHasTextEditingMode,
    viewerShortcutEditableTarget,
    viewerShortcutCanvasApplicationTarget,
    viewerShortcutLayerNavigationTarget,
    viewerShortcutIsMacPlatform,
    viewerShortcutPrimaryModifier,
    viewerShortcutNoPrimaryModifier,
    viewerShortcutLayerNavigationOptions,
    viewerShortcutDirectionalKey,
    viewerShortcutCanRenameSelectedLayer,
    viewerShortcutLayerRenameCommand,
    selectedDocumentCommandIds,
    selectedPrimaryDocumentCommandId,
    selectedLocalCommandId,
    selectedLocalCommandIds,
  };
}

// A second digit refines the first change. Reuse its history step only
// when that exact edit is still at the top of the same selection's history.
export function createOpacityShortcut() {
  let pending = null;
  return {
    clear() { pending = null; },
    apply(digit, selection, history, commit, now = performance.now()) {
      const key = selection.entries.map(entry => entry.key).sort().join('\u001f');
      const top = history.undo.at(-1);
      const previous = pending;
      pending = null;
      if (previous && previous.key === key && previous.top === top && now <= previous.until) {
        return commit(previous.digit * 10 + digit, !previous.changed);
      }
      const result = commit(digit === 0 ? 100 : digit * 10, true);
      if (result) {
        const current = history.undo.at(-1);
        pending = { digit, key, until: now + 600, top: current, changed: current !== top };
      }
      return result;
    },
  };
}

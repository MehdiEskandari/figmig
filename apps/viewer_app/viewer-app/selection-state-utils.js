export function createSelectionStateUtils({
  state,
  el,
  buildLayerTreeForPage,
  currentPage,
  nodeById,
  documentNodeSelectableForMove,
  localObjectIdFromLayerTreeId,
  localObjectForId,
  clearSelectionHitCycle,
  expandSelectionTrail,
  expandLayerSelectionTrail,
  localObjectLookupForPage,
  localObjectSelectableForMove,
  renderSidebarPanel,
  updateLayerSelectionDom,
  publishAdjacentSidebarSelection,
  renderQuickToolbar,
  refreshSelectionChromeFast,
  renderInspector,
  renderCanvas,
  layerTreeLocalId,
  seedExpanded,
  selectionController,
  clearEditorSelectionCommand,
  publishSelectionAudit,
  publishCollaborationSelection,
  prepareMixedSelectionCommit,
  prepareLocalSelectionCommit,
  rememberSingleTextSelection,
  syncCanvasApplicationAccessibility,
}) {
  function selectedLocalObjectIds(layerTree = buildLayerTreeForPage(currentPage())) {
    const ids = [];
    const seen = new Set();
    for (const treeId of (state.selectedLayerTreeIds || [])) {
      const treeNode = layerTree?.byId?.get(treeId);
      const fallbackObjectId = localObjectIdFromLayerTreeId(treeId);
      const objectId = treeNode?.layerSelectionKind === 'local'
        ? treeNode.layerLocalObjectId
        : fallbackObjectId;
      const object = objectId ? localObjectForId(objectId) : null;
      if (object && !seen.has(object.id)) {
        seen.add(object.id);
        ids.push(object.id);
      }
    }
    if (state.activeLocalObjectId && localObjectForId(state.activeLocalObjectId) && !seen.has(state.activeLocalObjectId)) {
      ids.push(state.activeLocalObjectId);
    }
    return ids;
  }

  function selectedLocalObjectIdSet(layerTree = buildLayerTreeForPage(currentPage())) {
    return new Set(selectedLocalObjectIds(layerTree));
  }

  function syncLocalSelectionDom(layerTree = buildLayerTreeForPage(currentPage())) {
    if (!el.sceneStageContent) {
      return false;
    }
    const rootNode = el.sceneStageContent.querySelector('.local-object-root');
    if (!rootNode) {
      return false;
    }
    const selectedIds = selectedLocalObjectIds(layerTree);
    const selectedSet = new Set(selectedIds);
    const activeId = state.activeLocalObjectId && localObjectForId(state.activeLocalObjectId)
      ? state.activeLocalObjectId
      : null;
    rootNode.querySelectorAll('[data-local-object-id]').forEach((objectNode) => {
      const objectId = objectNode.dataset.localObjectId;
      const isSelected = selectedSet.has(objectId) || objectId === activeId;
      objectNode.classList.toggle('is-selected', isSelected);
      objectNode.classList.toggle('is-active-local', objectId === activeId);
    });
    rootNode.querySelectorAll('[data-local-pen-point]').forEach((pointNode) => {
      const pointIndex = Number(pointNode.dataset.localPenPointIndex);
      const belongsToEditedPath = pointNode.dataset.localPenPoint === state.localVectorEditObjectId;
      const isActivePoint = !!(
        Number.isInteger(pointIndex) &&
        (
          (
            state.localPointDrag &&
            pointNode.dataset.localPenPoint === state.localPointDrag.objectId &&
            pointIndex === state.localPointDrag.pointIndex
          ) ||
          (
            belongsToEditedPath &&
            Array.isArray(state.selectedVectorPointIndices) &&
            state.selectedVectorPointIndices.includes(pointIndex)
          )
        )
      );
      pointNode.classList.toggle('is-active', isActivePoint);
    });
    return true;
  }

  function captureInspectorSelectionState() {
    return {
      activeLocalObjectId: state.activeLocalObjectId || null,
      selectedId: state.selectedId || null,
      selectedLayerTreeId: state.selectedLayerTreeId || null,
      selectedLayerTreeIds: (state.selectedLayerTreeIds || []).join('\u001f'),
    };
  }

  function inspectorSelectionStateChanged(previous) {
    if (!previous) {
      return true;
    }
    return (
      previous.activeLocalObjectId !== (state.activeLocalObjectId || null) ||
      previous.selectedId !== (state.selectedId || null) ||
      previous.selectedLayerTreeId !== (state.selectedLayerTreeId || null) ||
      previous.selectedLayerTreeIds !== (state.selectedLayerTreeIds || []).join('\u001f')
    );
  }

  function syncSelectionSurfaces(options = {}) {
    const layerTree = options.layerTree || buildLayerTreeForPage(currentPage());
    const previousSelectionState = options.previousSelectionState || null;
    const selectionChanged = inspectorSelectionStateChanged(previousSelectionState);
    const shouldRenderSidebar = options.renderSidebar === true;
    const shouldPatchSidebar = options.patchSidebar !== false;
    const canvasOptions = {
      skipInspector: true,
      preserveSceneDocumentRaster: true,
      preservePendingSceneDocumentRaster: true,
      ...(options.canvasOptions || {}),
    };
    if (shouldRenderSidebar) {
      renderSidebarPanel();
    } else if (shouldPatchSidebar && state.sidebarTab === 'layers') {
      updateLayerSelectionDom(layerTree);
    } else if (shouldPatchSidebar) {
      publishAdjacentSidebarSelection?.();
    }
    syncLocalSelectionDom(layerTree);
    renderQuickToolbar();
    if (
      options.skipInspector !== true &&
      (options.forceInspector === true || selectionChanged)
    ) {
      renderInspector();
      if (selectionChanged && options.preserveInspectorScroll !== true && el.inspectorScroll) {
        el.inspectorScroll.scrollTop = 0;
      }
    }
    if (options.skipCanvas !== true) {
      // A requested selection center is camera work, not chrome work. The
      // chrome-only fast path cannot consume it, so deferring the full render
      // would let an unrelated later render (for example a window resize)
      // unexpectedly center the selected layer.
      const mustConsumePendingCenter = !!state.pendingCenterNodeId;
      if (options.fullCanvas === true || mustConsumePendingCenter) {
        renderCanvas(false, canvasOptions);
      } else if (!refreshSelectionChromeFast({ skipInspector: true })) {
        renderCanvas(false, canvasOptions);
      }
    }
    syncCanvasApplicationAccessibility?.();
    publishSelectionAudit?.();
    if (selectionChanged) {
      publishCollaborationSelection?.();
    }
    return true;
  }

  function focusLocalObjectSelection(objectId, options = {}) {
    const object = localObjectForId(objectId);
    if (!object) {
      return false;
    }
    prepareLocalSelectionCommit?.({ object, options });
    const previousSelectionState = captureInspectorSelectionState();
    if (object.pageId && object.pageId !== state.pageId) {
      state.pageId = object.pageId;
      seedExpanded(state.pageId);
    }
    clearSelectionHitCycle();
    const selectedLayerTreeId = layerTreeLocalId(object.id);
    selectionController.commit({
      targetKind: 'local',
      activeLocalObjectId: object.id,
      selectedLayerTreeId,
      pendingScrollNodeId: options.scroll === false ? null : selectedLayerTreeId,
    });
    rememberSingleTextSelection?.({ kind: 'local', targetId: object.id });
    const layerTree = options.skipLayerTree === true ? null : buildLayerTreeForPage(currentPage());
    if (options.skipLayerTree !== true) {
      expandLayerSelectionTrail(layerTree, state.selectedLayerTreeId);
    }
    const selectedLayerRowVisible = !!el.sidebarPanel?.querySelector?.(
      `.layer-row[data-node-id="${selectedLayerTreeId}"], .draw-layer-row[data-node-id="${selectedLayerTreeId}"]`,
    );
    const revealMissingLayerRow = options.skipLayerTree !== true
      && options.revealLayer !== false
      && !selectedLayerRowVisible;
    if (options.render !== false) {
      syncSelectionSurfaces({
        previousSelectionState,
        layerTree,
        renderSidebar: true,
        fullCanvas: true,
      });
    } else {
      syncSelectionSurfaces({
        previousSelectionState,
        layerTree: layerTree || buildLayerTreeForPage(currentPage()),
        renderSidebar: revealMissingLayerRow,
        skipInspector: options.skipInspector === true,
        skipCanvas: true,
      });
    }
    return true;
  }

  function applyLocalObjectCanvasClickSelection(objectId, event = null, options = {}) {
    const object = localObjectForId(objectId);
    const page = currentPage();
    const localLookup = localObjectLookupForPage(page?.id || object?.pageId || state.pageId);
    if (!object || !localObjectSelectableForMove(object, localLookup)) {
      return false;
    }
    const {
      directSelection = false,
      ...selectionOptions
    } = options;
    if (
      event?.shiftKey
      || (!directSelection && (event?.metaKey || event?.ctrlKey))
    ) {
      return toggleLocalObjectCommandSelection([object.id], selectionOptions);
    }
    if (directSelection || !selectedLocalObjectIds().includes(object.id)) {
      return focusLocalObjectSelection(object.id, selectionOptions);
    }
    return true;
  }

  function resolveMixedSelectionEntry(treeId, layerTree, localLookup, options = {}) {
    const layerNode = layerTree?.byId?.get(treeId) || null;
    const fallbackLocalObjectId = localObjectIdFromLayerTreeId(treeId);
    const localObjectId = layerNode?.layerSelectionKind === 'local' || layerNode?.layerLocalObjectId
      ? (layerNode.layerLocalObjectId || layerNode.layerSelectionTargetId || fallbackLocalObjectId)
      : fallbackLocalObjectId;
    if (localObjectId) {
      const object = localObjectForId(localObjectId);
      if (!object || (options.allowNonMovable !== true && !localObjectSelectableForMove(object, localLookup))) {
        return null;
      }
      return {
        kind: 'local',
        treeId,
        targetId: object.id,
        pageId: object.pageId || null,
      };
    }
    const documentId = layerNode?.layerSelectionTargetId || treeId;
    const node = nodeById?.get(documentId) || null;
    if (!node || (options.allowNonMovable !== true && !documentNodeSelectableForMove(node))) {
      return null;
    }
    return {
      kind: 'document',
      treeId,
      targetId: node.id,
      pageId: node.pageId || null,
    };
  }

  function normalizedMixedSelectionEntries(treeIds, layerTree = buildLayerTreeForPage(currentPage()), options = {}) {
    const page = currentPage();
    const localLookup = localObjectLookupForPage(page?.id || state.pageId);
    const entries = [];
    const seen = new Set();
    for (const treeId of treeIds || []) {
      if (!treeId || seen.has(treeId)) {
        continue;
      }
      const entry = resolveMixedSelectionEntry(treeId, layerTree, localLookup, options);
      if (!entry) {
        continue;
      }
      seen.add(treeId);
      entries.push(entry);
    }
    return entries;
  }

  function selectedMixedSceneEntries(layerTree = buildLayerTreeForPage(currentPage()), options = {}) {
    const treeIds = state.selectedLayerTreeIds?.length
      ? state.selectedLayerTreeIds
      : [state.selectedLayerTreeId || state.selectedId || (state.activeLocalObjectId ? layerTreeLocalId(state.activeLocalObjectId) : '')];
    return normalizedMixedSelectionEntries(treeIds, layerTree, {
      ...options,
      allowNonMovable: options.allowNonMovable !== false,
    });
  }

  function selectedMixedSceneEntriesFast(options = {}) {
    const treeIds = state.selectedLayerTreeIds?.length
      ? state.selectedLayerTreeIds
      : [state.selectedLayerTreeId || state.selectedId || (state.activeLocalObjectId ? layerTreeLocalId(state.activeLocalObjectId) : '')];
    const page = currentPage();
    const localLookup = localObjectLookupForPage(page?.id || state.pageId);
    const entries = [];
    const seen = new Set();
    for (const treeId of treeIds) {
      if (!treeId || seen.has(treeId)) {
        continue;
      }
      const entry = resolveMixedSelectionEntry(treeId, null, localLookup, {
        ...options,
        allowNonMovable: options.allowNonMovable !== false,
      });
      if (!entry) {
        // Instance-derived/virtual layer ids need the expanded layer tree to
        // resolve their concrete selection owner. Ordinary document ids and
        // local-object ids never pay this page-wide expansion cost.
        return selectedMixedSceneEntries(buildLayerTreeForPage(page), options);
      }
      seen.add(treeId);
      entries.push(entry);
    }
    return entries;
  }

  function setMixedSceneCommandSelection(treeIds, options = {}) {
    const layerTree = options.layerTree || buildLayerTreeForPage(currentPage());
    const entries = normalizedMixedSelectionEntries(treeIds, layerTree, options);
    if (!entries.length) {
      return false;
    }
    const requestedPrimaryTreeId = options.primaryTreeId || null;
    const currentPrimaryTreeId = state.selectedLayerTreeId || null;
    const primary = (
      entries.find((entry) => entry.treeId === requestedPrimaryTreeId)
      || (options.preservePrimary !== false
        ? entries.find((entry) => entry.treeId === currentPrimaryTreeId)
        : null)
      || entries[0]
    );
    const previousSelectionState = captureInspectorSelectionState();
    if (primary.pageId && primary.pageId !== state.pageId) {
      state.pageId = primary.pageId;
      seedExpanded(state.pageId);
    }
    clearSelectionHitCycle();
    prepareMixedSelectionCommit?.({ entries, primary, options });
    const selection = {
      targetKind: primary.kind === 'local' ? 'local' : 'doc',
      selectedLayerTreeId: primary.treeId,
      selectedLayerTreeIds: entries.map((entry) => entry.treeId),
      layerSelectionAnchorId: options.layerSelectionAnchorId || primary.treeId,
      layerKeyboardNavigationActive: options.layerKeyboardNavigationActive === true,
      pendingScrollNodeId: options.scroll === false ? null : primary.treeId,
      pendingCenterNodeId: options.center === true && primary.kind === 'document'
        ? primary.targetId
        : null,
    };
    if (primary.kind === 'local') {
      selection.activeLocalObjectId = primary.targetId;
    } else {
      selection.selectedId = primary.targetId;
    }
    selectionController.commit(selection);
    if (entries.length === 1) {
      rememberSingleTextSelection?.(primary);
    }
    const entriesToReveal = options.revealSelection === 'primary'
      ? [primary]
      : entries;
    for (const entry of entriesToReveal) {
      if (entry.kind === 'document') {
        expandSelectionTrail(entry.targetId);
      }
      expandLayerSelectionTrail(layerTree, entry.treeId);
    }
    if (options.syncSurfaces !== false) {
      if (options.render !== false) {
        syncSelectionSurfaces({
          previousSelectionState,
          layerTree,
          renderSidebar: options.renderSidebar !== false,
          fullCanvas: options.fullCanvas !== false,
          forceInspector: options.forceInspector === true,
        });
      } else {
        syncSelectionSurfaces({
          previousSelectionState,
          layerTree,
          skipInspector: options.skipInspector === true,
          skipCanvas: true,
        });
      }
    }
    return true;
  }

  function toggleMixedSceneCommandSelection(treeIds, options = {}) {
    const layerTree = options.layerTree || buildLayerTreeForPage(currentPage());
    const currentEntries = normalizedMixedSelectionEntries(state.selectedLayerTreeIds || [], layerTree, options);
    const nextTreeIds = currentEntries.map((entry) => entry.treeId);
    const toggledEntries = normalizedMixedSelectionEntries(treeIds, layerTree, options);
    if (!toggledEntries.length) {
      return false;
    }
    let primaryTreeId = options.primaryTreeId || null;
    for (const entry of toggledEntries) {
      const index = nextTreeIds.indexOf(entry.treeId);
      if (index === -1) {
        nextTreeIds.push(entry.treeId);
        primaryTreeId = entry.treeId;
      } else {
        nextTreeIds.splice(index, 1);
        if (primaryTreeId === entry.treeId || !primaryTreeId) {
          primaryTreeId = nextTreeIds[nextTreeIds.length - 1] || null;
        }
      }
    }
    if (!nextTreeIds.length) {
      return clearEditorSelectionCommand();
    }
    return setMixedSceneCommandSelection(nextTreeIds, {
      ...options,
      layerTree,
      primaryTreeId,
      preservePrimary: false,
    });
  }

  function setLocalObjectCommandSelection(ids, options = {}) {
    const treeIds = (ids || []).map((objectId) => layerTreeLocalId(objectId));
    return setMixedSceneCommandSelection(treeIds, {
      ...options,
      primaryTreeId: treeIds[0] || null,
      preservePrimary: false,
    });
  }

  function toggleLocalObjectCommandSelection(ids, options = {}) {
    const treeIds = (ids || []).map((objectId) => layerTreeLocalId(objectId));
    return toggleMixedSceneCommandSelection(treeIds, options);
  }

  return {
    selectedLocalObjectIds,
    selectedLocalObjectIdSet,
    syncLocalSelectionDom,
    captureInspectorSelectionState,
    inspectorSelectionStateChanged,
    syncSelectionSurfaces,
    focusLocalObjectSelection,
    applyLocalObjectCanvasClickSelection,
    selectedMixedSceneEntries,
    selectedMixedSceneEntriesFast,
    setMixedSceneCommandSelection,
    toggleMixedSceneCommandSelection,
    setLocalObjectCommandSelection,
    toggleLocalObjectCommandSelection,
  };
}

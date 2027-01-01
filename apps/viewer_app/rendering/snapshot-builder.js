/**
 * Snapshot Builder
 *
 * Handles scene snapshot generation for the engine and history.
 * Extracted from viewer-app.js
 */

/**
 * Create snapshot builder with bound context
 */
export function createSnapshotBuilder(context) {
  const {
    nodes,
    nodeById,
    pageById,
    state
  } = context;

  // History Snapshots
  // =================

    function createLocalHistorySnapshot(label = '') {
      return {
        label: String(label || ''),
        nodes: cloneHistoryValue(nodes),
        pages: cloneHistoryValue(data.pages || []),
        localObjects: cloneHistoryValue(state.localObjects || []),
        comments: cloneHistoryValue(state.comments || []),
        rulerGuides: cloneHistoryValue(state.rulerGuides || []),
        selectedId: state.selectedId || null,
        selectedLayerTreeId: state.selectedLayerTreeId || null,
        pageId: state.pageId || null,
      };
    }

    function pushLocalHistorySnapshot(label = '') {
      if (localHistory.applying || localHistory.suppressRecordDepth > 0) {
        return;
      }
      localHistory.undo.push(createLocalHistorySnapshot(label));
      if (localHistory.undo.length > CONST.LOCAL_HISTORY_LIMIT) {
        localHistory.undo.splice(0, localHistory.undo.length - CONST.LOCAL_HISTORY_LIMIT);
      }
      localHistory.redo = [];
    }

    function pushLocalMutationHistorySnapshot(label = '') {
      if (localHistory.applying || localHistory.suppressRecordDepth > 0) {
        return;
      }
      pushLocalHistorySnapshot(label);
    }

    function restoreLocalHistorySnapshot(snapshot) {
      if (!snapshot) {
        return false;
      }
      localHistory.applying = true;
      try {
        nodes.splice(0, nodes.length, ...cloneHistoryValue(snapshot.nodes || []));
        data.pages = cloneHistoryValue(snapshot.pages || []);
        pageById.clear();
        for (const page of data.pages || []) {
          if (page?.id) {
            pageById.set(page.id, page);
          }
        }
        state.localObjects = normalizeLocalObjectsCollection(cloneHistoryValue(snapshot.localObjects || []));
        state.comments = cloneHistoryValue(snapshot.comments || []);
        state.rulerGuides = cloneHistoryValue(snapshot.rulerGuides || []);
        state.activeLocalObjectId = null;
        state.localTextEditor = null;
        state.draftObject = null;
        state.commentComposer = null;
        rebuildNodeCollections();
        state.pageId = snapshot.pageId && pageById.has(snapshot.pageId)
          ? snapshot.pageId
          : (userVisiblePages()[0]?.id || data.pages?.[0]?.id || null);
        state.selectedId = snapshot.selectedId && (nodeById.has(snapshot.selectedId) || pageById.has(snapshot.selectedId))
          ? snapshot.selectedId
          : state.pageId;
        state.selectedLayerTreeId = snapshot.selectedLayerTreeId || null;
        state.selectedLayerTreeIds = state.selectedLayerTreeId ? [state.selectedLayerTreeId] : [];
        syncSceneMetadata();
        clearDerivedNodeCaches();
        buildComponentBrowserEntries();
        layerTreeCacheByPageId.clear();
        sceneGraphView = null;
        persistLocalScene();
        renderSidebarPanel();
        renderInspector();
        renderQuickToolbar();
        renderCanvas(false, {
          preserveSceneDocumentRaster: true,
          preservePendingSceneDocumentRaster: true,
        });
        return true;
      } finally {
        localHistory.applying = false;
      }
    }

  // Realtime Snapshots
  // ==================

    function applyRealtimePagesSnapshot(pagesMap) {
      if (!pagesMap || typeof pagesMap.forEach !== 'function') return false;
      let touched = false;
      applyingRealtimeUpdate = true;
      try {
        pagesMap.forEach((value, key) => {
          if (!key) return;
          touched = applyRealtimePageEntry(key, value) || touched;
        });
      } finally {
        applyingRealtimeUpdate = false;
      }
      if (touched) {
        sortPagesBySortIndex();
      }
      return touched;
    }

    function applyRealtimeNodeSnapshot(nodesMap) {
      if (!nodesMap || typeof nodesMap.forEach !== 'function') return;
      let touched = false;
      applyingRealtimeUpdate = true;
      try {
        nodesMap.forEach((value, key) => {
          if (!key) return;
          applyRealtimeNodeEntry(key, value);
          touched = true;
        });
      } finally {
        applyingRealtimeUpdate = false;
      }
      if (touched) {
        clearDerivedNodeCaches();
        sceneGraphView = null;
      }
    }

  // Public API
  // ==========

  return {
    createHistorySnapshot: createLocalHistorySnapshot,
    pushHistorySnapshot: pushLocalHistorySnapshot,
    pushMutationHistorySnapshot: pushLocalMutationHistorySnapshot,
    restoreSnapshot: restoreLocalHistorySnapshot,
    applyRealtimePagesSnapshot,
    applyRealtimeNodeSnapshot,
  };
}

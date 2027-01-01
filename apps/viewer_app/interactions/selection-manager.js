/**
 * Selection Manager
 *
 * Manages node selection state and selection operations.
 * Extracted from viewer-app.js - Phase 5
 *
 * Manages:
 * - Single and multi-node selection
 * - Selection state (selectedNode, selectedIds)
 * - Selection operations (selectNode, selectParent, selectChildren, etc.)
 * - Marquee selection
 * - Selection hit testing
 * - Selection trails and expansion
 * - Layer tree selection
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create selection manager with bound context
 * @param {Object} context - Viewer context
 * @returns {Object} Public API
 */
export function createSelectionManager(context) {
  const {
    state,
    nodes,
    nodeById,
    pageById,
    data,
    engineHost,
    canvasElements: el,
    // Helper functions
    currentPage,
    pageBounds,
    pageNodeIds,
    scenePointFromClient,
    renderCanvas,
    updateLayerSelectionDom,
    buildLayerTreeForPage,
  } = context;

  /**
   * Get currently selected node
   */
  function selectedNode() {
    return state.selectedId ? nodeById.get(state.selectedId) : null;
  }

  /**
   * Get selected node IDs for commands
   */
  function selectedDocumentCommandIds() {
    return state.selectedId ? [state.selectedId] : [];
  }

  /**
   * Clear selection hit cycle
   */
  function clearSelectionHitCycle() {
    state.selectionHitCycle = null;
  }

  /**
   * Select a single node
   */
  function selectNode(nodeId, options = {}) {
    if (state.selectedId === nodeId && !options.force) {
      return;
    }

    state.selectedId = nodeId;
    state.selectedLayerTreeId = nodeId;
    clearSelectionHitCycle();

    if (!options.skipRender) {
      renderCanvas();
    }

    if (!options.skipLayerUpdate) {
      updateLayerSelectionDom();
    }
  }

  /**
   * Select multiple nodes
   */
  function selectNodes(nodeIds, options = {}) {
    if (!Array.isArray(nodeIds) || nodeIds.length === 0) {
      deselectAll(options);
      return;
    }

    // For now, select the first node (multi-select needs more implementation)
    selectNode(nodeIds[0], options);
  }

  /**
   * Deselect all nodes
   */
  function deselectAll(options = {}) {
    if (!state.selectedId) {
      return;
    }

    state.selectedId = null;
    state.selectedLayerTreeId = null;
    clearSelectionHitCycle();

    if (!options.skipRender) {
      renderCanvas();
    }

    if (!options.skipLayerUpdate) {
      updateLayerSelectionDom();
    }
  }

  /**
   * Toggle node selection state
   */
  function toggleNodeSelection(nodeId, options = {}) {
    if (state.selectedId === nodeId) {
      deselectAll(options);
    } else {
      selectNode(nodeId, options);
    }
  }

  /**
   * Select parent of current selection
   */
  function selectParent(options = {}) {
    const node = selectedNode();
    if (!node || !node.parentId) {
      return false;
    }

    const parent = nodeById.get(node.parentId);
    if (!parent) {
      return false;
    }

    selectNode(parent.id, options);
    return true;
  }

  /**
   * Select children of current selection
   */
  function selectChildren(options = {}) {
    const node = selectedNode();
    if (!node || !node.children || node.children.length === 0) {
      return false;
    }

    // Select first child
    selectNode(node.children[0], options);
    return true;
  }

  /**
   * Select next sibling
   */
  function selectNextSibling(options = {}) {
    const node = selectedNode();
    if (!node || !node.parentId) {
      return false;
    }

    const parent = nodeById.get(node.parentId);
    if (!parent || !parent.children) {
      return false;
    }

    const currentIndex = parent.children.indexOf(node.id);
    if (currentIndex === -1 || currentIndex === parent.children.length - 1) {
      return false;
    }

    selectNode(parent.children[currentIndex + 1], options);
    return true;
  }

  /**
   * Select previous sibling
   */
  function selectPreviousSibling(options = {}) {
    const node = selectedNode();
    if (!node || !node.parentId) {
      return false;
    }

    const parent = nodeById.get(node.parentId);
    if (!parent || !parent.children) {
      return false;
    }

    const currentIndex = parent.children.indexOf(node.id);
    if (currentIndex <= 0) {
      return false;
    }

    selectNode(parent.children[currentIndex - 1], options);
    return true;
  }

  /**
   * Get selection trail (path from root to selected node)
   */
  function selectionTrail(nodeId) {
    const trail = [];
    let currentId = nodeId;

    while (currentId) {
      const node = nodeById.get(currentId);
      if (!node) break;

      trail.unshift(currentId);
      currentId = node.parentId;
    }

    return trail;
  }

  /**
   * Expand selection trail in tree
   */
  function expandSelectionTrail(nodeId) {
    const trail = selectionTrail(nodeId);
    trail.forEach(id => {
      state.expanded.add(id);
    });
  }

  /**
   * Get move marquee world rect
   */
  function moveMarqueeWorldRect(marquee = state.moveMarquee) {
    if (!marquee?.active) {
      return null;
    }
    return utils.normalizeWorldRect(
      marquee.anchorWorldX,
      marquee.anchorWorldY,
      marquee.currentWorldX,
      marquee.currentWorldY,
    );
  }

  /**
   * Get selection candidates for marquee
   */
  function selectionCandidatesForMarquee(rect, page = currentPage()) {
    if (!rect || !page) {
      return [];
    }

    // Get document nodes that intersect marquee
    const candidates = (pageNodeIds.get(page.id) || [])
      .map(nodeId => nodeById.get(nodeId))
      .filter(node => {
        if (!node || node.visible === false) return false;

        const nodeRect = {
          x: node.x || 0,
          y: node.y || 0,
          width: node.width || 0,
          height: node.height || 0,
        };

        return utils.rectsIntersect(nodeRect, rect);
      })
      .map(node => ({
        kind: 'document',
        id: node.id,
        node,
        rect: {
          x: node.x || 0,
          y: node.y || 0,
          width: node.width || 0,
          height: node.height || 0,
        },
      }));

    return candidates;
  }

  /**
   * Get best selection candidate for marquee
   */
  function bestSelectionCandidateForMarquee(rect, page = currentPage()) {
    const candidates = selectionCandidatesForMarquee(rect, page);
    if (candidates.length === 0) {
      return null;
    }

    // Return smallest candidate (most specific)
    return candidates.reduce((best, candidate) => {
      if (!best) return candidate;

      const bestArea = (best.rect.width || 0) * (best.rect.height || 0);
      const candidateArea = (candidate.rect.width || 0) * (candidate.rect.height || 0);

      return candidateArea < bestArea ? candidate : best;
    }, null);
  }

  /**
   * Apply move marquee selection
   */
  function applyMoveMarqueeSelection(rect, event = null) {
    const candidate = bestSelectionCandidateForMarquee(rect);
    if (candidate && candidate.id) {
      selectNode(candidate.id, { skipLayerUpdate: false });
    } else {
      deselectAll();
    }
  }

  /**
   * Start move marquee
   */
  function startMoveMarquee(event) {
    const point = scenePointFromClient(event.clientX, event.clientY);
    state.moveMarquee = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      anchorWorldX: point.worldX,
      anchorWorldY: point.worldY,
      currentWorldX: point.worldX,
      currentWorldY: point.worldY,
      active: false,
    };
    el.viewport.setPointerCapture(event.pointerId);
    return true;
  }

  /**
   * Update move marquee
   */
  function updateMoveMarquee(event) {
    if (!state.moveMarquee) {
      return false;
    }

    const point = scenePointFromClient(event.clientX, event.clientY);
    state.moveMarquee.currentWorldX = point.worldX;
    state.moveMarquee.currentWorldY = point.worldY;

    // Activate marquee after threshold
    const dx = event.clientX - state.moveMarquee.startClientX;
    const dy = event.clientY - state.moveMarquee.startClientY;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance > 5) {
      state.moveMarquee.active = true;
    }

    renderCanvas(false, { skipInspector: true });
    return true;
  }

  /**
   * End move marquee
   */
  function endMoveMarquee(event) {
    if (!state.moveMarquee) {
      return false;
    }

    if (state.moveMarquee.active) {
      const rect = moveMarqueeWorldRect();
      if (rect) {
        applyMoveMarqueeSelection(rect, event);
      }
    }

    state.moveMarquee = null;
    renderCanvas();
    return true;
  }

  /**
   * Cancel move marquee
   */
  function cancelMoveMarquee() {
    if (!state.moveMarquee) {
      return false;
    }

    state.moveMarquee = null;
    renderCanvas();
    return true;
  }

  /**
   * Apply move tool document click selection
   */
  function applyMoveToolDocumentClickSelection(nodeId, event, options = {}) {
    if (!nodeId) {
      deselectAll();
      return;
    }

    const isMultiSelect = event.shiftKey || event.metaKey || event.ctrlKey;

    if (isMultiSelect) {
      // Toggle selection
      toggleNodeSelection(nodeId, options);
    } else {
      // Single select
      selectNode(nodeId, options);
    }
  }

  /**
   * Get selectable document selection ID at client point
   */
  function selectableDocumentSelectionIdAtClientPoint(clientX, clientY, options = {}) {
    const point = scenePointFromClient(clientX, clientY);
    const page = currentPage();
    if (!page) {
      return null;
    }

    // Hit test through engine
    const hit = engineHost?.hitTestNodeAtWorldPoint?.(point.worldX, point.worldY);
    if (hit?.nodeId) {
      const node = nodeById.get(hit.nodeId);
      if (node && node.visible !== false) {
        return node.id;
      }
    }

    return null;
  }

  /**
   * Get direct document selection ID at client point
   */
  function directDocumentSelectionIdAtClientPoint(clientX, clientY, options = {}) {
    return selectableDocumentSelectionIdAtClientPoint(clientX, clientY, options);
  }

  /**
   * Focus document selection
   */
  function focusDocumentSelection(nodeId, options = {}) {
    if (!nodeId) {
      return false;
    }

    selectNode(nodeId, options);

    // Expand selection trail
    if (!options.skipExpand) {
      expandSelectionTrail(nodeId);
    }

    // Scroll into view
    if (!options.skipScroll) {
      state.pendingScrollNodeId = nodeId;
    }

    return true;
  }

  /**
   * Get selection bounds
   */
  function getSelectionBounds() {
    const node = selectedNode();
    if (!node) {
      return null;
    }

    return {
      x: node.x || 0,
      y: node.y || 0,
      width: node.width || 0,
      height: node.height || 0,
    };
  }

  /**
   * Check if node is selected
   */
  function isNodeSelected(nodeId) {
    return state.selectedId === nodeId;
  }

  /**
   * Select all nodes on current page
   */
  function selectAll(options = {}) {
    const page = currentPage();
    if (!page) {
      return false;
    }

    const allNodeIds = pageNodeIds.get(page.id) || [];
    if (allNodeIds.length === 0) {
      return false;
    }

    // Select first node for now (full multi-select needs more work)
    selectNode(allNodeIds[0], options);
    return true;
  }

  // Public API
  return {
    // Basic selection operations
    selectedNode,
    selectedDocumentCommandIds,
    selectNode,
    selectNodes,
    deselectAll,
    toggleNodeSelection,
    isNodeSelected,
    selectAll,

    // Navigation
    selectParent,
    selectChildren,
    selectNextSibling,
    selectPreviousSibling,

    // Selection trail
    selectionTrail,
    expandSelectionTrail,

    // Marquee selection
    startMoveMarquee,
    updateMoveMarquee,
    endMoveMarquee,
    cancelMoveMarquee,
    moveMarqueeWorldRect,
    selectionCandidatesForMarquee,
    bestSelectionCandidateForMarquee,
    applyMoveMarqueeSelection,

    // Selection hit testing
    selectableDocumentSelectionIdAtClientPoint,
    directDocumentSelectionIdAtClientPoint,
    applyMoveToolDocumentClickSelection,

    // Focus and bounds
    focusDocumentSelection,
    getSelectionBounds,

    // Helpers
    clearSelectionHitCycle,
  };
}

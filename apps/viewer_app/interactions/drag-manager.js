/**
 * Drag Manager
 *
 * Manages drag operations: move, resize, ruler guides.
 * Extracted from viewer-app.js - Phase 5
 *
 * Manages:
 * - Node dragging (move operations)
 * - Resize handle dragging
 * - Ruler guide dragging
 * - Drag constraints (shift, alt modifiers)
 * - Drag state management
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create drag manager with bound context
 * @param {Object} context - Viewer context
 * @returns {Object} Public API
 */
export function createDragManager(context) {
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
    selectedNode,
    scenePointFromClient,
    renderCanvas,
    updateSceneTransform,
  } = context;

  /**
   * Check if currently dragging
   */
  function isDragging() {
    return !!state.dragging;
  }

  /**
   * Get current drag state
   */
  function getDragState() {
    return state.dragging;
  }

  /**
   * Start node drag operation
   */
  function startNodeDrag(event, nodeId = state.selectedId) {
    if (!nodeId) {
      return false;
    }

    const node = nodeById.get(nodeId);
    if (!node) {
      return false;
    }

    const point = scenePointFromClient(event.clientX, event.clientY);

    state.dragging = {
      type: 'node',
      pointerId: event.pointerId,
      nodeId: nodeId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWorldX: point.worldX,
      startWorldY: point.worldY,
      currentWorldX: point.worldX,
      currentWorldY: point.worldY,
      startNodeX: node.x || 0,
      startNodeY: node.y || 0,
      deltaX: 0,
      deltaY: 0,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
    };

    el.viewport.classList.add('is-dragging');
    el.viewport.setPointerCapture(event.pointerId);
    return true;
  }

  /**
   * Update drag position
   */
  function updateDrag(event) {
    if (!state.dragging) {
      return false;
    }

    const point = scenePointFromClient(event.clientX, event.clientY);

    state.dragging.currentWorldX = point.worldX;
    state.dragging.currentWorldY = point.worldY;
    state.dragging.deltaX = point.worldX - state.dragging.startWorldX;
    state.dragging.deltaY = point.worldY - state.dragging.startWorldY;
    state.dragging.shiftKey = event.shiftKey;
    state.dragging.altKey = event.altKey;
    state.dragging.metaKey = event.metaKey;

    // Apply constraints
    if (state.dragging.shiftKey && state.dragging.type === 'node') {
      // Constrain to axis
      if (Math.abs(state.dragging.deltaX) > Math.abs(state.dragging.deltaY)) {
        state.dragging.deltaY = 0;
      } else {
        state.dragging.deltaX = 0;
      }
    }

    // Update node position (temp preview)
    if (state.dragging.type === 'node' && state.dragging.nodeId) {
      const node = nodeById.get(state.dragging.nodeId);
      if (node) {
        node.x = state.dragging.startNodeX + state.dragging.deltaX;
        node.y = state.dragging.startNodeY + state.dragging.deltaY;
      }
    }

    renderCanvas(false, { skipInspector: true });
    return true;
  }

  /**
   * End drag operation
   */
  function endDrag(event) {
    if (!state.dragging) {
      return false;
    }

    const dragType = state.dragging.type;
    const nodeId = state.dragging.nodeId;
    const deltaX = state.dragging.deltaX;
    const deltaY = state.dragging.deltaY;

    // Finalize node position
    if (dragType === 'node' && nodeId) {
      const node = nodeById.get(nodeId);
      if (node && (deltaX !== 0 || deltaY !== 0)) {
        // Position already updated during drag
        // Could add to history here
      }
    }

    state.dragging = null;
    el.viewport.classList.remove('is-dragging');

    if (event?.pointerId) {
      try {
        el.viewport.releasePointerCapture(event.pointerId);
      } catch (e) {
        // Ignore if already released
      }
    }

    renderCanvas();
    return true;
  }

  /**
   * Cancel drag operation
   */
  function cancelDrag() {
    if (!state.dragging) {
      return false;
    }

    // Restore original position
    if (state.dragging.type === 'node' && state.dragging.nodeId) {
      const node = nodeById.get(state.dragging.nodeId);
      if (node) {
        node.x = state.dragging.startNodeX;
        node.y = state.dragging.startNodeY;
      }
    }

    state.dragging = null;
    el.viewport.classList.remove('is-dragging');

    renderCanvas();
    return true;
  }

  /**
   * Start resize handle drag
   */
  function startResizeDrag(event, handle, nodeId = state.selectedId) {
    if (!nodeId || !handle) {
      return false;
    }

    const node = nodeById.get(nodeId);
    if (!node) {
      return false;
    }

    const point = scenePointFromClient(event.clientX, event.clientY);

    state.dragging = {
      type: 'resize',
      pointerId: event.pointerId,
      nodeId: nodeId,
      handle: handle,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWorldX: point.worldX,
      startWorldY: point.worldY,
      currentWorldX: point.worldX,
      currentWorldY: point.worldY,
      startNodeX: node.x || 0,
      startNodeY: node.y || 0,
      startNodeWidth: node.width || 0,
      startNodeHeight: node.height || 0,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
    };

    el.viewport.classList.add('is-dragging');
    el.viewport.setPointerCapture(event.pointerId);
    return true;
  }

  /**
   * Update resize drag
   */
  function updateResizeDrag(event) {
    if (!state.dragging || state.dragging.type !== 'resize') {
      return false;
    }

    const point = scenePointFromClient(event.clientX, event.clientY);
    const drag = state.dragging;

    drag.currentWorldX = point.worldX;
    drag.currentWorldY = point.worldY;
    drag.shiftKey = event.shiftKey;
    drag.altKey = event.altKey;

    const deltaX = point.worldX - drag.startWorldX;
    const deltaY = point.worldY - drag.startWorldY;

    const node = nodeById.get(drag.nodeId);
    if (!node) {
      return false;
    }

    // Apply resize based on handle
    const handle = drag.handle;
    let newX = drag.startNodeX;
    let newY = drag.startNodeY;
    let newWidth = drag.startNodeWidth;
    let newHeight = drag.startNodeHeight;

    // Handle resize logic based on handle position
    if (handle.includes('e')) {
      newWidth = drag.startNodeWidth + deltaX;
    }
    if (handle.includes('w')) {
      newX = drag.startNodeX + deltaX;
      newWidth = drag.startNodeWidth - deltaX;
    }
    if (handle.includes('s')) {
      newHeight = drag.startNodeHeight + deltaY;
    }
    if (handle.includes('n')) {
      newY = drag.startNodeY + deltaY;
      newHeight = drag.startNodeHeight - deltaY;
    }

    // Apply constraints
    if (drag.shiftKey) {
      // Maintain aspect ratio
      const aspectRatio = drag.startNodeWidth / drag.startNodeHeight;
      if (handle.includes('e') || handle.includes('w')) {
        newHeight = newWidth / aspectRatio;
      } else if (handle.includes('n') || handle.includes('s')) {
        newWidth = newHeight * aspectRatio;
      }
    }

    // Apply minimum size
    newWidth = Math.max(newWidth, 1);
    newHeight = Math.max(newHeight, 1);

    // Update node
    node.x = newX;
    node.y = newY;
    node.width = newWidth;
    node.height = newHeight;

    renderCanvas(false, { skipInspector: true });
    return true;
  }

  /**
   * Start ruler guide drag
   */
  function startRulerGuideDrag(event, guideId) {
    const guide = state.rulerGuides.find(g => g.id === guideId);
    if (!guide) {
      return false;
    }

    const point = scenePointFromClient(event.clientX, event.clientY);

    state.dragging = {
      type: 'ruler-guide',
      pointerId: event.pointerId,
      guideId: guideId,
      axis: guide.axis,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWorldX: point.worldX,
      startWorldY: point.worldY,
      startValue: guide.value,
    };

    el.viewport.setPointerCapture(event.pointerId);
    return true;
  }

  /**
   * Update ruler guide drag
   */
  function updateRulerGuideDrag(event) {
    if (!state.dragging || state.dragging.type !== 'ruler-guide') {
      return false;
    }

    const point = scenePointFromClient(event.clientX, event.clientY);
    const drag = state.dragging;

    const guide = state.rulerGuides.find(g => g.id === drag.guideId);
    if (!guide) {
      return false;
    }

    // Update guide position
    if (drag.axis === 'horizontal') {
      guide.value = point.worldY;
    } else {
      guide.value = point.worldX;
    }

    renderCanvas(false, { skipInspector: true });
    return true;
  }

  /**
   * Get drag delta
   */
  function getDragDelta() {
    if (!state.dragging) {
      return { deltaX: 0, deltaY: 0 };
    }

    return {
      deltaX: state.dragging.deltaX || 0,
      deltaY: state.dragging.deltaY || 0,
    };
  }

  /**
   * Check if drag should start based on distance threshold
   */
  function shouldActivateDrag(threshold = 5) {
    if (!state.dragging) {
      return false;
    }

    const dx = (state.dragging.currentWorldX || 0) - (state.dragging.startWorldX || 0);
    const dy = (state.dragging.currentWorldY || 0) - (state.dragging.startWorldY || 0);
    const distance = Math.sqrt(dx * dx + dy * dy);

    return distance > threshold;
  }

  // Public API
  return {
    // Drag state
    isDragging,
    getDragState,
    getDragDelta,
    shouldActivateDrag,

    // Node drag
    startNodeDrag,
    updateDrag,
    endDrag,
    cancelDrag,

    // Resize drag
    startResizeDrag,
    updateResizeDrag,

    // Ruler guide drag
    startRulerGuideDrag,
    updateRulerGuideDrag,
  };
}

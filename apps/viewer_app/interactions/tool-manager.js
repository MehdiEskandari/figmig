/**
 * Tool Manager
 *
 * Manages drawing and editing tools.
 * Extracted from viewer-app.js - Phase 5
 *
 * Manages:
 * - Tool activation and state
 * - Tool implementations (move, frame, shape, pen, text, etc.)
 * - Tool mouse event handling
 * - Tool cursors and options
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create tool manager with bound context
 * @param {Object} context - Viewer context
 * @returns {Object} Public API
 */
export function createToolManager(context) {
  const {
    state,
    nodes,
    nodeById,
    pageById,
    data,
    canvasElements: el,
    // Interaction managers
    selectionManager,
    dragManager,
    cameraController,
    // Helper functions
    currentPage,
    selectedNode,
    scenePointFromClient,
    renderCanvas,
  } = context;

  /**
   * Get active tool
   */
  function getActiveTool() {
    return state.activeTool || 'move';
  }

  /**
   * Get active move tool variant
   */
  function getActiveMoveTool() {
    return state.activeMoveTool || 'pointer';
  }

  /**
   * Activate tool
   */
  function activateTool(toolName, options = {}) {
    if (state.activeTool === toolName && !options.force) {
      return false;
    }

    // Deactivate current tool
    deactivateTool();

    // Set new tool
    state.activeTool = toolName;

    // Tool-specific activation
    switch (toolName) {
      case 'move':
        state.activeMoveTool = options.moveTool || 'pointer';
        break;
      case 'frame':
      case 'rectangle':
      case 'ellipse':
      case 'line':
      case 'arrow':
      case 'polygon':
      case 'star':
      case 'pen':
      case 'text':
      case 'comment':
        // Shape tools ready
        break;
      case 'hand':
        // Pan tool
        break;
    }

    if (!options.skipRender) {
      renderCanvas();
    }

    return true;
  }

  /**
   * Deactivate current tool
   */
  function deactivateTool() {
    // Tool-specific cleanup
    const currentTool = state.activeTool;

    switch (currentTool) {
      case 'pen':
        // Cancel any active pen path
        break;
      case 'text':
        // Commit any active text edit
        break;
    }

    return true;
  }

  /**
   * Handle tool mouse down
   */
  function handleToolMouseDown(event) {
    const tool = getActiveTool();

    switch (tool) {
      case 'move':
        return handleMoveToolMouseDown(event);
      case 'frame':
      case 'rectangle':
      case 'ellipse':
      case 'line':
      case 'arrow':
        return handleShapeToolMouseDown(event, tool);
      case 'pen':
        return handlePenToolMouseDown(event);
      case 'text':
        return handleTextToolMouseDown(event);
      case 'comment':
        return handleCommentToolMouseDown(event);
      case 'hand':
        return handleHandToolMouseDown(event);
      default:
        return false;
    }
  }

  /**
   * Handle tool mouse move
   */
  function handleToolMouseMove(event) {
    const tool = getActiveTool();

    switch (tool) {
      case 'move':
        return handleMoveToolMouseMove(event);
      case 'frame':
      case 'rectangle':
      case 'ellipse':
      case 'line':
      case 'arrow':
        return handleShapeToolMouseMove(event, tool);
      case 'pen':
        return handlePenToolMouseMove(event);
      case 'text':
        return handleTextToolMouseMove(event);
      default:
        return false;
    }
  }

  /**
   * Handle tool mouse up
   */
  function handleToolMouseUp(event) {
    const tool = getActiveTool();

    switch (tool) {
      case 'move':
        return handleMoveToolMouseUp(event);
      case 'frame':
      case 'rectangle':
      case 'ellipse':
      case 'line':
      case 'arrow':
        return handleShapeToolMouseUp(event, tool);
      case 'pen':
        return handlePenToolMouseUp(event);
      case 'text':
        return handleTextToolMouseUp(event);
      case 'comment':
        return handleCommentToolMouseUp(event);
      case 'hand':
        return handleHandToolMouseUp(event);
      default:
        return false;
    }
  }

  /**
   * Move tool: mouse down
   */
  function handleMoveToolMouseDown(event) {
    const moveTool = getActiveMoveTool();

    if (moveTool === 'hand') {
      // Pan viewport
      if (cameraController) {
        cameraController.startViewportPan(event);
      }
      return true;
    }

    // Pointer/selection mode
    if (selectionManager && dragManager) {
      const nodeId = selectionManager.selectableDocumentSelectionIdAtClientPoint(
        event.clientX,
        event.clientY
      );

      if (nodeId) {
        // Select and start drag
        selectionManager.applyMoveToolDocumentClickSelection(nodeId, event);
        dragManager.startNodeDrag(event, nodeId);
      } else {
        // Start marquee
        selectionManager.startMoveMarquee(event);
      }
    }

    return true;
  }

  /**
   * Move tool: mouse move
   */
  function handleMoveToolMouseMove(event) {
    if (dragManager?.isDragging()) {
      return dragManager.updateDrag(event);
    }

    if (state.moveMarquee) {
      return selectionManager?.updateMoveMarquee(event);
    }

    return false;
  }

  /**
   * Move tool: mouse up
   */
  function handleMoveToolMouseUp(event) {
    if (dragManager?.isDragging()) {
      return dragManager.endDrag(event);
    }

    if (state.moveMarquee) {
      return selectionManager?.endMoveMarquee(event);
    }

    return false;
  }

  /**
   * Shape tool: mouse down
   */
  function handleShapeToolMouseDown(event, shapeTool) {
    const point = scenePointFromClient(event.clientX, event.clientY);

    // Start shape creation
    state.shapeCreation = {
      tool: shapeTool,
      pointerId: event.pointerId,
      startWorldX: point.worldX,
      startWorldY: point.worldY,
      currentWorldX: point.worldX,
      currentWorldY: point.worldY,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
    };

    el.viewport.setPointerCapture(event.pointerId);
    return true;
  }

  /**
   * Shape tool: mouse move
   */
  function handleShapeToolMouseMove(event, shapeTool) {
    if (!state.shapeCreation) {
      return false;
    }

    const point = scenePointFromClient(event.clientX, event.clientY);

    state.shapeCreation.currentWorldX = point.worldX;
    state.shapeCreation.currentWorldY = point.worldY;
    state.shapeCreation.shiftKey = event.shiftKey;
    state.shapeCreation.altKey = event.altKey;

    renderCanvas(false, { skipInspector: true });
    return true;
  }

  /**
   * Shape tool: mouse up
   */
  function handleShapeToolMouseUp(event, shapeTool) {
    if (!state.shapeCreation) {
      return false;
    }

    const creation = state.shapeCreation;
    state.shapeCreation = null;

    // Calculate shape bounds
    let x = Math.min(creation.startWorldX, creation.currentWorldX);
    let y = Math.min(creation.startWorldY, creation.currentWorldY);
    let width = Math.abs(creation.currentWorldX - creation.startWorldX);
    let height = Math.abs(creation.currentWorldY - creation.startWorldY);

    // Constrain to square/circle with shift
    if (creation.shiftKey) {
      const size = Math.max(width, height);
      width = size;
      height = size;
    }

    // Expand from center with alt
    if (creation.altKey) {
      x = creation.startWorldX - width / 2;
      y = creation.startWorldY - height / 2;
    }

    // Create shape node (simplified - would need full implementation)
    if (width > 1 && height > 1) {
      const page = currentPage();
      if (page) {
        const newNode = {
          id: `local-${Date.now()}-${Math.random()}`,
          type: shapeTool === 'frame' ? 'FRAME' : 'RECTANGLE',
          name: shapeTool.charAt(0).toUpperCase() + shapeTool.slice(1),
          x,
          y,
          width,
          height,
          fills: [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8, a: 1 } }],
          visible: true,
        };

        // Would add to local objects here
        state.localObjects = state.localObjects || [];
        state.localObjects.push({
          id: newNode.id,
          pageId: page.id,
          type: 'shape',
          data: newNode,
        });

        // Select new shape
        if (selectionManager) {
          selectionManager.selectNode(newNode.id);
        }
      }
    }

    renderCanvas();
    return true;
  }

  /**
   * Pen tool: mouse down
   */
  function handlePenToolMouseDown(event) {
    const point = scenePointFromClient(event.clientX, event.clientY);

    if (!state.penPath) {
      // Start new path
      state.penPath = {
        points: [{ x: point.worldX, y: point.worldY }],
        closed: false,
      };
    } else {
      // Add point to existing path
      state.penPath.points.push({ x: point.worldX, y: point.worldY });
    }

    renderCanvas(false, { skipInspector: true });
    return true;
  }

  /**
   * Pen tool: mouse move
   */
  function handlePenToolMouseMove(event) {
    // Update preview point
    return false;
  }

  /**
   * Pen tool: mouse up
   */
  function handlePenToolMouseUp(event) {
    return false;
  }

  /**
   * Text tool: mouse down
   */
  function handleTextToolMouseDown(event) {
    const point = scenePointFromClient(event.clientX, event.clientY);

    // Create text node at click point
    const page = currentPage();
    if (page) {
      const newNode = {
        id: `local-text-${Date.now()}`,
        type: 'TEXT',
        name: 'Text',
        x: point.worldX,
        y: point.worldY,
        width: 200,
        height: 40,
        characters: 'Text',
        visible: true,
      };

      state.localObjects = state.localObjects || [];
      state.localObjects.push({
        id: newNode.id,
        pageId: page.id,
        type: 'text',
        data: newNode,
      });

      if (selectionManager) {
        selectionManager.selectNode(newNode.id);
      }

      renderCanvas();
    }

    return true;
  }

  /**
   * Text tool: mouse move
   */
  function handleTextToolMouseMove(event) {
    return false;
  }

  /**
   * Text tool: mouse up
   */
  function handleTextToolMouseUp(event) {
    return false;
  }

  /**
   * Comment tool: mouse down
   */
  function handleCommentToolMouseDown(event) {
    const point = scenePointFromClient(event.clientX, event.clientY);

    // Create comment at click point
    const page = currentPage();
    if (page) {
      const newComment = {
        id: `comment-${Date.now()}`,
        pageId: page.id,
        x: point.worldX,
        y: point.worldY,
        text: '',
        resolved: false,
      };

      state.comments = state.comments || [];
      state.comments.push(newComment);
      state.activeCommentId = newComment.id;

      renderCanvas();
    }

    return true;
  }

  /**
   * Comment tool: mouse up
   */
  function handleCommentToolMouseUp(event) {
    return false;
  }

  /**
   * Hand tool: mouse down
   */
  function handleHandToolMouseDown(event) {
    if (cameraController) {
      cameraController.startViewportPan(event);
    }
    return true;
  }

  /**
   * Hand tool: mouse up
   */
  function handleHandToolMouseUp(event) {
    // Pan handled by camera controller
    return false;
  }

  /**
   * Get tool cursor
   */
  function getToolCursor(toolName = getActiveTool()) {
    switch (toolName) {
      case 'move':
        return getActiveMoveTool() === 'hand' ? 'grab' : 'default';
      case 'hand':
        return 'grab';
      case 'frame':
      case 'rectangle':
      case 'ellipse':
      case 'line':
      case 'arrow':
      case 'polygon':
      case 'star':
        return 'crosshair';
      case 'pen':
        return 'crosshair';
      case 'text':
        return 'text';
      case 'comment':
        return 'crosshair';
      default:
        return 'default';
    }
  }

  /**
   * Check if tool supports shape creation
   */
  function isShapeCreationTool(toolName = getActiveTool()) {
    return ['frame', 'rectangle', 'ellipse', 'line', 'arrow', 'polygon', 'star'].includes(toolName);
  }

  // Public API
  return {
    // Tool state
    getActiveTool,
    getActiveMoveTool,
    activateTool,
    deactivateTool,

    // Event handlers
    handleToolMouseDown,
    handleToolMouseMove,
    handleToolMouseUp,

    // Tool queries
    getToolCursor,
    isShapeCreationTool,
  };
}

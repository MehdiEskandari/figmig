/**
 * Hover Manager
 *
 * Manages hover state and auto-layout hover indicators.
 * Extracted from viewer-app.js - Phase 5
 *
 * Manages:
 * - Node hover state (hoveredNode, setHoveredNode, clearHover)
 * - Auto-layout hover indicators (padding bands, gap highlights)
 * - Hover state updates from client points
 * - Hover equality checks and normalization
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create hover manager with bound context
 * @param {Object} context - Viewer context
 * @returns {Object} Public API
 */
export function createHoverManager(context) {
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
    autoLayoutInfo,
    scenePointFromClient,
    renderCanvas,
  } = context;

  /**
   * Get currently hovered node
   */
  function hoveredNode() {
    return state.hoveredId ? nodeById.get(state.hoveredId) : null;
  }

  /**
   * Set hovered node by ID
   */
  function setHoveredNode(nodeId) {
    if (state.hoveredId === nodeId) {
      return;
    }
    state.hoveredId = nodeId;
    renderCanvas(false, { skipInspector: true });
  }

  /**
   * Clear hover state
   */
  function clearHover() {
    if (!state.hoveredId && !state.autoLayoutHover) {
      return;
    }
    state.hoveredId = null;
    state.autoLayoutHover = null;
    renderCanvas(false, { skipInspector: true });
  }

  /**
   * Hover node at client point
   */
  function hoverNodeAtClientPoint(clientX, clientY) {
    const point = scenePointFromClient(clientX, clientY);
    const page = currentPage();
    if (!page) {
      return null;
    }

    // Hit test through engine
    const hit = engineHost?.hitTestNodeAtWorldPoint?.(point.worldX, point.worldY);
    if (hit?.nodeId) {
      const node = nodeById.get(hit.nodeId);
      if (node) {
        setHoveredNode(node.id);
        return { id: node.id, node };
      }
    }

    clearHover();
    return null;
  }

  /**
   * Normalize auto-layout hover state
   */
  function normalizeAutoLayoutHover(nextHover) {
    if (!nextHover || !nextHover.nodeId) {
      return null;
    }
    return {
      nodeId: nextHover.nodeId,
      kind: nextHover.kind || 'padding',
      side: nextHover.side || null,
      gapIndex: typeof nextHover.gapIndex === 'number' ? nextHover.gapIndex : null,
    };
  }

  /**
   * Check if two auto-layout hover states are equal
   */
  function autoLayoutHoverStatesEqual(left, right) {
    if (!left && !right) return true;
    if (!left || !right) return false;
    return left.nodeId === right.nodeId
      && left.kind === right.kind
      && left.side === right.side
      && left.gapIndex === right.gapIndex;
  }

  /**
   * Set auto-layout hover state
   */
  function setAutoLayoutHover(nextHover) {
    const normalized = normalizeAutoLayoutHover(nextHover);
    if (autoLayoutHoverStatesEqual(state.autoLayoutHover, normalized)) {
      return;
    }
    state.autoLayoutHover = normalized;
    renderCanvas(false, { skipInspector: true });
  }

  /**
   * Clear auto-layout hover
   */
  function clearAutoLayoutHover() {
    if (!state.autoLayoutHover) {
      return;
    }
    state.autoLayoutHover = null;
    renderCanvas(false, { skipInspector: true });
  }

  /**
   * Get auto-layout padding hover side at world point
   */
  function autoLayoutPaddingHoverSideAtWorldPoint(node, worldX, worldY) {
    if (!node || node.type !== 'FRAME') {
      return null;
    }

    const layout = autoLayoutInfo(node);
    if (!layout) {
      return null;
    }

    const rect = {
      x: node.x || 0,
      y: node.y || 0,
      width: node.width || 0,
      height: node.height || 0,
    };

    const padding = {
      top: layout.paddingTop || 0,
      right: layout.paddingRight || 0,
      bottom: layout.paddingBottom || 0,
      left: layout.paddingLeft || 0,
    };

    const threshold = 8; // pixels

    // Check each padding band
    const bands = {
      top: {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: Math.max(padding.top, threshold),
      },
      bottom: {
        x: rect.x,
        y: rect.y + rect.height - Math.max(padding.bottom, threshold),
        width: rect.width,
        height: Math.max(padding.bottom, threshold),
      },
      left: {
        x: rect.x,
        y: rect.y,
        width: Math.max(padding.left, threshold),
        height: rect.height,
      },
      right: {
        x: rect.x + rect.width - Math.max(padding.right, threshold),
        y: rect.y,
        width: Math.max(padding.right, threshold),
        height: rect.height,
      },
    };

    for (const [side, band] of Object.entries(bands)) {
      if (
        worldX >= band.x &&
        worldX <= band.x + band.width &&
        worldY >= band.y &&
        worldY <= band.y + band.height
      ) {
        return side;
      }
    }

    return null;
  }

  /**
   * Get auto-layout gap hover at world point
   */
  function autoLayoutGapHoverAtWorldPoint(node, worldX, worldY, layout = autoLayoutInfo(node)) {
    if (!node || !layout || node.type !== 'FRAME') {
      return null;
    }

    const isHorizontal = layout.layoutMode === 'HORIZONTAL';
    const gap = layout.itemSpacing || 0;
    const threshold = 8;

    // Get children positions
    const children = (node.children || [])
      .map(childId => nodeById.get(childId))
      .filter(child => child && child.visible !== false);

    for (let i = 0; i < children.length - 1; i++) {
      const child = children[i];
      const nextChild = children[i + 1];

      if (!child || !nextChild) continue;

      const childEnd = isHorizontal
        ? (child.x || 0) + (child.width || 0)
        : (child.y || 0) + (child.height || 0);

      const nextStart = isHorizontal
        ? (nextChild.x || 0)
        : (nextChild.y || 0);

      const gapStart = childEnd;
      const gapEnd = nextStart;
      const gapMid = (gapStart + gapEnd) / 2;

      if (isHorizontal) {
        if (
          worldX >= gapMid - threshold / 2 &&
          worldX <= gapMid + threshold / 2 &&
          worldY >= (node.y || 0) &&
          worldY <= (node.y || 0) + (node.height || 0)
        ) {
          return { gapIndex: i };
        }
      } else {
        if (
          worldY >= gapMid - threshold / 2 &&
          worldY <= gapMid + threshold / 2 &&
          worldX >= (node.x || 0) &&
          worldX <= (node.x || 0) + (node.width || 0)
        ) {
          return { gapIndex: i };
        }
      }
    }

    return null;
  }

  /**
   * Get auto-layout canvas hover at world point
   */
  function autoLayoutCanvasHoverAtWorldPoint(node, worldX, worldY) {
    if (!node || node.type !== 'FRAME') {
      return null;
    }

    const layout = autoLayoutInfo(node);
    if (!layout) {
      return null;
    }

    // Check padding hover
    const paddingSide = autoLayoutPaddingHoverSideAtWorldPoint(node, worldX, worldY);
    if (paddingSide) {
      return {
        nodeId: node.id,
        kind: 'padding',
        side: paddingSide,
      };
    }

    // Check gap hover
    const gapHover = autoLayoutGapHoverAtWorldPoint(node, worldX, worldY, layout);
    if (gapHover) {
      return {
        nodeId: node.id,
        kind: 'gap',
        gapIndex: gapHover.gapIndex,
      };
    }

    return null;
  }

  /**
   * Update auto-layout hover from client point
   */
  function updateAutoLayoutHoverFromClientPoint(clientX, clientY) {
    const point = scenePointFromClient(clientX, clientY);
    const selectedNode = state.selectedId ? nodeById.get(state.selectedId) : null;

    if (selectedNode && selectedNode.type === 'FRAME') {
      const layout = autoLayoutInfo(selectedNode);
      if (layout) {
        const hover = autoLayoutCanvasHoverAtWorldPoint(selectedNode, point.worldX, point.worldY);
        setAutoLayoutHover(hover);
        return;
      }
    }

    clearAutoLayoutHover();
  }

  /**
   * Get auto-layout hover from inspector target
   */
  function autoLayoutHoverFromInspectorTarget(target) {
    if (!target || !target.nodeId) {
      return null;
    }

    const node = nodeById.get(target.nodeId);
    if (!node || node.type !== 'FRAME') {
      return null;
    }

    const layout = autoLayoutInfo(node);
    if (!layout) {
      return null;
    }

    // Construct hover state from inspector target
    if (target.kind === 'padding' && target.side) {
      return {
        nodeId: node.id,
        kind: 'padding',
        side: target.side,
      };
    }

    if (target.kind === 'gap' && typeof target.gapIndex === 'number') {
      return {
        nodeId: node.id,
        kind: 'gap',
        gapIndex: target.gapIndex,
      };
    }

    return null;
  }

  /**
   * Get auto-layout gap highlight rects
   */
  function autoLayoutGapHighlightRects(node, layout = autoLayoutInfo(node)) {
    if (!node || !layout || node.type !== 'FRAME') {
      return [];
    }

    const isHorizontal = layout.layoutMode === 'HORIZONTAL';
    const gap = layout.itemSpacing || 0;
    const rects = [];

    const children = (node.children || [])
      .map(childId => nodeById.get(childId))
      .filter(child => child && child.visible !== false);

    for (let i = 0; i < children.length - 1; i++) {
      const child = children[i];
      const nextChild = children[i + 1];

      if (!child || !nextChild) continue;

      if (isHorizontal) {
        const x = (child.x || 0) + (child.width || 0);
        const width = (nextChild.x || 0) - x;
        rects.push({
          x,
          y: node.y || 0,
          width,
          height: node.height || 0,
          gapIndex: i,
        });
      } else {
        const y = (child.y || 0) + (child.height || 0);
        const height = (nextChild.y || 0) - y;
        rects.push({
          x: node.x || 0,
          y,
          width: node.width || 0,
          height,
          gapIndex: i,
        });
      }
    }

    return rects;
  }

  /**
   * Get auto-layout chrome for selected node
   */
  function autoLayoutChromeForSelectedNode(node, worldRect = null) {
    if (!node || node.type !== 'FRAME') {
      return null;
    }

    const layout = autoLayoutInfo(node);
    if (!layout) {
      return null;
    }

    const rect = worldRect || {
      x: node.x || 0,
      y: node.y || 0,
      width: node.width || 0,
      height: node.height || 0,
    };

    return {
      nodeId: node.id,
      rect,
      layout,
      paddingBands: {
        top: layout.paddingTop || 0,
        right: layout.paddingRight || 0,
        bottom: layout.paddingBottom || 0,
        left: layout.paddingLeft || 0,
      },
      gaps: autoLayoutGapHighlightRects(node, layout),
    };
  }

  // Public API
  return {
    // Basic hover operations
    hoveredNode,
    setHoveredNode,
    clearHover,
    hoverNodeAtClientPoint,

    // Auto-layout hover
    setAutoLayoutHover,
    clearAutoLayoutHover,
    autoLayoutHoverStatesEqual,
    updateAutoLayoutHoverFromClientPoint,
    autoLayoutHoverFromInspectorTarget,

    // Auto-layout hover detection
    autoLayoutPaddingHoverSideAtWorldPoint,
    autoLayoutGapHoverAtWorldPoint,
    autoLayoutCanvasHoverAtWorldPoint,

    // Auto-layout chrome
    autoLayoutGapHighlightRects,
    autoLayoutChromeForSelectedNode,
  };
}

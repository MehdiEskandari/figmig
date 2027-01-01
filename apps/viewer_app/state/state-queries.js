/**
 * State query functions - read-only operations that derive values from state
 * These functions accept state and other dependencies as parameters
 */

/**
 * Get the currently selected node
 * @param {Object} state - Application state
 * @param {Map} nodeById - Node lookup map
 * @returns {Object|null} Selected node or null
 */
export function getSelectedNode(state, nodeById) {
  return nodeById.get(state.selectedId) || null;
}

/**
 * Get the currently hovered node
 * @param {Object} state - Application state
 * @param {Map} nodeById - Node lookup map
 * @returns {Object|null} Hovered node or null
 */
export function getHoveredNode(state, nodeById) {
  return nodeById.get(state.hoveredId) || null;
}

/**
 * Get the current page node
 * @param {Object} state - Application state
 * @param {Map} nodeById - Node lookup map
 * @returns {Object|null} Current page or null
 */
export function getCurrentPage(state, nodeById) {
  return nodeById.get(state.pageId) || null;
}

/**
 * Get node by ID
 * @param {string} nodeId - Node ID
 * @param {Map} nodeById - Node lookup map
 * @returns {Object|null} Node or null
 */
export function getNodeById(nodeId, nodeById) {
  return nodeById.get(nodeId) || null;
}

/**
 * Check if a node is currently selected
 * @param {string} nodeId - Node ID to check
 * @param {Object} state - Application state
 * @returns {boolean} True if node is selected
 */
export function isNodeSelected(nodeId, state) {
  return state.selectedId === nodeId;
}

/**
 * Check if a node is currently hovered
 * @param {string} nodeId - Node ID to check
 * @param {Object} state - Application state
 * @returns {boolean} True if node is hovered
 */
export function isNodeHovered(nodeId, state) {
  return state.hoveredId === nodeId;
}

/**
 * Check if a node is expanded in the layers tree
 * @param {string} nodeId - Node ID to check
 * @param {Object} state - Application state
 * @returns {boolean} True if node is expanded
 */
export function isNodeExpanded(nodeId, state) {
  return state.expanded.has(nodeId);
}

/**
 * Check if a component is expanded in the assets panel
 * @param {string} componentId - Component ID to check
 * @param {Object} state - Application state
 * @returns {boolean} True if component is expanded
 */
export function isComponentExpanded(componentId, state) {
  return state.componentExpanded.has(componentId);
}

/**
 * Get the active tool
 * @param {Object} state - Application state
 * @returns {string} Active tool name
 */
export function getActiveTool(state) {
  return state.activeTool || 'move';
}

/**
 * Check if vector editing mode is active
 * @param {Object} state - Application state
 * @returns {boolean} True if in vector edit mode
 */
export function isVectorEditMode(state) {
  return state.vectorEditNodeId !== null;
}

/**
 * Get the vector edit node
 * @param {Object} state - Application state
 * @param {Map} nodeById - Node lookup map
 * @returns {Object|null} Vector edit node or null
 */
export function getVectorEditNode(state, nodeById) {
  return state.vectorEditNodeId ? nodeById.get(state.vectorEditNodeId) || null : null;
}

/**
 * Check if UI is minimized
 * @param {Object} state - Application state
 * @returns {boolean} True if UI is minimized
 */
export function isUIMinimized(state) {
  return !!state.uiMinimized;
}

/**
 * Get viewport state
 * @param {Object} state - Application state
 * @returns {Object} Viewport object
 */
export function getViewport(state) {
  return state.viewport || { pageId: null, fitTargetKey: null, scale: 1, fitScale: 1, panX: 0, panY: 0 };
}

/**
 * Get viewport scale/zoom
 * @param {Object} state - Application state
 * @returns {number} Current scale
 */
export function getViewportScale(state) {
  return state.viewport?.scale || 1;
}

/**
 * Check if rulers are visible
 * @param {Object} state - Application state
 * @returns {boolean} True if rulers are shown
 */
export function areRulersVisible(state) {
  return !!state.showRulers;
}

/**
 * Check if pixel grid is visible
 * @param {Object} state - Application state
 * @returns {boolean} True if pixel grid is shown
 */
export function isPixelGridVisible(state) {
  return !!state.showPixelGrid;
}

/**
 * Check if layout guides are visible
 * @param {Object} state - Application state
 * @returns {boolean} True if layout guides are shown
 */
export function areLayoutGuidesVisible(state) {
  return !!state.showLayoutGuides;
}

/**
 * Get current sidebar tab
 * @param {Object} state - Application state
 * @returns {string} Current tab name
 */
export function getCurrentSidebarTab(state) {
  return state.sidebarTab || 'layers';
}

/**
 * Check if a design section is open
 * @param {string} sectionName - Section name
 * @param {Object} state - Application state
 * @returns {boolean} True if section is open
 */
export function isDesignSectionOpen(sectionName, state) {
  return state.designSectionsOpen?.[sectionName] ?? true;
}

/**
 * Get selected layer tree IDs (multi-selection)
 * @param {Object} state - Application state
 * @returns {Array} Array of selected layer tree IDs
 */
export function getSelectedLayerTreeIds(state) {
  return state.selectedLayerTreeIds || [];
}

/**
 * Check if multi-selection is active
 * @param {Object} state - Application state
 * @returns {boolean} True if multiple layers selected
 */
export function hasMultiSelection(state) {
  return (state.selectedLayerTreeIds || []).length > 1;
}

/**
 * Get local objects (annotations, comments, etc.)
 * @param {Object} state - Application state
 * @returns {Array} Array of local objects
 */
export function getLocalObjects(state) {
  return state.localObjects || [];
}

/**
 * Get active local object
 * @param {Object} state - Application state
 * @returns {Object|null} Active local object or null
 */
export function getActiveLocalObject(state) {
  if (!state.activeLocalObjectId) return null;
  return (state.localObjects || []).find(obj => obj.id === state.activeLocalObjectId) || null;
}

/**
 * Get comments
 * @param {Object} state - Application state
 * @returns {Array} Array of comments
 */
export function getComments(state) {
  return state.comments || [];
}

/**
 * Get active comment
 * @param {Object} state - Application state
 * @returns {Object|null} Active comment or null
 */
export function getActiveComment(state) {
  if (!state.activeCommentId) return null;
  return (state.comments || []).find(comment => comment.id === state.activeCommentId) || null;
}

/**
 * Check if dragging is active
 * @param {Object} state - Application state
 * @returns {boolean} True if currently dragging
 */
export function isDragging(state) {
  return state.dragging !== null || state.nodeDrag !== null || state.localDrag !== null;
}

/**
 * Check if resizing is active
 * @param {Object} state - Application state
 * @returns {boolean} True if currently resizing
 */
export function isResizing(state) {
  return state.nodeResize !== null || state.localResize !== null;
}

/**
 * Check if rotating is active
 * @param {Object} state - Application state
 * @returns {boolean} True if currently rotating
 */
export function isRotating(state) {
  return state.nodeRotate !== null;
}

/**
 * Get search query
 * @param {Object} state - Application state
 * @returns {string} Current search query
 */
export function getSearchQuery(state) {
  return state.query || '';
}

/**
 * Get assets search query
 * @param {Object} state - Application state
 * @returns {string} Current assets search query
 */
export function getAssetsQuery(state) {
  return state.assetsQuery || '';
}

/**
 * Check if share modal is open
 * @param {Object} state - Application state
 * @returns {boolean} True if share modal is open
 */
export function isShareModalOpen(state) {
  return !!state.shareModalOpen;
}

/**
 * Check if keyboard shortcuts panel is open
 * @param {Object} state - Application state
 * @returns {boolean} True if shortcuts panel is open
 */
export function isShortcutsPanelOpen(state) {
  return !!state.keyboardShortcutsPanelOpen;
}

/**
 * Get missing fonts
 * @param {Object} data - Manifest data
 * @returns {Array} Array of missing font families
 */
export function getMissingFonts(data) {
  return data.missingFonts || [];
}

/**
 * Check if there are missing fonts
 * @param {Object} data - Manifest data
 * @returns {boolean} True if fonts are missing
 */
export function hasMissingFonts(data) {
  return (data.missingFonts || []).length > 0;
}

/**
 * Get ruler guides
 * @param {Object} state - Application state
 * @returns {Array} Array of ruler guides
 */
export function getRulerGuides(state) {
  return state.rulerGuides || [];
}

/**
 * Get context menu state
 * @param {Object} state - Application state
 * @returns {Object|null} Context menu state or null
 */
export function getContextMenu(state) {
  return state.contextMenu || null;
}

/**
 * Check if context menu is open
 * @param {Object} state - Application state
 * @returns {boolean} True if context menu is open
 */
export function isContextMenuOpen(state) {
  return state.contextMenu !== null;
}

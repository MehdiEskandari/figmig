/**
 * Keyboard Handler
 *
 * Manages keyboard shortcuts and input handling.
 * Extracted from viewer-app.js - Phase 5
 *
 * Manages:
 * - Keyboard shortcut registration and handling
 * - Tool switching shortcuts (V, F, R, etc.)
 * - Navigation shortcuts (arrows, Cmd+arrows)
 * - Selection shortcuts (Cmd+A, etc.)
 * - Camera shortcuts (Cmd+0, Cmd+1, Space+drag)
 * - Edit shortcuts (Delete, Cmd+C/V/X/D)
 * - Modifier key tracking (Shift, Alt, Cmd, Space)
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create keyboard handler with bound context
 * @param {Object} context - Viewer context
 * @returns {Object} Public API
 */
export function createKeyboardHandler(context) {
  const {
    state,
    nodes,
    nodeById,
    pageById,
    data,
    // Interaction managers
    selectionManager,
    cameraController,
    toolManager,
    // Helper functions
    currentPage,
    selectedNode,
    renderCanvas,
  } = context;

  // Registered shortcuts
  const shortcuts = new Map();

  /**
   * Register keyboard shortcut
   */
  function registerShortcut(keys, handler, description = '') {
    const normalizedKeys = normalizeShortcutKeys(keys);
    shortcuts.set(normalizedKeys, { handler, description, keys: normalizedKeys });
  }

  /**
   * Unregister keyboard shortcut
   */
  function unregisterShortcut(keys) {
    const normalizedKeys = normalizeShortcutKeys(keys);
    shortcuts.delete(normalizedKeys);
  }

  /**
   * Normalize shortcut keys string
   */
  function normalizeShortcutKeys(keys) {
    return keys
      .toLowerCase()
      .replace(/\+/g, ' ')
      .split(/\s+/)
      .filter(k => k)
      .sort()
      .join('+');
  }

  /**
   * Get shortcut key string from event
   */
  function getEventShortcutKeys(event) {
    const parts = [];

    if (event.metaKey || event.ctrlKey) parts.push('mod');
    if (event.shiftKey) parts.push('shift');
    if (event.altKey) parts.push('alt');

    const key = event.key.toLowerCase();
    if (key !== 'meta' && key !== 'control' && key !== 'shift' && key !== 'alt') {
      parts.push(key);
    }

    return parts.sort().join('+');
  }

  /**
   * Handle keydown event
   */
  function handleKeyDown(event) {
    // Skip if typing in input
    if (isTypingInInput(event)) {
      return false;
    }

    // Track modifier keys
    updateModifierKeys(event);

    // Check for registered shortcuts
    const shortcutKeys = getEventShortcutKeys(event);
    const shortcut = shortcuts.get(shortcutKeys);

    if (shortcut) {
      event.preventDefault();
      shortcut.handler(event);
      return true;
    }

    // Built-in shortcuts
    return handleBuiltInShortcut(event);
  }

  /**
   * Handle keyup event
   */
  function handleKeyUp(event) {
    updateModifierKeys(event);

    // Handle space key for pan tool
    if (event.key === ' ') {
      state.spacePanActive = false;
      renderCanvas(false, { skipInspector: true });
      return true;
    }

    return false;
  }

  /**
   * Update modifier key state
   */
  function updateModifierKeys(event) {
    const wasSpaceActive = state.spacePanActive;

    state.spacePanActive = event.type === 'keydown' && event.key === ' ' && !isTypingInInput(event);
    state.shiftKeyActive = event.shiftKey;
    state.altKeyActive = event.altKey;
    state.metaKeyActive = event.metaKey || event.ctrlKey;

    if (wasSpaceActive !== state.spacePanActive) {
      renderCanvas(false, { skipInspector: true });
    }
  }

  /**
   * Check if user is typing in an input element
   */
  function isTypingInInput(event) {
    const target = event.target;
    if (!target) return false;

    const tagName = target.tagName?.toLowerCase();
    return tagName === 'input' || tagName === 'textarea' || target.contentEditable === 'true';
  }

  /**
   * Handle built-in shortcuts
   */
  function handleBuiltInShortcut(event) {
    const key = event.key.toLowerCase();
    const isMod = event.metaKey || event.ctrlKey;
    const isShift = event.shiftKey;
    const isAlt = event.altKey;

    // Tool shortcuts
    if (!isMod && !isShift && !isAlt) {
      switch (key) {
        case 'v':
          if (toolManager) {
            toolManager.activateTool('move');
            return true;
          }
          break;
        case 'f':
          if (toolManager) {
            toolManager.activateTool('frame');
            return true;
          }
          break;
        case 'r':
          if (toolManager) {
            toolManager.activateTool('rectangle');
            return true;
          }
          break;
        case 'o':
          if (toolManager) {
            toolManager.activateTool('ellipse');
            return true;
          }
          break;
        case 'l':
          if (toolManager) {
            toolManager.activateTool('line');
            return true;
          }
          break;
        case 'p':
          if (toolManager) {
            toolManager.activateTool('pen');
            return true;
          }
          break;
        case 't':
          if (toolManager) {
            toolManager.activateTool('text');
            return true;
          }
          break;
        case 'h':
          if (toolManager) {
            toolManager.activateTool('hand');
            return true;
          }
          break;
        case 'c':
          if (toolManager) {
            toolManager.activateTool('comment');
            return true;
          }
          break;
      }
    }

    // Selection shortcuts
    if (isMod && !isShift && !isAlt) {
      switch (key) {
        case 'a':
          event.preventDefault();
          if (selectionManager) {
            selectionManager.selectAll();
          }
          return true;
        case 'd':
          event.preventDefault();
          if (selectionManager) {
            selectionManager.deselectAll();
          }
          return true;
      }
    }

    // Navigation shortcuts
    if (!isMod && !isShift && !isAlt) {
      switch (key) {
        case 'arrowup':
          event.preventDefault();
          if (selectionManager) {
            selectionManager.selectParent();
          }
          return true;
        case 'arrowdown':
          event.preventDefault();
          if (selectionManager) {
            selectionManager.selectChildren();
          }
          return true;
        case 'arrowleft':
          event.preventDefault();
          if (selectionManager) {
            selectionManager.selectPreviousSibling();
          }
          return true;
        case 'arrowright':
          event.preventDefault();
          if (selectionManager) {
            selectionManager.selectNextSibling();
          }
          return true;
        case 'enter':
          event.preventDefault();
          if (selectionManager) {
            selectionManager.selectChildren();
          }
          return true;
        case 'escape':
          event.preventDefault();
          if (selectionManager) {
            selectionManager.selectParent();
          }
          return true;
      }
    }

    // Camera shortcuts
    if (isMod && !isShift && !isAlt) {
      switch (key) {
        case '0':
          event.preventDefault();
          if (cameraController) {
            cameraController.fitViewport(true);
          }
          return true;
        case '1':
          event.preventDefault();
          if (cameraController) {
            cameraController.setZoomPercent(100, window.innerWidth / 2, window.innerHeight / 2);
          }
          return true;
        case '2':
          event.preventDefault();
          if (cameraController) {
            cameraController.setZoomPercent(200, window.innerWidth / 2, window.innerHeight / 2);
          }
          return true;
      }
    }

    // Edit shortcuts
    if (!isMod && !isShift && !isAlt) {
      switch (key) {
        case 'delete':
        case 'backspace':
          event.preventDefault();
          // Delete selected node
          const node = selectedNode();
          if (node && selectionManager) {
            // Would implement delete logic here
            selectionManager.deselectAll();
          }
          return true;
      }
    }

    // Copy/paste shortcuts
    if (isMod && !isShift && !isAlt) {
      switch (key) {
        case 'c':
          event.preventDefault();
          // Copy selected node
          return true;
        case 'v':
          event.preventDefault();
          // Paste node
          return true;
        case 'x':
          event.preventDefault();
          // Cut selected node
          return true;
      }
    }

    return false;
  }

  /**
   * Get all registered shortcuts
   */
  function getAllShortcuts() {
    return Array.from(shortcuts.values());
  }

  /**
   * Clear all shortcuts
   */
  function clearAllShortcuts() {
    shortcuts.clear();
  }

  // Public API
  return {
    // Shortcut registration
    registerShortcut,
    unregisterShortcut,
    getAllShortcuts,
    clearAllShortcuts,

    // Event handlers
    handleKeyDown,
    handleKeyUp,

    // Helpers
    isTypingInInput,
    getEventShortcutKeys,
  };
}

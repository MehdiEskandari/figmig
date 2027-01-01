/**
 * Prototype Panel Module
 *
 * Provides Prototype tab rendering and interaction logic for the inspector.
 * Handles prototype settings, flows, interactions, device frames, and overflow behavior.
 *
 * Factory: createPrototypePanel(context)
 *
 * Context Dependencies:
 * - state: Application state (prototype settings, device, flows)
 * - currentPage: Function to get current page
 * - escapeHtml: HTML escaping function
 * - figmaIconMarkup: Icon rendering function
 *
 * Public API:
 * - Panel Rendering
 *   - renderPrototypePanel(selectionTarget, page, hovered)
 *
 * - Prototype Settings
 *   - getPrototypeDevice()
 *   - setPrototypeDevice(device)
 *   - getPrototypeBackgroundColor()
 *   - setPrototypeBackgroundColor(color)
 *
 * - Interactions
 *   - getNodeInteractions(nodeId)
 *   - addInteraction(nodeId, interaction)
 *   - updateInteraction(nodeId, index, updates)
 *   - removeInteraction(nodeId, index)
 *
 * - Flows
 *   - getPrototypeFlows()
 *   - addFlow(name, startNodeId)
 *   - removeFlow(flowId)
 *
 * - Help Sections
 *   - dismissPrototypeHint(hintId)
 *   - isPrototypeHintDismissed(hintId)
 *
 * Architecture:
 * - Factory pattern for clean context binding
 * - Help section management with dismissible hints
 * - Device frame configuration
 * - Interaction editor (connections, triggers, actions)
 */

export function createPrototypePanel(context) {
  const {
    state,
    currentPage,
    escapeHtml,
    figmaIconMarkup,
  } = context;

  // ============================================================================
  // Main Panel Rendering
  // ============================================================================

  /**
   * Render the complete Prototype panel
   * @param {Object|null} selectionTarget - Selected node or null
   * @param {Object|null} page - Current page
   * @param {Object|null} hovered - Hovered node
   * @returns {string} Prototype panel HTML
   */
  function renderPrototypePanel(selectionTarget, page, hovered) {
    const inspectedName = selectionTarget?.name || currentPage()?.name || 'Current page';

    const helpSectionChevronIcon = `
      <span class="prototype-help-leading-chevron" aria-hidden="true">
        <svg width="16" height="16" fill="none" viewBox="0 0 16 16">
          <path fill="currentColor" d="M6.768 5.525a.5.5 0 0 1 .707 0l2.121 2.121a.5.5 0 0 1 0 .707l-2.121 2.122a.5.5 0 0 1-.707-.708L8.535 8 6.768 6.232a.5.5 0 0 1 0-.707"></path>
        </svg>
      </span>
    `;

    const connectionHelpIcon = `
      <span class="prototype-help-icon" aria-hidden="true">
        <svg xmlns="http://www.w3.org/2000/svg" width="22" height="17" viewBox="0 0 22 17">
          <path fill="currentColor" fill-rule="evenodd" d="M11 1H4V0h8v6.05c.98.199 1.751.97 1.95 1.95h5.343l-2.147-2.146.708-.708 3 3 .353.354-.353.354-3 3-.708-.708L19.293 9H13.95c-.199.98-.97 1.751-1.95 1.95V17H4v-1h7v-5.05c-1.141-.232-2-1.24-2-2.45 0-1.21.859-2.218 2-2.45zm.5 9c.828 0 1.5-.672 1.5-1.5 0-.828-.672-1.5-1.5-1.5-.828 0-1.5.672-1.5 1.5 0 .828.672 1.5 1.5 1.5"></path>
        </svg>
      </span>
    `;

    const runningHelpIcon = `
      <span class="prototype-help-icon" aria-hidden="true">
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="12" viewBox="0 0 14 12">
          <path fill="currentColor" fill-rule="evenodd" d="m4 .098.765.478 8 5 .678.424-.678.424-8 5-.765.478zM5 1.902v8.196L11.557 6z"></path>
        </svg>
      </span>
    `;

    return `
      <div class="design-panel prototype-panel">
        ${buildPrototypeSettingsSection()}
        ${buildPrototypeFlowsSection()}
        ${buildPrototypeHelpSection('creating-connection',
          'Creating a connection',
          'Select a frame or object in a frame and use the circular node to drag a connection to another frame.',
          connectionHelpIcon,
          helpSectionChevronIcon
        )}
        ${buildPrototypeHelpSection('running-prototype',
          'Running your prototype',
          'Use the play button in the toolbar to play your prototype. If there are no connections, the play button can be used to play a presentation of your frames.',
          runningHelpIcon,
          helpSectionChevronIcon,
          { running: true }
        )}
      </div>
    `;
  }

  // ============================================================================
  // Section Builders
  // ============================================================================

  /**
   * Build prototype settings section
   * @returns {string} Settings section HTML
   * @private
   */
  function buildPrototypeSettingsSection() {
    const deviceMenuOpen = state.prototypeDeviceMenuOpen || false;
    const deviceValue = state.prototypeDeviceValue || 'No device';

    return `
      <section class="prototype-section" data-prototype-section="settings">
        <div class="prototype-section-header">
          <h2 class="prototype-section-title">Prototype settings</h2>
        </div>
        <div class="prototype-settings-row">
          <button class="prototype-select-button"
                  type="button"
                  data-prototype-control="device"
                  aria-haspopup="menu"
                  aria-expanded="${deviceMenuOpen ? 'true' : 'false'}">
            <span>${escapeHtml(deviceValue)}</span>
            ${figmaIconMarkup('caretDown')}
          </button>
        </div>
        <div class="prototype-settings-row">
          <button class="prototype-color-button"
                  type="button"
                  data-prototype-control="background-color">
            <span class="prototype-color-swatch" aria-hidden="true"></span>
            <span>Background color</span>
          </button>
        </div>
      </section>
    `;
  }

  /**
   * Build prototype flows section
   * @returns {string} Flows section HTML
   * @private
   */
  function buildPrototypeFlowsSection() {
    return `
      <section class="prototype-section" data-prototype-section="flows">
        <div class="prototype-section-header">
          <h2 class="prototype-section-title">Flows</h2>
        </div>
        <div class="prototype-flow-row">
          <span class="prototype-flow-label">Flow 1</span>
        </div>
      </section>
    `;
  }

  /**
   * Build dismissible help section
   * @param {string} sectionId - Section identifier
   * @param {string} title - Section title
   * @param {string} copy - Help text
   * @param {string} iconMarkup - Icon HTML
   * @param {string} chevronMarkup - Chevron HTML
   * @param {Object} options - Additional options
   * @returns {string} Help section HTML or empty if dismissed
   * @private
   */
  function buildPrototypeHelpSection(sectionId, title, copy, iconMarkup, chevronMarkup, options = {}) {
    if (isPrototypeHintDismissed(sectionId)) {
      return '';
    }

    return `
      <section class="prototype-help-section" data-prototype-section="${escapeHtml(sectionId)}">
        <div class="prototype-help-header">
          <div class="prototype-help-title-row">
            ${chevronMarkup}
            <h2 class="prototype-section-title">${escapeHtml(title)}</h2>
          </div>
          <button class="prototype-help-dismiss"
                  type="button"
                  aria-label="Close"
                  title="Close"
                  data-prototype-help-dismiss="${escapeHtml(sectionId)}">
            ${figmaIconMarkup('close')}
          </button>
        </div>
        <div class="prototype-help-copy${options.running ? ' prototype-help-copy--running' : ''}">
          ${iconMarkup}
          <span class="prototype-help-label">${escapeHtml(copy)}</span>
        </div>
      </section>
    `;
  }

  // ============================================================================
  // Prototype Settings
  // ============================================================================

  /**
   * Get current prototype device setting
   * @returns {string} Device name
   */
  function getPrototypeDevice() {
    return state.prototypeDeviceValue || 'No device';
  }

  /**
   * Set prototype device
   * @param {string} device - Device name
   */
  function setPrototypeDevice(device) {
    state.prototypeDeviceValue = device;
    state.prototypeDeviceMenuOpen = false;
  }

  /**
   * Get prototype background color
   * @returns {string} Background color
   */
  function getPrototypeBackgroundColor() {
    return state.prototypeBackgroundColor || '#FFFFFF';
  }

  /**
   * Set prototype background color
   * @param {string} color - Background color
   */
  function setPrototypeBackgroundColor(color) {
    state.prototypeBackgroundColor = color;
  }

  // ============================================================================
  // Interactions
  // ============================================================================

  /**
   * Get interactions for a node
   * @param {string} nodeId - Node identifier
   * @returns {Array} Array of interactions
   */
  function getNodeInteractions(nodeId) {
    if (!state.prototypeInteractions) {
      state.prototypeInteractions = {};
    }
    return state.prototypeInteractions[nodeId] || [];
  }

  /**
   * Add interaction to a node
   * @param {string} nodeId - Node identifier
   * @param {Object} interaction - Interaction configuration
   */
  function addInteraction(nodeId, interaction) {
    if (!state.prototypeInteractions) {
      state.prototypeInteractions = {};
    }
    if (!state.prototypeInteractions[nodeId]) {
      state.prototypeInteractions[nodeId] = [];
    }
    state.prototypeInteractions[nodeId].push(interaction);
  }

  /**
   * Update interaction for a node
   * @param {string} nodeId - Node identifier
   * @param {number} index - Interaction index
   * @param {Object} updates - Properties to update
   */
  function updateInteraction(nodeId, index, updates) {
    const interactions = getNodeInteractions(nodeId);
    if (interactions[index]) {
      Object.assign(interactions[index], updates);
    }
  }

  /**
   * Remove interaction from a node
   * @param {string} nodeId - Node identifier
   * @param {number} index - Interaction index
   */
  function removeInteraction(nodeId, index) {
    const interactions = getNodeInteractions(nodeId);
    if (interactions[index]) {
      interactions.splice(index, 1);
    }
  }

  // ============================================================================
  // Flows
  // ============================================================================

  /**
   * Get all prototype flows
   * @returns {Array} Array of flows
   */
  function getPrototypeFlows() {
    if (!state.prototypeFlows) {
      state.prototypeFlows = [{ id: 'flow-1', name: 'Flow 1' }];
    }
    return state.prototypeFlows;
  }

  /**
   * Add a new flow
   * @param {string} name - Flow name
   * @param {string} startNodeId - Starting node ID
   * @returns {Object} Created flow
   */
  function addFlow(name, startNodeId) {
    if (!state.prototypeFlows) {
      state.prototypeFlows = [];
    }
    const flow = {
      id: `flow-${Date.now()}`,
      name: name || `Flow ${state.prototypeFlows.length + 1}`,
      startNodeId,
    };
    state.prototypeFlows.push(flow);
    return flow;
  }

  /**
   * Remove a flow
   * @param {string} flowId - Flow identifier
   */
  function removeFlow(flowId) {
    if (!state.prototypeFlows) return;
    const index = state.prototypeFlows.findIndex(f => f.id === flowId);
    if (index !== -1) {
      state.prototypeFlows.splice(index, 1);
    }
  }

  // ============================================================================
  // Help Section Management
  // ============================================================================

  /**
   * Dismiss a prototype help hint
   * @param {string} hintId - Hint identifier
   */
  function dismissPrototypeHint(hintId) {
    if (!state.prototypeDismissedHints) {
      state.prototypeDismissedHints = {};
    }
    state.prototypeDismissedHints[hintId] = true;

    // Persist to localStorage
    try {
      localStorage.setItem(
        'figma-viewer-prototype-hints',
        JSON.stringify(state.prototypeDismissedHints)
      );
    } catch (err) {
      // Ignore localStorage errors
    }
  }

  /**
   * Check if a prototype hint is dismissed
   * @param {string} hintId - Hint identifier
   * @returns {boolean} True if dismissed
   */
  function isPrototypeHintDismissed(hintId) {
    if (!state.prototypeDismissedHints) {
      loadDismissedHints();
    }
    return state.prototypeDismissedHints?.[hintId] || false;
  }

  /**
   * Load dismissed hints from localStorage
   * @private
   */
  function loadDismissedHints() {
    try {
      const stored = localStorage.getItem('figma-viewer-prototype-hints');
      if (stored) {
        state.prototypeDismissedHints = JSON.parse(stored);
      }
    } catch (err) {
      // Ignore localStorage errors
    }
    if (!state.prototypeDismissedHints) {
      state.prototypeDismissedHints = {};
    }
  }

  // Initialize
  loadDismissedHints();

  // ============================================================================
  // Public API
  // ============================================================================

  return {
    // Panel rendering
    renderPrototypePanel,

    // Prototype settings
    getPrototypeDevice,
    setPrototypeDevice,
    getPrototypeBackgroundColor,
    setPrototypeBackgroundColor,

    // Interactions
    getNodeInteractions,
    addInteraction,
    updateInteraction,
    removeInteraction,

    // Flows
    getPrototypeFlows,
    addFlow,
    removeFlow,

    // Help sections
    dismissPrototypeHint,
    isPrototypeHintDismissed,
  };
}

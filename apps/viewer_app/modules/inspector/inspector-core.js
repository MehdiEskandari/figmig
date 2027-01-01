import { inspectorFrameRoute } from '../../viewer-app/inspector-frame-react-adapter.js';

/**
 * Inspector Core Module
 *
 * Provides the core inspector framework: lifecycle, tab management, section state,
 * and update orchestration for the properties panel.
 *
 * Factory: createInspectorCore(context)
 *
 * Context Dependencies:
 * - state: Native mode, document and layout state
 * - readInspectorUi / setInspectorUiTab / publishInspectorFrame: canonical UI bridge
 * - el: DOM element references
 * - currentPage: Function to get current page
 * - selectedNode: Function to get selected node
 * - hoveredNode: Function to get hovered node
 * - localObjectForId: Function to get local object by ID
 * - renderCanvas: Function to trigger canvas render
 *
 * Public API:
 * - Inspector State
 *   - getInspectorTab()
 *   - setInspectorTab(tab)
 *   - isInspectorVisible()
 *   - getInspectorWidth()
 *   - setInspectorWidth(width)
 *
 * - Inspector Rendering
 *   - renderInspector()
 *   - updateInspector()
 *   - clearInspector()
 *
 * - Section Management
 *   - buildInspectorSection(title, content, options)
 *   - toggleSection(sectionId)
 *   - getSectionState(sectionId)
 *   - setSectionState(sectionId, collapsed)
 *
 * - Update Lifecycle
 *   - scheduleInspectorUpdate()
 *   - forceInspectorUpdate()
 *   - invalidateInspector()
 *   - getPipelineAuditSnapshot()
 *
 * - Inspector Bounds
 *   - inspectorWidthBounds(sidebarWidth)
 *   - normalizedInspectorWidth(nextWidth, sidebarWidth)
 *
 * Architecture:
 * - Factory pattern for clean context binding
 * - Separation of concerns (state, rendering, lifecycle)
 * - Memoized HTML to avoid unnecessary DOM thrashing
 * - Debounced updates for performance
 */

export function createInspectorCore(context) {
  const {
    state,
    el,
    currentPage,
    selectedNode,
    hoveredNode,
    localObjectForId,
    renderCanvas,
    readInspectorUi,
    setInspectorUiTab,
    publishInspectorFrame,
    inspectorIslands,
    // Functions from other modules
    documentPreviewInspectorNode,
    inspectorNodeForDocumentNode,
    selectedInspectorSelectionModel,
    inspectorNodeForLocalObject,
    renderDesignPanel,
    renderPrototypePanel,
    renderMotionPanel,
    renderDevModePanel,
    designMultiSelectionPanelMarkup,
    renderDesignFlyouts,
    renderUiMinimizedChrome,
    shouldSuppressInspectorBodyRender,
    layerIconMarkup,
    layerIconClass,
    componentVariantLabel,
    nodeKind,
    childrenById,
    nowProvider,
  } = context;

  if (typeof readInspectorUi !== 'function' || typeof setInspectorUiTab !== 'function' || typeof publishInspectorFrame !== 'function') {
    throw new TypeError('Inspector core requires canonical UI read, public setter and frame publication ports');
  }

  const now = typeof nowProvider === 'function'
    ? nowProvider
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const pipelineAudit = {
    renderRequests: 0,
    suppressedRenders: 0,
    markupDerives: 0,
    cacheHits: 0,
    bodyCommits: 0,
    bodyReplacements: 0,
    sectionCommits: 0,
    directSectionPatches: 0,
    forcedInvalidations: 0,
    lastMs: 0,
    lastMarkupDeriveMs: 0,
    lastBodyCommitMs: 0,
    lastSectionPatchMs: 0,
  };

  // Cached inspector body HTML to avoid unnecessary DOM updates
  let cachedInspectorBodyHtml = '';
  let bodyMutationActive = false;

  function syncInspectorIslands() {
    if (!inspectorIslands || bodyMutationActive) return;
    bodyMutationActive = true;
    try { inspectorIslands.sync(); }
    finally { bodyMutationActive = false; }
  }

  function sectionIdentity(section, nativeAttribute) {
    return inspectorIslands
      ? inspectorIslands.sectionKey(section, nativeAttribute)
      : section?.getAttribute?.(nativeAttribute) || '';
  }

  function resolvedSection(current, next) {
    const retained = current && inspectorIslands?.retainSlot(current, next);
    if (retained) return retained;
    // An island's descendants are React state, never a native HTML cache key.
    if (current && !current.hasAttribute?.('data-inspector-react-slot')
      && !next.hasAttribute?.('data-inspector-react-slot')
      && current.outerHTML === next.outerHTML) return current;
    return next;
  }


  // Debounce timer for scheduled updates
  let inspectorUpdateTimer = null;

  // ============================================================================
  // Inspector State
  // ============================================================================

  /**
   * Get the current active inspector tab
   * @returns {'design' | 'prototype' | 'motion' | 'comments' | 'dev-inspect' | 'dev-plugins'} Current tab
   */
  function getInspectorTab() {
    return readInspectorUi().tab;
  }

  /**
   * Set the active inspector tab
   * @param {'design' | 'prototype' | 'motion' | 'comments' | 'dev-inspect' | 'dev-plugins'} tab - Tab to activate
   */
  function setInspectorTab(tab) {
    const validTabs = ['design', 'prototype', 'motion', 'comments', 'dev-inspect', 'dev-plugins'];
    if (!validTabs.includes(tab)) {
      console.warn(`Invalid inspector tab: ${tab}`);
      return;
    }
    return setInspectorUiTab(tab);
  }

  /**
   * Check if inspector is visible (not hidden)
   * @returns {boolean} True if inspector is visible
   */
  function isInspectorVisible() {
    return !state.inspectorHidden;
  }

  /**
   * Get current inspector width
   * @returns {number} Inspector width in pixels
   */
  function getInspectorWidth() {
    return state.inspectorWidth || 240;
  }

  /**
   * Set inspector width
   * @param {number} width - New width in pixels
   */
  function setInspectorWidth(width) {
    const bounds = inspectorWidthBounds();
    const normalized = Math.max(bounds.min, Math.min(bounds.max, width));
    state.inspectorWidth = normalized;
    renderCanvas();
  }

  /**
   * Calculate inspector width bounds based on viewport and sidebar
   * @param {number} sidebarWidth - Optional sidebar width (defaults to state.sidebarWidth)
   * @returns {{min: number, max: number}} Min and max width constraints
   */
  function inspectorWidthBounds(sidebarWidth = state.sidebarWidth) {
    const viewportWidth = window.innerWidth;
    const minViewportSpace = 400; // Minimum space for canvas
    const minInspectorWidth = 240;
    const maxInspectorWidth = 480;

    const availableWidth = viewportWidth - (sidebarWidth || 0) - minViewportSpace;

    return {
      min: minInspectorWidth,
      max: Math.min(maxInspectorWidth, Math.max(minInspectorWidth, availableWidth))
    };
  }

  /**
   * Normalize inspector width to valid bounds
   * @param {number} nextWidth - Desired width
   * @param {number} sidebarWidth - Current sidebar width
   * @returns {number} Normalized width
   */
  function normalizedInspectorWidth(nextWidth, sidebarWidth = state.sidebarWidth) {
    const bounds = inspectorWidthBounds(sidebarWidth);
    return Math.max(bounds.min, Math.min(bounds.max, nextWidth));
  }

  // ============================================================================
  // Inspector Rendering
  // ============================================================================

  /**
   * Main inspector render function
   * Called on every canvas render to update inspector content based on selection
   */
  function renderInspector() {
    pipelineAudit.renderRequests += 1;
    const renderStartedAt = now();
    try {
      publishInspectorFrame();
      return renderInspectorBody();
    } finally {
      pipelineAudit.lastMs = Math.max(now() - renderStartedAt, 0);
    }
  }

  function renderInspectorBody() {
    if (bodyMutationActive) return;
    if (typeof shouldSuppressInspectorBodyRender === 'function' && shouldSuppressInspectorBodyRender()) {
      pipelineAudit.suppressedRenders += 1;
      syncInspectorIslands();
      renderDesignFlyouts();
      if (state.uiMinimized) {
        renderUiMinimizedChrome();
      }
      return;
    }
    const page = currentPage();
    const rawSelected = selectedNode();
    const inspectorNodeForDocument = typeof inspectorNodeForDocumentNode === 'function'
      ? inspectorNodeForDocumentNode
      : documentPreviewInspectorNode;
    const inspectorSelectionModel = selectedInspectorSelectionModel();
    const inspectorMultiNodes = inspectorSelectionModel.entries.map((entry) => entry.inspectorNode).filter(Boolean);
    const hasInspectorMultiSelection = inspectorSelectionModel.isMulti;

    // Check if raw selection is a page/canvas
    const rawSelectedIsPage = !!(
      page &&
      rawSelected &&
      (
        rawSelected.id === page.id ||
        rawSelected.type === 'CANVAS' ||
        rawSelected.kind === 'PAGE'
      )
    );

    const selected = rawSelectedIsPage ? null : inspectorNodeForDocument(rawSelected);
    const selectedLocalObject = localObjectForId(state.activeLocalObjectId);
    const localSelectionTarget = inspectorNodeForLocalObject(selectedLocalObject);
    const hovered = hoveredNode();

    // Figma shows the canvas/page inspector whenever nothing else is selected
    const pageSelected = !!page && !hasInspectorMultiSelection && !localSelectionTarget && (rawSelectedIsPage || !selected);
    const selectionTarget = inspectorSelectionModel.primary?.inspectorNode || localSelectionTarget || selected || null;

    const ui = readInspectorUi();
    const activeInspectorTab = inspectorFrameRoute({ ...ui, activeToolbarMode: state.activeToolbarMode });
    const devModeActive = activeInspectorTab === 'dev-inspect' || activeInspectorTab === 'dev-plugins';
    const framePresetToolMode = activeInspectorTab === 'design' &&
      state.activeTool === 'frame' && state.activeFrameTool === 'frame';

    // Update selection header based on current state
    updateInspectorSelectionHeader(
      selectionTarget,
      pageSelected,
      hasInspectorMultiSelection,
      framePresetToolMode,
      page,
      inspectorMultiNodes
    );

    // Render inspector body content
    if (activeInspectorTab === 'comments') {
      if (el.inspectorBody && cachedInspectorBodyHtml !== '') {
        commitInspectorBodyHtml('');
      }
    } else {
      // Memoize HTML to avoid re-parsing identical content
      // This prevents losing focus/cursor in form fields during pan/zoom
      const markupStartedAt = now();
      const nextInspectorBodyHtml = devModeActive
        ? renderDevModePanel(selectionTarget, pageSelected ? page : null, ui.devTab)
        : activeInspectorTab === 'design'
        ? (hasInspectorMultiSelection
            ? designMultiSelectionPanelMarkup(inspectorSelectionModel)
            : renderDesignPanel(selectionTarget, pageSelected ? page : null))
        : activeInspectorTab === 'motion'
          ? renderMotionPanel(selectionTarget, pageSelected ? page : null)
          : renderPrototypePanel(selectionTarget || (pageSelected ? { name: page?.name || 'Current page' } : null), page, hovered);
      pipelineAudit.markupDerives += 1;
      pipelineAudit.lastMarkupDeriveMs = Math.max(now() - markupStartedAt, 0);

      if (typeof shouldSuppressInspectorBodyRender === 'function' && shouldSuppressInspectorBodyRender()) {
        pipelineAudit.suppressedRenders += 1;
        syncInspectorIslands();
      } else if (cachedInspectorBodyHtml !== nextInspectorBodyHtml) {
        commitInspectorBodyHtml(nextInspectorBodyHtml);
      } else {
        pipelineAudit.cacheHits += 1;
        syncInspectorIslands();
      }
    }

    // Render additional flyout panels
    renderDesignFlyouts();

    // Update minimized chrome if in minimized mode
    if (state.uiMinimized) {
      renderUiMinimizedChrome();
    }
  }

  function commitInspectorBodyHtml(nextHtml) {
    if (bodyMutationActive) return false;
    bodyMutationActive = true;
    try {
      const commitStartedAt = now();
      const inspectorScrollTop = Number(el.inspectorScroll?.scrollTop) || 0;
      const reconciled = reconcileInspectorDesignPanel(nextHtml);
      if (reconciled === null) return false;
      if (reconciled) {
        pipelineAudit.sectionCommits += 1;
      } else {
        if (inspectorIslands?.beforeRemove(el.inspectorBody) === false) return false;
        el.inspectorBody.innerHTML = nextHtml;
        pipelineAudit.bodyReplacements += 1;
      }
      if (el.inspectorScroll) el.inspectorScroll.scrollTop = inspectorScrollTop;
      cachedInspectorBodyHtml = nextHtml;
      pipelineAudit.bodyCommits += 1;
      pipelineAudit.lastBodyCommitMs = Math.max(now() - commitStartedAt, 0);
      inspectorIslands?.sync();
      return true;
    } finally { bodyMutationActive = false; }
  }

  function reconcileInspectorDesignPanel(nextHtml) {
    if (
      !cachedInspectorBodyHtml ||
      !nextHtml ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function' ||
      !el.inspectorBody?.children ||
      el.inspectorBody.children.length !== 1
    ) {
      return false;
    }
    const currentPanel = el.inspectorBody.children[0];
    const currentPanelKind = currentPanel?.classList?.contains('design-panel')
      ? 'selection'
      : currentPanel?.classList?.contains('design-page-panel')
        ? 'page'
        : '';
    if (!currentPanelKind) {
      return false;
    }
    const template = document.createElement('template');
    template.innerHTML = nextHtml;
    if (template.content?.children?.length !== 1) {
      return false;
    }
    const nextPanel = template.content.children[0];
    const nextPanelKind = nextPanel?.classList?.contains('design-panel')
      ? 'selection'
      : nextPanel?.classList?.contains('design-page-panel')
        ? 'page'
        : '';
    if (!nextPanelKind || nextPanelKind !== currentPanelKind) {
      return false;
    }
    const currentSections = Array.from(currentPanel.children || []);
    const nextSections = Array.from(nextPanel.children || []);
    const sectionAttribute = currentPanelKind === 'page' ? 'data-design-page-section' : 'data-design-section';
    const sectionKey = (section) => sectionIdentity(section, sectionAttribute);
    const currentKeys = currentSections.map(sectionKey);
    const nextKeys = nextSections.map(sectionKey);
    if (
      !nextKeys.length ||
      currentKeys.some((key) => !key) ||
      nextKeys.some((key) => !key) ||
      new Set(currentKeys).size !== currentKeys.length ||
      new Set(nextKeys).size !== nextKeys.length
    ) {
      return false;
    }
    const currentByKey = new Map(currentSections.map((section) => [sectionKey(section), section]));
    const planned = nextSections.map(nextSection => {
      const key = sectionKey(nextSection);
      const currentSection = currentByKey.get(key);
      currentByKey.delete(key);
      return { currentSection, resolved: resolvedSection(currentSection, nextSection) };
    });
    // Cancel/park every outgoing host before the first destructive native write.
    const removals = [...planned.filter(item => item.currentSection && item.currentSection !== item.resolved)
      .map(item => item.currentSection), ...currentByKey.values()];
    for (const section of removals) {
      if (inspectorIslands?.beforeRemove(section) === false) return null;
    }
    Array.from(currentPanel.attributes || []).forEach((attribute) => {
      if (!nextPanel.hasAttribute(attribute.name)) currentPanel.removeAttribute(attribute.name);
    });
    Array.from(nextPanel.attributes || []).forEach((attribute) => {
      currentPanel.setAttribute(attribute.name, attribute.value);
    });
    planned.forEach(({ currentSection, resolved: resolvedSection }, index) => {
      if (currentSection && resolvedSection !== currentSection) currentSection.replaceWith(resolvedSection);
      const sectionAtTargetIndex = currentPanel.children[index] || null;
      if (resolvedSection !== sectionAtTargetIndex) currentPanel.insertBefore(resolvedSection, sectionAtTargetIndex);
    });
    currentByKey.forEach(section => section.remove());
    return true;
  }

  function patchDesignSection(sectionId, nextInspectorBodyHtml) {
    if (bodyMutationActive) return false;
    const patchStartedAt = now();
    if (
      !sectionId ||
      !nextInspectorBodyHtml ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function' ||
      el.inspectorBody?.children?.length !== 1
    ) {
      return false;
    }
    const currentPanel = el.inspectorBody.children[0];
    if (!currentPanel?.classList?.contains('design-panel')) {
      return false;
    }
    const template = document.createElement('template');
    template.innerHTML = nextInspectorBodyHtml;
    const nextPanel = template.content?.children?.[0];
    if (!nextPanel?.classList?.contains('design-panel')) {
      return false;
    }
    const sectionKey = String(sectionId);
    const findSection = (panel) => Array.from(panel.children || []).find((section) => (
      sectionIdentity(section, 'data-design-section') === sectionKey
    )) || null;
    const currentSection = findSection(currentPanel);
    const nextSection = findSection(nextPanel);
    if (!currentSection || !nextSection) {
      return false;
    }
    bodyMutationActive = true;
    try {
      const resolved = resolvedSection(currentSection, nextSection);
      if (resolved !== currentSection) {
        if (inspectorIslands?.beforeRemove(currentSection) === false) return false;
        const inspectorScrollTop = Number(el.inspectorScroll?.scrollTop) || 0;
        currentSection.replaceWith(resolved);
        if (el.inspectorScroll) el.inspectorScroll.scrollTop = inspectorScrollTop;
        pipelineAudit.sectionCommits += 1;
        pipelineAudit.directSectionPatches += 1;
      } else {
        pipelineAudit.cacheHits += 1;
      }
      cachedInspectorBodyHtml = nextInspectorBodyHtml;
      pipelineAudit.lastSectionPatchMs = Math.max(now() - patchStartedAt, 0);
      inspectorIslands?.sync();
      return true;
    } finally { bodyMutationActive = false; }
  }

  function getPipelineAuditSnapshot() {
    return { ...pipelineAudit };
  }

  /**
   * Update the inspector selection header (icon, name, meta)
   * @private
   */
  function updateInspectorSelectionHeader(
    selectionTarget,
    pageSelected,
    hasInspectorMultiSelection,
    framePresetToolMode,
    page,
    inspectorMultiNodes
  ) {
    if (framePresetToolMode) {
      el.inspectorSelectionIcon.className = 'layer-icon inspector-selection-icon layer-icon--frame';
      el.inspectorSelectionIcon.innerHTML = layerIconMarkup('frame');
      el.inspectorSelectionName.textContent = 'Frame';
      el.inspectorSelectionMeta.textContent = 'Preset browser';
      el.fontMeta.textContent = 'Choose a preset or drag on the canvas to draw a custom frame.';
    } else if (pageSelected && page) {
      el.inspectorSelectionIcon.className = 'layer-icon inspector-selection-icon layer-icon--canvas';
      el.inspectorSelectionIcon.innerHTML = layerIconMarkup({ type: 'CANVAS' });
      el.inspectorSelectionName.textContent = 'Page';
      el.inspectorSelectionMeta.textContent = page.name || 'Current page';
      el.fontMeta.textContent = 'Page-level settings are active.';
    } else if (hasInspectorMultiSelection) {
      el.inspectorSelectionIcon.className = 'layer-icon inspector-selection-icon layer-icon--shape';
      el.inspectorSelectionIcon.innerHTML = layerIconMarkup('shape');
      el.inspectorSelectionName.textContent = `${inspectorMultiNodes.length} layers selected`;
      el.inspectorSelectionMeta.textContent = 'Multiple selection';
      el.fontMeta.textContent = 'Shared transform controls are active.';
    } else if (!selectionTarget) {
      el.inspectorSelectionIcon.className = 'layer-icon inspector-selection-icon layer-icon--shape';
      el.inspectorSelectionIcon.innerHTML = layerIconMarkup('shape');
      el.inspectorSelectionName.textContent = 'No selection';
      el.inspectorSelectionMeta.textContent = 'Select a layer in the canvas or layer list.';
      el.fontMeta.textContent = 'Font details appear when a text layer is selected.';
    } else {
      const selectionVariant = componentVariantLabel(selectionTarget);
      const selectionChildren = (childrenById.get(selectionTarget.id) || []).length;
      el.inspectorSelectionIcon.className = `layer-icon inspector-selection-icon ${layerIconClass(selectionTarget)}`;
      el.inspectorSelectionIcon.innerHTML = layerIconMarkup(selectionTarget);
      el.inspectorSelectionName.textContent = selectionTarget.name || 'Untitled layer';
      el.inspectorSelectionMeta.textContent = [
        nodeKind(selectionTarget),
        selectionVariant || '',
        selectionChildren ? `${selectionChildren} child${selectionChildren === 1 ? '' : 'ren'}` : '',
      ].filter(Boolean).join(' · ');
    }
  }

  /**
   * Force immediate inspector update
   */
  function updateInspector() {
    renderInspector();
  }

  /**
   * Clear inspector content
   */
  function clearInspector() {
    if (el.inspectorBody) {
      commitInspectorBodyHtml('');
    }
  }

  // ============================================================================
  // Section Management
  // ============================================================================

  /**
   * Build an inspector section with collapsible header
   * @param {string} title - Section title
   * @param {string} content - Section body HTML
   * @param {Object} options - Optional configuration
   * @param {string} options.id - Section ID for state persistence
   * @param {boolean} options.collapsed - Initial collapsed state
   * @param {string} options.headerActions - Additional header action HTML
   * @returns {string} Section HTML
   */
  function buildInspectorSection(title, content, options = {}) {
    const sectionId = options.id || title.toLowerCase().replace(/\s+/g, '-');
    const collapsed = options.collapsed !== undefined
      ? options.collapsed
      : getSectionState(sectionId);

    return `
      <section class="inspector-section ${collapsed ? 'is-collapsed' : ''}" data-section-id="${sectionId}">
        <header class="inspector-section-header" data-section-toggle="${sectionId}">
          <h3 class="inspector-section-title">${title}</h3>
          ${options.headerActions || ''}
          <button class="inspector-section-chevron" type="button" aria-label="Toggle section">
            <svg width="16" height="16" viewBox="0 0 16 16">
              <path fill="currentColor" d="M4.646 5.646a.5.5 0 0 1 .708 0L8 8.293l2.646-2.647a.5.5 0 0 1 .708.708l-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 0 1 0-.708z"/>
            </svg>
          </button>
        </header>
        <div class="inspector-section-body">
          ${content}
        </div>
      </section>
    `;
  }

  /**
   * Toggle section collapsed state
   * @param {string} sectionId - Section identifier
   */
  function toggleSection(sectionId) {
    const currentState = getSectionState(sectionId);
    setSectionState(sectionId, !currentState);
    updateInspector();
  }

  /**
   * Get section collapsed state
   * @param {string} sectionId - Section identifier
   * @returns {boolean} True if section is collapsed
   */
  function getSectionState(sectionId) {
    if (!state.inspectorSectionStates) {
      state.inspectorSectionStates = {};
    }
    return state.inspectorSectionStates[sectionId] || false;
  }

  /**
   * Set section collapsed state
   * @param {string} sectionId - Section identifier
   * @param {boolean} collapsed - New collapsed state
   */
  function setSectionState(sectionId, collapsed) {
    if (!state.inspectorSectionStates) {
      state.inspectorSectionStates = {};
    }
    state.inspectorSectionStates[sectionId] = collapsed;

    // Persist to localStorage if available
    try {
      localStorage.setItem(
        'figma-viewer-inspector-sections',
        JSON.stringify(state.inspectorSectionStates)
      );
    } catch (err) {
      // Ignore localStorage errors
    }
  }

  /**
   * Load section states from localStorage
   */
  function loadSectionStates() {
    try {
      const stored = localStorage.getItem('figma-viewer-inspector-sections');
      if (stored) {
        state.inspectorSectionStates = JSON.parse(stored);
      }
    } catch (err) {
      // Ignore localStorage errors
    }
  }

  // ============================================================================
  // Update Lifecycle
  // ============================================================================

  /**
   * Schedule a debounced inspector update
   * @param {number} delay - Delay in milliseconds (default: 100ms)
   */
  function scheduleInspectorUpdate(delay = 100) {
    if (inspectorUpdateTimer) {
      clearTimeout(inspectorUpdateTimer);
    }
    inspectorUpdateTimer = setTimeout(() => {
      updateInspector();
      inspectorUpdateTimer = null;
    }, delay);
  }

  /**
   * Force immediate inspector update (cancels any scheduled updates)
   */
  function forceInspectorUpdate() {
    if (inspectorUpdateTimer) {
      clearTimeout(inspectorUpdateTimer);
      inspectorUpdateTimer = null;
    }
    updateInspector();
  }

  /**
   * Mark inspector as needing update (clears cached HTML)
   */
  function invalidateInspector() {
    pipelineAudit.forcedInvalidations += 1;
    cachedInspectorBodyHtml = '';
  }

  // Initialize
  loadSectionStates();

  // ============================================================================
  // Public API
  // ============================================================================

  return {
    // State
    getInspectorTab,
    setInspectorTab,
    isInspectorVisible,
    getInspectorWidth,
    setInspectorWidth,
    inspectorWidthBounds,
    normalizedInspectorWidth,

    // Rendering
    renderInspector,
    updateInspector,
    clearInspector,
    patchDesignSection,

    // Section Management
    buildInspectorSection,
    toggleSection,
    getSectionState,
    setSectionState,

    // Update Lifecycle
    scheduleInspectorUpdate,
    forceInspectorUpdate,
    invalidateInspector,
    getPipelineAuditSnapshot,
  };
}

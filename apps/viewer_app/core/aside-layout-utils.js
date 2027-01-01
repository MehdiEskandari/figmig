import { createInspectorResizeController } from './inspector-resize-controller.js';

export function createAsideLayoutUtils({
  state,
  el,
  CONST,
  utils,
  canvasChromeInsets,
  preserveViewportScreenPosition,
  persistSidebarUiPrefs,
  persistLocalScene,
  renderCanvas,
  invalidateViewportGeometry = () => {},
  onSidebarLayout = () => {},
  onInspectorLayout = () => {},
  canResizeInspector = () => !state.uiMinimized,
}) {
  if (!state || !el || !CONST || !utils) {
    throw new TypeError('createAsideLayoutUtils requires state, el, CONST, and utils');
  }

  const sidebarLayoutMinimized = () => !!state.uiMinimized || !!el.appRoot?.classList?.contains('ui-minimized');

  const sidebarPagesHeightBounds = () => {
    const min = CONST.SIDEBAR_PAGES_MIN_HEIGHT;
    // During unminimize, state changes before the old minimized CSS is
    // removed. Its 48px toolbar and hidden page-list rect are not page-panel
    // constraints; neither publication nor preference serialization may use
    // those transient bounds to replace the user's saved split height.
    if (sidebarLayoutMinimized()) {
      return { min, max: Math.max(min, CONST.SIDEBAR_PAGES_DEFAULT_HEIGHT, Number(state.sidebarPagesHeight) || 0) };
    }
    if (!el.sidebar || !el.pageTabs) {
      return {
        min,
        max: Math.max(min, CONST.SIDEBAR_PAGES_DEFAULT_HEIGHT),
      };
    }
    const sidebarRect = el.sidebar.getBoundingClientRect();
    const pageTabsRect = el.pageTabs.getBoundingClientRect();
    if (!(sidebarRect.height > 0)) {
      return {
        min,
        max: Math.max(min, CONST.SIDEBAR_PAGES_DEFAULT_HEIGHT),
      };
    }
    const layersMinHeight = Math.max(
      Math.round(el.sidebarPanelHeader?.getBoundingClientRect?.().height || 0),
      CONST.SIDEBAR_LAYERS_MIN_HEIGHT,
    );
    const availableHeight = Math.max(sidebarRect.bottom - pageTabsRect.top, 0);
    return {
      min,
      max: Math.max(min, Math.round(availableHeight - layersMinHeight)),
    };
  };

  const sidebarWidthBounds = (inspectorWidth = state.inspectorWidth) => {
    const min = CONST.SIDEBAR_MIN_WIDTH;
    const appWidth = Math.round(
      el.appRoot?.getBoundingClientRect?.().width
      || window.innerWidth
      || (CONST.SIDEBAR_DEFAULT_WIDTH + CONST.INSPECTOR_DEFAULT_WIDTH + CONST.WORKSPACE_MIN_WIDTH),
    );
    const otherWidth = Math.max(Math.round(Number(inspectorWidth) || CONST.INSPECTOR_DEFAULT_WIDTH), CONST.INSPECTOR_MIN_WIDTH);
    const maxByViewport = Math.max(min, appWidth - otherWidth - CONST.WORKSPACE_MIN_WIDTH);
    return {
      min,
      max: Math.max(min, Math.min(CONST.SIDEBAR_MAX_WIDTH || CONST.ASIDE_MAX_WIDTH, maxByViewport)),
    };
  };

  const inspectorWidthBounds = (sidebarWidth = state.sidebarWidth) => {
    const min = CONST.INSPECTOR_MIN_WIDTH;
    const appWidth = Math.round(
      el.appRoot?.getBoundingClientRect?.().width
      || window.innerWidth
      || (CONST.SIDEBAR_DEFAULT_WIDTH + CONST.INSPECTOR_DEFAULT_WIDTH + CONST.WORKSPACE_MIN_WIDTH),
    );
    const otherWidth = Math.max(Math.round(Number(sidebarWidth) || CONST.SIDEBAR_DEFAULT_WIDTH), CONST.SIDEBAR_MIN_WIDTH);
    const maxByViewport = Math.max(min, appWidth - otherWidth - CONST.WORKSPACE_MIN_WIDTH);
    return {
      min,
      max: Math.max(min, Math.min(CONST.ASIDE_MAX_WIDTH, maxByViewport)),
    };
  };

  const normalizedSidebarWidth = (nextWidth, inspectorWidth = state.inspectorWidth) => {
    const bounds = sidebarWidthBounds(inspectorWidth);
    const fallback = utils.clamp(CONST.SIDEBAR_DEFAULT_WIDTH, bounds.min, bounds.max);
    if (!Number.isFinite(Number(nextWidth))) {
      return fallback;
    }
    return Math.round(utils.clamp(Number(nextWidth), bounds.min, bounds.max));
  };

  const normalizedInspectorWidth = (nextWidth, sidebarWidth = state.sidebarWidth) => {
    const bounds = inspectorWidthBounds(sidebarWidth);
    const fallback = utils.clamp(CONST.INSPECTOR_DEFAULT_WIDTH, bounds.min, bounds.max);
    if (!Number.isFinite(Number(nextWidth))) {
      return fallback;
    }
    return Math.round(utils.clamp(Number(nextWidth), bounds.min, bounds.max));
  };

  const applyAsideLayout = (options = {}) => {
    if (!el.appRoot) {
      return;
    }
    const clampState = options.clampState !== false;
    let nextSidebarWidth = Number(state.sidebarWidth);
    let nextInspectorWidth = Number(state.inspectorWidth);
    if (clampState) {
      nextSidebarWidth = normalizedSidebarWidth(nextSidebarWidth, nextInspectorWidth);
      nextInspectorWidth = normalizedInspectorWidth(nextInspectorWidth, nextSidebarWidth);
      nextSidebarWidth = normalizedSidebarWidth(nextSidebarWidth, nextInspectorWidth);
      state.sidebarWidth = nextSidebarWidth;
      state.inspectorWidth = nextInspectorWidth;
    } else {
      nextSidebarWidth = Math.max(Math.round(nextSidebarWidth || 0), CONST.SIDEBAR_MIN_WIDTH);
      nextInspectorWidth = Math.max(Math.round(nextInspectorWidth || 0), CONST.INSPECTOR_MIN_WIDTH);
    }
    el.appRoot.style.setProperty('--sidebar-width', `${nextSidebarWidth}px`);
    el.appRoot.style.setProperty('--inspector-width', `${nextInspectorWidth}px`);
    invalidateViewportGeometry();
    onSidebarLayout();
    if (options.publishInspector !== false) onInspectorLayout();
  };

  const syncAsideLayout = (options = {}) => {
    if (!el.appRoot || state.uiMinimized) {
      return;
    }
    applyAsideLayout(options);
  };

  const normalizedSidebarPagesHeight = (nextHeight) => {
    const bounds = sidebarPagesHeightBounds();
    const fallback = utils.clamp(CONST.SIDEBAR_PAGES_DEFAULT_HEIGHT, bounds.min, bounds.max);
    if (!Number.isFinite(Number(nextHeight))) {
      return fallback;
    }
    return Math.round(utils.clamp(Number(nextHeight), bounds.min, bounds.max));
  };

  const applySidebarPagesHeight = (options = {}) => {
    if (!el.pageTabs) {
      return;
    }
    const clampState = options.clampState !== false;
    const nextHeight = clampState
      ? normalizedSidebarPagesHeight(state.sidebarPagesHeight)
      : Math.max(Math.round(Number(state.sidebarPagesHeight) || 0), CONST.SIDEBAR_PAGES_MIN_HEIGHT);
    if (clampState) {
      state.sidebarPagesHeight = nextHeight;
    }
    onSidebarLayout();
  };

  const syncSidebarPagesLayout = (options = {}) => {
    if (sidebarLayoutMinimized() || !el.pageTabs || el.pageTabs.hidden || el.pageTabs.style.display === 'none') {
      return;
    }
    applySidebarPagesHeight(options);
  };

  let pendingAsideLayoutRender = 0;

  const scheduleAsideLayoutRender = () => {
    if (pendingAsideLayoutRender) {
      return;
    }
    pendingAsideLayoutRender = window.requestAnimationFrame(() => {
      pendingAsideLayoutRender = 0;
      renderCanvas(false);
    });
  };

  const inspectorResize = createInspectorResizeController({
    state, el, normalizedInspectorWidth, canvasChromeInsets,
    applyAsideLayout: options => applyAsideLayout({ ...options, publishInspector: false }),
    preserveViewportScreenPosition, persistSidebarUiPrefs, renderCanvas,
    canResize: canResizeInspector,
  });
  const resizeInspectorLayout = (value, phase, context) => {
    const accepted = inspectorResize.resize(value, phase, context);
    if (accepted && context.isCurrent()) onInspectorLayout();
    return accepted;
  };
  const disposeInspectorLayout = () => inspectorResize.dispose();

  // React owns Sidebar gestures. The engine accepts only numeric layout
  // intent, preserving camera compensation and preference persistence.
  const resizeSidebarLayout = (kind, value, phase = 'preview') => {
    if (kind === 'pages') {
      state.sidebarPagesHeight = normalizedSidebarPagesHeight(value);
      applySidebarPagesHeight({ clampState: false });
      if (phase !== 'preview') { persistSidebarUiPrefs(); persistLocalScene(); }
      return;
    }
    const beforeRect = el.sceneStage?.getBoundingClientRect() || null;
    const beforeInsets = canvasChromeInsets();
    state.sidebarWidth = normalizedSidebarWidth(value, state.inspectorWidth);
    applyAsideLayout({ clampState: false, publishInspector: false });
    preserveViewportScreenPosition(beforeRect, el.sceneStage?.getBoundingClientRect() || null, beforeInsets, canvasChromeInsets());
    onInspectorLayout();
    if (phase === 'preview') scheduleAsideLayoutRender();
    else { persistSidebarUiPrefs(); renderCanvas(false); }
  };

  return {
    sidebarPagesHeightBounds,
    sidebarWidthBounds,
    inspectorWidthBounds,
    normalizedSidebarWidth,
    normalizedInspectorWidth,
    applyAsideLayout,
    syncAsideLayout,
    normalizedSidebarPagesHeight,
    applySidebarPagesHeight,
    syncSidebarPagesLayout,
    scheduleAsideLayoutRender,
    resizeSidebarLayout,
    resizeInspectorLayout,
    disposeInspectorLayout,
  };
}

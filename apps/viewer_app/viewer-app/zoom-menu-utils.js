// Engine-to-React boundary. Menu state, rendering, input and event ownership
// live in the independent Editor app; camera and display actions stay here.
export function createZoomMenuUtils({
  state, currentZoomPercent, closeProfileMenu, closePrototypeViewMenu,
  sceneStageCenter, zoomAt, setZoomPercent, runSidebarMainItemAction,
  renderCanvas, dispatchMultiplayerCursorViewportChange,
  editorUi = window.FigmigEditorUI,
}) {
  if (!editorUi) throw new Error('Editor interface could not load. Refresh the page.');
  const fields = {
    'pixel-grid': 'showPixelGrid', 'snap-pixel-grid': 'snapToPixelGrid',
    'layout-guides': 'showLayoutGuides', rulers: 'showRulers',
    'multiplayer-cursors': 'showMultiplayerCursors', 'property-labels': 'showPropertyLabels', comments: 'showComments',
    'show-outlines': 'showOutlines', 'outlines-hidden-layers': 'outlinesIncludeHiddenLayers', 'outlines-object-bounds': 'outlinesIncludeObjectBounds',
  };
  const actions = {
    'pixel-grid': 'view.toggle-pixel-grid', 'snap-pixel-grid': 'preferences.toggle-snap-pixel-grid',
    rulers: 'view.toggle-rulers', 'property-labels': 'view.toggle-property-labels', comments: 'view.toggle-comments',
    'show-outlines': 'view.outline-show', 'outlines-hidden-layers': 'view.outline-hidden-layers', 'outlines-object-bounds': 'view.outline-object-bounds',
  };
  editorUi.connectViewOptions({
    snapshot: () => ({ percent: currentZoomPercent(), pixelPreview: ['1x', '2x'].includes(state.pixelPreviewMode) ? state.pixelPreviewMode : 'disabled',
      toggles: Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, !!state[field]])) }),
    closeOtherMenus() { closeProfileMenu(); closePrototypeViewMenu(); },
    setPercent(percent) { const center = sceneStageCenter(); setZoomPercent(percent, center.x, center.y); },
    zoom(action) {
      const center = sceneStageCenter();
      if (action === 'zoom-in' || action === 'zoom-out') zoomAt(center.x, center.y, action === 'zoom-in' ? 1.15 : 0.87, { deferSceneRefresh: true, sceneRefreshDelayMs: 180 });
      else if (action === 'zoom-fit') runSidebarMainItemAction('view.zoom-fit');
      else if (['zoom-50', 'zoom-100', 'zoom-200'].includes(action)) setZoomPercent(Number(action.slice(5)), center.x, center.y);
    },
    toggle(option) {
      if (actions[option]) runSidebarMainItemAction(actions[option]);
      else if (option === 'layout-guides') { state.showLayoutGuides = !state.showLayoutGuides; renderCanvas(false); }
      else if (option === 'multiplayer-cursors') { state.showMultiplayerCursors = !state.showMultiplayerCursors; dispatchMultiplayerCursorViewportChange(); }
    },
    preview(mode) { if (['disabled', '1x', '2x'].includes(mode)) state.pixelPreviewMode = mode; },
  });
  return {
    renderZoomMenu: () => editorUi.publishViewOptions(),
    closeZoomMenu: (options = {}) => editorUi.closeViewOptions(options),
  };
}

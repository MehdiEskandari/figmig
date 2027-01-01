// Playback remains engine-owned; React owns the launch controls and menu.
export function createPrototypeViewMenuController({
  state, closeProfileMenu, closeZoomMenu,
  presentPrototypeEditorSelection, previewPrototypeEditorSelection,
  editorUi = window.FigmigEditorUI,
}) {
  if (!editorUi) throw new Error('Editor interface could not load. Refresh the page.');
  editorUi.connectPrototypeLaunch({
    snapshot: () => state.prototypeViewMode === 'preview' ? 'preview' : 'present',
    closeOtherMenus() { closeProfileMenu(); closeZoomMenu({ restoreInput: true }); },
    launch(mode, returnFocus) {
      state.prototypeViewMode = mode === 'preview' ? 'preview' : 'present';
      return state.prototypeViewMode === 'preview'
        ? previewPrototypeEditorSelection(returnFocus)
        : presentPrototypeEditorSelection();
    },
  });
  return {
    renderPrototypeViewMenu: () => editorUi.publishPrototypeLaunch(),
    closePrototypeViewMenu: (options = {}) => editorUi.closePrototypeLaunch(options),
  };
}

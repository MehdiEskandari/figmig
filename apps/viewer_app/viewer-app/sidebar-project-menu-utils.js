// React owns the complete project-menu surface. This boundary publishes
// document/branch state and forwards commands to the existing engine owners.
export function createSidebarProjectMenuUtils({
  state,
  el,
  getProjectMenuSnapshot,
  runSidebarProjectMenuAction,
  closeSidebarMainMenu,
  closeContextMenu,
  closeZoomMenu,
  closePrototypeViewMenu,
  closeProfileMenu,
  closeActiveDesignFlyouts,
  windowRef,
  editorUi = windowRef?.FigmigEditorUI || globalThis.window?.FigmigEditorUI,
}) {
  if (!editorUi) throw new Error('Editor interface could not load. Refresh the page.');
  editorUi.connectProjectMenu({
    snapshot: () => getProjectMenuSnapshot(),
    isTriggerVisible: () => !!el.sidebarTitleMenuTrigger?.offsetParent,
    closeOtherMenus() {
      closeSidebarMainMenu();
      closeContextMenu();
      closeZoomMenu({ restoreInput: true });
      closePrototypeViewMenu();
      closeProfileMenu();
      if (state.activeColorEditor || state.activeDesignMenu) closeActiveDesignFlyouts();
    },
    dispatch: action => runSidebarProjectMenuAction(action),
  });
  return {
    renderSidebarProjectMenu: () => editorUi.publishProjectMenu(),
    closeSidebarProjectMenu: (options = {}) => editorUi.closeProjectMenu(options),
  };
}

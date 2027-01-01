// Engine command boundary only. React owns the Help DOM and keyboard/pointer
// lifecycle; its Zustand store owns the menu's open and focus state.
export function createHelpWidgetMenuController({
  state,
  closeContextMenu,
  closeZoomMenu,
  closePrototypeViewMenu,
  closeProfileMenu,
  closeSidebarMainMenu,
  closeSidebarProjectMenu,
  closeActiveDesignFlyouts,
  openKeyboardShortcutsPanel,
  flashToolHint,
  editorUi = globalThis.window?.FigmigEditorUI,
}) {
  editorUi?.connectHelpMenu({
    closeOtherMenus() {
      closeContextMenu();
      closeZoomMenu({ restoreInput: true });
      closePrototypeViewMenu();
      closeProfileMenu();
      closeSidebarMainMenu();
      closeSidebarProjectMenu();
      if (state.activeColorEditor || state.activeDesignMenu) closeActiveDesignFlyouts();
    },
    openKeyboardShortcuts: (options) => openKeyboardShortcutsPanel(options),
    showHint: (message, duration) => flashToolHint(message, duration),
  });
  return {
    closeHelpWidgetMenu(options = {}) { editorUi?.closeHelpMenu(options); },
  };
}

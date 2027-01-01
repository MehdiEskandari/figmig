// The editor retains command resolution and execution. This boundary only
// exposes those commands and per-event feedback metadata to the React drawer.
export function createKeyboardShortcutsReactAdapter({
  closeContextMenu,
  closeZoomMenu,
  closePrototypeViewMenu,
  closeProfileMenu,
  closeSidebarMainMenu,
  closeSidebarProjectMenu,
  restoreHelpFocus,
  viewerShortcutEditableTarget,
  shortcutCommandForKeydown,
  editorUi = globalThis.window?.FigmigEditorUI,
}) {
  const feedbackEvents = new WeakMap();
  editorUi?.connectKeyboardShortcuts({
    closeOtherMenus() {
      closeContextMenu(); closeZoomMenu({ restoreInput: true }); closePrototypeViewMenu();
      closeProfileMenu(); closeSidebarMainMenu(); closeSidebarProjectMenu();
    },
    restoreHelpFocus,
    isEditableTarget: target => viewerShortcutEditableTarget(target),
    shortcutCommand: event => String(shortcutCommandForKeydown(event) || ''),
    markFeedbackEvent(event, commandId) { feedbackEvents.set(event, Object.freeze({ commandId })); },
  });
  return {
    openKeyboardShortcutsPanel(options = {}) { editorUi?.openKeyboardShortcuts(options); },
    closeKeyboardShortcutsPanel(options = {}) { editorUi?.closeKeyboardShortcuts(options); },
    triggerKeyboardShortcutFeedbackForLabel(tabId, label) { return editorUi?.feedbackKeyboardShortcutForLabel(tabId, label) || false; },
    readKeyboardShortcutFeedbackEvent(event) { return feedbackEvents.get(event); },
  };
}

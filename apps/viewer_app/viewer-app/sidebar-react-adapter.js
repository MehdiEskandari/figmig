// Sidebar UI state is held by React/Zustand. Document/page commands and
// camera-compensated layout remain native editor responsibilities.
export function createSidebarReactAdapter({
  getSidebarSnapshot,
  getSidebarScopeKey,
  getInitialSidebarUi,
  sidebarUiChanged,
  executeSidebarCommand,
  resizeSidebar,
  measureSidebarLayout,
  closeOtherMenus,
  openSidebarFind,
  flashToolHint,
  editorUi = globalThis.window?.FigmigEditorUI,
}) {
  if (!editorUi) throw new Error('Editor interface could not load. Refresh the page.');
  editorUi.connectSidebar({
    scopeKey: () => getSidebarScopeKey(),
    snapshot: () => getSidebarSnapshot(),
    initialUi: () => getInitialSidebarUi(),
    uiChanged: previous => sidebarUiChanged(previous),
    execute: (command, context) => executeSidebarCommand(command, context),
    resize: (kind, value, phase, context) => resizeSidebar(kind, value, phase, context),
    measureLayout: () => measureSidebarLayout?.(),
    closeOtherMenus: () => closeOtherMenus(),
    openFind: returnFocus => openSidebarFind({ returnFocus }),
    showHint: message => flashToolHint(message),
  });
  return {
    publishSidebar: () => editorUi.publishSidebar(),
    getSidebarUi: () => editorUi.getSidebarUi(),
    patchSidebarUi: (patch, options) => editorUi.patchSidebarUi(patch, options),
    setSidebarRoute: (mode, tab) => editorUi.setSidebarRoute(mode, tab),
    beginPageRename: pageId => editorUi.beginPageRename(pageId),
    cancelPageRename: options => editorUi.cancelPageRename(options),
    isPageRenaming: () => editorUi.isPageRenaming(),
    closeSidebarPageMenu: focusPage => editorUi.closeSidebarPageMenu(focusPage),
    cancelSidebarInteractions: () => editorUi.cancelSidebarInteractions(),
  };
}

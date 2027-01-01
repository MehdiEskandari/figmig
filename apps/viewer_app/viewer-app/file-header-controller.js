const activeControllers = new WeakMap();
export const FILE_HEADER_OFFLINE_EVENT = 'figma:offline-header-status-changed';
export const FILE_HEADER_ACCESS_EVENT = 'figma:session-access-changed';

// This boundary only mirrors engine presentation and delegates commands. It
// never mutates the document, React DOM, or synchronous minimized geometry.
export function createFileHeaderController({ getSnapshot, closeOtherMenus, renameBranch, commitFileName, setMinimized, openMissingFonts, renameStateChanged, windowRef, editorUi }) {
  const win = windowRef || window;
  const ui = editorUi || win.FigmigEditorUI;
  if (!ui) throw new Error('Editor interface could not load. Refresh the page.');
  activeControllers.get(win)?.();
  const engine = {
    snapshot: () => ({ ...getSnapshot(), offline: win.FigmaViewerOffline?.headerStatus?.() || { visible: false, message: '' } }),
    closeOtherMenus, renameBranch, commitFileName, setMinimized, openMissingFonts, renameStateChanged,
  };
  ui.connectFileHeader(engine);
  const publish = () => ui.publishFileHeader();
  win.addEventListener?.(FILE_HEADER_OFFLINE_EVENT, publish);
  win.addEventListener?.(FILE_HEADER_ACCESS_EVENT, publish);
  function dispose() {
    win.removeEventListener?.(FILE_HEADER_OFFLINE_EVENT, publish);
    win.removeEventListener?.(FILE_HEADER_ACCESS_EVENT, publish);
    if (activeControllers.get(win) === dispose) activeControllers.delete(win);
  }
  activeControllers.set(win, dispose);
  return {
    renderFileHeader: publish,
    startFileTitleRename: () => ui.beginFileRename(),
    cancelFileTitleRename: (options = {}) => ui.cancelFileRename(options),
    isFileTitleRenaming: () => ui.isFileRenaming(),
    dispose,
  };
}

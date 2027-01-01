// Publish metadata only. Document snapshots, API revisions, persistence and
// preview restoration remain with the existing history engine.
export function createVersionHistoryReactAdapter({
  getVersionHistorySnapshot,
  openVersionHistory,
  closeVersionHistory,
  previewVersionHistoryEntry,
  runVersionHistoryAction,
  saveVersionHistoryDialog,
  flashToolHint,
  createOperationId = () => globalThis.crypto?.randomUUID?.() || '',
  editorUi = globalThis.window?.FigmigEditorUI,
}) {
  if (!editorUi) throw new Error('Editor interface could not load. Refresh the page.');
  editorUi.connectVersionHistory({
    snapshot: () => getVersionHistorySnapshot(),
    open: options => openVersionHistory(options),
    close: options => closeVersionHistory(options),
    preview: entryId => previewVersionHistoryEntry(entryId),
    runAction: (action, entryId) => runVersionHistoryAction(action, entryId),
    save: request => saveVersionHistoryDialog(request),
    createOperationId,
    showHint: (message, duration) => flashToolHint(message, duration),
  });
  return {
    publishVersionHistory: () => editorUi.publishVersionHistory(),
    openVersionHistoryDialog: (mode = 'add', entryId = '') => editorUi.openVersionHistoryDialog(mode, entryId),
    closeVersionHistoryDialog: (options = {}) => editorUi.closeVersionHistoryDialog(options),
    closeVersionHistoryMenus: () => editorUi.closeVersionHistoryMenus(),
  };
}

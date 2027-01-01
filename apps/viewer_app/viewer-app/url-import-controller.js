// The form and request lifetime live in the React feature. This boundary only
// identifies the current document and delegates editor-wide close/navigation.
export function createUrlImportController({ viewerContext = {}, closeOtherSurfaces, windowRef, editorUi }) {
  const win = windowRef || window;
  const ui = editorUi || win.FigmigEditorUI;
  if (!ui) throw new Error('Editor interface could not load. Refresh the page.');
  ui.connectUrlImport({
    origin: win.location.origin,
    contextKey: () => JSON.stringify([viewerContext.me?.id || '', viewerContext.documentId || '']),
    closeOtherSurfaces,
    navigate: viewerUrl => win.location.assign(viewerUrl),
  });
  return {
    openUrlImportModal: () => ui.openUrlImport(),
    closeUrlImportModal: (options = {}) => ui.closeUrlImport(options),
    renderUrlImportModal: () => ui.publishUrlImport(),
  };
}

// Native editor commands keep their existing entry point; React owns the modal,
// form state, owner-session transport, request lifecycle, and focus isolation.
export function createEditorSettingsController(options = {}) {
  if (!options.root) return Object.freeze({ open() {}, close() {}, isOpen: () => false });
  const windowRef = options.windowRef || globalThis.window;
  const editorUi = options.editorUi || windowRef?.FigmigEditorUI;
  if (!editorUi || ['connectEditorSettings', 'openEditorSettings', 'closeEditorSettings', 'isEditorSettingsOpen'].some(name => typeof editorUi[name] !== 'function')) throw new Error('Editor interface could not load. Refresh the page.');
  let storage = options.storage;
  if (storage === undefined) { try { storage = windowRef?.localStorage || null; } catch { storage = null; } }
  const fetchFn = options.fetchFn || windowRef?.fetch?.bind(windowRef);
  editorUi.connectEditorSettings({
    apiBase: String(options.apiBase || windowRef?.FIGMA_API_BASE || 'http://127.0.0.1:8080').replace(/\/+$/, ''),
    storage,
    fetchFn,
    notify: typeof options.onToast === 'function' ? options.onToast : () => {},
    async copyText(value) {
      const clipboard = windowRef?.navigator?.clipboard;
      if (!clipboard?.writeText) throw new Error('Clipboard access was unavailable.');
      await clipboard.writeText(value);
    },
  });
  return Object.freeze({
    open: tab => editorUi.openEditorSettings(tab),
    close: () => editorUi.closeEditorSettings(),
    isOpen: () => editorUi.isEditorSettingsOpen(),
  });
}

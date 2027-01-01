import { createEditorContextMenuReactAdapter, projectEditorContextMenuItems } from './context-menu-react-adapter.js';

const literal = item => {
  const projected = projectEditorContextMenuItems([item])[0];
  if (!projected || projected.type !== 'action') return '';
  const { key: _key, ...value } = projected;
  return JSON.stringify(value);
};
const matching = (items, published) => (items || []).find(item => item?.type !== 'divider'
  && item?.disabled !== true && literal(item) === literal(published));

/** Native request provenance and hit-test candidates stay outside UI state.
 * Every activation rechecks current native eligibility at each published depth.
 * Closing releases the packet, while an already-started command retains its
 * captured packet and is fenced by the adapter's independent live context.
 */
export function createContextMenuNativeOwner({
  getContext, rootItems, childItems, canExecute, prepare, execute, focusCanvas, onError, editorUi,
}) {
  let packet = null;
  let generation = 0;
  let requestGeneration = 0;
  let observedContext = null;
  let observedDocument = null;
  let preparing = false;
  const contextKey = value => JSON.stringify([value.available, value.scopeKey, value.pageId, value.ownerKey]);
  const documentKey = value => JSON.stringify([value.available, value.scopeKey, value.pageId]);
  const adapter = createEditorContextMenuReactAdapter({
    getContext, editorUi, focusCanvas, onError,
    resolveChildren(command) { return packet ? childItems(command.item, command.level, packet) : []; },
    validateItem(command) {
      const captured = packet;
      if (!captured) return false;
      let items = rootItems(captured);
      for (let level = 0; level < command.path.length; level++) {
        const parent = matching(items, command.path[level]);
        if (!parent?.submenu) return false;
        items = childItems(parent, level, captured);
      }
      const current = matching(items, command.item);
      return packet === captured && !!current && (current.submenu || canExecute(current));
    },
    executeItem(command, context) {
      const captured = packet;
      if (!captured || !context.isCurrent()) return false;
      const ticket = generation;
      // Native target selection is synchronous command preparation. Capture
      // the continuation scope after that selection, before any async work.
      preparing = true;
      try { prepare?.(command, captured); } finally { preparing = false; }
      const expected = getContext();
      if (generation !== ticket || !expected.available || expected.scopeKey !== context.scopeKey || expected.pageId !== context.pageId) return false;
      observedContext = contextKey(expected);
      const requestTicket = requestGeneration;
      const isCurrent = () => {
        const current = getContext();
        return generation === ticket && current.available && current.scopeKey === expected.scopeKey
          && current.pageId === expected.pageId && current.ownerKey === expected.ownerKey;
      };
      // A committed mutation changes its own source revision. Its successful
      // result remains reportable, but never across a new request/document.
      const canReportCommit = () => requestGeneration === requestTicket && documentKey(getContext()) === documentKey(expected);
      return execute(command, { ...context, isCurrent, canReportCommit }, captured);
    },
    onClosed() { packet = null; },
  });
  return Object.freeze({
    open(x, y, items, options = {}) {
      if (!options.nativeRoot) return false;
      generation += 1;
      requestGeneration += 1;
      const current = getContext();
      observedContext = contextKey(current);
      observedDocument = documentKey(current);
      const candidates = Object.freeze((options.nativeRoot.candidates || []).map(candidate => Object.freeze({ ...candidate })));
      const nextPacket = Object.freeze({ ...options.nativeRoot, candidates });
      packet = nextPacket;
      const opened = adapter.openContextMenu(x, y, items, options);
      if (!opened && packet === nextPacket) packet = null;
      return opened;
    },
    close(options) { generation += 1; requestGeneration += 1; adapter.closeContextMenu(options); },
    publish() {
      const current = getContext(), next = contextKey(current), nextDocument = documentKey(current);
      if (!preparing && observedContext !== null && observedContext !== next) generation += 1;
      if (observedDocument !== null && observedDocument !== nextDocument) requestGeneration += 1;
      observedContext = next;
      observedDocument = nextDocument;
      adapter.publishContextMenu();
    },
    isOpen: adapter.isContextMenuOpen,
  });
}

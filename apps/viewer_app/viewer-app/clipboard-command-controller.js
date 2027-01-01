export function createClipboardCommandController({
  buildClipboardPayloadFromSelection,
  copyTextToClipboard,
  copyClipboardPayload,
  flashToolHint,
  nodeById,
  state,
  captureStructuralEraserForBranch,
  deleteNodeBranch,
  scheduleStructuralEraserClear,
  structuralMutationFinalize,
  withLocalHistorySuppressed,
  pushLocalHistorySnapshot,
  onCopyPayload,
  getCachedClipboardPayload,
  readClipboardPayload,
  readTextFromClipboard,
  parseClipboardPayloadText,
  pasteClipboardPayload,
}) {
  function copySelectionCommand({ cut = false, isCurrent = () => true } = {}) {
    if (!isCurrent()) return false;
    const payload = buildClipboardPayloadFromSelection();
    if (!payload) {
      return false;
    }
    payload.operation = cut ? 'cut' : 'copy';
    if (typeof onCopyPayload === 'function') {
      onCopyPayload(payload);
    }

    if (!isCurrent()) return false;
    const copyPayload = typeof copyClipboardPayload === 'function'
      ? () => copyClipboardPayload(payload, { isCurrent })
      : () => copyTextToClipboard(JSON.stringify(payload), { isCurrent });
    let pendingCopy;
    try {
      // Invoke immediately while the browser still owns the trusted activation.
      pendingCopy = copyPayload();
    } catch (_) {
      if (isCurrent()) flashToolHint('Clipboard access blocked', 1800);
      return false;
    }
    void Promise.resolve(pendingCopy).then((copied) => {
      if (!isCurrent()) return;
      if (!copied) {
        flashToolHint('Clipboard access blocked', 1800);
        return;
      }
      const count = payload.nodes.length;
      const label = count === 1 ? 'layer' : 'layers';
      if (cut) {
        const rootsToDelete = Array.isArray(payload.root_ids) ? payload.root_ids.slice() : [];
        const erasers = [];
        pushLocalHistorySnapshot('cut selection');
        withLocalHistorySuppressed(() => {
          for (const rootId of rootsToDelete) {
            if (nodeById.has(rootId)) {
              const node = nodeById.get(rootId);
              const fallbackParent = node?.parentId || null;
              const eraser = captureStructuralEraserForBranch(rootId);
              if (eraser) {
                erasers.push(eraser);
              }
              deleteNodeBranch(rootId, {
                preserveComponentInstances: true,
              });
              if (fallbackParent && state.selectedId === rootId) {
                state.selectedId = fallbackParent;
                state.selectedLayerTreeId = fallbackParent;
              }
            }
          }
        });
        state.structuralErasers = erasers;
        structuralMutationFinalize(state.selectedId, {
          expandId: state.selectedId,
          previewBranch: false,
        });
        if (erasers.length) {
          scheduleStructuralEraserClear();
        }
        flashToolHint(`Cut ${count} ${label}`, 1400);
        return;
      }
      flashToolHint(`Copied ${count} ${label}`, 1400);
    }).catch(() => {
      if (isCurrent()) flashToolHint('Clipboard access blocked', 1800);
    });
    return true;
  }

  function applyPasteOverSelectionPayload(payload, isCurrent = () => true) {
    if (!isCurrent()) return false;
    const result = typeof pasteClipboardPayload === 'function'
      ? pasteClipboardPayload(payload, { mode: 'over-selection' })
      : null;
    if (!result?.ok) {
      flashToolHint('Copy a layer before using Paste over selection.', 1600);
      return false;
    }
    flashToolHint(
      result.count === 1
        ? 'Layer pasted over selection.'
        : `${result.count} layers pasted over selection.`,
      1400,
    );
    return true;
  }

  function pasteOverSelectionCommand({ isCurrent = () => true } = {}) {
    if (!isCurrent()) return false;
    const cachedPayload = typeof getCachedClipboardPayload === 'function'
      ? getCachedClipboardPayload()
      : null;
    if (!isCurrent()) return false;
    if (typeof readClipboardPayload === 'function') {
      void Promise.resolve(readClipboardPayload())
        .then((result) => {
          if (!isCurrent()) return;
          applyPasteOverSelectionPayload(
            result?.available === false ? cachedPayload : result?.payload || null,
            isCurrent,
          );
        })
        .catch(() => {
          applyPasteOverSelectionPayload(cachedPayload, isCurrent);
        });
      return true;
    }
    if (typeof readTextFromClipboard !== 'function' || typeof parseClipboardPayloadText !== 'function') {
      return applyPasteOverSelectionPayload(cachedPayload, isCurrent);
    }
    void Promise.resolve(readTextFromClipboard())
      .then((rawText) => {
        if (!isCurrent()) return;
        const payload = rawText === null
          ? cachedPayload
          : parseClipboardPayloadText(rawText);
        applyPasteOverSelectionPayload(payload, isCurrent);
      })
      .catch(() => {
        applyPasteOverSelectionPayload(cachedPayload, isCurrent);
      });
    return true;
  }

  return {
    copySelectionCommand,
    pasteOverSelectionCommand,
  };
}

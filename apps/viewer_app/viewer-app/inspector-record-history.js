const sameEntries = (actual, expected) => actual.length === expected.length
  && actual.every((entry, index) => entry === expected[index]);

/** One native gesture's bounded history ownership. This owns only references
 * to native snapshots; their serialization and inverse records remain native. */
export function createInspectorRecordHistory({
  history, pushDocument, pushLocal, pushFull, createFull, refreshDocument, clone, historyDomain = 'inspector-layout',
}) {
  const cursor = () => ({ undo: history.undo.slice(), redo: history.redo.slice() });
  const owns = captured => !!captured.historyOwned
    && sameEntries(history.undo, captured.historyOwned.undo)
    && sameEntries(history.redo, captured.historyOwned.redo);
  function capture(captured) {
    captured.historyBefore = cursor();captured.historyOwned = null;
    captured.documentHistorySnapshot = null;captured.historyKind = null;
  }
  function willWrite(captured, changes, metadata) {
    if (!changes.length || !metadata.isCurrent()) return false;
    if (captured.historyOwned && !owns(captured)) return false;
    if (!captured.historyOwned && (!sameEntries(history.undo, captured.historyBefore.undo)
      || !sameEntries(history.redo, captured.historyBefore.redo))) return false;
    const docs = changes.filter(change => change.owner === 'document'), locals = changes.filter(change => change.owner === 'local');
    if (!captured.historyOwned) {
      if (!locals.length) {
        captured.documentHistorySnapshot = pushDocument(captured.historyLabel,
          docs.map(change => ({ nodeId: change.id, before: change.previousRecord, after: change.record })), {
            interactionId: metadata.interactionId, changesAlreadyFiltered: true,
            presentation: { source: metadata.source || 'inspector-layout-continuous', kind: metadata.kind || 'layout', interactionId: metadata.interactionId },
            ...(captured.textEditorHistory ? { textEditorHistory: captured.textEditorHistory } : {}),
          });
        captured.historyKind = 'document';
      } else if (!docs.length) {
        pushLocal(captured.historyLabel, metadata);captured.historyKind = 'local';
      } else {
        pushFull(captured.historyLabel, { ...metadata, historyDomain });captured.historyKind = 'mixed';
      }
      if (sameEntries(history.undo, captured.historyBefore.undo)) return false;
    } else if (captured.historyKind === 'document') {
      if (!refreshDocument(captured, docs.map(change => ({ nodeId: change.id, node: change.record })), !!locals.length)) return false;
      if (captured.textEditorHistory && captured.documentHistorySnapshot?.textEditorHistory) {
        captured.documentHistorySnapshot.textEditorHistory.after = clone(captured.textEditorHistory.after);
      }
      if (locals.length) captured.historyKind = 'mixed';
    } else if (captured.historyKind === 'local' && docs.length) {
      const full = createFull(captured.historyLabel, { historyDomain });
      const originals = new Map(captured.originals.filter(target => target.owner === 'local').map(target => [target.id, target.record]));
      full.localObjects = full.localObjects.map(record => originals.has(record.id) ? clone(originals.get(record.id)) : record);
      history.undo[history.undo.length - 1] = full;captured.historyKind = 'mixed';
    }
    // An upgrade replaces the top snapshot. Claim the replacement before any
    // record subscriber runs, so cancellation restores even at the history cap.
    captured.historyOwned = cursor();
    return metadata.isCurrent();
  }
  return Object.freeze({ capture, willWrite, owns,
    rollback(captured) {
      if (!owns(captured)) return false;
      history.undo = captured.historyBefore.undo.slice();history.redo = captured.historyBefore.redo.slice();
      return true;
    },
  });
}

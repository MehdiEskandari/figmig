/** Native record/history boundary. Both writes complete before UI publication.
 * The transaction acknowledges writePreview's returned record before refresh. */
export function createVectorToolbeltNativePorts({
  readNode, equivalent, canWrite, syncRecord, suppressHistory, suppressRealtime,
  captureHistory, restoreHistory, pushHistory, mirror, refresh, persist, report,
}) {
  function writePreview(id, next) {
    if (!canWrite()) return null;
    const current = readNode(id);if (!current || !next) return null;
    if (current === next || equivalent(current, next)) return current;
    suppressHistory(() => syncRecord(id, next));
    const accepted = readNode(id);return accepted === next ? accepted : null;
  }
  return Object.freeze({
    writePreview,
    publishPreview: refresh,
    commit(original, preview, result, kind, operation) {
      if (!canWrite() || !operation.isCurrent()) return false;
      const id = original.id, before = readNode(id);if (!before || before !== preview) return false;
      const cursor = captureHistory(), changed = !equivalent(original, preview);
      let owned = before, accepted = null, pushed = null;
      try {
        suppressRealtime(() => {
          suppressHistory(() => syncRecord(id, original));
          if (readNode(id) !== original) throw new Error('Vector source was replaced.');
          owned = original;
          if (!operation.isCurrent() || !canWrite()) throw new Error('Vector operation was retired.');
          if (changed) { pushHistory(kind === 'simplify' ? 'simplify vector' : 'offset vector');pushed = captureHistory(); }
          suppressHistory(() => syncRecord(id, preview));
          if (readNode(id) !== preview) throw new Error('Vector source was replaced.');
          accepted = preview;owned = preview;
        });
      } catch (error) {
        // A foreign successor remains authoritative; only our own partial
        // domain write may be unwound. The outer transaction owns cancellation.
        if (canWrite() && readNode(id) === owned) {
          suppressRealtime(() => suppressHistory(() => syncRecord(id, before)));
        }
        if (pushed) restoreHistory(cursor, pushed);
        throw error;
      }
      // A UI/persistence notification cannot turn an accepted domain commit
      // back into a cancellable preview. Keep its history and final record.
      const notify = (phase, error) => { try { report(phase, { kind, result, error }); } catch { /* Reporting cannot revoke a committed record. */ } };
      try { mirror(id, accepted, original); } catch (error) { notify('mirror-error', error); }
      if (changed) { try { persist(); } catch (error) { notify('persistence-error', error); } }
      try { refresh(); } catch (error) { notify('publication-error', error); }
      notify(changed ? 'commit' : 'noop');
      return true;
    },
  });
}

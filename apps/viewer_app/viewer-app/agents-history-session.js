/** Group one prompt's synchronous native mutations across awaited reviews.
 * History remains native. A user/peer edit or a moved history cursor ends the
 * group; a later repair receives its own normal undo entry instead of absorbing
 * an unrelated edit into this request's baseline.
 */
export function createAgentsHistorySession({ history, getMutationVersion, applyActions, clone }) {
  let owner = null;
  const top = () => history.undo[history.undo.length - 1] || null;
  const full = entry => !entry?.kind && Array.isArray(entry?.nodes);
  function merge(previous, next) {
    if (previous.kind === 'document-node-changes' && next.kind === 'document-node-changes') {
      const changes = new Map(previous.changes.map(change => [change.nodeId, clone(change)]));
      for (const change of next.changes) {
        const existing = changes.get(change.nodeId);
        if (existing) existing.after = clone(change.after);
        else changes.set(change.nodeId, clone(change));
      }
      previous.changes = [...changes.values()];
      return previous;
    }
    // Full snapshots and local-object snapshots compute their redo image when
    // Undo runs. Their original baseline already owns a contiguous repair.
    if (full(previous) || (previous.kind === 'local-objects' && next.kind === 'local-objects')) return previous;
    if (previous.kind === 'document-node-changes' && full(next)) {
      const before = new Map(previous.changes.map(change => [change.nodeId, change.before]));
      next.nodes = next.nodes.map(node => before.has(node.id) ? clone(before.get(node.id)) : node);
      for (const key of ['selectedId', 'selectedLayerTreeId', 'selectedLayerTreeIds', 'layerSelectionAnchorId', 'layerKeyboardNavigationActive', 'pageId']) {
        next[key] = previous[key] == null ? previous[key] : clone(previous[key]);
      }
      next.label = previous.label;
      return next;
    }
    return null;
  }
  return function applyPromptActions(actions, context, options = {}) {
    const previous = top(), length = history.undo.length;
    const canGroup = options.recordHistory === false && owner?.entry === previous
      && owner.length === length && owner.redo === history.redo
      && Object.is(owner.version, getMutationVersion())
      && !history.applying && history.suppressRecordDepth === 0;
    // Capture a real native delta even for repairs. Compact entries need the
    // complete after-image and any newly affected reflow records for Redo.
    const result = applyActions(actions, context, { ...options, recordHistory: true });
    const next = top();
    const previousIndex = history.undo.indexOf(previous);
    const oneAdded = next !== previous && next && (previousIndex === history.undo.length - 2 || (length === 0 && history.undo.length === 1));
    let mergedEntry = null;
    if (canGroup && oneAdded) {
      const merged = merge(previous, next);
      if (merged) {
        history.undo.splice(previousIndex, 2, merged);
        mergedEntry = merged;
      }
    }
    if (oneAdded || mergedEntry || (canGroup && history.undo.length === length && top() === previous)) {
      owner = { entry: top(), length: history.undo.length, redo: history.redo, version: getMutationVersion() };
    } else owner = null;
    return result;
  };
}

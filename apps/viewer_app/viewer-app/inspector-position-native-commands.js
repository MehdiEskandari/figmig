const alignmentChoices = Object.freeze({
  left: ['horizontal', 'Align Left'], 'center-x': ['horizontal', 'Align H Center'], right: ['horizontal', 'Align Right'],
  top: ['vertical', 'Align Top'], 'center-y': ['vertical', 'Align V Center'], bottom: ['vertical', 'Align Bottom'],
});
const constraints = Object.freeze({
  horizontal: new Set(['LEFT', 'RIGHT', 'LEFT_RIGHT', 'CENTER', 'SCALE']),
  vertical: new Set(['TOP', 'BOTTOM', 'TOP_BOTTOM', 'CENTER', 'SCALE']),
});
const moreActions = new Set(['tidy-up', 'distribute-horizontal-spacing', 'distribute-vertical-spacing']);
const sameScope = (left, right) => left.scopeKey === right.scopeKey
  && left.pageId === right.pageId && left.selectionKey === right.selectionKey;

/** Literal command ingress to the existing setNodeChoice/history owner.
 * Returns acceptance of the dispatch, not a promise that records changed. */
export function createInspectorPositionCommandExecutor({ getContext, read, setNodeChoice, history }) {
  return (command, operation) => {
    if (!operation?.isCurrent?.()) return false;
    const scope = getContext();
    if (!scope.available || !scope.editable || !sameScope(scope, operation)) return false;
    const view = read();
    if (!view?.visible || !operation.isCurrent()) return false;
    let choice, historyDirection;
    switch (command?.kind) {
      case 'align': if (view.alignmentEnabled && alignmentChoices[command.alignment]) choice = ['align-node', ...alignmentChoices[command.alignment]];break;
      case 'rotate': if (view.rotateEnabled) choice = ['rotate-node', '', '90'];break;
      case 'flip': if (view.flipEnabled && ['horizontal', 'vertical'].includes(command.axis)) choice = ['flip-node', command.axis, ''];break;
      case 'constraint': if (view.constraints && constraints[command.axis]?.has(command.value)) choice = ['set-constraint', command.axis, command.value];break;
      case 'layout-positioning': if (view.autoLayoutChild && ['FLOW', 'ABSOLUTE'].includes(command.value)) choice = ['set-layout-positioning', '', command.value];break;
      case 'more': if (view.more !== 'none' && moreActions.has(command.action) && !(view.more === 'variant' && command.action === 'tidy-up')) choice = ['position-more-action', '', command.action];break;
      case 'history': if (['undo', 'redo'].includes(command.direction)) historyDirection = command.direction;break;
      default: return false;
    }
    const current = getContext();
    if ((!choice && !historyDirection) || !operation.isCurrent() || !current.available || !current.editable || !sameScope(scope, current)) return false;
    if (historyDirection) return history(historyDirection) === true;
    setNodeChoice(...choice);
    return true;
  };
}

/** Position-only extraction of native numeric dispatch. All geometry/branch,
 * local-object conversion, affine rotation and history remain injected native
 * owners. Their writes must honor the acknowledgement metadata supplied by the
 * transaction; no DOM carrier or dataset is manufactured here. */
export function createInspectorPositionScalarWriter({
  readSelection,
  positionValues, positionParent, roundMetric, normalizeRotation, isNativeLine,
  commitTranslations, commitBranchPosition, updateSingle, commitSelection,
  beginRotationSelectionPreview, rotateRecord, formatMetric, formatDegrees,
}) {
  return (captured, value, lifecycle) => {
    if (!lifecycle.isCurrent() || !Number.isFinite(value)) return false;
    const { property } = captured;
    const current = readSelection(captured);
    if (!current || !lifecycle.isCurrent()) return false;
    const { selection, node } = current;
    const options = {
      ...lifecycle, history: false, kind: 'position', interactive: true, scheduleRefresh: false,
      source: property === 'rotation' && selection.isMulti ? 'inspector-rotation-continuous' : 'inspector-position-continuous',
      preserveSceneDocumentRaster: true, preservePendingSceneDocumentRaster: true,
      preserveCurrentCanvasOnPendingRaster: true,
      currentValue: value, label: property === 'rotation' ? formatDegrees(value) : formatMetric(value),
    };
    if (property === 'x' || property === 'y') {
      if (selection.isMulti) {
        if (!selection.rootEntries.length || selection.rootEntries.some(entry => entry.movable !== true)) return false;
        const translations = new Map(selection.rootEntries.map(entry => {
          const current = Number(positionValues(entry.inspectorNode)?.[property]);
          return [entry.key, { dx: property === 'x' ? roundMetric(value - current) : 0, dy: property === 'y' ? roundMetric(value - current) : 0 }];
        }));
        if ([...translations.values()].some(delta => !Number.isFinite(delta.dx) || !Number.isFinite(delta.dy))) return false;
        if ([...translations.values()].every(delta => Math.abs(delta.dx) <= 0.001 && Math.abs(delta.dy) <= 0.001)) return true;
        return commitTranslations(selection, translations, { ...options, historyLabel: 'inspector multi-position' }) === true;
      }
      const parent = current.relative ? positionParent(node) : null;
      const absoluteValue = parent ? value + (Number(parent[property]) || 0) : value;
      if (commitBranchPosition(property, absoluteValue, null, options)) return true;
      if (!lifecycle.isCurrent()) return false;
      return !!updateSingle(record => ({ ...record, [property]: absoluteValue }), null, options);
    }
    if (property !== 'rotation') return false;
    const mutator = record => rotateRecord(record, normalizeRotation(isNativeLine(record) ? value : -value));
    if (selection.isMulti) {
      if (!selection.entries.length || selection.entries.some(entry => !entry.movable || entry.locked)) return false;
      beginRotationSelectionPreview({ selection }, lifecycle.interactionId);
      if (!lifecycle.isCurrent()) return false;
      return !!commitSelection(mutator, null, { ...options, historyLabel: 'rotate selection', persist: false, fitGroupAncestors: true, softDerive: false });
    }
    return !!updateSingle(mutator, null, { ...options, fitGroupAncestors: true });
  };
}

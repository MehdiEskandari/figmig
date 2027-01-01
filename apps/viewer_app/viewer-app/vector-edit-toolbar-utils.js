/** Native geometry/selection predicates; toolbar presentation belongs to React. */
export function createVectorEditToolbarUtils({ state, nodeById, editableDocumentVectorGeometry, localObjectForId, localObjectEffectivelyLocked }) {
  function activeDocumentVectorEditNode() {
    if (!state.vectorEditNodeId || state.vectorEditNodeId !== state.selectedId) {
      return null;
    }
    const node = state.vectorEditNodeId ? nodeById.get(state.vectorEditNodeId) : null;
    return editableDocumentVectorGeometry(node) ? node : null;
  }

  function isDocumentVectorEditMode() {
    return !!activeDocumentVectorEditNode();
  }

  function isVectorEditToolbarMode() {
    const selectedLocalObject = localObjectForId(state.activeLocalObjectId);
    const keepsSelectedLocalEdit = state.localVectorEditObjectId === state.activeLocalObjectId;
    return isStrokeWidthProfileEditMode() || isDocumentVectorEditMode() || !!(
      selectedLocalObject?.kind === 'pen' &&
      !localObjectEffectivelyLocked(selectedLocalObject) &&
      selectedLocalObject.drawTool !== 'brush' &&
      selectedLocalObject.drawTool !== 'pencil' &&
      state.activeTool === 'move' &&
      keepsSelectedLocalEdit
    );
  }

  function isStrokeWidthProfileEditMode() {
    const targetId = String(state.strokeWidthProfileEditTargetId || '');
    return targetId === `document:${state.selectedId || ''}`
      || targetId === `local:${state.activeLocalObjectId || ''}`;
  }

  return { activeDocumentVectorEditNode, isDocumentVectorEditMode, isStrokeWidthProfileEditMode, isVectorEditToolbarMode };
}

// Branch replicas, merge plans and API responses stay inside the editor engine.
// Only immutable presentation metadata crosses the React interface bridge.
export function createBranchingReactAdapter({
  getBranchingSnapshot,
  executeBranchingCommand,
  closeOtherMenus,
  flashToolHint,
  editorUi = globalThis.window?.FigmigEditorUI,
}) {
  if (!editorUi) throw new Error('Editor interface could not load. Refresh the page.');
  editorUi.connectBranching({
    snapshot: reviewBranchId => getBranchingSnapshot(reviewBranchId),
    execute: (command, context) => executeBranchingCommand(command, context),
    closeOtherMenus: () => closeOtherMenus(),
    showHint: (message, duration) => flashToolHint(message, duration),
  });
  return {
    publishBranching: () => editorUi.publishBranching(),
    openBranching: options => editorUi.openBranching(options),
    closeBranching: options => editorUi.closeBranching(options),
    executeBranching: command => editorUi.executeBranching(command),
  };
}

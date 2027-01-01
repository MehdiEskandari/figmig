export function createNodeExportController({
  nodeById,
  childrenById,
  copyTextToClipboard,
  flashToolHint,
}) {
  function exportNodeBranch(nodeId) {
    const node = nodeById.get(nodeId);
    if (!node) {
      return null;
    }
    return {
      ...JSON.parse(JSON.stringify(node)),
      children: (childrenById.get(nodeId) || [])
        .map((childId) => exportNodeBranch(childId))
        .filter(Boolean),
    };
  }

  async function copyNodeBranchToClipboard(nodeId) {
    const branch = exportNodeBranch(nodeId);
    if (!branch) {
      flashToolHint('Nothing is available to copy for that layer.', 1600);
      return false;
    }
    const copied = await copyTextToClipboard(JSON.stringify(branch, null, 2));
    flashToolHint(copied ? 'Layer copied to clipboard.' : 'Copy failed in this browser context.', 1600);
    return copied;
  }

  return {
    copyNodeBranchToClipboard,
    exportNodeBranch,
  };
}

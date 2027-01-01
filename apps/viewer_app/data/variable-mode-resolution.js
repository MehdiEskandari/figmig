function explicitModeId(entry) {
  const setId = String(entry?.setId || '').trim();
  const modeId = String(entry?.modeId || '').trim();
  if (!setId || !modeId || modeId === 'DEFAULT' || modeId === 'INHERIT') {
    return null;
  }
  return { setId, modeId };
}

function applyModeEntries(entries, modes) {
  for (const entry of entries || []) {
    const explicit = explicitModeId(entry);
    if (explicit) {
      modes.set(explicit.setId, explicit.modeId);
    }
  }
}

export function applyVariableModesFromLineage(startNode, modeMap, nodeById, maxDepth = 128) {
  const lineage = [];
  const seen = new Set();
  let cursor = startNode;
  while (cursor && !seen.has(cursor.id) && lineage.length < maxDepth) {
    lineage.push(cursor);
    seen.add(cursor.id);
    cursor = cursor.parentId ? nodeById?.get?.(cursor.parentId) : null;
  }
  lineage.reverse();
  for (const entryNode of lineage) {
    applyModeEntries(entryNode?.variableModeBySet, modeMap);
  }
  return modeMap;
}

/**
 * Resolve Figma's mode ownership order for a decoded or materialized node:
 * page baseline -> component/source lineage -> placed-instance lineage -> leaf.
 * DEFAULT and INHERIT are absence markers, not mode ids.
 */
export function resolveActiveVariableModes(node, { nodeById, pageById } = {}) {
  const modes = new Map();
  if (!node) {
    return modes;
  }
  const actualNode = node.originInstanceId
    ? nodeById?.get?.(node.originInstanceId)
    : (nodeById?.get?.(node.id) || node);
  const page = pageById?.get?.(String(actualNode?.pageId || node.pageId || '')) || null;
  applyModeEntries(page?.variableModeBySet, modes);

  if (node.sourceNodeId && node.sourceNodeId !== actualNode?.id) {
    applyVariableModesFromLineage(nodeById?.get?.(node.sourceNodeId), modes, nodeById);
  }
  applyVariableModesFromLineage(actualNode, modes, nodeById);
  applyModeEntries(node.variableModeBySet, modes);
  return modes;
}

/**
 * Resolve the mode that Figma's Auto choice would inherit for this node. The
 * selected node's own override is deliberately excluded, while page, source,
 * ancestor, and placed-instance ownership remain in the same precedence order
 * as the active resolver.
 */
export function resolveInheritedVariableModes(node, { nodeById, pageById } = {}) {
  const modes = new Map();
  if (!node) return modes;
  const actualNode = node.originInstanceId
    ? nodeById?.get?.(node.originInstanceId)
    : (nodeById?.get?.(node.id) || node);
  const page = pageById?.get?.(String(actualNode?.pageId || node.pageId || '')) || null;
  applyModeEntries(page?.variableModeBySet, modes);

  if (node.sourceNodeId && node.sourceNodeId !== actualNode?.id) {
    applyVariableModesFromLineage(nodeById?.get?.(node.sourceNodeId), modes, nodeById);
  }
  if (node.originInstanceId) {
    applyVariableModesFromLineage(actualNode, modes, nodeById);
  } else {
    applyVariableModesFromLineage(
      actualNode?.parentId ? nodeById?.get?.(actualNode.parentId) : null,
      modes,
      nodeById,
    );
  }
  return modes;
}

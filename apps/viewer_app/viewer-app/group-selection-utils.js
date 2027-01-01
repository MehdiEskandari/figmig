function selectedDocumentRootIds(nodeById, selectedIds = []) {
  const uniqueIds = [...new Set((selectedIds || []).filter((id) => nodeById?.has?.(id)))];
  const selectedSet = new Set(uniqueIds);
  return uniqueIds.filter((id) => {
    const seen = new Set([id]);
    let cursor = nodeById.get(id);
    let guard = 0;
    while (cursor?.parentId && guard++ < 128) {
      if (selectedSet.has(cursor.parentId)) {
        return false;
      }
      if (seen.has(cursor.parentId)) {
        break;
      }
      seen.add(cursor.parentId);
      cursor = nodeById.get(cursor.parentId);
    }
    return true;
  });
}

/**
 * Plans Figma-style grouping for a document multi-selection.
 *
 * Grouping is repeated independently in every immediate parent. This is the
 * multi-edit behavior that keeps objects inside their frames/groups instead of
 * pulling unrelated branches to a common ancestor. The plan is fail-closed:
 * a selected root missing from its parent's canonical child list invalidates
 * the whole operation rather than silently dropping that root.
 */
export function planDocumentGroupSelection({
  nodeById,
  childrenById,
  selectedIds = [],
} = {}) {
  if (!nodeById?.get || !childrenById?.get) {
    return {
      valid: false,
      rootIds: [],
      primaryRootId: '',
      partitions: [],
      invalidIds: [],
    };
  }
  const rootIds = selectedDocumentRootIds(nodeById, selectedIds);
  const primaryRootId = rootIds[0] || '';
  const invalidIds = [];
  const partitionByParentId = new Map();

  rootIds.forEach((id, selectedIndex) => {
    const node = nodeById.get(id);
    const parentId = String(node?.parentId || '');
    const siblingIds = parentId
      ? (childrenById.get(parentId) || []).filter((childId) => nodeById.has(childId))
      : [];
    const siblingIndex = siblingIds.indexOf(id);
    if (!parentId || siblingIndex < 0) {
      invalidIds.push(id);
      return;
    }
    let partition = partitionByParentId.get(parentId);
    if (!partition) {
      partition = {
        parentId,
        selectedIndex,
        siblingIds,
        members: [],
      };
      partitionByParentId.set(parentId, partition);
    }
    partition.selectedIndex = Math.min(partition.selectedIndex, selectedIndex);
    partition.members.push({ id, siblingIndex });
  });

  const partitions = Array.from(partitionByParentId.values())
    .sort((left, right) => left.selectedIndex - right.selectedIndex)
    .map((partition) => {
      const orderedMembers = partition.members
        .slice()
        .sort((left, right) => left.siblingIndex - right.siblingIndex);
      const memberIds = orderedMembers.map((entry) => entry.id);
      const memberSet = new Set(memberIds);
      const insertionSourceIndex = orderedMembers[0]?.siblingIndex ?? -1;
      const remainingSiblingIds = partition.siblingIds.filter((id) => !memberSet.has(id));
      const insertionIndex = insertionSourceIndex < 0
        ? -1
        : partition.siblingIds
          .slice(0, insertionSourceIndex)
          .filter((id) => !memberSet.has(id))
          .length;
      return {
        parentId: partition.parentId,
        memberIds,
        siblingIds: partition.siblingIds.slice(),
        remainingSiblingIds,
        insertionIndex,
        containsPrimary: memberSet.has(primaryRootId),
      };
    });

  return {
    valid: rootIds.length > 0
      && invalidIds.length === 0
      && partitions.length > 0
      && partitions.every((partition) => partition.memberIds.length > 0 && partition.insertionIndex >= 0),
    rootIds,
    primaryRootId,
    partitions,
    invalidIds,
  };
}

/**
 * Converts source-parent storage order into the canonical scene order used by
 * a newly created freeform wrapper. Page roots and Auto Layout parents expose
 * display/flow order; nested freeform parents already expose scene order.
 */
export function groupSelectionWrapperMemberIds(partition, sourceUsesDisplayOrder = false) {
  const memberIds = Array.isArray(partition?.memberIds) ? partition.memberIds.slice() : [];
  return sourceUsesDisplayOrder ? memberIds.reverse() : memberIds;
}

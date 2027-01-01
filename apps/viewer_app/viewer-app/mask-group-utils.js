import { groupSelectionWrapperMemberIds } from './group-selection-utils.js';

const CLIP_SCOPE_BOUNDARY_TYPES = new Set(['FRAME', 'COMPONENT', 'SYMBOL', 'INSTANCE']);

export function nodeStopsMaskScope(node) {
  if (!node) return false;
  if (node.mask === true || node.isMask === true || node.isMaskGroup === true) {
    return true;
  }
  return node.clipsContent === true
    && CLIP_SCOPE_BOUNDARY_TYPES.has(String(node.type || '').trim().toUpperCase());
}

function sameIdSet(leftIds, rightIds) {
  if (leftIds.length !== rightIds.length) return false;
  const right = new Set(rightIds);
  return leftIds.every((id) => right.has(id));
}

export function maskCommandSelectionIds(clickedNodeId, selectedIds = []) {
  const clickedId = String(clickedNodeId || '');
  if (!clickedId) return [];
  const selection = [...new Set((selectedIds || []).filter(Boolean))];
  return selection.includes(clickedId) ? selection : [clickedId];
}

function nestedWrapperInsertionIndex(partition) {
  const siblings = Array.isArray(partition?.siblingIds) ? partition.siblingIds : [];
  const members = new Set(Array.isArray(partition?.memberIds) ? partition.memberIds : []);
  const frontmostIndex = Math.max(
    ...Array.from(members, (id) => siblings.indexOf(id)).filter((index) => index >= 0),
    -1,
  );
  if (frontmostIndex < 0) return -1;
  return siblings
    .slice(0, frontmostIndex + 1)
    .filter((id) => !members.has(id))
    .length;
}

/**
 * Refines a document-group plan into Figma mask operations.
 *
 * A page cannot own a mask directly, so page-root selections always get an
 * explicit Mask group. Inside frames/groups, a single selected layer toggles
 * in place. A multi-selection can also stay in place when it exactly matches
 * the mask's natural sibling scope; otherwise an isolating Mask group is
 * required so unselected siblings are not masked accidentally.
 */
export function planDocumentMaskSelection({
  groupPlan,
  nodeById,
  pageParentIds = [],
  displayOrderParentIds = [],
} = {}) {
  const pageParents = new Set(pageParentIds || []);
  const displayOrderParents = new Set(displayOrderParentIds || []);
  if (!groupPlan?.valid || !nodeById?.get || !Array.isArray(groupPlan.partitions)) {
    return {
      valid: false,
      rootIds: [],
      primaryRootId: '',
      maskNodeIds: [],
      partitions: [],
    };
  }

  const partitions = groupPlan.partitions.map((partition) => {
    const pageRoot = pageParents.has(partition.parentId);
    const sourceUsesDisplayOrder = pageRoot || displayOrderParents.has(partition.parentId);
    const sceneSiblingIds = sourceUsesDisplayOrder
      ? partition.siblingIds.slice().reverse()
      : partition.siblingIds.slice();
    const sceneMemberIds = groupSelectionWrapperMemberIds(partition, sourceUsesDisplayOrder);
    const maskNodeId = sceneMemberIds[0] || '';
    const maskIndex = sceneSiblingIds.indexOf(maskNodeId);
    const naturalScopeIds = [];
    if (maskIndex >= 0) {
      for (let index = maskIndex + 1; index < sceneSiblingIds.length; index += 1) {
        const siblingId = sceneSiblingIds[index];
        if (nodeStopsMaskScope(nodeById.get(siblingId))) break;
        naturalScopeIds.push(siblingId);
      }
    }
    const selectedTargetIds = sceneMemberIds.slice(1);
    const matchesNaturalScope = sceneMemberIds.length === 1
      || sameIdSet(selectedTargetIds, naturalScopeIds);
    const requiresWrapper = pageRoot || !matchesNaturalScope;
    const wrapperInsertionIndex = sourceUsesDisplayOrder
      ? partition.insertionIndex
      : nestedWrapperInsertionIndex(partition);
    return {
      ...partition,
      pageRoot,
      sourceUsesDisplayOrder,
      sceneSiblingIds,
      sceneMemberIds,
      maskNodeId,
      naturalScopeIds,
      matchesNaturalScope,
      requiresWrapper,
      wrapperInsertionIndex,
    };
  });

  const valid = partitions.length > 0 && partitions.every((partition) => (
    partition.maskNodeId
    && partition.sceneMemberIds.length > 0
    && partition.sceneMemberIds.every((id) => nodeById.has(id))
    && (!partition.requiresWrapper || partition.wrapperInsertionIndex >= 0)
  ));
  return {
    valid,
    rootIds: Array.isArray(groupPlan.rootIds) ? groupPlan.rootIds.slice() : [],
    primaryRootId: groupPlan.primaryRootId || '',
    maskNodeIds: valid ? partitions.map((partition) => partition.maskNodeId) : [],
    partitions,
  };
}

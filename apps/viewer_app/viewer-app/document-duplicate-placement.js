export const TOP_LEVEL_FRAME_DUPLICATE_GAP_PX = 40;

function translatedTransformOrigin(transform, dx, dy) {
  if (!transform || typeof transform !== 'object' || Array.isArray(transform)) {
    return transform;
  }
  const next = { ...transform };
  const x = Number(transform.m02);
  const y = Number(transform.m12);
  if (Number.isFinite(x)) {
    next.m02 = x + dx;
  }
  if (Number.isFinite(y)) {
    next.m12 = y + dy;
  }
  return next;
}

export function documentDuplicateBranchOffset(node, options = {}) {
  const baseOffset = options.offset && typeof options.offset === 'object'
    ? options.offset
    : { x: 0, y: 0 };
  if (
    options.placeTopLevelFrameToRight === true
    && node?.type === 'FRAME'
    && node.parentId === node.pageId
  ) {
    return {
      x: Math.max(Number(node.width) || 0, 0) + TOP_LEVEL_FRAME_DUPLICATE_GAP_PX,
      y: 0,
    };
  }
  return {
    x: Number(baseOffset.x) || 0,
    y: Number(baseOffset.y) || 0,
  };
}

export function documentDuplicateSelectionOffset(nodes, options = {}) {
  const roots = Array.isArray(nodes) ? nodes.filter(Boolean) : [];
  if (roots.length === 1) {
    return documentDuplicateBranchOffset(roots[0], options);
  }
  const baseOffset = documentDuplicateBranchOffset(null, {
    ...options,
    placeTopLevelFrameToRight: false,
  });
  if (!roots.length || options.placeTopLevelFrameToRight !== true) {
    return baseOffset;
  }
  const topLevelFrames = roots.every((node) => (
    node.type === 'FRAME'
    && node.parentId === node.pageId
    && Number.isFinite(Number(node.x))
    && Number.isFinite(Number(node.width))
  ));
  if (!topLevelFrames) {
    return baseOffset;
  }
  const minX = Math.min(...roots.map((node) => Number(node.x)));
  const maxX = Math.max(...roots.map((node) => (
    Number(node.x) + Math.max(Number(node.width), 0)
  )));
  return {
    x: Math.max(maxX - minX, 0) + TOP_LEVEL_FRAME_DUPLICATE_GAP_PX,
    y: 0,
  };
}

export function duplicatedDocumentPrimaryRootId(sourceRootIds, duplicatedRootIds, sourceId) {
  const sources = Array.isArray(sourceRootIds) ? sourceRootIds : [];
  const duplicates = Array.isArray(duplicatedRootIds) ? duplicatedRootIds : [];
  const sourceIndex = sources.indexOf(sourceId);
  return sourceIndex >= 0 && duplicates[sourceIndex]
    ? duplicates[sourceIndex]
    : (duplicates[0] || '');
}

export function documentDuplicateSiblingOrder(siblingIds, duplicateRootIdBySourceId) {
  const siblings = Array.isArray(siblingIds) ? siblingIds.filter(Boolean) : [];
  const duplicateMap = duplicateRootIdBySourceId instanceof Map
    ? duplicateRootIdBySourceId
    : new Map();
  if (!siblings.length || !duplicateMap.size) {
    return siblings.slice();
  }
  const duplicateIds = new Set(
    [...duplicateMap.values()].filter(Boolean),
  );
  const ordered = [];
  const appended = new Set();
  for (const siblingId of siblings) {
    if (duplicateIds.has(siblingId)) {
      continue;
    }
    ordered.push(siblingId);
    appended.add(siblingId);
    const duplicateId = duplicateMap.get(siblingId);
    if (duplicateId && !appended.has(duplicateId)) {
      ordered.push(duplicateId);
      appended.add(duplicateId);
    }
  }
  for (const siblingId of siblings) {
    if (!appended.has(siblingId)) {
      ordered.push(siblingId);
      appended.add(siblingId);
    }
  }
  return ordered;
}

export function documentRecordReparentedToPage(record, options = {}) {
  return documentRecordReparentedToParent(record, options);
}

function affineMatrixRecord(transform) {
  if (!transform || typeof transform !== 'object' || Array.isArray(transform)) {
    return null;
  }
  const matrix = {
    m00: Number(transform.m00),
    m01: Number(transform.m01),
    m02: Number(transform.m02),
    m10: Number(transform.m10),
    m11: Number(transform.m11),
    m12: Number(transform.m12),
  };
  return Object.values(matrix).every(Number.isFinite) ? matrix : null;
}

function localTransformFromAbsoluteTransforms(recordTransform, parentTransform) {
  const record = affineMatrixRecord(recordTransform);
  const parent = affineMatrixRecord(parentTransform);
  if (!record || !parent) {
    return null;
  }
  const determinant = parent.m00 * parent.m11 - parent.m01 * parent.m10;
  if (!Number.isFinite(determinant) || Math.abs(determinant) <= 1e-9) {
    return null;
  }
  const inverse = {
    m00: parent.m11 / determinant,
    m01: -parent.m01 / determinant,
    m02: (parent.m01 * parent.m12 - parent.m11 * parent.m02) / determinant,
    m10: -parent.m10 / determinant,
    m11: parent.m00 / determinant,
    m12: (parent.m10 * parent.m02 - parent.m00 * parent.m12) / determinant,
  };
  return {
    m00: inverse.m00 * record.m00 + inverse.m01 * record.m10,
    m01: inverse.m00 * record.m01 + inverse.m01 * record.m11,
    m02: inverse.m00 * record.m02 + inverse.m01 * record.m12 + inverse.m02,
    m10: inverse.m10 * record.m00 + inverse.m11 * record.m10,
    m11: inverse.m10 * record.m01 + inverse.m11 * record.m11,
    m12: inverse.m10 * record.m02 + inverse.m11 * record.m12 + inverse.m12,
  };
}

export function documentRecordReparentedToParent(record, options = {}) {
  const pageId = String(options.pageId || '');
  const sourceParentId = String(options.sourceParentId || '');
  const targetParentId = String(record?.parentId || '');
  if (!record || !pageId || !targetParentId || sourceParentId === targetParentId) {
    return record;
  }
  const parent = options.parent && String(options.parent.id || '') === targetParentId
    ? options.parent
    : null;
  const absoluteTransform = affineMatrixRecord(record.absoluteTransform);
  // A freshly fitted, axis-aligned group can have only x/y. Its children
  // still need their world-space basis, not the previous parent's basis.
  const parentTransform = parent?.absoluteTransform || (
    parent && !(Number(parent.rotation) || parent.flipHorizontal || parent.flipVertical)
      ? { m00: 1, m01: 0, m02: Number(parent.x) || 0, m10: 0, m11: 1, m12: Number(parent.y) || 0 }
      : null
  );
  const localTransform = targetParentId === pageId
    ? (
        absoluteTransform
          ? { ...absoluteTransform }
          : {
              ...(record.localTransform && typeof record.localTransform === 'object'
                ? record.localTransform
                : { m00: 1, m01: 0, m10: 0, m11: 1 }),
              m02: Number(record.x) || 0,
              m12: Number(record.y) || 0,
            }
      )
    : (
        localTransformFromAbsoluteTransforms(
          absoluteTransform,
          parentTransform,
        )
        || {
          ...(record.localTransform && typeof record.localTransform === 'object'
            ? record.localTransform
            : { m00: 1, m01: 0, m10: 0, m11: 1 }),
          m02: (Number(record.x) || 0) - (Number(parent?.x) || 0),
          m12: (Number(record.y) || 0) - (Number(parent?.y) || 0),
        }
      );
  return {
    ...record,
    localTransform,
  };
}

export function translatedDocumentDuplicateRecord(record, offset, options = {}) {
  const dx = Number(offset?.x) || 0;
  const dy = Number(offset?.y) || 0;
  if (Math.abs(dx) <= 0.001 && Math.abs(dy) <= 0.001) {
    return record;
  }
  const next = { ...record };
  const x = Number(record?.x);
  const y = Number(record?.y);
  if (Number.isFinite(x)) {
    next.x = x + dx;
  }
  if (Number.isFinite(y)) {
    next.y = y + dy;
  }
  next.absoluteTransform = translatedTransformOrigin(record?.absoluteTransform, dx, dy);
  if (options.translateLocalTransform === true) {
    next.localTransform = translatedTransformOrigin(record?.localTransform, dx, dy);
  }
  return next;
}

// A duplicate followed by a translation establishes the next step. Track
// only the previous roots and coordinates, never the whole document.
export function createDuplicatePlacement() {
  let origins = new Map();
  return {
    clear() { origins.clear(); },
    remember(source, copies) {
      origins.clear();
      if (!source.length || copies.length !== source.length) return;
      for (let i = 0; i < source.length; i++) {
        const node = source[i];
        if (!node || !copies[i]) continue;
        origins.set(copies[i], {
          parentId: node.parentId, pageId: node.pageId, x: node.x, y: node.y,
        });
      }
    },
    offset(roots) {
      if (!roots.length || roots.length !== origins.size) return null;
      let step = null;
      for (const node of roots) {
        const origin = origins.get(node?.id);
        if (!origin || origin.parentId !== node.parentId || origin.pageId !== node.pageId) return null;
        const x = node.x - origin.x, y = node.y - origin.y;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        if (step && (Math.abs(step.x - x) > 0.001 || Math.abs(step.y - y) > 0.001)) return null;
        step = { x, y };
      }
      return step;
    },
  };
}

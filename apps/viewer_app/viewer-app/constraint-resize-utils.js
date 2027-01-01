function finiteNumber(value, fallback = 0) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function rounded(value, roundMetric) {
  return typeof roundMetric === 'function' ? roundMetric(value) : value;
}

function finiteMatrix(value) {
  if (!value || typeof value !== 'object') return null;
  const matrix = {
    m00: Number(value.m00),
    m01: Number(value.m01),
    m02: Number(value.m02),
    m10: Number(value.m10),
    m11: Number(value.m11),
    m12: Number(value.m12),
  };
  return Object.values(matrix).every(Number.isFinite) ? matrix : null;
}

function identityMatrixAt(x, y) {
  return {
    m00: 1,
    m01: 0,
    m02: finiteNumber(x),
    m10: 0,
    m11: 1,
    m12: finiteNumber(y),
  };
}

function multiplyMatrices(left, right) {
  return {
    m00: (left.m00 * right.m00) + (left.m01 * right.m10),
    m01: (left.m00 * right.m01) + (left.m01 * right.m11),
    m02: (left.m00 * right.m02) + (left.m01 * right.m12) + left.m02,
    m10: (left.m10 * right.m00) + (left.m11 * right.m10),
    m11: (left.m10 * right.m01) + (left.m11 * right.m11),
    m12: (left.m10 * right.m02) + (left.m11 * right.m12) + left.m12,
  };
}

function inverseMatrix(matrix) {
  const determinant = (matrix.m00 * matrix.m11) - (matrix.m01 * matrix.m10);
  if (Math.abs(determinant) <= 0.0000001) return null;
  const inverseDeterminant = 1 / determinant;
  return {
    m00: matrix.m11 * inverseDeterminant,
    m01: -matrix.m01 * inverseDeterminant,
    m02: ((matrix.m01 * matrix.m12) - (matrix.m11 * matrix.m02)) * inverseDeterminant,
    m10: -matrix.m10 * inverseDeterminant,
    m11: matrix.m00 * inverseDeterminant,
    m12: ((matrix.m10 * matrix.m02) - (matrix.m00 * matrix.m12)) * inverseDeterminant,
  };
}

function matrixBounds(matrix, width, height) {
  const points = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ].map(([x, y]) => ({
    x: (matrix.m00 * x) + (matrix.m01 * y) + matrix.m02,
    y: (matrix.m10 * x) + (matrix.m11 * y) + matrix.m12,
  }));
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const right = Math.max(...points.map((point) => point.x));
  const bottom = Math.max(...points.map((point) => point.y));
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function recordLocalSize(record, axis, matrix = finiteMatrix(record?.absoluteTransform)) {
  const dimension = axis === 'height' ? 'height' : 'width';
  const localDimension = dimension === 'height' ? 'localHeight' : 'localWidth';
  const matrixIsAffine = !!(
    matrix
    && (
      record?.affineTransformOwned === true
      || Math.abs(matrix.m01) > 0.000001
      || Math.abs(matrix.m10) > 0.000001
      || matrix.m00 < -0.000001
      || matrix.m11 < -0.000001
    )
  );
  const value = matrixIsAffine
    ? finiteNumber(record?.[localDimension], record?.[dimension])
    : finiteNumber(record?.[dimension], record?.[localDimension]);
  return Math.max(value, 0.000001);
}

function recordWorldMatrix(record) {
  const matrix = finiteMatrix(record?.absoluteTransform);
  if (!matrix) {
    return identityMatrixAt(record?.x, record?.y);
  }
  const axisAlignedPositive = (
    record?.affineTransformOwned !== true
    && Math.abs(matrix.m01) <= 0.000001
    && Math.abs(matrix.m10) <= 0.000001
    && matrix.m00 > 0
    && matrix.m11 > 0
  );
  if (!axisAlignedPositive) {
    return matrix;
  }
  return {
    ...matrix,
    m02: finiteNumber(record?.x, matrix.m02),
    m12: finiteNumber(record?.y, matrix.m12),
  };
}

function parentLocalSize(parent, axis) {
  const matrix = finiteMatrix(parent?.absoluteTransform);
  return recordLocalSize(parent, axis, matrix);
}

function sourceChildLocalGeometry(child, parentBefore) {
  const parentMatrix = recordWorldMatrix(parentBefore);
  const inverseParent = inverseMatrix(parentMatrix);
  if (!inverseParent) return null;
  const childMatrix = recordWorldMatrix(child);
  const width = recordLocalSize(child, 'width', childMatrix);
  const height = recordLocalSize(child, 'height', childMatrix);
  const matrix = multiplyMatrices(inverseParent, childMatrix);
  return {
    matrix,
    bounds: matrixBounds(matrix, width, height),
    width,
    height,
  };
}

function axisConstraintRect({
  afterSize,
  beforeSize,
  constraint,
  minSize,
  sourceSize,
  sourceStart,
}) {
  const startInset = sourceStart;
  const endInset = beforeSize - sourceStart - sourceSize;
  const centerOffset = (sourceStart + (sourceSize * 0.5)) - (beforeSize * 0.5);
  if (constraint === 'MAX') {
    return {
      start: afterSize - endInset - sourceSize,
      size: sourceSize,
    };
  }
  if (constraint === 'STRETCH') {
    return {
      start: startInset,
      size: Math.max(afterSize - startInset - endInset, minSize),
    };
  }
  if (constraint === 'CENTER') {
    return {
      start: (afterSize * 0.5) + centerOffset - (sourceSize * 0.5),
      size: sourceSize,
    };
  }
  if (constraint === 'SCALE') {
    const scale = afterSize / Math.max(beforeSize, minSize);
    return {
      start: sourceStart * scale,
      size: Math.max(sourceSize * scale, minSize),
    };
  }
  return {
    start: startInset,
    size: sourceSize,
  };
}

function mappedLocalMatrix(sourceMatrix, sourceBounds, targetBounds, minSize) {
  const scaleX = targetBounds.width / Math.max(sourceBounds.width, minSize);
  const scaleY = targetBounds.height / Math.max(sourceBounds.height, minSize);
  return {
    m00: sourceMatrix.m00 * scaleX,
    m01: sourceMatrix.m01 * scaleX,
    m02: targetBounds.x + ((sourceMatrix.m02 - sourceBounds.x) * scaleX),
    m10: sourceMatrix.m10 * scaleY,
    m11: sourceMatrix.m11 * scaleY,
    m12: targetBounds.y + ((sourceMatrix.m12 - sourceBounds.y) * scaleY),
  };
}

function matrixNeedsAffineOwnership(matrix) {
  return !!(
    Math.abs(matrix.m01) > 0.000001
    || Math.abs(matrix.m10) > 0.000001
    || Math.abs(Math.abs(matrix.m00) - 1) > 0.000001
    || Math.abs(Math.abs(matrix.m11) - 1) > 0.000001
    || matrix.m00 < 0
    || matrix.m11 < 0
  );
}

function affineRecordFromMatrix(source, matrix, localWidth, localHeight, options = {}) {
  const minSize = Math.max(Number(options.minSize) || 0.01, 0.000001);
  const axisScaleX = Math.hypot(matrix.m00, matrix.m10);
  const axisScaleY = Math.hypot(matrix.m01, matrix.m11);
  if (!(axisScaleX > 0.0000001 && axisScaleY > 0.0000001)) {
    return null;
  }
  const width = Math.max(localWidth * axisScaleX, minSize);
  const height = Math.max(localHeight * axisScaleY, minSize);
  const normalizedMatrix = {
    m00: matrix.m00 / axisScaleX,
    m01: matrix.m01 / axisScaleY,
    m02: matrix.m02,
    m10: matrix.m10 / axisScaleX,
    m11: matrix.m11 / axisScaleY,
    m12: matrix.m12,
  };
  const worldBounds = matrixBounds(normalizedMatrix, width, height);
  const rotation = ((Math.atan2(normalizedMatrix.m10, normalizedMatrix.m00) * 180) / Math.PI + 360) % 360;
  const roundedMatrix = Object.fromEntries(
    Object.entries(normalizedMatrix).map(([key, value]) => [
      key,
      Math.round(value * 1000000) / 1000000,
    ]),
  );
  return {
    ...source,
    x: rounded(worldBounds.x, options.roundMetric),
    y: rounded(worldBounds.y, options.roundMetric),
    width: rounded(width, options.roundMetric),
    height: rounded(height, options.roundMetric),
    localWidth: rounded(width, options.roundMetric),
    localHeight: rounded(height, options.roundMetric),
    rotation: rounded(rotation, options.roundMetric),
    affineTransformOwned: true,
    affineWorldWidth: rounded(worldBounds.width, options.roundMetric),
    affineWorldHeight: rounded(worldBounds.height, options.roundMetric),
    absoluteTransform: roundedMatrix,
    localTransform: null,
  };
}

/**
 * Figma's plugin/decoder values are MIN/MAX/STRETCH while its UI labels the
 * same semantics Left/Right/Left + Right (or Top/Bottom/Top + Bottom).
 */
export function normalizeFigmaConstraint(value, axis = 'horizontal') {
  const normalizedAxis = axis === 'vertical' ? 'vertical' : 'horizontal';
  const fallback = 'MIN';
  const token = String(value || fallback)
    .trim()
    .toUpperCase()
    .replace(/\+/g, '_')
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_');
  if (token === 'CENTER' || token === 'SCALE') return token;
  if (normalizedAxis === 'vertical') {
    if (token === 'TOP' || token === 'MIN') return 'MIN';
    if (token === 'BOTTOM' || token === 'MAX') return 'MAX';
    if (token === 'TOP_BOTTOM' || token === 'TOPBOTTOM' || token === 'STRETCH') return 'STRETCH';
    return fallback;
  }
  if (token === 'LEFT' || token === 'MIN') return 'MIN';
  if (token === 'RIGHT' || token === 'MAX') return 'MAX';
  if (token === 'LEFT_RIGHT' || token === 'LEFTRIGHT' || token === 'STRETCH') return 'STRETCH';
  return fallback;
}

export function positionConstraintUiValue(value, axis = 'horizontal') {
  const normalized = normalizeFigmaConstraint(value, axis);
  if (normalized === 'MIN') return axis === 'vertical' ? 'TOP' : 'LEFT';
  if (normalized === 'MAX') return axis === 'vertical' ? 'BOTTOM' : 'RIGHT';
  if (normalized === 'STRETCH') return axis === 'vertical' ? 'TOP_BOTTOM' : 'LEFT_RIGHT';
  return normalized;
}

export function figmaConstraintStorageValue(value, axis = 'horizontal') {
  return normalizeFigmaConstraint(value, axis);
}

/**
 * Resize one direct child in the coordinate space of its containing frame.
 * The source is immutable, so pointermove updates and repeated nested walks do
 * not accumulate error. Rotated/flipped/sheared children are mapped through
 * the parent-local bounds and retain a coherent absolute affine record.
 */
export function constrainedChildRecordForParentResize(
  child,
  parentBefore,
  parentAfter,
  options = {},
) {
  if (!child || !parentBefore || !parentAfter || child.parentId !== parentBefore.id) {
    return child;
  }
  const minSize = Math.max(Number(options.minSize) || 0.01, 0.000001);
  const geometry = sourceChildLocalGeometry(child, parentBefore);
  if (!geometry) return child;
  const beforeWidth = parentLocalSize(parentBefore, 'width');
  const beforeHeight = parentLocalSize(parentBefore, 'height');
  const afterWidth = parentLocalSize(parentAfter, 'width');
  const afterHeight = parentLocalSize(parentAfter, 'height');
  const horizontal = normalizeFigmaConstraint(
    child?.constraints?.horizontal ?? child?.horizontalConstraint,
    'horizontal',
  );
  const vertical = normalizeFigmaConstraint(
    child?.constraints?.vertical ?? child?.verticalConstraint,
    'vertical',
  );
  const horizontalRect = axisConstraintRect({
    beforeSize: beforeWidth,
    afterSize: afterWidth,
    sourceStart: geometry.bounds.x,
    sourceSize: geometry.bounds.width,
    constraint: horizontal,
    minSize,
  });
  const verticalRect = axisConstraintRect({
    beforeSize: beforeHeight,
    afterSize: afterHeight,
    sourceStart: geometry.bounds.y,
    sourceSize: geometry.bounds.height,
    constraint: vertical,
    minSize,
  });
  const targetBounds = {
    x: horizontalRect.start,
    y: verticalRect.start,
    width: horizontalRect.size,
    height: verticalRect.size,
  };
  const nextLocalMatrix = mappedLocalMatrix(
    geometry.matrix,
    geometry.bounds,
    targetBounds,
    minSize,
  );
  const parentAfterMatrix = recordWorldMatrix(parentAfter);
  const nextWorldMatrix = multiplyMatrices(parentAfterMatrix, nextLocalMatrix);
  const sourceWorldMatrix = recordWorldMatrix(child);
  const affineRequired = (
    child.affineTransformOwned === true
    || matrixNeedsAffineOwnership(sourceWorldMatrix)
    || matrixNeedsAffineOwnership(parentAfterMatrix)
  );
  if (affineRequired) {
    return affineRecordFromMatrix(
      child,
      nextWorldMatrix,
      geometry.width,
      geometry.height,
      { ...options, minSize },
    ) || child;
  }
  const worldBounds = matrixBounds(nextWorldMatrix, geometry.width, geometry.height);
  const nextWidth = Math.max(targetBounds.width, minSize);
  const nextHeight = Math.max(targetBounds.height, minSize);
  const next = {
    ...child,
    x: rounded(worldBounds.x, options.roundMetric),
    y: rounded(worldBounds.y, options.roundMetric),
    width: rounded(nextWidth, options.roundMetric),
    height: rounded(nextHeight, options.roundMetric),
  };
  if (Object.prototype.hasOwnProperty.call(child, 'localWidth')) {
    next.localWidth = rounded(nextWidth, options.roundMetric);
  }
  if (Object.prototype.hasOwnProperty.call(child, 'localHeight')) {
    next.localHeight = rounded(nextHeight, options.roundMetric);
  }
  if (finiteMatrix(child.localTransform)) {
    next.localTransform = {
      ...child.localTransform,
      m02: rounded(nextLocalMatrix.m02, options.roundMetric),
      m12: rounded(nextLocalMatrix.m12, options.roundMetric),
    };
  }
  if (finiteMatrix(child.absoluteTransform)) {
    next.absoluteTransform = {
      ...child.absoluteTransform,
      m02: rounded(nextWorldMatrix.m02, options.roundMetric),
      m12: rounded(nextWorldMatrix.m12, options.roundMetric),
    };
  }
  return next;
}

function constraintGeometryEquivalent(left, right) {
  if (left === right) return true;
  if (!left || !right) return false;
  const fields = [
    'x',
    'y',
    'width',
    'height',
    'localWidth',
    'localHeight',
    'rotation',
    'affineTransformOwned',
    'affineWorldWidth',
    'affineWorldHeight',
  ];
  if (fields.some((field) => left[field] !== right[field])) {
    return false;
  }
  return (
    JSON.stringify(left.absoluteTransform ?? null) === JSON.stringify(right.absoluteTransform ?? null)
    && JSON.stringify(left.localTransform ?? null) === JSON.stringify(right.localTransform ?? null)
  );
}

/**
 * Recurse through one immutable branch. Each descendant is derived from its
 * source parent and that parent's just-computed record, which makes nested
 * frame/instance resizing deterministic across pointermove updates.
 */
export function constrainedDescendantEntriesForParentResize(
  parentBefore,
  parentAfter,
  snapshotById,
  childrenById,
  options = {},
) {
  if (
    !parentBefore?.id
    || !parentAfter?.id
    || !(snapshotById instanceof Map)
    || !(childrenById instanceof Map)
  ) {
    return [];
  }
  const recordsEquivalent = typeof options.recordsEquivalent === 'function'
    ? options.recordsEquivalent
    : constraintGeometryEquivalent;
  const resizeChild = typeof options.resizeChild === 'function'
    ? options.resizeChild
    : (sourceChild, sourceParent, nextParent) => constrainedChildRecordForParentResize(
        sourceChild,
        sourceParent,
        nextParent,
        options,
      );
  const entries = [];
  const visited = new Set();
  const visit = (sourceParent, nextParent) => {
    if (!sourceParent?.id || !nextParent?.id || visited.has(sourceParent.id)) {
      return;
    }
    visited.add(sourceParent.id);
    for (const childId of childrenById.get(sourceParent.id) || []) {
      const sourceChild = snapshotById.get(childId);
      if (!sourceChild || sourceChild.parentId !== sourceParent.id) {
        continue;
      }
      // A caller may give an Auto Layout owner the complete in-flow branch.
      // Do not emit stale constrained records over that owner's reflow result.
      if (options.shouldResizeChild?.(sourceChild, sourceParent, nextParent) === false) {
        continue;
      }
      const nextChild = resizeChild(sourceChild, sourceParent, nextParent);
      if (nextChild && !recordsEquivalent(sourceChild, nextChild)) {
        entries.push({ nodeId: sourceChild.id, node: nextChild });
      }
      visit(sourceChild, nextChild || sourceChild);
    }
  };
  visit(parentBefore, parentAfter);
  return entries;
}

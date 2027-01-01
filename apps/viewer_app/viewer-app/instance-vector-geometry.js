function positiveFiniteMetric(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

/**
 * Return the coordinate space used by decoded instance-derived vector paths.
 *
 * fig-kiwi emits derived path coordinates together with derived width/height.
 * Those coordinates have already been resized from the component master into
 * the instance. Using the master's local dimensions as the SVG viewBox applies
 * the component scale a second time.
 */
export function instanceDerivedVectorViewSize(source, clone, derivedEntry) {
  const fallbackWidth = positiveFiniteMetric(source?.localWidth)
    ?? positiveFiniteMetric(source?.width)
    ?? positiveFiniteMetric(clone?.localWidth)
    ?? positiveFiniteMetric(clone?.width)
    ?? 1;
  const fallbackHeight = positiveFiniteMetric(source?.localHeight)
    ?? positiveFiniteMetric(source?.height)
    ?? positiveFiniteMetric(clone?.localHeight)
    ?? positiveFiniteMetric(clone?.height)
    ?? 1;
  return {
    width: Math.max(positiveFiniteMetric(derivedEntry?.width) ?? fallbackWidth, 1),
    height: Math.max(positiveFiniteMetric(derivedEntry?.height) ?? fallbackHeight, 1),
  };
}

/**
 * Preserve the decoded box for a derived vector.
 *
 * Derived path coordinates are already expressed in the resized instance's
 * coordinate space. If the record omits width/height, scaling the master's box
 * again makes fixed-size descendants (for example 24px selection handles)
 * inherit the component root's resize a second time. The origin entry can omit
 * an identity transform, so path ownership—not transform presence—is the gate.
 */
export function instanceDerivedVectorUnscaledBoxSize(
  source,
  clone,
  derivedEntry,
  {
    hasExplicitWidth = false,
    hasExplicitHeight = false,
  } = {},
) {
  const hasDerivedPaths = !!(
    derivedEntry?.vectorPaths?.length
    || derivedEntry?.strokeVectorPaths?.length
  );
  if (!hasDerivedPaths) {
    return null;
  }
  const viewSize = instanceDerivedVectorViewSize(source, clone, derivedEntry);
  return {
    width: hasExplicitWidth ? null : viewSize.width,
    height: hasExplicitHeight ? null : viewSize.height,
  };
}

/**
 * Recover the master-local transform for a derived vector whose unchanged
 * transform was omitted by fig-kiwi.
 */
export function instanceDerivedVectorLocalTransform(source, parentSource, derivedEntry) {
  const hasDerivedPaths = !!(
    derivedEntry?.vectorPaths?.length
    || derivedEntry?.strokeVectorPaths?.length
  );
  if (!hasDerivedPaths || derivedEntry?.transform || !parentSource) {
    return null;
  }
  const sourceLocalTransform = {
    m00: Number(source?.localTransform?.m00),
    m01: Number(source?.localTransform?.m01),
    m02: Number(source?.localTransform?.m02),
    m10: Number(source?.localTransform?.m10),
    m11: Number(source?.localTransform?.m11),
    m12: Number(source?.localTransform?.m12),
  };
  if (Object.values(sourceLocalTransform).every(Number.isFinite)) {
    return sourceLocalTransform;
  }
  const sourceX = Number(source?.x);
  const sourceY = Number(source?.y);
  const parentX = Number(parentSource?.x);
  const parentY = Number(parentSource?.y);
  if (![sourceX, sourceY, parentX, parentY].every(Number.isFinite)) {
    return null;
  }
  return {
    m00: 1,
    m01: 0,
    m02: sourceX - parentX,
    m10: 0,
    m11: 1,
    m12: sourceY - parentY,
  };
}

export function instanceDerivedVectorLocalOffset(source, parentSource, derivedEntry) {
  const transform = instanceDerivedVectorLocalTransform(
    source,
    parentSource,
    derivedEntry,
  );
  return transform
    ? { x: transform.m02, y: transform.m12 }
    : null;
}

/**
 * Resolve the stroke width in the same coordinate space as the vector paths
 * that will paint the materialized instance node.
 *
 * Root instance records and instance-derived stroke paths are already final
 * decoded geometry. A master-space override can still be present beside them,
 * but applying that smaller value after expansion scales the stroke twice.
 */
export function instanceMaterializedStrokeWeight({
  clone,
  targetNode,
  overrideEntry,
  derivedEntry,
} = {}) {
  const targetStrokeWeight = Number(targetNode?.strokeWeight);
  if (
    clone?.virtualSymbolRoot === true
    && Number.isFinite(targetStrokeWeight)
  ) {
    return targetStrokeWeight;
  }

  const derivedStrokeWeight = Number(derivedEntry?.strokeWeight);
  if (
    Array.isArray(derivedEntry?.strokeVectorPaths)
    && derivedEntry.strokeVectorPaths.length > 0
    && Number.isFinite(derivedStrokeWeight)
  ) {
    return derivedStrokeWeight;
  }

  const overrideStrokeWeight = Number(overrideEntry?.strokeWeight);
  if (Number.isFinite(overrideStrokeWeight)) {
    return overrideStrokeWeight;
  }
  if (Number.isFinite(derivedStrokeWeight)) {
    return derivedStrokeWeight;
  }
  return null;
}

function hasVisiblePaint(paints) {
  return Array.isArray(paints) && paints.some((paint) => (
    paint
    && paint.visible !== false
    && Number(paint.opacity ?? 1) > 0
  ));
}

/**
 * Detect a decoded instance result that replaced a stroke-only master glyph
 * with final fill geometry.
 *
 * fig-kiwi records the resulting path in `instanceDerived.vectorPaths` and the
 * authored color in the instance override. Retaining the master's stroke in
 * that case turns a filled icon back into its outline variant.
 */
export function instanceDerivedFillReplacesSourceStroke({
  source,
  overrideEntry,
  derivedEntry,
} = {}) {
  return !!(
    Array.isArray(derivedEntry?.vectorPaths)
    && derivedEntry.vectorPaths.length > 0
    && (!Array.isArray(derivedEntry?.strokeVectorPaths) || derivedEntry.strokeVectorPaths.length === 0)
    && (
      hasVisiblePaint(overrideEntry?.fills)
      || hasVisiblePaint(derivedEntry?.fills)
    )
    && !hasVisiblePaint(source?.fills)
    && hasVisiblePaint(source?.strokes)
  );
}

export function composeInstanceDerivedAffine(parentMatrix, localMatrix) {
  const parentM00 = Number(parentMatrix?.m00);
  const parentM01 = Number(parentMatrix?.m01);
  const parentM02 = Number(parentMatrix?.m02);
  const parentM10 = Number(parentMatrix?.m10);
  const parentM11 = Number(parentMatrix?.m11);
  const parentM12 = Number(parentMatrix?.m12);
  const localM00 = Number(localMatrix?.m00);
  const localM01 = Number(localMatrix?.m01);
  const localM02 = Number(localMatrix?.m02);
  const localM10 = Number(localMatrix?.m10);
  const localM11 = Number(localMatrix?.m11);
  const localM12 = Number(localMatrix?.m12);
  if (
    !Number.isFinite(parentM00)
    || !Number.isFinite(parentM01)
    || !Number.isFinite(parentM02)
    || !Number.isFinite(parentM10)
    || !Number.isFinite(parentM11)
    || !Number.isFinite(parentM12)
    || !Number.isFinite(localM00)
    || !Number.isFinite(localM01)
    || !Number.isFinite(localM02)
    || !Number.isFinite(localM10)
    || !Number.isFinite(localM11)
    || !Number.isFinite(localM12)
  ) {
    return null;
  }
  return {
    m00: (parentM00 * localM00) + (parentM01 * localM10),
    m01: (parentM00 * localM01) + (parentM01 * localM11),
    m02: (parentM00 * localM02) + (parentM01 * localM12) + parentM02,
    m10: (parentM10 * localM00) + (parentM11 * localM10),
    m11: (parentM10 * localM01) + (parentM11 * localM11),
    m12: (parentM10 * localM02) + (parentM11 * localM12) + parentM12,
  };
}

export function composeInstanceLocalLayoutAffine(
  parentMatrix,
  localMatrix,
  {
    placementScaleX = 1,
    placementScaleY = 1,
    contentScaleX = 1,
    contentScaleY = 1,
  } = {},
) {
  const placementX = Number(placementScaleX);
  const placementY = Number(placementScaleY);
  const contentX = Number(contentScaleX);
  const contentY = Number(contentScaleY);
  if (![placementX, placementY, contentX, contentY].every(Number.isFinite)) {
    return null;
  }
  return composeInstanceDerivedAffine(parentMatrix, {
    m00: Number(localMatrix?.m00) * contentX,
    m01: Number(localMatrix?.m01) * contentY,
    m02: Number(localMatrix?.m02) * placementX,
    m10: Number(localMatrix?.m10) * contentX,
    m11: Number(localMatrix?.m11) * contentY,
    m12: Number(localMatrix?.m12) * placementY,
  });
}

export function instanceAffineBounds(matrix, width, height) {
  const m00 = Number(matrix?.m00);
  const m01 = Number(matrix?.m01);
  const m02 = Number(matrix?.m02);
  const m10 = Number(matrix?.m10);
  const m11 = Number(matrix?.m11);
  const m12 = Number(matrix?.m12);
  const localWidth = Number(width);
  const localHeight = Number(height);
  if (
    !Number.isFinite(m00)
    || !Number.isFinite(m01)
    || !Number.isFinite(m02)
    || !Number.isFinite(m10)
    || !Number.isFinite(m11)
    || !Number.isFinite(m12)
    || !Number.isFinite(localWidth)
    || !Number.isFinite(localHeight)
  ) {
    return null;
  }
  const x0 = (m00 * 0) + (m01 * 0) + m02;
  const y0 = (m10 * 0) + (m11 * 0) + m12;
  const x1 = (m00 * localWidth) + (m01 * 0) + m02;
  const y1 = (m10 * localWidth) + (m11 * 0) + m12;
  const x2 = (m00 * 0) + (m01 * localHeight) + m02;
  const y2 = (m10 * 0) + (m11 * localHeight) + m12;
  const x3 = (m00 * localWidth) + (m01 * localHeight) + m02;
  const y3 = (m10 * localWidth) + (m11 * localHeight) + m12;
  const minX = Math.min(x0, x1, x2, x3);
  const minY = Math.min(y0, y1, y2, y3);
  const maxX = Math.max(x0, x1, x2, x3);
  const maxY = Math.max(y0, y1, y2, y3);
  return {
    x: minX,
    y: minY,
    width: Math.max(maxX - minX, 0),
    height: Math.max(maxY - minY, 0),
  };
}

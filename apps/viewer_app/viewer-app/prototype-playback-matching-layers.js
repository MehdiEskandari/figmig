const COMBINED_SMART_ANIMATE_TRANSITION = /^(?:PUSH_FROM_|MOVE_FROM_|MOVE_OUT_TO_|SLIDE_FROM_|SLIDE_OUT_TO_)(?:LEFT|RIGHT|TOP|BOTTOM)$/;

function normalizedType(value) {
  return String(value || '').trim().toUpperCase();
}

function finiteMetric(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 1000) / 1000 : 0;
}

function positiveMetric(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function normalizedRect(rect) {
  const x = Number(rect?.x);
  const y = Number(rect?.y);
  const width = positiveMetric(rect?.width ?? rect?.w);
  const height = positiveMetric(rect?.height ?? rect?.h);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !width || !height) {
    return null;
  }
  return { x, y, width, height };
}

function stableValue(value) {
  if (Array.isArray(value)) {
    return value.map(stableValue);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stableValue(value[key])]),
    );
  }
  return typeof value === 'number' ? finiteMetric(value) : value;
}

function nodeLocalOffset(node, parent) {
  return {
    x: finiteMetric(Number(node?.x) - Number(parent?.x)),
    y: finiteMetric(Number(node?.y) - Number(parent?.y)),
  };
}

function nodeStaticVisualSignature(node, parent) {
  const transform = node?.localTransform || {};
  return stableValue({
    type: node?.type || '',
    kind: node?.kind || '',
    name: node?.name || '',
    visible: node?.visible !== false,
    opacity: node?.opacity ?? 1,
    width: node?.width,
    height: node?.height,
    rotation: node?.rotation,
    localOffset: nodeLocalOffset(node, parent),
    transform: {
      m00: transform.m00 ?? 1,
      m01: transform.m01 ?? 0,
      m10: transform.m10 ?? 0,
      m11: transform.m11 ?? 1,
    },
    clipsContent: node?.clipsContent,
    blendMode: node?.blendMode,
    cornerRadius: node?.cornerRadius,
    cornerRadii: node?.cornerRadii,
    fills: node?.fills || [],
    strokes: node?.strokes || [],
    strokeWeight: node?.strokeWeight,
    strokeAlign: node?.strokeAlign,
    effects: node?.effects || [],
    characters: node?.characters ?? node?.text ?? '',
    fontFamily: node?.fontFamily,
    fontStyle: node?.fontStyle,
    fontWeight: node?.fontWeight,
    fontSize: node?.fontSize,
    lineHeight: node?.lineHeight,
    letterSpacing: node?.letterSpacing,
    textAlignHorizontal: node?.textAlignHorizontal,
    textAlignVertical: node?.textAlignVertical,
    vectorPaths: node?.vectorPaths || [],
    strokeVectorPaths: node?.strokeVectorPaths || [],
    symbolId: node?.symbolId || '',
    componentPropAssignments: node?.componentPropAssignments || [],
  });
}

export function prototypeTransitionCanAnimateMatchingLayers(action) {
  return (
    normalizedType(action?.navigationType) === 'NAVIGATE'
    && COMBINED_SMART_ANIMATE_TRANSITION.test(normalizedType(action?.transitionType))
  );
}

export function prototypeCombinedSmartAnimateEnabled(action) {
  const transitionType = normalizedType(action?.transitionType);
  const enabled = typeof action?.transitionShouldSmartAnimate === 'boolean'
    ? action.transitionShouldSmartAnimate
    : transitionType.startsWith('PUSH_FROM_');
  return (
    prototypeTransitionCanAnimateMatchingLayers(action)
    && enabled
  );
}

export function prototypeMatchingLayerBranchPairs({
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  if (
    !sourceRoot?.id
    || !destinationRoot?.id
    || !(matchingIds instanceof Map)
    || !matchingIds.size
  ) {
    return [];
  }
  const pairs = [];
  for (const sourceId of getChildrenById(String(sourceRoot.id)) || []) {
    const source = getNodeById(String(sourceId)) || null;
    const destinationId = String(matchingIds.get(String(sourceId)) || '');
    const destination = destinationId ? getNodeById(destinationId) : null;
    if (
      source?.id
      && destination?.id
      && String(source.parentId || '') === String(sourceRoot.id)
      && String(destination.parentId || '') === String(destinationRoot.id)
    ) {
      pairs.push({
        sourceId: String(source.id),
        destinationId: String(destination.id),
        name: String(source.name || destination.name || ''),
      });
    }
  }
  return pairs;
}

export function prototypeMatchingLayerTransitionGeometry({
  sourceFrameRect,
  destinationFrameRect,
  sourceRect,
  destinationRect,
  viewportRect,
} = {}) {
  const sourceFrame = normalizedRect(sourceFrameRect);
  const destinationFrame = normalizedRect(destinationFrameRect);
  const source = normalizedRect(sourceRect);
  const destination = normalizedRect(destinationRect);
  const viewport = normalizedRect(viewportRect);
  if (!sourceFrame || !destinationFrame || !source || !destination || !viewport) {
    return null;
  }
  const viewportScaleX = viewport.width / sourceFrame.width;
  const viewportScaleY = viewport.height / sourceFrame.height;
  const sourceLocalX = source.x - sourceFrame.x;
  const sourceLocalY = source.y - sourceFrame.y;
  const destinationLocalX = destination.x - destinationFrame.x;
  const destinationLocalY = destination.y - destinationFrame.y;
  return {
    originX: finiteMetric(sourceLocalX * viewportScaleX),
    originY: finiteMetric(sourceLocalY * viewportScaleY),
    translateX: finiteMetric((destinationLocalX - sourceLocalX) * viewportScaleX),
    translateY: finiteMetric((destinationLocalY - sourceLocalY) * viewportScaleY),
    scaleX: finiteMetric(destination.width / source.width),
    scaleY: finiteMetric(destination.height / source.height),
  };
}

export function prototypeMatchingLayerTransformAtProgress(geometry, progress) {
  if (!geometry) return null;
  const normalizedProgress = Math.min(Math.max(Number(progress) || 0, 0), 1);
  return {
    translateX: finiteMetric(Number(geometry.translateX) * normalizedProgress),
    translateY: finiteMetric(Number(geometry.translateY) * normalizedProgress),
    scaleX: finiteMetric(1 + ((Number(geometry.scaleX) - 1) * normalizedProgress)),
    scaleY: finiteMetric(1 + ((Number(geometry.scaleY) - 1) * normalizedProgress)),
  };
}

export function prototypeStaticMatchingLayerBranchPairs({
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  if (
    !sourceRoot?.id
    || !destinationRoot?.id
    || !(matchingIds instanceof Map)
    || !matchingIds.size
  ) {
    return [];
  }

  const branchIsStatic = (source, destination) => {
    if (!source?.id || !destination?.id) return false;
    const sourceParent = source.parentId ? getNodeById(String(source.parentId)) : null;
    const destinationParent = destination.parentId
      ? getNodeById(String(destination.parentId))
      : null;
    if (
      JSON.stringify(nodeStaticVisualSignature(source, sourceParent))
      !== JSON.stringify(nodeStaticVisualSignature(destination, destinationParent))
    ) {
      return false;
    }
    const sourceChildren = (getChildrenById(String(source.id)) || [])
      .map((id) => getNodeById(String(id)))
      .filter(Boolean);
    const destinationChildren = (getChildrenById(String(destination.id)) || [])
      .map((id) => getNodeById(String(id)))
      .filter(Boolean);
    if (sourceChildren.length !== destinationChildren.length) {
      return false;
    }
    const destinationChildIds = new Set(destinationChildren.map((child) => String(child.id)));
    return sourceChildren.every((sourceChild) => {
      const destinationId = String(matchingIds.get(String(sourceChild.id)) || '');
      return (
        destinationChildIds.has(destinationId)
        && branchIsStatic(sourceChild, getNodeById(destinationId))
      );
    });
  };

  return prototypeMatchingLayerBranchPairs({
    sourceRoot,
    destinationRoot,
    matchingIds,
    getNodeById,
    getChildrenById,
  }).filter((pair) => branchIsStatic(
    getNodeById(pair.sourceId),
    getNodeById(pair.destinationId),
  ));
}

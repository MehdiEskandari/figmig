function finiteMetric(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clampUnit(value) {
  return Math.min(Math.max(finiteMetric(value), 0), 1);
}

function nodeEffectiveOpacity(node) {
  return node?.visible === false ? 0 : clampUnit(node?.opacity ?? 1);
}

export function prototypeSwapSmartAnimateTiming({
  action,
  transition,
} = {}) {
  const navigationType = String(action?.navigationType || '').trim().toUpperCase();
  const transitionType = String(action?.transitionType || '').trim().toUpperCase();
  const durationMs = Math.max(Math.round(finiteMetric(transition?.durationMs)), 0);
  if (
    navigationType !== 'SWAP_STATE'
    || transitionType !== 'SMART_ANIMATE'
    || durationMs <= 0
  ) {
    return null;
  }
  return {
    type: 'SMART_ANIMATE',
    durationMs,
    easing: String(transition?.easing || 'ease'),
    cleanupDelayMs: durationMs + 34,
  };
}

export function prototypeSwapSmartAnimatePlan({
  action,
  transition,
  screenRect,
  destinationScreenRect,
} = {}) {
  const timing = prototypeSwapSmartAnimateTiming({ action, transition });
  const width = Math.max(finiteMetric(screenRect?.width ?? screenRect?.w), 0);
  const height = Math.max(finiteMetric(screenRect?.height ?? screenRect?.h), 0);
  if (!timing || width <= 0 || height <= 0) {
    return null;
  }
  const destinationWidth = Math.max(
    finiteMetric(destinationScreenRect?.width ?? destinationScreenRect?.w),
    0,
  );
  const destinationHeight = Math.max(
    finiteMetric(destinationScreenRect?.height ?? destinationScreenRect?.h),
    0,
  );
  const destinationRect = destinationWidth > 0 && destinationHeight > 0
    ? {
        x: finiteMetric(destinationScreenRect?.x),
        y: finiteMetric(destinationScreenRect?.y),
        width: destinationWidth,
        height: destinationHeight,
      }
    : null;
  const geometryChanges = !!(
    destinationRect
    && (
      !metricsMatch(destinationRect.x, screenRect?.x)
      || !metricsMatch(destinationRect.y, screenRect?.y)
      || !metricsMatch(destinationRect.width, width)
      || !metricsMatch(destinationRect.height, height)
    )
  );
  return {
    ...timing,
    rect: {
      x: finiteMetric(screenRect?.x),
      y: finiteMetric(screenRect?.y),
      width,
      height,
    },
    ...(geometryChanges ? { destinationRect } : {}),
  };
}

function nodeVideoResourceRef(node) {
  const fills = Array.isArray(node?.fills) ? node.fills : [];
  for (let index = fills.length - 1; index >= 0; index -= 1) {
    const paint = fills[index];
    if (
      paint?.visible !== false
      && String(paint?.type || '').trim().toUpperCase() === 'VIDEO'
    ) {
      return String(paint.videoRef || paint.videoHash || paint.assetRef || '');
    }
  }
  return '';
}

export function prototypeSwapSmartAnimatePreservedVideoOwnerIds({
  instanceId,
  sourceRoot,
  matchingIds,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const normalizedInstanceId = String(instanceId || '');
  if (
    !normalizedInstanceId
    || !sourceRoot?.id
    || !(matchingIds instanceof Map)
  ) {
    return [];
  }
  const sourceChildren = (getChildrenById(sourceRoot.id) || [])
    .map((candidate) => (
      candidate && typeof candidate === 'object'
        ? candidate
        : getNodeById(String(candidate || ''))
    ))
    .filter((child) => (
      child?.id
      && child.visible !== false
      && Number(child.opacity ?? 1) > 0
    ));
  // A complete source snapshot remains necessary when another visible source
  // branch must fade away. The video-only case can instead keep the matched
  // live DOM media owner exposed while destination-only layers animate above
  // it, avoiding an opaque canvas hole over the continuing video.
  if (sourceChildren.length !== 1) {
    return [];
  }
  const sourceVideo = sourceChildren[0];
  const sourceRef = nodeVideoResourceRef(sourceVideo);
  const destinationId = matchingIds.get(String(sourceVideo.id));
  const destinationVideo = destinationId
    ? getNodeById(String(destinationId))
    : null;
  if (
    !sourceRef
    || sourceRef !== nodeVideoResourceRef(destinationVideo)
  ) {
    return [];
  }
  return [`virtual:${normalizedInstanceId}:${String(sourceVideo.id)}`];
}

export function prototypeSwapSmartAnimateSourceStyle(plan) {
  if (!plan?.rect || !Number.isFinite(Number(plan.durationMs))) {
    return '';
  }
  const { rect } = plan;
  const style = [
    `left:${finiteMetric(rect.x)}px`,
    `top:${finiteMetric(rect.y)}px`,
    `width:${Math.max(finiteMetric(rect.width), 0)}px`,
    `height:${Math.max(finiteMetric(rect.height), 0)}px`,
    `--prototype-smart-animate-duration:${Math.max(Math.round(finiteMetric(plan.durationMs)), 1)}ms`,
    `--prototype-smart-animate-easing:${String(plan.easing || 'ease')}`,
  ];
  if (plan.destinationRect) {
    style.push(
      `--prototype-smart-animate-destination-left:${finiteMetric(plan.destinationRect.x)}px`,
      `--prototype-smart-animate-destination-top:${finiteMetric(plan.destinationRect.y)}px`,
      `--prototype-smart-animate-destination-width:${Math.max(finiteMetric(plan.destinationRect.width), 0)}px`,
      `--prototype-smart-animate-destination-height:${Math.max(finiteMetric(plan.destinationRect.height), 0)}px`,
    );
  }
  return style.join(';');
}

export function prototypeSmartAnimateHierarchyKeys({
  root,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const keys = new Map();
  if (!root?.id) {
    return keys;
  }
  const walk = (node, hierarchyKey) => {
    if (!node?.id || keys.has(String(node.id))) {
      return;
    }
    keys.set(String(node.id), hierarchyKey);
    const nameCounts = new Map();
    for (const childId of getChildrenById(String(node.id)) || []) {
      const child = getNodeById(String(childId)) || null;
      if (!child?.id) {
        continue;
      }
      const name = String(child.name || '');
      const occurrence = nameCounts.get(name) || 0;
      nameCounts.set(name, occurrence + 1);
      walk(child, `${hierarchyKey}/${name}[${occurrence}]`);
    }
  };
  walk(root, 'root');
  return keys;
}

export function prototypeSwapSmartAnimateOpacityTracks({
  instanceId,
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const normalizedInstanceId = String(instanceId || '');
  if (
    !normalizedInstanceId
    || !sourceRoot?.id
    || !destinationRoot?.id
    || !(matchingIds instanceof Map)
    || !matchingIds.size
  ) {
    return [];
  }
  const sourceKeys = prototypeSmartAnimateHierarchyKeys({
    root: sourceRoot,
    getNodeById,
    getChildrenById,
  });
  const destinationKeys = prototypeSmartAnimateHierarchyKeys({
    root: destinationRoot,
    getNodeById,
    getChildrenById,
  });
  const matchedDestinationIds = new Set(
    Array.from(matchingIds.values(), (id) => String(id)),
  );
  const tracks = [];
  for (const [sourceIdValue, destinationIdValue] of matchingIds) {
    const sourceId = String(sourceIdValue);
    const destinationId = String(destinationIdValue);
    const source = getNodeById(sourceId) || null;
    const destination = getNodeById(destinationId) || null;
    const hierarchyKey = sourceKeys.get(sourceId) || destinationKeys.get(destinationId) || '';
    if (!source || !destination || !hierarchyKey) {
      continue;
    }
    const from = nodeEffectiveOpacity(source);
    const to = nodeEffectiveOpacity(destination);
    if (Math.abs(from - to) < 0.000001) {
      continue;
    }
    tracks.push({
      key: `${normalizedInstanceId}:${hierarchyKey}`,
      hierarchyKey,
      kind: 'matched',
      sourceId,
      destinationId,
      materializedDestinationId: `virtual:${normalizedInstanceId}:${destinationId}`,
      from,
      to,
    });
  }
  for (const [destinationId, hierarchyKey] of destinationKeys) {
    if (matchedDestinationIds.has(destinationId)) {
      continue;
    }
    const destination = getNodeById(destinationId) || null;
    const parentId = String(destination?.parentId || '');
    // Fade only the first unmatched destination owner. Its descendants inherit
    // that opacity and must not be multiplied by a second independent fade.
    if (!destination || !matchedDestinationIds.has(parentId)) {
      continue;
    }
    const to = nodeEffectiveOpacity(destination);
    if (to <= 0) {
      continue;
    }
    tracks.push({
      key: `${normalizedInstanceId}:${hierarchyKey}`,
      hierarchyKey,
      kind: 'destination-enter',
      sourceId: '',
      destinationId,
      materializedDestinationId: `virtual:${normalizedInstanceId}:${destinationId}`,
      from: 0,
      to,
    });
  }
  return tracks;
}

function nodeLocalPosition(node, parent) {
  const transform = node?.localTransform;
  const transformX = Number(transform?.m02);
  const transformY = Number(transform?.m12);
  if (Number.isFinite(transformX) && Number.isFinite(transformY)) {
    return { x: transformX, y: transformY };
  }
  const nodeX = Number(node?.x);
  const nodeY = Number(node?.y);
  const parentX = Number(parent?.x);
  const parentY = Number(parent?.y);
  if (
    Number.isFinite(nodeX)
    && Number.isFinite(nodeY)
    && Number.isFinite(parentX)
    && Number.isFinite(parentY)
  ) {
    return {
      x: nodeX - parentX,
      y: nodeY - parentY,
    };
  }
  return null;
}

function metricsMatch(left, right, tolerance = 0.01) {
  return Math.abs(finiteMetric(left) - finiteMetric(right)) <= tolerance;
}

function transformLinearPartsMatch(left, right) {
  return [
    ['m00', 1],
    ['m01', 0],
    ['m10', 0],
    ['m11', 1],
  ].every(([field, fallback]) => metricsMatch(
    finiteMetric(left?.[field], fallback),
    finiteMetric(right?.[field], fallback),
  ));
}

function parseSolidColor(value) {
  const channels = String(value || '').match(/-?\d*\.?\d+/g)?.map(Number) || [];
  if (channels.length < 3 || channels.slice(0, 3).some((channel) => !Number.isFinite(channel))) {
    return null;
  }
  return {
    r: Math.min(Math.max(channels[0], 0), 255),
    g: Math.min(Math.max(channels[1], 0), 255),
    b: Math.min(Math.max(channels[2], 0), 255),
    a: clampUnit(channels.length > 3 ? channels[3] : 1),
  };
}

function singleSolidFill(node) {
  const fills = Array.isArray(node?.fills) ? node.fills : [];
  if (
    fills.length !== 1
    || String(fills[0]?.type || '').toUpperCase() !== 'SOLID'
    || fills[0]?.visible === false
  ) {
    return null;
  }
  const color = parseSolidColor(fills[0].color);
  return color ? {
    paintIndex: 0,
    color,
    opacity: clampUnit(fills[0].opacity ?? 1),
    blendMode: String(fills[0].blendMode || 'NORMAL').toUpperCase(),
  } : null;
}

function singleImageFill(node) {
  const fills = Array.isArray(node?.fills) ? node.fills : [];
  if (
    fills.length !== 1
    || String(fills[0]?.type || '').toUpperCase() !== 'IMAGE'
    || fills[0]?.visible === false
  ) {
    return null;
  }
  return fills[0];
}

function matchedImageLeafBoxIsStable({
  source,
  destination,
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById,
  getChildrenById,
}) {
  const sourceFill = singleImageFill(source);
  const destinationFill = singleImageFill(destination);
  return !!(
    source?.id
    && destination?.id
    && String(source.type || '').toUpperCase() === 'ROUNDED_RECTANGLE'
    && String(destination.type || '').toUpperCase() === 'ROUNDED_RECTANGLE'
    && ['RECTANGLE', 'ROUNDED_RECTANGLE'].includes(
      String(source.shapeType || 'RECTANGLE').toUpperCase(),
    )
    && ['RECTANGLE', 'ROUNDED_RECTANGLE'].includes(
      String(destination.shapeType || 'RECTANGLE').toUpperCase(),
    )
    && String(matchingIds.get(String(source.parentId || '')) || '')
      === String(destination.parentId || '')
    && finiteMetric(source.width) > 0
    && finiteMetric(source.height) > 0
    && finiteMetric(destination.width) > 0
    && finiteMetric(destination.height) > 0
    && !source.mask
    && !destination.mask
    && !source.affineTransformOwned
    && !destination.affineTransformOwned
    && !(getChildrenById(String(source.id)) || []).length
    && !(getChildrenById(String(destination.id)) || []).length
    && metricsMatch(source.rotation, destination.rotation)
    && Math.abs(finiteMetric(source.rotation)) <= 0.01
    && transformLinearPartsMatch(source.localTransform, destination.localTransform)
    && transformLinearPartsMatch(source.localTransform, null)
    && sourceFill
    && destinationFill
    && JSON.stringify(sourceFill) === JSON.stringify(destinationFill)
    && JSON.stringify(source.strokes || []) === JSON.stringify(destination.strokes || [])
    && !(source.strokes || []).some((paint) => paint?.visible !== false)
    && !(destination.strokes || []).some((paint) => paint?.visible !== false)
    && JSON.stringify(source.effects || []) === JSON.stringify(destination.effects || [])
    && !(source.effects || []).some((effect) => effect?.visible !== false)
    && !(destination.effects || []).some((effect) => effect?.visible !== false)
    && String(source.blendMode || 'NORMAL').toUpperCase()
      === String(destination.blendMode || 'NORMAL').toUpperCase()
    && metricsMatch(source.opacity ?? 1, destination.opacity ?? 1, 0.000001)
    && matchedScaleAncestorGeometryIsStable({
      source,
      destination,
      sourceRoot,
      destinationRoot,
      matchingIds,
      getNodeById,
    })
  );
}

function vectorTopologyMatches(source, destination) {
  const sourcePaths = Array.isArray(source?.vectorPaths) ? source.vectorPaths : [];
  const destinationPaths = Array.isArray(destination?.vectorPaths) ? destination.vectorPaths : [];
  if (!sourcePaths.length && !destinationPaths.length) {
    return true;
  }
  return sourcePaths.length === destinationPaths.length && sourcePaths.every((path, index) => (
    String(path?.svgPath || '') === String(destinationPaths[index]?.svgPath || '')
    && String(path?.windingRule || '') === String(destinationPaths[index]?.windingRule || '')
  ));
}

export function prototypeSwapSmartAnimateFillTracks({
  instanceId,
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const normalizedInstanceId = String(instanceId || '');
  if (
    !normalizedInstanceId
    || !sourceRoot?.id
    || !destinationRoot?.id
    || !(matchingIds instanceof Map)
    || !matchingIds.size
  ) {
    return [];
  }
  const sourceKeys = prototypeSmartAnimateHierarchyKeys({
    root: sourceRoot,
    getNodeById,
    getChildrenById,
  });
  const tracks = [];
  for (const [sourceIdValue, destinationIdValue] of matchingIds) {
    const sourceId = String(sourceIdValue);
    const destinationId = String(destinationIdValue);
    const source = getNodeById(sourceId) || null;
    const destination = getNodeById(destinationId) || null;
    const sourceParent = source?.parentId
      ? getNodeById(String(source.parentId)) || null
      : null;
    const destinationParent = destination?.parentId
      ? getNodeById(String(destination.parentId)) || null
      : null;
    const sourcePosition = nodeLocalPosition(source, sourceParent);
    const destinationPosition = nodeLocalPosition(destination, destinationParent);
    const sourceFill = singleSolidFill(source);
    const destinationFill = singleSolidFill(destination);
    const hierarchyKey = sourceKeys.get(sourceId) || '';
    if (
      !source
      || !destination
      || !sourceFill
      || !destinationFill
      || !sourcePosition
      || !destinationPosition
      || !hierarchyKey
      || String(source.type || '') !== String(destination.type || '')
      || String(matchingIds.get(String(source.parentId || '')) || '') !== String(destination.parentId || '')
      || !metricsMatch(source.width, destination.width)
      || !metricsMatch(source.height, destination.height)
      || !metricsMatch(source.rotation, destination.rotation)
      || !metricsMatch(sourcePosition.x, destinationPosition.x)
      || !metricsMatch(sourcePosition.y, destinationPosition.y)
      || !transformLinearPartsMatch(source.localTransform, destination.localTransform)
      || String(source.blendMode || 'NORMAL').toUpperCase()
        !== String(destination.blendMode || 'NORMAL').toUpperCase()
      || sourceFill.blendMode !== destinationFill.blendMode
      || !vectorTopologyMatches(source, destination)
    ) {
      continue;
    }
    const colorDiffers = ['r', 'g', 'b', 'a'].some((channel) => (
      !metricsMatch(sourceFill.color[channel], destinationFill.color[channel], 0.001)
    ));
    const opacityDiffers = !metricsMatch(
      sourceFill.opacity,
      destinationFill.opacity,
      0.000001,
    );
    if (!colorDiffers && !opacityDiffers) {
      continue;
    }
    tracks.push({
      key: `${normalizedInstanceId}:${hierarchyKey}`,
      hierarchyKey,
      kind: 'matched-solid-fill',
      sourceId,
      destinationId,
      materializedDestinationId: `virtual:${normalizedInstanceId}:${destinationId}`,
      paintIndex: destinationFill.paintIndex,
      from: {
        ...sourceFill.color,
        opacity: sourceFill.opacity,
      },
      to: {
        ...destinationFill.color,
        opacity: destinationFill.opacity,
      },
    });
  }
  return tracks;
}

function interpolateMetric(from, to, progress) {
  return finiteMetric(from) + ((finiteMetric(to) - finiteMetric(from)) * progress);
}

export function prototypeSmartAnimateFillValue(track, easedProgress) {
  const progress = clampUnit(easedProgress);
  const value = {
    r: Math.min(Math.max(interpolateMetric(track?.from?.r, track?.to?.r, progress), 0), 255),
    g: Math.min(Math.max(interpolateMetric(track?.from?.g, track?.to?.g, progress), 0), 255),
    b: Math.min(Math.max(interpolateMetric(track?.from?.b, track?.to?.b, progress), 0), 255),
    a: clampUnit(interpolateMetric(track?.from?.a, track?.to?.a, progress)),
    opacity: clampUnit(interpolateMetric(
      track?.from?.opacity,
      track?.to?.opacity,
      progress,
    )),
  };
  return {
    ...value,
    color: `rgba(${value.r}, ${value.g}, ${value.b}, ${value.a})`,
  };
}

export function prototypeSmartAnimateFilledNode(node, track, easedProgress) {
  const paintIndex = Number(track?.paintIndex);
  if (
    !node
    || !Number.isInteger(paintIndex)
    || !Array.isArray(node.fills)
    || String(node.fills[paintIndex]?.type || '').toUpperCase() !== 'SOLID'
  ) {
    return node;
  }
  const value = prototypeSmartAnimateFillValue(track, easedProgress);
  return {
    ...node,
    fills: node.fills.map((paint, index) => index === paintIndex ? {
      ...paint,
      color: value.color,
      opacity: value.opacity,
    } : paint),
  };
}

function vectorScaleTopologyMatches(source, destination) {
  const sourcePaths = Array.isArray(source?.vectorPaths) ? source.vectorPaths : [];
  const destinationPaths = Array.isArray(destination?.vectorPaths) ? destination.vectorPaths : [];
  if (!sourcePaths.length || sourcePaths.length !== destinationPaths.length) {
    return false;
  }
  const commandSignature = (path) => (
    String(path?.svgPath || '').match(/[a-z]/gi)?.join('') || ''
  );
  return sourcePaths.every((path, index) => {
    const destinationPath = destinationPaths[index];
    const sourceSegmentCount = Number(path?.segmentCount);
    const destinationSegmentCount = Number(destinationPath?.segmentCount);
    return (
      commandSignature(path) === commandSignature(destinationPath)
      && commandSignature(path).length > 0
      && String(path?.windingRule || '') === String(destinationPath?.windingRule || '')
      && (
        !Number.isFinite(sourceSegmentCount)
        || !Number.isFinite(destinationSegmentCount)
        || sourceSegmentCount === destinationSegmentCount
      )
    );
  });
}

function matchedScaleAncestorGeometryIsStable({
  source,
  destination,
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById,
}) {
  let sourceCursor = source?.parentId
    ? getNodeById(String(source.parentId)) || null
    : null;
  let destinationCursor = destination?.parentId
    ? getNodeById(String(destination.parentId)) || null
    : null;
  const seen = new Set();
  while (sourceCursor?.id && destinationCursor?.id) {
    const sourceId = String(sourceCursor.id);
    const destinationId = String(destinationCursor.id);
    if (
      seen.has(sourceId)
      || String(matchingIds.get(sourceId) || '') !== destinationId
      || !metricsMatch(sourceCursor.width, destinationCursor.width)
      || !metricsMatch(sourceCursor.height, destinationCursor.height)
      || !metricsMatch(sourceCursor.rotation, destinationCursor.rotation)
      || !transformLinearPartsMatch(
        sourceCursor.localTransform,
        destinationCursor.localTransform,
      )
    ) {
      return false;
    }
    seen.add(sourceId);
    if (
      sourceId === String(sourceRoot.id)
      && destinationId === String(destinationRoot.id)
    ) {
      return true;
    }
    const sourceParent = sourceCursor.parentId
      ? getNodeById(String(sourceCursor.parentId)) || null
      : null;
    const destinationParent = destinationCursor.parentId
      ? getNodeById(String(destinationCursor.parentId)) || null
      : null;
    const sourcePosition = nodeLocalPosition(sourceCursor, sourceParent);
    const destinationPosition = nodeLocalPosition(destinationCursor, destinationParent);
    if (
      !sourcePosition
      || !destinationPosition
      || !metricsMatch(sourcePosition.x, destinationPosition.x)
      || !metricsMatch(sourcePosition.y, destinationPosition.y)
    ) {
      return false;
    }
    sourceCursor = sourceParent;
    destinationCursor = destinationParent;
  }
  return false;
}

function scaleBoxAppearanceIsStable(source, destination) {
  const sourceFill = singleSolidFill(source);
  const destinationFill = singleSolidFill(destination);
  const hasVisibleExtraAppearance = (node) => (
    (node?.strokes || []).some((paint) => paint?.visible !== false)
    || (node?.effects || []).some((effect) => effect?.visible !== false)
  );
  return (
    sourceFill
    && destinationFill
    && sourceFill.blendMode === destinationFill.blendMode
    && ['r', 'g', 'b', 'a'].every((channel) => metricsMatch(
      sourceFill.color[channel],
      destinationFill.color[channel],
      0.001,
    ))
    && metricsMatch(sourceFill.opacity, destinationFill.opacity, 0.000001)
    && String(source?.blendMode || 'NORMAL').toUpperCase()
      === String(destination?.blendMode || 'NORMAL').toUpperCase()
    && String(source?.fillStyleRef?.nodeId || '')
      === String(destination?.fillStyleRef?.nodeId || '')
    && !hasVisibleExtraAppearance(source)
    && !hasVisibleExtraAppearance(destination)
  );
}

function scaleBoxCornerGeometryIsStable(source, destination) {
  const metrics = [
    'cornerRadius',
    'cornerSmoothing',
  ];
  const radiusFields = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
  return (
    metrics.every((field) => (
      metricsMatch(source?.[field], destination?.[field])
      && Math.abs(finiteMetric(source?.[field])) <= 0.01
    ))
    && radiusFields.every((field) => (
      metricsMatch(source?.cornerRadii?.[field], destination?.cornerRadii?.[field])
      && Math.abs(finiteMetric(source?.cornerRadii?.[field])) <= 0.01
    ))
  );
}

function stableRecordFieldMatches(source, destination, field) {
  return JSON.stringify(source?.[field] ?? null)
    === JSON.stringify(destination?.[field] ?? null);
}

function matchedNestedInstanceBoxIsStable({
  instance,
  source,
  destination,
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById,
  getChildrenById,
}) {
  const sourceId = String(source?.id || '');
  const destinationId = String(destination?.id || '');
  const symbolId = String(source?.symbolId || '');
  const nestedRoot = symbolId ? getNodeById(symbolId) || null : null;
  const nestedChildIds = nestedRoot?.id
    ? getChildrenById(String(nestedRoot.id)) || []
    : [];
  const nestedChildren = nestedChildIds
    .map((childId) => getNodeById(String(childId)) || null)
    .filter(Boolean);
  const nestedBox = nestedChildren.length === 1 ? nestedChildren[0] : null;
  const stableFields = [
    'fills',
    'strokes',
    'effects',
    'strokeWeight',
    'strokeAlign',
    'fillStyleRef',
    'strokeStyleRef',
    'effectStyleRef',
    'cornerRadius',
    'cornerRadii',
    'opacity',
    'visible',
    'blendMode',
    'mask',
    'clipsContent',
    'frameMaskDisabled',
  ];
  return !!(
    sourceId
    && destinationId
    && String(source?.type || '').toUpperCase() === 'INSTANCE'
    && String(destination?.type || '').toUpperCase() === 'INSTANCE'
    && symbolId
    && symbolId === String(destination?.symbolId || '')
    && String(matchingIds.get(String(source?.parentId || '')) || '')
      === String(destination?.parentId || '')
    && finiteMetric(source?.width) > 0
    && finiteMetric(source?.height) > 0
    && finiteMetric(destination?.width) > 0
    && finiteMetric(destination?.height) > 0
    && (
      !metricsMatch(source?.width, destination?.width)
      || !metricsMatch(source?.height, destination?.height)
    )
    && Math.abs(finiteMetric(instance?.rotation)) <= 0.01
    && transformLinearPartsMatch(instance?.localTransform, null)
    && !source?.affineTransformOwned
    && !destination?.affineTransformOwned
    && !source?.mask
    && !destination?.mask
    && metricsMatch(source?.rotation, destination?.rotation)
    && Math.abs(finiteMetric(source?.rotation)) <= 0.01
    && transformLinearPartsMatch(source?.localTransform, destination?.localTransform)
    && transformLinearPartsMatch(source?.localTransform, null)
    && !(getChildrenById(sourceId) || []).length
    && !(getChildrenById(destinationId) || []).length
    && stableFields.every((field) => stableRecordFieldMatches(source, destination, field))
    && nestedRoot
    && ['SYMBOL', 'FRAME'].includes(String(nestedRoot.type || '').toUpperCase())
    && !nestedRoot.mask
    && Math.abs(finiteMetric(nestedRoot.rotation)) <= 0.01
    && transformLinearPartsMatch(nestedRoot.localTransform, null)
    && finiteMetric(nestedRoot.width) > 0
    && finiteMetric(nestedRoot.height) > 0
    && nestedChildIds.length === 1
    && nestedBox
    && String(nestedBox.type || '').toUpperCase() === 'ROUNDED_RECTANGLE'
    && String(nestedBox.shapeType || 'RECTANGLE').toUpperCase() === 'RECTANGLE'
    && !nestedBox.mask
    && Math.abs(finiteMetric(nestedBox.rotation)) <= 0.01
    && transformLinearPartsMatch(nestedBox.localTransform, null)
    && singleSolidFill(nestedBox)
    && !(nestedBox.strokes || []).some((paint) => paint?.visible !== false)
    && !(nestedBox.effects || []).some((effect) => effect?.visible !== false)
    && !(getChildrenById(String(nestedBox.id || '')) || []).length
    && matchedScaleAncestorGeometryIsStable({
      source,
      destination,
      sourceRoot,
      destinationRoot,
      matchingIds,
      getNodeById,
    })
  );
}

export function prototypeSwapSmartAnimateScaleTracks({
  instance,
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const instanceId = String(instance?.id || '');
  const sourceRootWidth = finiteMetric(sourceRoot?.width);
  const sourceRootHeight = finiteMetric(sourceRoot?.height);
  if (
    !instanceId
    || !sourceRoot?.id
    || !destinationRoot?.id
    || !(matchingIds instanceof Map)
    || !matchingIds.size
    || sourceRootWidth <= 0
    || sourceRootHeight <= 0
    // Keep root resize and topology-changing variants on the snapshot fallback.
    || !metricsMatch(sourceRootWidth, destinationRoot?.width)
    || !metricsMatch(sourceRootHeight, destinationRoot?.height)
  ) {
    return [];
  }
  const sourceKeys = prototypeSmartAnimateHierarchyKeys({
    root: sourceRoot,
    getNodeById,
    getChildrenById,
  });
  const scaleX = Math.max(
    finiteMetric(instance?.width, sourceRootWidth) / sourceRootWidth,
    0.001,
  );
  const scaleY = Math.max(
    finiteMetric(instance?.height, sourceRootHeight) / sourceRootHeight,
    0.001,
  );
  const tracks = [];
  for (const [sourceIdValue, destinationIdValue] of matchingIds) {
    const sourceId = String(sourceIdValue);
    const destinationId = String(destinationIdValue);
    if (sourceId === String(sourceRoot.id)) {
      continue;
    }
    const source = getNodeById(sourceId) || null;
    const destination = getNodeById(destinationId) || null;
    const sourceParent = source?.parentId
      ? getNodeById(String(source.parentId)) || null
      : null;
    const destinationParent = destination?.parentId
      ? getNodeById(String(destination.parentId)) || null
      : null;
    const sourcePosition = nodeLocalPosition(source, sourceParent);
    const destinationPosition = nodeLocalPosition(destination, destinationParent);
    const hierarchyKey = sourceKeys.get(sourceId) || '';
    const sourceWidth = finiteMetric(source?.width);
    const sourceHeight = finiteMetric(source?.height);
    const destinationWidth = finiteMetric(destination?.width);
    const destinationHeight = finiteMetric(destination?.height);
    const nestedInstanceBox = matchedNestedInstanceBoxIsStable({
      instance,
      source,
      destination,
      sourceRoot,
      destinationRoot,
      matchingIds,
      getNodeById,
      getChildrenById,
    });
    const imageLeafBox = matchedImageLeafBoxIsStable({
      source,
      destination,
      sourceRoot,
      destinationRoot,
      matchingIds,
      getNodeById,
      getChildrenById,
    });
    const leafBox = !!(
      String(source?.type || '').toUpperCase() === 'ROUNDED_RECTANGLE'
      && String(destination?.type || '').toUpperCase() === 'ROUNDED_RECTANGLE'
      && String(source?.shapeType || 'RECTANGLE').toUpperCase() === 'RECTANGLE'
      && String(destination?.shapeType || 'RECTANGLE').toUpperCase() === 'RECTANGLE'
      && !source?.mask
      && !destination?.mask
      && !source?.affineTransformOwned
      && !destination?.affineTransformOwned
      && !(getChildrenById(sourceId) || []).length
      && !(getChildrenById(destinationId) || []).length
      && metricsMatch(sourcePosition?.x, destinationPosition?.x)
      && metricsMatch(sourcePosition?.y, destinationPosition?.y)
      && scaleBoxAppearanceIsStable(source, destination)
      && scaleBoxCornerGeometryIsStable(source, destination)
      && vectorScaleTopologyMatches(source, destination)
    );
    if (
      !source
      || !destination
      || !sourcePosition
      || !destinationPosition
      || !hierarchyKey
      || String(matchingIds.get(String(source.parentId || '')) || '')
        !== String(destination.parentId || '')
      || sourceWidth <= 0
      || sourceHeight <= 0
      || destinationWidth <= 0
      || destinationHeight <= 0
      || (
        metricsMatch(sourceWidth, destinationWidth)
        && metricsMatch(sourceHeight, destinationHeight)
      )
      || !metricsMatch(source.rotation, destination.rotation)
      || Math.abs(finiteMetric(source.rotation)) > 0.01
      || !transformLinearPartsMatch(source.localTransform, destination.localTransform)
      || !transformLinearPartsMatch(source.localTransform, null)
      || !matchedScaleAncestorGeometryIsStable({
        source,
        destination,
        sourceRoot,
        destinationRoot,
        matchingIds,
        getNodeById,
      })
      // Keep arbitrary vectors, rich nested instances, complex paints, and
      // topology changes on the existing snapshot fallback. The second safe
      // class is a matched instance whose shared symbol is exactly one
      // axis-aligned solid leaf box, as decoded by the Ant switch fixture.
      || (!leafBox && !nestedInstanceBox && !imageLeafBox)
    ) {
      continue;
    }
    const instanceX = finiteMetric(
      instance?.x,
      finiteMetric(instance?.absoluteTransform?.m02),
    );
    const instanceY = finiteMetric(
      instance?.y,
      finiteMetric(instance?.absoluteTransform?.m12),
    );
    tracks.push({
      key: `${instanceId}:${hierarchyKey}`,
      hierarchyKey,
      kind: nestedInstanceBox
        ? 'matched-instance-box-scale'
        : imageLeafBox
          ? 'matched-image-box-scale'
          : 'matched-box-scale',
      sourceId,
      destinationId,
      materializedDestinationId: `virtual:${instanceId}:${destinationId}`,
      from: {
        width: sourceWidth * scaleX,
        height: sourceHeight * scaleY,
      },
      to: {
        width: destinationWidth * scaleX,
        height: destinationHeight * scaleY,
      },
      scaleX,
      scaleY,
      ...(nestedInstanceBox ? {
        destinationOrigin: {
          x: instanceX + (destinationPosition.x * scaleX),
          y: instanceY + (destinationPosition.y * scaleY),
        },
      } : {}),
    });
  }
  return tracks;
}

export function prototypeSmartAnimateScaleValue(track, easedProgress) {
  const progress = clampUnit(easedProgress);
  return {
    width: Math.max(
      interpolateMetric(track?.from?.width, track?.to?.width, progress),
      0.01,
    ),
    height: Math.max(
      interpolateMetric(track?.from?.height, track?.to?.height, progress),
      0.01,
    ),
  };
}

export function prototypeSmartAnimateScaledNode(node, track, easedProgress) {
  if (!node || !track) {
    return node;
  }
  const value = prototypeSmartAnimateScaleValue(track, easedProgress);
  if (track.kind === 'matched-instance-box-scale') {
    const destinationWidth = Math.max(finiteMetric(track?.to?.width), 0.01);
    const destinationHeight = Math.max(finiteMetric(track?.to?.height), 0.01);
    const ratioX = value.width / destinationWidth;
    const ratioY = value.height / destinationHeight;
    const originX = finiteMetric(track?.destinationOrigin?.x);
    const originY = finiteMetric(track?.destinationOrigin?.y);
    const scalePosition = (position, origin, ratio) => (
      origin + ((finiteMetric(position) - origin) * ratio)
    );
    const scaleTransformTranslation = (transform) => transform ? {
      ...transform,
      m02: scalePosition(transform.m02, originX, ratioX),
      m12: scalePosition(transform.m12, originY, ratioY),
    } : transform;
    const scaleClipRect = (rect) => rect ? {
      ...rect,
      x: scalePosition(rect.x, originX, ratioX),
      y: scalePosition(rect.y, originY, ratioY),
      width: Math.max(finiteMetric(rect.width) * ratioX, 0.01),
      height: Math.max(finiteMetric(rect.height) * ratioY, 0.01),
    } : rect;
    return {
      ...node,
      x: scalePosition(node.x, originX, ratioX),
      y: scalePosition(node.y, originY, ratioY),
      width: Math.max(finiteMetric(node.width) * ratioX, 0.01),
      height: Math.max(finiteMetric(node.height) * ratioY, 0.01),
      localWidth: Math.max(finiteMetric(node.localWidth, node.width) * ratioX, 0.01),
      localHeight: Math.max(finiteMetric(node.localHeight, node.height) * ratioY, 0.01),
      absoluteTransform: scaleTransformTranslation(node.absoluteTransform),
      instanceDerivedWorldTransform: scaleTransformTranslation(
        node.instanceDerivedWorldTransform,
      ),
      clipRects: Array.isArray(node.clipRects)
        ? node.clipRects.map(scaleClipRect)
        : node.clipRects,
    };
  }
  return {
    ...node,
    width: value.width,
    height: value.height,
    // Keep the decoded local box synchronized with the animated world box.
    // The authored destination path remains in vectorViewWidth/Height space,
    // so every renderer scales the same path without snapping back to the
    // destination local size near the end of the transition.
    localWidth: value.width,
    localHeight: value.height,
  };
}

export function prototypeSwapSmartAnimatePositionTracks({
  instance,
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const instanceId = String(instance?.id || '');
  const sourceRootWidth = finiteMetric(sourceRoot?.width);
  const sourceRootHeight = finiteMetric(sourceRoot?.height);
  if (
    !instanceId
    || !sourceRoot?.id
    || !destinationRoot?.id
    || !(matchingIds instanceof Map)
    || !matchingIds.size
    || sourceRootWidth <= 0
    || sourceRootHeight <= 0
    // This first position slice deliberately excludes root resizing. The
    // destination snapshot remains the fallback for size-changing variants.
    || !metricsMatch(sourceRootWidth, destinationRoot?.width)
    || !metricsMatch(sourceRootHeight, destinationRoot?.height)
  ) {
    return [];
  }
  const sourceKeys = prototypeSmartAnimateHierarchyKeys({
    root: sourceRoot,
    getNodeById,
    getChildrenById,
  });
  const scaleX = Math.max(finiteMetric(instance?.width, sourceRootWidth) / sourceRootWidth, 0.001);
  const scaleY = Math.max(finiteMetric(instance?.height, sourceRootHeight) / sourceRootHeight, 0.001);
  const tracks = [];
  for (const [sourceIdValue, destinationIdValue] of matchingIds) {
    const sourceId = String(sourceIdValue);
    const destinationId = String(destinationIdValue);
    if (sourceId === String(sourceRoot.id)) {
      continue;
    }
    const source = getNodeById(sourceId) || null;
    const destination = getNodeById(destinationId) || null;
    const sourceParent = source?.parentId
      ? getNodeById(String(source.parentId)) || null
      : null;
    const destinationParent = destination?.parentId
      ? getNodeById(String(destination.parentId)) || null
      : null;
    const nestedRoot = source?.symbolId
      ? getNodeById(String(source.symbolId)) || null
      : null;
    const sourcePosition = nodeLocalPosition(source, sourceParent);
    const destinationPosition = nodeLocalPosition(destination, destinationParent);
    const hierarchyKey = sourceKeys.get(sourceId) || '';
    const nestedInstanceBox = matchedNestedInstanceBoxIsStable({
      instance,
      source,
      destination,
      sourceRoot,
      destinationRoot,
      matchingIds,
      getNodeById,
      getChildrenById,
    });
    const imageLeafBox = matchedImageLeafBoxIsStable({
      source,
      destination,
      sourceRoot,
      destinationRoot,
      matchingIds,
      getNodeById,
      getChildrenById,
    });
    const stablePositionOnlyInstance = !!(
      nestedRoot?.frameMaskDisabled === true
      || nestedRoot?.clipsContent === false
    ) && !!(
      metricsMatch(source?.width, destination?.width)
      && metricsMatch(source?.height, destination?.height)
      && metricsMatch(sourceParent?.width, destinationParent?.width)
      && metricsMatch(sourceParent?.height, destinationParent?.height)
      && metricsMatch(sourceParent?.rotation, destinationParent?.rotation)
      && transformLinearPartsMatch(
        sourceParent?.localTransform,
        destinationParent?.localTransform,
      )
    );
    if (
      !source
      || !destination
      || !sourcePosition
      || !destinationPosition
      || !hierarchyKey
      || String(matchingIds.get(String(source.parentId || '')) || '') !== String(destination.parentId || '')
      || finiteMetric(source.width) <= 0
      || finiteMetric(source.height) <= 0
      || !metricsMatch(source.rotation, destination.rotation)
      || !transformLinearPartsMatch(source.localTransform, destination.localTransform)
      || (
        !imageLeafBox
        && (
          // Nested instances give every materialized descendant a stable
          // prototypePlaybackInstanceId, so the whole matched subtree can
          // move atomically without guessing arbitrary correspondence.
          String(source.type || '').toUpperCase() !== 'INSTANCE'
          || String(destination.type || '').toUpperCase() !== 'INSTANCE'
          || !String(source.symbolId || '')
          || String(source.symbolId || '') !== String(destination.symbolId || '')
          || (!stablePositionOnlyInstance && !nestedInstanceBox)
        )
      )
    ) {
      continue;
    }
    const deltaX = sourcePosition.x - destinationPosition.x;
    const deltaY = sourcePosition.y - destinationPosition.y;
    if (Math.abs(deltaX) <= 0.01 && Math.abs(deltaY) <= 0.01) {
      continue;
    }
    tracks.push({
      key: `${instanceId}:${hierarchyKey}`,
      hierarchyKey,
      kind: imageLeafBox
        ? 'matched-image-position'
        : 'matched-instance-position',
      sourceId,
      destinationId,
      materializedDestinationId: `virtual:${instanceId}:${destinationId}`,
      from: sourcePosition,
      to: destinationPosition,
      scaleX,
      scaleY,
    });
  }
  return tracks;
}

function nodeCornerValues(node) {
  const uniformRadius = Number(node?.cornerRadius);
  const cornerRadii = node?.cornerRadii || null;
  const values = {
    topLeft: Number(cornerRadii?.topLeft ?? uniformRadius),
    topRight: Number(cornerRadii?.topRight ?? uniformRadius),
    bottomRight: Number(cornerRadii?.bottomRight ?? uniformRadius),
    bottomLeft: Number(cornerRadii?.bottomLeft ?? uniformRadius),
  };
  return Object.values(values).every(Number.isFinite) ? values : null;
}

export function prototypeSwapSmartAnimateCornerTracks({
  instance,
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const instanceId = String(instance?.id || '');
  const sourceRootWidth = finiteMetric(sourceRoot?.width);
  const sourceRootHeight = finiteMetric(sourceRoot?.height);
  if (
    !instanceId
    || !sourceRoot?.id
    || !destinationRoot?.id
    || !(matchingIds instanceof Map)
    || !matchingIds.size
    || sourceRootWidth <= 0
    || sourceRootHeight <= 0
    || !metricsMatch(sourceRootWidth, destinationRoot?.width)
    || !metricsMatch(sourceRootHeight, destinationRoot?.height)
  ) {
    return [];
  }
  const scaleX = Math.max(
    finiteMetric(instance?.width, sourceRootWidth) / sourceRootWidth,
    0.001,
  );
  const scaleY = Math.max(
    finiteMetric(instance?.height, sourceRootHeight) / sourceRootHeight,
    0.001,
  );
  if (!metricsMatch(scaleX, scaleY)) {
    return [];
  }
  const sourceKeys = prototypeSmartAnimateHierarchyKeys({
    root: sourceRoot,
    getNodeById,
    getChildrenById,
  });
  const tracks = [];
  for (const [sourceIdValue, destinationIdValue] of matchingIds) {
    const sourceId = String(sourceIdValue);
    const destinationId = String(destinationIdValue);
    if (sourceId === String(sourceRoot.id)) {
      continue;
    }
    const source = getNodeById(sourceId) || null;
    const destination = getNodeById(destinationId) || null;
    const from = nodeCornerValues(source);
    const to = nodeCornerValues(destination);
    const hierarchyKey = sourceKeys.get(sourceId) || '';
    if (
      !source
      || !destination
      || !from
      || !to
      || !hierarchyKey
      || String(source.type || '') !== String(destination.type || '')
      || String(matchingIds.get(String(source.parentId || '')) || '')
        !== String(destination.parentId || '')
      || !metricsMatch(source.rotation, destination.rotation)
      || !transformLinearPartsMatch(source.localTransform, destination.localTransform)
      || !matchedImageLeafBoxIsStable({
        source,
        destination,
        sourceRoot,
        destinationRoot,
        matchingIds,
        getNodeById,
        getChildrenById,
      })
      || Object.keys(from).every((field) => metricsMatch(from[field], to[field]))
    ) {
      continue;
    }
    tracks.push({
      key: `${instanceId}:${hierarchyKey}`,
      hierarchyKey,
      kind: 'matched-corner-radius',
      sourceId,
      destinationId,
      materializedDestinationId: `virtual:${instanceId}:${destinationId}`,
      from: Object.fromEntries(
        Object.entries(from).map(([field, value]) => [field, value * scaleX]),
      ),
      to: Object.fromEntries(
        Object.entries(to).map(([field, value]) => [field, value * scaleX]),
      ),
    });
  }
  return tracks;
}

export function prototypeSmartAnimateCornerValue(track, easedProgress) {
  const progress = clampUnit(easedProgress);
  return Object.fromEntries(
    ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].map((field) => [
      field,
      Math.max(interpolateMetric(track?.from?.[field], track?.to?.[field], progress), 0),
    ]),
  );
}

export function prototypeSmartAnimateCorneredNode(node, track, easedProgress) {
  if (!node || !track) {
    return node;
  }
  const cornerRadii = prototypeSmartAnimateCornerValue(track, easedProgress);
  const values = Object.values(cornerRadii);
  const uniform = values.every((value) => metricsMatch(value, values[0]));
  return {
    ...node,
    cornerRadius: uniform ? values[0] : node.cornerRadius,
    cornerRadii,
  };
}

function nodeOwnsIndividualStrokeWeights(node) {
  return [
    'strokeTopWeight',
    'strokeRightWeight',
    'strokeBottomWeight',
    'strokeLeftWeight',
  ].some((field) => Number.isFinite(Number(node?.[field])));
}

export function prototypeSwapSmartAnimateStrokeTracks({
  instance,
  sourceRoot,
  destinationRoot,
  matchingIds,
  getNodeById = () => null,
  getChildrenById = () => [],
} = {}) {
  const instanceId = String(instance?.id || '');
  const sourceRootWidth = finiteMetric(sourceRoot?.width);
  const sourceRootHeight = finiteMetric(sourceRoot?.height);
  if (
    !instanceId
    || !sourceRoot?.id
    || !destinationRoot?.id
    || !(matchingIds instanceof Map)
    || !matchingIds.size
    || sourceRootWidth <= 0
    || sourceRootHeight <= 0
    || !metricsMatch(sourceRootWidth, destinationRoot?.width)
    || !metricsMatch(sourceRootHeight, destinationRoot?.height)
  ) {
    return [];
  }
  const scaleX = Math.max(
    finiteMetric(instance?.width, sourceRootWidth) / sourceRootWidth,
    0.001,
  );
  const scaleY = Math.max(
    finiteMetric(instance?.height, sourceRootHeight) / sourceRootHeight,
    0.001,
  );
  if (!metricsMatch(scaleX, scaleY)) {
    return [];
  }
  const sourceKeys = prototypeSmartAnimateHierarchyKeys({
    root: sourceRoot,
    getNodeById,
    getChildrenById,
  });
  const tracks = [];
  for (const [sourceIdValue, destinationIdValue] of matchingIds) {
    const sourceId = String(sourceIdValue);
    const destinationId = String(destinationIdValue);
    if (sourceId === String(sourceRoot.id)) {
      continue;
    }
    const source = getNodeById(sourceId) || null;
    const destination = getNodeById(destinationId) || null;
    const from = Number(source?.strokeWeight);
    const to = Number(destination?.strokeWeight);
    const hierarchyKey = sourceKeys.get(sourceId) || '';
    const sourceParent = source?.parentId
      ? getNodeById(String(source.parentId)) || null
      : null;
    const destinationParent = destination?.parentId
      ? getNodeById(String(destination.parentId)) || null
      : null;
    const sourcePosition = nodeLocalPosition(source, sourceParent);
    const destinationPosition = nodeLocalPosition(destination, destinationParent);
    if (
      !source
      || !destination
      || !Number.isFinite(from)
      || !Number.isFinite(to)
      || metricsMatch(from, to)
      || !hierarchyKey
      || String(source.type || '') !== String(destination.type || '')
      || String(matchingIds.get(String(source.parentId || '')) || '')
        !== String(destination.parentId || '')
      || JSON.stringify(source.strokes || []) !== JSON.stringify(destination.strokes || [])
      || !(source.strokes || []).some((paint) => paint?.visible !== false)
      || String(source.strokeAlign || 'INSIDE').toUpperCase()
        !== String(destination.strokeAlign || 'INSIDE').toUpperCase()
      || nodeOwnsIndividualStrokeWeights(source)
      || nodeOwnsIndividualStrokeWeights(destination)
      || !sourcePosition
      || !destinationPosition
      || !metricsMatch(source.width, destination.width)
      || !metricsMatch(source.height, destination.height)
      || !metricsMatch(sourcePosition.x, destinationPosition.x)
      || !metricsMatch(sourcePosition.y, destinationPosition.y)
      || source.mask
      || destination.mask
      || source.affineTransformOwned
      || destination.affineTransformOwned
      || JSON.stringify(source.effects || []) !== JSON.stringify(destination.effects || [])
      || !metricsMatch(source.rotation, destination.rotation)
      || !transformLinearPartsMatch(source.localTransform, destination.localTransform)
      || !matchedScaleAncestorGeometryIsStable({
        source,
        destination,
        sourceRoot,
        destinationRoot,
        matchingIds,
        getNodeById,
      })
    ) {
      continue;
    }
    tracks.push({
      key: `${instanceId}:${hierarchyKey}`,
      hierarchyKey,
      kind: 'matched-stroke-weight',
      sourceId,
      destinationId,
      materializedDestinationId: `virtual:${instanceId}:${destinationId}`,
      from: from * scaleX,
      to: to * scaleX,
    });
  }
  return tracks;
}

export function prototypeSmartAnimateStrokeValue(track, easedProgress) {
  return Math.max(interpolateMetric(track?.from, track?.to, clampUnit(easedProgress)), 0);
}

export function prototypeSmartAnimateStrokedNode(node, track, easedProgress) {
  if (!node || !track) {
    return node;
  }
  return {
    ...node,
    strokeWeight: prototypeSmartAnimateStrokeValue(track, easedProgress),
  };
}

export function prototypeSmartAnimatePositionOffset(track, easedProgress) {
  const remaining = 1 - clampUnit(easedProgress);
  return {
    x: (
      finiteMetric(track?.from?.x) - finiteMetric(track?.to?.x)
    ) * Math.max(finiteMetric(track?.scaleX, 1), 0.001) * remaining,
    y: (
      finiteMetric(track?.from?.y) - finiteMetric(track?.to?.y)
    ) * Math.max(finiteMetric(track?.scaleY, 1), 0.001) * remaining,
  };
}

export function prototypeSmartAnimateTranslatedNode(node, track, easedProgress) {
  if (!node || !track) {
    return node;
  }
  const offset = prototypeSmartAnimatePositionOffset(track, easedProgress);
  const translateTransform = (transform) => transform ? {
    ...transform,
    m02: finiteMetric(transform.m02) + offset.x,
    m12: finiteMetric(transform.m12) + offset.y,
  } : transform;
  return {
    ...node,
    x: finiteMetric(node.x) + offset.x,
    y: finiteMetric(node.y) + offset.y,
    absoluteTransform: translateTransform(node.absoluteTransform),
    instanceDerivedWorldTransform: translateTransform(node.instanceDerivedWorldTransform),
  };
}

export function prototypeSmartAnimateOpacityValue(track, easedProgress) {
  const progress = clampUnit(easedProgress);
  const from = clampUnit(track?.from);
  const to = clampUnit(track?.to);
  return from + ((to - from) * progress);
}

export function prototypeSmartAnimateEasedProgress(
  action,
  progress,
  fallbackProgress = progress,
) {
  const value = clampUnit(progress);
  const points = Array.isArray(action?.easingFunction)
    ? action.easingFunction.map(Number).slice(0, 4)
    : [];
  if (points.length !== 4 || points.some((point) => !Number.isFinite(point))) {
    return clampUnit(fallbackProgress);
  }
  const [x1, y1, x2, y2] = points;
  const sample = (t, first, second) => {
    const inverse = 1 - t;
    return (3 * inverse * inverse * t * first)
      + (3 * inverse * t * t * second)
      + (t * t * t);
  };
  let low = 0;
  let high = 1;
  let parameter = value;
  for (let index = 0; index < 18; index += 1) {
    const x = sample(parameter, x1, x2);
    if (Math.abs(x - value) < 0.000001) {
      break;
    }
    if (x < value) {
      low = parameter;
    } else {
      high = parameter;
    }
    parameter = (low + high) / 2;
  }
  return clampUnit(sample(parameter, y1, y2));
}

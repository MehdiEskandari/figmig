function finiteMetric(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function positiveMetric(value) {
  return Math.max(finiteMetric(value), 0);
}

function nodeRectAtOverlayPlacement(node, root, placement) {
  const width = positiveMetric(node?.width ?? node?.w);
  const height = positiveMetric(node?.height ?? node?.h);
  if (
    !node?.id
    || !root?.id
    || !placement
    || width <= 0
    || height <= 0
  ) {
    return null;
  }
  return {
    x: finiteMetric(placement.x) + finiteMetric(node.x) - finiteMetric(root.x),
    y: finiteMetric(placement.y) + finiteMetric(node.y) - finiteMetric(root.y),
    width,
    height,
  };
}

export function prototypeOverlayBranchContainsNode(
  node,
  branchIds,
  isDescendantOf = () => false,
  getNodeById = () => null,
) {
  if (!node || !(branchIds instanceof Set) || !branchIds.size) {
    return false;
  }
  const materializedOwnerIds = new Set([
    node.id,
    node.originInstanceId,
    node.prototypePlaybackInstanceId,
    node.layerSelectionTargetId,
  ].map((id) => String(id || '')).filter(Boolean));
  return Array.from(branchIds).some((branchIdValue) => {
    const branchId = String(branchIdValue || '');
    return !!branchId && (
      materializedOwnerIds.has(branchId)
      || isDescendantOf(node, branchId) === true
      || Array.from(materializedOwnerIds).some((ownerId) => {
        const owner = getNodeById(ownerId);
        return !!owner && isDescendantOf(owner, branchId) === true;
      })
    );
  });
}

export function prototypeOverlaySmartAnimatePlan({
  action,
  transition,
  sourceRoot,
  destinationRoot,
  sourcePlacement,
  destinationPlacement,
  matchingIds,
  getNodeById = () => null,
} = {}) {
  const navigationType = String(action?.navigationType || '').trim().toUpperCase();
  const transitionType = String(action?.transitionType || '').trim().toUpperCase();
  const durationMs = Math.max(Math.round(finiteMetric(transition?.durationMs)), 0);
  if (
    navigationType !== 'SWAP'
    || transitionType !== 'SMART_ANIMATE'
    || durationMs <= 0
    || !sourceRoot?.id
    || !destinationRoot?.id
    || !(matchingIds instanceof Map)
  ) {
    return null;
  }

  const pairs = [];
  for (const [sourceIdValue, destinationIdValue] of matchingIds) {
    const sourceId = String(sourceIdValue);
    const destinationId = String(destinationIdValue);
    const source = getNodeById(sourceId) || null;
    const destination = getNodeById(destinationId) || null;
    if (
      !source
      || !destination
      || sourceId === String(sourceRoot.id)
      || String(source.parentId || '') !== String(sourceRoot.id)
      || String(destination.parentId || '') !== String(destinationRoot.id)
    ) {
      continue;
    }
    const sourceRect = nodeRectAtOverlayPlacement(source, sourceRoot, sourcePlacement);
    const destinationRect = nodeRectAtOverlayPlacement(
      destination,
      destinationRoot,
      destinationPlacement,
    );
    if (!sourceRect || !destinationRect) {
      continue;
    }
    pairs.push({
      sourceId,
      destinationId,
      name: String(source.name || destination.name || ''),
      sourceRect,
      destinationRect,
      translateX: destinationRect.x - sourceRect.x,
      translateY: destinationRect.y - sourceRect.y,
      scaleX: destinationRect.width / sourceRect.width,
      scaleY: destinationRect.height / sourceRect.height,
      originX: sourceRect.x - finiteMetric(sourcePlacement.x),
      originY: sourceRect.y - finiteMetric(sourcePlacement.y),
    });
  }
  if (!pairs.length) {
    return null;
  }
  return {
    type: 'SMART_ANIMATE',
    durationMs,
    easing: String(transition?.easing || 'ease'),
    cleanupDelayMs: durationMs + 34,
    sourceRootId: String(sourceRoot.id),
    destinationRootId: String(destinationRoot.id),
    sourcePlacement: {
      x: finiteMetric(sourcePlacement?.x),
      y: finiteMetric(sourcePlacement?.y),
      width: positiveMetric(sourcePlacement?.width ?? sourcePlacement?.w),
      height: positiveMetric(sourcePlacement?.height ?? sourcePlacement?.h),
    },
    destinationPlacement: {
      x: finiteMetric(destinationPlacement?.x),
      y: finiteMetric(destinationPlacement?.y),
      width: positiveMetric(destinationPlacement?.width ?? destinationPlacement?.w),
      height: positiveMetric(destinationPlacement?.height ?? destinationPlacement?.h),
    },
    pairs,
  };
}

export function prototypeOverlaySmartAnimateStyle(pair, {
  durationMs,
  easing,
  viewportScale = 1,
} = {}) {
  if (!pair?.sourceRect) {
    return '';
  }
  const scale = Math.max(finiteMetric(viewportScale, 1), 0);
  return [
    `--prototype-overlay-smart-translate-x:${finiteMetric(pair.translateX) * scale}px`,
    `--prototype-overlay-smart-translate-y:${finiteMetric(pair.translateY) * scale}px`,
    `--prototype-overlay-smart-scale-x:${finiteMetric(pair.scaleX, 1)}`,
    `--prototype-overlay-smart-scale-y:${finiteMetric(pair.scaleY, 1)}`,
    `--prototype-overlay-smart-origin-x:${finiteMetric(pair.originX) * scale}px`,
    `--prototype-overlay-smart-origin-y:${finiteMetric(pair.originY) * scale}px`,
    `--prototype-overlay-transition-duration:${Math.max(Math.round(finiteMetric(durationMs)), 1)}ms`,
    `--prototype-overlay-transition-easing:${String(easing || 'ease')}`,
  ].join(';');
}

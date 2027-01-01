export function prototypeCanvasCreateHandleShouldRender({
  canCreate = false,
  ownsOnlyDescendantConnections = false,
  ownsOnlyInspectorConnections = false,
  dragging = false,
  connectionSelected = false,
} = {}) {
  return !!(
    canCreate
    && !ownsOnlyDescendantConnections
    && !ownsOnlyInspectorConnections
    && !dragging
    && !connectionSelected
  );
}

export const PROTOTYPE_FLOW_STARTING_POINT_BADGE_WIDTH_PX = 176;
export const PROTOTYPE_FLOW_STARTING_POINT_BADGE_HEIGHT_PX = 24;

function normalizedPrototypeFlowBadgeRect(rect) {
  if (!rect || typeof rect !== 'object') return null;
  const x = Number(rect.x);
  const y = Number(rect.y);
  const width = Number(rect.width ?? rect.w);
  const height = Number(rect.height ?? rect.h);
  if (
    !Number.isFinite(x)
    || !Number.isFinite(y)
    || !Number.isFinite(width)
    || !Number.isFinite(height)
  ) {
    return null;
  }
  return {
    x,
    y,
    width: Math.max(width, 0),
    height: Math.max(height, 0),
  };
}

export function prototypeFlowStartingPointBadgeEligible(node, {
  pageId = '',
  inspectorTab = 'prototype',
  prototypePlaybackActive = false,
  activeLocalObjectId = '',
  effectivelyVisible = true,
} = {}) {
  const ownerPageId = String(pageId || node?.pageId || '');
  return !!(
    node?.id
    && node?.prototypeStartingPoint
    && typeof node.prototypeStartingPoint === 'object'
    && String(node.type || '').toUpperCase() === 'FRAME'
    && ownerPageId
    && String(node.pageId || '') === ownerPageId
    && String(node.parentId || '') === ownerPageId
    && inspectorTab === 'prototype'
    && prototypePlaybackActive !== true
    && !activeLocalObjectId
    && effectivelyVisible !== false
  );
}

export function prototypeFlowStartingPointBadgeGeometry(nodeRect, {
  inverseScale = 1,
  badgeWidthPx = PROTOTYPE_FLOW_STARTING_POINT_BADGE_WIDTH_PX,
  badgeHeightPx = PROTOTYPE_FLOW_STARTING_POINT_BADGE_HEIGHT_PX,
} = {}) {
  const rect = normalizedPrototypeFlowBadgeRect(nodeRect);
  if (!rect) return null;
  const chromeInverseScale = Math.max(Number(inverseScale) || 1, 0.0001);
  const screenWidth = Math.max(Number(badgeWidthPx) || 0, 1);
  const screenHeight = Math.max(Number(badgeHeightPx) || 0, 1);
  return {
    anchorX: rect.x,
    anchorY: rect.y,
    inverseScale: chromeInverseScale,
    screenWidth,
    screenHeight,
    worldBounds: {
      x: rect.x - (screenWidth * chromeInverseScale),
      y: rect.y,
      width: screenWidth * chromeInverseScale,
      height: screenHeight * chromeInverseScale,
    },
  };
}

export function prototypeFlowStartingPointBadgeIntersectsViewport(
  geometry,
  viewportWorldRect,
) {
  if (!geometry?.worldBounds) return false;
  if (!viewportWorldRect) return true;
  const badge = normalizedPrototypeFlowBadgeRect(geometry.worldBounds);
  const viewport = normalizedPrototypeFlowBadgeRect(viewportWorldRect);
  if (!badge || !viewport) return false;
  return (
    badge.x < viewport.x + viewport.width
    && badge.x + badge.width > viewport.x
    && badge.y < viewport.y + viewport.height
    && badge.y + badge.height > viewport.y
  );
}

export function prototypeFlowStartingPointBadgeModel(node, {
  nodeRect = null,
  viewportWorldRect = null,
  fallbackName = 'Flow',
  ...eligibility
} = {}) {
  if (!prototypeFlowStartingPointBadgeEligible(node, eligibility)) {
    return null;
  }
  const geometry = prototypeFlowStartingPointBadgeGeometry(nodeRect, eligibility);
  if (
    !geometry
    || !prototypeFlowStartingPointBadgeIntersectsViewport(
      geometry,
      viewportWorldRect,
    )
  ) {
    return null;
  }
  return {
    nodeId: String(node.id),
    name: String(node.prototypeStartingPoint.name || '').trim() || fallbackName,
    geometry,
  };
}

export function componentSetAddVariantAnchorNode(
  selectedNode,
  componentSetOwner,
  { selectedIsVariant = false } = {},
) {
  if (
    selectedIsVariant
    && selectedNode?.id
    && componentSetOwner?.id
    && selectedNode.parentId === componentSetOwner.id
  ) {
    return selectedNode;
  }
  return componentSetOwner || null;
}

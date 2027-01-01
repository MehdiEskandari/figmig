function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

export function activeOptionMenuVerticalPlacement({
  anchorTop,
  activeRowOffset,
  placementHeight,
  contentHeight = placementHeight,
  viewportHeight,
  topInset = 12,
  clipEdgeInset = topInset,
  minimumVisibleHeight = 56,
  clipToViewportHeight = false,
  flipAboveOnViewportOverflow = false,
  flipGap = 4,
}) {
  const naturalTop = anchorTop - activeRowOffset;
  const bottomEdge = viewportHeight - clipEdgeInset;
  const aboveTop = anchorTop - placementHeight - flipGap;
  const canFlipAbove = flipAboveOnViewportOverflow
    && naturalTop + placementHeight > bottomEdge
    && aboveTop >= topInset;

  if (canFlipAbove) {
    return {
      top: aboveTop,
      inlineMaxHeight: null,
      initialScrollTop: null,
      placement: 'above',
    };
  }

  if (!clipToViewportHeight) {
    return {
      top: clamp(
        naturalTop,
        topInset,
        Math.max(topInset, viewportHeight - placementHeight - topInset),
      ),
      inlineMaxHeight: null,
      initialScrollTop: null,
      placement: 'active-option',
    };
  }

  const top = clamp(
    naturalTop,
    topInset,
    Math.max(topInset, viewportHeight - minimumVisibleHeight - clipEdgeInset),
  );
  const availableHeight = Math.max(0, viewportHeight - top - clipEdgeInset);
  const inlineMaxHeight = Math.min(contentHeight, availableHeight);
  const maximumScrollTop = Math.max(0, contentHeight - inlineMaxHeight);
  return {
    top,
    inlineMaxHeight,
    initialScrollTop: clamp(top - naturalTop, 0, maximumScrollTop),
    placement: 'active-option-clipped',
  };
}

export function syncActiveOptionMenuInitialScroll(menu, syncedActiveValues) {
  if (!menu || !syncedActiveValues) {
    return false;
  }
  if (menu.scrollHeight <= menu.clientHeight) {
    syncedActiveValues.delete(menu);
    return false;
  }
  const activeValue = String(menu.dataset?.designActiveValue || '');
  if (syncedActiveValues.get(menu) === activeValue) {
    return false;
  }
  const requestedScrollTop = Number(menu.dataset?.designInitialScrollTop);
  if (!Number.isFinite(requestedScrollTop)) {
    return false;
  }
  menu.scrollTop = clamp(
    requestedScrollTop,
    0,
    Math.max(0, menu.scrollHeight - menu.clientHeight),
  );
  syncedActiveValues.set(menu, activeValue);
  return true;
}

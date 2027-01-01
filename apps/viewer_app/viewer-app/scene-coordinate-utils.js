export function createSceneCoordinateUtils({
  state,
  roundMetric,
  canvasMathHost,
  canvasChromeInsets,
  nodeById,
  displayRectForNode,
  clipRectFromNode,
  CANVAS_VIEWPORT_CULL_PADDING_PX = 0,
  partialRasterCoverageMinCoverage = 0.5,
}) {
  if (!state || !state.viewport) {
    throw new TypeError('createSceneCoordinateUtils requires state with viewport');
  }
  if (typeof roundMetric !== 'function') {
    throw new TypeError('createSceneCoordinateUtils requires roundMetric');
  }
  if (typeof canvasMathHost !== 'function') {
    throw new TypeError('createSceneCoordinateUtils requires canvasMathHost');
  }
  if (typeof canvasChromeInsets !== 'function') {
    throw new TypeError('createSceneCoordinateUtils requires canvasChromeInsets');
  }
  if (!nodeById || typeof nodeById.get !== 'function') {
    throw new TypeError('createSceneCoordinateUtils requires nodeById map');
  }
  if (typeof displayRectForNode !== 'function') {
    throw new TypeError('createSceneCoordinateUtils requires displayRectForNode');
  }
  if (typeof clipRectFromNode !== 'function') {
    throw new TypeError('createSceneCoordinateUtils requires clipRectFromNode');
  }
  if (!Number.isFinite(Number(CANVAS_VIEWPORT_CULL_PADDING_PX))) {
    throw new TypeError('createSceneCoordinateUtils requires numeric CANVAS_VIEWPORT_CULL_PADDING_PX');
  }
  if (!Number.isFinite(Number(partialRasterCoverageMinCoverage))) {
    throw new TypeError('createSceneCoordinateUtils requires numeric partialRasterCoverageMinCoverage');
  }

  function sceneOffsetX(value, bounds) {
    return roundMetric((value || 0) - (bounds?.x || 0));
  }

  function sceneOffsetY(value, bounds) {
    return roundMetric((value || 0) - (bounds?.y || 0));
  }

  function rectInSceneSpace(rect, bounds) {
    if (!rect) {
      return null;
    }
    return {
      ...rect,
      x: sceneOffsetX(rect.x || 0, bounds),
      y: sceneOffsetY(rect.y || 0, bounds),
    };
  }

  function rectInViewportSpace(
    rect,
    bounds,
    scale = state.viewport.scale,
    panX = state.viewport.panX + canvasChromeInsets().left,
    panY = state.viewport.panY + canvasChromeInsets().top,
  ) {
    const insets = canvasChromeInsets();
    const usesActiveViewport = (
      Math.abs((Number(scale) || 0) - state.viewport.scale) < 0.001
      && Math.abs((Number(panX) || 0) - (state.viewport.panX + insets.left)) < 0.001
      && Math.abs((Number(panY) || 0) - (state.viewport.panY + insets.top)) < 0.001
    );
    if (usesActiveViewport) {
      const projectedRect = canvasMathHost()?.worldRectToViewportRect?.(rect, bounds);
      if (projectedRect) {
        return projectedRect;
      }
    }
    const sceneRect = rectInSceneSpace(rect, bounds);
    if (!sceneRect) {
      return null;
    }
    const width = Math.max(Number(sceneRect.width ?? sceneRect.w) || 1, 1);
    const height = Math.max(Number(sceneRect.height ?? sceneRect.h) || 1, 1);
    return {
      x: roundMetric((sceneRect.x || 0) * scale + panX),
      y: roundMetric((sceneRect.y || 0) * scale + panY),
      width: roundMetric(width * scale),
      height: roundMetric(height * scale),
    };
  }

  function rectInViewportSpaceFast(rect, bounds, scale, panX, panY) {
    const sceneRect = rectInSceneSpace(rect, bounds);
    if (!sceneRect) {
      return null;
    }
    const width = Math.max(Number(sceneRect.width ?? sceneRect.w) || 1, 1);
    const height = Math.max(Number(sceneRect.height ?? sceneRect.h) || 1, 1);
    return {
      x: roundMetric((sceneRect.x || 0) * scale + panX),
      y: roundMetric((sceneRect.y || 0) * scale + panY),
      width: roundMetric(width * scale),
      height: roundMetric(height * scale),
    };
  }

  function normalizedRenderRect(rect) {
    if (!rect) {
      return null;
    }
    return {
      x: roundMetric(rect.x || 0),
      y: roundMetric(rect.y || 0),
      w: roundMetric(Math.max(rect.w || rect.width || 1, 1)),
      h: roundMetric(Math.max(rect.h || rect.height || 1, 1)),
    };
  }

  function normalizedInteractionRect(rect) {
    if (!rect) {
      return null;
    }
    return {
      x: roundMetric(rect.x || 0),
      y: roundMetric(rect.y || 0),
      w: roundMetric(Math.max(rect.w || rect.width || 0.01, 0.01)),
      h: roundMetric(Math.max(rect.h || rect.height || 0.01, 0.01)),
    };
  }

  function rulerOriginRectForSelectedNodeIds(selectedNodeIds = [], pageId = '') {
    const selectedNodes = Array.from(new Set(Array.isArray(selectedNodeIds) ? selectedNodeIds : []))
      .map((nodeId) => nodeById.get(nodeId))
      .filter((node) => node && (!pageId || node.pageId === pageId));
    if (!selectedNodes.length) {
      return null;
    }
    const parentIds = new Set(selectedNodes.map((node) => node.parentId || ''));
    if (parentIds.size !== 1) {
      return null;
    }
    const [parentId] = parentIds;
    if (!parentId || parentId === pageId) {
      return null;
    }
    const parentNode = nodeById.get(parentId);
    if (!parentNode || (pageId && parentNode.pageId !== pageId)) {
      return null;
    }
    return normalizedInteractionRect(
      clipRectFromNode(parentNode) || displayRectForNode(parentNode),
    );
  }

  function rulerCoordinateOrigin(scopeRect, bounds) {
    const pageOriginX = Number(bounds?.x) || 0;
    const pageOriginY = Number(bounds?.y) || 0;
    return {
      x: roundMetric(scopeRect
        ? (Number(scopeRect.x) || 0) - pageOriginX
        : -pageOriginX),
      y: roundMetric(scopeRect
        ? (Number(scopeRect.y) || 0) - pageOriginY
        : -pageOriginY),
    };
  }

  function rulerSelectionCoordinateEdges(selectionRect, scopeRect = null) {
    const selection = normalizedInteractionRect(selectionRect);
    if (!selection) {
      return null;
    }
    const scopeOriginX = Number(scopeRect?.x) || 0;
    const scopeOriginY = Number(scopeRect?.y) || 0;
    return {
      left: roundMetric(selection.x - scopeOriginX),
      right: roundMetric(selection.x + selection.w - scopeOriginX),
      top: roundMetric(selection.y - scopeOriginY),
      bottom: roundMetric(selection.y + selection.h - scopeOriginY),
    };
  }

  function rulerMajorStepForScale(scale) {
    const safeScale = Math.max(Number(scale) || 0.001, 0.001);
    const targetWorldStep = 50 / safeScale;
    // Figma advances 100 -> 250 rather than inserting a 200-unit major
    // interval. At the audited 39% fit this keeps labels at 0, 250, 500...
    // while retaining 50-unit labels at 100%.
    const stepBases = [1, 2.5, 5];
    for (let exponent = 0; exponent <= 6; exponent += 1) {
      const magnitude = 10 ** exponent;
      for (const base of stepBases) {
        const candidate = base * magnitude;
        if (candidate >= targetWorldStep) {
          return candidate;
        }
      }
    }
    return 1000000;
  }

  function rulerMinorStepForScale(scale, majorStep) {
    const safeScale = Math.max(Number(scale) || 0.001, 0.001);
    const safeMajorStep = Math.max(Number(majorStep) || 1, 1);
    for (const divisor of [10, 5, 2]) {
      const candidate = safeMajorStep / divisor;
      if (candidate >= 1 && (candidate * safeScale) >= 8) {
        return candidate;
      }
    }
    return safeMajorStep;
  }

  function buildCanvasInteractionNodes(sceneNodes = []) {
    return (sceneNodes || [])
      .map((entry, index) => {
        const sourceNode = entry?.sourceNode || (entry?.sourceId ? nodeById.get(entry.sourceId) : null);
        const sourceId = entry?.interactionSourceId
          || sourceNode?.layerSelectionTargetId
          || sourceNode?.originInstanceId
          || sourceNode?.id
          || entry?.sourceId
          || '';
        const worldRect = normalizedInteractionRect(
          entry?.visibleWorldBounds ||
          entry?.worldBounds ||
          displayRectForNode(sourceNode)
        );
        if (!sourceId || !worldRect) {
          return null;
        }
        return {
          sourceId,
          rect: worldRect,
          sourceIndex: index,
          sortOrder: Number.isFinite(entry?.sortOrder) ? Math.round(entry.sortOrder) : index,
        };
      })
      .filter(Boolean);
  }

  function queryRectsIntersect(leftRect, rightRect) {
    const left = normalizedInteractionRect(leftRect);
    const right = normalizedInteractionRect(rightRect);
    if (!left || !right) {
      return false;
    }
    return (
      left.x < right.x + right.w &&
      left.x + left.w > right.x &&
      left.y < right.y + right.h &&
      left.y + left.h > right.y
    );
  }

  function queryRectOverlapArea(leftRect, rightRect) {
    const left = normalizedInteractionRect(leftRect);
    const right = normalizedInteractionRect(rightRect);
    if (!left || !right) {
      return 0;
    }
    return Math.max(Math.min(left.x + left.w, right.x + right.w) - Math.max(left.x, right.x), 0)
      * Math.max(Math.min(left.y + left.h, right.y + right.h) - Math.max(left.y, right.y), 0);
  }

  function queryRectCoveredByAnyRect(targetRect, coveringRects = [], minCoverage = partialRasterCoverageMinCoverage) {
    const target = normalizedInteractionRect(targetRect);
    if (!target || !Array.isArray(coveringRects) || !coveringRects.length) {
      return false;
    }
    const targetArea = Math.max(target.w * target.h, 0.0001);
    let coveredArea = 0;
    for (const coveringRect of coveringRects) {
      const overlapArea = queryRectOverlapArea(target, coveringRect);
      if (overlapArea <= 0) {
        continue;
      }
      coveredArea += overlapArea;
      if (coveredArea / targetArea >= minCoverage) {
        return true;
      }
    }
    return false;
  }

  function queryRectIntersectsAnyRect(targetRect, obstacleRects = []) {
    const target = normalizedInteractionRect(targetRect);
    if (!target || !Array.isArray(obstacleRects) || !obstacleRects.length) {
      return false;
    }
    return obstacleRects.some((obstacleRect) => queryRectsIntersect(target, obstacleRect));
  }

  function selectionVisibleWorldBounds(entries = [], sceneNodes = [], options = {}) {
    const sceneNodeBelongsToEntry = typeof options.sceneNodeBelongsToEntry === 'function'
      ? options.sceneNodeBelongsToEntry
      : () => false;
    const rects = [];
    for (const entry of entries || []) {
      const entryRect = normalizedInteractionRect(entry?.worldRect);
      if (entryRect) {
        rects.push(entryRect);
      }
      if (!entry || entry?.record?.clipsContent === true) {
        continue;
      }
      for (const sceneNode of sceneNodes || []) {
        if (!sceneNodeBelongsToEntry(sceneNode, entry)) {
          continue;
        }
        const sceneRect = normalizedInteractionRect(
          sceneNode?.visibleWorldBounds || sceneNode?.worldBounds,
        );
        if (sceneRect) {
          rects.push(sceneRect);
        }
      }
    }
    if (!rects.length) {
      return null;
    }
    const left = Math.min(...rects.map((rect) => rect.x));
    const top = Math.min(...rects.map((rect) => rect.y));
    const right = Math.max(...rects.map((rect) => rect.x + rect.w));
    const bottom = Math.max(...rects.map((rect) => rect.y + rect.h));
    return {
      x: roundMetric(left),
      y: roundMetric(top),
      width: roundMetric(Math.max(right - left, 0.01)),
      height: roundMetric(Math.max(bottom - top, 0.01)),
    };
  }

  function collectAtomicCanvasPaintPromotions(entries = [], options = {}) {
    const candidateForEntry = options.candidateForEntry;
    const rectForEntry = options.rectForEntry;
    const rasterOwnedForEntry = typeof options.rasterOwnedForEntry === 'function'
      ? options.rasterOwnedForEntry
      : () => true;
    const coarseRectForEntry = typeof options.coarseRectForEntry === 'function'
      ? options.coarseRectForEntry
      : null;
    const auditTimings = options.auditTimings && typeof options.auditTimings === 'object'
      ? options.auditTimings
      : null;
    if (typeof candidateForEntry !== 'function' || typeof rectForEntry !== 'function') {
      throw new TypeError('collectAtomicCanvasPaintPromotions requires candidateForEntry and rectForEntry');
    }
    // Candidates are normally sparse (for example, a handful of backdrop
    // video/image paints among thousands of scene nodes). Discover them first,
    // then sweep the paint list once while tracking only those candidate rects.
    // This preserves the original atomic ownership rule without retaining and
    // rescanning every later raster rect for every candidate.
    const candidates = [];
    const candidateByIndex = new Map();
    const candidateDiscoveryStartedAt = auditTimings ? performance.now() : 0;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const candidate = candidateForEntry(entry, index);
      if (!candidate) {
        continue;
      }
      const rect = normalizedInteractionRect(rectForEntry(entry, index));
      if (!rect) {
        continue;
      }
      const info = {
        index,
        candidate,
        rect,
        blocked: false,
      };
      candidates.push(info);
      candidateByIndex.set(index, info);
    }
    if (auditTimings) {
      auditTimings.candidateDiscovery = performance.now() - candidateDiscoveryStartedAt;
      auditTimings.candidateCount = candidates.length;
      auditTimings.rasterOwnerCheckCount = 0;
      auditTimings.coarseRectCount = 0;
      auditTimings.rasterRectCount = 0;
      auditTimings.intersectionCheckCount = 0;
    }
    if (!candidates.length) {
      if (auditTimings) {
        auditTimings.sweep = 0;
      }
      return [];
    }
    const promoted = [];
    const sweepStartedAt = auditTimings ? performance.now() : 0;
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      const candidateInfo = candidateByIndex.get(index) || null;
      if (candidateInfo && !candidateInfo.blocked) {
        promoted.push(candidateInfo.candidate);
        continue;
      }
      let hasEarlierUnblockedCandidate = false;
      for (const info of candidates) {
        if (info.index < index && !info.blocked) {
          hasEarlierUnblockedCandidate = true;
          break;
        }
      }
      if (!hasEarlierUnblockedCandidate) {
        continue;
      }
      const coarseRect = candidateInfo?.rect || normalizedInteractionRect(
        coarseRectForEntry
          ? coarseRectForEntry(entry, index)
          : rectForEntry(entry, index),
      );
      if (!coarseRect) {
        continue;
      }
      if (auditTimings) {
        auditTimings.coarseRectCount += 1;
      }
      let coarseIntersectsCandidate = false;
      for (const info of candidates) {
        if (info.index >= index || info.blocked) {
          continue;
        }
        if (
          coarseRect.x < info.rect.x + info.rect.w &&
          coarseRect.x + coarseRect.w > info.rect.x &&
          coarseRect.y < info.rect.y + info.rect.h &&
          coarseRect.y + coarseRect.h > info.rect.y
        ) {
          coarseIntersectsCandidate = true;
          break;
        }
      }
      if (!coarseIntersectsCandidate) {
        continue;
      }
      if (auditTimings) {
        auditTimings.rasterOwnerCheckCount += 1;
      }
      if (rasterOwnedForEntry(entry, index) === false) {
        continue;
      }
      const rect = candidateInfo?.rect || (
        coarseRectForEntry
          ? normalizedInteractionRect(rectForEntry(entry, index))
          : coarseRect
      );
      if (!rect) {
        continue;
      }
      if (auditTimings) {
        auditTimings.rasterRectCount += 1;
      }
      for (const info of candidates) {
        if (info.index >= index || info.blocked) {
          continue;
        }
        if (
          rect.x < info.rect.x + info.rect.w &&
          rect.x + rect.w > info.rect.x &&
          rect.y < info.rect.y + info.rect.h &&
          rect.y + rect.h > info.rect.y
        ) {
          info.blocked = true;
        }
        if (auditTimings) {
          auditTimings.intersectionCheckCount += 1;
        }
      }
    }
    if (auditTimings) {
      auditTimings.sweep = performance.now() - sweepStartedAt;
    }
    return promoted.reverse();
  }

  function visibleCanvasQueryIndices(queryNodes = [], viewportWorldBounds = null, minWidth = 0, minHeight = 0, limit = Number.POSITIVE_INFINITY) {
    const maxResults = Number.isFinite(limit)
      ? Math.max(Math.round(Number(limit) || 0), 0)
      : Number.POSITIVE_INFINITY;
    if (maxResults === 0) {
      return [];
    }
    return (queryNodes || [])
      .map((entry, index) => ({ entry, index, rect: normalizedInteractionRect(entry?.rect) }))
      .filter(({ rect }) => (
        !!rect &&
        rect.w >= Math.max(Number(minWidth) || 0, 0) &&
        rect.h >= Math.max(Number(minHeight) || 0, 0) &&
        (!viewportWorldBounds || queryRectsIntersect(rect, viewportWorldBounds))
      ))
      .sort((left, right) => {
        const leftOrder = Number.isFinite(left.entry?.sortOrder) ? Math.round(left.entry.sortOrder) : left.index;
        const rightOrder = Number.isFinite(right.entry?.sortOrder) ? Math.round(right.entry.sortOrder) : right.index;
        return (leftOrder - rightOrder) || (left.index - right.index);
      })
      .slice(0, Number.isFinite(maxResults) ? maxResults : undefined)
      .map(({ index }) => index);
  }

  function sourceEntriesForVisibleCanvasQueryIndices(sourceEntries = [], queryNodes = [], visibleIndices = []) {
    return (visibleIndices || [])
      .map((queryIndex) => {
        const sourceIndex = Number(queryNodes?.[queryIndex]?.sourceIndex);
        return Number.isInteger(sourceIndex) ? sourceEntries[sourceIndex] || null : null;
      })
      .filter(Boolean);
  }

  function fitBoundsInSceneSpace(rect, bounds) {
    if (!rect) {
      return null;
    }
    return {
      x: sceneOffsetX(rect.x || 0, bounds),
      y: sceneOffsetY(rect.y || 0, bounds),
      w: Math.max(rect.w || rect.width || 1, 1),
      h: Math.max(rect.h || rect.height || 1, 1),
    };
  }

  function worldViewportRect(bounds, viewportRect, paddingPx = CANVAS_VIEWPORT_CULL_PADDING_PX) {
    const insets = canvasChromeInsets();
    const host = canvasMathHost(viewportRect, true);
    const projectedRect = host?.worldViewportRect?.(bounds, insets, paddingPx);
    if (projectedRect) {
      return projectedRect;
    }
    const scale = Math.max(state.viewport.scale, 0.001);
    const usableWidth = Math.max((viewportRect?.width || 0) - insets.left - insets.right, 1);
    const usableHeight = Math.max((viewportRect?.height || 0) - insets.top - insets.bottom, 1);
    const paddingWorld = paddingPx / scale;
    return {
      x: roundMetric((bounds?.x || 0) + (-state.viewport.panX / scale) - paddingWorld),
      y: roundMetric((bounds?.y || 0) + (-state.viewport.panY / scale) - paddingWorld),
      width: roundMetric(Math.max(usableWidth / scale + paddingWorld * 2, 1)),
      height: roundMetric(Math.max(usableHeight / scale + paddingWorld * 2, 1)),
    };
  }

  return {
    sceneOffsetX,
    sceneOffsetY,
    rectInSceneSpace,
    rectInViewportSpace,
    rectInViewportSpaceFast,
    normalizedRenderRect,
    normalizedInteractionRect,
    rulerOriginRectForSelectedNodeIds,
    rulerCoordinateOrigin,
    rulerSelectionCoordinateEdges,
    rulerMajorStepForScale,
    rulerMinorStepForScale,
    buildCanvasInteractionNodes,
    queryRectsIntersect,
    queryRectOverlapArea,
    queryRectCoveredByAnyRect,
    queryRectIntersectsAnyRect,
    selectionVisibleWorldBounds,
    collectAtomicCanvasPaintPromotions,
    visibleCanvasQueryIndices,
    sourceEntriesForVisibleCanvasQueryIndices,
    fitBoundsInSceneSpace,
    worldViewportRect,
  };
}

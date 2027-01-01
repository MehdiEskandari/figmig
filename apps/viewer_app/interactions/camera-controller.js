/**
 * Camera Controller
 *
 * Controls viewport camera operations: pan, zoom, fit, and coordinate conversion.
 * Extracted from viewer-app.js - Phase 5
 *
 * Manages:
 * - Camera zoom (zoomAt, setZoomScale, setZoomPercent)
 * - Camera fit operations (fitViewport, fitTarget, centerNodeInViewport)
 * - Viewport panning (startViewportPan)
 * - Coordinate conversion (scenePointFromClient, rectInViewportSpace, etc.)
 * - Camera state helpers (currentZoomPercent, sceneStageCenter, etc.)
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create camera controller with bound context
 * @param {Object} context - Viewer context
 * @returns {Object} Public API
 */
export function createCameraController(context) {
  const {
    state,
    nodes,
    nodeById,
    pageById,
    data,
    engineHost,
    canvasElements: el,
    // Helper functions from viewer context
    pageBounds,
    currentPage,
    displayRectForNode,
    canvasMathHost,
    updateSceneTransform,
    renderCanvas,
    pageNodeIds,
  } = context;

  // Constants for camera operations
  const INTERACTIVE_SCENE_REFRESH_DELAY_MS = 150;
  const INTERACTION_EDGE_AUTOPAN_FRAME_MS = 16;

  // Cached scene stage rect for performance
  let cachedSceneStageRect = null;

  /**
   * Get canvas chrome insets (rulers, UI overlays)
   */
  function canvasChromeInsets() {
    if (state.prototypePlaybackActive) {
      return { left: 0, top: 0, right: 0, bottom: 0 };
    }
    const left = state.showRulers ? CONST.RULER_SIZE : 0;
    const top = state.showRulers ? CONST.RULER_SIZE : 0;
    return { left, top, right: 0, bottom: 0 };
  }

  /**
   * Get cached scene stage bounding rect
   * @param {number} maxAgeMs - Maximum cache age in milliseconds
   */
  function sceneStageRectCached(maxAgeMs = 120) {
    const now = performance.now();
    if (
      cachedSceneStageRect &&
      now - cachedSceneStageRect.time <= maxAgeMs &&
      cachedSceneStageRect.width > 0 &&
      cachedSceneStageRect.height > 0
    ) {
      return cachedSceneStageRect;
    }
    const rect = el.sceneStage.getBoundingClientRect();
    cachedSceneStageRect = {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      time: now,
    };
    return cachedSceneStageRect;
  }

  /**
   * Get center point of scene stage in client coordinates
   */
  function sceneStageCenter() {
    const rect = sceneStageRectCached(80);
    const insets = canvasChromeInsets();
    return {
      x: rect.left + insets.left + (Math.max(rect.width - insets.left - insets.right, 1) / 2),
      y: rect.top + insets.top + (Math.max(rect.height - insets.top - insets.bottom, 1) / 2),
    };
  }

  /**
   * Convert client point to scene world coordinates
   */
  function scenePointFromClient(clientX, clientY) {
    const rect = sceneStageRectCached(80);
    const insets = canvasChromeInsets();
    const stageX = clientX - rect.left - insets.left;
    const stageY = clientY - rect.top - insets.top;
    const worldX = (stageX - state.viewport.panX) / state.viewport.scale;
    const worldY = (stageY - state.viewport.panY) / state.viewport.scale;
    return { clientX, clientY, stageX, stageY, worldX, worldY };
  }

  /**
   * Convert world point to client coordinates
   */
  function clientPointFromWorld(worldX, worldY) {
    const rect = sceneStageRectCached(80);
    const insets = canvasChromeInsets();
    const stageX = worldX * state.viewport.scale + state.viewport.panX;
    const stageY = worldY * state.viewport.scale + state.viewport.panY;
    const clientX = stageX + rect.left + insets.left;
    const clientY = stageY + rect.top + insets.top;
    return { worldX, worldY, stageX, stageY, clientX, clientY };
  }

  /**
   * Convert rect from world to viewport space
   */
  function rectInViewportSpace(worldRect, sceneBounds, scale, panX, panY) {
    if (!worldRect) {
      return null;
    }
    const offsetX = (sceneBounds?.x || 0);
    const offsetY = (sceneBounds?.y || 0);
    return {
      x: ((worldRect.x || 0) - offsetX) * scale + panX,
      y: ((worldRect.y || 0) - offsetY) * scale + panY,
      width: (worldRect.width || 0) * scale,
      height: (worldRect.height || 0) * scale,
      w: (worldRect.w || worldRect.width || 0) * scale,
      h: (worldRect.h || worldRect.height || 0) * scale,
    };
  }

  /**
   * Convert rect from viewport to scene space
   */
  function rectInSceneSpace(worldRect, sceneBounds) {
    if (!worldRect) {
      return null;
    }
    const offsetX = (sceneBounds?.x || 0);
    const offsetY = (sceneBounds?.y || 0);
    return {
      x: (worldRect.x || 0) - offsetX,
      y: (worldRect.y || 0) - offsetY,
      width: worldRect.width || 0,
      height: worldRect.height || 0,
    };
  }

  /**
   * Get current zoom percentage
   */
  function currentZoomPercent() {
    return Math.round(Math.max(state.viewport.scale, 0.001) * 100);
  }

  /**
   * Get min/max zoom scale bounds
   */
  function zoomScaleBounds(fitScale) {
    return {
      minScale: CONST.CANVAS_ZOOM_MIN_SCALE,
      maxScale: CONST.CANVAS_ZOOM_MAX_SCALE,
    };
  }

  /**
   * Set zoom scale at specific point
   */
  function setZoomScale(nextScale, clientX, clientY, options = {}) {
    const useLocalInteractiveZoomMath = options.deferSceneRefresh === true || options.interactiveZoom === true;
    const rect = useLocalInteractiveZoomMath
      ? sceneStageRectCached(180)
      : sceneStageRectCached(0);
    const insets = canvasChromeInsets();
    const previousPanX = state.viewport.panX;
    const previousPanY = state.viewport.panY;
    const mathHost = useLocalInteractiveZoomMath ? null : canvasMathHost(rect);
    const projectedZoom = mathHost?.zoomCameraAboutViewportPoint?.(
      nextScale,
      clientX - rect.left,
      clientY - rect.top,
      state.viewport.fitScale,
      insets,
    );
    if (projectedZoom) {
      state.viewport.scale = projectedZoom.scale;
      state.viewport.panX = projectedZoom.panX;
      state.viewport.panY = projectedZoom.panY;
    } else {
      const { minScale, maxScale } = zoomScaleBounds(state.viewport.fitScale);
      const clampedScale = Math.min(Math.max(nextScale, minScale), maxScale);
      const stageX = clientX - rect.left - insets.left;
      const stageY = clientY - rect.top - insets.top;
      const worldX = (stageX - state.viewport.panX) / state.viewport.scale;
      const worldY = (stageY - state.viewport.panY) / state.viewport.scale;
      state.viewport.scale = clampedScale;
      state.viewport.panX = stageX - worldX * clampedScale;
      state.viewport.panY = stageY - worldY * clampedScale;
    }
    updateSceneTransform({
      ...options,
      predictivePanDx: Number(options.predictivePanDx) || (previousPanX - state.viewport.panX),
      predictivePanDy: Number(options.predictivePanDy) || (previousPanY - state.viewport.panY),
    });
    if (
      options.deferSceneRefresh !== true &&
      options.refreshScene !== false &&
      !(context.useDocumentTiles && options.interactiveZoom === true)
    ) {
      renderCanvas(false, context.useDocumentTiles ? {
        deferMissingTileMarkup: true,
        backfillDelayMs: Number(options.sceneRefreshDelayMs) || INTERACTIVE_SCENE_REFRESH_DELAY_MS,
        preserveSceneDocumentRaster: true,
        preservePendingSceneDocumentRaster: true,
        skipInspector: true,
        tileSnapshotFresh: true,
      } : {});
    }
  }

  /**
   * Zoom at specific client point by factor
   */
  function zoomAt(clientX, clientY, factor, options = {}) {
    const zoomFactor = Number(factor) || 1;
    const deferTileZoom = context.useDocumentTiles && options.deferSceneRefresh !== false && options.refreshScene !== false;
    const refreshOptions = zoomFactor < 1
      ? {
        ...options,
        forceDocumentRefresh: true,
        sceneRefreshDelayMs: Math.min(Number(options.sceneRefreshDelayMs) || 90, 90),
      }
      : options;
    setZoomScale(state.viewport.scale * zoomFactor, clientX, clientY, {
      ...refreshOptions,
      deferSceneRefresh: deferTileZoom ? true : refreshOptions.deferSceneRefresh,
      sceneRefreshDelayMs: deferTileZoom
        ? Number(refreshOptions.sceneRefreshDelayMs) || 180
        : refreshOptions.sceneRefreshDelayMs,
      interactiveZoom: options.interactiveZoom !== false,
    });
  }

  /**
   * Set zoom to specific percentage
   */
  function setZoomPercent(percent, clientX, clientY) {
    if (!Number.isFinite(percent)) {
      return false;
    }
    const nextPercent = Math.min(Math.max(percent, CONST.CANVAS_ZOOM_MIN_PERCENT), CONST.CANVAS_ZOOM_MAX_PERCENT);
    setZoomScale(nextPercent / 100, clientX, clientY);
    return true;
  }

  /**
   * Center camera on specific node
   */
  function centerNodeInViewport(node) {
    if (!node) {
      return;
    }
    const page = currentPage();
    const sceneBounds = page ? pageBounds(page) : { x: 0, y: 0 };
    const visibleRect = rectInSceneSpace(displayRectForNode(node), sceneBounds);
    if (!visibleRect) {
      return;
    }
    const insets = canvasChromeInsets();
    const rect = el.sceneStage.getBoundingClientRect();
    const projectedCenter = canvasMathHost(rect, true)?.centerCameraOnSceneRect?.(visibleRect, insets);
    if (projectedCenter) {
      state.viewport.panX = projectedCenter.panX;
      state.viewport.panY = projectedCenter.panY;
    } else {
      const usableWidth = Math.max(rect.width - insets.left - insets.right, 1);
      const usableHeight = Math.max(rect.height - insets.top - insets.bottom, 1);
      const centerX = (visibleRect.x || 0) + Math.max(visibleRect.width || 1, 1) / 2;
      const centerY = (visibleRect.y || 0) + Math.max(visibleRect.height || 1, 1) / 2;
      state.viewport.panX = usableWidth / 2 - centerX * state.viewport.scale;
      state.viewport.panY = usableHeight / 2 - centerY * state.viewport.scale;
    }
    updateSceneTransform();
    renderCanvas();
  }

  /**
   * Fit scene rect in viewport
   */
  function fitSceneRectInViewport(sceneRect) {
    if (!sceneRect || !sceneRect.width || !sceneRect.height) {
      return;
    }
    const rect = el.sceneStage.getBoundingClientRect();
    const insets = canvasChromeInsets();
    const paddingX = 20;
    const toolbarHeight = el.quickToolbar ? el.quickToolbar.offsetHeight : 0;
    const paddingTop = 48;
    const paddingBottom = 20 + toolbarHeight;
    const projectedFit = canvasMathHost(rect, true)?.fitCameraToSceneBounds?.(
      sceneRect,
      insets,
      paddingX,
      paddingTop,
      paddingBottom,
    );
    const usableWidth = Math.max(rect.width - insets.left - insets.right, 1);
    const usableHeight = Math.max(rect.height - insets.top - insets.bottom, 1);
    const fitScale = projectedFit?.fitScale ?? Math.max(
      Math.min(
        (usableWidth - paddingX * 2) / sceneRect.width,
        (usableHeight - paddingTop - paddingBottom) / sceneRect.height,
      ),
      CONST.CANVAS_ZOOM_MIN_SCALE,
    );
    state.viewport.scale = fitScale;
    state.viewport.panX = ((usableWidth - sceneRect.width * fitScale) / 2 - (sceneRect.x || 0) * fitScale);
    state.viewport.panY = (paddingTop - (sceneRect.y || 0) * fitScale);
    updateSceneTransform();
    renderCanvas();
  }

  /**
   * Get fit target for page
   */
  function fitTarget(page, pageBoundsValue) {
    // Simplified version - full implementation would need more context
    // This is a placeholder for the complex logic
    return {
      key: `page:${page.id}`,
      bounds: pageBoundsValue || { x: 0, y: 0, w: 800, h: 600 },
    };
  }

  /**
   * Fit viewport to current page
   */
  function fitViewport(force = false) {
    const page = currentPage();
    if (!page) {
      return;
    }
    const pageBoundsValue = pageBounds(page);
    const target = fitTarget(page, pageBoundsValue);
    const bounds = target.bounds;
    const stageRect = el.sceneStage.getBoundingClientRect();
    const insets = canvasChromeInsets();
    const paddingX = 20;
    const toolbarHeight = el.quickToolbar ? el.quickToolbar.offsetHeight : 0;
    const paddingTop = 48;
    const paddingBottom = 20 + toolbarHeight;
    const projectedFit = canvasMathHost(stageRect, true)?.fitCameraToSceneBounds?.(
      bounds,
      insets,
      paddingX,
      paddingTop,
      paddingBottom,
    );
    const usableWidth = Math.max(stageRect.width - insets.left - insets.right, 1);
    const fitScale = projectedFit?.fitScale ?? Math.max(
      Math.min(
        (usableWidth - paddingX * 2) / bounds.w,
        (Math.max(stageRect.height - insets.top - insets.bottom, 1) - paddingTop - paddingBottom) / bounds.h,
      ),
      CONST.CANVAS_ZOOM_MIN_SCALE,
    );
    const hasViewportCamera = Number.isFinite(state.viewport.scale)
      && state.viewport.scale > 0
      && Number.isFinite(state.viewport.panX)
      && Number.isFinite(state.viewport.panY);
    const shouldReset = force || state.viewport.pageId !== page.id || !hasViewportCamera;
    state.viewport.fitScale = fitScale;
    state.viewport.pageId = page.id;
    state.viewport.fitTargetKey = target.key;
    if (shouldReset) {
      state.viewport.scale = fitScale;
      state.viewport.panX = ((usableWidth - bounds.w * fitScale) / 2 - (bounds.x || 0) * fitScale);
      state.viewport.panY = (paddingTop - (bounds.y || 0) * fitScale);
    }
  }

  /**
   * Start viewport pan drag
   */
  function startViewportPan(event) {
    state.dragging = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      panX: state.viewport.panX,
      panY: state.viewport.panY,
    };
    el.viewport.classList.add('is-dragging');
    el.viewport.setPointerCapture(event.pointerId);
  }

  /**
   * Check if event can pan viewport
   */
  function canPanViewportWithEvent(event) {
    return !!(
      state.spacePanActive ||
      (state.activeTool === 'move' && state.activeMoveTool === 'hand') ||
      event.button === 1
    );
  }

  // Public API
  return {
    // Coordinate conversion
    scenePointFromClient,
    clientPointFromWorld,
    rectInViewportSpace,
    rectInSceneSpace,

    // Zoom operations
    zoomAt,
    setZoomScale,
    setZoomPercent,
    currentZoomPercent,
    zoomScaleBounds,

    // Fit operations
    fitViewport,
    fitSceneRectInViewport,
    centerNodeInViewport,

    // Pan operations
    startViewportPan,
    canPanViewportWithEvent,

    // Helpers
    sceneStageCenter,
    sceneStageRectCached,
    canvasChromeInsets,
  };
}

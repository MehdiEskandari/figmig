/**
 * Render Host Manager
 *
 * Handles WebGL render host integration and snapshot coordination.
 * Extracted from viewer-app.js - Phase 3
 *
 * Dependencies: Requires context with state, engineHost, canvasElements
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create render host manager with bound context
 */
export function createRenderHostManager(context) {
  const {
    state,
    engineHost,
    canvasElements,
    data
  } = context;

  // Note: These functions maintain their original closure-based implementation
  // They reference state and other context variables directly

    function renderHostConfig(kind) {
      if (kind === 'overlay') {
        return {
          layerEl: el.sceneGpuOverlayLayer,
          canvasEl: el.sceneGpuOverlayCanvas,
          clearColor: [0, 0, 0, 0],
        };
      }
      return {
        layerEl: el.sceneGpuLayer,
        canvasEl: el.sceneGpuCanvas,
        clearColor: null,
      };
    }

    function ensureRenderHost(kind = 'base') {
      const existingHost = renderHosts[kind];
      const config = renderHostConfig(kind);
      if (existingHost || !window.FigmaViewerEngineHost?.createHost || !config.layerEl || !config.canvasEl) {
        return existingHost;
      }
      try {
        const host = window.FigmaViewerEngineHost.createHost({
          layerEl: config.layerEl,
          canvasEl: config.canvasEl,
          viewportEl: el.viewport,
          clearColor: config.clearColor,
        });
        host.onInvalidate = () => {
          const nextGeometryHostVersion = String(canvasGeometryHost('base')?.apiVersion?.() || 0);
          if (nextGeometryHostVersion && nextGeometryHostVersion !== sceneDocumentGeometryHostVersion) {
            sceneDocumentGeometryHostVersion = nextGeometryHostVersion;
            sceneDocumentVectorTriangleCache.clear();
            sceneDocumentWorldVectorTriangleCache.clear();
            clearSceneDocumentVectorCommandCaches();
          }
          clearSceneDocumentPartialGpuCache();
          scheduleCanvasRender({
            forceFull: true,
            preserveSceneDocumentRaster: true,
            preservePendingSceneDocumentRaster: true,
            deferMissingTileMarkup: true,
            backfillDelayMs: 120,
            skipInspector: true,
            skipSupplementalImages: true,
          });
        };
        renderHosts[kind] = host;
        if (host?.isReady?.()) {
          config.layerEl.hidden = false;
          const stageRect = el.sceneStage?.getBoundingClientRect?.();
          host.warmup?.(
            stageRect?.width || config.canvasEl.clientWidth || 64,
            stageRect?.height || config.canvasEl.clientHeight || 64,
            window.devicePixelRatio || 1,
          );
          host.loadDocument?.(data, viewerContext);
        } else {
          config.layerEl.hidden = true;
        }
      } catch (error) {
        console.warn(`Figmig viewer ${kind} engine host failed to initialize.`, error);
        renderHosts[kind] = null;
        config.layerEl.hidden = true;
      }
      updateGpuBackedState();
      return renderHosts[kind];
    }

    function renderHostHash(value) {
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      let hash = 2166136261;
      for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
      }
      return (hash >>> 0).toString(36);
    }

    function renderHostRectSignature(rect) {
      if (!rect) {
        return '';
      }
      return [
        roundMetric(rect.x || 0),
        roundMetric(rect.y || 0),
        roundMetric(rect.w ?? rect.width ?? 0),
        roundMetric(rect.h ?? rect.height ?? 0),
      ].join(',');
    }

    function renderHostEntrySignature(entry) {
      if (!entry) {
        return '';
      }
      if (entry.cacheVersion || entry.sourceVersion) {
        return entry.cacheVersion || entry.sourceVersion;
      }
      return [
        entry.kind || entry.type || '',
        entry.nodeId || entry.sourceNodeId || entry.imageRef || entry.imageId || entry.textureId || '',
        Number.isFinite(entry.drawOrder) ? Math.round(entry.drawOrder) : '',
        roundMetric(entry.x ?? entry.worldRect?.x ?? 0),
        roundMetric(entry.y ?? entry.worldRect?.y ?? 0),
        roundMetric(entry.w ?? entry.width ?? entry.worldRect?.width ?? 0),
        roundMetric(entry.h ?? entry.height ?? entry.worldRect?.height ?? 0),
        roundMetric(entry.x0 ?? 0),
        roundMetric(entry.y0 ?? 0),
        roundMetric(entry.x1 ?? 0),
        roundMetric(entry.y1 ?? 0),
        roundMetric(entry.x2 ?? 0),
        roundMetric(entry.y2 ?? 0),
        entry.color || entry.fillColor || '',
        entry.imageKey || entry.source?.revision || '',
      ].join(',');
    }

    function renderHostArraySignature(entries) {
      if (!entries?.length) {
        return '0';
      }
      if (entries.directSignature) {
        return `${entries.length}:${entries.directSignature}`;
      }
      let sample = '';
      const sampleCount = Math.min(entries.length, 24);
      for (let index = 0; index < sampleCount; index += 1) {
        sample += `${renderHostEntrySignature(entries[index])};`;
      }
      if (entries.length > sampleCount) {
        sample += `...${renderHostEntrySignature(entries[entries.length - 1])}`;
      }
      return `${entries.length}:${renderHostHash(sample)}`;
    }

    function renderHostSnapshotSignature(kind, snapshot, parts = {}) {

    function buildRenderHostSnapshots(snapshot) {
      if (!snapshot) {
        return { base: null, overlay: null };
      }
      const directCommandForVectorTriangle = (entry) => ({
        kind: 'fillTriangle',
        x0: entry.x0,
        y0: entry.y0,
        x1: entry.x1,
        y1: entry.y1,
        x2: entry.x2,
        y2: entry.y2,
        drawOrder: entry.drawOrder,
        sourceNodeId: entry.sourceNodeId || '',
        sourceVersion: entry.sourceVersion || '',
        cacheVersion: entry.cacheVersion || '',
        color: entry.fillColor,
        color0: entry.fillColor0 || entry.fillColor,
        color1: entry.fillColor1 || entry.fillColor,
        color2: entry.fillColor2 || entry.fillColor,
        blendMode: entry.blendMode || '',
        clipRect: entry.clipRect || null,
      });
      const chromePaintedRects = (snapshot.paintedRects || []).filter((entry) => entry?.canvasLayer === 'chrome');
      const documentOverlayPaintedRects = (snapshot.paintedRects || []).filter((entry) => entry?.canvasLayer === 'document-overlay');
      const chromeTextGlyphs = (snapshot.textGlyphs || []).filter((entry) => entry?.canvasLayer === 'chrome');
      const documentOverlayTextGlyphs = (snapshot.textGlyphs || []).filter((entry) => entry?.canvasLayer === 'document-overlay');
      const chromeTextQuads = (snapshot.textQuads || []).filter((entry) => entry?.canvasLayer === 'chrome');
      const documentOverlayTextQuads = (snapshot.textQuads || []).filter((entry) => entry?.canvasLayer === 'document-overlay');
      const documentDrawCullRect = snapshot.documentDrawCullRect || snapshot.documentViewportCullRect || snapshot.viewportCullRect;
      const documentOverlayVectorCommands = Array.isArray(snapshot.documentOverlayVectorCommands)
        ? filteredVectorCommandsForRect(snapshot.documentOverlayVectorCommands, documentDrawCullRect, { layer: 'document-overlay' })
        : (snapshot.vectorTriangles || [])
          .filter((entry) => (
            entry?.canvasLayer === 'document-overlay' &&
            triangleIntersectsRect(entry, documentDrawCullRect)
          ))
          .map(directCommandForVectorTriangle);
      const documentOverlayTextAtlasPages = (snapshot.textAtlasPages || []).filter((entry) => entry?.canvasLayer === 'document-overlay');
      // Document layer (canvasLayer !== 'chrome') → base host. Empty unless the
      // GPU document scene is enabled, so the default path is unchanged.
      const documentScreenSpacePaintedRects = (snapshot.paintedRects || []).filter((entry) => (
        entry?.canvasLayer !== 'chrome' &&
        entry?.canvasLayer !== 'document-overlay' &&
        entry?.screenSpace === true
      ));
      const documentPaintedRects = (snapshot.paintedRects || []).filter((entry) => (
        entry?.canvasLayer !== 'chrome' &&
        entry?.canvasLayer !== 'document-overlay' &&
        entry?.screenSpace !== true
      ));
      const documentTextGlyphs = (snapshot.textGlyphs || []).filter((entry) => entry?.canvasLayer !== 'chrome' && entry?.canvasLayer !== 'document-overlay');
      const documentTextQuads = (snapshot.textQuads || []).filter((entry) => entry?.canvasLayer !== 'chrome' && entry?.canvasLayer !== 'document-overlay');
      const documentViewportCullRect = snapshot.documentViewportCullRect || snapshot.viewportCullRect;
      const documentVectorCommands = Array.isArray(snapshot.documentVectorCommands)
        ? filteredVectorCommandsForRect(snapshot.documentVectorCommands, documentDrawCullRect, { layer: 'document' })
        : (snapshot.vectorTriangles || [])
          .filter((entry) => (
            entry?.canvasLayer !== 'chrome' &&
            entry?.canvasLayer !== 'document-overlay' &&
            triangleIntersectsRect(entry, documentDrawCullRect)
          ))
          .map(directCommandForVectorTriangle);
      const documentScreenSpaceCommands = documentScreenSpacePaintedRects
        .filter((rect) => (
          rect?.fillKind === 'image' &&
          Number(rect?.imageId) > 0 &&
          Number(rect?.imageOpacity ?? 1) > 0
        ))
        .map((rect) => ({
          kind: 'imageRect',
          shapeKind: rect.shapeKind === 'ellipse' ? 'ellipse' : 'rect',
          x: Number(rect.x) || 0,
          y: Number(rect.y) || 0,
          w: Math.max(Number(rect.w ?? rect.width) || 1, 1),
          h: Math.max(Number(rect.h ?? rect.height) || 1, 1),
          cornerRadius: Math.max(Number(rect.cornerRadius) || 0, 0),
          imageId: Number(rect.imageId) || 0,
          imageUrl: rect.imageUrl || '',
          imageSource: rect.imageSource || null,
          imageSourceKey: rect.imageSourceKey || '',
          imageOpacity: Number(rect.imageOpacity ?? 1),
          uvMin: Array.isArray(rect.uvMin) ? rect.uvMin : [0, 0],
          uvMax: Array.isArray(rect.uvMax) ? rect.uvMax : [1, 1],
          rotation: Number(rect.rotation) || 0,
          screenSpace: true,
          drawOrder: Number.isFinite(rect.drawOrder) ? Number(rect.drawOrder) : 1,
          sourceNodeId: rect.sourceNodeId || '',
          sourceVersion: rect.sourceVersion || '',
          cacheVersion: rect.cacheVersion || '',
          approximation: rect.approximation || '',
          approximationReason: rect.approximationReason || '',
        }));
      const documentDirectCommands = documentScreenSpaceCommands.concat(documentVectorCommands);
      const documentTextAtlasPages = (snapshot.textAtlasPages || []).filter((entry) => entry?.canvasLayer !== 'chrome' && entry?.canvasLayer !== 'document-overlay');
      const chromeTextAtlasPages = (snapshot.textAtlasPages || []).filter((entry) => entry?.canvasLayer === 'chrome');
      const baseSnapshot = {
        ...snapshot,
        // Infinite-canvas color is supplied by the base host clear. Do not
        // reintroduce the legacy bounds-sized page fill/stroke here.
        showPage: false,
        showRulers: false,
        paintedRects: documentPaintedRects,
        textGlyphs: documentTextGlyphs,
        textQuads: documentTextQuads,
        vectorTriangles: [],
        directCommands: documentDirectCommands,
        textAtlasPages: documentTextAtlasPages,
        interactionNodes: [],
        frameLabelNodes: [],
        selectedRect: null,
        hoveredRect: null,
        selectedCornerRadius: 0,
        hoveredCornerRadius: 0,
        showSelectionHandles: false,
        selectionHandleMode: 'all',
        viewportCullRect: documentDrawCullRect || documentViewportCullRect,
        directCommandSignature: sceneDocumentVectorCommandCacheKey(documentDirectCommands, 'document:culled'),
      };
      baseSnapshot.renderHostSignature = renderHostSnapshotSignature('base', baseSnapshot, baseSnapshot);
      const overlaySnapshot = {
        ...snapshot,
        showPage: false,
        showGrid: false,
        paintedRects: documentOverlayPaintedRects.concat(chromePaintedRects),
        textGlyphs: documentOverlayTextGlyphs.concat(chromeTextGlyphs),
        textQuads: documentOverlayTextQuads.concat(chromeTextQuads),
        vectorTriangles: [],
        directCommands: documentOverlayVectorCommands,
        textAtlasPages: documentOverlayTextAtlasPages.concat(chromeTextAtlasPages),
        interactionNodes: [],
        frameLabelNodes: [],
        viewportCullRect: snapshot.viewportCullRect,
        directCommandSignature: sceneDocumentVectorCommandCacheKey(documentOverlayVectorCommands, 'document-overlay:culled'),
      };
      overlaySnapshot.renderHostSignature = renderHostSnapshotSignature('overlay', overlaySnapshot, overlaySnapshot);
      return {
        base: baseSnapshot,
        overlay: overlaySnapshot,
      };
    }

    function renderHostSnapshotsFor(snapshot) {
      if (!snapshot) {
        cachedRenderHostSourceSnapshot = null;
        cachedRenderHostSnapshots = null;
        return { base: null, overlay: null };
      }
      if (snapshot === cachedRenderHostSourceSnapshot && cachedRenderHostSnapshots) {
        return cachedRenderHostSnapshots;
      }
      cachedRenderHostSourceSnapshot = snapshot;
      cachedRenderHostSnapshots = buildRenderHostSnapshots(snapshot);
      return cachedRenderHostSnapshots;
    }

    function renderHostFrameSignature(hostSnapshots, camera) {
      return [
        hostSnapshots?.base?.renderHostSignature || '',
        hostSnapshots?.overlay?.renderHostSignature || '',
        roundMetric(camera?.panX || 0),
        roundMetric(camera?.panY || 0),
        roundMetric(camera?.zoom || 0),
        roundMetric(camera?.viewportWidth || 0),
        roundMetric(camera?.viewportHeight || 0),
        roundMetric(camera?.dpr || 1),
      ].join('|');
    }

    function updateRenderHost(snapshot = gpuSceneSnapshot) {
      const updateStart = performance.now();
      const baseHost = ensureRenderHost('base');
      const overlayHost = ensureRenderHost('overlay');
      if (!snapshot) {
        // Keep the last frame on the GPU canvas instead of clearing to
        // blank when a transient null arrives. A genuine reset goes via
        // clearRenderHost() which calls baseHost.clear() directly; here
        // we just no-op so a mid-flow null doesn't drop the visible
        // frame for one tick before the next valid snapshot rebuilds.
        cachedRenderHostSourceSnapshot = null;
        cachedRenderHostSnapshots = null;
        sceneRenderHostLastFrameSignature = '';
        return;
      }
      gpuSceneSnapshot = snapshot;
      const stageRect = el.sceneStage.getBoundingClientRect();
      const insets = canvasChromeInsets();
      const camera = {
        panX: state.viewport.panX + insets.left,
        panY: state.viewport.panY + insets.top,
        zoom: state.viewport.scale,
        fitScale: state.viewport.fitScale,
        viewportWidth: stageRect.width,
        viewportHeight: stageRect.height,
        dpr: window.devicePixelRatio || 1,
      };
      const hostSnapshots = renderHostSnapshotsFor(gpuSceneSnapshot);
      const frameSignature = renderHostFrameSignature(hostSnapshots, camera);
      const stats = {
        totalMs: 0,
        splitMs: 0,
        skipped: false,
        baseMs: 0,
        overlayMs: 0,
        baseSceneMs: 0,
        overlaySceneMs: 0,
        baseRenderMs: 0,
        overlayRenderMs: 0,
        baseResizeMs: 0,
        overlayResizeMs: 0,
        baseCameraMs: 0,
        overlayCameraMs: 0,
        baseCommands: 0,
        overlayCommands: 0,
        baseBatches: 0,
        overlayBatches: 0,
        baseVectors: 0,
        overlayVectors: 0,
        baseGpuRenderMs: 0,
        overlayGpuRenderMs: 0,
        baseBatchBuildMs: 0,
        overlayBatchBuildMs: 0,
        baseUploadMs: 0,
        overlayUploadMs: 0,
        baseShapeDrawMs: 0,
        overlayShapeDrawMs: 0,
        baseImageDrawMs: 0,
        overlayImageDrawMs: 0,
        baseDrawCalls: 0,
        overlayDrawCalls: 0,
        baseBytesUploaded: 0,
        overlayBytesUploaded: 0,
      };
      const syncGpuDocumentFallbackVisibility = (baseTiming = null) => {
        const timing = baseTiming || baseHost?.renderTiming?.() || {};
        const textureUploadFailed = Number(timing.textureUploadErrorCount || 0) > 0;
        if (
          useGpuDocumentScene &&
          gpuSceneSnapshot?.documentVisualReady === true &&
          textureUploadFailed &&
          sceneDocumentLayerHasCurrentPageCanvas()
        ) {
          el.sceneDocumentLayer.hidden = false;
          return true;
        }
        if (
          false &&
          useGpuDocumentScene &&
          gpuSceneSnapshot?.documentVisualReady === true &&
          !textureUploadFailed &&
          el.sceneDocumentLayer
        ) {
          el.sceneDocumentLayer.hidden = true;
        }
        return false;
      };
      const splitDone = performance.now();
      stats.splitMs = splitDone - updateStart;
      const hostDirty = !!(baseHost?.isDirty?.() || overlayHost?.isDirty?.());
      if (frameSignature && frameSignature === sceneRenderHostLastFrameSignature && !hostDirty) {
        syncGpuDocumentFallbackVisibility();
        stats.skipped = true;
        stats.totalMs = performance.now() - updateStart;
        sceneRenderHostLastStats = Object.fromEntries(
          Object.entries(stats).map(([key, value]) => [key, typeof value === 'number' ? roundMetric(value) : value]),
        );
        return;
      }
      [
        ['base', baseHost, hostSnapshots.base],
        ['overlay', overlayHost, hostSnapshots.overlay],
      ].forEach(([kind, host, hostSnapshot]) => {
        if (!host?.isReady?.()) {
          return;
        }
        const hostStart = performance.now();
        const resizeStart = performance.now();
        host.resize?.(stageRect.width, stageRect.height, window.devicePixelRatio || 1);
        const resizeMs = performance.now() - resizeStart;
        const sceneStart = performance.now();
        host.setScene?.(hostSnapshot);
        const sceneMs = performance.now() - sceneStart;
        const cameraStart = performance.now();
        host.setCamera?.(camera);
        const cameraMs = performance.now() - cameraStart;
        const renderStart = performance.now();
        host.render?.();
        const renderMs = performance.now() - renderStart;
        const timing = host.renderTiming?.() || {};
        stats[`${kind}ResizeMs`] = resizeMs;
        stats[`${kind}SceneMs`] = sceneMs;
        stats[`${kind}CameraMs`] = cameraMs;
        stats[`${kind}RenderMs`] = renderMs;
        stats[`${kind}Ms`] = performance.now() - hostStart;
        stats[`${kind}Commands`] = timing.commandCount || 0;
        stats[`${kind}Batches`] = timing.batchCount || 0;
        stats[`${kind}Vectors`] = timing.vectorInstances || 0;
        stats[`${kind}GpuRenderMs`] = timing.gpuRenderMs || 0;
        stats[`${kind}BatchBuildMs`] = timing.batchBuildMs || 0;
        stats[`${kind}UploadMs`] = timing.uploadMs || 0;
        stats[`${kind}ShapeDrawMs`] = timing.shapeDrawMs || 0;
        stats[`${kind}ImageDrawMs`] = timing.imageDrawMs || 0;
        stats[`${kind}DrawCalls`] = timing.totalDrawCalls || timing.drawCalls || 0;
        stats[`${kind}BytesUploaded`] = timing.bytesUploaded || 0;
      });
      const baseTiming = baseHost?.renderTiming?.() || {};
      if (syncGpuDocumentFallbackVisibility(baseTiming)) {
        stats.baseTextureUploadErrorCount = Number(baseTiming.textureUploadErrorCount || 0);
      }
      sceneRenderHostLastFrameSignature = frameSignature;
      stats.totalMs = performance.now() - updateStart;
      sceneRenderHostLastStats = Object.fromEntries(
        Object.entries(stats).map(([key, value]) => [key, typeof value === 'number' ? roundMetric(value) : value]),
      );
    }

  // Public API
  return {
    getConfig: renderHostConfig,
    ensureHost: ensureRenderHost,
    getHash: renderHostHash,
    getRectSignature: renderHostRectSignature,
    getEntrySignature: renderHostEntrySignature,
    getArraySignature: renderHostArraySignature,
    getSnapshotSignature: renderHostSnapshotSignature,
    buildSnapshots: buildRenderHostSnapshots,
    getSnapshotsFor: renderHostSnapshotsFor,
    getFrameSignature: renderHostFrameSignature,
    updateHost: updateRenderHost,
    getTimingProfile: renderHostTimingProfile,
  };
}

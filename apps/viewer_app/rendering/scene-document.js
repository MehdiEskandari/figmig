/**
 * Scene Document Renderer
 *
 * Handles document layer rendering, tiling, caching, and rasterization.
 * Extracted from viewer-app.js - Phase 3
 *
 * This is the largest rendering subsystem with 94 functions.
 *
 * Dependencies: Requires full context with nodes, nodeById, pageById, state, canvasElements, engineHost
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create scene document renderer with bound context
 */
export function createSceneDocumentRenderer(context) {
  const {
    nodes,
    nodeById,
    pageById,
    state,
    canvasElements,
    engineHost,
    data
  } = context;

  // Note: These functions maintain their original closure-based implementation
  // They reference state and other context variables directly

    function sceneDocumentRasterScale(bounds) {
      if (!bounds) {
        return 1;
      }
      const dpr = window.devicePixelRatio || 1;
      const desiredRaw = Math.max(state.viewport.scale, 1) * dpr;
      const area = Math.max((bounds.w || bounds.width || 1) * (bounds.h || bounds.height || 1), 1);
      const maxScale = Math.max(Math.sqrt(SCENE_DOCUMENT_MAX_PIXELS / area), 0.5);
      const desired = Math.max(
        Math.round(desiredRaw / SCENE_DOCUMENT_RASTER_SCALE_STEP) * SCENE_DOCUMENT_RASTER_SCALE_STEP,
        1,
      );
      const clampedDesired = roundMetric(Math.min(desired, maxScale));
      const currentScale = sceneDocumentSnapshot?.pageId === sceneDocumentRasterState.pageId
        ? Math.max(sceneDocumentRasterState.pendingRasterScale || 0, sceneDocumentRasterState.rasterScale || 0, 0)
        : 0;
      if (!(currentScale > 0)) {
        return clampedDesired;
      }
      const stepBuffer = SCENE_DOCUMENT_RASTER_SCALE_STEP * 0.5;
      const lower = Math.max(Math.min(currentScale - stepBuffer, currentScale * (1 - SCENE_DOCUMENT_RASTER_SCALE_HYSTERESIS)), 0.5);
      const upper = Math.min(Math.max(currentScale + stepBuffer, currentScale * (1 + SCENE_DOCUMENT_RASTER_SCALE_HYSTERESIS)), maxScale);
      if (desiredRaw >= lower && desiredRaw <= upper) {
        return roundMetric(Math.min(currentScale, maxScale));
      }
      return clampedDesired;
    }

    function sceneDocumentScaleBand(scale, previousBand = null) {
      const safe = Math.max(Number(scale) || 1, 1e-4);
      const desiredBand = Math.round(Math.log(safe) / Math.log(SCENE_DOC_TILE_BAND_RATIO));
      if (!Number.isFinite(previousBand)) {
        return { band: desiredBand, bandScale: Math.pow(SCENE_DOC_TILE_BAND_RATIO, desiredBand) };
      }
      const currentBandScale = Math.pow(SCENE_DOC_TILE_BAND_RATIO, previousBand);
      const lower = currentBandScale / Math.sqrt(SCENE_DOC_TILE_BAND_RATIO);
      const upper = currentBandScale * Math.sqrt(SCENE_DOC_TILE_BAND_RATIO);
      if (safe >= lower && safe <= upper) {
        return { band: previousBand, bandScale: currentBandScale };
      }
      return { band: desiredBand, bandScale: Math.pow(SCENE_DOC_TILE_BAND_RATIO, desiredBand) };
    }

    function sceneDocumentTileTargetScreenPx(page = currentPage(), options = {}) {

    function sceneDocumentTilePageSize(bandScale, page = currentPage(), options = {}) {

    function sceneDocumentTileSnapshotCoversViewport(snap, viewportWorldRect, paddingTiles = 0) {
      if (!snap || !viewportWorldRect || !Array.isArray(snap.tiles) || !snap.tiles.length) {
        return false;
      }
      const tilePageSize = Number(snap.tilePageSize) || 0;
      const pageBoundsRect = snap.pageBounds;
      if (!(tilePageSize > 0) || !pageBoundsRect) {
        return false;
      }
      const neededTiles = visibleSceneDocumentTiles(
        pageBoundsRect,
        viewportWorldRect,
        tilePageSize,
        paddingTiles,
      );
      if (!neededTiles.length) {
        return false;
      }
      const keys = new Set(snap.tiles.map((tile) => `${tile.col},${tile.row}`));
      return neededTiles.every((tile) => keys.has(`${tile.col},${tile.row}`));
    }

    function sceneDocumentRectContainsRect(containerRect, targetRect, tolerance = 0.001) {
      if (!containerRect || !targetRect) {
        return false;
      }
      const containerX = Number(containerRect.x) || 0;
      const containerY = Number(containerRect.y) || 0;
      const containerW = Math.max(Number(containerRect.width ?? containerRect.w) || 0, 0);
      const containerH = Math.max(Number(containerRect.height ?? containerRect.h) || 0, 0);
      const targetX = Number(targetRect.x) || 0;
      const targetY = Number(targetRect.y) || 0;
      const targetW = Math.max(Number(targetRect.width ?? targetRect.w) || 0, 0);
      const targetH = Math.max(Number(targetRect.height ?? targetRect.h) || 0, 0);
      const pad = Math.max(Number(tolerance) || 0, 0);
      return (
        targetX >= containerX - pad &&
        targetY >= containerY - pad &&
        targetX + targetW <= containerX + containerW + pad &&
        targetY + targetH <= containerY + containerH + pad
      );
    }

    function sceneDocumentVectorSourceSignature(entries = []) {
      if (!Array.isArray(entries) || !entries.length) {
        return '0';
      }
      const first = entries[0] || {};
      const mid = entries[Math.floor(entries.length / 2)] || {};
      const last = entries[entries.length - 1] || {};
      return [
        entries.length,
        first.cacheVersion || first.sourceVersion || first.sourceNodeId || '',
        mid.cacheVersion || mid.sourceVersion || mid.sourceNodeId || '',
        last.cacheVersion || last.sourceVersion || last.sourceNodeId || '',
        first.blendMode || '',
        mid.blendMode || '',
        last.blendMode || '',
        first.clipRect ? `${roundMetric(first.clipRect.x || 0)},${roundMetric(first.clipRect.y || 0)},${roundMetric(first.clipRect.w ?? first.clipRect.width ?? 0)},${roundMetric(first.clipRect.h ?? first.clipRect.height ?? 0)}` : '',
        mid.clipRect ? `${roundMetric(mid.clipRect.x || 0)},${roundMetric(mid.clipRect.y || 0)},${roundMetric(mid.clipRect.w ?? mid.clipRect.width ?? 0)},${roundMetric(mid.clipRect.h ?? mid.clipRect.height ?? 0)}` : '',
        last.clipRect ? `${roundMetric(last.clipRect.x || 0)},${roundMetric(last.clipRect.y || 0)},${roundMetric(last.clipRect.w ?? last.clipRect.width ?? 0)},${roundMetric(last.clipRect.h ?? last.clipRect.height ?? 0)}` : '',
        (first.fillColor0 || first.fillColor || []).map((value) => roundMetric(value || 0)).join(','),
        (mid.fillColor1 || mid.fillColor || []).map((value) => roundMetric(value || 0)).join(','),
        (last.fillColor2 || last.fillColor || []).map((value) => roundMetric(value || 0)).join(','),
        roundMetric(first.x0 ?? 0),
        roundMetric(first.y0 ?? 0),
        roundMetric(mid.x1 ?? 0),
        roundMetric(mid.y1 ?? 0),
        roundMetric(last.x2 ?? 0),
        roundMetric(last.y2 ?? 0),
      ].join('|');
    }

    function sceneDocumentVectorCommandCacheKey(entries = [], layer = 'document') {
      if (entries?.directSignature) {
        return `${layer || 'document'}::${entries.directSignature}`;
      }
      return [
        layer || 'document',
        state.pageId || '',
        documentContentRevision,
        sceneDocumentAssetRevision,
        sceneDocumentFontState.revision,
        canvasGeometryHost('base')?.apiVersion?.() || 0,
        sceneDocumentVectorSourceSignature(entries),
      ].join('::');
    }

    function sceneDocumentTileMarginForRefresh(options = {}) {

    function sceneDocumentRasterMarkupSignature(markup) {
      const value = String(markup || '');
      let hash = 2166136261;
      for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
      }
      return `m${value.length}:${(hash >>> 0).toString(16)}`;
    }

    function sceneDocumentRasterCacheKey(pageId, markupSignature, rasterScale) {
      return `${pageId || 'page'}:${markupSignature || 'markup'}:${roundMetric(rasterScale || 1)}`;
    }

    function sceneDocumentRasterMatchesSnapshot() {
      const embeddedMarkup = sceneDocumentSnapshot?.markup
        ? embeddedSceneDocumentMarkup(sceneDocumentSnapshot.markup)
        : '';
      return !!(
        sceneDocumentSnapshot &&
        sceneDocumentRasterState.image &&
        sceneDocumentRasterState.pageId === sceneDocumentSnapshot.pageId &&
        sceneDocumentRasterState.markup &&
        sceneDocumentRasterState.markup === embeddedMarkup &&
        !sceneDocumentRasterState.pendingMarkup
      );
    }

    function sceneDocumentRasterDrawnMatchesSnapshot() {
      return !!(
        sceneDocumentSnapshot &&
        sceneDocumentRasterState.image &&
        sceneDocumentRasterState.canvasReady &&
        sceneDocumentRasterState.pageId === sceneDocumentSnapshot.pageId &&
        sceneDocumentRasterState.drawnPageId === sceneDocumentRasterState.pageId &&
        !sceneDocumentRasterState.pendingMarkup &&
        sceneDocumentRasterState.cacheKey &&
        sceneDocumentRasterState.markupSignature &&
        sceneDocumentRasterState.drawnCacheKey === sceneDocumentRasterState.cacheKey &&
        sceneDocumentRasterState.drawnMarkupSignature === sceneDocumentRasterState.markupSignature
      );
    }

    function sceneDocumentPendingBitmapCount() {
      let count = 0;
      for (const record of sceneDocumentBitmapCache.values()) {
        if (record?.pending) {
          count += 1;
        }
      }
      return count;
    }

    function sceneDocumentPendingNodeImageCount() {
      let count = 0;
      for (const record of sceneDocumentNodeImageCache.values()) {
        if (record?.pending && !record?.image && !record?.error) {
          count += 1;
        }
      }
      return count;
    }

    function sceneDocumentLayerCanvasReady() {
      return !!(sceneDocumentRasterState.canvasReady || sceneDocumentTileDrawState.canvasReady);
    }

    function sceneDocumentLayerHasCurrentPageCanvas() {
      if (!sceneDocumentSnapshot?.pageId) {
        return false;
      }
      return !!(
        (
          sceneDocumentRasterState.canvasReady &&
          sceneDocumentRasterState.drawnPageId === sceneDocumentSnapshot.pageId
        ) ||
        (
          sceneDocumentTileDrawState.canvasReady &&
          sceneDocumentTileDrawState.pageId === sceneDocumentSnapshot.pageId
        )
      );
    }

    function sceneDocumentNavigationActive() {
      const active = (sceneDocumentNavigationActiveUntil || 0) > performance.now();
      if (!active && sceneDocumentNavigationActiveUntil) {
        sceneDocumentNavigationActiveUntil = 0;
        if (!sceneDocumentNavigationSettleRefreshQueued) {
          sceneDocumentNavigationSettleRefreshQueued = true;
          clearVisibleSceneDocumentTileDensePlaceholders();
          refreshPartialDocumentGpuOverlayForNavigation({
            navigationFast: false,
            forceSettled: true,
          });
          scheduleCanvasRender({
            forceFull: true,
            refreshSettledNavigation: true,
            preserveSceneDocumentRaster: true,
            preservePendingSceneDocumentRaster: true,
            deferMissingTileMarkup: true,
            backfillDelayMs: 0,
            skipInspector: true,
            skipSupplementalImages: true,
          });
        }
      }
      return active;
    }

    function sceneDocumentNavigationRecentlyActive(graceMs = CONST.SCENE_DOC_TILE_GPU_PROMOTED_BACKFILL_IDLE_DELAY_MS) {
      const safeGraceMs = Math.max(Number(graceMs) || 0, 0);
      const now = performance.now();
      return sceneDocumentNavigationActive() || (
        sceneDocumentNavigationLastMarkedAt > 0 &&
        now - sceneDocumentNavigationLastMarkedAt < safeGraceMs
      );
    }

    function sceneDocumentDecodedLocalSize(node) {
      if (!node || Math.abs(Number(node.rotation) || 0) <= 0.01) {
        return null;
      }
      const localWidth = Number(node.localWidth);
      const localHeight = Number(node.localHeight);
      const hasImageFill = (node.fills || []).some((paint) => paint && paint.visible !== false && paint.type === 'IMAGE');
      if (
        Number.isFinite(localWidth) &&
        Number.isFinite(localHeight) &&
        localWidth > 0 &&
        localHeight > 0 &&
        (hasImageFill || hasVectorData(node))
      ) {
        return { width: localWidth, height: localHeight };
      }
      const pathBounds = svgPathsApproxBounds(node.vectorPaths || []);
      if (!pathBounds) {
        return null;
      }
      const pathX = Number(pathBounds.x) || 0;
      const pathY = Number(pathBounds.y) || 0;
      const pathWidth = Number(pathBounds.width) || 0;
      const pathHeight = Number(pathBounds.height) || 0;
      if (
        Math.abs(pathX) > 0.5 ||
        Math.abs(pathY) > 0.5 ||
        !(Number.isFinite(pathWidth) && Number.isFinite(pathHeight) && pathWidth > 0 && pathHeight > 0)
      ) {
        return null;
      }
      return { width: pathWidth, height: pathHeight };
    }

    function sceneDocumentNodeUsesDecodedLocalSize(node) {
      const decodedLocalSize = sceneDocumentDecodedLocalSize(node);
      if (!decodedLocalSize) {
        return false;
      }
      const worldWidth = Number(node.width);
      const worldHeight = Number(node.height);
      if (!(Number.isFinite(worldWidth) && Number.isFinite(worldHeight) && worldWidth >= 0 && worldHeight >= 0)) {
        return true;
      }
      const radians = (Number(node.rotation) || 0) * Math.PI / 180;
      const expectedWidth = Math.abs(Math.cos(radians)) * decodedLocalSize.width + Math.abs(Math.sin(radians)) * decodedLocalSize.height;
      const expectedHeight = Math.abs(Math.sin(radians)) * decodedLocalSize.width + Math.abs(Math.cos(radians)) * decodedLocalSize.height;
      const tolerance = Math.max(Math.max(worldWidth, worldHeight, decodedLocalSize.width, decodedLocalSize.height) * 0.01, 0.75);
      return Math.abs(expectedWidth - worldWidth) <= tolerance && Math.abs(expectedHeight - worldHeight) <= tolerance;
    }

    function sceneDocumentNodeLocalWidth(node) {
      if (!sceneDocumentNodeUsesDecodedLocalSize(node)) {
        return Math.max(Number(node?.width) || 0, 1);
      }
      const decodedLocalSize = sceneDocumentDecodedLocalSize(node);
      if (decodedLocalSize) {
        return decodedLocalSize.width;
      }
      return Math.max(Number(node?.width) || 0, 1);
    }

    function sceneDocumentNodeLocalHeight(node) {
      if (!sceneDocumentNodeUsesDecodedLocalSize(node)) {
        return Math.max(Number(node?.height) || 0, 1);
      }
      const decodedLocalSize = sceneDocumentDecodedLocalSize(node);
      if (decodedLocalSize) {
        return decodedLocalSize.height;
      }
      return Math.max(Number(node?.height) || 0, 1);
    }

    function sceneDocumentNodeRenderOrigin(node) {
      const x = Number(node?.x) || 0;
      const y = Number(node?.y) || 0;
      const rotation = Number(node?.rotation) || 0;
      if (!sceneDocumentNodeUsesDecodedLocalSize(node)) {
        return { x, y };
      }
      const width = sceneDocumentNodeLocalWidth(node);
      const height = sceneDocumentNodeLocalHeight(node);
      const radians = (rotation * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const halfWidth = width * 0.5;
      const halfHeight = height * 0.5;
      const corners = [
        { x: -halfWidth, y: -halfHeight },
        { x: halfWidth, y: -halfHeight },
        { x: -halfWidth, y: halfHeight },
        { x: halfWidth, y: halfHeight },
      ].map((point) => ({
        x: halfWidth + (cos * point.x) - (sin * point.y),
        y: halfHeight + (sin * point.x) + (cos * point.y),
      }));
      const minX = Math.min(...corners.map((point) => point.x));
      const minY = Math.min(...corners.map((point) => point.y));
      return {
        x: roundMetric(x - minX),
        y: roundMetric(y - minY),
      };
    }

    function sceneDocumentNodeRotationCenter(node, origin, width, height) {
      if (!sceneDocumentNodeUsesDecodedLocalSize(node)) {
        return {
          x: (node?.x || 0) + (width * 0.5),
          y: (node?.y || 0) + (height * 0.5),
        };
      }
      return {
        x: (origin?.x || 0) + (width * 0.5),
        y: (origin?.y || 0) + (height * 0.5),
      };
    }

    function sceneDocumentMatrixRelativeToBounds(matrix, sceneBounds) {
      if (!matrix) {
        return null;
      }
      const m00 = Number(matrix.m00);
      const m01 = Number(matrix.m01);
      const m02 = Number(matrix.m02);
      const m10 = Number(matrix.m10);
      const m11 = Number(matrix.m11);
      const m12 = Number(matrix.m12);
      if (![m00, m01, m02, m10, m11, m12].every(Number.isFinite)) {
        return null;
      }
      return {
        m00,
        m01,
        m02: m02 - (Number(sceneBounds?.x) || 0),
        m10,
        m11,
        m12: m12 - (Number(sceneBounds?.y) || 0),
      };
    }

    function sceneDocumentMatrixTransformAttr(matrix, sceneBounds) {
      const relative = sceneDocumentMatrixRelativeToBounds(matrix, sceneBounds);
      if (!relative) {
        return '';
      }
      return `matrix(${roundMetric(relative.m00)} ${roundMetric(relative.m10)} ${roundMetric(relative.m01)} ${roundMetric(relative.m11)} ${roundMetric(relative.m02)} ${roundMetric(relative.m12)})`;
    }

    function sceneDocumentLocalClipRect(node) {
      if (sceneDocumentUsesSceneSpaceAncestorClip(node)) {
        return null;
      }
      const fullRect = clipRectFromNode(node);
      const visibleRect = visibleRectForNode(node);
      if (!fullRect || !visibleRect) {
        return null;
      }
      return {
        x: roundMetric((visibleRect.x || 0) - (fullRect.x || 0)),
        y: roundMetric((visibleRect.y || 0) - (fullRect.y || 0)),
        width: roundMetric(Math.max(visibleRect.width || 0, 0.01)),
        height: roundMetric(Math.max(visibleRect.height || 0, 0.01)),
      };
    }

    function sceneDocumentUsesSceneSpaceAncestorClip(node) {
      return !!(
        node &&
        Math.abs(Number(node.rotation) || 0) > 0.01 &&
        effectiveClipRects(node).length
      );
    }

    function sceneDocumentAncestorClipShape(node, viewScaleX = 1, viewScaleY = 1, options = {}) {

    function sceneDocumentClipPathMarkup(clipId, clipShape) {
      if (!clipId || !clipShape) {
        return '';
      }
      if (clipShape.pathData) {
        const matrix = clipShape.pathMatrix || null;
        const transformAttr = matrix
          ? ` transform="matrix(${roundMetric(matrix.a ?? 1)} 0 0 ${roundMetric(matrix.d ?? 1)} ${roundMetric(matrix.e ?? 0)} ${roundMetric(matrix.f ?? 0)})"`
          : '';
        return `<clipPath id="${clipId}"><path d="${escapeHtml(clipShape.pathData)}" clip-rule="${svgFillRule(clipShape.pathWindingRule)}"${transformAttr}></path></clipPath>`;
      }
      if (clipShape.shapeKind === 'ellipse') {
        return `<clipPath id="${clipId}">${sceneDocumentShapeMarkupAt('ellipse', clipShape.x, clipShape.y, clipShape.width, clipShape.height, 0)}</clipPath>`;
      }
      const cornerRadii = clipShape.cornerRadii || {};
      const hasCornerRadii = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].some((key) =>
        Math.max(Number(cornerRadii[key]) || 0, 0) > 0.01
      );
      if (hasCornerRadii) {
        return `<clipPath id="${clipId}"><path d="${roundedRectPathData(clipShape.x, clipShape.y, clipShape.width, clipShape.height, cornerRadii)}"></path></clipPath>`;
      }
      return `<clipPath id="${clipId}"><rect x="${roundMetric(clipShape.x || 0)}" y="${roundMetric(clipShape.y || 0)}" width="${roundMetric(Math.max(clipShape.width || 0.01, 0.01))}" height="${roundMetric(Math.max(clipShape.height || 0.01, 0.01))}"></rect></clipPath>`;
    }

    function sceneDocumentOwnRoundedClipShape(node, shapeKind, width, height, cornerGeometry) {
      if (!visibleBackgroundBlurEffects(node).length) {
        return null;
      }
      if (shapeKind === 'ellipse') {
        return {
          shapeKind: 'ellipse',
          x: 0,
          y: 0,
          width: roundMetric(Math.max(width || 0.01, 0.01)),
          height: roundMetric(Math.max(height || 0.01, 0.01)),
        };
      }
      const cornerRadii = cornerGeometry && typeof cornerGeometry === 'object'
        ? cornerGeometry
        : figmaCornerRadiiValues(node);
      const hasCornerRadii = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].some((key) =>
        Math.max(Number(cornerRadii[key]) || 0, 0) > 0.01
      );
      if (!hasCornerRadii) {
        return null;
      }
      return {
        shapeKind: 'rect',
        x: 0,
        y: 0,
        width: roundMetric(Math.max(width || 0.01, 0.01)),
        height: roundMetric(Math.max(height || 0.01, 0.01)),
        cornerRadii,
      };
    }

    function sceneDocumentCanvasClipShape(ctx, clipShape, offsetX = 0, offsetY = 0) {
      if (!ctx || !clipShape) {
        return false;
      }
      if (clipShape.pathData) {
        try {
          const sourcePath = new Path2D(clipShape.pathData);
          const matrix = clipShape.pathMatrix || null;
          if (typeof DOMMatrix === 'function' && sourcePath?.addPath) {
            const transformedPath = new Path2D();
            transformedPath.addPath(sourcePath, new DOMMatrix([
              roundMetric(matrix?.a ?? 1),
              0,
              0,
              roundMetric(matrix?.d ?? 1),
              roundMetric((matrix?.e ?? 0) + offsetX),
              roundMetric((matrix?.f ?? 0) + offsetY),
            ]));
            ctx.clip(transformedPath, svgFillRule(clipShape.pathWindingRule));
            return true;
          }
        } catch (error) {
          return false;
        }
      }
      const x = roundMetric((clipShape.x || 0) + offsetX);
      const y = roundMetric((clipShape.y || 0) + offsetY);
      const width = Math.max(clipShape.width || 0.01, 0.01);
      const height = Math.max(clipShape.height || 0.01, 0.01);
      ctx.beginPath();
      if (clipShape.shapeKind === 'ellipse') {
        ctx.ellipse(
          x + width * 0.5,
          y + height * 0.5,
          width * 0.5,
          height * 0.5,
          0,
          0,
          Math.PI * 2,
        );
        ctx.clip();
        return true;
      }
      ctx.clip(new Path2D(roundedRectPathData(
        x,
        y,
        width,
        height,
        clipShape.cornerRadii || {},
      )));
      return true;
    }

    function sceneDocumentAncestorClipBundle(node, sceneBounds, scopeId) {
      const clipShape = sceneDocumentAncestorClipShape(node, 1, 1, {
        includeRectangularAncestorClip: true,
      });
      if (!clipShape || !scopeId) {
        return { defsMarkup: '', open: '', close: '' };
      }
      const clipId = `${scopeId}-ancestor-shape-clip`;
      const origin = sceneDocumentNodeRenderOrigin(node);
      const offsetX = sceneOffsetX(origin.x || 0, sceneBounds);
      const offsetY = sceneOffsetY(origin.y || 0, sceneBounds);
      return {
        defsMarkup: sceneDocumentClipPathMarkup(clipId, clipShape),
        open: `<g transform="translate(${roundMetric(offsetX)} ${roundMetric(offsetY)})" clip-path="url(#${clipId})"><g transform="translate(${roundMetric(-offsetX)} ${roundMetric(-offsetY)})">`,
        close: '</g></g>',
      };
    }

    function sceneDocumentShapeMarkupAt(shapeKind, x, y, width, height, cornerRadiusOrRadii, attrs = '') {
      if (shapeKind === 'ellipse') {
        return `<ellipse cx="${roundMetric(x + (width * 0.5))}" cy="${roundMetric(y + (height * 0.5))}" rx="${roundMetric(Math.max(width * 0.5, 0.01))}" ry="${roundMetric(Math.max(height * 0.5, 0.01))}"${attrs}></ellipse>`;
      }
      const radii = cornerRadiusOrRadii && typeof cornerRadiusOrRadii === 'object'
        ? normalizedCornerRadiiForSize(width, height, cornerRadiusOrRadii)
        : null;
      const radiusValues = radii
        ? [radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft]
        : null;
      if (radiusValues && radiusValues.some((value) => Math.abs(value - radiusValues[0]) >= 0.01)) {
        return `<path d="${roundedRectPathData(x, y, width, height, radii)}"${attrs}></path>`;
      }
      const radiusValue = radii ? radiusValues[0] : cornerRadiusOrRadii;
      const radius = roundMetric(Math.max(Math.min(radiusValue || 0, width * 0.5, height * 0.5), 0));
      return `<rect x="${roundMetric(x)}" y="${roundMetric(y)}" width="${roundMetric(Math.max(width, 0.01))}" height="${roundMetric(Math.max(height, 0.01))}" rx="${radius}" ry="${radius}"${attrs}></rect>`;
    }

    function sceneDocumentShapeMarkup(shapeKind, width, height, cornerRadiusOrRadii, attrs = '') {
      return sceneDocumentShapeMarkupAt(shapeKind, 0, 0, width, height, cornerRadiusOrRadii, attrs);
    }

    function sceneDocumentBackdropBorderRadiusCss(shapeKind, width, height, cornerRadiusOrRadii) {
      if (shapeKind === 'ellipse') {
        return '50%';
      }
      const radii = cornerRadiusOrRadii && typeof cornerRadiusOrRadii === 'object'
        ? normalizedCornerRadiiForSize(width, height, cornerRadiusOrRadii)
        : {
            topLeft: Math.max(Number(cornerRadiusOrRadii) || 0, 0),
            topRight: Math.max(Number(cornerRadiusOrRadii) || 0, 0),
            bottomRight: Math.max(Number(cornerRadiusOrRadii) || 0, 0),
            bottomLeft: Math.max(Number(cornerRadiusOrRadii) || 0, 0),
          };
      return [
        `${roundMetric(radii.topLeft)}px`,
        `${roundMetric(radii.topRight)}px`,
        `${roundMetric(radii.bottomRight)}px`,
        `${roundMetric(radii.bottomLeft)}px`,
      ].join(' ');
    }

    function sceneDocumentBackgroundBlurMarkup(node, shapeKind, width, height, cornerGeometry) {
      const effects = visibleBackgroundBlurEffects(node);
      if (!effects.length) {
        return '';
      }
      const blurRadius = Math.max(...effects.map((effect) => Math.max(Number(effect.radius) || 0, 0))) * 0.5;
      const borderRadius = sceneDocumentBackdropBorderRadiusCss(shapeKind, width, height, cornerGeometry);
      // Chrome only applies backdrop-filter while rasterizing SVG images when the
      // XHTML element paints at least one alpha step; the real Figma fill is
      // still drawn by SVG paint layers above this nearly transparent trigger.
      const style = [
        'display:block',
        `width:${roundMetric(Math.max(width, 0.01))}px`,
        `height:${roundMetric(Math.max(height, 0.01))}px`,
        `border-radius:${escapeHtml(borderRadius)}`,
        'overflow:hidden',
        'background:rgba(255,255,255,0.005)',
        `backdrop-filter:blur(${roundMetric(blurRadius)}px)`,
        `-webkit-backdrop-filter:blur(${roundMetric(blurRadius)}px)`,
      ].join(';');
      return `
        <foreignObject x="0" y="0" width="${roundMetric(Math.max(width, 0.01))}" height="${roundMetric(Math.max(height, 0.01))}">
          <div xmlns="http://www.w3.org/1999/xhtml" style="${style};"></div>
        </foreignObject>
      `;
    }

    function sceneDocumentStrokeShapeMarkup(node, shapeKind, width, height, cornerRadiusOrRadii, strokeWidth, strokeColor) {
      const dashArray = svgStrokeDashArray(node?.dashPattern);
      const dashAttr = dashArray ? ` stroke-dasharray="${dashArray}"` : '';
      const outlinedStroke = outlineVectorGeometryForNode(node);
      if (outlinedStroke?.vectorPaths?.length) {
        const offsetX = roundMetric((outlinedStroke.x || 0) - (node?.x || 0));
        const offsetY = roundMetric((outlinedStroke.y || 0) - (node?.y || 0));
        const strokeMarkup = outlinedStroke.vectorPaths
          .map((path) => dashAttr
            ? `<path d="${escapeHtml(path.svgPath)}" fill="none" stroke="${escapeHtml(strokeColor)}" stroke-width="${roundMetric(strokeWidth)}" stroke-linejoin="${svgStrokeLineJoin(node?.strokeJoin)}" stroke-linecap="${svgStrokeLineCap(node?.strokeCap)}"${dashAttr}></path>`
            : `<path d="${escapeHtml(path.svgPath)}" fill="${escapeHtml(strokeColor)}" fill-rule="${svgFillRule(path.windingRule)}"></path>`)
          .join('');
        if (Math.abs(offsetX) > 0.01 || Math.abs(offsetY) > 0.01) {
          return `<g transform="translate(${offsetX} ${offsetY})">${strokeMarkup}</g>`;
        }
        return strokeMarkup;
      }
      const align = normalizedStrokeAlign(node);
      const inset = Math.max(strokeWidth || 0, 0) * 0.5;
      let shapeX = 0;
      let shapeY = 0;
      let shapeWidth = Math.max(width, 0.01);
      let shapeHeight = Math.max(height, 0.01);
      let shapeCornerGeometry = shapeKind === 'ellipse'
        ? 0
        : normalizedCornerRadiiForSize(
            width,
            height,
            cornerRadiusOrRadii && typeof cornerRadiusOrRadii === 'object'
              ? cornerRadiusOrRadii
              : figmaCornerRadiiValues(node),
          );
      if (align === 'INSIDE') {
        shapeX = inset;
        shapeY = inset;
        shapeWidth = Math.max(width - (inset * 2), 0.01);
        shapeHeight = Math.max(height - (inset * 2), 0.01);
        if (shapeCornerGeometry && typeof shapeCornerGeometry === 'object') {
          shapeCornerGeometry = {
            topLeft: Math.max((shapeCornerGeometry.topLeft || 0) - inset, 0),
            topRight: Math.max((shapeCornerGeometry.topRight || 0) - inset, 0),
            bottomRight: Math.max((shapeCornerGeometry.bottomRight || 0) - inset, 0),
            bottomLeft: Math.max((shapeCornerGeometry.bottomLeft || 0) - inset, 0),
          };
        }
      } else if (align === 'OUTSIDE') {
        shapeX = -inset;
        shapeY = -inset;
        shapeWidth = Math.max(width + (inset * 2), 0.01);
        shapeHeight = Math.max(height + (inset * 2), 0.01);
        if (shapeCornerGeometry && typeof shapeCornerGeometry === 'object') {
          shapeCornerGeometry = {
            topLeft: (shapeCornerGeometry.topLeft || 0) + inset,
            topRight: (shapeCornerGeometry.topRight || 0) + inset,
            bottomRight: (shapeCornerGeometry.bottomRight || 0) + inset,
            bottomLeft: (shapeCornerGeometry.bottomLeft || 0) + inset,
          };
        }
      }
      return sceneDocumentShapeMarkupAt(
        shapeKind,
        shapeX,
        shapeY,
        shapeWidth,
        shapeHeight,
        shapeCornerGeometry,
        ` fill="none" stroke="${escapeHtml(strokeColor)}" stroke-width="${roundMetric(strokeWidth)}"${dashAttr}`,
      );
    }

    function sceneDocumentFilterMarkup(node, scopeId, renderBounds) {
      const effects = visibleShadowEffects(node);
      if (!effects.length || !renderBounds) {
        return { defsMarkup: '', filterAttr: '' };
      }
      const filterId = `${scopeId}-filter`;
      const primitives = [];
      const mergeNodes = [];

      effects.forEach((effect, index) => {
        const effectId = `${filterId}-effect-${index}`;
        let currentInput = 'SourceAlpha';
        const spread = Number(effect.spread) || 0;
        if (Math.abs(spread) > 0.01) {
          const spreadResult = `${effectId}-spread`;
          primitives.push(`<feMorphology in="${currentInput}" operator="${spread >= 0 ? 'dilate' : 'erode'}" radius="${roundMetric(Math.abs(spread))}" result="${spreadResult}"></feMorphology>`);
          currentInput = spreadResult;
        }

        const dx = roundMetric(Number(effect.offset?.x) || 0);
        const dy = roundMetric(Number(effect.offset?.y) || 0);
        if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
          const offsetResult = `${effectId}-offset`;
          primitives.push(`<feOffset in="${currentInput}" dx="${dx}" dy="${dy}" result="${offsetResult}"></feOffset>`);
          currentInput = offsetResult;
        }

        const blurRadius = Math.max(Number(effect.radius) || 0, 0);
        if (blurRadius > 0.01) {
          const blurResult = `${effectId}-blur`;
          primitives.push(`<feGaussianBlur in="${currentInput}" stdDeviation="${roundMetric(blurRadius * 0.5)}" result="${blurResult}"></feGaussianBlur>`);
          currentInput = blurResult;
        }

        if (effect.type === 'INNER_SHADOW') {
          const innerMask = `${effectId}-inner-mask`;
          primitives.push(`<feComposite in="${currentInput}" in2="SourceAlpha" operator="arithmetic" k2="-1" k3="1" result="${innerMask}"></feComposite>`);
          const innerColor = `${effectId}-color`;
          primitives.push(`<feFlood flood-color="${escapeHtml(effect.color)}" result="${innerColor}"></feFlood>`);
          const innerShadow = `${effectId}-shadow`;
          primitives.push(`<feComposite in="${innerColor}" in2="${innerMask}" operator="in" result="${innerShadow}"></feComposite>`);
          mergeNodes.push(`<feMergeNode in="${innerShadow}"></feMergeNode>`);
          return;
        }

        const shadowColor = `${effectId}-color`;
        primitives.push(`<feFlood flood-color="${escapeHtml(effect.color)}" result="${shadowColor}"></feFlood>`);
        const shadowResult = `${effectId}-shadow`;
        primitives.push(`<feComposite in="${shadowColor}" in2="${currentInput}" operator="in" result="${shadowResult}"></feComposite>`);
        mergeNodes.unshift(`<feMergeNode in="${shadowResult}"></feMergeNode>`);
      });

      if (!mergeNodes.length) {
        return { defsMarkup: '', filterAttr: '' };
      }

      mergeNodes.splice(Math.max(mergeNodes.length - visibleShadowEffects(node).filter((effect) => effect.type === 'INNER_SHADOW').length, 0), 0, '<feMergeNode in="SourceGraphic"></feMergeNode>');

      return {
        defsMarkup: `
          <filter
            id="${filterId}"
            x="${roundMetric(renderBounds.x)}"
            y="${roundMetric(renderBounds.y)}"
            width="${roundMetric(renderBounds.width)}"
            height="${roundMetric(renderBounds.height)}"
            filterUnits="userSpaceOnUse"
            color-interpolation-filters="sRGB"
          >
            ${primitives.join('')}
            <feMerge>${mergeNodes.join('')}</feMerge>
          </filter>
        `,
        filterAttr: ` filter="url(#${filterId})"`,
      };
    }

    function sceneDocumentImagePaintMarkup(node, paint, shapeKind, width, height, scopeId) {
      const href = data.imageMap?.[paint?.imageRef || paint?.imageHash];
      if (!href) {
        return { defsMarkup: '', bodyMarkup: '' };
      }
      const shapeClipId = `${scopeId}-shape`;
      const cornerGeometry = shapeKind === 'ellipse' ? 0 : figmaCornerRadiiValues(node);
      const shapeClipMarkup = `<clipPath id="${shapeClipId}">${sceneDocumentShapeMarkup(shapeKind, width, height, cornerGeometry)}</clipPath>`;
      const opacity = typeof paint.opacity === 'number'
        ? Math.max(Math.min(paint.opacity, 1), 0)
        : 1;
      if (paint.imageScaleMode === 'TILE') {
        const tileScale = Math.max(paint.scale || 1, 0.05);
        const tileWidth = Math.max((paint.originalImageWidth || width || 1) * tileScale, 1);
        const tileHeight = Math.max((paint.originalImageHeight || height || 1) * tileScale, 1);
        const patternId = `${scopeId}-pattern`;
        return {
          defsMarkup: `
            ${shapeClipMarkup}
            <pattern id="${patternId}" patternUnits="userSpaceOnUse" width="${roundMetric(tileWidth)}" height="${roundMetric(tileHeight)}">
              <image href="${escapeHtml(href)}" x="0" y="0" width="${roundMetric(tileWidth)}" height="${roundMetric(tileHeight)}" preserveAspectRatio="none"></image>
            </pattern>
          `,
          bodyMarkup: sceneDocumentShapeMarkup(shapeKind, width, height, cornerGeometry, ` fill="url(#${patternId})" opacity="${opacity}" clip-path="url(#${shapeClipId})"`),
        };
      }
      const imageRect = paint.imageScaleMode === 'STRETCH'
        ? stretchImagePaintRect(paint, width, height)
        : { x: 0, y: 0, width, height };
      return {
        defsMarkup: shapeClipMarkup,
        bodyMarkup: `
          <image
            href="${escapeHtml(href)}"
            x="${roundMetric(imageRect.x)}"
            y="${roundMetric(imageRect.y)}"
            width="${roundMetric(imageRect.width)}"
            height="${roundMetric(imageRect.height)}"
            preserveAspectRatio="${imagePreserveAspectRatio(paint.imageScaleMode)}"
            clip-path="url(#${shapeClipId})"
            opacity="${opacity}"
          ></image>
        `,
      };
    }

    function sceneDocumentCanvasPaintEntry(node) {
      const maskNode = node && !node.originInstanceId ? activeMaskNode(node) : null;
      if (!boxRenderableNode(node) || nodeActsAsRenderMask(node) || maskNode) {
        return null;
      }
      const visibleRect = visibleRectForNode(node);
      if (!visibleRect) {
        return null;
      }
      const fills = visibleRenderablePaints(node.fills || []).filter((paint) => paint?.type === 'IMAGE');
      if (!fills.length || !SCENE_DOCUMENT_DRAW_BOX_IMAGES_ON_CANVAS) {
        return null;
      }
      return {
        node,
        fills,
        strokePaint: null,
        worldRect: visibleRect,
        width: sceneDocumentNodeLocalWidth(node),
        height: sceneDocumentNodeLocalHeight(node),
        shapeKind: gpuPaintedShapeKind(node) === 'ellipse' ? 'ellipse' : 'rect',
        clipRect: sceneDocumentLocalClipRect(node),
      };
    }

    function sceneDocumentBitmapRecord(url) {
      if (!url) {
        return null;
      }
      const cached = sceneDocumentBitmapCache.get(url);
      if (cached) {
        return cached;
      }
      const record = {
        error: false,
        image: null,
        pending: null,
      };
      sceneDocumentBitmapCache.set(url, record);
      return record;
    }

    function sceneDocumentCanvasFillStyle(ctx, node, paint, width, height, fallbackColor) {
      if (!paint) {
        return fallbackColor;
      }
      if (paint.type === 'SOLID') {
        return paint.color || fallbackColor;
      }
      if (paint.type === 'GRADIENT_LINEAR') {
        const attrs = linearGradientAttrs(paint);
        const gradient = ctx.createLinearGradient(
          (attrs.x1 || 0) * width,
          (attrs.y1 || 0) * height,
          (attrs.x2 || 0) * width,
          (attrs.y2 || 0) * height,
        );
        for (const stop of paint.stops || []) {
          gradient.addColorStop(Math.max(0, Math.min(stop?.position ?? 0, 1)), stop?.color || fallbackColor);
        }
        return gradient;
      }
      if (paint.type === 'GRADIENT_RADIAL') {
        const attrs = radialGradientAttrs(paint);
        const radius = Math.max(Math.max(width, height) * Math.max(attrs.r || 0.5, 0.001), 0.01);
        const gradient = ctx.createRadialGradient(
          (attrs.cx || 0.5) * width,
          (attrs.cy || 0.5) * height,
          0,
          (attrs.cx || 0.5) * width,
          (attrs.cy || 0.5) * height,
          radius,
        );
        for (const stop of paint.stops || []) {
          gradient.addColorStop(Math.max(0, Math.min(stop?.position ?? 0, 1)), stop?.color || fallbackColor);
        }
        return gradient;
      }
      return fallbackColor;
    }

    function sceneDocumentMaskBundle(maskNode, scopeId) {
      if (!maskNode || maskNode.visible === false) {
        return { defsMarkup: '', bodyMarkup: '' };
      }
      if (hasVectorData(maskNode) && !boxBackedVectorNode(maskNode)) {
        const fillBundle = renderPaintedPaths(
          maskNode,
          maskNode.vectorPaths || [],
          maskNode.fills || [],
          `${scopeId}-fill`,
          'rgba(0, 0, 0, 1)',
          true,
        );
        const strokeBundle = renderStrokedPaths(
          maskNode,
          maskNode.strokeVectorPaths || [],
          maskNode.strokes || [],
          `${scopeId}-stroke`,
          'rgba(0, 0, 0, 1)',
        );
        return {
          defsMarkup: `${fillBundle.defsMarkup}${strokeBundle.defsMarkup}`,
          bodyMarkup: `${fillBundle.bodyMarkup}${strokeBundle.bodyMarkup}`,
        };
      }

      const width = Math.max(Number(maskNode.width) || 0, 1);
      const height = Math.max(Number(maskNode.height) || 0, 1);
      const shapeKind = gpuPaintedShapeKind(maskNode) === 'ellipse' ? 'ellipse' : 'rect';
      const cornerRadius = shapeKind === 'ellipse' ? 0 : (gpuUniformCornerRadius(maskNode) || 0);
      const body = [];
      const hasMaskFill = visibleRenderablePaints(maskNode.fills || []).length > 0;
      const strokePaint = visibleSolidPaint(maskNode.strokes || []);
      if (hasMaskFill || (!strokePaint && boxRenderableNode(maskNode))) {
        body.push(sceneDocumentShapeMarkup(
          shapeKind,
          width,
          height,
          cornerRadius,
          ' fill="rgba(0, 0, 0, 1)"',
        ));
      }
      if (strokePaint) {
        const weights = strokeSideWeights(maskNode);
        const sides = [weights.top, weights.right, weights.bottom, weights.left].map((value) => Math.max(value || 0, 0));
        const uniform = sides.every((value) => Math.abs(value - sides[0]) < 0.001);
        if (uniform && sides[0] > 0) {
          body.push(sceneDocumentShapeMarkup(
            shapeKind,
            width,
            height,
            cornerRadius,
            ` fill="none" stroke="rgba(0, 0, 0, 1)" stroke-width="${roundMetric(sides[0])}"`,
          ));
        } else if (shapeKind !== 'ellipse') {
          if (sides[0] > 0) {
            body.push(`<rect x="0" y="0" width="${roundMetric(width)}" height="${roundMetric(sides[0])}" fill="rgba(0, 0, 0, 1)"></rect>`);
          }
          if (sides[1] > 0) {
            body.push(`<rect x="${roundMetric(width - sides[1])}" y="0" width="${roundMetric(sides[1])}" height="${roundMetric(height)}" fill="rgba(0, 0, 0, 1)"></rect>`);
          }
          if (sides[2] > 0) {
            body.push(`<rect x="0" y="${roundMetric(height - sides[2])}" width="${roundMetric(width)}" height="${roundMetric(sides[2])}" fill="rgba(0, 0, 0, 1)"></rect>`);
          }
          if (sides[3] > 0) {
            body.push(`<rect x="0" y="0" width="${roundMetric(sides[3])}" height="${roundMetric(height)}" fill="rgba(0, 0, 0, 1)"></rect>`);
          }
        }
      }
      return {
        defsMarkup: '',
        bodyMarkup: body.join(''),
      };
    }

    function sceneDocumentWrappedTextLines(node) {
      const text = renderedTextContent(node);
      const paragraphs = text.split(/\r?\n/);
      const autoResize = String(node?.textAutoResize || '').toUpperCase();
      if (!sceneDocumentTextMeasureContext || autoResize === 'WIDTH_AND_HEIGHT') {
        return paragraphs.length ? paragraphs : [''];
      }
      refreshSceneDocumentFonts();
      const fontFamily = sceneFontFamilyCssValue(node?.fontFamily);
      const fontSize = Math.max(node?.fontSize || 14, 1);
      const letterSpacingPx = Number.parseFloat(letterSpacingCss(node)) || 0;
      const fontWeight = fontWeightValue(node?.fontStyle);
      const fontStyle = textFontStyle(node?.fontStyle);
      sceneDocumentTextMeasureContext.font = `${fontStyle} normal ${fontWeight} ${fontSize}px ${fontFamily}`;
      if ('direction' in sceneDocumentTextMeasureContext) {
        sceneDocumentTextMeasureContext.direction = textDirectionForNode(node);
      }
      const maxWidth = Math.max(node?.width || 1, 1);
      const lines = [];
      for (const paragraph of paragraphs) {
        if (!paragraph) {
          lines.push('');
          continue;
        }
        const tokens = paragraph
          .split(/(\s+)/)
          .filter((token) => token.length)
          .flatMap((token) => (
            /^\s+$/.test(token)
              ? [token]
              : token.split(/(?<=-)/).filter((part) => part.length)
          ));
        let current = '';
        for (const token of tokens) {
          const candidate = `${current}${token}`;
          if (
            current
            && !/^\s+$/.test(token)
            && sceneTextLineWidth(sceneDocumentTextMeasureContext, candidate, letterSpacingPx) > maxWidth
          ) {
            lines.push(current.trimEnd());
            current = token.trimStart();
          } else {
            current = candidate;
          }
        }
        lines.push(current.trimEnd());
      }
      return lines.length ? lines : [''];
    }

    function sceneDocumentAncestorLocalClipRect(node) {
      if (!node) {
        return null;
      }
      const origin = sceneDocumentNodeRenderOrigin(node);
      let rect = null;
      for (const clipRect of effectiveClipRects(node)) {
        const localRect = {
          x: roundMetric((clipRect.x || 0) - (origin.x || 0)),
          y: roundMetric((clipRect.y || 0) - (origin.y || 0)),
          width: roundMetric(Math.max(clipRect.width || 0, 0.01)),
          height: roundMetric(Math.max(clipRect.height || 0, 0.01)),
        };
        rect = rect ? intersectRects(rect, localRect) : localRect;
        if (!rect) {
          return null;
        }
      }
      return rect;
    }

    function sceneDocumentPartialTextNodeBudget(options = {}) {

    function sceneDocumentPartialTextWarmupSignature(sceneNodes = []) {
      let idHash = 2166136261;
      let count = 0;
      for (const sceneNode of sceneNodes || []) {
        const node = sceneNode?.sourceNode || sceneNode;
        if (!node || (sceneNode?.renderClass || documentRenderClass(node)) !== 'text') {
          continue;
        }
        count += 1;
        const id = sceneDocumentNodeId(sceneNode);
        for (let index = 0; index < id.length; index += 1) {
          idHash ^= id.charCodeAt(index);
          idHash = Math.imul(idHash, 16777619) >>> 0;
        }
      }
      return [
        state.pageId || '',
        documentContentRevision,
        sceneDocumentFontState.revision,
        count,
        idHash.toString(36),
      ].join('|');
    }

    function sceneDocumentNodeRasterScale(bounds, previousScale = 0) {
      if (!bounds) {
        return 1;
      }
      // Match the current zoom so GPU-doc node-images stay sharp when zoomed in
      // (they're drawn as textures; without the zoom factor they blur at high
      // zoom). Capped to bound texture size; only the GPU-document path uses it.
      const zoomFactor = Math.max(Number(state.viewport.scale) || 1, 1);
      const desiredRaw = Math.min(sceneDocumentRasterScale(bounds) * zoomFactor, 4);
      const desiredScale = roundMetric(Math.min(Math.max(Math.round(desiredRaw * 2) / 2, 1), SCENE_TEXT_ATLAS_MAX_SCALE));
      const currentScale = Math.max(Number(previousScale) || 0, 0);
      if (!(currentScale > 0)) {
        return desiredScale;
      }
      const stepBuffer = 0.25;
      const lower = Math.max(Math.min(currentScale - stepBuffer, currentScale * (1 - SCENE_DOCUMENT_RASTER_SCALE_HYSTERESIS)), 1);
      const upper = Math.min(Math.max(currentScale + stepBuffer, currentScale * (1 + SCENE_DOCUMENT_RASTER_SCALE_HYSTERESIS)), SCENE_TEXT_ATLAS_MAX_SCALE);
      if (desiredRaw >= lower && desiredRaw <= upper) {
        return roundMetric(Math.min(currentScale, SCENE_TEXT_ATLAS_MAX_SCALE));
      }
      return desiredScale;
    }

    function sceneDocumentGpuPrimitiveVersion(sceneNode, node, index, suffix = '') {
      const sourceId = node?.id || sceneNode?.sourceId || sceneNode?.id || index || '';
      return [
        state.pageId || '',
        documentContentRevision,
        sceneDocumentAssetRevision,
        sceneDocumentFontState.revision,
        sceneDocumentGeometryHostVersion || '',
        sourceId,
        Math.round(Number(index) || 0),
        suffix,
      ].join(':');
    }

    function sceneDocumentRasterCanvasPaintedRect(documentSnapshot) {
      if (
        !documentSnapshot?.bounds ||
        !el.sceneDocumentCanvas ||
        !sceneDocumentRasterState.canvasReady ||
        sceneDocumentRasterState.drawnPageId !== documentSnapshot.pageId ||
        !(el.sceneDocumentCanvas.width > 0) ||
        !(el.sceneDocumentCanvas.height > 0)
      ) {
        return null;
      }
      const worldRect = currentSceneDocumentViewportWorldRect(0);
      if (!worldRect || !(worldRect.width > 0) || !(worldRect.height > 0)) {
        return null;
      }
      const stageRect = el.sceneStage?.getBoundingClientRect?.();
      const canvasCssWidth = el.sceneDocumentCanvas.clientWidth || stageRect?.width || 1;
      const canvasCssHeight = el.sceneDocumentCanvas.clientHeight || stageRect?.height || 1;
      const revision = [
        sceneDocumentRasterState.canvasRevision,
        roundMetric(sceneDocumentRasterState.drawnViewportScale || 0),
        roundMetric(sceneDocumentRasterState.drawnViewportPanX || 0),
        roundMetric(sceneDocumentRasterState.drawnViewportPanY || 0),
        el.sceneDocumentCanvas.width,
        el.sceneDocumentCanvas.height,
      ].join(':');
      return {
        x: 0,
        y: 0,
        w: roundMetric(canvasCssWidth),
        h: roundMetric(canvasCssHeight),
        drawOrder: 1,
        fillKind: 'image',
        imageId: SCENE_DOCUMENT_RASTER_IMAGE_ID,
        screenSpace: true,
        imageSourceKey: `scene-document-canvas:${documentSnapshot.pageId}:${revision}`,
        imageSource: {
          canvas: el.sceneDocumentCanvas,
          revision: sceneDocumentRasterState.canvasRevision,
          width: el.sceneDocumentCanvas.width,
          height: el.sceneDocumentCanvas.height,
          flipY: false,
        },
        imageOpacity: 1,
        uvMin: [0, 0],
        uvMax: [1, 1],
        strokeColor: [0, 0, 0, 0],
        strokeWidth: 0,
        cornerRadius: 0,
        sourceVersion: `${documentSnapshot.pageId || state.pageId || ''}:${revision}:document-canvas-raster`,
        cacheVersion: `${documentSnapshot.pageId || state.pageId || ''}:${revision}:document-canvas-raster`,
        approximation: 'fullPageRasterCanvasEquivalence',
      };
    }

    function sceneDocumentRasterImagePaintedRect(documentSnapshot) {
      if (
        !documentSnapshot?.bounds ||
        !sceneDocumentRasterState.image ||
        sceneDocumentRasterState.pageId !== documentSnapshot.pageId ||
        !sceneDocumentRasterState.markup
      ) {
        return null;
      }
      const stageRect = el.sceneStage?.getBoundingClientRect?.();
      const canvasCssWidth = el.sceneDocumentCanvas?.clientWidth || stageRect?.width || 1;
      const canvasCssHeight = el.sceneDocumentCanvas?.clientHeight || stageRect?.height || 1;
      if (!(canvasCssWidth > 0) || !(canvasCssHeight > 0)) {
        return null;
      }
      const insets = canvasChromeInsets();
      const screenRect = rectInViewportSpace(
        documentSnapshot.bounds,
        documentSnapshot.bounds,
        state.viewport.scale,
        state.viewport.panX + insets.left,
        state.viewport.panY + insets.top,
      );
      if (!screenRect || !(screenRect.width > 0) || !(screenRect.height > 0)) {
        return null;
      }
      const visibleX = Math.max(screenRect.x, 0);
      const visibleY = Math.max(screenRect.y, 0);
      const visibleRight = Math.min(screenRect.x + screenRect.width, canvasCssWidth);
      const visibleBottom = Math.min(screenRect.y + screenRect.height, canvasCssHeight);
      const visibleWidth = Math.max(visibleRight - visibleX, 0);
      const visibleHeight = Math.max(visibleBottom - visibleY, 0);
      if (!(visibleWidth > 0) || !(visibleHeight > 0)) {
        return null;
      }
      const sourceWidth = sceneDocumentRasterState.image.naturalWidth || sceneDocumentRasterState.image.width || 1;
      const sourceHeight = sceneDocumentRasterState.image.naturalHeight || sceneDocumentRasterState.image.height || 1;
      const uvMinX = utils.clamp((visibleX - screenRect.x) / Math.max(screenRect.width, 1), 0, 1);
      const uvMinY = utils.clamp((visibleY - screenRect.y) / Math.max(screenRect.height, 1), 0, 1);
      const uvMaxX = utils.clamp((visibleRight - screenRect.x) / Math.max(screenRect.width, 1), 0, 1);
      const uvMaxY = utils.clamp((visibleBottom - screenRect.y) / Math.max(screenRect.height, 1), 0, 1);
      const revision = [
        sceneDocumentRasterState.cacheKey || '',
        sceneDocumentRasterState.markupSignature || '',
        roundMetric(sceneDocumentRasterState.rasterScale || 0),
        roundMetric(state.viewport.scale || 0),
        roundMetric(state.viewport.panX + insets.left),
        roundMetric(state.viewport.panY + insets.top),
        roundMetric(canvasCssWidth),
        roundMetric(canvasCssHeight),
        sourceWidth,
        sourceHeight,
      ].join(':');
      return {
        x: roundMetric(visibleX),
        y: roundMetric(visibleY),
        w: roundMetric(visibleWidth),
        h: roundMetric(visibleHeight),
        drawOrder: 1,
        fillKind: 'image',
        imageId: SCENE_DOCUMENT_RASTER_IMAGE_ID,
        screenSpace: true,
        imageSourceKey: `scene-document-raster-image:${documentSnapshot.pageId}:${revision}`,
        imageSource: {
          image: sceneDocumentRasterState.image,
          revision,
          width: sourceWidth,
          height: sourceHeight,
          // SVG raster images and quad UVs share top-down row ordering.
          flipY: false,
        },
        imageOpacity: 1,
        uvMin: [uvMinX, uvMinY],
        uvMax: [uvMaxX, uvMaxY],
        strokeColor: [0, 0, 0, 0],
        strokeWidth: 0,
        cornerRadius: 0,
        sourceVersion: `${documentSnapshot.pageId || state.pageId || ''}:${revision}:document-raster-image`,
        cacheVersion: `${documentSnapshot.pageId || state.pageId || ''}:${revision}:document-raster-image`,
        approximation: 'fullPageRasterImageEquivalence',
      };
    }

    function sceneDocumentRasterPaintedRect(documentSnapshot) {
      const imageRect = sceneDocumentRasterImagePaintedRect(documentSnapshot);
      if (imageRect) {
        return imageRect;
      }
      return null;
    }

    function sceneDocumentPartialGpuSignature(sceneNodes = [], options = {}) {

    function sceneDocumentAssetRecord(url) {
      if (!url) {
        return null;
      }
      const cached = sceneDocumentAssetCache.get(url);
      if (cached) {
        return cached;
      }
      const record = {
        embeddedHref: '',
        error: false,
        pending: null,
        objectUrl: '',
      };
      sceneDocumentAssetCache.set(url, record);
      return record;
    }

    function sceneDocumentAssetsPending() {
      for (const record of sceneDocumentAssetCache.values()) {
        if (record && !record.embeddedHref && !record.error) {
          return true;
        }
      }
      return false;
    }

    function sceneDocumentEntryNeedsSupplementalImage(entry) {
      return !!(entry?.fills || []).some((paint) => {
        if (paint?.type !== 'IMAGE') {
          return false;
        }
        const href = data.imageMap?.[paint.imageRef || paint.imageHash];
        if (!href) {
          return false;
        }
        const assetRecord = sceneDocumentAssetRecord(href);
        return !assetRecord?.embeddedHref;
      });
    }

    function sceneDocumentTileCanStartRaster(imageKey) {
      return !!(
        imageKey &&
        !sceneDocumentTileImageCache.has(imageKey) &&
        !sceneDocumentTilePending.has(imageKey) &&
        sceneDocumentTilePending.size < CONST.SCENE_DOC_TILE_MAX_CONCURRENT_RASTERS
      );
    }

    function sceneDocumentNodeId(sceneNode) {
      const node = sceneNode?.sourceNode || sceneNode;
      return node?.id || sceneNode?.sourceId || sceneNode?.id || '';
    }

    function sceneDocumentNodeHasRenderableVisual(node) {
      if (!node || node.visible === false || nodeActsAsRenderMask(node)) {
        return false;
      }
      if (node.type === 'TEXT') {
        return !!renderedTextContent(node);
      }
      if (node.type === 'LINE') {
        return visibleRenderablePaints(node.strokes || []).length > 0;
      }
      if (documentRenderClass(node) === 'vector') {
        return (
          visibleRenderablePaints(node.fills || []).length > 0 ||
          visibleRenderablePaints(node.strokes || []).length > 0 ||
          (node.effects || []).some((effect) => effect?.visible !== false)
        );
      }
      return !!boxRenderableNode(node);
    }

    function sceneDocumentUncoveredTileNodeCount(buckets, rect, options = {}) {

    function sceneDocumentTileDenseEmpty(imageKey) {
      if (!imageKey || !sceneDocumentTileDensePlaceholder.has(imageKey)) {
        return false;
      }
      const cached = sceneDocumentTileImageCache.get(imageKey);
      return cached === CONST.SCENE_DOC_TILE_EMPTY_IMAGE || cached?.empty === true;
    }

    function sceneDocumentTileDenseReason(imageKey) {
      return sceneDocumentTileDensePlaceholder.get(imageKey)?.reason || '';
    }

    function sceneDocumentTileDenseReasonIsGpuCovered(reason) {
      return String(reason || '').startsWith('gpu-covered');
    }

    function sceneDocumentTileReasonCanStayEmpty(reason, visible = false) {
      const normalizedReason = String(reason || '');
      if (!visible) {
        return true;
      }
      return sceneDocumentTileDenseReasonIsGpuCovered(normalizedReason);
    }

    function sceneDocumentTileMaxDeferredNodeCount(entry = {}) {

    function sceneDocumentTileCellKey(imageKey) {
      return String(imageKey || '').split('|').slice(0, 3).join('|');
    }

    function sceneDocumentTileCoordKey(imageKey) {
      const parts = String(imageKey || '').split('|');
      return parts.length >= 3 ? `${parts[0] || ''}|${parts[2] || ''}` : '';
    }

    function sceneDocumentTileCacheRecordImage(record) {
      if (!record || record === CONST.SCENE_DOC_TILE_EMPTY_IMAGE || record.empty) {
        return null;
      }
      if (record.bitmap) {
        return record.bitmap;
      }
      const image = record.image;
      if (!image) {
        return null;
      }
      if ('complete' in image && image.complete === false) {
        return null;
      }
      const width = Number(image.naturalWidth) || Number(image.width) || 0;
      const height = Number(image.naturalHeight) || Number(image.height) || 0;
      return width > 0 && height > 0 ? image : null;
    }

    function sceneDocumentTileCacheRecordImageSize(record, image) {
      const source = image || sceneDocumentTileCacheRecordImage(record);
      return {
        width: Math.max(Number(source?.naturalWidth) || Number(source?.width) || 1, 1),
        height: Math.max(Number(source?.naturalHeight) || Number(source?.height) || 1, 1),
      };
    }

    function sceneDocumentTileOverlapArea(left, right) {
      if (!left || !right) {
        return 0;
      }
      const leftX = Number(left.x) || 0;
      const leftY = Number(left.y) || 0;
      const leftRight = leftX + Math.max(Number(left.width ?? left.w) || 0, 0);
      const leftBottom = leftY + Math.max(Number(left.height ?? left.h) || 0, 0);
      const rightX = Number(right.x) || 0;
      const rightY = Number(right.y) || 0;
      const rightRight = rightX + Math.max(Number(right.width ?? right.w) || 0, 0);
      const rightBottom = rightY + Math.max(Number(right.height ?? right.h) || 0, 0);
      return Math.max(Math.min(leftRight, rightRight) - Math.max(leftX, rightX), 0)
        * Math.max(Math.min(leftBottom, rightBottom) - Math.max(leftY, rightY), 0);
    }

    function sceneDocumentTileFallbackCoverage(imageKey, tileRect = null) {
      if (!imageKey || !tileRect) {
        return 0;
      }
      const targetPageId = String(imageKey || '').split('|')[0] || '';
      const targetArea = Math.max((Number(tileRect.width ?? tileRect.w) || 0) * (Number(tileRect.height ?? tileRect.h) || 0), 1);
      let coveredArea = 0;
      let checkedRecords = 0;
      for (const [key, record] of sceneDocumentTileImageCache) {
        if (key === imageKey || record === CONST.SCENE_DOC_TILE_EMPTY_IMAGE || record?.empty) {
          continue;
        }
        if (targetPageId && record?.pageId && record.pageId !== targetPageId) {
          continue;
        }
        const image = sceneDocumentTileCacheRecordImage(record);
        if (!image || !record?.rect) {
          continue;
        }
        const overlapArea = sceneDocumentTileOverlapArea(tileRect, record.rect);
        if (overlapArea <= 0) {
          continue;
        }
        coveredArea += overlapArea;
        checkedRecords += 1;
        if (coveredArea / targetArea >= 0.995 || checkedRecords >= CONST.SCENE_DOC_TILE_FALLBACK_MAX_RECORDS) {
          break;
        }
      }
      return Math.min(coveredArea / targetArea, 1);
    }

    function sceneDocumentTileFallbackRecord(imageKey, tileRect = null) {
      const exactCellKey = sceneDocumentTileCellKey(imageKey);
      const exactLastKey = exactCellKey ? sceneDocumentTileCellLast.get(exactCellKey) : '';
      if (exactLastKey && exactLastKey !== imageKey) {
        const exactRecord = sceneDocumentTileImageCache.get(exactLastKey);
        const exactImage = sceneDocumentTileCacheRecordImage(exactRecord);
        if (exactImage) {
          exactRecord.lastUsedAt = Date.now();
          return exactRecord;
        }
      }
      const coordKey = sceneDocumentTileCoordKey(imageKey);
      const coordLastKey = coordKey ? sceneDocumentTileCellLast.get(coordKey) : '';
      if (coordLastKey && coordLastKey !== imageKey && coordLastKey !== exactLastKey) {
        const coordRecord = sceneDocumentTileImageCache.get(coordLastKey);
        const coordImage = sceneDocumentTileCacheRecordImage(coordRecord);
        if (coordImage) {
          coordRecord.lastUsedAt = Date.now();
          return coordRecord;
        }
      }
      if (tileRect) {
        const targetPageId = String(imageKey || '').split('|')[0] || '';
        const targetArea = Math.max((Number(tileRect.width ?? tileRect.w) || 0) * (Number(tileRect.height ?? tileRect.h) || 0), 1);
        let bestRecord = null;
        let bestScore = 0;
        for (const [key, record] of sceneDocumentTileImageCache) {
          if (key === imageKey || record === CONST.SCENE_DOC_TILE_EMPTY_IMAGE || record?.empty) {
            continue;
          }
          if (targetPageId && record?.pageId && record.pageId !== targetPageId) {
            continue;
          }
          const image = sceneDocumentTileCacheRecordImage(record);
          if (!image || !record?.rect) {
            continue;
          }
          const overlapArea = sceneDocumentTileOverlapArea(tileRect, record.rect);
          if (overlapArea <= 0) {
            continue;
          }
          const score = overlapArea / targetArea;
          if (score > bestScore) {
            bestScore = score;
            bestRecord = record;
          }
        }
        if (bestRecord && bestScore >= CONST.SCENE_DOC_TILE_FALLBACK_MIN_OVERLAP) {
          bestRecord.lastUsedAt = Date.now();
          return bestRecord;
        }
      }
      return null;
    }

    function sceneDocumentTileFallbackImage(imageKey, tileRect = null) {
      return sceneDocumentTileCacheRecordImage(sceneDocumentTileFallbackRecord(imageKey, tileRect));
    }

    function sceneDocumentTileExactReadyImage(imageKey) {
      const hit = sceneDocumentTileImageCache.get(imageKey);
      if (hit === CONST.SCENE_DOC_TILE_EMPTY_IMAGE || hit?.empty) {
        return CONST.SCENE_DOC_TILE_EMPTY_IMAGE;
      }
      const image = sceneDocumentTileCacheRecordImage(hit);
      if (image) {
        hit.lastUsedAt = Date.now();
        return image;
      }
      return null;
    }

    function sceneDocumentTileHasRealImage(imageKey, tileRect = null) {
      const hit = sceneDocumentTileExactReadyImage(imageKey);
      if (hit && hit !== CONST.SCENE_DOC_TILE_EMPTY_IMAGE) {
        return true;
      }
      return sceneDocumentTileFallbackCoverage(imageKey, tileRect) >= CONST.SCENE_DOC_TILE_FALLBACK_SKIP_PLACEHOLDER_COVERAGE;
    }

    function sceneDocumentTileReadyImage(imageKey, tileRect = null, options = {}) {

    function sceneDocumentTilesHaveDrawableImages(snap = sceneDocumentTileSnapshot, options = {}) {

    function sceneDocumentTileSnapshotHasVisibleDensePlaceholder(snap = sceneDocumentTileSnapshot) {
      if (!snap || !Array.isArray(snap.tiles) || !snap.tiles.length || !sceneDocumentTileDensePlaceholder.size) {
        return false;
      }
      return snap.tiles.some((tile) => (
        tile?.visible !== false &&
        tile?.imageKey &&
        sceneDocumentTileDensePlaceholder.has(tile.imageKey)
      ));
    }

    function sceneDocumentTileSnapshotHasVisibleMissingTile(snap = sceneDocumentTileSnapshot) {
      if (!snap || !Array.isArray(snap.tiles) || !snap.tiles.length) {
        return false;
      }
      return snap.tiles.some((tile) => (
        tile?.visible !== false &&
        tile?.imageKey &&
        !sceneDocumentTileReadyImage(tile.imageKey, tile.rect)
      ));
    }

    function sceneDocumentTileSnapshotHasVisibleUncoveredMissingTile(snap = sceneDocumentTileSnapshot) {
      if (!snap || !Array.isArray(snap.tiles) || !snap.tiles.length) {
        return false;
      }
      return snap.tiles.some((tile) => {
        if (tile?.visible === false || !tile?.imageKey) {
          return false;
        }
        const readyImage = sceneDocumentTileReadyImage(tile.imageKey, tile.rect);
        if (readyImage && readyImage !== CONST.SCENE_DOC_TILE_EMPTY_IMAGE && !readyImage?.empty) {
          return false;
        }
        const uncoveredNodeCount = Number(tile.uncoveredNodeCount);
        if (Number.isFinite(uncoveredNodeCount) && uncoveredNodeCount > 0) {
          return true;
        }
        const densePlaceholder = sceneDocumentTileDensePlaceholder.get(tile.imageKey) || null;
        if (densePlaceholder) {
          const reason = String(densePlaceholder.reason || '');
          if (
            sceneDocumentTileDrawState.canvasReady &&
            sceneDocumentTileDrawState.pageId === snap.pageId &&
            !sceneDocumentTileReasonCanStayEmpty(reason, true)
          ) {
            return false;
          }
          return reason !== 'gpu-covered' && (Number(densePlaceholder.nodeCount) || 0) > 0;
        }
        return !sceneDocumentPartialGpuCoversRect(tile.rect);
      });
    }

    function sceneDocumentTilesHaveAnyRealImage(snap = sceneDocumentTileSnapshot, options = {}) {

    function sceneDocumentTileSnapshotSignature(snap = sceneDocumentTileSnapshot) {
      if (!snap || !Array.isArray(snap.tiles) || !snap.tiles.length) {
        return '';
      }
      const tileKeys = snap.tiles
        .map((tile) => `${tile.col},${tile.row}:${tile.imageKey || ''}`)
        .join(';');
      const dragPatch = snap.dragOriginPatch?.rect
        ? `${roundMetric(snap.dragOriginPatch.rect.x || 0)},${roundMetric(snap.dragOriginPatch.rect.y || 0)},${roundMetric(snap.dragOriginPatch.rect.width || 0)},${roundMetric(snap.dragOriginPatch.rect.height || 0)}`
        : '';
      return sceneDocumentRasterMarkupSignature([
        snap.pageId || '',
        snap.band ?? '',
        roundMetric(snap.bandScale || 0),
        roundMetric(snap.rasterScale || 0),
        roundMetric(snap.tilePageSize || 0),
        dragPatch,
        tileKeys,
      ].join('|'));
    }

    function sceneDocumentGpuReady(snapshot = gpuSceneSnapshot) {
      if (snapshot?.documentVisualReady !== true) {
        return false;
      }
      if (snapshot.pageId && state.pageId && snapshot.pageId !== state.pageId) {
        return false;
      }
      const cullRect = snapshot.documentViewportCullRect || snapshot.viewportCullRect;
      if (!cullRect) {
        return true;
      }
      const viewportWorldRect = currentSceneDocumentViewportWorldRect(0);
      if (!viewportWorldRect) {
        return false;
      }
      const epsilon = Math.max(2 / Math.max(Number(state.viewport.scale) || 1, 0.001), 0.5);
      return sceneDocumentRectContainsRect(cullRect, viewportWorldRect, epsilon);
    }

    function sceneDocumentActiveGpuPromotedNodeIds(snapshot = gpuSceneSnapshot) {
      if (
        !sceneDocumentPartialGpuPromotedNodeIds?.size ||
        snapshot?.documentPartialVisualReady !== true
      ) {
        return null;
      }
      if (snapshot.pageId && state.pageId && snapshot.pageId !== state.pageId) {
        return null;
      }
      const viewportWorldRect = currentSceneDocumentViewportWorldRect(0);
      const cullRect = snapshot.documentViewportCullRect || snapshot.viewportCullRect;
      if (!viewportWorldRect || !cullRect) {
        return null;
      }
      const epsilon = Math.max(2 / Math.max(Number(state.viewport.scale) || 1, 0.001), 0.5);
      return sceneDocumentRectContainsRect(cullRect, viewportWorldRect, epsilon)
        ? sceneDocumentPartialGpuPromotedNodeIds
        : null;
    }

    function sceneDocumentPartialGpuCoversRect(rect, snapshot = gpuSceneSnapshot) {
      if (
        !rect ||
        !sceneDocumentPartialGpuPromotedNodeIds?.size ||
        snapshot?.documentPartialVisualReady !== true ||
        snapshot?.documentPartialRasterSubstitutionReady !== true
      ) {
        return false;
      }
      if (snapshot.pageId && state.pageId && snapshot.pageId !== state.pageId) {
        return false;
      }
      const cullRect = snapshot.documentViewportCullRect || snapshot.viewportCullRect;
      if (!cullRect) {
        return false;
      }
      const epsilon = Math.max(2 / Math.max(Number(state.viewport.scale) || 1, 0.001), 0.5);
      return sceneDocumentRectContainsRect(cullRect, rect, epsilon);
    }

    function sceneDocumentTileGpuReady(snapshot = gpuSceneSnapshot) {
      const gpuStats = snapshot?.documentTileGpuStats || null;
      const currentTileSignature = sceneDocumentTileSnapshotSignature(sceneDocumentTileSnapshot);
      const viewportWorldRect = currentSceneDocumentViewportWorldRect(0);
      return !!(
        useDocumentTiles &&
        gpuStats?.allVisibleReady === true &&
        gpuStats?.promotionAllowed === true &&
        gpuStats?.signature &&
        gpuStats.signature === currentTileSignature &&
        viewportWorldRect &&
        sceneDocumentTileSnapshotCoversViewport(sceneDocumentTileSnapshot, viewportWorldRect, 0) &&
        sceneDocumentTilesHaveDrawableImages(sceneDocumentTileSnapshot, { visibleOnly: true }) &&
        Array.isArray(snapshot?.paintedRects) &&
        snapshot.paintedRects.some((entry) => entry?.canvasLayer === 'document' && entry?.imageSourceKey?.startsWith?.('scene-tile:'))
      );
    }

    function sceneDocumentMissingVisibleTileRects(snap = sceneDocumentTileSnapshot) {
      if (!snap || !Array.isArray(snap.tiles) || !snap.tiles.length) {
        return [];
      }
      const rects = [];
      for (const tile of snap.tiles) {
        if (tile?.visible === false || !tile?.rect) {
          continue;
        }
        const exactImage = sceneDocumentTileExactReadyImage(tile.imageKey);
        const densePlaceholder = sceneDocumentTileDensePlaceholder.has(tile.imageKey);
        if (!exactImage || exactImage === CONST.SCENE_DOC_TILE_EMPTY_IMAGE || exactImage?.empty || densePlaceholder) {
          rects.push(tile.rect);
        }
      }
      return rects;
    }

    function sceneDocumentFontFaceDescriptors() {
      if (!Array.isArray(sceneDocumentFontState.faceDescriptors)) {
        sceneDocumentFontState.faceDescriptors = parseSceneFontFaceDescriptors(data.fontFaceCss);
      }
      return sceneDocumentFontState.faceDescriptors;
    }

    function sceneDocumentFontAliasDescriptors(primaryFamily) {
      const primary = primaryFontFamily(primaryFamily);
      if (!primary) {
        return [];
      }
      const descriptors = sceneDocumentFontFaceDescriptors();
      if (!descriptors.length) {
        return [];
      }
      const normalizedPrimary = utils.normalizeFontFamilyName(primary);
      const exactDescriptors = descriptors.filter((descriptor) =>
        utils.normalizeFontFamilyName(descriptor.family) === normalizedPrimary
      );
      if (exactDescriptors.length) {
        return exactDescriptors.map((descriptor) => ({
          ...descriptor,
          sourceFamily: descriptor.family,
        }));
      }
      if (normalizedInstalledFontFamilies.has(normalizedPrimary)) {
        return [];
      }
      const preferredLocalFallback = preferredLocalFallbackFontFamily(primary);
      if (
        preferredLocalFallback &&
        utils.normalizeFontFamilyName(preferredLocalFallback) !== normalizedPrimary
      ) {
        return [];
      }
      const preferredFallback = preferredInstalledFontFamily(primary);
      const fallbackCandidates = [
        preferredFallback,
        ...embeddedFontFamilyNames,
      ].map((familyName) => primaryFontFamily(familyName)).filter(Boolean);
      const fallbackFamily = fallbackCandidates.find((familyName) => {
        const normalizedFallback = utils.normalizeFontFamilyName(familyName);
        if (!normalizedFallback || normalizedFallback === normalizedPrimary) {
          return false;
        }
        return descriptors.some((descriptor) =>
          utils.normalizeFontFamilyName(descriptor.family) === normalizedFallback
        );
      }) || '';
      if (!fallbackFamily) {
        return [];
      }
      const normalizedFallback = utils.normalizeFontFamilyName(fallbackFamily);
      return descriptors
        .filter((descriptor) => utils.normalizeFontFamilyName(descriptor.family) === normalizedFallback)
        .map((descriptor) => ({
          ...descriptor,
          sourceFamily: fallbackFamily,
        }));
    }

    function sceneDocumentFontAliasSrc(primaryFamily, descriptor) {
      const srcValue = String(descriptor?.src || '').trim();
      if (!srcValue) {
        return '';
      }
      const parts = [];
      const primary = primaryFontFamily(primaryFamily);
      const sourceFamily = primaryFontFamily(descriptor?.sourceFamily || descriptor?.family || '');
      if (primary) {
        parts.push(`local(${cssFontFamilyToken(primary)})`);
      }
      if (
        sourceFamily &&
        utils.normalizeFontFamilyName(sourceFamily) !== utils.normalizeFontFamilyName(primary)
      ) {
        parts.push(`local(${cssFontFamilyToken(sourceFamily)})`);
      }
      parts.push(srcValue);
      return parts.join(', ');
    }

    function sceneDocumentFontResources() {
      if (sceneDocumentFontState.cssText && Array.isArray(sceneDocumentFontState.loadDescriptors)) {
        return sceneDocumentFontState;
      }
      const rawCssText = String(data.fontFaceCss || '').trim();
      const cssRules = rawCssText ? [rawCssText] : [];
      const loadDescriptors = [];
      const emittedRules = new Set();
      const emittedLoadDescriptors = new Set();
      for (const descriptor of sceneDocumentFontFaceDescriptors()) {
        const loadDescriptor = `${descriptor.style || 'normal'} normal ${descriptor.weight || '400'} 16px ${cssFontFamilyToken(descriptor.family)}`;
        if (emittedLoadDescriptors.has(loadDescriptor)) {
          continue;
        }
        emittedLoadDescriptors.add(loadDescriptor);
        loadDescriptors.push(loadDescriptor);
      }
      const families = new Set();
      for (const entry of fontCatalog) {
        const family = primaryFontFamily(entry.family);
        if (family) {
          families.add(family);
        }
      }
      for (const family of embeddedFontFamilyNames) {
        const primary = primaryFontFamily(family);
        if (primary) {
          families.add(primary);
        }
      }
      for (const family of families) {
        const aliasFamily = sceneFontAliasFamilyName(family);
        for (const descriptor of sceneDocumentFontAliasDescriptors(family)) {
          const src = sceneDocumentFontAliasSrc(family, descriptor);
          if (!src) {
            continue;
          }
          const rule = `@font-face{font-family:${cssFontFamilyToken(aliasFamily)};src:${src};font-weight:${descriptor.weight};font-style:${descriptor.style};font-display:${descriptor.display || 'swap'};}`;
          if (emittedRules.has(rule)) {
            continue;
          }
          emittedRules.add(rule);
          cssRules.push(rule);
          const loadDescriptor = `${descriptor.style || 'normal'} normal ${descriptor.weight || '400'} 16px ${cssFontFamilyToken(aliasFamily)}`;
          if (emittedLoadDescriptors.has(loadDescriptor)) {
            continue;
          }
          emittedLoadDescriptors.add(loadDescriptor);
          loadDescriptors.push(loadDescriptor);
        }
      }
      sceneDocumentFontState.cssText = cssRules.join('\n');
      sceneDocumentFontState.loadDescriptors = loadDescriptors;
      return sceneDocumentFontState;
    }

    function sceneDocumentFontStyleMarkup() {
      const cssText = sceneDocumentFontResources().cssText;
      if (!cssText) {
        return '';
      }
      if (sceneDocumentFontState.markupCssText === cssText && sceneDocumentFontState.markup) {
        return sceneDocumentFontState.markup;
      }
      sceneDocumentFontState.markupCssText = cssText;
      sceneDocumentFontState.markup = `<defs><style type="text/css">${escapeHtml(cssText)}</style></defs>`;
      return sceneDocumentFontState.markup;
    }

  // Public API
  return {
    rasterScale: sceneDocumentRasterScale,
    scaleBand: sceneDocumentScaleBand,
    tileTargetScreenPx: sceneDocumentTileTargetScreenPx,
    tilePageSize: sceneDocumentTilePageSize,
    tileSnapshotCoversViewport: sceneDocumentTileSnapshotCoversViewport,
    rectContainsRect: sceneDocumentRectContainsRect,
    vectorSourceSignature: sceneDocumentVectorSourceSignature,
    vectorCommandCacheKey: sceneDocumentVectorCommandCacheKey,
    tileMarginForRefresh: sceneDocumentTileMarginForRefresh,
    rasterMarkupSignature: sceneDocumentRasterMarkupSignature,
    rasterCacheKey: sceneDocumentRasterCacheKey,
    rasterMatchesSnapshot: sceneDocumentRasterMatchesSnapshot,
    rasterDrawnMatchesSnapshot: sceneDocumentRasterDrawnMatchesSnapshot,
    pendingBitmapCount: sceneDocumentPendingBitmapCount,
    pendingNodeImageCount: sceneDocumentPendingNodeImageCount,
    layerCanvasReady: sceneDocumentLayerCanvasReady,
    layerHasCurrentPageCanvas: sceneDocumentLayerHasCurrentPageCanvas,
    navigationActive: sceneDocumentNavigationActive,
    navigationRecentlyActive: sceneDocumentNavigationRecentlyActive,
    decodedLocalSize: sceneDocumentDecodedLocalSize,
    nodeUsesDecodedLocalSize: sceneDocumentNodeUsesDecodedLocalSize,
    nodeLocalWidth: sceneDocumentNodeLocalWidth,
    nodeLocalHeight: sceneDocumentNodeLocalHeight,
    nodeRenderOrigin: sceneDocumentNodeRenderOrigin,
    nodeRotationCenter: sceneDocumentNodeRotationCenter,
    matrixRelativeToBounds: sceneDocumentMatrixRelativeToBounds,
    matrixTransformAttr: sceneDocumentMatrixTransformAttr,
    localClipRect: sceneDocumentLocalClipRect,
    usesSceneSpaceAncestorClip: sceneDocumentUsesSceneSpaceAncestorClip,
    ancestorClipShape: sceneDocumentAncestorClipShape,
    clipPathMarkup: sceneDocumentClipPathMarkup,
    ownRoundedClipShape: sceneDocumentOwnRoundedClipShape,
    canvasClipShape: sceneDocumentCanvasClipShape,
    ancestorClipBundle: sceneDocumentAncestorClipBundle,
    shapeMarkupAt: sceneDocumentShapeMarkupAt,
    shapeMarkup: sceneDocumentShapeMarkup,
    backdropBorderRadiusCss: sceneDocumentBackdropBorderRadiusCss,
    backgroundBlurMarkup: sceneDocumentBackgroundBlurMarkup,
    strokeShapeMarkup: sceneDocumentStrokeShapeMarkup,
    filterMarkup: sceneDocumentFilterMarkup,
    imagePaintMarkup: sceneDocumentImagePaintMarkup,
    canvasPaintEntry: sceneDocumentCanvasPaintEntry,
    bitmapRecord: sceneDocumentBitmapRecord,
    canvasFillStyle: sceneDocumentCanvasFillStyle,
    maskBundle: sceneDocumentMaskBundle,
    wrappedTextLines: sceneDocumentWrappedTextLines,
    ancestorLocalClipRect: sceneDocumentAncestorLocalClipRect,
    partialTextNodeBudget: sceneDocumentPartialTextNodeBudget,
    partialTextWarmupSignature: sceneDocumentPartialTextWarmupSignature,
    nodeRasterScale: sceneDocumentNodeRasterScale,
    gpuPrimitiveVersion: sceneDocumentGpuPrimitiveVersion,
    rasterCanvasPaintedRect: sceneDocumentRasterCanvasPaintedRect,
    rasterImagePaintedRect: sceneDocumentRasterImagePaintedRect,
    rasterPaintedRect: sceneDocumentRasterPaintedRect,
    partialGpuSignature: sceneDocumentPartialGpuSignature,
    assetRecord: sceneDocumentAssetRecord,
    assetsPending: sceneDocumentAssetsPending,
    entryNeedsSupplementalImage: sceneDocumentEntryNeedsSupplementalImage,
    tileCanStartRaster: sceneDocumentTileCanStartRaster,
    nodeId: sceneDocumentNodeId,
    nodeHasRenderableVisual: sceneDocumentNodeHasRenderableVisual,
    uncoveredTileNodeCount: sceneDocumentUncoveredTileNodeCount,
    tileDenseEmpty: sceneDocumentTileDenseEmpty,
    tileDenseReason: sceneDocumentTileDenseReason,
    tileDenseReasonIsGpuCovered: sceneDocumentTileDenseReasonIsGpuCovered,
    tileReasonCanStayEmpty: sceneDocumentTileReasonCanStayEmpty,
    tileMaxDeferredNodeCount: sceneDocumentTileMaxDeferredNodeCount,
    tileCellKey: sceneDocumentTileCellKey,
    tileCoordKey: sceneDocumentTileCoordKey,
    tileCacheRecordImage: sceneDocumentTileCacheRecordImage,
    tileCacheRecordImageSize: sceneDocumentTileCacheRecordImageSize,
    tileOverlapArea: sceneDocumentTileOverlapArea,
    tileFallbackCoverage: sceneDocumentTileFallbackCoverage,
    tileFallbackRecord: sceneDocumentTileFallbackRecord,
    tileFallbackImage: sceneDocumentTileFallbackImage,
    tileExactReadyImage: sceneDocumentTileExactReadyImage,
    tileHasRealImage: sceneDocumentTileHasRealImage,
    tileReadyImage: sceneDocumentTileReadyImage,
    tilesHaveDrawableImages: sceneDocumentTilesHaveDrawableImages,
    tileSnapshotHasVisibleDensePlaceholder: sceneDocumentTileSnapshotHasVisibleDensePlaceholder,
    tileSnapshotHasVisibleMissingTile: sceneDocumentTileSnapshotHasVisibleMissingTile,
    tileSnapshotHasVisibleUncoveredMissingTile: sceneDocumentTileSnapshotHasVisibleUncoveredMissingTile,
    tilesHaveAnyRealImage: sceneDocumentTilesHaveAnyRealImage,
    tileSnapshotSignature: sceneDocumentTileSnapshotSignature,
    gpuReady: sceneDocumentGpuReady,
    activeGpuPromotedNodeIds: sceneDocumentActiveGpuPromotedNodeIds,
    partialGpuCoversRect: sceneDocumentPartialGpuCoversRect,
    tileGpuReady: sceneDocumentTileGpuReady,
    missingVisibleTileRects: sceneDocumentMissingVisibleTileRects,
    fontFaceDescriptors: sceneDocumentFontFaceDescriptors,
    fontAliasDescriptors: sceneDocumentFontAliasDescriptors,
    fontAliasSrc: sceneDocumentFontAliasSrc,
    fontResources: sceneDocumentFontResources,
    fontStyleMarkup: sceneDocumentFontStyleMarkup
  };
}

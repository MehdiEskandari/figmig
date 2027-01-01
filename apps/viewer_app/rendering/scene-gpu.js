/**
 * Scene GPU Builder
 *
 * Handles GPU command generation and WebGL primitive building.
 * Extracted from viewer-app.js - Phase 3
 *
 * Dependencies: Requires context with nodes, nodeById, state
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create scene GPU builder with bound context
 */
export function createSceneGpuBuilder(context) {
  const {
    nodes,
    nodeById,
    state,
    data
  } = context;

  // Note: These functions maintain their original closure-based implementation
  // They reference state and other context variables directly

    function clearSceneDocumentFullGpuWarmup() {
      if (sceneDocumentFullGpuWarmupTimer) {
        window.clearTimeout(sceneDocumentFullGpuWarmupTimer);
        sceneDocumentFullGpuWarmupTimer = 0;
      }
    }

    function scheduleSceneDocumentFullGpuWarmup(delayMs = 700) {
      if (sceneDocumentFullGpuWarmupTimer || !usePartialGpuDocumentScene) {
        return;
      }
      sceneDocumentFullGpuWarmupTimer = window.setTimeout(() => {
        sceneDocumentFullGpuWarmupTimer = 0;
        if (!usePartialGpuDocumentScene || sceneDocumentNavigationActive()) {
          scheduleSceneDocumentFullGpuWarmup(700);
          return;
        }
        scheduleCanvasRender({
          forceFull: true,
          preserveSceneDocumentRaster: true,
          preservePendingSceneDocumentRaster: true,
          deferMissingTileMarkup: true,
          backfillDelayMs: 120,
          skipInspector: true,
          skipSupplementalImages: true,
        });
      }, Math.max(Number(delayMs) || 0, 0));
    }

    function buildSceneGpuTextSnapshotWithState(
      sceneNodes,
      atlasState,
      glyphAtlasState,
      imageIdBase,
      glyphImageIdBase,
      signaturePrefix,
      options = {},

    function buildSceneGpuTextSnapshot(sceneNodes) {
      return buildSceneGpuTextSnapshotWithState(
        sceneNodes,
        sceneTextAtlasState,
        sceneTextGlyphAtlasState,
        SCENE_TEXT_ATLAS_IMAGE_ID_BASE,
        SCENE_TEXT_GLYPH_ATLAS_IMAGE_ID_BASE,
        `${state.pageId || ''}:document`,
      );
    }

    function buildScenePartialGpuTextSnapshot(sceneNodes) {
      const snapshot = buildSceneGpuTextSnapshotWithState(
        sceneNodes,
        scenePartialTextAtlasState,
        scenePartialTextGlyphAtlasState,
        SCENE_TEXT_ATLAS_IMAGE_ID_BASE + 200000,
        SCENE_TEXT_GLYPH_ATLAS_IMAGE_ID_BASE + 200000,
        `${state.pageId || ''}:document-partial`,
      );
      if (!sceneDocumentNavigationActive() && snapshot?.textNodeIds?.size) {
        scenePartialTextAtlasStableSnapshot = snapshot;
      }
      return snapshot;
    }

    function buildScenePartialGpuNavigationTextSnapshot(sceneNodes) {
      return buildSceneGpuTextSnapshotWithState(
        sceneNodes,
        scenePartialNavigationTextAtlasState,
        scenePartialNavigationTextGlyphAtlasState,
        SCENE_TEXT_ATLAS_IMAGE_ID_BASE + 420000,
        SCENE_TEXT_GLYPH_ATLAS_IMAGE_ID_BASE + 420000,
        `${state.pageId || ''}:document-partial-navigation`,
        {
          frameBudgetMs: Math.max(GPU_DOCUMENT_PARTIAL_TEXT_FRAME_BUDGET_MS * 0.55, 4),
        },
      );
    }

    function mergeSceneGpuTextSnapshots(primarySnapshot, secondarySnapshot) {
      const primary = primarySnapshot || {};
      const secondary = secondarySnapshot || {};
      const primaryIds = primary.textNodeIds instanceof Set
        ? primary.textNodeIds
        : new Set();
      const textNodeIds = new Set(primaryIds);
      const secondaryGlyphs = [];
      for (const entry of secondary.textGlyphs || []) {
        const nodeId = entry?.sourceNodeId || '';
        if (nodeId && primaryIds.has(nodeId)) {
          continue;
        }
        secondaryGlyphs.push(entry);
        if (nodeId) {
          textNodeIds.add(nodeId);
        }
      }
      const secondaryQuads = [];
      for (const entry of secondary.textQuads || []) {
        const nodeId = entry?.sourceNodeId || '';
        if (nodeId && primaryIds.has(nodeId)) {
          continue;
        }
        secondaryQuads.push(entry);
        if (nodeId) {
          textNodeIds.add(nodeId);
        }
      }
      return {
        textGlyphs: [
          ...(primary.textGlyphs || []),
          ...secondaryGlyphs,
        ],
        textQuads: [
          ...(primary.textQuads || []),
          ...secondaryQuads,
        ],
        textAtlasPages: [
          ...(primary.textAtlasPages || []),
          ...(secondary.textAtlasPages || []),
        ],
        droppedTextNodes: [
          ...(primary.droppedTextNodes || []),
          ...(secondary.droppedTextNodes || []),
        ],
        missingTextEntryNodes: [
          ...(primary.missingTextEntryNodes || []),
          ...(secondary.missingTextEntryNodes || []),
        ],
        textNodeIds,
      };
    }

    function applyPartialDocumentGpuOverlaySnapshot(partialSnapshot) {
      if (!partialSnapshot?.promotedNodeIds?.size || !gpuSceneSnapshot) {
        return false;
      }
      sceneDocumentPartialGpuPromotedNodeIds = new Set(partialSnapshot.promotedNodeIds);
      gpuSceneSnapshot.documentViewportCullRect = partialSnapshot.documentViewportCullRect || gpuSceneSnapshot.documentViewportCullRect;
      gpuSceneSnapshot.documentDrawCullRect = partialSnapshot.documentDrawCullRect || gpuSceneSnapshot.documentDrawCullRect || gpuSceneSnapshot.documentViewportCullRect;
      const includeAllCoverageRects = !!(
        sceneDocumentNavigationActive() &&
        !sceneDocumentTileSnapshotCoversViewport(sceneDocumentTileSnapshot, currentSceneDocumentViewportWorldRect(0), 0)
      );
      const coverageRects = includeAllCoverageRects
        ? (partialSnapshot.coverageRects || [])
        : filterPartialCoverageRectsForMissingTiles(partialSnapshot.coverageRects || [], sceneDocumentTileSnapshot);
      const overlayPaintedRects = (partialSnapshot.paintedRects || []).concat(coverageRects);
      gpuSceneSnapshot.paintedRects = replaceCanvasLayerEntries(
        gpuSceneSnapshot.paintedRects,
        withCanvasLayer(overlayPaintedRects, 'document-overlay'),
        'document-overlay',
      );
      gpuSceneSnapshot.textGlyphs = replaceCanvasLayerEntries(
        gpuSceneSnapshot.textGlyphs,
        withPartialDocumentOverlayTextLayer(partialSnapshot.textGlyphs || []),
        'document-overlay',
      );
      gpuSceneSnapshot.textQuads = replaceCanvasLayerEntries(
        gpuSceneSnapshot.textQuads,
        withPartialDocumentOverlayTextLayer(partialSnapshot.textQuads || []),
        'document-overlay',
      );
      const overlayTriangles = withCanvasLayer(partialSnapshot.vectorTriangles || [], 'document-overlay');
      gpuSceneSnapshot.vectorTriangles = replaceCanvasLayerEntries(
        gpuSceneSnapshot.vectorTriangles,
        overlayTriangles,
        'document-overlay',
      );
      gpuSceneSnapshot.documentOverlayVectorCommands = vectorTrianglesToDirectCommands(
        partialSnapshot.vectorTriangles || [],
        { layer: 'document-overlay' },
      );
      gpuSceneSnapshot.textAtlasPages = replaceCanvasLayerEntries(
        gpuSceneSnapshot.textAtlasPages,
        withTextureSourceLayer(partialSnapshot.textAtlasPages || [], 'document-overlay'),
        'document-overlay',
      );
      gpuSceneSnapshot.documentPartialVisualReady = true;
      gpuSceneSnapshot.documentPartialGpuStats = partialSnapshot.stats || sceneDocumentPartialGpuLastStats;
      gpuSceneSnapshot.renderRevision = (Number(gpuSceneSnapshot.renderRevision) || 0) + 1;
      cachedRenderHostSourceSnapshot = null;
      cachedRenderHostSnapshots = null;
      return true;
    }

    function refreshChromeGpuEntriesForSnapshot() {
      if (!gpuSceneSnapshot || !sceneChromeSnapshot || !el.sceneStage) {
        return;
      }
      const stageRect = el.sceneStage.getBoundingClientRect();
      const chromeGpuSnapshot = buildSceneChromeGpuSnapshot(sceneChromeSnapshot, stageRect);
      sceneChromeSnapshot.gpuBacked = chromeGpuSnapshot.gpuBacked;
      gpuSceneSnapshot.paintedRects = replaceCanvasLayerEntries(
        gpuSceneSnapshot.paintedRects,
        withCanvasLayer(chromeGpuSnapshot.paintedRects, 'chrome'),
        'chrome',
      );
      gpuSceneSnapshot.textGlyphs = replaceCanvasLayerEntries(
        gpuSceneSnapshot.textGlyphs,
        withCanvasLayer(chromeGpuSnapshot.textGlyphs, 'chrome'),
        'chrome',
      );
      gpuSceneSnapshot.textQuads = replaceCanvasLayerEntries(
        gpuSceneSnapshot.textQuads,
        withCanvasLayer(chromeGpuSnapshot.textQuads, 'chrome'),
        'chrome',
      );
      gpuSceneSnapshot.textAtlasPages = replaceCanvasLayerEntries(
        gpuSceneSnapshot.textAtlasPages,
        withTextureSourceLayer(chromeGpuSnapshot.textAtlasPages, 'chrome'),
        'chrome',
      );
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

    function nodeHasPartialGpuUnsupportedEffect(node) {
      return (node?.effects || []).some((effect) => {
        if (!effect || effect.visible === false) {
          return false;
        }
        const type = effectTypeValue(effect);
        return type !== 'DROP_SHADOW' && type !== 'BACKGROUND_BLUR' && type !== 'INNER_SHADOW';
      });
    }

    function partialGpuEffectRectsForNode(sceneNode, node, worldRect, index) {
      const rects = [];
      const shadowRect = dropShadowRectForNode(sceneNode, node, worldRect, index);
      if (shadowRect) {
        rects.push(shadowRect);
      }
      const backgroundBlur = backgroundBlurRectForNode(sceneNode, node, worldRect, index);
      if (backgroundBlur) {
        rects.push(backgroundBlur);
      }
      const innerShadow = innerShadowRectForNode(sceneNode, node, worldRect, index);
      if (innerShadow) {
        rects.push(innerShadow);
      }
      return rects;
    }

    function nativeGpuDocumentPrimitiveForNode(sceneNode, index = 0) {
      const node = sceneNode?.sourceNode || sceneNode;
      if (
        !node ||
        node.visible === false ||
        nodeActsAsRenderMask(node) ||
        hasBooleanOperationAncestor(node)
      ) {
        return null;
      }
      const worldRect = documentSceneNodeWorldRect(sceneNode);
      if (!worldRect) {
        return null;
      }
      const rotation = Math.abs(Number(node.rotation) || 0);
      if (rotation > 0.01) {
        return solidPaintedBoxPrimitive(sceneNode, node, worldRect, index) ||
          rotatedSolidBoxPrimitive(sceneNode, node, worldRect, index);
      }
      if (node.type === 'LINE') {
        return linePaintedRectPrimitive(sceneNode, node, index);
      }
      return solidPaintedBoxPrimitive(sceneNode, node, worldRect, index) ||
        vectorImagePaintedRectPrimitive(sceneNode, node, worldRect, index);
    }

    function sceneDocumentPartialGpuSignature(sceneNodes = [], options = {}) {

    function buildSceneDocumentGpuSnapshot(documentSnapshot, sceneNodes = []) {
      if (!documentSnapshot?.bounds) {
        return {
          paintedRects: [],
          textAtlasPages: [],
          gpuBacked: false,
          useNodeContent: false,
        };
      }
      const paintedRects = [];
      // Page color is an infinite-canvas owner supplied below this document
      // plane. A bounds-sized document quad would move as page bounds change.
      const nodeSnapshot = buildSceneDocumentNodeImageSnapshot(sceneNodes);
      if (nodeSnapshot.ready) {
        return {
          paintedRects: paintedRects.concat(nodeSnapshot.paintedRects),
          vectorTriangles: nodeSnapshot.vectorTriangles || [],
          textAtlasPages: [],
          gpuBacked: true,
          useNodeContent: true,
        };
      }
      return {
        paintedRects,
        vectorTriangles: nodeSnapshot.vectorTriangles || [],
        textAtlasPages: [],
        gpuBacked: nodeSnapshot.paintedRects.length > 0,
        useNodeContent: false,
      };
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

  // Public API
  return {
    buildTextSnapshotWithState: buildSceneGpuTextSnapshotWithState,
    buildTextSnapshot: buildSceneGpuTextSnapshot,
    buildPartialTextSnapshot: buildScenePartialGpuTextSnapshot,
    buildPartialNavigationTextSnapshot: buildScenePartialGpuNavigationTextSnapshot,
    mergeTextSnapshots: mergeSceneGpuTextSnapshots,
    applyPartialDocumentGpuOverlay: applyPartialDocumentGpuOverlaySnapshot,
    refreshChromeGpuEntries: refreshChromeGpuEntriesForSnapshot,
    nodeHasPartialGpuUnsupportedEffect,
    getPartialGpuEffectRects: partialGpuEffectRectsForNode,
    getNativePrimitive: nativeGpuDocumentPrimitiveForNode,
    buildDocumentGpuSnapshot: buildSceneDocumentGpuSnapshot,
    isGpuReady: sceneDocumentGpuReady,
    getGpuPrimitiveVersion: sceneDocumentGpuPrimitiveVersion,
    getPartialGpuSignature: sceneDocumentPartialGpuSignature,
    partialGpuCoversRect: sceneDocumentPartialGpuCoversRect,
    getActiveGpuPromotedNodeIds: sceneDocumentActiveGpuPromotedNodeIds,
    clearFullGpuWarmup: clearSceneDocumentFullGpuWarmup,
    scheduleFullGpuWarmup: scheduleSceneDocumentFullGpuWarmup,
    scheduleGpuPromotionBackfill: scheduleSceneDocumentGpuPromotionBackfill,
    getGpuPromotedBackfillBudget: sceneDocumentGpuPromotedBackfillBudget,
    getGpuPromotionCandidates: sceneDocumentGpuPromotionCandidates,
    getGpuPromotionSnapshot: sceneDocumentGpuPromotionSnapshot,
    applyGpuPromotionSnapshot: applySceneDocumentGpuPromotionSnapshot,
  };
}

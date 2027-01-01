/**
 * Text Atlas Manager
 *
 * Handles text glyph atlas management and SDF rasterization.
 * Extracted from viewer-app.js - Phase 3
 *
 * Dependencies: Requires context with state, canvasElements
 */

import * as CONST from '../core/constants.js';
import * as utils from '../core/utils.js';

/**
 * Create text atlas manager with bound context
 */
export function createTextAtlasManager(context) {
  const {
    state,
    canvasElements,
    data
  } = context;

  // Note: These functions maintain their original closure-based implementation
  // They reference state and other context variables directly

    function clearTextAtlasState(stateRef) {
      if (!stateRef) {
        return;
      }
      stateRef.signature = '';
      stateRef.snapshot = null;
      if (stateRef === scenePartialTextAtlasState) {
        scenePartialTextAtlasStableSnapshot = null;
      }
    }

    function clearTextGlyphAtlasState(stateRef) {
      if (!stateRef) {
        return;
      }
      stateRef.rasterScale = 0;
      stateRef.signature = '';
      stateRef.snapshot = null;
      if (stateRef.glyphs instanceof Map) {
        stateRef.glyphs.clear();
      } else {
        stateRef.glyphs = new Map();
      }
      stateRef.pages = [];
    }

    function clearSceneDocumentPartialTextWarmup() {
      if (sceneDocumentPartialTextWarmupTimer) {
        window.clearTimeout(sceneDocumentPartialTextWarmupTimer);
        sceneDocumentPartialTextWarmupTimer = 0;
      }
      if (sceneDocumentPartialTextWarmupIdleCallback && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(sceneDocumentPartialTextWarmupIdleCallback);
      }
      sceneDocumentPartialTextWarmupIdleCallback = 0;
      sceneDocumentPartialTextWarmupKey = '';
    }

    function clearSceneTextAtlasState() {
      clearTextAtlasState(sceneTextAtlasState);
      clearTextGlyphAtlasState(sceneTextGlyphAtlasState);
      clearTextAtlasState(scenePartialTextAtlasState);
      clearTextGlyphAtlasState(scenePartialTextGlyphAtlasState);
      clearTextAtlasState(scenePartialNavigationTextAtlasState);
      clearTextGlyphAtlasState(scenePartialNavigationTextGlyphAtlasState);
      clearTextAtlasState(sceneChromeTextAtlasState);
      clearTextGlyphAtlasState(sceneChromeTextGlyphAtlasState);
      clearSceneDocumentPartialGpuCache();
      sceneDocumentVectorTriangleCache.clear();
      sceneDocumentWorldVectorTriangleCache.clear();
      clearSceneDocumentVectorCommandCaches();
      clearSceneDocumentFullGpuWarmup();
      clearSceneDocumentPartialTextWarmup();
    }

    function sceneTextAtlasRasterScale() {
      const dpr = window.devicePixelRatio || 1;
      const desiredScale = Math.max(state.viewport.scale, 1) * dpr;
      const maxScale = sceneDocumentNavigationRecentlyActive(650)
        ? SCENE_TEXT_ATLAS_INTERACTIVE_MAX_SCALE
        : SCENE_TEXT_ATLAS_MAX_SCALE;
      return roundMetric(Math.min(Math.max(Math.round(desiredScale * 2) / 2, 1), maxScale));
    }

    function buildTextAtlasSignature(entries, rasterScale, signaturePrefix = '') {
      if (!entries.length) {
        return '';
      }
      return `${signaturePrefix}|${rasterScale}|${entries.map((entry) => entry.signature).join(';')}`;
    }

    function measureSdfGlyphMetrics(entry, glyph) {
      if (!sceneDocumentTextMeasureContext) {
        return null;
      }
      sceneDocumentTextMeasureContext.font = sceneTextEntryFontDeclaration(entry);
      const metrics = sceneDocumentTextMeasureContext.measureText(glyph);
      const visibleLeft = Math.max(Number(metrics.actualBoundingBoxLeft) || 0, 0);
      const visibleRight = Math.max(Number(metrics.actualBoundingBoxRight) || 0, 0);
      const visibleAscent = Math.max(
        Number(metrics.actualBoundingBoxAscent) || ((Number(entry?.fontSize) || 14) * 0.8),
        0.01,
      );
      const visibleDescent = Math.max(
        Number(metrics.actualBoundingBoxDescent) || ((Number(entry?.fontSize) || 14) * 0.2),
        0,
      );
      return {
        visibleLeft,
        visibleRight,
        visibleAscent,
        visibleDescent,
        visibleWidth: Math.max(visibleLeft + visibleRight, 0.01),
        visibleHeight: Math.max(visibleAscent + visibleDescent, 0.01),
        hasVisibleInk: /\S/u.test(String(glyph || '')),
      };
    }

    function rasterizeSdfGlyphTile(entry, glyph, rasterScale) {
      const metrics = measureSdfGlyphMetrics(entry, glyph);
      if (!metrics || !metrics.hasVisibleInk) {
        return {
          hasVisibleInk: false,
        };
      }
      const paddingWorld = SCENE_TEXT_GLYPH_SDF_PADDING_PX / rasterScale;
      const tileWidthWorld = metrics.visibleWidth + (paddingWorld * 2);
      const tileHeightWorld = metrics.visibleHeight + (paddingWorld * 2);
      const pixelWidth = Math.max(Math.ceil(tileWidthWorld * rasterScale), 1);
      const pixelHeight = Math.max(Math.ceil(tileHeightWorld * rasterScale), 1);
      const canvas = document.createElement('canvas');
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        return null;
      }
      ctx.clearRect(0, 0, pixelWidth, pixelHeight);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = sceneTextEntryFontDeclaration(entry, rasterScale);
      ctx.fillText(
        glyph,
        (metrics.visibleLeft + paddingWorld) * rasterScale,
        (metrics.visibleAscent + paddingWorld) * rasterScale,
      );
      const source = ctx.getImageData(0, 0, pixelWidth, pixelHeight);
      let hasAlpha = false;
      const alphaMask = new Uint8ClampedArray(pixelWidth * pixelHeight);
      for (let index = 0; index < alphaMask.length; index += 1) {
        const alpha = source.data[(index * 4) + 3];
        alphaMask[index] = alpha;
        if (alpha > 0) {
          hasAlpha = true;
        }
      }
      if (!hasAlpha) {
        return {
          hasVisibleInk: false,
        };
      }
      ctx.putImageData(buildSdfImageData(alphaMask, pixelWidth, pixelHeight, SCENE_TEXT_GLYPH_SDF_RANGE_PX), 0, 0);
      return {
        canvas,
        hasVisibleInk: true,
        visibleLeft: roundMetric(metrics.visibleLeft),
        visibleAscent: roundMetric(metrics.visibleAscent),
        paddingWorld: roundMetric(paddingWorld),
        tileWidthWorld: roundMetric(tileWidthWorld),
        tileHeightWorld: roundMetric(tileHeightWorld),
        sdfRange: SCENE_TEXT_GLYPH_SDF_RANGE_PX,
      };
    }

    function ensureTextGlyphAtlasEntry(atlasState, entry, glyph, imageIdBase, rasterScale) {
      if (!atlasState || !glyph) {
        return null;
      }
      if (!(atlasState.glyphs instanceof Map)) {
        atlasState.glyphs = new Map();
      }
      if (!Array.isArray(atlasState.pages)) {
        atlasState.pages = [];
      }
      const key = [
        roundMetric(rasterScale),
        entry?.fontFamily || '',
        entry?.fontStyle || 'normal',
        entry?.fontWeight || 400,
        roundMetric(entry?.fontSize || 14),
        glyph,
      ].join('|');
      if (atlasState.glyphs.has(key)) {
        return atlasState.glyphs.get(key);
      }
      const rasterized = rasterizeSdfGlyphTile(entry, glyph, rasterScale);
      if (!rasterized) {
        return null;
      }
      if (!rasterized.hasVisibleInk) {
        atlasState.glyphs.set(key, rasterized);
        return rasterized;
      }
      const packed = packAtlasTile(atlasState.pages, rasterized.canvas, imageIdBase);
      if (!packed) {
        return null;
      }
      atlasState.revision += 1;
      if (packed.page) {
        packed.page.revision = atlasState.revision;
      }
      const glyphEntry = {
        ...rasterized,
        imageId: packed.imageId,
        uvMin: packed.uvMin,
        uvMax: packed.uvMax,
      };
      atlasState.glyphs.set(key, glyphEntry);
      return glyphEntry;
    }

    function appendTextEntryGlyphSnapshots(textGlyphs, entry, atlasState, imageIdBase, rasterScale) {
      if (!entry?.worldRect || !sceneDocumentTextMeasureContext) {
        return;
      }
      const visibleLocalRect = textEntryVisibleLocalRect(entry);
      const clipLocalRect = textEntryClipLocalRect(entry);
      const tintColor = sceneTextEntryColor(entry);
      if (!visibleLocalRect || !clipLocalRect || tintColor[3] <= 0) {
        return;
      }
      const lines = Array.isArray(entry.lines) && entry.lines.length ? entry.lines : [''];
      sceneDocumentTextMeasureContext.font = sceneTextEntryFontDeclaration(entry);
      for (const [lineIndex, line] of lines.entries()) {
        const glyphs = splitSceneTextGraphemes(line);
        if (!glyphs.length) {
          continue;
        }
        const baselineY = (Number(entry.baseY) || 0) + ((Number(entry.lineHeightPx) || 0) * lineIndex);
        const lineStartX = textEntryLineStartX(entry, line, sceneDocumentTextMeasureContext);
        let prefix = '';
        let measuredPrefixWidth = 0;
        for (const [glyphIndex, glyph] of glyphs.entries()) {
          prefix += glyph;
          const nextMeasuredWidth = sceneDocumentTextMeasureContext.measureText(prefix).width;
          const glyphX = lineStartX + measuredPrefixWidth + ((Number(entry.letterSpacingPx) || 0) * glyphIndex);
          measuredPrefixWidth = nextMeasuredWidth;
          const atlasGlyph = ensureTextGlyphAtlasEntry(atlasState, entry, glyph, imageIdBase, rasterScale);
          if (!atlasGlyph?.hasVisibleInk) {
            continue;
          }
          const quadLocalRect = {
            x: roundMetric(glyphX - atlasGlyph.visibleLeft - atlasGlyph.paddingWorld),
            y: roundMetric(baselineY - atlasGlyph.visibleAscent - atlasGlyph.paddingWorld),
            width: roundMetric(atlasGlyph.tileWidthWorld),
            height: roundMetric(atlasGlyph.tileHeightWorld),
          };
          const clippedLocalRect = intersectRects(quadLocalRect, clipLocalRect);
          if (!clippedLocalRect) {
            continue;
          }
          const croppedUv = cropAtlasUvRect(quadLocalRect, clippedLocalRect, atlasGlyph.uvMin, atlasGlyph.uvMax);
          if (!croppedUv) {
            continue;
          }
          textGlyphs.push({
            x: roundMetric((entry.worldRect.x || 0) + (clippedLocalRect.x - visibleLocalRect.x)),
            y: roundMetric((entry.worldRect.y || 0) + (clippedLocalRect.y - visibleLocalRect.y)),
            w: roundMetric(clippedLocalRect.width),
            h: roundMetric(clippedLocalRect.height),
            drawOrder: entry.drawOrder,
            sourceNodeId: entry.sourceNodeId || entry.id || '',
            sourceVersion: entry.signature || '',
            blendMode: entry.blendMode || '',
            clipRect: entry.clipRect || null,
            cacheVersion: [
              entry.signature || entry.sourceNodeId || entry.id || '',
              'glyph',
              lineIndex,
              glyphIndex,
              roundMetric(clippedLocalRect.x || 0),
              roundMetric(clippedLocalRect.y || 0),
              roundMetric(clippedLocalRect.width || 0),
              roundMetric(clippedLocalRect.height || 0),
              atlasGlyph.imageId,
            ].join(':'),
            textureId: atlasGlyph.imageId,
            color: tintColor.slice(),
            uvMin: croppedUv.uvMin,
            uvMax: croppedUv.uvMax,
            sdfRange: atlasGlyph.sdfRange,
          });
        }
      }
    }

    function textEntrySupportsGlyphAtlas(entry) {
      if (!entry) {
        return false;
      }
      if (Math.abs(Number(entry.rotation) || 0) > 0.01) {
        return false;
      }
      const text = Array.isArray(entry.lines) ? entry.lines.join('\\n') : '';
      return !sceneTextUsesComplexShaping(text);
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

  // Public API
  return {
    clearAtlasState: clearTextAtlasState,
    clearGlyphAtlasState: clearTextGlyphAtlasState,
    clearSceneAtlasState: clearSceneTextAtlasState,
    getAtlasRasterScale: sceneTextAtlasRasterScale,
    buildAtlasSignature: buildTextAtlasSignature,
    measureGlyphMetrics: measureSdfGlyphMetrics,
    rasterizeGlyph: rasterizeSdfGlyphTile,
    ensureAtlasEntry: ensureTextGlyphAtlasEntry,
    appendGlyphSnapshots: appendTextEntryGlyphSnapshots,
    supportsGlyphAtlas: textEntrySupportsGlyphAtlas,
    buildAtlasPages: buildSceneTextAtlasPages,
    clearPartialTextWarmup: clearSceneDocumentPartialTextWarmup,
    scheduleTextWarmup: scheduleSceneDocumentTextWarmup,
    getPartialTextWarmupSignature: sceneDocumentPartialTextWarmupSignature,
    getPartialTextNodeBudget: sceneDocumentPartialTextNodeBudget,
  };
}

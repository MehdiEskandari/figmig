import { normalizedGradientStops } from './batches.js';
import { alignFloor, cameraZoom, computeCenterCameraOnSceneRect, computeFitCameraToSceneBounds, computeWorldViewportRect, computeZoomCameraAboutViewportPoint, handleCodeFromName, handleNameFromCode, hitTestInteractionNodes, normalizeInsets, projectViewportPointToScene, projectWorldRectToViewport, resizeRectWithHandle, selectionHandleCodeForViewportPoint, visibleQueryNodeIndices } from './camera.js';
import { CANVAS_ZOOM_MIN_SCALE, DEFAULT_CLEAR_COLOR, DOCUMENT_RESIZE_MIN_SIZE, GRID_MAJOR_COLOR, GRID_MINOR_COLOR, HOVER_OUTLINE_WIDTH_PX, HOVER_STROKE_COLOR, PAGE_FILL_COLOR, PAGE_STROKE_COLOR, PEN_DRAFT_ACTION_APPEND, PEN_DRAFT_ACTION_CLOSE, PEN_DRAFT_ACTION_IGNORE, SELECTION_OUTLINE_WIDTH_PX, SELECTION_STROKE_COLOR, WASM_COMMAND_STRIDE, WASM_ENGINE_CACHE_BUST } from './constants.js';
import { commitLineSegmentValues, commitPathPointsValues, commitRectValues, constrainLineEndpointValues, draftRectWithModifiersValues, flattenPathPoints, inflatePathPoints, lineBoxMetricsValues, normalizeRect, normalizeWorldRectValues, pathBoundsFromFlatPointsValues, penDraftClickActionValues, relativePathPointsValues, scaleCornerRadiiValues, scaleUniformCornerRadiusValue, translateLineSegmentValues, translatePathPointsValues, translateWorldRectValues, triangulateCompoundPolygonValues, triangulateSimplePolygonValues, updatePointInFlatPathValues } from './geometry.js';
import { appendPaintedRectCommands, appendRulerCommands, appendSelectionHandleCommands, appendSelectionOutlineCommands, appendVectorTriangleCommand } from './renderer.js';
import { appendTextGlyphCommands, appendTextQuadCommands, buildSceneDrawableEntries, collectSceneResourcesFromScene, normalizeInteractionNode, normalizeSceneSnapshot } from './snapshot.js';

let wasmEngineRuntimePromise = null;

function applyNormalizedQueryScenePatch(scene, patch) {
  if (
    !scene
    || String(scene.pageId || '') !== String(patch?.expectedPageId || '')
    || scene.interactionNodes?.length !== Number(patch?.expectedInteractionNodeCount)
    || scene.frameLabelNodes?.length !== Number(patch?.expectedFrameLabelNodeCount)
  ) {
    return null;
  }
  const interactionNodes = scene.interactionNodes.slice();
  for (const entry of patch.interactionNodePatches || []) {
    const index = Math.round(Number(entry?.index));
    const node = normalizeInteractionNode(entry?.node, index);
    if (!Number.isInteger(index) || index < 0 || index >= interactionNodes.length || !node) {
      return null;
    }
    interactionNodes[index] = node;
  }
  const selectedRect = normalizeRect(patch.selectedRect);
  const hoveredRect = normalizeRect(patch.hoveredRect);
  const selectedStrokeColor = Array.isArray(patch.selectedStrokeColor) && patch.selectedStrokeColor.length === 4
    ? patch.selectedStrokeColor.map((channel) => Math.min(Math.max(Number(channel) || 0, 0), 1))
    : scene.selectedStrokeColor;
  return {
    ...scene,
    interactionNodes,
    selectedRect,
    hoveredRect,
    selectedStrokeColor,
    selectedCornerRadius: selectedRect
      ? Math.min(Math.max(Number(patch.selectedCornerRadius) || 0, 0), Math.min(selectedRect.w, selectedRect.h) * 0.5)
      : 0,
    hoveredCornerRadius: hoveredRect
      ? Math.min(Math.max(Number(patch.hoveredCornerRadius) || 0, 0), Math.min(hoveredRect.w, hoveredRect.h) * 0.5)
      : 0,
    showSelectionHandles: patch.showSelectionHandles === true,
    selectionHandleMode: patch.selectionHandleMode === 'corners' ? 'corners' : 'all',
    viewportCullRect: normalizeRect(patch.viewportCullRect),
  };
}

export class MockEngineBridge {
  constructor() {
    this.documentSummary = null;
    this.scene = null;
    this.camera = {
      panX: 0,
      panY: 0,
      zoom: 1,
      viewportWidth: 0,
      viewportHeight: 0,
      dpr: 1,
    };
  }

  loadDocument(data, viewerContext) {
    this.documentSummary = {
      sourceFile: data?.sourceFile || '',
      manifestUrl: viewerContext?.manifestUrl || '',
      pageCount: Array.isArray(data?.pages) ? data.pages.length : 0,
      nodeCount: Array.isArray(data?.nodes) ? data.nodes.length : 0,
    };
  }

  setScene(scene) {
    this.scene = normalizeSceneSnapshot(scene);
  }

  patchQueryScene(patch) {
    const nextScene = applyNormalizedQueryScenePatch(this.scene, patch);
    if (!nextScene) {
      return false;
    }
    this.scene = nextScene;
    return true;
  }

  sceneResources() {
    const collected = collectSceneResourcesFromScene(this.scene);
    return {
      images: Array.from(collected.validImageIds, (id) => ({ id })),
      textures: Array.from(collected.validTextureIds, (id) => ({ id })),
      gradients: Array.from(collected.gradients.entries(), ([id, gradient]) => ({
        id,
        start: gradient.from,
        end: gradient.to,
        kind: gradient.kind,
        scaleY: gradient.scaleY,
        angle: gradient.angle,
        transform: gradient.transform,
        stops: normalizedGradientStops(gradient),
      })),
    };
  }

  setCamera(camera) {
    this.camera = {
      ...this.camera,
      ...camera,
      zoom: cameraZoom(camera?.zoom, this.camera.zoom),
    };
  }

  pathBoundsFromPoints(points) {
    return pathBoundsFromFlatPointsValues(flattenPathPoints(points));
  }

  translatePoints(points, deltaX, deltaY) {
    return translatePathPointsValues(flattenPathPoints(points), deltaX, deltaY);
  }

  updatePointInPath(points, pointIndex, worldX, worldY) {
    return updatePointInFlatPathValues(flattenPathPoints(points), pointIndex, worldX, worldY);
  }

  penDraftClickAction(points, nextX, nextY, zoom) {
    return penDraftClickActionValues(flattenPathPoints(points), nextX, nextY, zoom);
  }

  normalizeWorldRect(startX, startY, endX, endY) {
    return normalizeWorldRectValues(startX, startY, endX, endY);
  }

  draftRectWithModifiers(anchorX, anchorY, currentX, currentY, options = {}) {
    return draftRectWithModifiersValues(anchorX, anchorY, currentX, currentY, options);
  }

  translateWorldRect(rect, deltaX, deltaY) {
    return translateWorldRectValues(rect, deltaX, deltaY);
  }

  translateLineSegment(line, deltaX, deltaY) {
    return translateLineSegmentValues(line, deltaX, deltaY);
  }

  relativePointsForPath(points, originX, originY) {
    return relativePathPointsValues(flattenPathPoints(points), originX, originY);
  }

  lineBoxMetrics(startX, startY, endX, endY) {
    return lineBoxMetricsValues(startX, startY, endX, endY);
  }

  commitPathPoints(points, minPoints = 2) {
    return commitPathPointsValues(flattenPathPoints(points), minPoints);
  }

  triangulatePolygon(points) {
    return triangulateSimplePolygonValues(points, 144);
  }

  triangulateCompoundPolygon(points, contourLengths, fillRule = 'NONZERO') {
    return triangulateCompoundPolygonValues(points, contourLengths, fillRule);
  }

  commitLineSegment(startX, startY, endX, endY, minLength = 8) {
    return commitLineSegmentValues(startX, startY, endX, endY, minLength);
  }

  commitRect(startX, startY, endX, endY, minWidth = 8, minHeight = 8) {
    return commitRectValues(startX, startY, endX, endY, minWidth, minHeight);
  }

  scaleUniformCornerRadius(radius, originW, originH, nextW, nextH) {
    return scaleUniformCornerRadiusValue(radius, originW, originH, nextW, nextH);
  }

  scaleCornerRadii(radii, originW, originH, nextW, nextH) {
    return scaleCornerRadiiValues(radii, originW, originH, nextW, nextH);
  }

  hitTestNodeAtWorldPoint(worldX, worldY) {
    const hitIndex = hitTestInteractionNodes(this.scene?.interactionNodes, worldX, worldY);
    return hitIndex >= 0 ? this.scene?.interactionNodes?.[hitIndex]?.sourceId || null : null;
  }

  visibleInteractionNodeIndices(limit = Number.POSITIVE_INFINITY) {
    return visibleQueryNodeIndices(
      this.scene?.interactionNodes,
      this.scene?.viewportCullRect,
      0,
      0,
      limit,
    );
  }

  visibleFrameLabelIndices(minWidth = 0, minHeight = 0, limit = Number.POSITIVE_INFINITY) {
    return visibleQueryNodeIndices(
      this.scene?.frameLabelNodes,
      this.scene?.viewportCullRect,
      minWidth,
      minHeight,
      limit,
    );
  }

  selectionHandleAtViewportPoint(viewportX, viewportY, hitRadiusPx) {
    const handleCode = selectionHandleCodeForViewportPoint(
      this.camera,
      this.scene?.selectedRect,
      this.scene?.showSelectionHandles === true,
      viewportX,
      viewportY,
      hitRadiusPx,
      this.scene?.bounds,
      this.scene?.selectionHandleMode,
    );
    return handleNameFromCode(handleCode);
  }

  resizeRectWithModifiers(originRect, handle, point, modifiers = {}) {
    return resizeRectWithHandle(
      originRect,
      handleCodeFromName(handle),
      point?.worldX,
      point?.worldY,
      modifiers,
    );
  }

  constrainLineEndpoint(startX, startY, endX, endY) {
    return constrainLineEndpointValues(startX, startY, endX, endY);
  }

  viewportPointToScene(viewportX, viewportY, bounds) {
    return projectViewportPointToScene(this.camera, viewportX, viewportY, bounds);
  }

  worldRectToViewportRect(rect, bounds) {
    return projectWorldRectToViewport(this.camera, rect, bounds);
  }

  worldViewportRect(bounds, insets, paddingPx = 180) {
    return computeWorldViewportRect(this.camera, bounds, insets, paddingPx);
  }

  fitCameraToSceneBounds(bounds, insets, paddingX = 20, paddingTop = 18, paddingBottom = 30) {
    return computeFitCameraToSceneBounds(this.camera, bounds, insets, paddingX, paddingTop, paddingBottom);
  }

  zoomCameraAboutViewportPoint(nextScale, viewportX, viewportY, fitScale, insets) {
    return computeZoomCameraAboutViewportPoint(
      this.camera,
      nextScale,
      viewportX,
      viewportY,
      fitScale,
      insets,
    );
  }

  centerCameraOnSceneRect(rect, insets) {
    return computeCenterCameraOnSceneRect(this.camera, rect, insets);
  }

  frame() {
    const frameStart = performance.now();
    const commands = [];
    if (this.scene?.bounds) {
      if (this.scene.showPage !== false) {
        commands.push({
          kind: 'fillRect',
          x: this.scene.bounds.x,
          y: this.scene.bounds.y,
          w: this.scene.bounds.w,
          h: this.scene.bounds.h,
          color: PAGE_FILL_COLOR,
        });
        commands.push({
          kind: 'strokeRect',
          x: this.scene.bounds.x,
          y: this.scene.bounds.y,
          w: this.scene.bounds.w,
          h: this.scene.bounds.h,
          lineWidth: 1,
          color: PAGE_STROKE_COLOR,
        });
      }
      if (this.scene.showGrid) {
        commands.push(...this.buildGridCommands(this.scene.bounds));
      }
      for (const entry of buildSceneDrawableEntries(this.scene)) {
        if (entry.kind === 'paintedRect') {
          appendPaintedRectCommands(commands, entry.value);
        } else if (entry.kind === 'textQuad') {
          appendTextQuadCommands(commands, entry.value);
        } else if (entry.kind === 'textGlyph') {
          appendTextGlyphCommands(commands, entry.value);
        } else if (entry.kind === 'vectorTriangle') {
          appendVectorTriangleCommand(commands, entry.value);
        }
      }
      if (this.scene.showRulers) {
        commands.push(...this.buildRulerCommands());
      }
      if (this.scene.hoveredRect) {
        appendSelectionOutlineCommands(
          commands,
          this.scene.hoveredRect,
          this.scene.hoveredCornerRadius,
          HOVER_STROKE_COLOR,
          HOVER_OUTLINE_WIDTH_PX,
          this.camera.zoom,
        );
      }
      if (this.scene.selectedRect) {
        appendSelectionOutlineCommands(
          commands,
          this.scene.selectedRect,
          this.scene.selectedCornerRadius,
          this.scene.selectedStrokeColor,
          SELECTION_OUTLINE_WIDTH_PX,
          this.camera.zoom,
        );
        if (this.scene.showSelectionHandles) {
          appendSelectionHandleCommands(
            commands,
            this.scene.selectedRect,
            this.camera.zoom,
            this.scene.selectionHandleMode,
            this.scene.selectedStrokeColor,
          );
        }
      }
    }
    return {
      clearColor: DEFAULT_CLEAR_COLOR,
      commands,
      timing: {
        commandGenerationMs: performance.now() - frameStart,
        wasmFrameMs: 0,
        commandDecodeMs: 0,
        totalMs: performance.now() - frameStart,
      },
    };
  }

  buildRulerCommands() {
    const commands = [];
    appendRulerCommands(commands, this.camera, this.scene?.bounds);
    return commands;
  }

  buildGridCommands(bounds) {
    const commands = [];
    const zoom = Math.max(this.camera.zoom || 0.001, 0.001);
    let worldStep = 8;
    while (worldStep * zoom < 24) {
      worldStep *= 2;
    }
    while (worldStep * zoom > 112 && worldStep > 1) {
      worldStep /= 2;
    }
    const viewport = this.scene?.viewportCullRect;
    const minX = viewport ? Math.max(bounds.x, viewport.x) : bounds.x;
    const minY = viewport ? Math.max(bounds.y, viewport.y) : bounds.y;
    const endX = Math.min(bounds.x + bounds.w, viewport ? viewport.x + viewport.w : Infinity);
    const endY = Math.min(bounds.y + bounds.h, viewport ? viewport.y + viewport.h : Infinity);
    if (endX <= minX || endY <= minY) {
      return commands;
    }
    const startX = alignFloor(minX, worldStep);
    const startY = alignFloor(minY, worldStep);
    // Keep major lines anchored to the page as the culling window pans.
    const firstColumn = Math.round((startX - alignFloor(bounds.x, worldStep)) / worldStep);
    const firstRow = Math.round((startY - alignFloor(bounds.y, worldStep)) / worldStep);
    const majorEvery = 4;
    let columnIndex = 0;
    for (let x = startX; x <= endX + worldStep; x += worldStep, columnIndex += 1) {
      commands.push({
        kind: 'line',
        x1: x,
        y1: minY,
        x2: x,
        y2: endY,
        lineWidth: 1,
        color: (firstColumn + columnIndex) % majorEvery === 0 ? GRID_MAJOR_COLOR : GRID_MINOR_COLOR,
      });
      if (columnIndex >= 320) {
        break;
      }
    }
    let rowIndex = 0;
    for (let y = startY; y <= endY + worldStep; y += worldStep, rowIndex += 1) {
      commands.push({
        kind: 'line',
        x1: minX,
        y1: y,
        x2: endX,
        y2: y,
        lineWidth: 1,
        color: (firstRow + rowIndex) % majorEvery === 0 ? GRID_MAJOR_COLOR : GRID_MINOR_COLOR,
      });
      if (rowIndex >= 320) {
        break;
      }
    }
    return commands;
  }
}

export function decodeWasmCommandBuffer(memory, ptr, byteLength) {
  if (!memory || ptr == null || !byteLength) {
    return [];
  }
  const source = new Float32Array(memory.buffer, ptr, byteLength / Float32Array.BYTES_PER_ELEMENT);
  const commands = [];
  let pendingMetadata = null;
  const blendModeFromCode = (code) => {
    switch (Math.round(Number(code) || 0)) {
      case 1: return 'MULTIPLY';
      case 2: return 'SCREEN';
      case 3: return 'LIGHTEN';
      case 4: return 'DARKEN';
      case 5: return 'COLOR_DODGE';
      case 6: return 'COLOR_BURN';
      case 7: return 'DIFFERENCE';
      case 8: return 'EXCLUSION';
      case 9: return 'OVERLAY';
      case 10: return 'SOFT_LIGHT';
      case 11: return 'HARD_LIGHT';
      case 12: return 'HUE';
      case 13: return 'SATURATION';
      case 14: return 'COLOR';
      case 15: return 'LUMINOSITY';
      default: return '';
    }
  };
  const pushCommand = (command) => {
    if (!command) {
      return;
    }
    if (pendingMetadata) {
      if (pendingMetadata.blendMode) {
        command.blendMode = pendingMetadata.blendMode;
      }
      if (pendingMetadata.clipRect) {
        command.clipRect = pendingMetadata.clipRect;
      }
      pendingMetadata = null;
    }
    commands.push(command);
  };
  for (let index = 0; index + WASM_COMMAND_STRIDE <= source.length; index += WASM_COMMAND_STRIDE) {
    const kind = Math.round(source[index]);
    const shapeKind = source[index + 15] >= 0.5 ? 'ellipse' : 'rect';
    if (kind === 1) {
      pushCommand({
        kind: 'fillRect',
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        color: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
        crispEdges: source[index + 11] >= 0.5,
      });
    } else if (kind === 2) {
      pushCommand({
        kind: 'strokeRect',
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        color: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
        lineWidth: source[index + 9] || 1,
      });
    } else if (kind === 3) {
      pushCommand({
        kind: 'line',
        x1: source[index + 1],
        y1: source[index + 2],
        x2: source[index + 3],
        y2: source[index + 4],
        color: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
        lineWidth: source[index + 9] || 1,
      });
    } else if (kind === 4) {
      pushCommand({
        kind: 'fillRoundRect',
        shapeKind,
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        color: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
        cornerRadius: source[index + 10] || 0,
      });
    } else if (kind === 5) {
      pushCommand({
        kind: 'strokeRoundRect',
        shapeKind,
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        color: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
        lineWidth: source[index + 9] || 1,
        cornerRadius: source[index + 10] || 0,
      });
    } else if (kind === 6) {
      pushCommand({
        kind: 'imageRect',
        shapeKind,
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        imageId: Math.round(source[index + 5] || 0),
        imageOpacity: source[index + 6] || 0,
        cornerRadius: source[index + 9] || 0,
        uvMin: [source[index + 10] || 0, source[index + 11] || 0],
        uvMax: [source[index + 12] || 1, source[index + 13] || 1],
        rotation: source[index + 14] || 0,
      });
    } else if (kind === 7) {
      pushCommand({
        kind: 'linearGradientRect',
        shapeKind,
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        gradientId: Math.round(source[index + 5] || 0),
        cornerRadius: source[index + 9] || 0,
      });
    } else if (kind === 8) {
      pushCommand({
        kind: 'textGlyph',
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        color: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
        textureId: Math.round(source[index + 9] || 0),
        uvMin: [source[index + 10] || 0, source[index + 11] || 0],
        uvMax: [source[index + 12] || 1, source[index + 13] || 1],
        sdfRange: source[index + 14] || 0,
      });
    } else if (kind === 9) {
      pushCommand({
        kind: 'dropShadowRect',
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        shadow: {
          color: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
          sigma: source[index + 9] || 1,
          corner: source[index + 10] || 0,
          inner: [source[index + 11] || 0, source[index + 12] || 0, source[index + 13] || 1, source[index + 14] || 1],
        },
      });
    } else if (kind === 10) {
      pushCommand({
        kind: 'backgroundBlurRect',
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        blurRadius: source[index + 9] || 0,
        cornerRadius: source[index + 10] || 0,
      });
    } else if (kind === 11) {
      pushCommand({
        kind: 'innerShadowRect',
        x: source[index + 1],
        y: source[index + 2],
        w: source[index + 3],
        h: source[index + 4],
        shadow: {
          color: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
          sigma: source[index + 9] || 1,
          corner: source[index + 10] || 0,
          offset: [source[index + 11] || 0, source[index + 12] || 0],
        },
      });
    } else if (kind === 12) {
      pushCommand({
        kind: 'fillTriangle',
        x0: source[index + 1],
        y0: source[index + 2],
        x1: source[index + 3],
        y1: source[index + 4],
        x2: source[index + 9],
        y2: source[index + 10],
        color: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
        color0: [source[index + 5], source[index + 6], source[index + 7], source[index + 8]],
        color1: [source[index + 11], source[index + 12], source[index + 13], source[index + 14]],
        color2: [source[index + 15], source[index + 16], source[index + 17], source[index + 18]],
      });
    } else if (kind === 13) {
      const clipRect = source[index + 6] >= 0.5
        ? {
            x: source[index + 1],
            y: source[index + 2],
            w: source[index + 3],
            h: source[index + 4],
          }
        : null;
      pendingMetadata = {
        blendMode: blendModeFromCode(source[index + 5]),
        clipRect,
      };
    }
  }
  return commands;
}

export function tupleValue(tuple, index, fallback = 0) {
  const value = tuple && typeof tuple[index] !== 'undefined'
    ? Number(tuple[index])
    : NaN;
  return Number.isFinite(value) ? value : fallback;
}

export function tupleIndices(tuple) {
  // Rust returns zero-based indices. Zero is a valid first layer.
  return Array.from(tuple || []).filter(value => Number.isInteger(value) && value >= 0);
}

export function initializeWasmEngineRuntime(module) {
  if (typeof module?.default !== 'function') {
    return Promise.resolve(null);
  }
  if (!wasmEngineRuntimePromise) {
    const wasmUrl = new URL('./engine/pkg/figma_viewer_engine_bg.wasm', document.baseURI || window.location.href);
    wasmUrl.searchParams.set('v', WASM_ENGINE_CACHE_BUST);
    const releaseWasmUrl = window.FigmigAssets?.resolve(wasmUrl.href) || wasmUrl.href;
    wasmEngineRuntimePromise = module.default({ module_or_path: new URL(releaseWasmUrl) }).catch((error) => {
      wasmEngineRuntimePromise = null;
      throw error;
    });
  }
  return wasmEngineRuntimePromise;
}

export class WasmEngineBridge {
  constructor(module, wasmExports = null) {
    this.module = module;
    this.wasmExports = wasmExports || null;
    this.engine = new module.Engine();
    this.memory = this.resolveMemory();
    this.scene = null;
  }

  setWasmExports(wasmExports) {
    if (wasmExports) {
      this.wasmExports = wasmExports;
    }
    this.memory = this.resolveMemory();
  }

  resolveMemory() {
    return this.wasmExports?.memory || this.module?.memory || this.memory || null;
  }

  loadDocument(data, viewerContext) {
    this.engine.load_document_json(JSON.stringify({
      sourceFile: data?.sourceFile || '',
      manifestUrl: viewerContext?.manifestUrl || '',
      pageCount: Array.isArray(data?.pages) ? data.pages.length : 0,
      nodeCount: Array.isArray(data?.nodes) ? data.nodes.length : 0,
    }));
  }

  setScene(scene) {
    const normalizedScene = normalizeSceneSnapshot(scene) || {
      pageId: '',
      pageName: '',
      bounds: { x: 0, y: 0, w: 1, h: 1 },
      showPage: false,
      paintedRects: [],
      textQuads: [],
      textGlyphs: [],
      vectorTriangles: [],
      interactionNodes: [],
      frameLabelNodes: [],
      selectedRect: null,
      hoveredRect: null,
      selectedStrokeColor: [...SELECTION_STROKE_COLOR],
      selectedCornerRadius: 0,
      hoveredCornerRadius: 0,
      showSelectionHandles: false,
      selectionHandleMode: 'all',
      showGrid: false,
      showRulers: false,
      viewportCullRect: null,
    };
    this.scene = normalizedScene;
    this.engine.set_scene_snapshot_json(JSON.stringify(normalizedScene));
  }

  patchQueryScene(patch) {
    const nextScene = applyNormalizedQueryScenePatch(this.scene, patch);
    if (!nextScene || typeof this.engine?.patch_query_scene_json !== 'function') {
      return false;
    }
    const applied = this.engine.patch_query_scene_json(JSON.stringify({
      ...patch,
      interactionNodePatches: (patch.interactionNodePatches || []).map((entry) => ({
        index: Math.round(Number(entry?.index)),
        node: normalizeInteractionNode(entry?.node, Math.round(Number(entry?.index))),
      })),
      selectedRect: nextScene.selectedRect,
      hoveredRect: nextScene.hoveredRect,
      selectedStrokeColor: nextScene.selectedStrokeColor,
      selectedCornerRadius: nextScene.selectedCornerRadius,
      hoveredCornerRadius: nextScene.hoveredCornerRadius,
      showSelectionHandles: nextScene.showSelectionHandles,
      selectionHandleMode: nextScene.selectionHandleMode,
      viewportCullRect: nextScene.viewportCullRect,
    })) === true;
    if (!applied) {
      return false;
    }
    this.scene = nextScene;
    return true;
  }

  sceneResources() {
    if (typeof this.engine?.scene_resources_json !== 'function') {
      return collectSceneResourcesFromScene(this.scene);
    }
    try {
      return JSON.parse(this.engine.scene_resources_json() || '{}');
    } catch (_) {
      return collectSceneResourcesFromScene(this.scene);
    }
  }

  setCamera(camera) {
    this.engine.set_camera(
      Number(camera?.panX) || 0,
      Number(camera?.panY) || 0,
      Math.max(Number(camera?.zoom) || 0, 0.001),
      Number(camera?.viewportWidth) || 0,
      Number(camera?.viewportHeight) || 0,
      Number(camera?.dpr) || 1,
    );
  }

  pathBoundsFromPoints(points) {
    const tuple = this.engine.path_bounds_from_points(Float32Array.from(flattenPathPoints(points)));
    const values = Array.from(tuple || []);
    return values.length >= 4
      ? {
          x: tupleValue(values, 0),
          y: tupleValue(values, 1),
          width: tupleValue(values, 2, 1),
          height: tupleValue(values, 3, 1),
        }
      : null;
  }

  translatePoints(points, deltaX, deltaY) {
    const tuple = this.engine.translate_points(
      Float32Array.from(flattenPathPoints(points)),
      Number(deltaX) || 0,
      Number(deltaY) || 0,
    );
    return inflatePathPoints(tuple);
  }

  updatePointInPath(points, pointIndex, worldX, worldY) {
    const tuple = this.engine.update_point_in_path(
      Float32Array.from(flattenPathPoints(points)),
      Math.max(Math.round(Number(pointIndex) || 0), 0),
      Number(worldX) || 0,
      Number(worldY) || 0,
    );
    return inflatePathPoints(tuple);
  }

  penDraftClickAction(points, nextX, nextY, zoom) {
    const tuple = this.engine.pen_draft_click_action(
      Float32Array.from(flattenPathPoints(points)),
      Number(nextX) || 0,
      Number(nextY) || 0,
      Math.max(Number(zoom) || 0.001, 0.001),
    );
    const actionCode = Math.round(tupleValue(tuple, 0, PEN_DRAFT_ACTION_APPEND));
    const kind = actionCode === PEN_DRAFT_ACTION_CLOSE
      ? 'close'
      : actionCode === PEN_DRAFT_ACTION_IGNORE
        ? 'ignore'
        : 'append';
    return {
      kind,
      x: tupleValue(tuple, 1),
      y: tupleValue(tuple, 2),
    };
  }

  normalizeWorldRect(startX, startY, endX, endY) {
    const tuple = this.engine.normalize_world_rect(
      Number(startX) || 0,
      Number(startY) || 0,
      Number(endX) || 0,
      Number(endY) || 0,
    );
    return {
      x: tupleValue(tuple, 0),
      y: tupleValue(tuple, 1),
      width: tupleValue(tuple, 2, 0),
      height: tupleValue(tuple, 3, 0),
    };
  }

  draftRectWithModifiers(anchorX, anchorY, currentX, currentY, options = {}) {
    const tuple = this.engine.draft_rect_with_modifiers(
      Number(anchorX) || 0,
      Number(anchorY) || 0,
      Number(currentX) || 0,
      Number(currentY) || 0,
      options.keepSquare === true,
      options.fromCenter === true,
    );
    return {
      startX: tupleValue(tuple, 0),
      startY: tupleValue(tuple, 1),
      endX: tupleValue(tuple, 2),
      endY: tupleValue(tuple, 3),
    };
  }

  translateWorldRect(rect, deltaX, deltaY) {
    const safeRect = normalizeRect(rect);
    if (!safeRect) {
      return null;
    }
    const tuple = this.engine.translate_world_rect(
      safeRect.x,
      safeRect.y,
      safeRect.w,
      safeRect.h,
      Number(deltaX) || 0,
      Number(deltaY) || 0,
    );
    return {
      x: tupleValue(tuple, 0),
      y: tupleValue(tuple, 1),
      width: tupleValue(tuple, 2, 1),
      height: tupleValue(tuple, 3, 1),
    };
  }

  translateLineSegment(line, deltaX, deltaY) {
    const tuple = this.engine.translate_line_segment(
      Number(line?.x1) || 0,
      Number(line?.y1) || 0,
      Number(line?.x2) || 0,
      Number(line?.y2) || 0,
      Number(deltaX) || 0,
      Number(deltaY) || 0,
    );
    return {
      x1: tupleValue(tuple, 0),
      y1: tupleValue(tuple, 1),
      x2: tupleValue(tuple, 2),
      y2: tupleValue(tuple, 3),
    };
  }

  relativePointsForPath(points, originX, originY) {
    const tuple = this.engine.relative_points_for_path(
      Float32Array.from(flattenPathPoints(points)),
      Number(originX) || 0,
      Number(originY) || 0,
    );
    return inflatePathPoints(tuple);
  }

  lineBoxMetrics(startX, startY, endX, endY) {
    const tuple = this.engine.line_box_metrics(
      Number(startX) || 0,
      Number(startY) || 0,
      Number(endX) || 0,
      Number(endY) || 0,
    );
    return {
      x: tupleValue(tuple, 0),
      y: tupleValue(tuple, 1),
      width: tupleValue(tuple, 2, 1),
      height: tupleValue(tuple, 3, 1),
      localStartX: tupleValue(tuple, 4),
      localStartY: tupleValue(tuple, 5),
      localEndX: tupleValue(tuple, 6),
      localEndY: tupleValue(tuple, 7),
    };
  }

  commitPathPoints(points, minPoints = 2) {
    const tuple = this.engine.commit_path_points(
      Float32Array.from(flattenPathPoints(points)),
      Math.max(Math.round(Number(minPoints) || 0), 0),
    );
    return inflatePathPoints(tuple);
  }

  triangulatePolygon(points) {
    if (typeof this.engine?.triangulate_polygon !== 'function') {
      return null;
    }
    const tuple = this.engine.triangulate_polygon(
      Float32Array.from(flattenPathPoints(points)),
    );
    const values = Array.from(tuple || []);
    if (values.length < 6 || values.length % 6 !== 0) {
      return null;
    }
    const triangles = [];
    for (let index = 0; index < values.length; index += 6) {
      triangles.push([
        { x: tupleValue(values, index), y: tupleValue(values, index + 1) },
        { x: tupleValue(values, index + 2), y: tupleValue(values, index + 3) },
        { x: tupleValue(values, index + 4), y: tupleValue(values, index + 5) },
      ]);
    }
    return triangles;
  }

  triangulateCompoundPolygon(points, contourLengths, fillRule = 'NONZERO') {
    if (typeof this.engine?.triangulate_compound_polygon !== 'function') {
      return null;
    }
    const tuple = this.engine.triangulate_compound_polygon(
      Float32Array.from(flattenPathPoints(points)),
      Uint32Array.from(Array.isArray(contourLengths) ? contourLengths : []),
      String(fillRule || 'NONZERO').toUpperCase() === 'ODD' ? 1 : 0,
    );
    const values = Array.from(tuple || []);
    if (values.length < 6 || values.length % 6 !== 0) {
      return null;
    }
    const triangles = [];
    for (let index = 0; index < values.length; index += 6) {
      triangles.push([
        { x: tupleValue(values, index), y: tupleValue(values, index + 1) },
        { x: tupleValue(values, index + 2), y: tupleValue(values, index + 3) },
        { x: tupleValue(values, index + 4), y: tupleValue(values, index + 5) },
      ]);
    }
    return triangles;
  }

  commitLineSegment(startX, startY, endX, endY, minLength = 8) {
    const tuple = this.engine.commit_line_segment(
      Number(startX) || 0,
      Number(startY) || 0,
      Number(endX) || 0,
      Number(endY) || 0,
      Number(minLength) || 0,
    );
    const values = Array.from(tuple || []);
    return values.length >= 4
      ? {
          startX: tupleValue(values, 0),
          startY: tupleValue(values, 1),
          endX: tupleValue(values, 2),
          endY: tupleValue(values, 3),
        }
      : null;
  }

  commitRect(startX, startY, endX, endY, minWidth = 8, minHeight = 8) {
    const tuple = this.engine.commit_rect(
      Number(startX) || 0,
      Number(startY) || 0,
      Number(endX) || 0,
      Number(endY) || 0,
      Number(minWidth) || 0,
      Number(minHeight) || 0,
    );
    const values = Array.from(tuple || []);
    return values.length >= 4
      ? {
          x: tupleValue(values, 0),
          y: tupleValue(values, 1),
          width: tupleValue(values, 2, 1),
          height: tupleValue(values, 3, 1),
        }
      : null;
  }

  scaleUniformCornerRadius(radius, originW, originH, nextW, nextH) {
    return Number(this.engine.scale_uniform_corner_radius(
      Number(radius) || 0,
      Number(originW) || 0,
      Number(originH) || 0,
      Number(nextW) || 0,
      Number(nextH) || 0,
    )) || 0;
  }

  scaleCornerRadii(radii, originW, originH, nextW, nextH) {
    const values = Array.isArray(radii) ? radii : [0, 0, 0, 0];
    const tuple = this.engine.scale_corner_radii(
      Number(values[0]) || 0,
      Number(values[1]) || 0,
      Number(values[2]) || 0,
      Number(values[3]) || 0,
      Number(originW) || 0,
      Number(originH) || 0,
      Number(nextW) || 0,
      Number(nextH) || 0,
    );
    return [
      tupleValue(tuple, 0),
      tupleValue(tuple, 1),
      tupleValue(tuple, 2),
      tupleValue(tuple, 3),
    ];
  }

  hitTestNodeAtWorldPoint(worldX, worldY) {
    const hitIndex = this.engine.hit_test_node_at_world_point(
      Number(worldX) || 0,
      Number(worldY) || 0,
    );
    return hitIndex >= 0 ? this.scene?.interactionNodes?.[hitIndex]?.sourceId || null : null;
  }

  visibleInteractionNodeIndices(limit = Number.POSITIVE_INFINITY) {
    const maxResults = Number.isFinite(limit)
      ? limit
      : (this.scene?.interactionNodes?.length || 0);
    return tupleIndices(this.engine.visible_interaction_node_indices(
      Math.max(Math.round(Number(maxResults) || 0), 0),
    ));
  }

  visibleFrameLabelIndices(minWidth = 0, minHeight = 0, limit = Number.POSITIVE_INFINITY) {
    const maxResults = Number.isFinite(limit)
      ? limit
      : (this.scene?.frameLabelNodes?.length || 0);
    return tupleIndices(this.engine.visible_frame_label_indices(
      Number(minWidth) || 0,
      Number(minHeight) || 0,
      Math.max(Math.round(Number(maxResults) || 0), 0),
    ));
  }

  selectionHandleAtViewportPoint(viewportX, viewportY, hitRadiusPx) {
    const handleCode = this.engine.selection_handle_at_viewport_point(
      Number(viewportX) || 0,
      Number(viewportY) || 0,
      Number(hitRadiusPx) || 0,
    );
    return handleNameFromCode(handleCode);
  }

  resizeRectWithModifiers(originRect, handle, point, modifiers = {}) {
    const safeRect = normalizeRect(originRect);
    if (!safeRect) {
      return null;
    }
    // The Rust entry point uses the document minimum of one pixel.
    // Preserve a caller's larger explicit limit without changing its ABI.
    if (Number(modifiers.minSize) > DOCUMENT_RESIZE_MIN_SIZE) {
      return resizeRectWithHandle(safeRect, handleCodeFromName(handle), point?.worldX, point?.worldY, modifiers);
    }
    const tuple = this.engine.resize_rect_with_modifiers(
      safeRect.x,
      safeRect.y,
      safeRect.w,
      safeRect.h,
      handleCodeFromName(handle),
      Number(point?.worldX) || 0,
      Number(point?.worldY) || 0,
      modifiers.keepAspect === true,
      modifiers.fromCenter === true,
    );
    return {
      x: tupleValue(tuple, 0),
      y: tupleValue(tuple, 1),
      width: tupleValue(tuple, 2, 1),
      height: tupleValue(tuple, 3, 1),
    };
  }

  constrainLineEndpoint(startX, startY, endX, endY) {
    const tuple = this.engine.constrain_line_endpoint(
      Number(startX) || 0,
      Number(startY) || 0,
      Number(endX) || 0,
      Number(endY) || 0,
    );
    return {
      x: tupleValue(tuple, 0),
      y: tupleValue(tuple, 1),
    };
  }

  viewportPointToScene(viewportX, viewportY, bounds) {
    const safeBounds = normalizeRect(bounds) || { x: 0, y: 0, w: 1, h: 1 };
    const tuple = this.engine.viewport_point_to_scene(
      Number(viewportX) || 0,
      Number(viewportY) || 0,
      safeBounds.x,
      safeBounds.y,
      safeBounds.w,
      safeBounds.h,
    );
    return {
      sceneX: tupleValue(tuple, 0),
      sceneY: tupleValue(tuple, 1),
      worldX: tupleValue(tuple, 2),
      worldY: tupleValue(tuple, 3),
      bounds: safeBounds,
    };
  }

  worldRectToViewportRect(rect, bounds) {
    const safeRect = normalizeRect(rect);
    const safeBounds = normalizeRect(bounds);
    if (!safeRect || !safeBounds) {
      return null;
    }
    const tuple = this.engine.world_rect_to_viewport(
      safeRect.x,
      safeRect.y,
      safeRect.w,
      safeRect.h,
      safeBounds.x,
      safeBounds.y,
    );
    return {
      x: tupleValue(tuple, 0),
      y: tupleValue(tuple, 1),
      width: tupleValue(tuple, 2, 1),
      height: tupleValue(tuple, 3, 1),
    };
  }

  worldViewportRect(bounds, insets, paddingPx = 180) {
    const safeBounds = normalizeRect(bounds) || { x: 0, y: 0, w: 1, h: 1 };
    const safeInsets = normalizeInsets(insets);
    const tuple = this.engine.world_viewport_rect(
      safeBounds.x,
      safeBounds.y,
      safeBounds.w,
      safeBounds.h,
      safeInsets.left,
      safeInsets.top,
      safeInsets.right,
      safeInsets.bottom,
      Number(paddingPx) || 0,
    );
    return {
      x: tupleValue(tuple, 0),
      y: tupleValue(tuple, 1),
      width: tupleValue(tuple, 2, 1),
      height: tupleValue(tuple, 3, 1),
    };
  }

  fitCameraToSceneBounds(bounds, insets, paddingX = 20, paddingTop = 18, paddingBottom = 30) {
    const safeBounds = normalizeRect(bounds);
    if (!safeBounds) {
      return null;
    }
    const safeInsets = normalizeInsets(insets);
    const tuple = this.engine.fit_camera_to_scene_bounds(
      safeBounds.x,
      safeBounds.y,
      safeBounds.w,
      safeBounds.h,
      safeInsets.left,
      safeInsets.top,
      safeInsets.right,
      safeInsets.bottom,
      Number(paddingX) || 0,
      Number(paddingTop) || 0,
      Number(paddingBottom) || 0,
    );
    return {
      fitScale: tupleValue(tuple, 0, CANVAS_ZOOM_MIN_SCALE),
      panX: tupleValue(tuple, 1),
      panY: tupleValue(tuple, 2),
    };
  }

  zoomCameraAboutViewportPoint(nextScale, viewportX, viewportY, fitScale, insets) {
    const safeInsets = normalizeInsets(insets);
    const tuple = this.engine.zoom_camera_about_viewport_point(
      Number(nextScale) || 0,
      Number(viewportX) || 0,
      Number(viewportY) || 0,
      Number(fitScale) || 0,
      safeInsets.left,
      safeInsets.top,
    );
    return {
      scale: tupleValue(tuple, 0, 1),
      panX: tupleValue(tuple, 1),
      panY: tupleValue(tuple, 2),
    };
  }

  centerCameraOnSceneRect(rect, insets) {
    const safeRect = normalizeRect(rect);
    if (!safeRect) {
      return null;
    }
    const safeInsets = normalizeInsets(insets);
    const tuple = this.engine.center_camera_on_scene_rect(
      safeRect.x,
      safeRect.y,
      safeRect.w,
      safeRect.h,
      safeInsets.left,
      safeInsets.top,
      safeInsets.right,
      safeInsets.bottom,
    );
    return {
      panX: tupleValue(tuple, 0),
      panY: tupleValue(tuple, 1),
    };
  }

  frame() {
    this.memory = this.resolveMemory();
    const frameStart = performance.now();
    const wasmFrameStart = performance.now();
    this.engine.frame();
    const wasmFrameMs = performance.now() - wasmFrameStart;
    this.memory = this.resolveMemory();
    const decodeStart = performance.now();
    const commands = decodeWasmCommandBuffer(
      this.memory,
      this.engine.command_buffer_ptr(),
      this.engine.command_buffer_len(),
    );
    const commandDecodeMs = performance.now() - decodeStart;
    return {
      clearColor: DEFAULT_CLEAR_COLOR,
      commands,
      timing: {
        commandGenerationMs: wasmFrameMs,
        wasmFrameMs,
        commandDecodeMs,
        totalMs: performance.now() - frameStart,
      },
    };
  }

  apiVersion() {
    return typeof this.engine?.api_version === 'function'
      ? Number(this.engine.api_version()) || 0
      : 0;
  }
}

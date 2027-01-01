import { appendMapList, buildCameraSignature, buildOrderedDrawBatchesFromRawCommands, createDrawBatchCache, createFrameStats, createRenderProfileFlags, directCommandSignature, mergeOrderedDrawBatches, roundTiming, sceneDrawableSourceSignature, splitOrderedDrawBatchesByCoordinateSpace, worldBatchKindForCommand } from './batches.js';
import { cameraZoom } from './camera.js';
import { MockEngineBridge, WasmEngineBridge, initializeWasmEngineRuntime } from './bridges.js';
import { DEFAULT_CLEAR_COLOR, DIRTY_CAMERA, DIRTY_COMMANDS, DIRTY_RENDER, DIRTY_RESOURCES, MOCK_ENGINE_API_VERSION, REQUIRED_WASM_API_VERSION, WASM_ENGINE_CACHE_BUST } from './constants.js';
import { projectCommand } from './projector.js';
import { WebGLSceneRenderer } from './renderer.js';
import { GpuResourceRegistry } from './resources.js';
import { bridgeSceneSnapshot, buildSceneDirectCommands } from './snapshot.js';

function normalizeClearColor(clearColor) {
  const source = Array.isArray(clearColor) && clearColor.length >= 4
    ? clearColor
    : DEFAULT_CLEAR_COLOR;
  return source.slice(0, 4).map((channel, index) => {
    const value = Number(channel);
    return Number.isFinite(value)
      ? Math.min(Math.max(value, 0), 1)
      : DEFAULT_CLEAR_COLOR[index];
  });
}

export class EngineHost {
  constructor(options) {
    this.destroyed = false;
    this.layerEl = options?.layerEl || null;
    this.canvasEl = options?.canvasEl || null;
    this.viewportEl = options?.viewportEl || null;
    this.queryOnly = options?.queryOnly === true;
    this.clearColor = normalizeClearColor(options?.clearColor);
    this.renderer = this.queryOnly ? null : new WebGLSceneRenderer(this.canvasEl, {
      colorSpace: options?.colorSpace || '',
    });
    if (this.renderer) {
      this.renderer.onInvalidate = () => this.render();
      this.renderer.onContextStateChange = (contextState) => {
        if (this.destroyed) return;
        if (this.layerEl) {
          this.layerEl.hidden = true;
          this.layerEl.dataset.engineContext = contextState;
        }
        this.warmed = false;
        this.markResourcesDirty();
        this.markCommandsDirty();
        this.markCameraDirty();
        if (typeof this.onInvalidate === 'function') {
          // Let the viewer publish its latest scene before revealing the new
          // carrier. The old scene may belong to a page left during GPU loss.
          this.onInvalidate({ contextState });
        } else if (this.scene) {
          this.render();
        } else {
          this.renderer.clear(this.clearColor);
        }
      };
    }
    this.bridge = new MockEngineBridge();
    this.scene = null;
    this.sceneSourceRef = null;
    this.sceneSignature = '';
    this.sceneDirectCommands = [];
    this.sceneDirectCommandSignature = '';
    this.sceneDrawableSignature = '';
    this.sceneDirectCommandSourceRef = null;
    this.camera = {
      panX: 0,
      panY: 0,
      zoom: 1,
      viewportWidth: 0,
      viewportHeight: 0,
      dpr: 1,
    };
    this.cameraSignature = buildCameraSignature(this.camera);
    this.documentPayload = null;
    this.resourceRegistry = new GpuResourceRegistry();
    this.resourceManifest = null;
    this.dirtyFlags = DIRTY_COMMANDS | DIRTY_RESOURCES | DIRTY_CAMERA | DIRTY_RENDER;
    this.commandCache = {
      version: 0,
      decoded: [],
      clearColor: DEFAULT_CLEAR_COLOR,
      resourceVersion: -1,
      initialized: false,
    };
    this.rawCommandCache = {
      commandVersion: -1,
      directCommandSignature: '',
      commands: [],
      projectableEntries: [],
      directCommandStartIndex: 0,
    };
    this.projectedFrameCache = {
      version: 0,
      commandVersion: -1,
      resourceVersion: -1,
      directCommandSignature: '',
      cameraSignature: '',
      frame: null,
    };
    this.drawBatchCache = createDrawBatchCache();
    this.worldBatchCache = {
      version: '',
      batches: [],
    };
    this.lastRenderTiming = null;
    this.lastSceneUpdateTiming = null;
    this.lastCommandFrameTiming = null;
    this.profileFlags = createRenderProfileFlags();
    this.runtimePromise = null;
    this.warmed = false;
    this.forceMockEngine = options?.forceMockEngine === true;
    if (!this.isReady()) {
      if (this.layerEl) {
        this.layerEl.hidden = true;
      }
      return;
    }
    if (this.layerEl) {
      this.layerEl.hidden = false;
      this.layerEl.dataset.engineRuntime = 'mock';
    }
    if (!this.forceMockEngine) {
      this.tryLoadWasmBridge();
    }
  }

  isReady() {
    return !this.destroyed && (this.queryOnly || !!this.renderer?.isReady?.());
  }

  apiVersion() {
    const version = typeof this.bridge?.apiVersion === 'function'
      ? this.bridge.apiVersion()
      : 0;
    return version > 0 ? version : MOCK_ENGINE_API_VERSION;
  }

  directCommandVersion() {
    return this.sceneDirectCommandSignature;
  }

  refreshRawCommandCache() {
    const directCommandSignature = this.directCommandVersion();
    if (
      this.rawCommandCache.commandVersion === this.commandCache.version &&
      this.rawCommandCache.directCommandSignature === directCommandSignature
    ) {
      return this.rawCommandCache;
    }
    const directCommandStartIndex = this.commandCache.decoded?.length || 0;
    const commands = (this.commandCache.decoded || []).concat(this.sceneDirectCommands || []);
    const projectableEntries = [];
    commands.forEach((command, index) => {
      if (command) {
        this.rehydrateCommand(command);
      }
      if (!command || (command.screenSpace !== true && worldBatchKindForCommand(command))) {
        return;
      }
      projectableEntries.push({ command, index });
    });
    this.rawCommandCache = {
      commandVersion: this.commandCache.version,
      directCommandSignature,
      commands,
      projectableEntries,
      directCommandStartIndex,
    };
    return this.rawCommandCache;
  }

  markRenderDirty() {
    this.dirtyFlags |= DIRTY_RENDER;
  }

  markCameraDirty() {
    this.dirtyFlags |= DIRTY_CAMERA | DIRTY_RENDER;
    if (this.sceneCommandsDependOnCamera()) {
      this.dirtyFlags |= DIRTY_COMMANDS;
    }
  }

  markCommandsDirty() {
    this.dirtyFlags |= DIRTY_COMMANDS | DIRTY_RENDER;
  }

  markResourcesDirty() {
    this.dirtyFlags |= DIRTY_RESOURCES | DIRTY_RENDER;
  }

  sceneCommandsDependOnCamera() {
    return !!(
      this.scene?.showGrid ||
      this.scene?.showRulers ||
      this.scene?.selectedRect ||
      this.scene?.hoveredRect ||
      this.scene?.showSelectionHandles
    );
  }

  loadDocument(data, viewerContext) {
    this.documentPayload = { data, viewerContext };
    this.bridge.loadDocument(data, viewerContext);
    this.markCommandsDirty();
    this.render();
  }

  warmup(width = 64, height = 64, dpr = 1) {
    if (this.queryOnly || !this.renderer?.isReady?.() || this.warmed) {
      return;
    }
    const safeWidth = Math.max(Number(width) || 64, 1);
    const safeHeight = Math.max(Number(height) || 64, 1);
    const safeDpr = Math.max(Number(dpr) || 1, 1);
    try {
      this.renderer.resize?.(safeWidth, safeHeight, safeDpr);
      const warmCommand = {
        kind: 'fillRect',
        x: -100000,
        y: -100000,
        w: 1,
        h: 1,
        color: [0, 0, 0, 0],
        drawOrder: 0,
      };
      this.renderer.render({
        clearColor: this.clearColor || DEFAULT_CLEAR_COLOR,
        commands: [warmCommand],
        orderedBatches: buildOrderedDrawBatchesFromRawCommands(
          [warmCommand],
          new Map(),
          -1,
          -1,
        ),
        camera: {
          panX: 0,
          panY: 0,
          zoom: 1,
          viewportWidth: safeWidth,
          viewportHeight: safeHeight,
          dpr: safeDpr,
        },
        bounds: { x: 0, y: 0, w: 1, h: 1 },
      });
    } finally {
      this.warmed = true;
      this.dirtyFlags |= DIRTY_CAMERA | DIRTY_RENDER;
    }
  }

  resize(width, height, dpr) {
    if (this.destroyed) {
      return;
    }
    const nextWidth = Number(width) || 0;
    const nextHeight = Number(height) || 0;
    const nextDpr = Number(dpr) || 1;
    this.renderer?.resize?.(nextWidth, nextHeight, nextDpr);
    this.camera.viewportWidth = nextWidth;
    this.camera.viewportHeight = nextHeight;
    this.camera.dpr = nextDpr;
    const nextSignature = buildCameraSignature(this.camera);
    if (nextSignature === this.cameraSignature) {
      return;
    }
    this.cameraSignature = nextSignature;
    this.bridge.setCamera(this.camera);
    this.markCameraDirty();
  }

  setScene(scene) {
    this.scene = scene;
    const nextSceneSignature = scene?.renderHostSignature || '';
    if (
      scene === this.sceneSourceRef ||
      (nextSceneSignature && nextSceneSignature === this.sceneSignature)
    ) {
      this.sceneSourceRef = scene;
      return;
    }
    this.sceneSourceRef = scene;
    this.sceneSignature = nextSceneSignature;
    // The viewer computes this complete signature while splitting the scene.
    // Reuse it here instead of hashing the same large drawable list twice.
    const nextDrawableSignature = this.queryOnly ? 'query-only' : (scene?.renderHostDrawableSignature || sceneDrawableSourceSignature(scene));
    const directCommands = (
      this.queryOnly
        ? []
        : (
            nextDrawableSignature &&
            nextDrawableSignature === this.sceneDrawableSignature &&
            this.sceneDirectCommandSourceRef &&
            this.sceneDirectCommands
          )
            ? this.sceneDirectCommands
            : buildSceneDirectCommands(scene)
    );
    this.sceneDirectCommands = directCommands;
    this.sceneDrawableSignature = nextDrawableSignature;
    this.sceneDirectCommandSourceRef = scene;
    // Keep this keyed to the actual commands, not renderHostSignature:
    // document tile/cull signatures can change while the promoted vector
    // commands stay identical. If we reuse renderHostSignature here, large
    // vector buffers are reuploaded after tile backfill and cause zoom/pan
    // GPU spikes.
    this.sceneDirectCommandSignature = directCommandSignature(directCommands);
    const sceneUpdateStart = performance.now();
    const snapshotStart = performance.now();
    this.bridge.setScene(bridgeSceneSnapshot(scene));
    const snapshotMs = performance.now() - snapshotStart;
    const manifestStart = performance.now();
    this.resourceManifest = typeof this.bridge?.sceneResources === 'function'
      ? this.bridge.sceneResources()
      : null;
    const resourceManifestMs = performance.now() - manifestStart;
    this.lastSceneUpdateTiming = {
      snapshotMs,
      resourceManifestMs,
      totalMs: performance.now() - sceneUpdateStart,
    };
    this.projectedFrameCache.directCommandSignature = '';
    this.markResourcesDirty();
    this.markCommandsDirty();
  }

  patchQueryScene(patch) {
    if (!this.queryOnly || !this.scene || typeof this.bridge?.patchQueryScene !== 'function') {
      return false;
    }
    const patchStartedAt = performance.now();
    if (this.bridge.patchQueryScene(patch) !== true) {
      return false;
    }
    this.scene = this.bridge.scene;
    // A later complete snapshot must never be skipped merely because this
    // small query-only mutation retained the previous source reference.
    this.sceneSourceRef = this.scene;
    this.sceneSignature = '';
    this.lastSceneUpdateTiming = {
      snapshotMs: performance.now() - patchStartedAt,
      resourceManifestMs: 0,
      totalMs: performance.now() - patchStartedAt,
      incrementalQueryPatch: true,
    };
    return true;
  }

  setCamera(camera) {
    const nextCamera = {
      ...this.camera,
      ...camera,
      zoom: cameraZoom(camera?.zoom, this.camera.zoom),
    };
    const nextSignature = buildCameraSignature(nextCamera);
    this.camera = nextCamera;
    if (nextSignature === this.cameraSignature) {
      return;
    }
    this.cameraSignature = nextSignature;
    this.bridge.setCamera(this.camera);
    this.markCameraDirty();
  }

  pathBoundsFromPoints(points) {
    return typeof this.bridge?.pathBoundsFromPoints === 'function'
      ? this.bridge.pathBoundsFromPoints(points)
      : null;
  }

  translatePoints(points, deltaX, deltaY) {
    return typeof this.bridge?.translatePoints === 'function'
      ? this.bridge.translatePoints(points, deltaX, deltaY)
      : null;
  }

  updatePointInPath(points, pointIndex, worldX, worldY) {
    return typeof this.bridge?.updatePointInPath === 'function'
      ? this.bridge.updatePointInPath(points, pointIndex, worldX, worldY)
      : null;
  }

  penDraftClickAction(points, nextX, nextY, zoom) {
    return typeof this.bridge?.penDraftClickAction === 'function'
      ? this.bridge.penDraftClickAction(points, nextX, nextY, zoom)
      : null;
  }

  normalizeWorldRect(startX, startY, endX, endY) {
    return typeof this.bridge?.normalizeWorldRect === 'function'
      ? this.bridge.normalizeWorldRect(startX, startY, endX, endY)
      : null;
  }

  draftRectWithModifiers(anchorX, anchorY, currentX, currentY, options = {}) {
    return typeof this.bridge?.draftRectWithModifiers === 'function'
      ? this.bridge.draftRectWithModifiers(anchorX, anchorY, currentX, currentY, options)
      : null;
  }

  translateWorldRect(rect, deltaX, deltaY) {
    return typeof this.bridge?.translateWorldRect === 'function'
      ? this.bridge.translateWorldRect(rect, deltaX, deltaY)
      : null;
  }

  translateLineSegment(line, deltaX, deltaY) {
    return typeof this.bridge?.translateLineSegment === 'function'
      ? this.bridge.translateLineSegment(line, deltaX, deltaY)
      : null;
  }

  relativePointsForPath(points, originX, originY) {
    return typeof this.bridge?.relativePointsForPath === 'function'
      ? this.bridge.relativePointsForPath(points, originX, originY)
      : null;
  }

  lineBoxMetrics(startX, startY, endX, endY) {
    return typeof this.bridge?.lineBoxMetrics === 'function'
      ? this.bridge.lineBoxMetrics(startX, startY, endX, endY)
      : null;
  }

  commitPathPoints(points, minPoints = 2) {
    return typeof this.bridge?.commitPathPoints === 'function'
      ? this.bridge.commitPathPoints(points, minPoints)
      : null;
  }

  triangulatePolygon(points) {
    return typeof this.bridge?.triangulatePolygon === 'function'
      ? this.bridge.triangulatePolygon(points)
      : null;
  }

  triangulateCompoundPolygon(points, contourLengths, fillRule = 'NONZERO') {
    return typeof this.bridge?.triangulateCompoundPolygon === 'function'
      ? this.bridge.triangulateCompoundPolygon(points, contourLengths, fillRule)
      : null;
  }

  commitLineSegment(startX, startY, endX, endY, minLength = 8) {
    return typeof this.bridge?.commitLineSegment === 'function'
      ? this.bridge.commitLineSegment(startX, startY, endX, endY, minLength)
      : null;
  }

  commitRect(startX, startY, endX, endY, minWidth = 8, minHeight = 8) {
    return typeof this.bridge?.commitRect === 'function'
      ? this.bridge.commitRect(startX, startY, endX, endY, minWidth, minHeight)
      : null;
  }

  scaleUniformCornerRadius(radius, originW, originH, nextW, nextH) {
    return typeof this.bridge?.scaleUniformCornerRadius === 'function'
      ? this.bridge.scaleUniformCornerRadius(radius, originW, originH, nextW, nextH)
      : 0;
  }

  scaleCornerRadii(radii, originW, originH, nextW, nextH) {
    return typeof this.bridge?.scaleCornerRadii === 'function'
      ? this.bridge.scaleCornerRadii(radii, originW, originH, nextW, nextH)
      : [0, 0, 0, 0];
  }

  hitTestNodeAtWorldPoint(worldX, worldY) {
    if (!this.scene) {
      return null;
    }
    return typeof this.bridge?.hitTestNodeAtWorldPoint === 'function'
      ? this.bridge.hitTestNodeAtWorldPoint(worldX, worldY)
      : null;
  }

  visibleInteractionNodeIndices(limit = Number.POSITIVE_INFINITY) {
    if (!this.scene) {
      return [];
    }
    return typeof this.bridge?.visibleInteractionNodeIndices === 'function'
      ? this.bridge.visibleInteractionNodeIndices(limit)
      : [];
  }

  visibleFrameLabelIndices(minWidth = 0, minHeight = 0, limit = Number.POSITIVE_INFINITY) {
    if (!this.scene) {
      return [];
    }
    return typeof this.bridge?.visibleFrameLabelIndices === 'function'
      ? this.bridge.visibleFrameLabelIndices(minWidth, minHeight, limit)
      : [];
  }

  selectionHandleAtViewportPoint(viewportX, viewportY, hitRadiusPx) {
    if (!this.scene) {
      return null;
    }
    return typeof this.bridge?.selectionHandleAtViewportPoint === 'function'
      ? this.bridge.selectionHandleAtViewportPoint(viewportX, viewportY, hitRadiusPx)
      : null;
  }

  resizeRectWithModifiers(originRect, handle, point, modifiers = {}) {
    return typeof this.bridge?.resizeRectWithModifiers === 'function'
      ? this.bridge.resizeRectWithModifiers(originRect, handle, point, modifiers)
      : null;
  }

  constrainLineEndpoint(startX, startY, endX, endY) {
    return typeof this.bridge?.constrainLineEndpoint === 'function'
      ? this.bridge.constrainLineEndpoint(startX, startY, endX, endY)
      : null;
  }

  viewportPointToScene(viewportX, viewportY, bounds) {
    return typeof this.bridge?.viewportPointToScene === 'function'
      ? this.bridge.viewportPointToScene(viewportX, viewportY, bounds)
      : null;
  }

  worldRectToViewportRect(rect, bounds) {
    return typeof this.bridge?.worldRectToViewportRect === 'function'
      ? this.bridge.worldRectToViewportRect(rect, bounds)
      : null;
  }

  worldViewportRect(bounds, insets, paddingPx = 180) {
    return typeof this.bridge?.worldViewportRect === 'function'
      ? this.bridge.worldViewportRect(bounds, insets, paddingPx)
      : null;
  }

  fitCameraToSceneBounds(bounds, insets, paddingX = 20, paddingTop = 18, paddingBottom = 30) {
    return typeof this.bridge?.fitCameraToSceneBounds === 'function'
      ? this.bridge.fitCameraToSceneBounds(bounds, insets, paddingX, paddingTop, paddingBottom)
      : null;
  }

  zoomCameraAboutViewportPoint(nextScale, viewportX, viewportY, fitScale, insets) {
    return typeof this.bridge?.zoomCameraAboutViewportPoint === 'function'
      ? this.bridge.zoomCameraAboutViewportPoint(nextScale, viewportX, viewportY, fitScale, insets)
      : null;
  }

  centerCameraOnSceneRect(rect, insets) {
    return typeof this.bridge?.centerCameraOnSceneRect === 'function'
      ? this.bridge.centerCameraOnSceneRect(rect, insets)
      : null;
  }

  renderTiming() {
    return this.lastRenderTiming ? { ...this.lastRenderTiming } : null;
  }

  isDirty() {
    return this.dirtyFlags !== 0;
  }

  renderProfileSummary() {
    const timing = this.renderTiming();
    if (!timing) {
      return null;
    }
    return {
      totalMs: roundTiming(timing.totalMs),
      gpuRenderMs: roundTiming(timing.gpuRenderMs),
      resourcesMs: roundTiming(timing.resourcesMs),
      commandsMs: roundTiming(timing.commandsMs),
      projectMs: roundTiming(timing.projectMs),
      batchBuildMs: roundTiming(timing.batchBuildMs),
      uploadMs: roundTiming(timing.uploadMs),
      drawCalls: timing.totalDrawCalls,
      fallbackItems: timing.fallbackItemCount,
      effectItems: timing.effectItemCount,
      effectBatches: timing.effectBatchCount,
      overlayItems: timing.overlayItemCount,
      overlayBatches: timing.overlayBatchCount,
      instances: {
        solid: timing.solidInstances,
        stroke: timing.strokeInstances,
        image: timing.imageInstances,
        text: timing.textInstances,
        gradient: timing.gradientInstances,
        vector: timing.vectorInstances,
      },
      fallbacks: {
        raster: timing.fallbackRasterCount,
        text: timing.fallbackTextCount,
        vector: timing.fallbackVectorCount,
        nonBatched: timing.fallbackNonBatchedCount,
        unsupported: timing.fallbackUnsupportedCount,
      },
      bytesUploaded: timing.bytesUploaded,
      drawMs: {
        shape: roundTiming(timing.shapeDrawMs),
        image: roundTiming(timing.imageDrawMs),
        text: roundTiming(timing.textDrawMs),
        gradient: roundTiming(timing.gradientDrawMs),
        effect: roundTiming(timing.effectDrawMs),
        overlay: roundTiming(timing.overlayDrawMs),
        fallback: roundTiming(timing.fallbackDrawMs),
      },
      effects: {
        dropShadow: {
          count: timing.dropShadowCount,
          ms: roundTiming(timing.dropShadowMs),
        },
        innerShadow: {
          count: timing.innerShadowCount,
          ms: roundTiming(timing.innerShadowMs),
        },
        backgroundBlur: {
          count: timing.backgroundBlurCount,
          ms: roundTiming(timing.backgroundBlurMs),
          copyMs: roundTiming(timing.backgroundBlurCopyMs),
          drawMs: roundTiming(timing.backgroundBlurDrawMs),
          passes: timing.backgroundBlurPasses,
          copies: timing.blurCopyCount,
          textureReallocations: timing.blurTextureReallocations,
        },
      },
    };
  }

  maybeLogRenderProfile() {
    if (!this.profileFlags?.log || !this.lastRenderTiming) {
      return;
    }
    // Guarded by query/localStorage so normal frames avoid console work.
    console.debug('[figma-viewer] render profile', JSON.stringify(this.renderProfileSummary()));
  }

  refreshSceneResources() {
    const changed = this.resourceRegistry.update(this.scene, this.resourceManifest);
    if (changed) {
      this.dirtyFlags |= DIRTY_COMMANDS;
    }
    return changed;
  }

  refreshDecodedCommands() {
    const frame = this.bridge.frame();
    const decoded = Array.isArray(frame?.commands) ? frame.commands : [];
    this.lastCommandFrameTiming = frame?.timing
      ? {
          commandGenerationMs: Number(frame.timing.commandGenerationMs) || 0,
          wasmFrameMs: Number(frame.timing.wasmFrameMs) || 0,
          commandDecodeMs: Number(frame.timing.commandDecodeMs) || 0,
          totalMs: Number(frame.timing.totalMs) || 0,
        }
      : null;
    this.commandCache = {
      version: this.commandCache.version + 1,
      decoded,
      clearColor: frame?.clearColor || DEFAULT_CLEAR_COLOR,
      resourceVersion: this.resourceRegistry.version,
      initialized: true,
    };
    this.projectedFrameCache.frame = null;
    this.projectedFrameCache.commandVersion = -1;
    return decoded.length;
  }

  rehydrateCommand(projectedCommand) {
    if (projectedCommand?.kind === 'imageRect' && !projectedCommand.imageUrl) {
      projectedCommand.imageUrl = this.resourceRegistry.imageUrlForId(projectedCommand.imageId);
    }
    if (projectedCommand?.kind === 'imageRect' && !projectedCommand.imageUrl && !projectedCommand.imageSource) {
      const sourceRecord = this.resourceRegistry.sourceForImageId(projectedCommand.imageId);
      if (sourceRecord?.source) {
        projectedCommand.imageSourceKey = sourceRecord.key;
        projectedCommand.imageSource = sourceRecord.source;
      }
    }
    if (projectedCommand?.kind === 'textGlyph' && !projectedCommand.imageSource) {
      const textureRecord = this.resourceRegistry.textureSourceForId(projectedCommand.textureId);
      if (textureRecord?.source) {
        projectedCommand.imageSourceKey = `text-atlas:${projectedCommand.textureId}`;
        projectedCommand.imageSource = textureRecord.source;
      }
    }
    if (projectedCommand?.kind === 'linearGradientRect' && !projectedCommand.gradient) {
      projectedCommand.gradient = this.resourceRegistry.gradientForId(projectedCommand.gradientId);
    }
    return projectedCommand;
  }

  refreshProjectedFrame() {
    const cameraSignature = buildCameraSignature(this.camera);
    const sceneDirectCommandSignature = this.directCommandVersion();
    if (
      this.projectedFrameCache.frame &&
      this.projectedFrameCache.commandVersion === this.commandCache.version &&
      this.projectedFrameCache.directCommandSignature === sceneDirectCommandSignature &&
      this.projectedFrameCache.cameraSignature === cameraSignature &&
      this.projectedFrameCache.resourceVersion === this.resourceRegistry.version
    ) {
      return this.projectedFrameCache.frame;
    }
    const commands = [];
    const projectedByIndex = new Map();
    const rawCommandCache = this.refreshRawCommandCache();
    const rawCommands = rawCommandCache.commands;
    const directCommandStartIndex = rawCommandCache.directCommandStartIndex ?? rawCommands.length;
    rawCommandCache.projectableEntries.forEach(({ command, index }) => {
      const projectedCommand = this.rehydrateCommand(projectCommand(command, this.camera, this.scene?.bounds));
      if (projectedCommand) {
        projectedByIndex.set(index, projectedCommand);
        commands.push(projectedCommand);
      }
    });
    const frame = {
      clearColor: this.clearColor || this.commandCache.clearColor || DEFAULT_CLEAR_COLOR,
      commands,
      projectedByIndex,
      rawCommands,
      directCommandStartIndex,
      camera: { ...this.camera },
      bounds: this.scene?.bounds ? { ...this.scene.bounds } : null,
    };
    this.projectedFrameCache = {
      version: this.projectedFrameCache.version + 1,
      commandVersion: this.commandCache.version,
      resourceVersion: this.resourceRegistry.version,
      directCommandSignature: sceneDirectCommandSignature,
      cameraSignature,
      frame,
    };
    return frame;
  }

  refreshDrawBatches() {
    const projectedVersion = this.projectedFrameCache.version;
    const commandVersion = this.commandCache.version;
    const resourceVersion = this.resourceRegistry.version;
    if (
      this.drawBatchCache.sourceProjectedVersion === projectedVersion &&
      this.drawBatchCache.sourceCommandVersion === commandVersion &&
      this.drawBatchCache.sourceResourceVersion === resourceVersion
    ) {
      return this.drawBatchCache;
    }

    const frame = this.projectedFrameCache.frame || {};
    const commands = frame.commands || [];
    const rawCommands = frame.rawCommands || this.commandCache.decoded;
    const nextVersion = this.drawBatchCache.version + 1;
    const batches = createDrawBatchCache(nextVersion);
    batches.sourceProjectedVersion = projectedVersion;
    batches.sourceCommandVersion = commandVersion;
    batches.sourceResourceVersion = resourceVersion;
    const worldBatchVersion = [
      this.commandCache.version,
      this.commandCache.resourceVersion,
      this.directCommandVersion(),
    ].join('|');
    let orderedBatches = null;
    let worldBatches = null;
    if (
      this.worldBatchCache.version === worldBatchVersion &&
      Array.isArray(this.worldBatchCache.batches)
    ) {
      worldBatches = this.worldBatchCache.batches;
    } else {
      const allBatches = buildOrderedDrawBatchesFromRawCommands(
        rawCommands,
        new Map(),
        nextVersion,
        commandVersion,
        true,
        frame.directCommandStartIndex ?? rawCommands.length,
        this.directCommandVersion(),
      );
      worldBatches = splitOrderedDrawBatchesByCoordinateSpace(allBatches).world;
      this.worldBatchCache = {
        version: worldBatchVersion,
        batches: worldBatches,
      };
    }
    const screenBatches = frame.projectedByIndex?.size
      ? splitOrderedDrawBatchesByCoordinateSpace(
        buildOrderedDrawBatchesFromRawCommands(
          rawCommands,
          frame.projectedByIndex,
          nextVersion,
          commandVersion,
          false,
          frame.directCommandStartIndex ?? rawCommands.length,
          this.directCommandVersion(),
        ),
      ).screen
      : [];
    orderedBatches = mergeOrderedDrawBatches(
      worldBatches,
      screenBatches,
      frame.camera || this.camera,
      frame.bounds || this.scene?.bounds,
    );
    batches.sourceWorldBatchVersion = worldBatchVersion;
    batches.orderedBatches = orderedBatches;

    for (const command of rawCommands) {
      if (!command) {
        continue;
      }
      if (command.kind === 'fillRect' || command.kind === 'fillRoundRect') {
        if (command.shapeKind === 'ellipse') {
          batches.solidEllipses.push(command);
        } else {
          batches.solidRects.push(command);
        }
      } else if (command.kind === 'strokeRect' || command.kind === 'strokeRoundRect') {
        batches.strokes.push(command);
      } else if (command.kind === 'imageRect') {
        appendMapList(
          batches.imagesBySource,
          command.imageSourceKey || command.imageUrl || command.imageId || 0,
          command,
        );
      } else if (command.kind === 'textGlyph') {
        appendMapList(
          batches.textByTexture,
          command.imageSourceKey || command.textureId || 0,
          command,
        );
      } else if (command.kind === 'linearGradientRect') {
        batches.gradients.push(command);
      } else if (command.kind === 'dropShadowRect' || command.kind === 'innerShadowRect') {
        batches.shadows.push(command);
      } else if (command.kind === 'backgroundBlurRect') {
        batches.blurs.push(command);
      } else if (command.kind === 'fillTriangle') {
        batches.vectors.push(command);
      }
    }

    this.drawBatchCache = batches;
    return batches;
  }

  render() {
    if (this.queryOnly || !this.isReady()) {
      return;
    }
    if (!this.scene) {
      // No new scene available. Keep the previous frame on the GPU
      // canvas instead of clearing to the background color — a
      // transient null scene during snapshot rebuild would otherwise
      // flash the canvas blank for one frame.
      return;
    }
    const t0 = performance.now();
    let resourcesMs = 0;
    let resourcesChanged = false;
    let commandsMs = 0;
    let projectMs = 0;
    let batchMs = 0;
    const sceneDirectCommandSignature = this.directCommandVersion();
    if (this.dirtyFlags & DIRTY_RESOURCES) {
      const start = performance.now();
      resourcesChanged = this.refreshSceneResources();
      resourcesMs = performance.now() - start;
    }
    if (
      (this.dirtyFlags & DIRTY_COMMANDS) ||
      this.commandCache.resourceVersion !== this.resourceRegistry.version ||
      !this.commandCache.initialized
    ) {
      const start = performance.now();
      this.refreshDecodedCommands();
      commandsMs = performance.now() - start;
    }
    if (
      (this.dirtyFlags & (DIRTY_CAMERA | DIRTY_COMMANDS | DIRTY_RESOURCES)) ||
      !this.projectedFrameCache.frame ||
      this.projectedFrameCache.commandVersion !== this.commandCache.version ||
      this.projectedFrameCache.directCommandSignature !== sceneDirectCommandSignature ||
      this.projectedFrameCache.resourceVersion !== this.resourceRegistry.version
    ) {
      const start = performance.now();
      this.refreshProjectedFrame();
      projectMs = performance.now() - start;
    }
    if (
      this.drawBatchCache.sourceProjectedVersion !== this.projectedFrameCache.version ||
      this.drawBatchCache.sourceCommandVersion !== this.commandCache.version ||
      this.drawBatchCache.sourceResourceVersion !== this.resourceRegistry.version
    ) {
      const start = performance.now();
      this.refreshDrawBatches();
      batchMs = performance.now() - start;
    }
    const frame = {
      ...(this.projectedFrameCache.frame || {
        clearColor: this.clearColor || DEFAULT_CLEAR_COLOR,
        commands: [],
      }),
      orderedBatches: this.drawBatchCache.orderedBatches,
    };
    const drawStart = performance.now();
    this.renderer.render(frame);
    if (this.layerEl && this.isReady()) {
      this.layerEl.hidden = false;
    }
    const drawMs = performance.now() - drawStart;
    const frameStats = this.renderer.frameStats
      ? { ...this.renderer.frameStats }
      : createFrameStats();
    this.lastRenderTiming = {
      sceneUpdateMs: this.lastSceneUpdateTiming?.totalMs || 0,
      snapshotMs: this.lastSceneUpdateTiming?.snapshotMs || 0,
      resourceManifestMs: this.lastSceneUpdateTiming?.resourceManifestMs || 0,
      resourceUsageChanged: resourcesChanged,
      commandGenerationMs: this.lastCommandFrameTiming?.commandGenerationMs || 0,
      wasmFrameMs: this.lastCommandFrameTiming?.wasmFrameMs || 0,
      commandDecodeMs: this.lastCommandFrameTiming?.commandDecodeMs || 0,
      resourcesMs,
      commandsMs,
      projectMs,
      batchMs,
      batchBuildMs: batchMs,
      drawMs,
      totalMs: performance.now() - t0,
      gpuRenderMs: frameStats.gpuRenderMs,
      uploadMs: frameStats.uploadMs,
      commandCount: this.commandCache.decoded.length,
      projectedCount: this.projectedFrameCache.frame?.commands?.length || 0,
      batchCount: this.drawBatchCache.orderedBatches.length,
      drawCalls: frameStats.drawCalls,
      totalDrawCalls: frameStats.totalDrawCalls || frameStats.drawCalls,
      shapeDrawCalls: frameStats.shapeDrawCalls,
      imageDrawCalls: frameStats.imageDrawCalls,
      textDrawCalls: frameStats.textDrawCalls,
      gradientDrawCalls: frameStats.gradientDrawCalls,
      effectDrawCalls: frameStats.effectDrawCalls,
      effectBatchCount: frameStats.effectBatchCount,
      fallbackDrawCalls: frameStats.fallbackDrawCalls,
      overlayDrawCalls: frameStats.overlayDrawCalls,
      overlayBatchCount: frameStats.overlayBatchCount,
      textureBinds: frameStats.textureBinds,
      bufferUploads: frameStats.bufferUploads,
      bufferReallocations: frameStats.bufferReallocations,
      bytesUploaded: frameStats.bytesUploaded,
      fallbackItemCount: frameStats.fallbackItemCount,
      fallbackSvgCount: frameStats.fallbackSvgCount,
      fallbackRasterCount: frameStats.fallbackRasterCount,
      fallbackVectorCount: frameStats.fallbackVectorCount,
      fallbackTextCount: frameStats.fallbackTextCount,
      fallbackUnsupportedCount: frameStats.fallbackUnsupportedCount,
      fallbackNonBatchedCount: frameStats.fallbackNonBatchedCount,
      effectItemCount: frameStats.effectItemCount,
      dropShadowCount: frameStats.dropShadowCount,
      innerShadowCount: frameStats.innerShadowCount,
      backgroundBlurCount: frameStats.backgroundBlurCount,
      backgroundBlurPasses: frameStats.backgroundBlurPasses,
      backgroundBlurCopyMs: frameStats.backgroundBlurCopyMs,
      backgroundBlurDrawMs: frameStats.backgroundBlurDrawMs,
      blurTextureReallocations: frameStats.blurTextureReallocations,
      blurFramebufferReallocations: frameStats.blurFramebufferReallocations,
      blurCopyCount: frameStats.blurCopyCount,
      blurTextureWidth: frameStats.blurTextureWidth,
      blurTextureHeight: frameStats.blurTextureHeight,
      effectBytesUploaded: frameStats.effectBytesUploaded,
      effectBufferReallocations: frameStats.effectBufferReallocations,
      overlayItemCount: frameStats.overlayItemCount,
      overlayLineCount: frameStats.overlayLineCount,
      overlayBytesUploaded: frameStats.overlayBytesUploaded,
      overlayBufferReallocations: frameStats.overlayBufferReallocations,
      solidInstances: frameStats.solidInstances,
      strokeInstances: frameStats.strokeInstances,
      imageInstances: frameStats.imageInstances,
      textInstances: frameStats.textInstances,
      gradientBatches: frameStats.gradientBatches,
      gradientInstances: frameStats.gradientInstances,
      vectorBatches: frameStats.vectorBatches,
      vectorInstances: frameStats.vectorInstances,
      vectorBytesUploaded: frameStats.vectorBytesUploaded,
      vectorBufferReallocations: frameStats.vectorBufferReallocations,
      gradientBytesUploaded: frameStats.gradientBytesUploaded,
      gradientBufferReallocations: frameStats.gradientBufferReallocations,
      shapeDrawMs: frameStats.shapeDrawMs,
      imageDrawMs: frameStats.imageDrawMs,
      textDrawMs: frameStats.textDrawMs,
      gradientDrawMs: frameStats.gradientDrawMs,
      effectDrawMs: frameStats.effectDrawMs,
      dropShadowMs: frameStats.dropShadowMs,
      innerShadowMs: frameStats.innerShadowMs,
      backgroundBlurMs: frameStats.backgroundBlurMs,
      overlayDrawMs: frameStats.overlayDrawMs,
      fallbackDrawMs: frameStats.fallbackDrawMs,
      frameStats,
      textureUploadErrorCount: Array.from(this.renderer?.textureCache?.values?.() || [])
        .filter((entry) => entry?.status === 'error').length,
      dirtyFlags: this.dirtyFlags,
      resourceVersion: this.resourceRegistry.version,
      commandVersion: this.commandCache.version,
      projectedVersion: this.projectedFrameCache.version,
      batchVersion: this.drawBatchCache.version,
    };
    this.maybeLogRenderProfile();
    this.dirtyFlags = 0;
  }

  setClearColor(clearColor) {
    const next = normalizeClearColor(clearColor);
    if (next.every((channel, index) => channel === this.clearColor[index])) {
      return false;
    }
    this.clearColor = next;
    this.projectedFrameCache.frame = null;
    this.dirtyFlags |= DIRTY_RENDER;
    this.render();
    return true;
  }

  clear() {
    if (this.destroyed) {
      return;
    }
    this.scene = null;
    this.sceneSourceRef = null;
    this.sceneSignature = '';
    this.sceneDirectCommands = [];
    this.sceneDirectCommandSignature = '';
    this.sceneDrawableSignature = '';
    this.sceneDirectCommandSourceRef = null;
    this.bridge.setScene?.(null);
    this.commandCache.initialized = false;
    this.rawCommandCache = {
      commandVersion: -1,
      directCommandSignature: '',
      commands: [],
      projectableEntries: [],
      directCommandStartIndex: 0,
    };
    this.projectedFrameCache.frame = null;
    this.drawBatchCache = createDrawBatchCache();
    this.worldBatchCache = {
      version: '',
      batches: [],
    };
    this.dirtyFlags = DIRTY_COMMANDS | DIRTY_RESOURCES | DIRTY_CAMERA | DIRTY_RENDER;
    this.renderer?.clear?.(this.clearColor);
  }

  destroy() {
    this.destroyed = true;
    this.onInvalidate = null;
    this.renderer?.destroy?.();
  }

  async tryLoadWasmBridge() {
    if (this.runtimePromise) {
      return this.runtimePromise;
    }
    const moduleUrl = new URL(
      `./engine/pkg/figma_viewer_engine.js?v=${WASM_ENGINE_CACHE_BUST}`,
      document.baseURI || window.location.href,
    );
    const releaseModuleUrl = window.FigmigAssets?.resolve(moduleUrl.href) || moduleUrl.href;
    this.runtimePromise = import(releaseModuleUrl)
      .then(async (module) => {
        const wasmExports = await initializeWasmEngineRuntime(module);
        if (this.destroyed) return;
        const nextBridge = new WasmEngineBridge(module, wasmExports);
        if (nextBridge.apiVersion() < REQUIRED_WASM_API_VERSION) {
          throw new Error('Outdated viewer engine package');
        }
        if (this.documentPayload) {
          nextBridge.loadDocument(this.documentPayload.data, this.documentPayload.viewerContext);
        }
        if (this.scene) {
          nextBridge.setScene(this.scene);
        }
        nextBridge.setCamera(this.camera);
        this.bridge = nextBridge;
        this.resourceManifest = typeof nextBridge.sceneResources === 'function'
          ? nextBridge.sceneResources()
          : null;
        this.resourceRegistry.update(this.scene, this.resourceManifest);
        this.markResourcesDirty();
        this.markCommandsDirty();
        if (this.layerEl) {
          this.layerEl.dataset.engineRuntime = 'wasm';
        }
        if (typeof this.onInvalidate === 'function') {
          this.onInvalidate();
        }
        this.render();
      })
      .catch((error) => {
        if (this.destroyed) return;
        console.warn('Figmig viewer WASM engine bridge failed to initialize.', error);
        if (this.layerEl) {
          this.layerEl.dataset.engineRuntime = 'mock';
        }
      });
    return this.runtimePromise;
  }
}

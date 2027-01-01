import { buildOrderedDrawBatches, copyCommandCacheFields, createFrameStats, createRenderProfileFlags, fallbackCategoryForCommand, gradientTableDescriptor, gradientTableKey, isShapeStrokeCommand, normalizeColor, shapeBatchCacheKey, zeroColor } from './batches.js';
import { alignFloor, selectionHandleEntries } from './camera.js';
import { DEFAULT_CLEAR_COLOR, RULER_BG_COLOR, RULER_BORDER_COLOR, RULER_CORNER_COLOR, RULER_GUTTER_PX, RULER_MAJOR_MARK_COLOR, RULER_MINOR_MARK_COLOR, RULER_STEP_WORLD, SELECTION_HANDLE_FILL_COLOR, SELECTION_HANDLE_SIZE_PX, SELECTION_HANDLE_STROKE_WIDTH_PX, SELECTION_STROKE_COLOR } from './constants.js';
import { clamp } from './geometry.js';

export function textureSourceFlipY(source) {
  return source?.flipY === true;
}

export function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) {
    return null;
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function createProgram(gl, vertexSource, fragmentSource) {
  const vertexShader = createShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!vertexShader || !fragmentShader) {
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    return null;
  }
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

export function appendPaintedRectCommands(commands, rect) {
  if (!rect) {
    return;
  }
  const cornerRadius = Math.max(Number(rect.cornerRadius) || 0, 0);
  const shapeKind = rect.shapeKind === 'ellipse' ? 'ellipse' : 'rect';
  const rotation = Number(rect.rotation) || 0;
  if (Math.abs(rotation) > 0.01) {
    if (rect.fillKind === 'image' && shapeKind !== 'ellipse' && rect.imageId > 0 && rect.imageOpacity > 0) {
      commands.push(copyCommandCacheFields({
        kind: 'imageRect',
        shapeKind,
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
        cornerRadius,
        imageId: rect.imageId,
        imageUrl: rect.imageUrl,
        imageSource: rect.imageSource || null,
        imageSourceKey: rect.imageSourceKey || '',
        imageOpacity: rect.imageOpacity,
        uvMin: rect.uvMin || [0, 0],
        uvMax: rect.uvMax || [1, 1],
        rotation,
      }, rect));
      return;
    }
    if (
      rect.fillKind === 'solid' &&
      rect.fillColor?.[3] > 0 &&
      shapeKind !== 'ellipse' &&
      cornerRadius <= 0.01 &&
      !(rect.strokeColor?.[3] > 0 && rect.strokeWidth > 0)
    ) {
      const radians = (rotation * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const rotatePoint = (localX, localY) => ({
        x: rect.x + localX * cos - localY * sin,
        y: rect.y + localX * sin + localY * cos,
      });
      const p0 = rotatePoint(0, 0);
      const p1 = rotatePoint(rect.w, 0);
      const p2 = rotatePoint(rect.w, rect.h);
      const p3 = rotatePoint(0, rect.h);
      commands.push(
        copyCommandCacheFields({
          kind: 'fillTriangle',
          x0: p0.x,
          y0: p0.y,
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          color: rect.fillColor,
        }, rect, 'rot0'),
        copyCommandCacheFields({
          kind: 'fillTriangle',
          x0: p0.x,
          y0: p0.y,
          x1: p2.x,
          y1: p2.y,
          x2: p3.x,
          y2: p3.y,
          color: rect.fillColor,
        }, rect, 'rot1'),
      );
    }
    return;
  }
  if (rect.fillKind === 'dropShadow') {
    commands.push(copyCommandCacheFields({
      kind: 'dropShadowRect',
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      shadow: {
        inner: Array.isArray(rect.shadowInner) ? rect.shadowInner : [0, 0, rect.w, rect.h],
        sigma: Number(rect.shadowSigma) || 1,
        corner: Number(rect.shadowCorner) || 0,
        color: Array.isArray(rect.shadowColor) ? rect.shadowColor : zeroColor(),
      },
    }, rect));
    return;
  }
  if (rect.fillKind === 'backgroundBlur') {
    commands.push(copyCommandCacheFields({
      kind: 'backgroundBlurRect',
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      blurRadius: Number(rect.shadowSigma) || 0,
      cornerRadius,
    }, rect));
    return;
  }
  if (rect.fillKind === 'innerShadow') {
    // shadowInner[0..2] carries the light-source offset (re-used field).
    const offset = Array.isArray(rect.shadowInner) ? rect.shadowInner : [0, 0];
    commands.push(copyCommandCacheFields({
      kind: 'innerShadowRect',
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      shadow: {
        sigma: Number(rect.shadowSigma) || 1,
        corner: cornerRadius,
        color: Array.isArray(rect.shadowColor) ? rect.shadowColor : zeroColor(),
        offset: [Number(offset[0]) || 0, Number(offset[1]) || 0],
      },
    }, rect));
    return;
  }
  if (rect.fillKind === 'image') {
    if (rect.imageId > 0 && rect.imageOpacity > 0) {
      commands.push(copyCommandCacheFields({
        kind: 'imageRect',
        shapeKind,
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
        cornerRadius,
        imageId: rect.imageId,
        imageUrl: rect.imageUrl,
        imageSource: rect.imageSource || null,
        imageSourceKey: rect.imageSourceKey || '',
        imageOpacity: rect.imageOpacity,
        uvMin: rect.uvMin || [0, 0],
        uvMax: rect.uvMax || [1, 1],
        rotation,
      }, rect));
    }
  } else if (rect.fillKind === 'linearGradient') {
    if (rect.gradientId > 0) {
      commands.push(copyCommandCacheFields({
        kind: 'linearGradientRect',
        shapeKind,
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
        cornerRadius,
        gradientId: rect.gradientId,
        gradientFrom: rect.gradientFrom || [0, 0.5],
        gradientTo: rect.gradientTo || [1, 0.5],
        gradientColor0: rect.gradientColor0 || zeroColor(),
        gradientColor1: rect.gradientColor1 || zeroColor(),
        gradientStops: rect.gradientStops || [0, 1],
        gradientStopCount: rect.gradientStopCount || 2,
        gradientStopColors: rect.gradientStopColors || null,
        gradientStopOffsets: rect.gradientStopOffsets || null,
        gradientKind: rect.gradientKind || 0,
        gradientScaleY: rect.gradientScaleY || 1,
        gradientAngle: rect.gradientAngle || 0,
        gradientTransform: rect.gradientTransform || [],
      }, rect));
    }
  } else if (rect.fillColor?.[3] > 0) {
    commands.push(shapeKind === 'ellipse' || cornerRadius > 0
      ? copyCommandCacheFields({
          kind: 'fillRoundRect',
          shapeKind,
          x: rect.x,
          y: rect.y,
          w: rect.w,
          h: rect.h,
          cornerRadius,
          color: rect.fillColor,
        }, rect)
      : copyCommandCacheFields({
          kind: 'fillRect',
          x: rect.x,
          y: rect.y,
          w: rect.w,
          h: rect.h,
          color: rect.fillColor,
        }, rect));
  }
  if (rect.strokeColor?.[3] > 0 && rect.strokeWidth > 0) {
    // The SDF stroke shader draws its band entirely inside u_rect. To get
    // Figma alignment we must pass u_rect = the stroke's OUTER edge:
    //   INSIDE  → fill rect (no expansion)
    //   CENTER  → fill expanded by sw/2 each side (default)
    //   OUTSIDE → fill expanded by sw each side
    // Keep in sync with the Rust path in engine/src/lib.rs.
    const strokeAlignRaw = String(rect.strokeAlign || '').trim().toUpperCase();
    const sw = Number(rect.strokeWidth) || 0;
    const half = sw * 0.5;
    let sx = rect.x;
    let sy = rect.y;
    let sWidth = rect.w;
    let sHeight = rect.h;
    let sCorner = cornerRadius;
    if (strokeAlignRaw === 'OUTSIDE') {
      sx = rect.x - sw;
      sy = rect.y - sw;
      sWidth = rect.w + sw * 2;
      sHeight = rect.h + sw * 2;
      sCorner = cornerRadius + sw;
    } else if (strokeAlignRaw === 'INSIDE') {
      // already correct: u_rect = fill rect.
    } else {
      // CENTER (default).
      sx = rect.x - half;
      sy = rect.y - half;
      sWidth = rect.w + sw;
      sHeight = rect.h + sw;
      sCorner = cornerRadius + half;
    }
    commands.push(copyCommandCacheFields({
      kind: 'strokeRoundRect',
      shapeKind,
      x: sx,
      y: sy,
      w: sWidth,
      h: sHeight,
      cornerRadius: sCorner,
      lineWidth: sw,
      color: rect.strokeColor,
    }, rect, 'stroke'));
  }
}

export function appendSelectionOutlineCommands(commands, rect, cornerRadius, color, lineWidthPx, zoom) {
  if (!rect) {
    return;
  }
  const strokeWidth = lineWidthPx / Math.max(zoom || 0.001, 0.001);
  const radius = Math.max(Number(cornerRadius) || 0, 0);
  if (radius <= 0.01) {
    const safeStrokeWidth = Math.min(
      Math.max(Number(strokeWidth) || 0, 0),
      Math.max(Number(rect.w) || 0, 0) * 0.5,
      Math.max(Number(rect.h) || 0, 0) * 0.5,
    );
    if (!(safeStrokeWidth > 0)) {
      return;
    }
    const innerHeight = Math.max((Number(rect.h) || 0) - safeStrokeWidth * 2, 0);
    commands.push(
      {
        kind: 'fillRect',
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: safeStrokeWidth,
        color,
        crispEdges: true,
      },
      {
        kind: 'fillRect',
        x: rect.x,
        y: rect.y + rect.h - safeStrokeWidth,
        w: rect.w,
        h: safeStrokeWidth,
        color,
        crispEdges: true,
      },
      {
        kind: 'fillRect',
        x: rect.x,
        y: rect.y + safeStrokeWidth,
        w: safeStrokeWidth,
        h: innerHeight,
        color,
        crispEdges: true,
      },
      {
        kind: 'fillRect',
        x: rect.x + rect.w - safeStrokeWidth,
        y: rect.y + safeStrokeWidth,
        w: safeStrokeWidth,
        h: innerHeight,
        color,
        crispEdges: true,
      },
    );
    return;
  }
  commands.push({
    kind: 'strokeRoundRect',
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    cornerRadius: radius,
    lineWidth: strokeWidth,
    color,
  });
}

export function appendVectorTriangleCommand(commands, triangle) {
  if (!triangle || triangle.fillColor?.[3] <= 0) {
    return;
  }
  commands.push(copyCommandCacheFields({
    kind: 'fillTriangle',
    x0: triangle.x0,
    y0: triangle.y0,
    x1: triangle.x1,
    y1: triangle.y1,
    x2: triangle.x2,
    y2: triangle.y2,
    color: triangle.fillColor,
    color0: triangle.fillColor0 || triangle.fillColor,
    color1: triangle.fillColor1 || triangle.fillColor,
    color2: triangle.fillColor2 || triangle.fillColor,
    sourceNodeId: triangle.sourceNodeId || '',
  }, triangle));
}

export function appendSelectionHandleCommands(commands, rect, zoom, mode = 'all', strokeColor = SELECTION_STROKE_COLOR) {
  if (!rect) {
    return;
  }
  const safeZoom = Math.max(zoom || 0.001, 0.001);
  const size = SELECTION_HANDLE_SIZE_PX / safeZoom;
  const half = size / 2;
  const strokeWidth = Math.min(SELECTION_HANDLE_STROKE_WIDTH_PX / safeZoom, size * 0.5);
  for (const [, centerX, centerY] of selectionHandleEntries(rect, mode)) {
    const x = centerX - half;
    const y = centerY - half;
    commands.push({
      kind: 'fillRoundRect',
      x,
      y,
      w: size,
      h: size,
      color: SELECTION_HANDLE_FILL_COLOR,
      crispEdges: true,
    });
    if (strokeWidth > 0) {
      const innerSize = Math.max(size - strokeWidth * 2, 0);
      commands.push(
        { kind: 'fillRect', x, y, w: size, h: strokeWidth, color: strokeColor, crispEdges: true },
        { kind: 'fillRect', x, y: y + size - strokeWidth, w: size, h: strokeWidth, color: strokeColor, crispEdges: true },
        { kind: 'fillRect', x, y: y + strokeWidth, w: strokeWidth, h: innerSize, color: strokeColor, crispEdges: true },
        { kind: 'fillRect', x: x + size - strokeWidth, y: y + strokeWidth, w: strokeWidth, h: innerSize, color: strokeColor, crispEdges: true },
      );
    }
  }
}

export function appendRulerCommands(commands, camera, bounds = null) {
  const zoom = Math.max(Number(camera?.zoom) || 0.001, 0.001);
  const panX = Number(camera?.panX) || 0;
  const panY = Number(camera?.panY) || 0;
  const boundsX = Number(bounds?.x) || 0;
  const boundsY = Number(bounds?.y) || 0;
  const viewportWidth = Math.max(Number(camera?.viewportWidth) || 0, RULER_GUTTER_PX + 1);
  const viewportHeight = Math.max(Number(camera?.viewportHeight) || 0, RULER_GUTTER_PX + 1);
  const screenToWorldX = (screenX) => boundsX + ((screenX - panX) / zoom);
  const screenToWorldY = (screenY) => boundsY + ((screenY - panY) / zoom);
  const screenToWorldLength = (screenValue) => screenValue / zoom;
  const gutterWorld = screenToWorldLength(RULER_GUTTER_PX);

  commands.push({
    kind: 'fillRect',
    x: screenToWorldX(0),
    y: screenToWorldY(0),
    w: screenToWorldLength(viewportWidth),
    h: gutterWorld,
    color: RULER_BG_COLOR,
  });
  commands.push({
    kind: 'fillRect',
    x: screenToWorldX(0),
    y: screenToWorldY(RULER_GUTTER_PX),
    w: gutterWorld,
    h: screenToWorldLength(viewportHeight - RULER_GUTTER_PX),
    color: RULER_BG_COLOR,
  });
  commands.push({
    kind: 'fillRect',
    x: screenToWorldX(0),
    y: screenToWorldY(0),
    w: gutterWorld,
    h: gutterWorld,
    color: RULER_CORNER_COLOR,
  });
  commands.push({
    kind: 'line',
    x1: screenToWorldX(RULER_GUTTER_PX),
    y1: screenToWorldY(RULER_GUTTER_PX),
    x2: screenToWorldX(viewportWidth),
    y2: screenToWorldY(RULER_GUTTER_PX),
    lineWidth: 1,
    color: RULER_BORDER_COLOR,
  });
  commands.push({
    kind: 'line',
    x1: screenToWorldX(RULER_GUTTER_PX),
    y1: screenToWorldY(RULER_GUTTER_PX),
    x2: screenToWorldX(RULER_GUTTER_PX),
    y2: screenToWorldY(viewportHeight),
    lineWidth: 1,
    color: RULER_BORDER_COLOR,
  });

  const startWorldX = boundsX + ((RULER_GUTTER_PX - panX) / zoom);
  const endWorldX = boundsX + ((viewportWidth - panX) / zoom);
  let worldX = alignFloor(startWorldX, RULER_STEP_WORLD);
  let xCount = 0;
  while (worldX <= endWorldX + RULER_STEP_WORLD) {
    const isMajor = Math.abs((worldX / 100) - Math.round(worldX / 100)) < 0.001;
    commands.push({
      kind: 'line',
      x1: worldX,
      y1: screenToWorldY(isMajor ? 8 : 13),
      x2: worldX,
      y2: screenToWorldY(RULER_GUTTER_PX),
      lineWidth: 1,
      color: isMajor ? RULER_MAJOR_MARK_COLOR : RULER_MINOR_MARK_COLOR,
    });
    worldX += RULER_STEP_WORLD;
    xCount += 1;
    if (xCount > 512) {
      break;
    }
  }

  const startWorldY = boundsY + ((RULER_GUTTER_PX - panY) / zoom);
  const endWorldY = boundsY + ((viewportHeight - panY) / zoom);
  let worldY = alignFloor(startWorldY, RULER_STEP_WORLD);
  let yCount = 0;
  while (worldY <= endWorldY + RULER_STEP_WORLD) {
    const isMajor = Math.abs((worldY / 100) - Math.round(worldY / 100)) < 0.001;
    commands.push({
      kind: 'line',
      x1: screenToWorldX(isMajor ? 8 : 13),
      y1: worldY,
      x2: screenToWorldX(RULER_GUTTER_PX),
      y2: worldY,
      lineWidth: 1,
      color: isMajor ? RULER_MAJOR_MARK_COLOR : RULER_MINOR_MARK_COLOR,
    });
    worldY += RULER_STEP_WORLD;
    yCount += 1;
    if (yCount > 512) {
      break;
    }
  }
}

export class WebGLSceneRenderer {
  constructor(canvasEl, options = {}) {
    this.canvasEl = canvasEl || null;
    this.requestedColorSpace = String(options?.colorSpace || '').trim();
    this.destroyed = false;
    this.contextLost = false;
    this.resourceGeneration = 0;
    this.onInvalidate = null;
    this.onContextStateChange = null;
    this.handleContextLost = (event) => {
      if (this.destroyed) return;
      // Without cancelling the default loss action the browser is allowed to
      // leave this canvas permanently lost, even after restoreContext().
      event.preventDefault();
      this.contextLost = true;
      this.resourceGeneration += 1;
      this.onContextStateChange?.('lost');
    };
    this.handleContextRestored = () => {
      if (this.destroyed) return;
      const { pixelWidth, pixelHeight, dpr } = this;
      this.contextLost = false;
      this.initializeContext();
      this.resize(pixelWidth / dpr, pixelHeight / dpr, dpr);
      if (this.onContextStateChange) {
        this.onContextStateChange(this.isReady() ? 'restored' : 'unavailable');
      } else {
        this.onInvalidate?.();
      }
    };
    this.initializeContext();
    this.canvasEl?.addEventListener?.('webglcontextlost', this.handleContextLost);
    this.canvasEl?.addEventListener?.('webglcontextrestored', this.handleContextRestored);
  }

  initializeContext() {
    // Every program, buffer, VAO and texture belongs to one GPU context
    // generation. Rebuild all of them; retained document data lives in the host.
    this.resourceGeneration += 1;
    this.gl = this.canvasEl
      ? this.canvasEl.getContext('webgl2', {
          alpha: true,
          antialias: true,
          premultipliedAlpha: true,
          preserveDrawingBuffer: false,
      })
      : null;
    const requestedColorSpace = this.requestedColorSpace;
    if (requestedColorSpace && this.gl && 'drawingBufferColorSpace' in this.gl) {
      try {
        this.gl.drawingBufferColorSpace = requestedColorSpace;
      } catch (_) {
        // Ignore unsupported canvas color spaces.
      }
    }
    this.program = null;
    this.buffer = null;
    this.roundedProgram = null;
    this.roundedBuffer = null;
    this.shapeBatchProgram = null;
    this.shapeBatchUnitBuffer = null;
    this.shapeBatchInstanceBuffer = null;
    this.shapeBatchVao = null;
    this.imageBatchProgram = null;
    this.imageBatchInstanceBuffer = null;
    this.imageBatchVao = null;
    this.textBatchProgram = null;
    this.textBatchInstanceBuffer = null;
    this.textBatchVao = null;
    this.textureProgram = null;
    this.textProgram = null;
    this.gradientProgram = null;
    this.gradientBatchProgram = null;
    this.gradientBatchInstanceBuffer = null;
    this.gradientBatchVao = null;
    this.dropShadowBatchProgram = null;
    this.dropShadowBatchInstanceBuffer = null;
    this.dropShadowBatchVao = null;
    this.innerShadowBatchProgram = null;
    this.innerShadowBatchInstanceBuffer = null;
    this.innerShadowBatchVao = null;
    this.vectorBatchProgram = null;
    this.vectorBatchBufferCache = new Map();
    this.vectorBatchScratch = new Float32Array(0);
    this.lineBatchBufferCache = new Map();
    this.lineBatchScratch = new Float32Array(0);
    this.positionLocation = null;
    this.resolutionLocation = null;
    this.colorLocation = null;
    this.vectorPositionLocation = null;
    this.vectorColorLocation = null;
    this.vectorResolutionLocation = null;
    this.vectorCameraLocation = null;
    this.vectorWorldScaleLocation = null;
    this.vectorCoordinateSpaceLocation = null;
    this.roundedPositionLocation = null;
    this.roundedResolutionLocation = null;
    this.roundedRectLocation = null;
    this.roundedRadiusLocation = null;
    this.roundedShapeKindLocation = null;
    this.roundedStrokeWidthLocation = null;
    this.roundedColorLocation = null;
    this.shapeBatchResolutionLocation = null;
    this.shapeBatchUnitLocation = null;
    this.shapeBatchRectLocation = null;
    this.shapeBatchColorLocation = null;
    this.shapeBatchStyleLocation = null;
    this.shapeBatchCameraLocation = null;
    this.shapeBatchCoordinateSpaceLocation = null;
    this.shapeBatchWorldScaleLocation = null;
    this.shapeBatchScratch = new Float32Array(0);
    this.shapeBatchBufferCache = new Map();
    this.imageBatchUnitLocation = null;
    this.imageBatchRectLocation = null;
    this.imageBatchUvLocation = null;
    this.imageBatchStyleLocation = null;
    this.imageBatchResolutionLocation = null;
    this.imageBatchSamplerLocation = null;
    this.imageBatchCameraLocation = null;
    this.imageBatchWorldScaleLocation = null;
    this.imageBatchCoordinateSpaceLocation = null;
    this.imageBatchScratch = new Float32Array(0);
    this.imageBatchBufferCache = new Map();
    this.texturePositionLocation = null;
    this.textureResolutionLocation = null;
    this.textureRectLocation = null;
    this.textureUvRectLocation = null;
    this.textureRadiusLocation = null;
    this.textureShapeKindLocation = null;
    this.textureOpacityLocation = null;
    this.textureSamplerLocation = null;
    this.textPositionLocation = null;
    this.textResolutionLocation = null;
    this.textRectLocation = null;
    this.textUvRectLocation = null;
    this.textColorLocation = null;
    this.textSamplerLocation = null;
    this.textTextureSizeLocation = null;
    this.textSdfRangeLocation = null;
    this.textBatchUnitLocation = null;
    this.textBatchRectLocation = null;
    this.textBatchUvLocation = null;
    this.textBatchColorLocation = null;
    this.textBatchSdfLocation = null;
    this.textBatchResolutionLocation = null;
    this.textBatchSamplerLocation = null;
    this.textBatchTextureSizeLocation = null;
    this.textBatchCameraLocation = null;
    this.textBatchWorldScaleLocation = null;
    this.textBatchCoordinateSpaceLocation = null;
    this.textBatchScratch = new Float32Array(0);
    this.textBatchBufferCache = new Map();
    this.gradientPositionLocation = null;
    this.gradientResolutionLocation = null;
    this.gradientRectLocation = null;
    this.gradientStartLocation = null;
    this.gradientEndLocation = null;
    this.gradientColor0Location = null;
    this.gradientColor1Location = null;
    this.gradientStopsLocation = null;
    this.gradientStopCountLocation = null;
    this.gradientStopColorsLocation = null;
    this.gradientStopOffsetsLocation = null;
    this.gradientKindLocation = null;
    this.gradientScaleYLocation = null;
    this.gradientAngleLocation = null;
    this.gradientTransform0Location = null;
    this.gradientTransform1Location = null;
    this.gradientHasTransformLocation = null;
    this.gradientRadiusLocation = null;
    this.gradientShapeKindLocation = null;
    this.gradientBatchUnitLocation = null;
    this.gradientBatchRectLocation = null;
    this.gradientBatchStyleLocation = null;
    this.gradientBatchResolutionLocation = null;
    this.gradientBatchSamplerLocation = null;
    this.gradientBatchCameraLocation = null;
    this.gradientBatchWorldScaleLocation = null;
    this.gradientBatchCoordinateSpaceLocation = null;
    this.gradientBatchScratch = new Float32Array(0);
    this.gradientBatchBufferCache = new Map();
    this.gradientTableTexture = null;
    this.gradientTableSignature = '';
    this.gradientTableRows = 0;
    this.gradientTableWidth = 14;
    this.gradientTableIndexBySignature = new Map();
    this.dropShadowBatchUnitLocation = null;
    this.dropShadowBatchRectLocation = null;
    this.dropShadowBatchInnerLocation = null;
    this.dropShadowBatchStyleLocation = null;
    this.dropShadowBatchColorLocation = null;
    this.dropShadowBatchResolutionLocation = null;
    this.dropShadowBatchScratch = new Float32Array(0);
    this.dropShadowBatchBufferCache = new Map();
    this.innerShadowBatchUnitLocation = null;
    this.innerShadowBatchRectLocation = null;
    this.innerShadowBatchStyleLocation = null;
    this.innerShadowBatchColorLocation = null;
    this.innerShadowBatchResolutionLocation = null;
    this.innerShadowBatchScratch = new Float32Array(0);
    this.innerShadowBatchBufferCache = new Map();
    this.backdropTexture = null;
    this.backdropTextureWidth = 0;
    this.backdropTextureHeight = 0;
    this.pixelWidth = 0;
    this.pixelHeight = 0;
    this.dpr = 1;
    this.textureCache = new Map();
    this.frameStats = createFrameStats();
    this.profileFlags = createRenderProfileFlags();
    this.activeFallbackCategory = '';
    if (!this.gl) {
      return;
    }
    this.program = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_position;
      uniform vec2 u_resolution;
      void main() {
        vec2 zeroToOne = a_position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform vec4 u_color;
      out vec4 outColor;
      void main() {
        outColor = u_color;
      }`,
    );
    if (!this.program) {
      this.gl = null;
      return;
    }
    this.vectorBatchProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_position;
      in vec4 a_color;
      uniform vec2 u_resolution;
      uniform vec4 u_world_view;
      uniform float u_world_scale;
      uniform float u_coordinate_space;
      out vec4 v_color;
      void main() {
        v_color = a_color;
        vec2 position = u_coordinate_space > 0.5
          ? ((a_position - u_world_view.xy) * u_world_scale) + u_world_view.zw
          : a_position;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      in vec4 v_color;
      out vec4 outColor;
      void main() {
        outColor = v_color;
      }`,
    );
    this.roundedProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      uniform vec2 u_resolution;
      uniform vec4 u_rect;
      out vec2 v_local;
      void main() {
        vec2 position = u_rect.xy + (a_unit * u_rect.zw);
        v_local = a_unit * u_rect.zw;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform vec4 u_rect;
      uniform vec4 u_color;
      uniform float u_radius;
      uniform float u_shape_kind;
      uniform float u_stroke_width;
      in vec2 v_local;
      out vec4 outColor;

      float roundedBoxSdf(vec2 point, vec2 halfSize, float radius) {
        vec2 delta = abs(point) - (halfSize - vec2(radius));
        return length(max(delta, 0.0)) + min(max(delta.x, delta.y), 0.0) - radius;
      }

      float ellipseSdf(vec2 point, vec2 radius) {
        vec2 safeRadius = max(radius, vec2(0.0001));
        return (length(point / safeRadius) - 1.0) * min(safeRadius.x, safeRadius.y);
      }

      void main() {
        vec2 size = u_rect.zw;
        float radius = clamp(u_radius, 0.0, min(size.x, size.y) * 0.5);
        vec2 point = v_local - (size * 0.5);
        float outerDist = u_shape_kind >= 0.5
          ? ellipseSdf(point, size * 0.5)
          : roundedBoxSdf(point, size * 0.5, radius);
        float aa = 1.0;
        float outerAlpha = 1.0 - smoothstep(-aa, aa, outerDist);
        float alpha = outerAlpha;

        if (u_stroke_width > 0.0) {
          vec2 innerSize = max(size - vec2(u_stroke_width * 2.0), vec2(0.0));
          float innerRadius = max(radius - u_stroke_width, 0.0);
          float innerAlpha = 0.0;
          if (innerSize.x > 0.0 && innerSize.y > 0.0) {
            float innerDist = u_shape_kind >= 0.5
              ? ellipseSdf(point, innerSize * 0.5)
              : roundedBoxSdf(point, innerSize * 0.5, innerRadius);
            innerAlpha = 1.0 - smoothstep(-aa, aa, innerDist);
          }
          alpha = clamp(outerAlpha - innerAlpha, 0.0, 1.0);
        }

        if (alpha <= 0.0) {
          discard;
        }
        outColor = vec4(u_color.rgb, u_color.a * alpha);
      }`,
    );
    this.shapeBatchProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      in vec4 a_rect;
      in vec4 a_color;
      in vec3 a_style;
      uniform vec2 u_resolution;
      uniform vec4 u_world_view;
      uniform float u_world_scale;
      uniform float u_coordinate_space;
      out vec2 v_local;
      out vec2 v_size;
      out vec4 v_color;
      out float v_radius;
      out float v_stroke_width;
      out float v_shape_kind;

      void main() {
        vec2 commandPosition = a_rect.xy + (a_unit * a_rect.zw);
        float localScale = u_coordinate_space > 0.5 ? u_world_scale : 1.0;
        vec2 position = u_coordinate_space > 0.5
          ? ((commandPosition - u_world_view.xy) * u_world_scale) + u_world_view.zw
          : commandPosition;
        v_local = a_unit * a_rect.zw * localScale;
        v_size = a_rect.zw * localScale;
        v_color = a_color;
        v_radius = a_style.x * localScale;
        v_stroke_width = a_style.y * localScale;
        v_shape_kind = a_style.z;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      in vec2 v_local;
      in vec2 v_size;
      in vec4 v_color;
      in float v_radius;
      in float v_stroke_width;
      in float v_shape_kind;
      out vec4 outColor;

      float roundedBoxSdf(vec2 point, vec2 halfSize, float radius) {
        vec2 delta = abs(point) - (halfSize - vec2(radius));
        return length(max(delta, 0.0)) + min(max(delta.x, delta.y), 0.0) - radius;
      }

      float ellipseSdf(vec2 point, vec2 radius) {
        vec2 safeRadius = max(radius, vec2(0.0001));
        return (length(point / safeRadius) - 1.0) * min(safeRadius.x, safeRadius.y);
      }

      void main() {
        vec2 size = max(v_size, vec2(0.0001));
        float radius = clamp(v_radius, 0.0, min(size.x, size.y) * 0.5);
        vec2 point = v_local - (size * 0.5);
        float outerDist = v_shape_kind >= 0.5
          ? ellipseSdf(point, size * 0.5)
          : roundedBoxSdf(point, size * 0.5, radius);
        float aa = max(fwidth(outerDist), 0.75);
        float outerAlpha = 1.0 - smoothstep(-aa, aa, outerDist);
        float alpha = outerAlpha;

        if (v_stroke_width > 0.0) {
          vec2 innerSize = max(size - vec2(v_stroke_width * 2.0), vec2(0.0));
          float innerRadius = max(radius - v_stroke_width, 0.0);
          float innerAlpha = 0.0;
          if (innerSize.x > 0.0 && innerSize.y > 0.0) {
            float innerDist = v_shape_kind >= 0.5
              ? ellipseSdf(point, innerSize * 0.5)
              : roundedBoxSdf(point, innerSize * 0.5, innerRadius);
            float innerAa = max(fwidth(innerDist), 0.75);
            innerAlpha = 1.0 - smoothstep(-innerAa, innerAa, innerDist);
          }
          alpha = clamp(outerAlpha - innerAlpha, 0.0, 1.0);
        }

        if (alpha <= 0.0) {
          discard;
        }
        outColor = vec4(v_color.rgb, v_color.a * alpha);
      }`,
    );
    this.textureProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      uniform vec2 u_resolution;
      uniform vec4 u_rect;
      uniform vec4 u_uv_rect;
      out vec2 v_local;
      out vec2 v_uv;
      void main() {
        vec2 position = u_rect.xy + (a_unit * u_rect.zw);
        v_local = a_unit * u_rect.zw;
        v_uv = mix(u_uv_rect.xy, u_uv_rect.zw, a_unit);
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform vec4 u_rect;
      uniform float u_radius;
      uniform float u_shape_kind;
      uniform float u_opacity;
      uniform sampler2D u_sampler;
      in vec2 v_local;
      in vec2 v_uv;
      out vec4 outColor;

      float roundedBoxSdf(vec2 point, vec2 halfSize, float radius) {
        vec2 delta = abs(point) - (halfSize - vec2(radius));
        return length(max(delta, 0.0)) + min(max(delta.x, delta.y), 0.0) - radius;
      }

      float ellipseSdf(vec2 point, vec2 radius) {
        vec2 safeRadius = max(radius, vec2(0.0001));
        return (length(point / safeRadius) - 1.0) * min(safeRadius.x, safeRadius.y);
      }

      void main() {
        vec2 size = u_rect.zw;
        float radius = clamp(u_radius, 0.0, min(size.x, size.y) * 0.5);
        vec2 point = v_local - (size * 0.5);
        float aa = 1.0;
        float shapeDist = u_shape_kind >= 0.5
          ? ellipseSdf(point, size * 0.5)
          : roundedBoxSdf(point, size * 0.5, radius);
        float alpha = 1.0 - smoothstep(-aa, aa, shapeDist);
        if (alpha <= 0.0) {
          discard;
        }
        vec4 sampleColor = texture(u_sampler, v_uv);
        float finalAlpha = sampleColor.a * u_opacity * alpha;
        if (finalAlpha <= 0.0) {
          discard;
        }
        outColor = vec4(sampleColor.rgb, finalAlpha);
      }`,
    );
    this.imageBatchProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      in vec4 a_rect;
      in vec4 a_uv_rect;
      in vec4 a_style;
      uniform vec2 u_resolution;
      uniform vec4 u_world_view;
      uniform float u_world_scale;
      uniform float u_coordinate_space;
      out vec2 v_local;
      out vec2 v_size;
      out vec2 v_uv;
      out float v_radius;
      out float v_shape_kind;
      out float v_opacity;

      void main() {
        float localScale = u_coordinate_space > 0.5 ? u_world_scale : 1.0;
        float rotation = a_style.w;
        vec2 localPoint = a_unit * a_rect.zw;
        vec2 commandPosition = a_rect.xy + localPoint;
        if (abs(rotation) > 0.0001) {
          float c = cos(rotation);
          float s = sin(rotation);
          commandPosition = a_rect.xy + vec2(
            localPoint.x * c - localPoint.y * s,
            localPoint.x * s + localPoint.y * c
          );
        }
        vec2 position = u_coordinate_space > 0.5
          ? ((commandPosition - u_world_view.xy) * u_world_scale) + u_world_view.zw
          : commandPosition;
        v_local = localPoint * localScale;
        v_size = a_rect.zw * localScale;
        v_uv = mix(a_uv_rect.xy, a_uv_rect.zw, a_unit);
        v_radius = a_style.x * localScale;
        v_shape_kind = a_style.y;
        v_opacity = a_style.z;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform sampler2D u_sampler;
      in vec2 v_local;
      in vec2 v_size;
      in vec2 v_uv;
      in float v_radius;
      in float v_shape_kind;
      in float v_opacity;
      out vec4 outColor;

      float roundedBoxSdf(vec2 point, vec2 halfSize, float radius) {
        vec2 delta = abs(point) - (halfSize - vec2(radius));
        return length(max(delta, 0.0)) + min(max(delta.x, delta.y), 0.0) - radius;
      }

      float ellipseSdf(vec2 point, vec2 radius) {
        vec2 safeRadius = max(radius, vec2(0.0001));
        return (length(point / safeRadius) - 1.0) * min(safeRadius.x, safeRadius.y);
      }

      void main() {
        vec2 size = max(v_size, vec2(0.0001));
        float radius = clamp(v_radius, 0.0, min(size.x, size.y) * 0.5);
        vec2 point = v_local - (size * 0.5);
        float shapeDist = v_shape_kind >= 0.5
          ? ellipseSdf(point, size * 0.5)
          : roundedBoxSdf(point, size * 0.5, radius);
        float aa = max(fwidth(shapeDist), 0.75);
        float shapeAlpha = 1.0 - smoothstep(-aa, aa, shapeDist);
        if (shapeAlpha <= 0.0) {
          discard;
        }
        vec4 sampleColor = texture(u_sampler, v_uv);
        float finalAlpha = sampleColor.a * clamp(v_opacity, 0.0, 1.0) * shapeAlpha;
        if (finalAlpha <= 0.0) {
          discard;
        }
        outColor = vec4(sampleColor.rgb, finalAlpha);
      }`,
    );
    this.textProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      uniform vec2 u_resolution;
      uniform vec4 u_rect;
      uniform vec4 u_uv_rect;
      out vec2 v_uv;
      void main() {
        vec2 position = u_rect.xy + (a_unit * u_rect.zw);
        v_uv = mix(u_uv_rect.xy, u_uv_rect.zw, a_unit);
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform vec4 u_color;
      uniform vec2 u_texture_size;
      uniform float u_sdf_range;
      uniform sampler2D u_sampler;
      in vec2 v_uv;
      out vec4 outColor;

      void main() {
        float signedDistance = texture(u_sampler, v_uv).a - 0.5;
        vec2 safeTextureSize = max(u_texture_size, vec2(1.0));
        vec2 safeUvWidth = max(fwidth(v_uv), vec2(0.000001));
        vec2 unitRange = vec2(max(u_sdf_range, 0.0001)) / safeTextureSize;
        vec2 screenTexSize = vec2(1.0) / safeUvWidth;
        float screenPxRange = max(0.5 * dot(unitRange, screenTexSize), 1.0);
        float alpha = clamp((signedDistance * screenPxRange) + 0.5, 0.0, 1.0);
        float finalAlpha = u_color.a * alpha;
        if (finalAlpha <= 0.0) {
          discard;
        }
        outColor = vec4(u_color.rgb, finalAlpha);
      }`,
    );
    this.textBatchProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      in vec4 a_rect;
      in vec4 a_uv_rect;
      in vec4 a_color;
      in float a_sdf_range;
      uniform vec2 u_resolution;
      uniform vec4 u_world_view;
      uniform float u_world_scale;
      uniform float u_coordinate_space;
      out vec2 v_uv;
      out vec4 v_color;
      out float v_sdf_range;

      void main() {
        vec2 commandPosition = a_rect.xy + (a_unit * a_rect.zw);
        vec2 position = u_coordinate_space > 0.5
          ? ((commandPosition - u_world_view.xy) * u_world_scale) + u_world_view.zw
          : commandPosition;
        v_uv = mix(a_uv_rect.xy, a_uv_rect.zw, a_unit);
        v_color = a_color;
        v_sdf_range = a_sdf_range * (u_coordinate_space > 0.5 ? u_world_scale : 1.0);
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform vec2 u_texture_size;
      uniform sampler2D u_sampler;
      in vec2 v_uv;
      in vec4 v_color;
      in float v_sdf_range;
      out vec4 outColor;

      void main() {
        float signedDistance = texture(u_sampler, v_uv).a - 0.5;
        vec2 safeTextureSize = max(u_texture_size, vec2(1.0));
        vec2 safeUvWidth = max(fwidth(v_uv), vec2(0.000001));
        vec2 unitRange = vec2(max(v_sdf_range, 0.0001)) / safeTextureSize;
        vec2 screenTexSize = vec2(1.0) / safeUvWidth;
        float screenPxRange = max(0.5 * dot(unitRange, screenTexSize), 1.0);
        float alpha = clamp((signedDistance * screenPxRange) + 0.5, 0.0, 1.0);
        float finalAlpha = v_color.a * alpha;
        if (finalAlpha <= 0.0) {
          discard;
        }
        outColor = vec4(v_color.rgb, finalAlpha);
      }`,
    );
    this.gradientProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      uniform vec2 u_resolution;
      uniform vec4 u_rect;
      out vec2 v_local;
      out vec2 v_uv;
      void main() {
        vec2 position = u_rect.xy + (a_unit * u_rect.zw);
        v_local = a_unit * u_rect.zw;
        v_uv = a_unit;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform vec4 u_rect;
      uniform vec2 u_start;
      uniform vec2 u_end;
      uniform vec4 u_color0;
      uniform vec4 u_color1;
      uniform vec2 u_stops;
      uniform int u_stop_count;
      uniform vec4 u_stop_colors[8];
      uniform float u_stop_offsets[8];
      uniform float u_gradient_kind;
      uniform float u_gradient_scale_y;
      uniform float u_gradient_angle;
      uniform vec3 u_gradient_transform0;
      uniform vec3 u_gradient_transform1;
      uniform float u_gradient_has_transform;
      uniform float u_radius;
      uniform float u_shape_kind;
      in vec2 v_local;
      in vec2 v_uv;
      out vec4 outColor;

      float roundedBoxSdf(vec2 point, vec2 halfSize, float radius) {
        vec2 delta = abs(point) - (halfSize - vec2(radius));
        return length(max(delta, 0.0)) + min(max(delta.x, delta.y), 0.0) - radius;
      }

      float ellipseSdf(vec2 point, vec2 radius) {
        vec2 safeRadius = max(radius, vec2(0.0001));
        return (length(point / safeRadius) - 1.0) * min(safeRadius.x, safeRadius.y);
      }

      void main() {
        vec2 size = u_rect.zw;
        float radius = clamp(u_radius, 0.0, min(size.x, size.y) * 0.5);
        vec2 point = v_local - (size * 0.5);
        float aa = 1.0;
        float shapeDist = u_shape_kind >= 0.5
          ? ellipseSdf(point, size * 0.5)
          : roundedBoxSdf(point, size * 0.5, radius);
        float alpha = 1.0 - smoothstep(-aa, aa, shapeDist);
        if (alpha <= 0.0) {
          discard;
        }

        float projection;
        if (u_gradient_has_transform > 0.5 && u_gradient_kind > 0.5) {
          vec3 objectPoint = vec3(v_uv, 1.0);
          vec2 gradientPoint = vec2(
            dot(u_gradient_transform0, objectPoint),
            dot(u_gradient_transform1, objectPoint)
          );
          vec2 delta = gradientPoint - vec2(0.5);
          if (u_gradient_kind > 2.5) {
            projection = 2.0 * (abs(delta.x) + abs(delta.y));
          } else if (u_gradient_kind > 1.5) {
            projection = fract((atan(delta.y, delta.x) / 6.28318530718) + 1.0);
          } else {
            projection = 2.0 * length(delta);
          }
        } else if (u_gradient_kind > 2.5) {
          vec2 delta = abs(v_uv - u_start);
          float radius = max(length(u_end - u_start), 0.000001);
          projection = (delta.x + delta.y) / radius;
        } else if (u_gradient_kind > 1.5) {
          vec2 direction = normalize(u_end - u_start);
          vec2 delta = v_uv - u_start;
          float angle = atan(delta.y, delta.x) - atan(direction.y, direction.x);
          projection = fract((angle / 6.28318530718) + 1.0);
        } else if (u_gradient_kind > 0.5) {
          float radius = max(length(u_end - u_start), 0.000001);
          float angle = radians(u_gradient_angle);
          float cosAngle = cos(angle);
          float sinAngle = sin(angle);
          vec2 delta = v_uv - u_start;
          vec2 rotated = vec2(
            (delta.x * cosAngle) + (delta.y * sinAngle),
            (-delta.x * sinAngle) + (delta.y * cosAngle)
          );
          rotated.y /= max(u_gradient_scale_y, 0.0001);
          projection = length(rotated) / radius;
        } else {
          vec2 direction = u_end - u_start;
          float denom = max(dot(direction, direction), 0.000001);
          projection = dot(v_uv - u_start, direction) / denom;
        }
        vec4 gradientColor;
        if (u_stop_count > 2) {
          gradientColor = u_stop_colors[0];
          for (int i = 0; i < 7; i++) {
            if (i >= u_stop_count - 1) { break; }
            float o0 = u_stop_offsets[i];
            float o1 = u_stop_offsets[i + 1];
            float f = clamp((projection - o0) / max(o1 - o0, 0.000001), 0.0, 1.0);
            if (projection >= o0) { gradientColor = mix(u_stop_colors[i], u_stop_colors[i + 1], f); }
          }
        } else {
          float stopSpan = max(u_stops.y - u_stops.x, 0.000001);
          float t = clamp((projection - u_stops.x) / stopSpan, 0.0, 1.0);
          gradientColor = mix(u_color0, u_color1, t);
        }
        float finalAlpha = gradientColor.a * alpha;
        if (finalAlpha <= 0.0) {
          discard;
        }
        outColor = vec4(gradientColor.rgb, finalAlpha);
      }`,
    );
    this.gradientBatchProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      in vec4 a_rect;
      in vec4 a_style;
      uniform vec2 u_resolution;
      uniform vec4 u_world_view;
      uniform float u_world_scale;
      uniform float u_coordinate_space;
      out vec2 v_local;
      out vec2 v_size;
      out vec2 v_uv;
      out float v_radius;
      out float v_shape_kind;
      flat out int v_gradient_index;

      void main() {
        vec2 commandPosition = a_rect.xy + (a_unit * a_rect.zw);
        float localScale = u_coordinate_space > 0.5 ? u_world_scale : 1.0;
        vec2 position = u_coordinate_space > 0.5
          ? ((commandPosition - u_world_view.xy) * u_world_scale) + u_world_view.zw
          : commandPosition;
        v_local = a_unit * a_rect.zw * localScale;
        v_size = a_rect.zw * localScale;
        v_uv = a_unit;
        v_radius = a_style.x * localScale;
        v_shape_kind = a_style.y;
        v_gradient_index = int(a_style.z + 0.5);
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform sampler2D u_gradient_table;
      in vec2 v_local;
      in vec2 v_size;
      in vec2 v_uv;
      in float v_radius;
      in float v_shape_kind;
      flat in int v_gradient_index;
      out vec4 outColor;

      vec4 gradientTexel(int column, int row) {
        return texelFetch(u_gradient_table, ivec2(column, row), 0);
      }

      float gradientStopOffset(int row, int index) {
        vec4 offsets = gradientTexel(10 + (index / 4), row);
        int component = index - ((index / 4) * 4);
        if (component == 0) { return offsets.x; }
        if (component == 1) { return offsets.y; }
        if (component == 2) { return offsets.z; }
        return offsets.w;
      }

      float roundedBoxSdf(vec2 point, vec2 halfSize, float radius) {
        vec2 delta = abs(point) - (halfSize - vec2(radius));
        return length(max(delta, 0.0)) + min(max(delta.x, delta.y), 0.0) - radius;
      }

      float ellipseSdf(vec2 point, vec2 radius) {
        vec2 safeRadius = max(radius, vec2(0.0001));
        return (length(point / safeRadius) - 1.0) * min(safeRadius.x, safeRadius.y);
      }

      vec4 sampleGradient(int row, vec2 uv) {
        vec4 axis = gradientTexel(0, row);
        vec4 meta = gradientTexel(1, row);
        vec4 transform0 = gradientTexel(12, row);
        vec4 transform1 = gradientTexel(13, row);
        int stopCount = clamp(int(meta.x + 0.5), 2, 8);
        float gradientKind = meta.y;
        float gradientScaleY = max(meta.z, 0.0001);
        float gradientAngle = meta.w;
        vec2 start = axis.xy;
        vec2 end = axis.zw;
        float projection;
        if (transform1.z > 0.5 && gradientKind > 0.5) {
          vec3 objectPoint = vec3(uv, 1.0);
          vec2 gradientPoint = vec2(
            dot(transform0.xyz, objectPoint),
            dot(vec3(transform0.w, transform1.xy), objectPoint)
          );
          vec2 delta = gradientPoint - vec2(0.5);
          if (gradientKind > 2.5) {
            projection = 2.0 * (abs(delta.x) + abs(delta.y));
          } else if (gradientKind > 1.5) {
            projection = fract((atan(delta.y, delta.x) / 6.28318530718) + 1.0);
          } else {
            projection = 2.0 * length(delta);
          }
        } else if (gradientKind > 2.5) {
          vec2 delta = abs(uv - start);
          float radius = max(length(end - start), 0.000001);
          projection = (delta.x + delta.y) / radius;
        } else if (gradientKind > 1.5) {
          vec2 direction = normalize(end - start);
          vec2 delta = uv - start;
          float angle = atan(delta.y, delta.x) - atan(direction.y, direction.x);
          projection = fract((angle / 6.28318530718) + 1.0);
        } else if (gradientKind > 0.5) {
          float radius = max(length(end - start), 0.000001);
          float angle = radians(gradientAngle);
          float cosAngle = cos(angle);
          float sinAngle = sin(angle);
          vec2 delta = uv - start;
          vec2 rotated = vec2(
            (delta.x * cosAngle) + (delta.y * sinAngle),
            (-delta.x * sinAngle) + (delta.y * cosAngle)
          );
          rotated.y /= gradientScaleY;
          projection = length(rotated) / radius;
        } else {
          vec2 direction = end - start;
          float denom = max(dot(direction, direction), 0.000001);
          projection = dot(uv - start, direction) / denom;
        }

        vec4 previousColor = gradientTexel(2, row);
        float previousOffset = gradientStopOffset(row, 0);
        for (int index = 1; index < 8; index += 1) {
          if (index >= stopCount) {
            break;
          }
          vec4 nextColor = gradientTexel(2 + index, row);
          float nextOffset = gradientStopOffset(row, index);
          if (projection <= nextOffset) {
            float span = max(nextOffset - previousOffset, 0.000001);
            float localT = clamp((projection - previousOffset) / span, 0.0, 1.0);
            return mix(previousColor, nextColor, localT);
          }
          previousColor = nextColor;
          previousOffset = nextOffset;
        }
        return previousColor;
      }

      void main() {
        vec2 size = max(v_size, vec2(0.0001));
        float radius = clamp(v_radius, 0.0, min(size.x, size.y) * 0.5);
        vec2 point = v_local - (size * 0.5);
        float shapeDist = v_shape_kind >= 0.5
          ? ellipseSdf(point, size * 0.5)
          : roundedBoxSdf(point, size * 0.5, radius);
        float aa = max(fwidth(shapeDist), 0.75);
        float alpha = 1.0 - smoothstep(-aa, aa, shapeDist);
        if (alpha <= 0.0) {
          discard;
        }
        vec4 gradientColor = sampleGradient(max(v_gradient_index, 0), v_uv);
        float finalAlpha = gradientColor.a * alpha;
        if (finalAlpha <= 0.0) {
          discard;
        }
        outColor = vec4(gradientColor.rgb, finalAlpha);
      }`,
    );
    this.shadowProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      uniform vec2 u_resolution;
      uniform vec4 u_rect;
      out vec2 v_local;
      void main() {
        vec2 position = u_rect.xy + (a_unit * u_rect.zw);
        v_local = a_unit * u_rect.zw;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform vec4 u_shadow_rect;
      uniform float u_sigma;
      uniform float u_corner;
      uniform vec4 u_color;
      in vec2 v_local;
      out vec4 outColor;

      vec2 erf(vec2 x) {
        vec2 s = sign(x), a = abs(x);
        vec2 r = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
        r *= r;
        return s - s / (r * r);
      }
      float gaussian(float x, float sigma) {
        return exp(-(x * x) / (2.0 * sigma * sigma)) / (2.5066282746 * sigma);
      }
      float roundedBoxShadowX(float x, float y, float sigma, float corner, vec2 halfSize) {
        float delta = min(halfSize.y - corner - abs(y), 0.0);
        float curved = halfSize.x - corner + sqrt(max(0.0, corner * corner - delta * delta));
        vec2 integral = 0.5 + 0.5 * erf((x + vec2(-curved, curved)) * (0.7071067812 / sigma));
        return integral.y - integral.x;
      }
      float roundedBoxShadow(vec2 lower, vec2 upper, vec2 point, float sigma, float corner) {
        vec2 center = (lower + upper) * 0.5;
        vec2 halfSize = (upper - lower) * 0.5;
        float r = min(corner, min(halfSize.x, halfSize.y));
        point -= center;
        float low = point.y - halfSize.y;
        float high = point.y + halfSize.y;
        float start = clamp(-3.0 * sigma, low, high);
        float end = clamp(3.0 * sigma, low, high);
        float step = (end - start) / 4.0;
        float y = start + step * 0.5;
        float value = 0.0;
        for (int i = 0; i < 4; i++) {
          value += roundedBoxShadowX(point.x, point.y - y, sigma, r, halfSize) * gaussian(y, sigma) * step;
          y += step;
        }
        return value;
      }
      void main() {
        vec2 lower = u_shadow_rect.xy;
        vec2 upper = u_shadow_rect.xy + u_shadow_rect.zw;
        float a = roundedBoxShadow(lower, upper, v_local, max(u_sigma, 0.5), max(u_corner, 0.0));
        float alpha = clamp(a, 0.0, 1.0) * u_color.a;
        if (alpha <= 0.0) { discard; }
        outColor = vec4(u_color.rgb, alpha);
      }`,
    );
    this.dropShadowBatchProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      in vec4 a_rect;
      in vec4 a_inner_rect;
      in vec2 a_style;
      in vec4 a_color;
      uniform vec2 u_resolution;
      out vec2 v_local;
      out vec4 v_inner_rect;
      out vec2 v_style;
      out vec4 v_color;
      void main() {
        vec2 position = a_rect.xy + (a_unit * a_rect.zw);
        v_local = a_unit * a_rect.zw;
        v_inner_rect = a_inner_rect;
        v_style = a_style;
        v_color = a_color;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      in vec2 v_local;
      in vec4 v_inner_rect;
      in vec2 v_style;
      in vec4 v_color;
      out vec4 outColor;

      vec2 erf(vec2 x) {
        vec2 s = sign(x), a = abs(x);
        vec2 r = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
        r *= r;
        return s - s / (r * r);
      }
      float gaussian(float x, float sigma) {
        return exp(-(x * x) / (2.0 * sigma * sigma)) / (2.5066282746 * sigma);
      }
      float roundedBoxShadowX(float x, float y, float sigma, float corner, vec2 halfSize) {
        float delta = min(halfSize.y - corner - abs(y), 0.0);
        float curved = halfSize.x - corner + sqrt(max(0.0, corner * corner - delta * delta));
        vec2 integral = 0.5 + 0.5 * erf((x + vec2(-curved, curved)) * (0.7071067812 / sigma));
        return integral.y - integral.x;
      }
      float roundedBoxShadow(vec2 lower, vec2 upper, vec2 point, float sigma, float corner) {
        vec2 center = (lower + upper) * 0.5;
        vec2 halfSize = (upper - lower) * 0.5;
        float r = min(corner, min(halfSize.x, halfSize.y));
        point -= center;
        float low = point.y - halfSize.y;
        float high = point.y + halfSize.y;
        float start = clamp(-3.0 * sigma, low, high);
        float end = clamp(3.0 * sigma, low, high);
        float step = (end - start) / 4.0;
        float y = start + step * 0.5;
        float value = 0.0;
        for (int i = 0; i < 4; i++) {
          value += roundedBoxShadowX(point.x, point.y - y, sigma, r, halfSize) * gaussian(y, sigma) * step;
          y += step;
        }
        return value;
      }
      void main() {
        vec2 lower = v_inner_rect.xy;
        vec2 upper = v_inner_rect.xy + v_inner_rect.zw;
        float a = roundedBoxShadow(lower, upper, v_local, max(v_style.x, 0.5), max(v_style.y, 0.0));
        float alpha = clamp(a, 0.0, 1.0) * v_color.a;
        if (alpha <= 0.0) { discard; }
        outColor = vec4(v_color.rgb, alpha);
      }`,
    );
    this.blurProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      uniform vec2 u_resolution;
      uniform vec4 u_rect;
      out vec2 v_local;
      void main() {
        vec2 position = u_rect.xy + (a_unit * u_rect.zw);
        v_local = a_unit * u_rect.zw;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform sampler2D u_backdrop;
      uniform vec2 u_canvas_size;
      uniform vec4 u_rect;
      uniform float u_radius;
      uniform float u_corner;
      in vec2 v_local;
      out vec4 outColor;

      float roundedRectMaskAA(vec2 p, vec2 size, float corner) {
        vec2 d = abs(p - size * 0.5) - (size * 0.5 - vec2(corner));
        float outside = length(max(d, vec2(0.0)));
        float inside = min(max(d.x, d.y), 0.0);
        float dist = outside + inside - corner;
        return 1.0 - smoothstep(-0.5, 0.5, dist);
      }
      void main() {
        vec2 canvas_pos = u_rect.xy + v_local;
        vec2 uv_center = vec2(canvas_pos.x / u_canvas_size.x, 1.0 - canvas_pos.y / u_canvas_size.y);
        vec2 uv_step = vec2(1.0 / u_canvas_size.x, 1.0 / u_canvas_size.y);
        float sigma = max(u_radius, 1.0) * 0.5;
        vec4 accum = vec4(0.0);
        float weight_sum = 0.0;
        for (int i = -3; i <= 3; i++) {
          for (int j = -3; j <= 3; j++) {
            float dist2 = float(i * i + j * j);
            float weight = exp(-dist2 / 8.0);
            vec2 offset = uv_step * vec2(float(i), float(j)) * sigma * 0.85;
            accum += texture(u_backdrop, uv_center + offset) * weight;
            weight_sum += weight;
          }
        }
        vec4 blurred = accum / max(weight_sum, 0.0001);
        float mask = roundedRectMaskAA(v_local, u_rect.zw, max(u_corner, 0.0));
        if (mask <= 0.0) { discard; }
        outColor = vec4(blurred.rgb, mask);
      }`,
    );
    this.innerShadowProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      uniform vec2 u_resolution;
      uniform vec4 u_rect;
      out vec2 v_local;
      void main() {
        vec2 position = u_rect.xy + (a_unit * u_rect.zw);
        v_local = a_unit * u_rect.zw;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      uniform vec4 u_inner_rect;
      uniform float u_sigma;
      uniform float u_corner;
      uniform vec2 u_offset;
      uniform vec4 u_color;
      in vec2 v_local;
      out vec4 outColor;

      vec2 erf(vec2 x) {
        vec2 s = sign(x), a = abs(x);
        vec2 r = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
        r *= r;
        return s - s / (r * r);
      }
      float gaussian(float x, float sigma) {
        return exp(-(x * x) / (2.0 * sigma * sigma)) / (2.5066282746 * sigma);
      }
      float roundedBoxShadowX(float x, float y, float sigma, float corner, vec2 halfSize) {
        float delta = min(halfSize.y - corner - abs(y), 0.0);
        float curved = halfSize.x - corner + sqrt(max(0.0, corner * corner - delta * delta));
        vec2 integral = 0.5 + 0.5 * erf((x + vec2(-curved, curved)) * (0.7071067812 / sigma));
        return integral.y - integral.x;
      }
      float roundedBoxShadow(vec2 lower, vec2 upper, vec2 point, float sigma, float corner) {
        vec2 center = (lower + upper) * 0.5;
        vec2 halfSize = (upper - lower) * 0.5;
        float r = min(corner, min(halfSize.x, halfSize.y));
        point -= center;
        float low = point.y - halfSize.y;
        float high = point.y + halfSize.y;
        float start = clamp(-3.0 * sigma, low, high);
        float end = clamp(3.0 * sigma, low, high);
        float step = (end - start) / 4.0;
        float y = start + step * 0.5;
        float value = 0.0;
        for (int i = 0; i < 4; i++) {
          value += roundedBoxShadowX(point.x, point.y - y, sigma, r, halfSize) * gaussian(y, sigma) * step;
          y += step;
        }
        return value;
      }
      float roundedRectMaskAA(vec2 p, vec2 size, float corner) {
        vec2 d = abs(p - size * 0.5) - (size * 0.5 - vec2(corner));
        float outside = length(max(d, vec2(0.0)));
        float inside = min(max(d.x, d.y), 0.0);
        float dist = outside + inside - corner;
        return 1.0 - smoothstep(-0.5, 0.5, dist);
      }
      void main() {
        vec2 lower = u_inner_rect.xy;
        vec2 upper = u_inner_rect.xy + u_inner_rect.zw;
        // Light source shifted by u_offset → shadow falls on the opposite
        // side inside the shape.
        vec2 shadowPoint = v_local - u_offset;
        float outerAlpha = roundedBoxShadow(lower, upper, shadowPoint, max(u_sigma, 0.5), max(u_corner, 0.0));
        float shapeMask = roundedRectMaskAA(v_local, u_inner_rect.zw, max(u_corner, 0.0));
        if (shapeMask <= 0.0) { discard; }
        float innerAlpha = clamp(1.0 - outerAlpha, 0.0, 1.0);
        float alpha = innerAlpha * u_color.a * shapeMask;
        if (alpha <= 0.0) { discard; }
        outColor = vec4(u_color.rgb, alpha);
      }`,
    );
    this.innerShadowBatchProgram = createProgram(
      this.gl,
      `#version 300 es
      in vec2 a_unit;
      in vec4 a_rect;
      in vec4 a_style;
      in vec4 a_color;
      uniform vec2 u_resolution;
      out vec2 v_local;
      out vec2 v_size;
      out vec4 v_style;
      out vec4 v_color;
      void main() {
        vec2 position = a_rect.xy + (a_unit * a_rect.zw);
        v_local = a_unit * a_rect.zw;
        v_size = a_rect.zw;
        v_style = a_style;
        v_color = a_color;
        vec2 zeroToOne = position / u_resolution;
        vec2 zeroToTwo = zeroToOne * 2.0;
        vec2 clipSpace = zeroToTwo - 1.0;
        gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
      }`,
      `#version 300 es
      precision highp float;
      in vec2 v_local;
      in vec2 v_size;
      in vec4 v_style;
      in vec4 v_color;
      out vec4 outColor;

      vec2 erf(vec2 x) {
        vec2 s = sign(x), a = abs(x);
        vec2 r = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
        r *= r;
        return s - s / (r * r);
      }
      float gaussian(float x, float sigma) {
        return exp(-(x * x) / (2.0 * sigma * sigma)) / (2.5066282746 * sigma);
      }
      float roundedBoxShadowX(float x, float y, float sigma, float corner, vec2 halfSize) {
        float delta = min(halfSize.y - corner - abs(y), 0.0);
        float curved = halfSize.x - corner + sqrt(max(0.0, corner * corner - delta * delta));
        vec2 integral = 0.5 + 0.5 * erf((x + vec2(-curved, curved)) * (0.7071067812 / sigma));
        return integral.y - integral.x;
      }
      float roundedBoxShadow(vec2 lower, vec2 upper, vec2 point, float sigma, float corner) {
        vec2 center = (lower + upper) * 0.5;
        vec2 halfSize = (upper - lower) * 0.5;
        float r = min(corner, min(halfSize.x, halfSize.y));
        point -= center;
        float low = point.y - halfSize.y;
        float high = point.y + halfSize.y;
        float start = clamp(-3.0 * sigma, low, high);
        float end = clamp(3.0 * sigma, low, high);
        float step = (end - start) / 4.0;
        float y = start + step * 0.5;
        float value = 0.0;
        for (int i = 0; i < 4; i++) {
          value += roundedBoxShadowX(point.x, point.y - y, sigma, r, halfSize) * gaussian(y, sigma) * step;
          y += step;
        }
        return value;
      }
      float roundedRectMaskAA(vec2 p, vec2 size, float corner) {
        vec2 d = abs(p - size * 0.5) - (size * 0.5 - vec2(corner));
        float outside = length(max(d, vec2(0.0)));
        float inside = min(max(d.x, d.y), 0.0);
        float dist = outside + inside - corner;
        return 1.0 - smoothstep(-0.5, 0.5, dist);
      }
      void main() {
        vec2 shadowPoint = v_local - v_style.zw;
        float outerAlpha = roundedBoxShadow(vec2(0.0), v_size, shadowPoint, max(v_style.x, 0.5), max(v_style.y, 0.0));
        float shapeMask = roundedRectMaskAA(v_local, v_size, max(v_style.y, 0.0));
        if (shapeMask <= 0.0) { discard; }
        float innerAlpha = clamp(1.0 - outerAlpha, 0.0, 1.0);
        float alpha = innerAlpha * v_color.a * shapeMask;
        if (alpha <= 0.0) { discard; }
        outColor = vec4(v_color.rgb, alpha);
      }`,
    );
    this.buffer = this.gl.createBuffer();
    this.roundedBuffer = this.gl.createBuffer();
    this.shapeBatchUnitBuffer = this.gl.createBuffer();
    this.shapeBatchInstanceBuffer = this.gl.createBuffer();
    this.imageBatchInstanceBuffer = this.gl.createBuffer();
    this.textBatchInstanceBuffer = this.gl.createBuffer();
    this.gradientBatchInstanceBuffer = this.gl.createBuffer();
    this.dropShadowBatchInstanceBuffer = this.gl.createBuffer();
    this.innerShadowBatchInstanceBuffer = this.gl.createBuffer();
    this.positionLocation = this.gl.getAttribLocation(this.program, 'a_position');
    this.resolutionLocation = this.gl.getUniformLocation(this.program, 'u_resolution');
    this.colorLocation = this.gl.getUniformLocation(this.program, 'u_color');
    if (this.vectorBatchProgram) {
      this.vectorPositionLocation = this.gl.getAttribLocation(this.vectorBatchProgram, 'a_position');
      this.vectorColorLocation = this.gl.getAttribLocation(this.vectorBatchProgram, 'a_color');
      this.vectorResolutionLocation = this.gl.getUniformLocation(this.vectorBatchProgram, 'u_resolution');
      this.vectorCameraLocation = this.gl.getUniformLocation(this.vectorBatchProgram, 'u_world_view');
      this.vectorWorldScaleLocation = this.gl.getUniformLocation(this.vectorBatchProgram, 'u_world_scale');
      this.vectorCoordinateSpaceLocation = this.gl.getUniformLocation(this.vectorBatchProgram, 'u_coordinate_space');
    }
    if (this.roundedProgram) {
      this.roundedPositionLocation = this.gl.getAttribLocation(this.roundedProgram, 'a_unit');
      this.roundedResolutionLocation = this.gl.getUniformLocation(this.roundedProgram, 'u_resolution');
      this.roundedRectLocation = this.gl.getUniformLocation(this.roundedProgram, 'u_rect');
      this.roundedRadiusLocation = this.gl.getUniformLocation(this.roundedProgram, 'u_radius');
      this.roundedShapeKindLocation = this.gl.getUniformLocation(this.roundedProgram, 'u_shape_kind');
      this.roundedStrokeWidthLocation = this.gl.getUniformLocation(this.roundedProgram, 'u_stroke_width');
      this.roundedColorLocation = this.gl.getUniformLocation(this.roundedProgram, 'u_color');
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
      this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array([
        0, 0,
        1, 0,
        0, 1,
        0, 1,
        1, 0,
        1, 1,
      ]), this.gl.STATIC_DRAW);
    }
    if (this.shapeBatchProgram && this.shapeBatchUnitBuffer && this.shapeBatchInstanceBuffer) {
      this.shapeBatchUnitLocation = this.gl.getAttribLocation(this.shapeBatchProgram, 'a_unit');
      this.shapeBatchRectLocation = this.gl.getAttribLocation(this.shapeBatchProgram, 'a_rect');
      this.shapeBatchColorLocation = this.gl.getAttribLocation(this.shapeBatchProgram, 'a_color');
      this.shapeBatchStyleLocation = this.gl.getAttribLocation(this.shapeBatchProgram, 'a_style');
      this.shapeBatchResolutionLocation = this.gl.getUniformLocation(this.shapeBatchProgram, 'u_resolution');
      this.shapeBatchCameraLocation = this.gl.getUniformLocation(this.shapeBatchProgram, 'u_world_view');
      this.shapeBatchWorldScaleLocation = this.gl.getUniformLocation(this.shapeBatchProgram, 'u_world_scale');
      this.shapeBatchCoordinateSpaceLocation = this.gl.getUniformLocation(this.shapeBatchProgram, 'u_coordinate_space');
      this.shapeBatchVao = this.gl.createVertexArray();
      this.gl.bindVertexArray(this.shapeBatchVao);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.shapeBatchUnitBuffer);
      this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array([
        0, 0,
        1, 0,
        0, 1,
        0, 1,
        1, 0,
        1, 1,
      ]), this.gl.STATIC_DRAW);
      this.gl.enableVertexAttribArray(this.shapeBatchUnitLocation);
      this.gl.vertexAttribPointer(this.shapeBatchUnitLocation, 2, this.gl.FLOAT, false, 0, 0);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.shapeBatchInstanceBuffer);
      const stride = 12 * Float32Array.BYTES_PER_ELEMENT;
      this.gl.enableVertexAttribArray(this.shapeBatchRectLocation);
      this.gl.vertexAttribPointer(this.shapeBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
      this.gl.vertexAttribDivisor(this.shapeBatchRectLocation, 1);
      this.gl.enableVertexAttribArray(this.shapeBatchColorLocation);
      this.gl.vertexAttribPointer(this.shapeBatchColorLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.shapeBatchColorLocation, 1);
      this.gl.enableVertexAttribArray(this.shapeBatchStyleLocation);
      this.gl.vertexAttribPointer(this.shapeBatchStyleLocation, 3, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.shapeBatchStyleLocation, 1);
      this.gl.bindVertexArray(null);
    }
    if (this.textureProgram) {
      this.texturePositionLocation = this.gl.getAttribLocation(this.textureProgram, 'a_unit');
      this.textureResolutionLocation = this.gl.getUniformLocation(this.textureProgram, 'u_resolution');
      this.textureRectLocation = this.gl.getUniformLocation(this.textureProgram, 'u_rect');
      this.textureUvRectLocation = this.gl.getUniformLocation(this.textureProgram, 'u_uv_rect');
      this.textureRadiusLocation = this.gl.getUniformLocation(this.textureProgram, 'u_radius');
      this.textureShapeKindLocation = this.gl.getUniformLocation(this.textureProgram, 'u_shape_kind');
      this.textureOpacityLocation = this.gl.getUniformLocation(this.textureProgram, 'u_opacity');
      this.textureSamplerLocation = this.gl.getUniformLocation(this.textureProgram, 'u_sampler');
    }
    if (this.imageBatchProgram && this.roundedBuffer && this.imageBatchInstanceBuffer) {
      this.imageBatchUnitLocation = this.gl.getAttribLocation(this.imageBatchProgram, 'a_unit');
      this.imageBatchRectLocation = this.gl.getAttribLocation(this.imageBatchProgram, 'a_rect');
      this.imageBatchUvLocation = this.gl.getAttribLocation(this.imageBatchProgram, 'a_uv_rect');
      this.imageBatchStyleLocation = this.gl.getAttribLocation(this.imageBatchProgram, 'a_style');
      this.imageBatchResolutionLocation = this.gl.getUniformLocation(this.imageBatchProgram, 'u_resolution');
      this.imageBatchSamplerLocation = this.gl.getUniformLocation(this.imageBatchProgram, 'u_sampler');
      this.imageBatchCameraLocation = this.gl.getUniformLocation(this.imageBatchProgram, 'u_world_view');
      this.imageBatchWorldScaleLocation = this.gl.getUniformLocation(this.imageBatchProgram, 'u_world_scale');
      this.imageBatchCoordinateSpaceLocation = this.gl.getUniformLocation(this.imageBatchProgram, 'u_coordinate_space');
      this.imageBatchVao = this.gl.createVertexArray();
      this.gl.bindVertexArray(this.imageBatchVao);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
      this.gl.enableVertexAttribArray(this.imageBatchUnitLocation);
      this.gl.vertexAttribPointer(this.imageBatchUnitLocation, 2, this.gl.FLOAT, false, 0, 0);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.imageBatchInstanceBuffer);
      const stride = 12 * Float32Array.BYTES_PER_ELEMENT;
      this.gl.enableVertexAttribArray(this.imageBatchRectLocation);
      this.gl.vertexAttribPointer(this.imageBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
      this.gl.vertexAttribDivisor(this.imageBatchRectLocation, 1);
      this.gl.enableVertexAttribArray(this.imageBatchUvLocation);
      this.gl.vertexAttribPointer(this.imageBatchUvLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.imageBatchUvLocation, 1);
      this.gl.enableVertexAttribArray(this.imageBatchStyleLocation);
      this.gl.vertexAttribPointer(this.imageBatchStyleLocation, 4, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.imageBatchStyleLocation, 1);
      this.gl.bindVertexArray(null);
    }
    if (this.textProgram) {
      this.textPositionLocation = this.gl.getAttribLocation(this.textProgram, 'a_unit');
      this.textResolutionLocation = this.gl.getUniformLocation(this.textProgram, 'u_resolution');
      this.textRectLocation = this.gl.getUniformLocation(this.textProgram, 'u_rect');
      this.textUvRectLocation = this.gl.getUniformLocation(this.textProgram, 'u_uv_rect');
      this.textColorLocation = this.gl.getUniformLocation(this.textProgram, 'u_color');
      this.textSamplerLocation = this.gl.getUniformLocation(this.textProgram, 'u_sampler');
      this.textTextureSizeLocation = this.gl.getUniformLocation(this.textProgram, 'u_texture_size');
      this.textSdfRangeLocation = this.gl.getUniformLocation(this.textProgram, 'u_sdf_range');
    }
    if (this.textBatchProgram && this.roundedBuffer && this.textBatchInstanceBuffer) {
      this.textBatchUnitLocation = this.gl.getAttribLocation(this.textBatchProgram, 'a_unit');
      this.textBatchRectLocation = this.gl.getAttribLocation(this.textBatchProgram, 'a_rect');
      this.textBatchUvLocation = this.gl.getAttribLocation(this.textBatchProgram, 'a_uv_rect');
      this.textBatchColorLocation = this.gl.getAttribLocation(this.textBatchProgram, 'a_color');
      this.textBatchSdfLocation = this.gl.getAttribLocation(this.textBatchProgram, 'a_sdf_range');
      this.textBatchResolutionLocation = this.gl.getUniformLocation(this.textBatchProgram, 'u_resolution');
      this.textBatchSamplerLocation = this.gl.getUniformLocation(this.textBatchProgram, 'u_sampler');
      this.textBatchTextureSizeLocation = this.gl.getUniformLocation(this.textBatchProgram, 'u_texture_size');
      this.textBatchCameraLocation = this.gl.getUniformLocation(this.textBatchProgram, 'u_world_view');
      this.textBatchWorldScaleLocation = this.gl.getUniformLocation(this.textBatchProgram, 'u_world_scale');
      this.textBatchCoordinateSpaceLocation = this.gl.getUniformLocation(this.textBatchProgram, 'u_coordinate_space');
      this.textBatchVao = this.gl.createVertexArray();
      this.gl.bindVertexArray(this.textBatchVao);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
      this.gl.enableVertexAttribArray(this.textBatchUnitLocation);
      this.gl.vertexAttribPointer(this.textBatchUnitLocation, 2, this.gl.FLOAT, false, 0, 0);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.textBatchInstanceBuffer);
      const stride = 13 * Float32Array.BYTES_PER_ELEMENT;
      this.gl.enableVertexAttribArray(this.textBatchRectLocation);
      this.gl.vertexAttribPointer(this.textBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
      this.gl.vertexAttribDivisor(this.textBatchRectLocation, 1);
      this.gl.enableVertexAttribArray(this.textBatchUvLocation);
      this.gl.vertexAttribPointer(this.textBatchUvLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.textBatchUvLocation, 1);
      this.gl.enableVertexAttribArray(this.textBatchColorLocation);
      this.gl.vertexAttribPointer(this.textBatchColorLocation, 4, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.textBatchColorLocation, 1);
      this.gl.enableVertexAttribArray(this.textBatchSdfLocation);
      this.gl.vertexAttribPointer(this.textBatchSdfLocation, 1, this.gl.FLOAT, false, stride, 12 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.textBatchSdfLocation, 1);
      this.gl.bindVertexArray(null);
    }
    if (this.gradientProgram) {
      this.gradientPositionLocation = this.gl.getAttribLocation(this.gradientProgram, 'a_unit');
      this.gradientResolutionLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_resolution');
      this.gradientRectLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_rect');
      this.gradientStartLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_start');
      this.gradientEndLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_end');
      this.gradientColor0Location = this.gl.getUniformLocation(this.gradientProgram, 'u_color0');
      this.gradientColor1Location = this.gl.getUniformLocation(this.gradientProgram, 'u_color1');
      this.gradientStopsLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_stops');
      this.gradientStopCountLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_stop_count');
      this.gradientStopColorsLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_stop_colors');
      this.gradientStopOffsetsLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_stop_offsets');
      this.gradientKindLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_gradient_kind');
      this.gradientScaleYLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_gradient_scale_y');
      this.gradientAngleLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_gradient_angle');
      this.gradientTransform0Location = this.gl.getUniformLocation(this.gradientProgram, 'u_gradient_transform0');
      this.gradientTransform1Location = this.gl.getUniformLocation(this.gradientProgram, 'u_gradient_transform1');
      this.gradientHasTransformLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_gradient_has_transform');
      this.gradientRadiusLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_radius');
      this.gradientShapeKindLocation = this.gl.getUniformLocation(this.gradientProgram, 'u_shape_kind');
    }
    if (this.gradientBatchProgram && this.roundedBuffer && this.gradientBatchInstanceBuffer) {
      this.gradientBatchUnitLocation = this.gl.getAttribLocation(this.gradientBatchProgram, 'a_unit');
      this.gradientBatchRectLocation = this.gl.getAttribLocation(this.gradientBatchProgram, 'a_rect');
      this.gradientBatchStyleLocation = this.gl.getAttribLocation(this.gradientBatchProgram, 'a_style');
      this.gradientBatchResolutionLocation = this.gl.getUniformLocation(this.gradientBatchProgram, 'u_resolution');
      this.gradientBatchSamplerLocation = this.gl.getUniformLocation(this.gradientBatchProgram, 'u_gradient_table');
      this.gradientBatchCameraLocation = this.gl.getUniformLocation(this.gradientBatchProgram, 'u_world_view');
      this.gradientBatchWorldScaleLocation = this.gl.getUniformLocation(this.gradientBatchProgram, 'u_world_scale');
      this.gradientBatchCoordinateSpaceLocation = this.gl.getUniformLocation(this.gradientBatchProgram, 'u_coordinate_space');
      this.gradientBatchVao = this.gl.createVertexArray();
      this.gl.bindVertexArray(this.gradientBatchVao);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
      this.gl.enableVertexAttribArray(this.gradientBatchUnitLocation);
      this.gl.vertexAttribPointer(this.gradientBatchUnitLocation, 2, this.gl.FLOAT, false, 0, 0);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.gradientBatchInstanceBuffer);
      const stride = 8 * Float32Array.BYTES_PER_ELEMENT;
      this.gl.enableVertexAttribArray(this.gradientBatchRectLocation);
      this.gl.vertexAttribPointer(this.gradientBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
      this.gl.vertexAttribDivisor(this.gradientBatchRectLocation, 1);
      this.gl.enableVertexAttribArray(this.gradientBatchStyleLocation);
      this.gl.vertexAttribPointer(this.gradientBatchStyleLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.gradientBatchStyleLocation, 1);
      this.gl.bindVertexArray(null);
    }
    if (this.shadowProgram) {
      this.shadowPositionLocation = this.gl.getAttribLocation(this.shadowProgram, 'a_unit');
      this.shadowResolutionLocation = this.gl.getUniformLocation(this.shadowProgram, 'u_resolution');
      this.shadowRectLocation = this.gl.getUniformLocation(this.shadowProgram, 'u_rect');
      this.shadowInnerRectLocation = this.gl.getUniformLocation(this.shadowProgram, 'u_shadow_rect');
      this.shadowSigmaLocation = this.gl.getUniformLocation(this.shadowProgram, 'u_sigma');
      this.shadowCornerLocation = this.gl.getUniformLocation(this.shadowProgram, 'u_corner');
      this.shadowColorLocation = this.gl.getUniformLocation(this.shadowProgram, 'u_color');
    }
    if (this.blurProgram) {
      this.blurPositionLocation = this.gl.getAttribLocation(this.blurProgram, 'a_unit');
      this.blurResolutionLocation = this.gl.getUniformLocation(this.blurProgram, 'u_resolution');
      this.blurRectLocation = this.gl.getUniformLocation(this.blurProgram, 'u_rect');
      this.blurCanvasSizeLocation = this.gl.getUniformLocation(this.blurProgram, 'u_canvas_size');
      this.blurRadiusLocation = this.gl.getUniformLocation(this.blurProgram, 'u_radius');
      this.blurCornerLocation = this.gl.getUniformLocation(this.blurProgram, 'u_corner');
      this.blurSamplerLocation = this.gl.getUniformLocation(this.blurProgram, 'u_backdrop');
    }
    if (this.innerShadowProgram) {
      this.innerShadowPositionLocation = this.gl.getAttribLocation(this.innerShadowProgram, 'a_unit');
      this.innerShadowResolutionLocation = this.gl.getUniformLocation(this.innerShadowProgram, 'u_resolution');
      this.innerShadowRectLocation = this.gl.getUniformLocation(this.innerShadowProgram, 'u_rect');
      this.innerShadowInnerRectLocation = this.gl.getUniformLocation(this.innerShadowProgram, 'u_inner_rect');
      this.innerShadowSigmaLocation = this.gl.getUniformLocation(this.innerShadowProgram, 'u_sigma');
      this.innerShadowCornerLocation = this.gl.getUniformLocation(this.innerShadowProgram, 'u_corner');
      this.innerShadowOffsetLocation = this.gl.getUniformLocation(this.innerShadowProgram, 'u_offset');
      this.innerShadowColorLocation = this.gl.getUniformLocation(this.innerShadowProgram, 'u_color');
    }
    if (this.dropShadowBatchProgram && this.roundedBuffer && this.dropShadowBatchInstanceBuffer) {
      this.dropShadowBatchUnitLocation = this.gl.getAttribLocation(this.dropShadowBatchProgram, 'a_unit');
      this.dropShadowBatchRectLocation = this.gl.getAttribLocation(this.dropShadowBatchProgram, 'a_rect');
      this.dropShadowBatchInnerLocation = this.gl.getAttribLocation(this.dropShadowBatchProgram, 'a_inner_rect');
      this.dropShadowBatchStyleLocation = this.gl.getAttribLocation(this.dropShadowBatchProgram, 'a_style');
      this.dropShadowBatchColorLocation = this.gl.getAttribLocation(this.dropShadowBatchProgram, 'a_color');
      this.dropShadowBatchResolutionLocation = this.gl.getUniformLocation(this.dropShadowBatchProgram, 'u_resolution');
      this.dropShadowBatchVao = this.gl.createVertexArray();
      this.gl.bindVertexArray(this.dropShadowBatchVao);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
      this.gl.enableVertexAttribArray(this.dropShadowBatchUnitLocation);
      this.gl.vertexAttribPointer(this.dropShadowBatchUnitLocation, 2, this.gl.FLOAT, false, 0, 0);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.dropShadowBatchInstanceBuffer);
      const stride = 14 * Float32Array.BYTES_PER_ELEMENT;
      this.gl.enableVertexAttribArray(this.dropShadowBatchRectLocation);
      this.gl.vertexAttribPointer(this.dropShadowBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
      this.gl.vertexAttribDivisor(this.dropShadowBatchRectLocation, 1);
      this.gl.enableVertexAttribArray(this.dropShadowBatchInnerLocation);
      this.gl.vertexAttribPointer(this.dropShadowBatchInnerLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.dropShadowBatchInnerLocation, 1);
      this.gl.enableVertexAttribArray(this.dropShadowBatchStyleLocation);
      this.gl.vertexAttribPointer(this.dropShadowBatchStyleLocation, 2, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.dropShadowBatchStyleLocation, 1);
      this.gl.enableVertexAttribArray(this.dropShadowBatchColorLocation);
      this.gl.vertexAttribPointer(this.dropShadowBatchColorLocation, 4, this.gl.FLOAT, false, stride, 10 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.dropShadowBatchColorLocation, 1);
      this.gl.bindVertexArray(null);
    }
    if (this.innerShadowBatchProgram && this.roundedBuffer && this.innerShadowBatchInstanceBuffer) {
      this.innerShadowBatchUnitLocation = this.gl.getAttribLocation(this.innerShadowBatchProgram, 'a_unit');
      this.innerShadowBatchRectLocation = this.gl.getAttribLocation(this.innerShadowBatchProgram, 'a_rect');
      this.innerShadowBatchStyleLocation = this.gl.getAttribLocation(this.innerShadowBatchProgram, 'a_style');
      this.innerShadowBatchColorLocation = this.gl.getAttribLocation(this.innerShadowBatchProgram, 'a_color');
      this.innerShadowBatchResolutionLocation = this.gl.getUniformLocation(this.innerShadowBatchProgram, 'u_resolution');
      this.innerShadowBatchVao = this.gl.createVertexArray();
      this.gl.bindVertexArray(this.innerShadowBatchVao);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
      this.gl.enableVertexAttribArray(this.innerShadowBatchUnitLocation);
      this.gl.vertexAttribPointer(this.innerShadowBatchUnitLocation, 2, this.gl.FLOAT, false, 0, 0);
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.innerShadowBatchInstanceBuffer);
      const stride = 12 * Float32Array.BYTES_PER_ELEMENT;
      this.gl.enableVertexAttribArray(this.innerShadowBatchRectLocation);
      this.gl.vertexAttribPointer(this.innerShadowBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
      this.gl.vertexAttribDivisor(this.innerShadowBatchRectLocation, 1);
      this.gl.enableVertexAttribArray(this.innerShadowBatchStyleLocation);
      this.gl.vertexAttribPointer(this.innerShadowBatchStyleLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.innerShadowBatchStyleLocation, 1);
      this.gl.enableVertexAttribArray(this.innerShadowBatchColorLocation);
      this.gl.vertexAttribPointer(this.innerShadowBatchColorLocation, 4, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
      this.gl.vertexAttribDivisor(this.innerShadowBatchColorLocation, 1);
      this.gl.bindVertexArray(null);
    }
    this.gl.disable(this.gl.DEPTH_TEST);
    this.gl.enable(this.gl.BLEND);
    // Shader colors are straight-alpha, while the browser compositor expects
    // this premultiplied WebGL canvas to contain premultiplied RGB with a
    // non-squared coverage channel. Using blendFunc for all four channels
    // multiplied source alpha by itself and made translucent overlay-host
    // paints appear effectively opaque when the canvas was composited.
    this.gl.blendFuncSeparate(
      this.gl.SRC_ALPHA,
      this.gl.ONE_MINUS_SRC_ALPHA,
      this.gl.ONE,
      this.gl.ONE_MINUS_SRC_ALPHA,
    );
  }

  isReady() {
    return !this.destroyed && !this.contextLost && !!this.gl
      && this.gl.isContextLost?.() !== true && !!this.program && !!this.buffer;
  }

  resize(width, height, dpr = 1) {
    const safeWidth = Math.max(1, Math.round((Number(width) || 0) * dpr));
    const safeHeight = Math.max(1, Math.round((Number(height) || 0) * dpr));
    this.dpr = dpr;
    this.pixelWidth = safeWidth;
    this.pixelHeight = safeHeight;
    if (!this.isReady()) {
      return;
    }
    if (this.canvasEl.width !== safeWidth) {
      this.canvasEl.width = safeWidth;
    }
    if (this.canvasEl.height !== safeHeight) {
      this.canvasEl.height = safeHeight;
    }
    this.gl.viewport(0, 0, safeWidth, safeHeight);
  }

  clear(clearColor = DEFAULT_CLEAR_COLOR) {
    if (!this.isReady()) {
      return;
    }
    this.gl.clearColor(clearColor[0], clearColor[1], clearColor[2], clearColor[3]);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  render(frame) {
    if (!this.isReady()) {
      return;
    }
    const renderStart = performance.now();
    this.frameStats = createFrameStats();
    this.clear(frame?.clearColor || DEFAULT_CLEAR_COLOR);
    const batches = Array.isArray(frame?.orderedBatches)
      ? frame.orderedBatches
      : buildOrderedDrawBatches(frame?.commands || []);
    if (!batches.length) {
      this.frameStats.gpuRenderMs = performance.now() - renderStart;
      return;
    }
    this.frameStats.batchCount = batches.length;
    const activeShapeBatchIds = new Set();
    const activeImageBatchIds = new Set();
    const activeTextBatchIds = new Set();
    const activeGradientBatchIds = new Set();
    const activeDropShadowBatchIds = new Set();
    const activeInnerShadowBatchIds = new Set();
    const activeVectorBatchIds = new Set();
    const activeLineBatchIds = new Set();
    const gradientCommands = [];
    for (const batch of batches) {
      if (batch?.kind === 'gradientBatch' && batch.commands?.length) {
        gradientCommands.push(...batch.commands);
      }
    }
    if (gradientCommands.length) {
      this.ensureGradientTable(gradientCommands);
    }
    for (const batch of batches) {
      if (!batch?.commands?.length) {
        continue;
      }
      if (batch.kind === 'shapeFill' || batch.kind === 'shapeStroke' || batch.kind === 'shapeBatch') {
        if (batch.id) {
          activeShapeBatchIds.add(shapeBatchCacheKey(batch));
        }
        this.measureDrawCategory('shape', () => this.drawShapeCommandBatch(batch));
      } else if (batch.kind === 'imageBatch') {
        activeImageBatchIds.add(shapeBatchCacheKey(batch));
        this.measureDrawCategory('image', () => this.drawImageCommandBatch(batch));
      } else if (batch.kind === 'textBatch') {
        activeTextBatchIds.add(shapeBatchCacheKey(batch));
        this.measureDrawCategory('text', () => this.drawTextCommandBatch(batch));
      } else if (batch.kind === 'gradientBatch') {
        activeGradientBatchIds.add(shapeBatchCacheKey(batch));
        this.measureDrawCategory('gradient', () => this.drawGradientCommandBatch(batch));
      } else if (batch.kind === 'dropShadowBatch') {
        activeDropShadowBatchIds.add(shapeBatchCacheKey(batch));
        this.measureDrawCategory('effect', () => this.drawDropShadowCommandBatch(batch));
      } else if (batch.kind === 'innerShadowBatch') {
        activeInnerShadowBatchIds.add(shapeBatchCacheKey(batch));
        this.measureDrawCategory('effect', () => this.drawInnerShadowCommandBatch(batch));
      } else if (batch.kind === 'backgroundBlurBatch') {
        this.frameStats.effectBatchCount += 1;
        for (const command of batch.commands) {
          this.frameStats.effectItemCount += 1;
          this.frameStats.backgroundBlurCount += 1;
          this.measureDrawCategory('effect', () => {
            const start = performance.now();
            this.drawBackgroundBlurRect(command);
            this.frameStats.backgroundBlurMs += performance.now() - start;
          });
        }
      } else if (batch.kind === 'lineBatch') {
        activeLineBatchIds.add(shapeBatchCacheKey(batch));
        this.measureDrawCategory('overlay', () => this.drawLineCommandBatch(batch));
      } else if (batch.kind === 'vectorBatch') {
        activeVectorBatchIds.add(shapeBatchCacheKey(batch));
        this.measureDrawCategory('shape', () => this.drawVectorTriangleBatch(batch));
      } else {
        for (const command of batch.commands) {
          const fallbackCategory = fallbackCategoryForCommand(command);
          this.frameStats.fallbackCommands += 1;
          this.frameStats.fallbackItemCount += 1;
          if (fallbackCategory === 'effect') {
            this.frameStats.effectItemCount += 1;
            if (command.kind === 'dropShadowRect') {
              this.frameStats.dropShadowCount += 1;
            } else if (command.kind === 'innerShadowRect') {
              this.frameStats.innerShadowCount += 1;
            } else if (command.kind === 'backgroundBlurRect') {
              this.frameStats.backgroundBlurCount += 1;
            }
          } else if (fallbackCategory === 'overlay') {
            this.frameStats.overlayItemCount += 1;
          } else if (fallbackCategory === 'vector') {
            this.frameStats.fallbackVectorCount += 1;
          } else if (fallbackCategory === 'text') {
            this.frameStats.fallbackTextCount += 1;
          } else if (fallbackCategory === 'raster') {
            this.frameStats.fallbackRasterCount += 1;
          } else if (fallbackCategory === 'nonBatched') {
            this.frameStats.fallbackNonBatchedCount += 1;
          } else if (fallbackCategory === 'unsupported') {
            this.frameStats.fallbackUnsupportedCount += 1;
          }
          this.measureDrawCategory(fallbackCategory === 'effect' || fallbackCategory === 'overlay' ? fallbackCategory : 'fallback', () => {
            this.activeFallbackCategory = fallbackCategory;
            const effectStart = fallbackCategory === 'effect' ? performance.now() : 0;
            try {
              this.drawCommandFallback(command);
            } finally {
              if (fallbackCategory === 'effect') {
                const elapsed = performance.now() - effectStart;
                if (command.kind === 'dropShadowRect') {
                  this.frameStats.dropShadowMs += elapsed;
                } else if (command.kind === 'innerShadowRect') {
                  this.frameStats.innerShadowMs += elapsed;
                } else if (command.kind === 'backgroundBlurRect') {
                  this.frameStats.backgroundBlurMs += elapsed;
                }
              }
              this.activeFallbackCategory = '';
            }
          });
        }
      }
    }
    this.pruneShapeBatchBuffers(activeShapeBatchIds);
    this.pruneCachedBatchBuffers(this.imageBatchBufferCache, activeImageBatchIds);
    this.pruneCachedBatchBuffers(this.textBatchBufferCache, activeTextBatchIds);
    this.pruneCachedBatchBuffers(this.gradientBatchBufferCache, activeGradientBatchIds);
    this.pruneCachedBatchBuffers(this.dropShadowBatchBufferCache, activeDropShadowBatchIds);
    this.pruneCachedBatchBuffers(this.innerShadowBatchBufferCache, activeInnerShadowBatchIds);
    this.pruneCachedBatchBuffers(this.vectorBatchBufferCache, activeVectorBatchIds);
    this.pruneCachedBatchBuffers(this.lineBatchBufferCache, activeLineBatchIds);
    this.frameStats.gpuRenderMs = performance.now() - renderStart;
  }

  drawCommandFallback(command) {
    if (!command) {
      return;
    }
    const previousBlend = this.applyCommandBlendMode(command);
    const previousScissor = this.applyCommandClipRect(command);
    try {
      if (command.kind === 'fillRect') {
        this.drawFilledRect(command);
      } else if (command.kind === 'strokeRect') {
        this.drawStrokedRect(command);
      } else if (command.kind === 'fillRoundRect' || command.kind === 'strokeRoundRect') {
        this.drawRoundedRect(command);
      } else if (command.kind === 'imageRect') {
        this.drawImageRect(command);
      } else if (command.kind === 'textGlyph') {
        this.drawTextGlyph(command);
      } else if (command.kind === 'linearGradientRect') {
        this.drawLinearGradientRect(command);
      } else if (command.kind === 'dropShadowRect') {
        this.drawDropShadowRect(command);
      } else if (command.kind === 'backgroundBlurRect') {
        this.drawBackgroundBlurRect(command);
      } else if (command.kind === 'innerShadowRect') {
        this.drawInnerShadowRect(command);
      } else if (command.kind === 'line') {
        this.drawLine(command);
      } else if (command.kind === 'fillTriangle') {
        this.drawFilledTriangle(command);
      }
    } finally {
      this.restoreCommandClipRect(previousScissor);
      this.restoreCommandBlendMode(previousBlend);
    }
  }

  blendFuncForMode(mode) {
    switch (String(mode || '').trim().toUpperCase()) {
      case 'MULTIPLY':
        return [this.gl.DST_COLOR, this.gl.ONE_MINUS_SRC_ALPHA];
      case 'SCREEN':
        return [this.gl.ONE, this.gl.ONE_MINUS_SRC_COLOR];
      case 'COLOR_DODGE':
        return [this.gl.DST_COLOR, this.gl.ONE];
      case 'COLOR_BURN':
        return [this.gl.ZERO, this.gl.ONE_MINUS_SRC_COLOR];
      case 'OVERLAY':
      case 'SOFT_LIGHT':
      case 'HARD_LIGHT':
        return [this.gl.SRC_ALPHA, this.gl.ONE_MINUS_SRC_ALPHA];
      case 'DIFFERENCE':
      case 'EXCLUSION':
        return [this.gl.ONE, this.gl.ONE, this.gl.FUNC_REVERSE_SUBTRACT];
      case 'LIGHTEN':
        return [this.gl.ONE, this.gl.ONE_MINUS_SRC_ALPHA, this.gl.MAX];
      case 'DARKEN':
        return [this.gl.ONE, this.gl.ONE_MINUS_SRC_ALPHA, this.gl.MIN];
      case 'HUE':
      case 'SATURATION':
      case 'COLOR':
      case 'LUMINOSITY':
        return [this.gl.SRC_ALPHA, this.gl.ONE_MINUS_SRC_ALPHA];
      case 'NORMAL':
      case 'PASS_THROUGH':
      default:
        return [this.gl.SRC_ALPHA, this.gl.ONE_MINUS_SRC_ALPHA];
    }
  }

  applyCommandBlendMode(command) {
    const mode = String(command?.blendMode || '').trim().toUpperCase();
    if (!mode || mode === 'NORMAL' || mode === 'PASS_THROUGH') {
      return null;
    }
    const previous = {
      srcRgb: this.gl.getParameter(this.gl.BLEND_SRC_RGB),
      dstRgb: this.gl.getParameter(this.gl.BLEND_DST_RGB),
      srcAlpha: this.gl.getParameter(this.gl.BLEND_SRC_ALPHA),
      dstAlpha: this.gl.getParameter(this.gl.BLEND_DST_ALPHA),
      equationRgb: this.gl.getParameter(this.gl.BLEND_EQUATION_RGB),
      equationAlpha: this.gl.getParameter(this.gl.BLEND_EQUATION_ALPHA),
    };
    const blend = this.blendFuncForMode(mode);
    this.gl.blendEquationSeparate(
      blend.length >= 3 ? blend[2] : this.gl.FUNC_ADD,
      this.gl.FUNC_ADD,
    );
    this.gl.blendFuncSeparate(
      blend[0],
      blend[1],
      this.gl.ONE,
      this.gl.ONE_MINUS_SRC_ALPHA,
    );
    return previous;
  }

  restoreCommandBlendMode(previous) {
    if (!previous) {
      return;
    }
    this.gl.blendEquationSeparate(previous.equationRgb, previous.equationAlpha);
    this.gl.blendFuncSeparate(previous.srcRgb, previous.dstRgb, previous.srcAlpha, previous.dstAlpha);
  }

  applyCommandClipRect(command) {
    const rect = command?.clipRect;
    if (!rect) {
      return null;
    }
    const x = Math.max(Math.floor((Number(rect.x) || 0) * this.dpr), 0);
    const y = Math.max(Math.floor((Number(rect.y) || 0) * this.dpr), 0);
    const w = Math.max(Math.ceil((Number(rect.w ?? rect.width) || 0) * this.dpr), 0);
    const h = Math.max(Math.ceil((Number(rect.h ?? rect.height) || 0) * this.dpr), 0);
    if (w <= 0 || h <= 0) {
      return null;
    }
    const previous = {
      enabled: this.gl.isEnabled(this.gl.SCISSOR_TEST),
      box: this.gl.getParameter(this.gl.SCISSOR_BOX),
    };
    this.gl.enable(this.gl.SCISSOR_TEST);
    this.gl.scissor(x, Math.max((this.pixelHeight || this.canvasEl.height || 0) - y - h, 0), w, h);
    return previous;
  }

  restoreCommandClipRect(previous) {
    if (!previous) {
      return;
    }
    if (previous.enabled) {
      const box = previous.box || [0, 0, this.pixelWidth || this.canvasEl.width || 1, this.pixelHeight || this.canvasEl.height || 1];
      this.gl.enable(this.gl.SCISSOR_TEST);
      this.gl.scissor(box[0], box[1], box[2], box[3]);
    } else {
      this.gl.disable(this.gl.SCISSOR_TEST);
    }
  }

  prepareShapeBatchProgram() {
    if (!this.shapeBatchProgram || !this.shapeBatchVao || !this.shapeBatchResolutionLocation) {
      return false;
    }
    this.gl.useProgram(this.shapeBatchProgram);
    this.gl.bindVertexArray(this.shapeBatchVao);
    this.gl.uniform2f(this.shapeBatchResolutionLocation, this.pixelWidth, this.pixelHeight);
    return true;
  }

  recordBufferUpload(byteLength = 0, reallocated = false) {
    this.frameStats.bufferUploads += 1;
    this.frameStats.bytesUploaded += Math.max(Math.round(Number(byteLength) || 0), 0);
    if (reallocated) {
      this.frameStats.bufferReallocations += 1;
    }
  }

  measureBufferUpload(callback, byteLength = 0, reallocated = false) {
    const start = performance.now();
    const result = callback();
    this.recordBufferUpload(byteLength, reallocated);
    this.frameStats.uploadMs += performance.now() - start;
    return result;
  }

  recordDrawCall(category = 'fallback') {
    this.frameStats.drawCalls += 1;
    this.frameStats.totalDrawCalls = this.frameStats.drawCalls;
    if (this.activeFallbackCategory) {
      this.frameStats.fallbackDrawCalls += 1;
    }
    if (category === 'shape') {
      this.frameStats.shapeDrawCalls += 1;
    } else if (category === 'image') {
      this.frameStats.imageDrawCalls += 1;
    } else if (category === 'text') {
      this.frameStats.textDrawCalls += 1;
    } else if (category === 'gradient') {
      this.frameStats.gradientDrawCalls += 1;
    } else if (category === 'effect') {
      this.frameStats.effectDrawCalls += 1;
    } else if (category === 'overlay') {
      this.frameStats.overlayDrawCalls += 1;
    } else {
      this.frameStats.fallbackDrawCalls += 1;
    }
  }

  addDrawTiming(category, ms) {
    const safeMs = Math.max(Number(ms) || 0, 0);
    if (category === 'shape') {
      this.frameStats.shapeDrawMs += safeMs;
    } else if (category === 'image') {
      this.frameStats.imageDrawMs += safeMs;
    } else if (category === 'text') {
      this.frameStats.textDrawMs += safeMs;
    } else if (category === 'gradient') {
      this.frameStats.gradientDrawMs += safeMs;
    } else if (category === 'effect') {
      this.frameStats.effectDrawMs += safeMs;
    } else if (category === 'overlay') {
      this.frameStats.overlayDrawMs += safeMs;
    } else {
      this.frameStats.fallbackDrawMs += safeMs;
    }
  }

  measureDrawCategory(category, callback) {
    const start = performance.now();
    try {
      return callback();
    } finally {
      this.addDrawTiming(category, performance.now() - start);
    }
  }

  uploadInstanceBuffer(entry, data) {
    if (!entry?.buffer || !data) {
      return false;
    }
    const byteLength = Math.max(Number(data.byteLength) || 0, 0);
    if (byteLength <= 0) {
      return false;
    }
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, entry.buffer);
    let reallocated = false;
    if (!entry.capacityBytes || entry.capacityBytes < byteLength) {
      let nextCapacity = 256;
      while (nextCapacity < byteLength) {
        nextCapacity *= 2;
      }
      this.measureBufferUpload(
        () => this.gl.bufferData(this.gl.ARRAY_BUFFER, nextCapacity, this.gl.DYNAMIC_DRAW),
        byteLength,
        true,
      );
      entry.capacityBytes = nextCapacity;
      reallocated = true;
    }
    const uploadStart = performance.now();
    this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, data);
    this.frameStats.uploadMs += performance.now() - uploadStart;
    if (!reallocated) {
      this.recordBufferUpload(byteLength, false);
    }
    return true;
  }

  packShapeBatchCommands(commands, coordinateSpace = 'screen') {
    const stride = 12;
    const needed = Math.max(commands?.length || 0, 0) * stride;
    if (this.shapeBatchScratch.length < needed) {
      this.shapeBatchScratch = new Float32Array(needed);
    }
    let count = 0;
    const scale = coordinateSpace === 'world' ? 1 : this.dpr;
    for (const command of commands || []) {
      const x = Number(command?.x) * scale;
      const y = Number(command?.y) * scale;
      const w = Number(command?.w) * scale;
      const h = Number(command?.h) * scale;
      const color = Array.isArray(command?.color) ? command.color : zeroColor();
      if (!(w > 0) || !(h > 0) || color[3] <= 0) {
        continue;
      }
      const offset = count * stride;
      const cornerRadius = Math.min(
        Math.max(Number(command.cornerRadius) || 0, 0) * scale,
        Math.min(w, h) * 0.5,
      );
      const strokeWidth = isShapeStrokeCommand(command)
        ? Math.min(Math.max(Number(command.lineWidth) || 1, 0) * scale, Math.min(w, h) * 0.5)
        : 0;
      this.shapeBatchScratch[offset + 0] = x;
      this.shapeBatchScratch[offset + 1] = y;
      this.shapeBatchScratch[offset + 2] = w;
      this.shapeBatchScratch[offset + 3] = h;
      this.shapeBatchScratch[offset + 4] = color[0] || 0;
      this.shapeBatchScratch[offset + 5] = color[1] || 0;
      this.shapeBatchScratch[offset + 6] = color[2] || 0;
      this.shapeBatchScratch[offset + 7] = color[3] || 0;
      this.shapeBatchScratch[offset + 8] = cornerRadius;
      this.shapeBatchScratch[offset + 9] = strokeWidth;
      this.shapeBatchScratch[offset + 10] = command.shapeKind === 'ellipse' ? 1 : 0;
      count += 1;
    }
    return {
      count,
      data: this.shapeBatchScratch.subarray(0, count * stride),
    };
  }

  drawShapeCommandBatch(batch) {
    const coordinateSpace = batch?.coordinateSpace === 'world' ? 'world' : 'screen';
    if (!batch?.commands?.length) {
      return;
    }
    if (!this.prepareShapeBatchProgram()) {
      for (const command of batch.commands) {
        this.drawCommandFallback(command);
      }
      return;
    }
    const fallbackCacheKey = `${batch.kind}:${batch.commands.length}`;
    const dataVersion = batch.dataVersion || batch.id || fallbackCacheKey;
    const cacheKey = shapeBatchCacheKey(batch);
    let entry = this.shapeBatchBufferCache.get(cacheKey);
    if (!entry || entry.dataVersion !== dataVersion || entry.coordinateSpace !== coordinateSpace) {
      const packed = this.packShapeBatchCommands(batch.commands, coordinateSpace);
      if (!packed.count) {
        this.gl.bindVertexArray(null);
        return;
      }
      if (!entry) {
        entry = {
          buffer: this.gl.createBuffer(),
          dataVersion: '',
          count: 0,
          coordinateSpace: '',
          capacityBytes: 0,
        };
        this.shapeBatchBufferCache.set(cacheKey, entry);
      }
      if (!this.uploadInstanceBuffer(entry, packed.data)) {
        this.gl.bindVertexArray(null);
        return;
      }
      entry.dataVersion = dataVersion;
      entry.count = packed.count;
      entry.coordinateSpace = coordinateSpace;
    } else {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, entry.buffer);
    }
    const camera = batch.camera || {};
    const bounds = batch.bounds || {};
    const panX = (Number(camera.panX) || 0) * this.dpr;
    const panY = (Number(camera.panY) || 0) * this.dpr;
    const zoom = Math.max(Number(camera.zoom) || 0.001, 0.001) * this.dpr;
    this.gl.uniform4f(
      this.shapeBatchCameraLocation,
      Number(bounds.x) || 0,
      Number(bounds.y) || 0,
      panX,
      panY,
    );
    this.gl.uniform1f(this.shapeBatchWorldScaleLocation, zoom);
    this.gl.uniform1f(this.shapeBatchCoordinateSpaceLocation, coordinateSpace === 'world' ? 1 : 0);

    const stride = 12 * Float32Array.BYTES_PER_ELEMENT;
    this.gl.enableVertexAttribArray(this.shapeBatchRectLocation);
    this.gl.vertexAttribPointer(this.shapeBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
    this.gl.vertexAttribDivisor(this.shapeBatchRectLocation, 1);
    this.gl.enableVertexAttribArray(this.shapeBatchColorLocation);
    this.gl.vertexAttribPointer(this.shapeBatchColorLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.shapeBatchColorLocation, 1);
    this.gl.enableVertexAttribArray(this.shapeBatchStyleLocation);
    this.gl.vertexAttribPointer(this.shapeBatchStyleLocation, 3, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.shapeBatchStyleLocation, 1);
    this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, 6, entry.count);
    this.recordDrawCall('shape');
    for (const command of batch.commands) {
      if (isShapeStrokeCommand(command)) {
        this.frameStats.strokeInstances += 1;
      } else {
        this.frameStats.solidInstances += 1;
      }
    }
    this.gl.bindVertexArray(null);
  }

  pruneShapeBatchBuffers(activeIds) {
    if (!this.shapeBatchBufferCache.size) {
      return;
    }
    for (const [id, entry] of this.shapeBatchBufferCache.entries()) {
      if (!activeIds.has(id)) {
        if (entry?.buffer) {
          this.gl.deleteBuffer(entry.buffer);
        }
        this.shapeBatchBufferCache.delete(id);
      }
    }
  }

  pruneCachedBatchBuffers(cache, activeIds) {
    if (!cache?.size) {
      return;
    }
    for (const [id, entry] of cache.entries()) {
      if (!activeIds.has(id)) {
        if (entry?.buffer) {
          this.gl.deleteBuffer(entry.buffer);
        }
        cache.delete(id);
      }
    }
  }

  prepareSolidProgram() {
    this.gl.useProgram(this.program);
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.buffer);
    this.gl.enableVertexAttribArray(this.positionLocation);
    this.gl.vertexAttribPointer(this.positionLocation, 2, this.gl.FLOAT, false, 0, 0);
    this.gl.uniform2f(this.resolutionLocation, this.pixelWidth, this.pixelHeight);
  }

  recordVectorUpload(byteLength = 0, reallocated = false) {
    this.frameStats.vectorBytesUploaded += Math.max(Math.round(Number(byteLength) || 0), 0);
    if (reallocated) {
      this.frameStats.vectorBufferReallocations += 1;
    }
  }

  prepareRoundedProgram() {
    if (!this.roundedProgram || !this.roundedBuffer) {
      return false;
    }
    this.gl.useProgram(this.roundedProgram);
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
    this.gl.enableVertexAttribArray(this.roundedPositionLocation);
    this.gl.vertexAttribPointer(this.roundedPositionLocation, 2, this.gl.FLOAT, false, 0, 0);
    this.gl.uniform2f(this.roundedResolutionLocation, this.pixelWidth, this.pixelHeight);
    return true;
  }

  prepareTextureProgram() {
    if (!this.textureProgram || !this.roundedBuffer) {
      return false;
    }
    this.gl.useProgram(this.textureProgram);
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
    this.gl.enableVertexAttribArray(this.texturePositionLocation);
    this.gl.vertexAttribPointer(this.texturePositionLocation, 2, this.gl.FLOAT, false, 0, 0);
    this.gl.uniform2f(this.textureResolutionLocation, this.pixelWidth, this.pixelHeight);
    this.gl.uniform1i(this.textureSamplerLocation, 0);
    return true;
  }

  prepareTextProgram() {
    if (!this.textProgram || !this.roundedBuffer) {
      return false;
    }
    this.gl.useProgram(this.textProgram);
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
    this.gl.enableVertexAttribArray(this.textPositionLocation);
    this.gl.vertexAttribPointer(this.textPositionLocation, 2, this.gl.FLOAT, false, 0, 0);
    this.gl.uniform2f(this.textResolutionLocation, this.pixelWidth, this.pixelHeight);
    this.gl.uniform1i(this.textSamplerLocation, 0);
    return true;
  }

  prepareGradientProgram() {
    if (!this.gradientProgram || !this.roundedBuffer) {
      return false;
    }
    this.gl.useProgram(this.gradientProgram);
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
    this.gl.enableVertexAttribArray(this.gradientPositionLocation);
    this.gl.vertexAttribPointer(this.gradientPositionLocation, 2, this.gl.FLOAT, false, 0, 0);
    this.gl.uniform2f(this.gradientResolutionLocation, this.pixelWidth, this.pixelHeight);
    return true;
  }

  recordGradientUpload(byteLength = 0, reallocated = false) {
    const safeBytes = Math.max(Math.round(Number(byteLength) || 0), 0);
    this.frameStats.gradientBytesUploaded += safeBytes;
    if (reallocated) {
      this.frameStats.gradientBufferReallocations += 1;
    }
  }

  recordEffectUpload(byteLength = 0, reallocated = false) {
    const safeBytes = Math.max(Math.round(Number(byteLength) || 0), 0);
    this.frameStats.effectBytesUploaded += safeBytes;
    if (reallocated) {
      this.frameStats.effectBufferReallocations += 1;
    }
  }

  recordOverlayUpload(byteLength = 0, reallocated = false) {
    const safeBytes = Math.max(Math.round(Number(byteLength) || 0), 0);
    this.frameStats.overlayBytesUploaded += safeBytes;
    if (reallocated) {
      this.frameStats.overlayBufferReallocations += 1;
    }
  }

  gradientDescriptorsForCommands(commands) {
    const descriptors = new Map();
    for (const command of commands || []) {
      if (!command?.gradient) {
        continue;
      }
      const key = gradientTableKey(command.gradient);
      if (!descriptors.has(key)) {
        descriptors.set(key, gradientTableDescriptor(command.gradient));
      }
    }
    return Array.from(descriptors.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }

  ensureGradientTable(commands) {
    if (!this.gl || !commands?.length) {
      return false;
    }
    const descriptors = this.gradientDescriptorsForCommands(commands);
    if (!descriptors.length) {
      return false;
    }
    const signature = descriptors.map(([key]) => key).join('|');
    if (this.gradientTableTexture && this.gradientTableSignature === signature) {
      return true;
    }
    const width = this.gradientTableWidth;
    const rows = descriptors.length;
    const data = new Float32Array(width * rows * 4);
    const indexBySignature = new Map();
    descriptors.forEach(([key, descriptor], row) => {
      indexBySignature.set(key, row);
      const base = row * width * 4;
      data[base + 0] = descriptor.from[0];
      data[base + 1] = descriptor.from[1];
      data[base + 2] = descriptor.to[0];
      data[base + 3] = descriptor.to[1];
      data[base + 4] = descriptor.stops.length;
      data[base + 5] = descriptor.kind;
      data[base + 6] = descriptor.scaleY;
      data[base + 7] = descriptor.angle;
      if (descriptor.transform.length === 6) {
        data[base + 48] = descriptor.transform[0];
        data[base + 49] = descriptor.transform[1];
        data[base + 50] = descriptor.transform[2];
        data[base + 51] = descriptor.transform[3];
        data[base + 52] = descriptor.transform[4];
        data[base + 53] = descriptor.transform[5];
        data[base + 54] = 1;
      }
      descriptor.stops.forEach((stop, stopIndex) => {
        const colorOffset = base + (2 + stopIndex) * 4;
        const color = normalizeColor(stop.color) || zeroColor();
        data[colorOffset + 0] = color[0];
        data[colorOffset + 1] = color[1];
        data[colorOffset + 2] = color[2];
        data[colorOffset + 3] = color[3];
        const offsetColumn = 10 + Math.floor(stopIndex / 4);
        const offsetComponent = stopIndex % 4;
        data[base + offsetColumn * 4 + offsetComponent] = clamp(Number(stop.offset) || 0, 0, 1);
      });
    });
    if (!this.gradientTableTexture) {
      this.gradientTableTexture = this.gl.createTexture();
    }
    if (!this.gradientTableTexture) {
      return false;
    }
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.gradientTableTexture);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.NEAREST);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.NEAREST);
    const reallocated = rows > this.gradientTableRows;
    if (reallocated) {
      let nextRows = 1;
      while (nextRows < rows) {
        nextRows *= 2;
      }
      this.gl.texImage2D(
        this.gl.TEXTURE_2D,
        0,
        this.gl.RGBA32F,
        width,
        nextRows,
        0,
        this.gl.RGBA,
        this.gl.FLOAT,
        null,
      );
      this.gradientTableRows = nextRows;
    }
    this.gl.texSubImage2D(
      this.gl.TEXTURE_2D,
      0,
      0,
      0,
      width,
      rows,
      this.gl.RGBA,
      this.gl.FLOAT,
      data,
    );
    this.gradientTableSignature = signature;
    this.gradientTableIndexBySignature = indexBySignature;
    this.recordBufferUpload(data.byteLength, reallocated);
    this.recordGradientUpload(data.byteLength, reallocated);
    return true;
  }

  gradientIndexForCommand(command) {
    if (!command?.gradient) {
      return -1;
    }
    const index = this.gradientTableIndexBySignature.get(gradientTableKey(command.gradient));
    return Number.isFinite(index) ? index : -1;
  }

  prepareGradientBatchProgram(commands) {
    if (
      !this.gradientBatchProgram ||
      !this.gradientBatchVao ||
      !this.gradientBatchResolutionLocation ||
      !this.gradientBatchSamplerLocation
    ) {
      return false;
    }
    if (commands?.length && !this.ensureGradientTable(commands)) {
      return false;
    }
    if (!this.gradientTableTexture) {
      return false;
    }
    this.gl.useProgram(this.gradientBatchProgram);
    this.gl.bindVertexArray(this.gradientBatchVao);
    this.gl.uniform2f(this.gradientBatchResolutionLocation, this.pixelWidth, this.pixelHeight);
    this.gl.uniform1i(this.gradientBatchSamplerLocation, 0);
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.gradientTableTexture);
    this.frameStats.textureBinds += 1;
    return true;
  }

  setBatchWorldUniforms(cameraLocation, worldScaleLocation, coordinateSpaceLocation, coordinateSpace, camera, bounds) {
    const panX = (Number(camera?.panX) || 0) * this.dpr;
    const panY = (Number(camera?.panY) || 0) * this.dpr;
    const zoom = Math.max(Number(camera?.zoom) || 0.001, 0.001) * this.dpr;
    this.gl.uniform4f(
      cameraLocation,
      Number(bounds?.x) || 0,
      Number(bounds?.y) || 0,
      panX,
      panY,
    );
    this.gl.uniform1f(worldScaleLocation, zoom);
    this.gl.uniform1f(coordinateSpaceLocation, coordinateSpace === 'world' ? 1 : 0);
  }

  packGradientBatchCommands(commands, coordinateSpace = 'screen') {
    const stride = 8;
    const needed = Math.max(commands?.length || 0, 0) * stride;
    if (this.gradientBatchScratch.length < needed) {
      this.gradientBatchScratch = new Float32Array(needed);
    }
    let count = 0;
    const scale = coordinateSpace === 'world' ? 1 : this.dpr;
    for (const command of commands || []) {
      const gradientIndex = this.gradientIndexForCommand(command);
      if (gradientIndex < 0) {
        continue;
      }
      const x = Number(command?.x) * scale;
      const y = Number(command?.y) * scale;
      const w = Number(command?.w) * scale;
      const h = Number(command?.h) * scale;
      if (!(w > 0) || !(h > 0)) {
        continue;
      }
      const offset = count * stride;
      this.gradientBatchScratch[offset + 0] = x;
      this.gradientBatchScratch[offset + 1] = y;
      this.gradientBatchScratch[offset + 2] = w;
      this.gradientBatchScratch[offset + 3] = h;
      this.gradientBatchScratch[offset + 4] = Math.min(
        Math.max(Number(command.cornerRadius) || 0, 0) * scale,
        Math.min(w, h) * 0.5,
      );
      this.gradientBatchScratch[offset + 5] = command.shapeKind === 'ellipse' ? 1 : 0;
      this.gradientBatchScratch[offset + 6] = gradientIndex;
      this.gradientBatchScratch[offset + 7] = 0;
      count += 1;
    }
    return {
      count,
      data: this.gradientBatchScratch.subarray(0, count * stride),
    };
  }

  drawGradientCommandBatch(batch) {
    const coordinateSpace = batch?.coordinateSpace === 'world' ? 'world' : 'screen';
    if (!batch?.commands?.length) {
      return;
    }
    if (!this.prepareGradientBatchProgram()) {
      for (const command of batch.commands) {
        this.drawLinearGradientRect(command);
      }
      return;
    }
    const cacheKey = shapeBatchCacheKey(batch);
    const dataVersion = batch.dataVersion || batch.id || cacheKey;
    let cached = this.gradientBatchBufferCache.get(cacheKey);
    if (!cached || cached.dataVersion !== dataVersion || cached.coordinateSpace !== coordinateSpace) {
      const packed = this.packGradientBatchCommands(batch.commands, coordinateSpace);
      if (!packed.count) {
        this.gl.bindVertexArray(null);
        return;
      }
      if (!cached) {
        cached = {
          buffer: this.gl.createBuffer(),
          dataVersion: '',
          count: 0,
          capacityBytes: 0,
          coordinateSpace: '',
        };
        this.gradientBatchBufferCache.set(cacheKey, cached);
      }
      const byteLength = packed.data.byteLength;
      const reallocated = !cached.capacityBytes || cached.capacityBytes < byteLength;
      if (!this.uploadInstanceBuffer(cached, packed.data)) {
        this.gl.bindVertexArray(null);
        return;
      }
      this.recordGradientUpload(byteLength, reallocated);
      cached.dataVersion = dataVersion;
      cached.count = packed.count;
      cached.coordinateSpace = coordinateSpace;
    } else {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, cached.buffer);
    }
    this.setBatchWorldUniforms(
      this.gradientBatchCameraLocation,
      this.gradientBatchWorldScaleLocation,
      this.gradientBatchCoordinateSpaceLocation,
      coordinateSpace,
      batch.camera,
      batch.bounds,
    );
    const stride = 8 * Float32Array.BYTES_PER_ELEMENT;
    this.gl.enableVertexAttribArray(this.gradientBatchRectLocation);
    this.gl.vertexAttribPointer(this.gradientBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
    this.gl.vertexAttribDivisor(this.gradientBatchRectLocation, 1);
    this.gl.enableVertexAttribArray(this.gradientBatchStyleLocation);
    this.gl.vertexAttribPointer(this.gradientBatchStyleLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.gradientBatchStyleLocation, 1);
    this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, 6, cached.count);
    this.recordDrawCall('gradient');
    this.frameStats.gradientBatches += 1;
    this.frameStats.gradientInstances += cached.count;
    this.gl.bindVertexArray(null);
  }

  prepareShadowProgram() {
    if (!this.shadowProgram || !this.roundedBuffer) {
      return false;
    }
    this.gl.useProgram(this.shadowProgram);
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
    this.gl.enableVertexAttribArray(this.shadowPositionLocation);
    this.gl.vertexAttribPointer(this.shadowPositionLocation, 2, this.gl.FLOAT, false, 0, 0);
    this.gl.uniform2f(this.shadowResolutionLocation, this.pixelWidth, this.pixelHeight);
    return true;
  }

  prepareDropShadowBatchProgram() {
    if (!this.dropShadowBatchProgram || !this.dropShadowBatchVao || !this.dropShadowBatchResolutionLocation) {
      return false;
    }
    this.gl.useProgram(this.dropShadowBatchProgram);
    this.gl.bindVertexArray(this.dropShadowBatchVao);
    this.gl.uniform2f(this.dropShadowBatchResolutionLocation, this.pixelWidth, this.pixelHeight);
    return true;
  }

  packDropShadowBatchCommands(commands) {
    const stride = 14;
    const needed = Math.max(commands?.length || 0, 0) * stride;
    if (this.dropShadowBatchScratch.length < needed) {
      this.dropShadowBatchScratch = new Float32Array(needed);
    }
    let count = 0;
    for (const command of commands || []) {
      const x = Number(command?.x) * this.dpr;
      const y = Number(command?.y) * this.dpr;
      const w = Number(command?.w) * this.dpr;
      const h = Number(command?.h) * this.dpr;
      const shadow = command?.shadow || null;
      const color = Array.isArray(shadow?.color) ? shadow.color : zeroColor();
      if (!(w > 0) || !(h > 0) || color[3] <= 0 || !shadow) {
        continue;
      }
      const inner = Array.isArray(shadow.inner) ? shadow.inner : [0, 0, w / this.dpr, h / this.dpr];
      const offset = count * stride;
      this.dropShadowBatchScratch[offset + 0] = x;
      this.dropShadowBatchScratch[offset + 1] = y;
      this.dropShadowBatchScratch[offset + 2] = w;
      this.dropShadowBatchScratch[offset + 3] = h;
      this.dropShadowBatchScratch[offset + 4] = inner[0] * this.dpr;
      this.dropShadowBatchScratch[offset + 5] = inner[1] * this.dpr;
      this.dropShadowBatchScratch[offset + 6] = inner[2] * this.dpr;
      this.dropShadowBatchScratch[offset + 7] = inner[3] * this.dpr;
      this.dropShadowBatchScratch[offset + 8] = Math.max((Number(shadow.sigma) || 1) * this.dpr, 0.5);
      this.dropShadowBatchScratch[offset + 9] = Math.max((Number(shadow.corner) || 0) * this.dpr, 0);
      this.dropShadowBatchScratch[offset + 10] = color[0] || 0;
      this.dropShadowBatchScratch[offset + 11] = color[1] || 0;
      this.dropShadowBatchScratch[offset + 12] = color[2] || 0;
      this.dropShadowBatchScratch[offset + 13] = color[3] || 0;
      count += 1;
    }
    return { count, data: this.dropShadowBatchScratch.subarray(0, count * stride) };
  }

  drawDropShadowCommandBatch(batch) {
    if (!batch?.commands?.length) {
      return;
    }
    if (!this.prepareDropShadowBatchProgram()) {
      for (const command of batch.commands) {
        this.drawDropShadowRect(command);
      }
      return;
    }
    const cacheKey = shapeBatchCacheKey(batch);
    const dataVersion = batch.dataVersion || batch.id || cacheKey;
    let cached = this.dropShadowBatchBufferCache.get(cacheKey);
    if (!cached || cached.dataVersion !== dataVersion) {
      const packed = this.packDropShadowBatchCommands(batch.commands);
      if (!packed.count) {
        this.gl.bindVertexArray(null);
        return;
      }
      if (!cached) {
        cached = { buffer: this.gl.createBuffer(), dataVersion: '', count: 0, capacityBytes: 0 };
        this.dropShadowBatchBufferCache.set(cacheKey, cached);
      }
      const byteLength = packed.data.byteLength;
      const reallocated = !cached.capacityBytes || cached.capacityBytes < byteLength;
      if (!this.uploadInstanceBuffer(cached, packed.data)) {
        this.gl.bindVertexArray(null);
        return;
      }
      this.recordEffectUpload(byteLength, reallocated);
      cached.dataVersion = dataVersion;
      cached.count = packed.count;
    } else {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, cached.buffer);
    }
    const stride = 14 * Float32Array.BYTES_PER_ELEMENT;
    this.gl.enableVertexAttribArray(this.dropShadowBatchRectLocation);
    this.gl.vertexAttribPointer(this.dropShadowBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
    this.gl.vertexAttribDivisor(this.dropShadowBatchRectLocation, 1);
    this.gl.enableVertexAttribArray(this.dropShadowBatchInnerLocation);
    this.gl.vertexAttribPointer(this.dropShadowBatchInnerLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.dropShadowBatchInnerLocation, 1);
    this.gl.enableVertexAttribArray(this.dropShadowBatchStyleLocation);
    this.gl.vertexAttribPointer(this.dropShadowBatchStyleLocation, 2, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.dropShadowBatchStyleLocation, 1);
    this.gl.enableVertexAttribArray(this.dropShadowBatchColorLocation);
    this.gl.vertexAttribPointer(this.dropShadowBatchColorLocation, 4, this.gl.FLOAT, false, stride, 10 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.dropShadowBatchColorLocation, 1);
    const start = performance.now();
    this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, 6, cached.count);
    this.frameStats.dropShadowMs += performance.now() - start;
    this.recordDrawCall('effect');
    this.frameStats.effectBatchCount += 1;
    this.frameStats.effectItemCount += cached.count;
    this.frameStats.dropShadowCount += cached.count;
    this.gl.bindVertexArray(null);
  }

  drawDropShadowRect(command) {
    const x = command.x * this.dpr;
    const y = command.y * this.dpr;
    const w = command.w * this.dpr;
    const h = command.h * this.dpr;
    if (w <= 0 || h <= 0 || !command.shadow) {
      return;
    }
    if (!this.prepareShadowProgram()) {
      return;
    }
    const inner = Array.isArray(command.shadow.inner) ? command.shadow.inner : [0, 0, w / this.dpr, h / this.dpr];
    this.gl.uniform4f(this.shadowRectLocation, x, y, w, h);
    this.gl.uniform4f(
      this.shadowInnerRectLocation,
      inner[0] * this.dpr,
      inner[1] * this.dpr,
      inner[2] * this.dpr,
      inner[3] * this.dpr,
    );
    this.gl.uniform1f(this.shadowSigmaLocation, Math.max((command.shadow.sigma || 1) * this.dpr, 0.5));
    this.gl.uniform1f(this.shadowCornerLocation, Math.max((command.shadow.corner || 0) * this.dpr, 0));
    this.gl.uniform4fv(this.shadowColorLocation, command.shadow.color || zeroColor());
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6);
    this.recordDrawCall('effect');
  }

  prepareBlurProgram() {
    if (!this.blurProgram || !this.roundedBuffer) {
      return false;
    }
    this.gl.useProgram(this.blurProgram);
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
    this.gl.enableVertexAttribArray(this.blurPositionLocation);
    this.gl.vertexAttribPointer(this.blurPositionLocation, 2, this.gl.FLOAT, false, 0, 0);
    this.gl.uniform2f(this.blurResolutionLocation, this.pixelWidth, this.pixelHeight);
    return true;
  }

  ensureBackdropTexture() {
    const gl = this.gl;
    if (!gl || !(this.pixelWidth > 0) || !(this.pixelHeight > 0)) {
      return false;
    }
    if (!this.backdropTexture) {
      this.backdropTexture = gl.createTexture();
      if (!this.backdropTexture) {
        return false;
      }
      gl.bindTexture(gl.TEXTURE_2D, this.backdropTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      this.frameStats.blurTextureReallocations += 1;
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.backdropTexture);
    }
    if (this.backdropTextureWidth !== this.pixelWidth || this.backdropTextureHeight !== this.pixelHeight) {
      const resizeStart = performance.now();
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        this.pixelWidth,
        this.pixelHeight,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
      this.frameStats.backgroundBlurCopyMs += performance.now() - resizeStart;
      this.backdropTextureWidth = this.pixelWidth;
      this.backdropTextureHeight = this.pixelHeight;
      this.frameStats.blurTextureReallocations += 1;
    }
    this.frameStats.blurTextureWidth = this.backdropTextureWidth;
    this.frameStats.blurTextureHeight = this.backdropTextureHeight;
    return true;
  }

  drawBackgroundBlurRect(command) {
    const gl = this.gl;
    if (!this.blurProgram) {
      return;
    }
    const x = command.x * this.dpr;
    const y = command.y * this.dpr;
    const w = command.w * this.dpr;
    const h = command.h * this.dpr;
    if (w <= 0 || h <= 0 || !(this.pixelWidth > 0) || !(this.pixelHeight > 0)) {
      return;
    }
    if (!this.ensureBackdropTexture()) {
      return;
    }
    const copyStart = performance.now();
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, this.pixelWidth, this.pixelHeight);
    this.frameStats.backgroundBlurCopyMs += performance.now() - copyStart;
    this.frameStats.blurCopyCount += 1;
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (!this.prepareBlurProgram()) {
      return;
    }
    gl.uniform4f(this.blurRectLocation, x, y, w, h);
    gl.uniform2f(this.blurCanvasSizeLocation, this.pixelWidth, this.pixelHeight);
    gl.uniform1f(this.blurRadiusLocation, Math.max((command.blurRadius || 0) * this.dpr, 1));
    gl.uniform1f(this.blurCornerLocation, Math.max((command.cornerRadius || 0) * this.dpr, 0));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTexture);
    this.frameStats.textureBinds += 1;
    gl.uniform1i(this.blurSamplerLocation, 0);
    const drawStart = performance.now();
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this.frameStats.backgroundBlurDrawMs += performance.now() - drawStart;
    this.frameStats.backgroundBlurPasses += 1;
    this.recordDrawCall('effect');
  }

  prepareInnerShadowProgram() {
    if (!this.innerShadowProgram || !this.roundedBuffer) {
      return false;
    }
    this.gl.useProgram(this.innerShadowProgram);
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.roundedBuffer);
    this.gl.enableVertexAttribArray(this.innerShadowPositionLocation);
    this.gl.vertexAttribPointer(this.innerShadowPositionLocation, 2, this.gl.FLOAT, false, 0, 0);
    this.gl.uniform2f(this.innerShadowResolutionLocation, this.pixelWidth, this.pixelHeight);
    return true;
  }

  prepareInnerShadowBatchProgram() {
    if (!this.innerShadowBatchProgram || !this.innerShadowBatchVao || !this.innerShadowBatchResolutionLocation) {
      return false;
    }
    this.gl.useProgram(this.innerShadowBatchProgram);
    this.gl.bindVertexArray(this.innerShadowBatchVao);
    this.gl.uniform2f(this.innerShadowBatchResolutionLocation, this.pixelWidth, this.pixelHeight);
    return true;
  }

  packInnerShadowBatchCommands(commands) {
    const stride = 12;
    const needed = Math.max(commands?.length || 0, 0) * stride;
    if (this.innerShadowBatchScratch.length < needed) {
      this.innerShadowBatchScratch = new Float32Array(needed);
    }
    let count = 0;
    for (const command of commands || []) {
      const x = Number(command?.x) * this.dpr;
      const y = Number(command?.y) * this.dpr;
      const w = Number(command?.w) * this.dpr;
      const h = Number(command?.h) * this.dpr;
      const shadow = command?.shadow || null;
      const color = Array.isArray(shadow?.color) ? shadow.color : zeroColor();
      if (!(w > 0) || !(h > 0) || color[3] <= 0 || !shadow) {
        continue;
      }
      const offsetValue = Array.isArray(shadow.offset) ? shadow.offset : [0, 0];
      const offset = count * stride;
      this.innerShadowBatchScratch[offset + 0] = x;
      this.innerShadowBatchScratch[offset + 1] = y;
      this.innerShadowBatchScratch[offset + 2] = w;
      this.innerShadowBatchScratch[offset + 3] = h;
      this.innerShadowBatchScratch[offset + 4] = Math.max((Number(shadow.sigma) || 1) * this.dpr, 0.5);
      this.innerShadowBatchScratch[offset + 5] = Math.max((Number(shadow.corner) || 0) * this.dpr, 0);
      this.innerShadowBatchScratch[offset + 6] = (Number(offsetValue[0]) || 0) * this.dpr;
      this.innerShadowBatchScratch[offset + 7] = (Number(offsetValue[1]) || 0) * this.dpr;
      this.innerShadowBatchScratch[offset + 8] = color[0] || 0;
      this.innerShadowBatchScratch[offset + 9] = color[1] || 0;
      this.innerShadowBatchScratch[offset + 10] = color[2] || 0;
      this.innerShadowBatchScratch[offset + 11] = color[3] || 0;
      count += 1;
    }
    return { count, data: this.innerShadowBatchScratch.subarray(0, count * stride) };
  }

  drawInnerShadowCommandBatch(batch) {
    if (!batch?.commands?.length) {
      return;
    }
    if (!this.prepareInnerShadowBatchProgram()) {
      for (const command of batch.commands) {
        this.drawInnerShadowRect(command);
      }
      return;
    }
    const cacheKey = shapeBatchCacheKey(batch);
    const dataVersion = batch.dataVersion || batch.id || cacheKey;
    let cached = this.innerShadowBatchBufferCache.get(cacheKey);
    if (!cached || cached.dataVersion !== dataVersion) {
      const packed = this.packInnerShadowBatchCommands(batch.commands);
      if (!packed.count) {
        this.gl.bindVertexArray(null);
        return;
      }
      if (!cached) {
        cached = { buffer: this.gl.createBuffer(), dataVersion: '', count: 0, capacityBytes: 0 };
        this.innerShadowBatchBufferCache.set(cacheKey, cached);
      }
      const byteLength = packed.data.byteLength;
      const reallocated = !cached.capacityBytes || cached.capacityBytes < byteLength;
      if (!this.uploadInstanceBuffer(cached, packed.data)) {
        this.gl.bindVertexArray(null);
        return;
      }
      this.recordEffectUpload(byteLength, reallocated);
      cached.dataVersion = dataVersion;
      cached.count = packed.count;
    } else {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, cached.buffer);
    }
    const stride = 12 * Float32Array.BYTES_PER_ELEMENT;
    this.gl.enableVertexAttribArray(this.innerShadowBatchRectLocation);
    this.gl.vertexAttribPointer(this.innerShadowBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
    this.gl.vertexAttribDivisor(this.innerShadowBatchRectLocation, 1);
    this.gl.enableVertexAttribArray(this.innerShadowBatchStyleLocation);
    this.gl.vertexAttribPointer(this.innerShadowBatchStyleLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.innerShadowBatchStyleLocation, 1);
    this.gl.enableVertexAttribArray(this.innerShadowBatchColorLocation);
    this.gl.vertexAttribPointer(this.innerShadowBatchColorLocation, 4, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.innerShadowBatchColorLocation, 1);
    const start = performance.now();
    this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, 6, cached.count);
    this.frameStats.innerShadowMs += performance.now() - start;
    this.recordDrawCall('effect');
    this.frameStats.effectBatchCount += 1;
    this.frameStats.effectItemCount += cached.count;
    this.frameStats.innerShadowCount += cached.count;
    this.gl.bindVertexArray(null);
  }

  drawInnerShadowRect(command) {
    const x = command.x * this.dpr;
    const y = command.y * this.dpr;
    const w = command.w * this.dpr;
    const h = command.h * this.dpr;
    if (w <= 0 || h <= 0 || !command.shadow) {
      return;
    }
    if (!this.prepareInnerShadowProgram()) {
      return;
    }
    const offset = Array.isArray(command.shadow.offset) ? command.shadow.offset : [0, 0];
    this.gl.uniform4f(this.innerShadowRectLocation, x, y, w, h);
    this.gl.uniform4f(this.innerShadowInnerRectLocation, 0, 0, w, h);
    this.gl.uniform1f(this.innerShadowSigmaLocation, Math.max((command.shadow.sigma || 1) * this.dpr, 0.5));
    this.gl.uniform1f(this.innerShadowCornerLocation, Math.max((command.shadow.corner || 0) * this.dpr, 0));
    this.gl.uniform2f(this.innerShadowOffsetLocation, (offset[0] || 0) * this.dpr, (offset[1] || 0) * this.dpr);
    this.gl.uniform4fv(this.innerShadowColorLocation, command.shadow.color || zeroColor());
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6);
    this.recordDrawCall('effect');
  }

  packLineBatchCommands(commands) {
    const stride = 4;
    const needed = Math.max(commands?.length || 0, 0) * stride;
    if (this.lineBatchScratch.length < needed) {
      this.lineBatchScratch = new Float32Array(needed);
    }
    let count = 0;
    for (const command of commands || []) {
      const x1 = Number(command?.x1) * this.dpr;
      const y1 = Number(command?.y1) * this.dpr;
      const x2 = Number(command?.x2) * this.dpr;
      const y2 = Number(command?.y2) * this.dpr;
      if (![x1, y1, x2, y2].every(Number.isFinite)) {
        continue;
      }
      const offset = count * stride;
      this.lineBatchScratch[offset + 0] = x1;
      this.lineBatchScratch[offset + 1] = y1;
      this.lineBatchScratch[offset + 2] = x2;
      this.lineBatchScratch[offset + 3] = y2;
      count += 1;
    }
    return { count, data: this.lineBatchScratch.subarray(0, count * stride) };
  }

  drawLineCommandBatch(batch) {
    if (!batch?.commands?.length) {
      return;
    }
    this.prepareSolidProgram();
    const cacheKey = shapeBatchCacheKey(batch);
    const dataVersion = batch.dataVersion || batch.id || cacheKey;
    let cached = this.lineBatchBufferCache.get(cacheKey);
    if (!cached || cached.dataVersion !== dataVersion) {
      const packed = this.packLineBatchCommands(batch.commands);
      if (!packed.count) {
        return;
      }
      if (!cached) {
        cached = { buffer: this.gl.createBuffer(), dataVersion: '', count: 0, capacityBytes: 0 };
        this.lineBatchBufferCache.set(cacheKey, cached);
      }
      const byteLength = packed.data.byteLength;
      const reallocated = !cached.capacityBytes || cached.capacityBytes < byteLength;
      if (!this.uploadInstanceBuffer(cached, packed.data)) {
        return;
      }
      this.recordOverlayUpload(byteLength, reallocated);
      cached.dataVersion = dataVersion;
      cached.count = packed.count;
    } else {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, cached.buffer);
    }
    this.gl.enableVertexAttribArray(this.positionLocation);
    this.gl.vertexAttribPointer(this.positionLocation, 2, this.gl.FLOAT, false, 0, 0);
    const first = batch.commands[0] || {};
    this.gl.lineWidth(Math.max(1, Math.round((first.lineWidth || 1) * this.dpr)));
    this.gl.uniform4fv(this.colorLocation, Array.isArray(first.color) ? first.color : zeroColor());
    this.gl.drawArrays(this.gl.LINES, 0, cached.count * 2);
    this.recordDrawCall('overlay');
    this.frameStats.overlayBatchCount += 1;
    this.frameStats.overlayItemCount += cached.count;
    this.frameStats.overlayLineCount += cached.count;
  }

  textureEntryForUrl(url) {
    if (!url || !this.isReady()) {
      return null;
    }
    if (this.textureCache.has(url)) {
      return this.textureCache.get(url);
    }
    const texture = this.gl.createTexture();
    if (!texture) {
      return null;
    }
    const entry = { texture, status: 'loading', url };
    this.textureCache.set(url, entry);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
    this.gl.texImage2D(
      this.gl.TEXTURE_2D,
      0,
      this.gl.RGBA,
      1,
      1,
      0,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0]),
    );

    const image = new Image();
    const resourceGeneration = this.resourceGeneration;
    const ownsTexture = () => this.isReady()
      && this.resourceGeneration === resourceGeneration
      && this.textureCache.get(url) === entry;
    image.decoding = 'async';
    image.onload = () => {
      if (!ownsTexture()) {
        return;
      }
      entry.status = 'ready';
      entry.width = image.naturalWidth || image.width || 0;
      entry.height = image.naturalHeight || image.height || 0;
      this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
      // Image quads author v=0 at their top edge, matching DOM image rows.
      // Preserve the uploaded row order; flipping here mirrors every URL-backed
      // Figma image vertically once the base GPU carrier is visible.
      this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, textureSourceFlipY(null));
      this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, this.gl.RGBA, this.gl.UNSIGNED_BYTE, image);
      this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, false);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
      if (typeof this.onInvalidate === 'function') {
        this.onInvalidate();
      }
    };
    image.onerror = () => {
      if (ownsTexture()) entry.status = 'error';
    };
    image.src = url;
    return entry;
  }

  uploadTextureSource(entry, source) {
    if (!entry?.texture || !this.gl || !source) {
      return null;
    }
    const textureSource = source.canvas || source.image || source;
    if (!textureSource) {
      entry.status = 'error';
      return entry;
    }
    const revision = Math.max(Math.round(Number(source?.revision) || 0), 0);
    const width = textureSource.width || source.width || 0;
    const height = textureSource.height || source.height || 0;
    if (
      entry.status === 'ready'
      && entry.sourceRef === textureSource
      && entry.sourceRevision === revision
      && entry.width === width
      && entry.height === height
    ) {
      return entry;
    }
    if (
      entry.status === 'error'
      && entry.sourceRef === textureSource
      && entry.sourceRevision === revision
      && entry.width === width
      && entry.height === height
    ) {
      return entry;
    }
    entry.status = 'ready';
    entry.sourceRef = textureSource;
    entry.sourceRevision = revision;
    entry.width = width;
    entry.height = height;
    this.gl.bindTexture(this.gl.TEXTURE_2D, entry.texture);
    this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, textureSourceFlipY(source));
    try {
      this.gl.texImage2D(
        this.gl.TEXTURE_2D,
        0,
        this.gl.RGBA,
        this.gl.RGBA,
        this.gl.UNSIGNED_BYTE,
        textureSource,
      );
    } catch (error) {
      // Cross-origin / tainted sources can't be uploaded via texImage2D. Skip this one
      // texture (its 1x1 placeholder stays) rather than letting the error abort the frame.
      entry.status = 'error';
      entry.error = error?.message || String(error || '');
      this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, false);
      return entry;
    }
    this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, false);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
    return entry;
  }

  textureEntryForSource(sourceKey, source) {
    if (!sourceKey || !source || !this.gl) {
      return null;
    }
    const cacheKey = `source:${sourceKey}`;
    let entry = this.textureCache.get(cacheKey);
    if (!entry) {
      const texture = this.gl.createTexture();
      if (!texture) {
        return null;
      }
      entry = { texture, status: 'loading', url: cacheKey };
      this.textureCache.set(cacheKey, entry);
      this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
      this.gl.texImage2D(
        this.gl.TEXTURE_2D,
        0,
        this.gl.RGBA,
        1,
        1,
        0,
        this.gl.RGBA,
        this.gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 0]),
      );
    }
    return this.uploadTextureSource(entry, source);
  }

  textureEntryForCommand(command) {
    if (!command) {
      return null;
    }
    if (command.imageSource) {
      const sourceKey = command.imageSourceKey || command.imageUrl || command.imageId || '';
      return this.textureEntryForSource(sourceKey, command.imageSource);
    }
    return this.textureEntryForUrl(command.imageUrl);
  }

  prepareImageBatchProgram(entry) {
    if (!this.imageBatchProgram || !this.imageBatchVao || !this.imageBatchResolutionLocation || !entry?.texture) {
      return false;
    }
    this.gl.useProgram(this.imageBatchProgram);
    this.gl.bindVertexArray(this.imageBatchVao);
    this.gl.uniform2f(this.imageBatchResolutionLocation, this.pixelWidth, this.pixelHeight);
    this.gl.uniform1i(this.imageBatchSamplerLocation, 0);
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, entry.texture);
    this.frameStats.textureBinds += 1;
    return true;
  }

  packImageBatchCommands(commands, coordinateSpace = 'screen') {
    const stride = 12;
    const needed = Math.max(commands?.length || 0, 0) * stride;
    if (this.imageBatchScratch.length < needed) {
      this.imageBatchScratch = new Float32Array(needed);
    }
    let count = 0;
    const scale = coordinateSpace === 'world' ? 1 : this.dpr;
    for (const command of commands || []) {
      const x = Number(command?.x) * scale;
      const y = Number(command?.y) * scale;
      const w = Number(command?.w) * scale;
      const h = Number(command?.h) * scale;
      const opacity = clamp(Number(command?.imageOpacity) || 0, 0, 1);
      if (!(w > 0) || !(h > 0) || opacity <= 0) {
        continue;
      }
      const uvMin = Array.isArray(command.uvMin) ? command.uvMin : [0, 0];
      const uvMax = Array.isArray(command.uvMax) ? command.uvMax : [1, 1];
      const offset = count * stride;
      this.imageBatchScratch[offset + 0] = x;
      this.imageBatchScratch[offset + 1] = y;
      this.imageBatchScratch[offset + 2] = w;
      this.imageBatchScratch[offset + 3] = h;
      this.imageBatchScratch[offset + 4] = uvMin[0] || 0;
      this.imageBatchScratch[offset + 5] = uvMin[1] || 0;
      this.imageBatchScratch[offset + 6] = uvMax[0] == null ? 1 : uvMax[0];
      this.imageBatchScratch[offset + 7] = uvMax[1] == null ? 1 : uvMax[1];
      this.imageBatchScratch[offset + 8] = Math.min(
        Math.max(Number(command.cornerRadius) || 0, 0) * scale,
        Math.min(w, h) * 0.5,
      );
      this.imageBatchScratch[offset + 9] = command.shapeKind === 'ellipse' ? 1 : 0;
      this.imageBatchScratch[offset + 10] = opacity;
      this.imageBatchScratch[offset + 11] = ((Number(command.rotation) || 0) * Math.PI) / 180;
      count += 1;
    }
    return {
      count,
      data: this.imageBatchScratch.subarray(0, count * stride),
    };
  }

  drawImageCommandBatch(batch) {
    const coordinateSpace = batch?.coordinateSpace === 'world' ? 'world' : 'screen';
    if (!batch?.commands?.length) {
      return;
    }
    const entry = this.textureEntryForCommand(batch.commands[0]);
    if (!entry || entry.status !== 'ready') {
      return;
    }
    if (!this.prepareImageBatchProgram(entry)) {
      for (const command of batch.commands) {
        this.drawImageRect(command);
      }
      return;
    }
    const cacheKey = shapeBatchCacheKey(batch);
    const dataVersion = batch.dataVersion || batch.id || cacheKey;
    let cached = this.imageBatchBufferCache.get(cacheKey);
    if (!cached || cached.dataVersion !== dataVersion || cached.coordinateSpace !== coordinateSpace) {
      const packed = this.packImageBatchCommands(batch.commands, coordinateSpace);
      if (!packed.count) {
        this.gl.bindVertexArray(null);
        return;
      }
      if (!cached) {
        cached = {
          buffer: this.gl.createBuffer(),
          dataVersion: '',
          count: 0,
          capacityBytes: 0,
          coordinateSpace: '',
        };
        this.imageBatchBufferCache.set(cacheKey, cached);
      }
      if (!this.uploadInstanceBuffer(cached, packed.data)) {
        this.gl.bindVertexArray(null);
        return;
      }
      cached.dataVersion = dataVersion;
      cached.count = packed.count;
      cached.coordinateSpace = coordinateSpace;
    } else {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, cached.buffer);
    }
    this.setBatchWorldUniforms(
      this.imageBatchCameraLocation,
      this.imageBatchWorldScaleLocation,
      this.imageBatchCoordinateSpaceLocation,
      coordinateSpace,
      batch.camera,
      batch.bounds,
    );
    const stride = 12 * Float32Array.BYTES_PER_ELEMENT;
    this.gl.enableVertexAttribArray(this.imageBatchRectLocation);
    this.gl.vertexAttribPointer(this.imageBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
    this.gl.vertexAttribDivisor(this.imageBatchRectLocation, 1);
    this.gl.enableVertexAttribArray(this.imageBatchUvLocation);
    this.gl.vertexAttribPointer(this.imageBatchUvLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.imageBatchUvLocation, 1);
    this.gl.enableVertexAttribArray(this.imageBatchStyleLocation);
    this.gl.vertexAttribPointer(this.imageBatchStyleLocation, 4, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.imageBatchStyleLocation, 1);
    this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, 6, cached.count);
    this.recordDrawCall('image');
    this.frameStats.imageInstances += cached.count;
    this.gl.bindVertexArray(null);
  }

  prepareTextBatchProgram(entry) {
    if (!this.textBatchProgram || !this.textBatchVao || !this.textBatchResolutionLocation || !entry?.texture) {
      return false;
    }
    this.gl.useProgram(this.textBatchProgram);
    this.gl.bindVertexArray(this.textBatchVao);
    this.gl.uniform2f(this.textBatchResolutionLocation, this.pixelWidth, this.pixelHeight);
    this.gl.uniform1i(this.textBatchSamplerLocation, 0);
    this.gl.uniform2f(
      this.textBatchTextureSizeLocation,
      Math.max(Number(entry.width) || 0, 1),
      Math.max(Number(entry.height) || 0, 1),
    );
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, entry.texture);
    this.frameStats.textureBinds += 1;
    return true;
  }

  packTextBatchCommands(commands, coordinateSpace = 'screen') {
    const stride = 13;
    const needed = Math.max(commands?.length || 0, 0) * stride;
    if (this.textBatchScratch.length < needed) {
      this.textBatchScratch = new Float32Array(needed);
    }
    let count = 0;
    const scale = coordinateSpace === 'world' ? 1 : this.dpr;
    for (const command of commands || []) {
      const x = Number(command?.x) * scale;
      const y = Number(command?.y) * scale;
      const w = Number(command?.w) * scale;
      const h = Number(command?.h) * scale;
      const color = Array.isArray(command?.color) ? command.color : zeroColor();
      if (!(w > 0) || !(h > 0) || color[3] <= 0) {
        continue;
      }
      const uvMin = Array.isArray(command.uvMin) ? command.uvMin : [0, 0];
      const uvMax = Array.isArray(command.uvMax) ? command.uvMax : [1, 1];
      const offset = count * stride;
      this.textBatchScratch[offset + 0] = x;
      this.textBatchScratch[offset + 1] = y;
      this.textBatchScratch[offset + 2] = w;
      this.textBatchScratch[offset + 3] = h;
      this.textBatchScratch[offset + 4] = uvMin[0] || 0;
      this.textBatchScratch[offset + 5] = uvMin[1] || 0;
      this.textBatchScratch[offset + 6] = uvMax[0] == null ? 1 : uvMax[0];
      this.textBatchScratch[offset + 7] = uvMax[1] == null ? 1 : uvMax[1];
      this.textBatchScratch[offset + 8] = color[0] || 0;
      this.textBatchScratch[offset + 9] = color[1] || 0;
      this.textBatchScratch[offset + 10] = color[2] || 0;
      this.textBatchScratch[offset + 11] = color[3] || 0;
      this.textBatchScratch[offset + 12] = Math.max((Number(command.sdfRange) || 0) * scale, 0.001);
      count += 1;
    }
    return {
      count,
      data: this.textBatchScratch.subarray(0, count * stride),
    };
  }

  drawTextCommandBatch(batch) {
    const coordinateSpace = batch?.coordinateSpace === 'world' ? 'world' : 'screen';
    if (!batch?.commands?.length) {
      return;
    }
    const entry = this.textureEntryForCommand(batch.commands[0]);
    if (!entry || entry.status !== 'ready') {
      return;
    }
    if (!this.prepareTextBatchProgram(entry)) {
      for (const command of batch.commands) {
        this.drawTextGlyph(command);
      }
      return;
    }
    const cacheKey = shapeBatchCacheKey(batch);
    const dataVersion = batch.dataVersion || batch.id || cacheKey;
    let cached = this.textBatchBufferCache.get(cacheKey);
    if (!cached || cached.dataVersion !== dataVersion || cached.coordinateSpace !== coordinateSpace) {
      const packed = this.packTextBatchCommands(batch.commands, coordinateSpace);
      if (!packed.count) {
        this.gl.bindVertexArray(null);
        return;
      }
      if (!cached) {
        cached = {
          buffer: this.gl.createBuffer(),
          dataVersion: '',
          count: 0,
          capacityBytes: 0,
          coordinateSpace: '',
        };
        this.textBatchBufferCache.set(cacheKey, cached);
      }
      if (!this.uploadInstanceBuffer(cached, packed.data)) {
        this.gl.bindVertexArray(null);
        return;
      }
      cached.dataVersion = dataVersion;
      cached.count = packed.count;
      cached.coordinateSpace = coordinateSpace;
    } else {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, cached.buffer);
    }
    this.setBatchWorldUniforms(
      this.textBatchCameraLocation,
      this.textBatchWorldScaleLocation,
      this.textBatchCoordinateSpaceLocation,
      coordinateSpace,
      batch.camera,
      batch.bounds,
    );
    const stride = 13 * Float32Array.BYTES_PER_ELEMENT;
    this.gl.enableVertexAttribArray(this.textBatchRectLocation);
    this.gl.vertexAttribPointer(this.textBatchRectLocation, 4, this.gl.FLOAT, false, stride, 0);
    this.gl.vertexAttribDivisor(this.textBatchRectLocation, 1);
    this.gl.enableVertexAttribArray(this.textBatchUvLocation);
    this.gl.vertexAttribPointer(this.textBatchUvLocation, 4, this.gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.textBatchUvLocation, 1);
    this.gl.enableVertexAttribArray(this.textBatchColorLocation);
    this.gl.vertexAttribPointer(this.textBatchColorLocation, 4, this.gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.textBatchColorLocation, 1);
    this.gl.enableVertexAttribArray(this.textBatchSdfLocation);
    this.gl.vertexAttribPointer(this.textBatchSdfLocation, 1, this.gl.FLOAT, false, stride, 12 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.vertexAttribDivisor(this.textBatchSdfLocation, 1);
    this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, 6, cached.count);
    this.recordDrawCall('text');
    this.frameStats.textInstances += cached.count;
    this.gl.bindVertexArray(null);
  }

  packVectorTriangleBatchCommands(commands, coordinateSpace = 'screen') {
    const stride = 18;
    const needed = Math.max(commands?.length || 0, 0) * stride;
    if (this.vectorBatchScratch.length < needed) {
      this.vectorBatchScratch = new Float32Array(needed);
    }
    const scale = coordinateSpace === 'world' ? 1 : this.dpr;
    let count = 0;
    for (const command of commands || []) {
      const x0 = Number(command?.x0) * scale;
      const y0 = Number(command?.y0) * scale;
      const x1 = Number(command?.x1) * scale;
      const y1 = Number(command?.y1) * scale;
      const x2 = Number(command?.x2) * scale;
      const y2 = Number(command?.y2) * scale;
      const color = Array.isArray(command?.color) ? command.color : zeroColor();
      const color0 = Array.isArray(command?.color0) ? command.color0 : color;
      const color1 = Array.isArray(command?.color1) ? command.color1 : color0;
      const color2 = Array.isArray(command?.color2) ? command.color2 : color0;
      if (![x0, y0, x1, y1, x2, y2].every(Number.isFinite) || Math.max(color0[3] || 0, color1[3] || 0, color2[3] || 0) <= 0) {
        continue;
      }
      const offset = count * stride;
      this.vectorBatchScratch[offset + 0] = x0;
      this.vectorBatchScratch[offset + 1] = y0;
      this.vectorBatchScratch[offset + 2] = color0[0] || 0;
      this.vectorBatchScratch[offset + 3] = color0[1] || 0;
      this.vectorBatchScratch[offset + 4] = color0[2] || 0;
      this.vectorBatchScratch[offset + 5] = color0[3] || 0;
      this.vectorBatchScratch[offset + 6] = x1;
      this.vectorBatchScratch[offset + 7] = y1;
      this.vectorBatchScratch[offset + 8] = color1[0] || 0;
      this.vectorBatchScratch[offset + 9] = color1[1] || 0;
      this.vectorBatchScratch[offset + 10] = color1[2] || 0;
      this.vectorBatchScratch[offset + 11] = color1[3] || 0;
      this.vectorBatchScratch[offset + 12] = x2;
      this.vectorBatchScratch[offset + 13] = y2;
      this.vectorBatchScratch[offset + 14] = color2[0] || 0;
      this.vectorBatchScratch[offset + 15] = color2[1] || 0;
      this.vectorBatchScratch[offset + 16] = color2[2] || 0;
      this.vectorBatchScratch[offset + 17] = color2[3] || 0;
      count += 1;
    }
    return { count, data: this.vectorBatchScratch.subarray(0, count * stride) };
  }

  drawVectorTriangleBatch(batch) {
    const coordinateSpace = batch?.coordinateSpace === 'world' ? 'world' : 'screen';
    if (!batch?.commands?.length) {
      return;
    }
    if (!this.vectorBatchProgram || !this.vectorResolutionLocation) {
      for (const command of batch.commands) {
        this.drawFilledTriangle(command);
      }
      return;
    }
    this.gl.useProgram(this.vectorBatchProgram);
    this.gl.uniform2f(this.vectorResolutionLocation, this.pixelWidth, this.pixelHeight);
    const cacheKey = shapeBatchCacheKey(batch);
    const dataVersion = batch.dataVersion || batch.id || cacheKey;
    let cached = this.vectorBatchBufferCache.get(cacheKey);
    if (!cached || cached.dataVersion !== dataVersion || cached.coordinateSpace !== coordinateSpace) {
      const packed = this.packVectorTriangleBatchCommands(batch.commands, coordinateSpace);
      if (!packed.count) {
        return;
      }
      if (!cached) {
        cached = { buffer: this.gl.createBuffer(), dataVersion: '', count: 0, coordinateSpace: '', capacityBytes: 0 };
        this.vectorBatchBufferCache.set(cacheKey, cached);
      }
      const byteLength = packed.data.byteLength;
      const reallocated = !cached.capacityBytes || cached.capacityBytes < byteLength;
      if (!this.uploadInstanceBuffer(cached, packed.data)) {
        return;
      }
      this.recordVectorUpload(byteLength, reallocated);
      cached.dataVersion = dataVersion;
      cached.count = packed.count;
      cached.coordinateSpace = coordinateSpace;
    } else {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, cached.buffer);
    }
    const camera = batch.camera || {};
    const bounds = batch.bounds || {};
    const panX = (Number(camera.panX) || 0) * this.dpr;
    const panY = (Number(camera.panY) || 0) * this.dpr;
    const zoom = Math.max(Number(camera.zoom) || 0.001, 0.001) * this.dpr;
    this.gl.uniform4f(
      this.vectorCameraLocation,
      Number(bounds.x) || 0,
      Number(bounds.y) || 0,
      panX,
      panY,
    );
    this.gl.uniform1f(this.vectorWorldScaleLocation, zoom);
    this.gl.uniform1f(this.vectorCoordinateSpaceLocation, coordinateSpace === 'world' ? 1 : 0);
    const stride = 6 * Float32Array.BYTES_PER_ELEMENT;
    this.gl.enableVertexAttribArray(this.vectorPositionLocation);
    this.gl.vertexAttribPointer(this.vectorPositionLocation, 2, this.gl.FLOAT, false, stride, 0);
    this.gl.enableVertexAttribArray(this.vectorColorLocation);
    this.gl.vertexAttribPointer(this.vectorColorLocation, 4, this.gl.FLOAT, false, stride, 2 * Float32Array.BYTES_PER_ELEMENT);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, cached.count * 3);
    this.recordDrawCall('shape');
    this.frameStats.vectorBatches += 1;
    this.frameStats.vectorInstances += cached.count;
  }

  drawFilledRect(command) {
    const x = command.x * this.dpr;
    const y = command.y * this.dpr;
    const w = command.w * this.dpr;
    const h = command.h * this.dpr;
    if (w <= 0 || h <= 0) {
      return;
    }
    this.prepareSolidProgram();
    const vertices = new Float32Array([
      x, y,
      x + w, y,
      x, y + h,
      x, y + h,
      x + w, y,
      x + w, y + h,
    ]);
    this.measureBufferUpload(
      () => this.gl.bufferData(this.gl.ARRAY_BUFFER, vertices, this.gl.DYNAMIC_DRAW),
      vertices.byteLength,
      true,
    );
    this.gl.uniform4fv(this.colorLocation, command.color);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6);
    this.recordDrawCall('shape');
    this.frameStats.solidInstances += 1;
  }

  drawFilledTriangle(command) {
    const x0 = command.x0 * this.dpr;
    const y0 = command.y0 * this.dpr;
    const x1 = command.x1 * this.dpr;
    const y1 = command.y1 * this.dpr;
    const x2 = command.x2 * this.dpr;
    const y2 = command.y2 * this.dpr;
    if (![x0, y0, x1, y1, x2, y2].every(Number.isFinite)) {
      return;
    }
    this.prepareSolidProgram();
    const vertices = new Float32Array([x0, y0, x1, y1, x2, y2]);
    this.measureBufferUpload(
      () => this.gl.bufferData(this.gl.ARRAY_BUFFER, vertices, this.gl.DYNAMIC_DRAW),
      vertices.byteLength,
      true,
    );
    this.gl.uniform4fv(this.colorLocation, command.color || zeroColor());
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
    this.recordDrawCall('fallback');
  }

  drawStrokedRect(command) {
    const x = command.x * this.dpr;
    const y = command.y * this.dpr;
    const w = command.w * this.dpr;
    const h = command.h * this.dpr;
    this.prepareSolidProgram();
    const vertices = new Float32Array([
      x, y,
      x + w, y,
      x + w, y,
      x + w, y + h,
      x + w, y + h,
      x, y + h,
      x, y + h,
      x, y,
    ]);
    this.gl.lineWidth(Math.max(1, Math.round((command.lineWidth || 1) * this.dpr)));
    this.measureBufferUpload(
      () => this.gl.bufferData(this.gl.ARRAY_BUFFER, vertices, this.gl.DYNAMIC_DRAW),
      vertices.byteLength,
      true,
    );
    this.gl.uniform4fv(this.colorLocation, command.color);
    this.gl.drawArrays(this.gl.LINES, 0, 8);
    this.recordDrawCall('shape');
    this.frameStats.strokeInstances += 1;
  }

  drawRoundedRect(command) {
    const x = command.x * this.dpr;
    const y = command.y * this.dpr;
    const w = command.w * this.dpr;
    const h = command.h * this.dpr;
    const shapeKind = command.shapeKind === 'ellipse' ? 'ellipse' : 'rect';
    if (w <= 0 || h <= 0) {
      return;
    }
    if (!this.prepareRoundedProgram()) {
      if (shapeKind === 'ellipse') {
        return;
      }
      if (command.kind === 'fillRoundRect' && !(command.cornerRadius > 0)) {
        this.drawFilledRect(command);
      } else if (command.kind === 'strokeRoundRect' && !(command.cornerRadius > 0)) {
        this.drawStrokedRect(command);
      }
      return;
    }
    const cornerRadius = Math.min(
      Math.max(Number(command.cornerRadius) || 0, 0) * this.dpr,
      Math.min(w, h) * 0.5,
    );
    const strokeWidth = command.kind === 'strokeRoundRect'
      ? Math.min(Math.max(Number(command.lineWidth) || 0, 0) * this.dpr, Math.min(w, h) * 0.5)
      : 0;
    this.gl.uniform4f(this.roundedRectLocation, x, y, w, h);
    this.gl.uniform1f(this.roundedRadiusLocation, cornerRadius);
    this.gl.uniform1f(this.roundedShapeKindLocation, shapeKind === 'ellipse' ? 1 : 0);
    this.gl.uniform1f(this.roundedStrokeWidthLocation, strokeWidth);
    this.gl.uniform4fv(this.roundedColorLocation, command.color);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6);
    this.recordDrawCall('shape');
    if (command.kind === 'strokeRoundRect') {
      this.frameStats.strokeInstances += 1;
    } else {
      this.frameStats.solidInstances += 1;
    }
  }

  drawImageRect(command) {
    const x = command.x * this.dpr;
    const y = command.y * this.dpr;
    const w = command.w * this.dpr;
    const h = command.h * this.dpr;
    const shapeKind = command.shapeKind === 'ellipse' ? 'ellipse' : 'rect';
    if (w <= 0 || h <= 0 || (!command.imageUrl && !command.imageSource)) {
      return;
    }
    if (!this.prepareTextureProgram()) {
      return;
    }
    const entry = this.textureEntryForCommand(command);
    if (!entry || entry.status !== 'ready') {
      return;
    }
    const cornerRadius = Math.min(
      Math.max(Number(command.cornerRadius) || 0, 0) * this.dpr,
      Math.min(w, h) * 0.5,
    );
    const uvMin = Array.isArray(command.uvMin) ? command.uvMin : [0, 0];
    const uvMax = Array.isArray(command.uvMax) ? command.uvMax : [1, 1];
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, entry.texture);
    this.frameStats.textureBinds += 1;
    this.gl.uniform4f(this.textureRectLocation, x, y, w, h);
    this.gl.uniform4f(this.textureUvRectLocation, uvMin[0], uvMin[1], uvMax[0], uvMax[1]);
    this.gl.uniform1f(this.textureRadiusLocation, cornerRadius);
    this.gl.uniform1f(this.textureShapeKindLocation, shapeKind === 'ellipse' ? 1 : 0);
    this.gl.uniform1f(this.textureOpacityLocation, clamp(Number(command.imageOpacity) || 0, 0, 1));
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6);
    this.recordDrawCall('image');
    this.frameStats.imageInstances += 1;
  }

  drawTextGlyph(command) {
    const x = command.x * this.dpr;
    const y = command.y * this.dpr;
    const w = command.w * this.dpr;
    const h = command.h * this.dpr;
    if (w <= 0 || h <= 0 || !Array.isArray(command.color) || !command.imageSource) {
      return;
    }
    if (!this.prepareTextProgram()) {
      return;
    }
    const entry = this.textureEntryForCommand(command);
    if (!entry || entry.status !== 'ready') {
      return;
    }
    const uvMin = Array.isArray(command.uvMin) ? command.uvMin : [0, 0];
    const uvMax = Array.isArray(command.uvMax) ? command.uvMax : [1, 1];
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, entry.texture);
    this.frameStats.textureBinds += 1;
    this.gl.uniform4f(this.textRectLocation, x, y, w, h);
    this.gl.uniform4f(this.textUvRectLocation, uvMin[0], uvMin[1], uvMax[0], uvMax[1]);
    this.gl.uniform4fv(this.textColorLocation, command.color);
    this.gl.uniform2f(
      this.textTextureSizeLocation,
      Math.max(Number(entry.width) || 0, 1),
      Math.max(Number(entry.height) || 0, 1),
    );
    this.gl.uniform1f(
      this.textSdfRangeLocation,
      Math.max((Number(command.sdfRange) || 0) * this.dpr, 0.001),
    );
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6);
    this.recordDrawCall('text');
    this.frameStats.textInstances += 1;
  }

  drawLinearGradientRect(command) {
    const x = command.x * this.dpr;
    const y = command.y * this.dpr;
    const w = command.w * this.dpr;
    const h = command.h * this.dpr;
    const shapeKind = command.shapeKind === 'ellipse' ? 'ellipse' : 'rect';
    if (w <= 0 || h <= 0 || !command.gradient) {
      return;
    }
    if (!this.prepareGradientProgram()) {
      return;
    }
    const cornerRadius = Math.min(
      Math.max(Number(command.cornerRadius) || 0, 0) * this.dpr,
      Math.min(w, h) * 0.5,
    );
    const start = Array.isArray(command.gradient.from) ? command.gradient.from : [0, 0.5];
    const end = Array.isArray(command.gradient.to) ? command.gradient.to : [1, 0.5];
    const stops = Array.isArray(command.gradient.stops) ? command.gradient.stops : [0, 1];
    this.gl.uniform4f(this.gradientRectLocation, x, y, w, h);
    this.gl.uniform2f(this.gradientStartLocation, start[0], start[1]);
    this.gl.uniform2f(this.gradientEndLocation, end[0], end[1]);
    this.gl.uniform4fv(this.gradientColor0Location, command.gradient.color0 || zeroColor());
    this.gl.uniform4fv(this.gradientColor1Location, command.gradient.color1 || zeroColor());
    this.gl.uniform2f(this.gradientStopsLocation, stops[0], stops[1]);
    const stopCount = Math.max(2, Math.min(Number(command.gradient.stopCount) || 2, 8));
    this.gl.uniform1i(this.gradientStopCountLocation, stopCount);
    if (stopCount > 2 && command.gradient.stopColors && command.gradient.stopOffsets) {
      this.gl.uniform4fv(this.gradientStopColorsLocation, command.gradient.stopColors);
      this.gl.uniform1fv(this.gradientStopOffsetsLocation, command.gradient.stopOffsets);
    }
    this.gl.uniform1f(this.gradientKindLocation, Math.max(Math.min(Math.round(Number(command.gradient.kind) || 0), 3), 0));
    this.gl.uniform1f(this.gradientScaleYLocation, Math.max(Number(command.gradient.scaleY ?? command.gradient.scale_y) || 1, 0.0001));
    this.gl.uniform1f(this.gradientAngleLocation, ((((Number(command.gradient.angle) || 0) % 360) + 540) % 360) - 180);
    const gradientTransform = Array.isArray(command.gradient.transform) && command.gradient.transform.length === 6
      ? command.gradient.transform
      : null;
    this.gl.uniform3f(
      this.gradientTransform0Location,
      gradientTransform?.[0] || 0,
      gradientTransform?.[1] || 0,
      gradientTransform?.[2] || 0,
    );
    this.gl.uniform3f(
      this.gradientTransform1Location,
      gradientTransform?.[3] || 0,
      gradientTransform?.[4] || 0,
      gradientTransform?.[5] || 0,
    );
    this.gl.uniform1f(this.gradientHasTransformLocation, gradientTransform ? 1 : 0);
    this.gl.uniform1f(this.gradientRadiusLocation, cornerRadius);
    this.gl.uniform1f(this.gradientShapeKindLocation, shapeKind === 'ellipse' ? 1 : 0);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6);
    this.recordDrawCall('gradient');
    this.frameStats.gradientInstances += 1;
  }

  drawLine(command) {
    this.prepareSolidProgram();
    const vertices = new Float32Array([
      command.x1 * this.dpr, command.y1 * this.dpr,
      command.x2 * this.dpr, command.y2 * this.dpr,
    ]);
    this.gl.lineWidth(Math.max(1, Math.round((command.lineWidth || 1) * this.dpr)));
    this.measureBufferUpload(
      () => this.gl.bufferData(this.gl.ARRAY_BUFFER, vertices, this.gl.DYNAMIC_DRAW),
      vertices.byteLength,
      true,
    );
    this.gl.uniform4fv(this.colorLocation, command.color);
    this.gl.drawArrays(this.gl.LINES, 0, 2);
    this.recordDrawCall('overlay');
  }

  destroy() {
    this.destroyed = true;
    this.resourceGeneration += 1;
    this.canvasEl?.removeEventListener?.('webglcontextlost', this.handleContextLost);
    this.canvasEl?.removeEventListener?.('webglcontextrestored', this.handleContextRestored);
    this.onInvalidate = null;
    this.onContextStateChange = null;
    if (!this.gl) {
      return;
    }
    if (this.buffer) {
      this.gl.deleteBuffer(this.buffer);
    }
    if (this.roundedBuffer) {
      this.gl.deleteBuffer(this.roundedBuffer);
    }
    if (this.shapeBatchUnitBuffer) {
      this.gl.deleteBuffer(this.shapeBatchUnitBuffer);
    }
    if (this.shapeBatchInstanceBuffer) {
      this.gl.deleteBuffer(this.shapeBatchInstanceBuffer);
    }
    if (this.imageBatchInstanceBuffer) {
      this.gl.deleteBuffer(this.imageBatchInstanceBuffer);
    }
    if (this.textBatchInstanceBuffer) {
      this.gl.deleteBuffer(this.textBatchInstanceBuffer);
    }
    if (this.gradientBatchInstanceBuffer) {
      this.gl.deleteBuffer(this.gradientBatchInstanceBuffer);
    }
    if (this.dropShadowBatchInstanceBuffer) {
      this.gl.deleteBuffer(this.dropShadowBatchInstanceBuffer);
    }
    if (this.innerShadowBatchInstanceBuffer) {
      this.gl.deleteBuffer(this.innerShadowBatchInstanceBuffer);
    }
    for (const entry of this.shapeBatchBufferCache.values()) {
      if (entry?.buffer) {
        this.gl.deleteBuffer(entry.buffer);
      }
    }
    for (const entry of this.imageBatchBufferCache.values()) {
      if (entry?.buffer) {
        this.gl.deleteBuffer(entry.buffer);
      }
    }
    for (const entry of this.textBatchBufferCache.values()) {
      if (entry?.buffer) {
        this.gl.deleteBuffer(entry.buffer);
      }
    }
    for (const entry of this.gradientBatchBufferCache.values()) {
      if (entry?.buffer) {
        this.gl.deleteBuffer(entry.buffer);
      }
    }
    for (const entry of this.dropShadowBatchBufferCache.values()) {
      if (entry?.buffer) {
        this.gl.deleteBuffer(entry.buffer);
      }
    }
    for (const entry of this.innerShadowBatchBufferCache.values()) {
      if (entry?.buffer) {
        this.gl.deleteBuffer(entry.buffer);
      }
    }
    for (const entry of this.vectorBatchBufferCache.values()) {
      if (entry?.buffer) {
        this.gl.deleteBuffer(entry.buffer);
      }
    }
    for (const entry of this.lineBatchBufferCache.values()) {
      if (entry?.buffer) {
        this.gl.deleteBuffer(entry.buffer);
      }
    }
    if (this.shapeBatchVao) {
      this.gl.deleteVertexArray(this.shapeBatchVao);
    }
    if (this.imageBatchVao) {
      this.gl.deleteVertexArray(this.imageBatchVao);
    }
    if (this.textBatchVao) {
      this.gl.deleteVertexArray(this.textBatchVao);
    }
    if (this.gradientBatchVao) {
      this.gl.deleteVertexArray(this.gradientBatchVao);
    }
    if (this.dropShadowBatchVao) {
      this.gl.deleteVertexArray(this.dropShadowBatchVao);
    }
    if (this.innerShadowBatchVao) {
      this.gl.deleteVertexArray(this.innerShadowBatchVao);
    }
    if (this.program) {
      this.gl.deleteProgram(this.program);
    }
    if (this.roundedProgram) {
      this.gl.deleteProgram(this.roundedProgram);
    }
    if (this.shapeBatchProgram) {
      this.gl.deleteProgram(this.shapeBatchProgram);
    }
    if (this.vectorBatchProgram) {
      this.gl.deleteProgram(this.vectorBatchProgram);
    }
    if (this.imageBatchProgram) {
      this.gl.deleteProgram(this.imageBatchProgram);
    }
    if (this.textureProgram) {
      this.gl.deleteProgram(this.textureProgram);
    }
    if (this.textProgram) {
      this.gl.deleteProgram(this.textProgram);
    }
    if (this.textBatchProgram) {
      this.gl.deleteProgram(this.textBatchProgram);
    }
    if (this.gradientProgram) {
      this.gl.deleteProgram(this.gradientProgram);
    }
    if (this.gradientBatchProgram) {
      this.gl.deleteProgram(this.gradientBatchProgram);
    }
    if (this.dropShadowBatchProgram) {
      this.gl.deleteProgram(this.dropShadowBatchProgram);
    }
    if (this.innerShadowBatchProgram) {
      this.gl.deleteProgram(this.innerShadowBatchProgram);
    }
    if (this.gradientTableTexture) {
      this.gl.deleteTexture(this.gradientTableTexture);
    }
    if (this.backdropTexture) {
      this.gl.deleteTexture(this.backdropTexture);
    }
    for (const entry of this.textureCache.values()) {
      if (entry?.texture) {
        this.gl.deleteTexture(entry.texture);
      }
    }
    this.buffer = null;
    this.roundedBuffer = null;
    this.shapeBatchUnitBuffer = null;
    this.shapeBatchInstanceBuffer = null;
    this.shapeBatchVao = null;
    this.imageBatchInstanceBuffer = null;
    this.imageBatchVao = null;
    this.textBatchInstanceBuffer = null;
    this.textBatchVao = null;
    this.gradientBatchInstanceBuffer = null;
    this.gradientBatchVao = null;
    this.dropShadowBatchInstanceBuffer = null;
    this.dropShadowBatchVao = null;
    this.innerShadowBatchInstanceBuffer = null;
    this.innerShadowBatchVao = null;
    this.gradientTableTexture = null;
    this.backdropTexture = null;
    this.backdropTextureWidth = 0;
    this.backdropTextureHeight = 0;
    this.program = null;
    this.roundedProgram = null;
    this.shapeBatchProgram = null;
    this.vectorBatchProgram = null;
    this.imageBatchProgram = null;
    this.textureProgram = null;
    this.textProgram = null;
    this.textBatchProgram = null;
    this.gradientProgram = null;
    this.gradientBatchProgram = null;
    this.dropShadowBatchProgram = null;
    this.innerShadowBatchProgram = null;
    this.shapeBatchBufferCache.clear();
    this.imageBatchBufferCache.clear();
    this.textBatchBufferCache.clear();
    this.gradientBatchBufferCache.clear();
    this.dropShadowBatchBufferCache.clear();
    this.innerShadowBatchBufferCache.clear();
    this.vectorBatchBufferCache.clear();
    this.lineBatchBufferCache.clear();
    this.gradientTableIndexBySignature.clear();
    this.textureCache.clear();
    this.gl = null;
  }
}

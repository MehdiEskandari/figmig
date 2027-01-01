import { copyCommandCacheFields, directCommandSignature, hasVisibleGradientStops, normalizeCommandBlendMode, normalizeCommandClipRect, normalizeGradientPoint, normalizeGradientStopColors, normalizeGradientStopCountValue, normalizeGradientStopOffsets, normalizeGradientStopRange, normalizeGradientTransform, normalizeUvPair } from './batches.js';
import { clamp, normalizeInteractionRect, normalizeRect } from './geometry.js';
import { appendPaintedRectCommands, appendVectorTriangleCommand } from './renderer.js';
import { SELECTION_STROKE_COLOR } from './constants.js';

function zeroColor() {
  return [0, 0, 0, 0];
}

function normalizeColor(value) {
  if (!Array.isArray(value) || value.length !== 4) {
    return null;
  }
  const color = value.map((channel) => Number(channel));
  if (!color.every(Number.isFinite)) {
    return null;
  }
  return color.map((channel) => clamp(channel, 0, 1));
}

export function normalizePaintedRect(rect) {
  const normalizedRect = normalizeRect(rect);
  const shapeKind = rect?.shapeKind === 'ellipse' ? 'ellipse' : 'rect';
  const fillKind = rect?.fillKind === 'image'
    ? 'image'
    : rect?.fillKind === 'linearGradient'
      ? 'linearGradient'
      : rect?.fillKind === 'dropShadow'
        ? 'dropShadow'
        : rect?.fillKind === 'backgroundBlur'
          ? 'backgroundBlur'
          : rect?.fillKind === 'innerShadow'
            ? 'innerShadow'
            : 'solid';
  const fillColor = normalizeColor(rect?.fillColor) || zeroColor();
  const strokeColor = normalizeColor(rect?.strokeColor) || zeroColor();
  const strokeWidth = Math.max(Number(rect?.strokeWidth) || 0, 0);
  const strokeAlignRaw = String(rect?.strokeAlign || '').trim().toUpperCase();
  const strokeAlign = (strokeAlignRaw === 'INSIDE' || strokeAlignRaw === 'OUTSIDE')
    ? strokeAlignRaw
    : '';
  const cornerRadius = Math.max(Number(rect?.cornerRadius) || 0, 0);
  const imageId = Math.max(Math.round(Number(rect?.imageId) || 0), 0);
  const imageOpacity = clamp(
    typeof rect?.imageOpacity === 'number' ? rect.imageOpacity : (fillKind === 'image' ? 1 : 0),
    0,
    1,
  );
  const uvMin = normalizeUvPair(rect?.uvMin, [0, 0]);
  const uvMax = normalizeUvPair(rect?.uvMax, [1, 1]);
  const gradientId = Math.max(Math.round(Number(rect?.gradientId) || 0), 0);
  const gradientFrom = normalizeGradientPoint(rect?.gradientFrom, [0, 0.5]);
  const gradientTo = normalizeGradientPoint(rect?.gradientTo, [1, 0.5]);
  const gradientColor0 = normalizeColor(rect?.gradientColor0) || zeroColor();
  const gradientColor1 = normalizeColor(rect?.gradientColor1) || zeroColor();
  const gradientStops = normalizeGradientStopRange(rect?.gradientStops);
  // Rust's snapshot contract uses Vec<f32> for both fields. `serde(default)`
  // covers an omitted property, but an explicit JSON null is a type error and
  // used to strand image-only partial overlays on the mock bridge.
  const gradientStopColors = normalizeGradientStopColors(rect?.gradientStopColors) || [];
  const gradientStopOffsets = normalizeGradientStopOffsets(rect?.gradientStopOffsets) || [];
  const gradientStopCount = normalizeGradientStopCountValue(rect?.gradientStopCount, gradientStopColors, gradientStopOffsets);
  const gradientKind = Math.max(Math.min(Math.round(Number(rect?.gradientKind) || 0), 3), 0);
  const gradientScaleY = Math.max(Number(rect?.gradientScaleY ?? rect?.gradient_scale_y) || 1, 0.0001);
  const gradientAngle = ((((Number(rect?.gradientAngle ?? rect?.gradient_angle) || 0) % 360) + 540) % 360) - 180;
  const gradientTransform = normalizeGradientTransform(rect?.gradientTransform ?? rect?.gradient_transform);
  const rotationValue = Number(rect?.rotation) || 0;
  const rotation = Number.isFinite(rotationValue)
    ? ((((rotationValue % 360) + 540) % 360) - 180)
    : 0;
  const blendMode = normalizeCommandBlendMode(rect?.blendMode);
  const clipRect = normalizeCommandClipRect(rect?.clipRect);
  const shadowInner = (Array.isArray(rect?.shadowInner) && rect.shadowInner.length === 4) ? rect.shadowInner : [0, 0, 0, 0];
  const shadowSigma = Math.max(Number(rect?.shadowSigma) || 0, 0);
  const shadowCorner = Math.max(Number(rect?.shadowCorner) || 0, 0);
  const shadowColor = normalizeColor(rect?.shadowColor) || zeroColor();
  const hasFill = fillKind === 'image'
    ? imageId > 0 && imageOpacity > 0
    : fillKind === 'linearGradient'
      ? gradientId > 0 && hasVisibleGradientStops(gradientStopColors, gradientColor0, gradientColor1)
      : fillKind === 'dropShadow'
        ? shadowColor[3] > 0
        : fillKind === 'backgroundBlur'
          ? shadowSigma > 0
          : fillKind === 'innerShadow'
            ? shadowColor[3] > 0
            : fillColor[3] > 0;
  if (
    !normalizedRect ||
    (!hasFill && (strokeColor[3] <= 0 || strokeWidth <= 0))
  ) {
    return null;
  }
  return {
    ...normalizedRect,
    canvasLayer: typeof rect?.canvasLayer === 'string' ? rect.canvasLayer : '',
    screenSpace: rect?.screenSpace === true,
    drawOrder: Number.isFinite(rect?.drawOrder) ? Number(rect.drawOrder) : 0,
    sourceNodeId: typeof rect?.sourceNodeId === 'string' ? rect.sourceNodeId : '',
    sourceVersion: typeof rect?.sourceVersion === 'string' ? rect.sourceVersion : '',
    cacheVersion: typeof rect?.cacheVersion === 'string' ? rect.cacheVersion : '',
    approximation: typeof rect?.approximation === 'string' ? rect.approximation : '',
    approximationReason: typeof rect?.approximationReason === 'string' ? rect.approximationReason : '',
    blendMode,
    clipRect,
    shapeKind,
    fillKind,
    fillColor,
    imageId,
    imageUrl: typeof rect?.imageUrl === 'string' ? rect.imageUrl : '',
    imageSource: rect?.imageSource || null,
    imageSourceKey: typeof rect?.imageSourceKey === 'string' ? rect.imageSourceKey : '',
    imageOpacity,
    uvMin,
    uvMax,
    gradientId,
    gradientFrom,
    gradientTo,
    gradientColor0,
    gradientColor1,
    gradientStops,
    gradientStopCount,
    gradientStopColors,
    gradientStopOffsets,
    gradientKind,
    gradientScaleY,
    gradientAngle,
    gradientTransform,
    shadowInner,
    shadowSigma,
    shadowCorner,
    shadowColor,
    strokeColor,
    strokeWidth,
    strokeAlign,
    cornerRadius: Math.min(cornerRadius, Math.min(normalizedRect.w, normalizedRect.h) * 0.5),
    rotation,
  };
}

export function normalizeInteractionNode(entry, index = 0) {
  const rect = normalizeInteractionRect(entry?.rect || entry?.worldRect || entry?.bounds);
  const sourceId = typeof entry?.sourceId === 'string' ? entry.sourceId : '';
  if (!rect || !sourceId) {
    return null;
  }
  return {
    sourceId,
    rect,
    sortOrder: Number.isFinite(entry?.sortOrder) ? Math.round(entry.sortOrder) : index,
  };
}

export function normalizeInteractionNodeList(entries) {
  return Array.isArray(entries)
    ? entries.map((entry, index) => normalizeInteractionNode(entry, index)).filter(Boolean)
    : [];
}

export function normalizeTextQuad(entry, index = 0) {
  const rect = normalizeInteractionRect(entry);
  const textureId = Math.max(Math.round(Number(entry?.textureId) || 0), 0);
  if (!rect || textureId <= 0) {
    return null;
  }
  return {
    ...rect,
    canvasLayer: typeof entry?.canvasLayer === 'string' ? entry.canvasLayer : '',
    drawOrder: Number.isFinite(entry?.drawOrder) ? Number(entry.drawOrder) : index,
    sourceNodeId: typeof entry?.sourceNodeId === 'string' ? entry.sourceNodeId : '',
    sourceVersion: typeof entry?.sourceVersion === 'string' ? entry.sourceVersion : '',
    cacheVersion: typeof entry?.cacheVersion === 'string' ? entry.cacheVersion : '',
    blendMode: normalizeCommandBlendMode(entry?.blendMode),
    clipRect: normalizeCommandClipRect(entry?.clipRect),
    textureId,
    opacity: clamp(
      typeof entry?.opacity === 'number' ? entry.opacity : 1,
      0,
      1,
    ),
    uvMin: normalizeUvPair(entry?.uvMin, [0, 0]),
    uvMax: normalizeUvPair(entry?.uvMax, [1, 1]),
  };
}

export function normalizeTextGlyph(entry, index = 0) {
  const rect = normalizeInteractionRect(entry);
  const textureId = Math.max(Math.round(Number(entry?.textureId) || 0), 0);
  const color = normalizeColor(entry?.color) || zeroColor();
  if (!rect || textureId <= 0 || color[3] <= 0) {
    return null;
  }
  return {
    ...rect,
    canvasLayer: typeof entry?.canvasLayer === 'string' ? entry.canvasLayer : '',
    drawOrder: Number.isFinite(entry?.drawOrder) ? Number(entry.drawOrder) : index,
    sourceNodeId: typeof entry?.sourceNodeId === 'string' ? entry.sourceNodeId : '',
    sourceVersion: typeof entry?.sourceVersion === 'string' ? entry.sourceVersion : '',
    cacheVersion: typeof entry?.cacheVersion === 'string' ? entry.cacheVersion : '',
    blendMode: normalizeCommandBlendMode(entry?.blendMode),
    clipRect: normalizeCommandClipRect(entry?.clipRect),
    textureId,
    color,
    uvMin: normalizeUvPair(entry?.uvMin, [0, 0]),
    uvMax: normalizeUvPair(entry?.uvMax, [1, 1]),
    sdfRange: Math.max(Number(entry?.sdfRange) || 0, 0.001),
  };
}

export function normalizeVectorTriangle(entry, index = 0) {
  if (!entry) {
    return null;
  }
  const fillColor = normalizeColor(entry.fillColor) || zeroColor();
  const fillColor0 = normalizeColor(entry.fillColor0) || fillColor;
  const fillColor1 = normalizeColor(entry.fillColor1) || fillColor0;
  const fillColor2 = normalizeColor(entry.fillColor2) || fillColor0;
  if (Math.max(fillColor[3], fillColor0[3], fillColor1[3], fillColor2[3]) <= 0) {
    return null;
  }
  const points = ['x0', 'y0', 'x1', 'y1', 'x2', 'y2']
    .map((key) => Number(entry[key]));
  if (!points.every(Number.isFinite)) {
    return null;
  }
  return {
    x0: points[0],
    y0: points[1],
    x1: points[2],
    y1: points[3],
    x2: points[4],
    y2: points[5],
    canvasLayer: typeof entry?.canvasLayer === 'string' ? entry.canvasLayer : '',
    drawOrder: Number.isFinite(entry?.drawOrder) ? Number(entry.drawOrder) : index,
    sourceNodeId: typeof entry?.sourceNodeId === 'string' ? entry.sourceNodeId : '',
    sourceVersion: typeof entry?.sourceVersion === 'string' ? entry.sourceVersion : '',
    cacheVersion: typeof entry?.cacheVersion === 'string' ? entry.cacheVersion : '',
    blendMode: normalizeCommandBlendMode(entry?.blendMode),
    clipRect: normalizeCommandClipRect(entry?.clipRect),
    fillColor,
    fillColor0,
    fillColor1,
    fillColor2,
  };
}

export function normalizeDirectCommand(command) {
  if (!command) {
    return null;
  }
  if (command.kind === 'fillTriangle') {
    const color = Array.isArray(command.color)
      ? command.color
      : (Array.isArray(command.fillColor) ? command.fillColor : null);
    if (
      color &&
      color[3] > 0 &&
      Number.isFinite(command.x0) &&
      Number.isFinite(command.y0) &&
      Number.isFinite(command.x1) &&
      Number.isFinite(command.y1) &&
      Number.isFinite(command.x2) &&
      Number.isFinite(command.y2)
    ) {
      return {
        ...command,
        color,
        color0: Array.isArray(command.color0) ? command.color0 : color,
        color1: Array.isArray(command.color1) ? command.color1 : (Array.isArray(command.color0) ? command.color0 : color),
        color2: Array.isArray(command.color2) ? command.color2 : (Array.isArray(command.color0) ? command.color0 : color),
      };
    }
    const triangle = normalizeVectorTriangle({
      x0: command.x0,
      y0: command.y0,
      x1: command.x1,
      y1: command.y1,
      x2: command.x2,
      y2: command.y2,
      fillColor: command.color || command.fillColor,
      fillColor0: command.color0 || command.fillColor0 || command.color || command.fillColor,
      fillColor1: command.color1 || command.fillColor1 || command.color || command.fillColor,
      fillColor2: command.color2 || command.fillColor2 || command.color || command.fillColor,
      drawOrder: command.drawOrder,
      sourceNodeId: command.sourceNodeId,
      sourceVersion: command.sourceVersion,
      cacheVersion: command.cacheVersion,
    });
    return triangle
      ? {
          kind: 'fillTriangle',
          x0: triangle.x0,
          y0: triangle.y0,
          x1: triangle.x1,
          y1: triangle.y1,
          x2: triangle.x2,
          y2: triangle.y2,
          drawOrder: triangle.drawOrder,
          sourceNodeId: triangle.sourceNodeId,
          sourceVersion: triangle.sourceVersion,
          cacheVersion: triangle.cacheVersion,
          blendMode: triangle.blendMode,
          clipRect: triangle.clipRect,
          color: triangle.fillColor,
          color0: triangle.fillColor0,
          color1: triangle.fillColor1,
          color2: triangle.fillColor2,
        }
      : null;
  }
  if (command.kind === 'imageRect') {
    const x = Number(command.x) || 0;
    const y = Number(command.y) || 0;
    const w = Math.max(Number(command.w ?? command.width) || 0, 0);
    const h = Math.max(Number(command.h ?? command.height) || 0, 0);
    const hasSource = !!(command.imageSource || command.imageUrl || Number(command.imageId) > 0);
    const imageOpacity = clamp(Number(command.imageOpacity ?? command.opacity ?? 1), 0, 1);
    if (!(w > 0) || !(h > 0) || !hasSource || !(imageOpacity > 0)) {
      return null;
    }
    return copyCommandCacheFields({
      ...command,
      kind: 'imageRect',
      shapeKind: command.shapeKind === 'ellipse' ? 'ellipse' : 'rect',
      x,
      y,
      w,
      h,
      cornerRadius: Math.max(Number(command.cornerRadius) || 0, 0),
      imageId: Number(command.imageId) || 0,
      imageUrl: command.imageUrl || '',
      imageSource: command.imageSource || null,
      imageSourceKey: command.imageSourceKey || '',
      imageOpacity,
      uvMin: Array.isArray(command.uvMin) ? command.uvMin : [0, 0],
      uvMax: Array.isArray(command.uvMax) ? command.uvMax : [1, 1],
      rotation: Number(command.rotation) || 0,
      screenSpace: command.screenSpace === true,
    }, command);
  }
  return null;
}

export function buildSceneDrawableEntries(scene) {
  const entries = [];
  if (Array.isArray(scene?.paintedRects)) {
    scene.paintedRects.forEach((rect, index) => {
      entries.push({
        drawOrder: Number.isFinite(rect?.drawOrder) ? Number(rect.drawOrder) : index,
        tieOrder: 0,
        kind: 'paintedRect',
        value: rect,
        index,
      });
    });
  }
  if (Array.isArray(scene?.textQuads)) {
    scene.textQuads.forEach((quad, index) => {
      entries.push({
        drawOrder: Number.isFinite(quad?.drawOrder) ? Number(quad.drawOrder) : index,
        tieOrder: 1,
        kind: 'textQuad',
        value: quad,
        index,
      });
    });
  }
  if (Array.isArray(scene?.textGlyphs)) {
    scene.textGlyphs.forEach((glyph, index) => {
      entries.push({
        drawOrder: Number.isFinite(glyph?.drawOrder) ? Number(glyph.drawOrder) : index,
        tieOrder: 2,
        kind: 'textGlyph',
        value: glyph,
        index,
      });
    });
  }
  if (Array.isArray(scene?.vectorTriangles)) {
    scene.vectorTriangles.forEach((triangle, index) => {
      entries.push({
        drawOrder: Number.isFinite(triangle?.drawOrder) ? Number(triangle.drawOrder) : index,
        tieOrder: 3,
        kind: 'vectorTriangle',
        value: triangle,
        index,
      });
    });
  }
  entries.sort((left, right) => (
    (left.drawOrder - right.drawOrder)
    || (left.tieOrder - right.tieOrder)
    || (left.index - right.index)
  ));
  return entries;
}

export function appendTextQuadCommands(commands, quad) {
  if (!(quad?.textureId > 0) || !(quad?.opacity > 0)) {
    return;
  }
  commands.push(copyCommandCacheFields({
    kind: 'imageRect',
    x: quad.x,
    y: quad.y,
    w: quad.w,
    h: quad.h,
    imageId: quad.textureId,
    imageOpacity: quad.opacity,
    cornerRadius: 0,
    uvMin: Array.isArray(quad.uvMin) ? quad.uvMin : [0, 0],
    uvMax: Array.isArray(quad.uvMax) ? quad.uvMax : [1, 1],
  }, quad));
}

export function appendTextGlyphCommands(commands, glyph) {
  if (!(glyph?.textureId > 0) || !Array.isArray(glyph?.color) || !(glyph.color[3] > 0)) {
    return;
  }
  commands.push(copyCommandCacheFields({
    kind: 'textGlyph',
    x: glyph.x,
    y: glyph.y,
    w: glyph.w,
    h: glyph.h,
    color: glyph.color,
    textureId: glyph.textureId,
    uvMin: Array.isArray(glyph.uvMin) ? glyph.uvMin : [0, 0],
    uvMax: Array.isArray(glyph.uvMax) ? glyph.uvMax : [1, 1],
    sdfRange: Math.max(Number(glyph.sdfRange) || 0, 0.001),
  }, glyph));
}

export function buildSceneDirectCommands(scene) {
  const entries = buildSceneDrawableEntries(scene);
  const sceneDirectCommands = Array.isArray(scene?.directCommands) ? scene.directCommands : [];
  if (!entries.length) {
    const commands = sceneDirectCommands.map((command) => normalizeDirectCommand(command)).filter(Boolean);
    commands.directSignature = scene?.directCommandSignature || scene?.directCommandsSignature || '';
    return commands;
  }
  const commands = [];
  for (const entry of entries) {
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
  const drawableSignature = directCommandSignature(commands);
  for (const commandEntry of sceneDirectCommands) {
    const command = normalizeDirectCommand(commandEntry) || commandEntry;
    if (command?.kind) {
      commands.push(command);
    }
  }
  // A precomputed signature belongs only to scene.directCommands. Include the
  // expanded prefix too, or a stable vector suffix can hide a fill/text edit.
  const suffixSignature = scene?.directCommandSignature || scene?.directCommandsSignature || directCommandSignature(sceneDirectCommands);
  commands.directSignature = `${drawableSignature}|${suffixSignature}`;
  return commands;
}

export function bridgeSceneSnapshot(scene) {
  if (!scene) {
    return scene;
  }
  return {
    ...scene,
    paintedRects: [],
    textQuads: [],
    textGlyphs: [],
    vectorTriangles: [],
    directCommands: [],
    textAtlasPages: [],
  };
}

export function normalizeTextureSourcePage(page) {
  const imageId = Math.max(Math.round(Number(page?.imageId) || 0), 0);
  if (!(imageId > 0) || !page?.source) {
    return null;
  }
  return {
    imageId,
    canvasLayer: typeof page?.canvasLayer === 'string' ? page.canvasLayer : '',
    source: page.source,
  };
}

export function normalizeSceneSnapshot(scene) {
  if (!scene) {
    return null;
  }
  const directCommands = Array.isArray(scene.directCommands)
    ? scene.directCommands.map((command) => normalizeDirectCommand(command)).filter(Boolean)
    : [];
  const paintedRects = Array.isArray(scene.paintedRects)
    ? scene.paintedRects.map((rect) => normalizePaintedRect(rect)).filter(Boolean)
    : [];
  paintedRects.sort((left, right) => (left.drawOrder || 0) - (right.drawOrder || 0));
  const textQuads = Array.isArray(scene.textQuads)
    ? scene.textQuads.map((entry, index) => normalizeTextQuad(entry, index)).filter(Boolean)
    : [];
  textQuads.sort((left, right) => (left.drawOrder || 0) - (right.drawOrder || 0));
  const textGlyphs = Array.isArray(scene.textGlyphs)
    ? scene.textGlyphs.map((entry, index) => normalizeTextGlyph(entry, index)).filter(Boolean)
    : [];
  textGlyphs.sort((left, right) => (left.drawOrder || 0) - (right.drawOrder || 0));
  const textAtlasPages = Array.isArray(scene.textAtlasPages)
    ? scene.textAtlasPages.map(normalizeTextureSourcePage).filter(Boolean)
    : [];
  const vectorTriangles = Array.isArray(scene.vectorTriangles)
    ? scene.vectorTriangles.map((entry, index) => normalizeVectorTriangle(entry, index)).filter(Boolean)
    : [];
  vectorTriangles.sort((left, right) => (left.drawOrder || 0) - (right.drawOrder || 0));
  return {
    pageId: scene.pageId || '',
    pageName: scene.pageName || '',
    bounds: normalizeRect(scene.bounds),
    showPage: scene.showPage !== false,
    paintedRects,
    textQuads,
    textGlyphs,
    vectorTriangles,
    directCommands,
    textAtlasPages,
    interactionNodes: normalizeInteractionNodeList(scene.interactionNodes),
    frameLabelNodes: normalizeInteractionNodeList(scene.frameLabelNodes),
    selectedRect: normalizeRect(scene.selectedRect),
    hoveredRect: normalizeRect(scene.hoveredRect),
    selectedStrokeColor: normalizeColor(scene.selectedStrokeColor) || [...SELECTION_STROKE_COLOR],
    selectedCornerRadius: Math.max(Number(scene.selectedCornerRadius) || 0, 0),
    hoveredCornerRadius: Math.max(Number(scene.hoveredCornerRadius) || 0, 0),
    showSelectionHandles: scene.showSelectionHandles === true,
    selectionHandleMode: scene.selectionHandleMode === 'corners' ? 'corners' : 'all',
    showGrid: scene.showGrid !== false,
    showRulers: scene.showRulers === true,
    viewportCullRect: normalizeInteractionRect(scene.viewportCullRect),
  };
}

export function sceneResourceIds(resources, key) {
  return new Set(
    Array.isArray(resources?.[key])
      ? resources[key]
        .map((entry) => Math.max(Math.round(Number(entry?.id) || 0), 0))
        .filter((id) => id > 0)
      : [],
  );
}

export function gradientFromResource(resource) {
  const stops = Array.isArray(resource?.stops) ? resource.stops : [];
  const normalizedStops = stops
    .map((stop) => ({
      offset: clamp(Number(stop?.offset) || 0, 0, 1),
      color: normalizeColor(stop?.color) || zeroColor(),
    }))
    .sort((a, b) => a.offset - b.offset)
    .slice(0, 8);
  const first = normalizedStops[0] || {};
  const last = normalizedStops[Math.max(normalizedStops.length - 1, 0)] || {};
  const color0 = normalizeColor(first.color) || zeroColor();
  const color1 = normalizeColor(last.color) || color0;
  const offset0 = clamp(Number(first.offset) || 0, 0, 1);
  const offset1 = clamp(Number(last.offset) || 1, 0, 1);
  return {
    from: normalizeGradientPoint(resource?.start, [0, 0.5]),
    to: normalizeGradientPoint(resource?.end, [1, 0.5]),
    color0,
    color1,
    stops: offset1 < offset0 ? [offset1, offset0] : [offset0, offset1],
    stopCount: Math.max(2, Math.min(normalizedStops.length || 2, 8)),
    stopColors: normalizedStops.length > 2
      ? normalizedStops.flatMap((stop) => stop.color)
      : null,
    stopOffsets: normalizedStops.length > 2
      ? normalizedStops.map((stop) => stop.offset)
      : null,
    kind: Math.max(Math.min(Math.round(Number(resource?.kind) || 0), 3), 0),
    scaleY: Math.max(Number(resource?.scaleY ?? resource?.scale_y) || 1, 0.0001),
    angle: ((((Number(resource?.angle) || 0) % 360) + 540) % 360) - 180,
    transform: normalizeGradientTransform(resource?.transform),
  };
}

export function collectSceneResourcesFromScene(scene) {
  const images = new Map();
  const imageSources = new Map();
  const textures = new Map();
  const gradients = new Map();
  const validImageIds = new Set();
  const validTextureIds = new Set();
  const validGradientIds = new Set();

  for (const rect of Array.isArray(scene?.paintedRects) ? scene.paintedRects : []) {
    if (rect?.fillKind === 'image' && rect.imageId > 0) {
      validImageIds.add(rect.imageId);
      if (rect.imageUrl) {
        images.set(rect.imageId, rect.imageUrl);
      }
      if (rect.imageSource) {
        imageSources.set(rect.imageId, {
          key: rect.imageSourceKey || `painted-source:${rect.imageId}`,
          source: rect.imageSource,
        });
      }
    } else if (rect?.fillKind === 'linearGradient' && rect.gradientId > 0) {
      validGradientIds.add(rect.gradientId);
      if (!gradients.has(rect.gradientId)) {
        gradients.set(rect.gradientId, {
          from: Array.isArray(rect.gradientFrom) ? rect.gradientFrom : [0, 0.5],
          to: Array.isArray(rect.gradientTo) ? rect.gradientTo : [1, 0.5],
          color0: Array.isArray(rect.gradientColor0) ? rect.gradientColor0 : zeroColor(),
          color1: Array.isArray(rect.gradientColor1) ? rect.gradientColor1 : zeroColor(),
          stops: Array.isArray(rect.gradientStops) ? rect.gradientStops : [0, 1],
          stopCount: Math.max(2, Math.min(Math.round(Number(rect.gradientStopCount) || 2), 8)),
          stopColors: normalizeGradientStopColors(rect.gradientStopColors),
          stopOffsets: normalizeGradientStopOffsets(rect.gradientStopOffsets),
          kind: Math.max(Math.min(Math.round(Number(rect.gradientKind) || 0), 3), 0),
          scaleY: Math.max(Number(rect.gradientScaleY ?? rect.gradient_scale_y) || 1, 0.0001),
          angle: ((((Number(rect.gradientAngle ?? rect.gradient_angle) || 0) % 360) + 540) % 360) - 180,
          transform: normalizeGradientTransform(rect.gradientTransform ?? rect.gradient_transform),
        });
      }
    }
  }

  for (const page of Array.isArray(scene?.textAtlasPages) ? scene.textAtlasPages : []) {
    if (page?.imageId > 0 && page?.source) {
      validTextureIds.add(page.imageId);
      textures.set(page.imageId, {
        key: `atlas-source:${page.imageId}`,
        source: page.source,
      });
    }
  }

  return { images, imageSources, textures, gradients, validImageIds, validTextureIds, validGradientIds };
}

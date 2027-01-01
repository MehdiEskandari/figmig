import { RENDER_PROFILE_QUERY, RENDER_PROFILE_STORAGE_KEY } from './constants.js';
import { clamp, roundMetric } from './geometry.js';

export function zeroColor() {
  return [0, 0, 0, 0];
}

export function normalizeColor(value) {
  if (!Array.isArray(value) || value.length !== 4) {
    return null;
  }
  const color = value.map((channel) => Number(channel));
  if (!color.every(Number.isFinite)) {
    return null;
  }
  return color.map((channel) => clamp(channel, 0, 1));
}

export function createFrameStats() {
  return {
    drawCalls: 0,
    totalDrawCalls: 0,
    shapeDrawCalls: 0,
    imageDrawCalls: 0,
    textDrawCalls: 0,
    effectDrawCalls: 0,
    fallbackDrawCalls: 0,
    overlayDrawCalls: 0,
    overlayBatchCount: 0,
    effectBatchCount: 0,
    textureBinds: 0,
    bufferUploads: 0,
    bufferReallocations: 0,
    bytesUploaded: 0,
    batchCount: 0,
    fallbackCommands: 0,
    fallbackItemCount: 0,
    fallbackSvgCount: 0,
    fallbackRasterCount: 0,
    fallbackVectorCount: 0,
    fallbackTextCount: 0,
    fallbackUnsupportedCount: 0,
    fallbackNonBatchedCount: 0,
    effectItemCount: 0,
    dropShadowCount: 0,
    innerShadowCount: 0,
    backgroundBlurCount: 0,
    backgroundBlurPasses: 0,
    backgroundBlurCopyMs: 0,
    backgroundBlurDrawMs: 0,
    blurTextureReallocations: 0,
    blurFramebufferReallocations: 0,
    blurCopyCount: 0,
    blurTextureWidth: 0,
    blurTextureHeight: 0,
    effectBytesUploaded: 0,
    effectBufferReallocations: 0,
    overlayItemCount: 0,
    overlayLineCount: 0,
    overlayBytesUploaded: 0,
    overlayBufferReallocations: 0,
    solidInstances: 0,
    strokeInstances: 0,
    imageInstances: 0,
    textInstances: 0,
    gradientBatches: 0,
    gradientDrawCalls: 0,
    gradientInstances: 0,
    vectorBatches: 0,
    vectorInstances: 0,
    vectorBytesUploaded: 0,
    vectorBufferReallocations: 0,
    gradientBytesUploaded: 0,
    gradientBufferReallocations: 0,
    shapeDrawMs: 0,
    imageDrawMs: 0,
    textDrawMs: 0,
    gradientDrawMs: 0,
    effectDrawMs: 0,
    dropShadowMs: 0,
    innerShadowMs: 0,
    backgroundBlurMs: 0,
    overlayDrawMs: 0,
    fallbackDrawMs: 0,
    uploadMs: 0,
    gpuRenderMs: 0,
  };
}

export function createRenderProfileFlags() {
  if (typeof __FIGMIG_PRODUCTION__ !== 'undefined' && __FIGMIG_PRODUCTION__ === true) {
    return { log: false };
  }
  try {
    const params = new URLSearchParams(window.location.search || '');
    const queryEnabled = params.get(RENDER_PROFILE_QUERY);
    const storedEnabled = window.localStorage?.getItem(RENDER_PROFILE_STORAGE_KEY);
    return {
      log: queryEnabled === '1' || queryEnabled === 'true' || storedEnabled === '1' || storedEnabled === 'true',
    };
  } catch (_) {
    return { log: false };
  }
}

export function roundTiming(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function createDrawBatchCache(version = 0) {
  return {
    version,
    sourceCommandVersion: -1,
    sourceResourceVersion: -1,
    sourceProjectedVersion: -1,
    sourceWorldBatchVersion: '',
    orderedBatches: [],
    solidRects: [],
    solidEllipses: [],
    strokes: [],
    imagesBySource: new Map(),
    textByTexture: new Map(),
    gradients: [],
    shadows: [],
    blurs: [],
    vectors: [],
  };
}

export function appendMapList(map, key, value) {
  if (!map.has(key)) {
    map.set(key, []);
  }
  map.get(key).push(value);
}

export function shapeBatchKindForCommand(command) {
  if (!command || !Array.isArray(command.color)) {
    return null;
  }
  if (command.crispEdges === true) {
    return null;
  }
  if (
    command.kind === 'fillRect' ||
    command.kind === 'fillRoundRect' ||
    command.kind === 'strokeRect' ||
    command.kind === 'strokeRoundRect'
  ) {
    return 'shapeBatch';
  }
  return null;
}

export function vectorBatchKindForCommand(command) {
  return command?.kind === 'fillTriangle' && Array.isArray(command.color) ? 'vectorBatch' : null;
}

export function isShapeStrokeCommand(command) {
  return command?.kind === 'strokeRect' || command?.kind === 'strokeRoundRect';
}

export function commandNeedsIsolatedState(command) {
  const blendMode = String(command?.blendMode || '').trim().toUpperCase();
  return !!(
    command?.clipRect ||
    (blendMode && blendMode !== 'NORMAL' && blendMode !== 'PASS_THROUGH')
  );
}

export function buildOrderedDrawBatches(commands, version = 0) {
  const batches = [];
  let current = null;
  for (const command of commands || []) {
    if (!command) {
      continue;
    }
    const shapeKind = shapeBatchKindForCommand(command);
    if (shapeKind && !commandNeedsIsolatedState(command)) {
      current = appendOrderedBatch(batches, current, command, shapeKind, version);
      continue;
    }
    const vectorKind = vectorBatchKindForCommand(command);
    if (vectorKind && !commandNeedsIsolatedState(command)) {
      current = appendOrderedBatch(
        batches,
        current,
        command,
        vectorKind,
        version,
        'screen',
        version,
        'vector',
      );
      continue;
    }
    const textureKind = textureBatchKindForCommand(command);
    if (textureKind && !commandNeedsIsolatedState(command)) {
      current = appendOrderedBatch(
        batches,
        current,
        command,
        textureKind,
        version,
        'screen',
        version,
        textureBatchKeyForCommand(command),
      );
      continue;
    }
    const gradientKind = gradientBatchKindForCommand(command);
    if (gradientKind && !commandNeedsIsolatedState(command)) {
      current = appendOrderedBatch(
        batches,
        current,
        command,
        gradientKind,
        version,
        'screen',
        version,
        'gradient',
      );
      continue;
    }
    const effectKind = effectBatchKindForCommand(command);
    if (effectKind && !commandNeedsIsolatedState(command)) {
      current = appendOrderedBatch(
        batches,
        current,
        command,
        effectKind,
        version,
        'screen',
        version,
        effectKind,
      );
      continue;
    }
    const overlayKind = overlayBatchKindForCommand(command);
    if (overlayKind && !commandNeedsIsolatedState(command)) {
      current = appendOrderedBatch(
        batches,
        current,
        command,
        overlayKind,
        version,
        'screen',
        version,
        `line:${signatureNumber(command.lineWidth)}:${signatureColor(command.color).join(',')}`,
      );
      continue;
    }
    batches.push({
      id: `fallback:${version}:${batches.length}`,
      kind: 'fallback',
      key: `fallback:${batches.length}:${command.kind || 'unknown'}`,
      commands: [command],
    });
    current = null;
  }
  return finalizeOrderedBatchDataVersions(batches);
}

export function appendOrderedBatch(
  batches,
  current,
  command,
  shapeKind,
  version,
  coordinateSpace = 'screen',
  dataVersion = version,
  batchKey = shapeKind,
) {
  const key = `${shapeKind}:${coordinateSpace}:${batchKey || shapeKind}`;
  if (!current || current.key !== key) {
    current = {
      id: `${key}:${version}:${batches.length}`,
      dataVersion: `${key}:${dataVersion}:${batches.length}`,
      sourceDataVersion: dataVersion,
      sourceBatchOrdinal: null,
      sourceCacheOrdinal: null,
      kind: shapeKind,
      key,
      coordinateSpace,
      commands: [],
    };
    batches.push(current);
  }
  current.commands.push(command);
  return current;
}

export function textureBatchKeyForCommand(command) {
  if (command?.kind === 'imageRect') {
    if (!command.imageUrl && !command.imageSource) {
      return '';
    }
    return command.imageSourceKey || command.imageUrl || `image:${Math.max(Math.round(Number(command.imageId) || 0), 0)}`;
  }
  if (command?.kind === 'textGlyph') {
    if (!command.imageSource) {
      return '';
    }
    return command.imageSourceKey || `text:${Math.max(Math.round(Number(command.textureId) || 0), 0)}`;
  }
  return '';
}

export function textureBatchKindForCommand(command) {
  if (command?.kind === 'imageRect' && textureBatchKeyForCommand(command)) {
    return 'imageBatch';
  }
  if (command?.kind === 'textGlyph' && textureBatchKeyForCommand(command)) {
    return 'textBatch';
  }
  return null;
}

export function gradientBatchKindForCommand(command) {
  return command?.kind === 'linearGradientRect' && command.gradient ? 'gradientBatch' : null;
}

export function worldBatchKindForCommand(command) {
  return (
    shapeBatchKindForCommand(command) ||
    vectorBatchKindForCommand(command) ||
    textureBatchKindForCommand(command) ||
    gradientBatchKindForCommand(command)
  );
}

export function worldBatchKeyForCommand(command, kind) {
  if (kind === 'imageBatch' || kind === 'textBatch') {
    return textureBatchKeyForCommand(command);
  }
  if (kind === 'gradientBatch') {
    return 'gradient';
  }
  if (kind === 'vectorBatch') {
    return 'vector';
  }
  return kind;
}

export function effectBatchKindForCommand(command) {
  if (command?.kind === 'dropShadowRect' && command.shadow) {
    return 'dropShadowBatch';
  }
  if (command?.kind === 'innerShadowRect' && command.shadow) {
    return 'innerShadowBatch';
  }
  if (command?.kind === 'backgroundBlurRect') {
    return 'backgroundBlurBatch';
  }
  return null;
}

export function overlayBatchKindForCommand(command) {
  return command?.kind === 'line' ? 'lineBatch' : null;
}

export function fallbackCategoryForCommand(command) {
  const kind = command?.kind || '';
  if (kind === 'dropShadowRect' || kind === 'innerShadowRect' || kind === 'backgroundBlurRect') {
    return 'effect';
  }
  if (kind === 'line') {
    return 'overlay';
  }
  if (kind === 'fillTriangle') {
    return 'vector';
  }
  if (kind === 'textGlyph') {
    return 'text';
  }
  if (kind === 'imageRect') {
    return 'raster';
  }
  if (kind === 'fillRect' || kind === 'strokeRect' || kind === 'fillRoundRect' || kind === 'strokeRoundRect') {
    return 'nonBatched';
  }
  if (kind === 'linearGradientRect') {
    return 'nonBatched';
  }
  return 'unsupported';
}

export function signatureNumber(value) {
  return Math.round((Number(value) || 0) * 1000) / 1000;
}

export function signatureColor(value) {
  const color = Array.isArray(value) ? value : zeroColor();
  return [
    signatureNumber(color[0]),
    signatureNumber(color[1]),
    signatureNumber(color[2]),
    signatureNumber(color[3]),
  ];
}

export function gradientDescriptorSignature(gradient) {
  if (!gradient) {
    return ['none'];
  }
  const descriptor = gradientTableDescriptor(gradient);
  return [
    descriptor.from.map(signatureNumber),
    descriptor.to.map(signatureNumber),
    descriptor.kind,
    signatureNumber(descriptor.scaleY),
    signatureNumber(descriptor.angle),
    descriptor.transform.map(signatureNumber),
    descriptor.stops.map((stop) => [
      signatureNumber(stop.offset),
      ...signatureColor(stop.color),
    ]),
  ];
}

export function normalizedGradientStops(gradient) {
  const declaredCount = Math.max(2, Math.min(Math.round(Number(gradient?.stopCount) || 2), 8));
  const stopColors = gradient?.stopColors instanceof Float32Array || Array.isArray(gradient?.stopColors)
    ? Array.from(gradient.stopColors)
    : null;
  const stopOffsets = Array.isArray(gradient?.stopOffsets) ? gradient.stopOffsets : null;
  const stops = [];
  if (stopColors && stopOffsets) {
    const count = Math.min(declaredCount, Math.floor(stopColors.length / 4), stopOffsets.length, 8);
    for (let index = 0; index < count; index += 1) {
      stops.push({
        offset: clamp(Number(stopOffsets[index]) || 0, 0, 1),
        color: normalizeColor(stopColors.slice(index * 4, index * 4 + 4)) || zeroColor(),
      });
    }
  }
  if (!stops.length) {
    const range = Array.isArray(gradient?.stops) ? gradient.stops : [0, 1];
    stops.push({
      offset: clamp(Number(range[0]) || 0, 0, 1),
      color: normalizeColor(gradient?.color0) || zeroColor(),
    });
    stops.push({
      offset: clamp(range[1] == null ? 1 : Number(range[1]) || 0, 0, 1),
      color: normalizeColor(gradient?.color1) || normalizeColor(gradient?.color0) || zeroColor(),
    });
  }
  stops.sort((a, b) => a.offset - b.offset);
  while (stops.length < 2) {
    const previous = stops[stops.length - 1] || { offset: 0, color: zeroColor() };
    stops.push({ offset: previous.offset >= 1 ? 0 : 1, color: previous.color.slice() });
  }
  return stops.slice(0, 8);
}

export function gradientTableDescriptor(gradient) {
  return {
    from: normalizeGradientPoint(gradient?.from, [0, 0.5]),
    to: normalizeGradientPoint(gradient?.to, [1, 0.5]),
    kind: Math.max(Math.min(Math.round(Number(gradient?.kind) || 0), 3), 0),
    scaleY: Math.max(Number(gradient?.scaleY ?? gradient?.scale_y) || 1, 0.0001),
    angle: ((((Number(gradient?.angle) || 0) % 360) + 540) % 360) - 180,
    transform: normalizeGradientTransform(gradient?.transform),
    stops: normalizedGradientStops(gradient),
  };
}

export function gradientTableKey(gradient) {
  return JSON.stringify(gradientDescriptorSignature(gradient));
}

export function hashSignature(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

// These are scene snapshots, before appendPaintedRectCommands expands them.
// A geometry-only command signature cannot detect a paint edit on this input.
const PAINTED_RECT_SOURCE_FIELDS = [
  'x', 'y', 'w', 'h', 'shapeKind', 'fillKind', 'fillColor',
  'strokeColor', 'strokeWidth', 'strokeAlign', 'cornerRadius', 'rotation',
  'imageId', 'imageUrl', 'imageSourceKey', 'imageOpacity', 'uvMin', 'uvMax',
  'gradientId', 'gradientFrom', 'gradientTo', 'gradientColor0', 'gradientColor1',
  'gradientStops', 'gradientStopCount', 'gradientStopColors', 'gradientStopOffsets',
  'gradientKind', 'gradientScaleY', 'gradientAngle', 'gradientTransform',
  'shadowInner', 'shadowSigma', 'shadowCorner', 'shadowColor',
];
const GRADIENT_SOURCE_FIELDS = PAINTED_RECT_SOURCE_FIELDS.filter((key) => key.startsWith('gradient'));
const imageSourceIds = new WeakMap();
let nextImageSourceId = 1;

function imageSourceSignature(source) {
  if (!source) return null;
  const image = source.image || source.canvas || source.bitmap || source;
  let id = '';
  if (typeof image === 'object' && image !== null) {
    if (!imageSourceIds.has(image)) imageSourceIds.set(image, nextImageSourceId++);
    id = imageSourceIds.get(image);
  }
  // Never serialize native Image/Canvas objects, which may be cyclic.
  return [id, source.revision ?? '', source.width, source.height, source.flipY];
}

export function directCommandSignature(commands, snapshotKind = '') {
  if (commands?.directSignature) {
    return commands.directSignature;
  }
  return hashSignature((commands || []).map((command, index) => (
    [
      commandCacheVersion(command) || '',
      commandDataSignature(command, snapshotKind),
      commandRenderStateSignature(command),
      snapshotKind ? (command?.drawOrder ?? index) : '',
    ]
  )));
}

export function sceneDrawableSourceSignature(scene) {
  if (!scene) {
    return 'empty';
  }
  return [
    directCommandSignature(scene.paintedRects || [], 'paintedRect'),
    directCommandSignature(scene.textQuads || []),
    directCommandSignature(scene.textGlyphs || []),
    directCommandSignature(scene.vectorTriangles || [], 'vectorTriangle'),
    scene?.directCommandSignature ||
      scene?.directCommandsSignature ||
      directCommandSignature(scene.directCommands || []),
  ].join('|');
}

export function commandCacheVersion(command) {
  return command?.cacheVersion || command?.sourceVersion || '';
}

export function commandRenderStateSignature(command) {
  const blendMode = String(command?.blendMode || '').trim().toUpperCase();
  const clipRect = command?.clipRect ? normalizeCommandClipRect(command.clipRect) : null;
  return [
    blendMode && blendMode !== 'NORMAL' && blendMode !== 'PASS_THROUGH' ? blendMode : '',
    clipRect
      ? [
          signatureNumber(clipRect.x),
          signatureNumber(clipRect.y),
          signatureNumber(clipRect.w),
          signatureNumber(clipRect.h),
        ].join(',')
      : '',
    command?.screenSpace === true ? 1 : 0,
  ].join(':');
}

export function copyCommandCacheFields(target, source, suffix = '') {
  if (!target || !source) {
    return target;
  }
  const cacheVersion = commandCacheVersion(source);
  if (cacheVersion) {
    target.cacheVersion = suffix ? `${cacheVersion}:${suffix}` : cacheVersion;
  }
  if (source.sourceVersion) {
    target.sourceVersion = source.sourceVersion;
  }
  if (source.sourceNodeId) {
    target.sourceNodeId = source.sourceNodeId;
  }
  if (source.approximation) {
    target.approximation = source.approximation;
  }
  if (source.approximationReason) {
    target.approximationReason = source.approximationReason;
  }
  if (source.blendMode) {
    target.blendMode = source.blendMode;
  }
  if (source.clipRect) {
    target.clipRect = source.clipRect;
  }
  if (source.screenSpace === true) {
    target.screenSpace = true;
  }
  return target;
}

export function commandDataSignature(command, snapshotKind = '') {
  if (!command) {
    return null;
  }
  if (snapshotKind === 'paintedRect') {
    return ['paintedRect', PAINTED_RECT_SOURCE_FIELDS.map((key) => command[key] ?? null), imageSourceSignature(command.imageSource)];
  }
  if (snapshotKind === 'vectorTriangle') {
    return ['vectorTriangle', command.x0, command.y0, command.x1, command.y1, command.x2, command.y2,
      command.fillColor, command.fillColor0, command.fillColor1, command.fillColor2];
  }
  if (!command.kind && Number(command.textureId) > 0) {
    if (Array.isArray(command.color)) {
      return [
        'textGlyphSnapshot',
        Math.max(Math.round(Number(command.textureId) || 0), 0),
        signatureNumber(command.x),
        signatureNumber(command.y),
        signatureNumber(command.w),
        signatureNumber(command.h),
        ...signatureColor(command.color),
        signatureNumber(command.uvMin?.[0]),
        signatureNumber(command.uvMin?.[1]),
        signatureNumber(command.uvMax?.[0] ?? 1),
        signatureNumber(command.uvMax?.[1] ?? 1),
        signatureNumber(command.sdfRange),
        signatureNumber(command.drawOrder),
      ];
    }
    return [
      'textQuadSnapshot',
      Math.max(Math.round(Number(command.textureId) || 0), 0),
      signatureNumber(command.x),
      signatureNumber(command.y),
      signatureNumber(command.w),
      signatureNumber(command.h),
      signatureNumber(command.opacity ?? 1),
      signatureNumber(command.uvMin?.[0]),
      signatureNumber(command.uvMin?.[1]),
      signatureNumber(command.uvMax?.[0] ?? 1),
      signatureNumber(command.uvMax?.[1] ?? 1),
      signatureNumber(command.drawOrder),
    ];
  }
  if (shapeBatchKindForCommand(command)) {
    return [
      command.kind,
      command.shapeKind === 'ellipse' ? 1 : 0,
      signatureNumber(command.x),
      signatureNumber(command.y),
      signatureNumber(command.w),
      signatureNumber(command.h),
      ...signatureColor(command.color),
      signatureNumber(command.cornerRadius),
      signatureNumber(command.lineWidth),
      command.crispEdges === true ? 1 : 0,
    ];
  }
  if (command.kind === 'imageRect') {
    return [
      command.kind,
      textureBatchKeyForCommand(command),
      command.imageId, command.imageUrl, imageSourceSignature(command.imageSource),
      command.rotation || 0,
      command.shapeKind === 'ellipse' ? 1 : 0,
      signatureNumber(command.x),
      signatureNumber(command.y),
      signatureNumber(command.w),
      signatureNumber(command.h),
      signatureNumber(command.cornerRadius),
      signatureNumber(command.imageOpacity),
      signatureNumber(command.uvMin?.[0]),
      signatureNumber(command.uvMin?.[1]),
      signatureNumber(command.uvMax?.[0] ?? 1),
      signatureNumber(command.uvMax?.[1] ?? 1),
    ];
  }
  if (command.kind === 'textGlyph') {
    return [
      command.kind,
      textureBatchKeyForCommand(command),
      signatureNumber(command.x),
      signatureNumber(command.y),
      signatureNumber(command.w),
      signatureNumber(command.h),
      ...signatureColor(command.color),
      signatureNumber(command.uvMin?.[0]),
      signatureNumber(command.uvMin?.[1]),
      signatureNumber(command.uvMax?.[0] ?? 1),
      signatureNumber(command.uvMax?.[1] ?? 1),
      signatureNumber(command.sdfRange),
    ];
  }
  if (command.kind === 'linearGradientRect') {
    return [
      command.kind,
      command.gradientId || hashSignature(gradientDescriptorSignature(command.gradient)),
      GRADIENT_SOURCE_FIELDS.map((key) => command[key] ?? null),
      command.shapeKind === 'ellipse' ? 1 : 0,
      signatureNumber(command.x),
      signatureNumber(command.y),
      signatureNumber(command.w),
      signatureNumber(command.h),
      signatureNumber(command.cornerRadius),
    ];
  }
  if (effectBatchKindForCommand(command)) {
    return [
      command.kind,
      signatureNumber(command.x),
      signatureNumber(command.y),
      signatureNumber(command.w),
      signatureNumber(command.h),
      signatureNumber(command.cornerRadius),
      signatureNumber(command.blurRadius),
      signatureNumber(command.shadow?.sigma),
      signatureNumber(command.shadow?.corner),
      ...(Array.isArray(command.shadow?.color) ? signatureColor(command.shadow.color) : signatureColor(zeroColor())),
      ...(Array.isArray(command.shadow?.inner) ? command.shadow.inner.map(signatureNumber) : []),
      ...(Array.isArray(command.shadow?.offset) ? command.shadow.offset.map(signatureNumber) : []),
    ];
  }
  if (command.kind === 'line') {
    return [
      command.kind,
      signatureNumber(command.x1),
      signatureNumber(command.y1),
      signatureNumber(command.x2),
      signatureNumber(command.y2),
      signatureNumber(command.lineWidth),
      ...signatureColor(command.color),
    ];
  }
  if (command.kind === 'fillTriangle') {
    return [
      command.kind,
      signatureNumber(command.x0),
      signatureNumber(command.y0),
      signatureNumber(command.x1),
      signatureNumber(command.y1),
      signatureNumber(command.x2),
      signatureNumber(command.y2),
      ...signatureColor(command.color),
      ...signatureColor(command.color0 || command.color),
      ...signatureColor(command.color1 || command.color),
      ...signatureColor(command.color2 || command.color),
    ];
  }
  return [
    command.kind || 'unknown',
    signatureNumber(command.x),
    signatureNumber(command.y),
    signatureNumber(command.w),
    signatureNumber(command.h),
  ];
}

export function finalizeOrderedBatchDataVersions(batches) {
  for (let index = 0; index < (batches?.length || 0); index += 1) {
    const batch = batches[index];
    if (!batch?.commands?.length) {
      continue;
    }
    if (
      batch.coordinateSpace === 'world' &&
      (
        batch.kind === 'shapeBatch' ||
        batch.kind === 'vectorBatch' ||
        batch.kind === 'imageBatch' ||
        batch.kind === 'textBatch' ||
        batch.kind === 'gradientBatch'
      )
    ) {
      const stableOrdinal = batch.sourceCacheOrdinal ?? batch.sourceBatchOrdinal ?? index;
      batch.cacheKey = `${batch.key}:${stableOrdinal}`;
      batch.dataVersion = `${batch.key}:${batch.sourceDataVersion ?? batch.dataVersion}:${stableOrdinal}`;
      continue;
    }
    if (batch.kind === 'lineBatch') {
      batch.cacheKey = `${batch.key}:${index}`;
      batch.dataVersion = `${batch.key}:${batch.dataVersion || index}:${index}`;
      continue;
    }
    if (
      batch.kind === 'shapeFill' ||
      batch.kind === 'shapeStroke' ||
      batch.kind === 'shapeBatch' ||
      batch.kind === 'imageBatch' ||
      batch.kind === 'textBatch' ||
      batch.kind === 'gradientBatch' ||
      batch.kind === 'dropShadowBatch' ||
      batch.kind === 'innerShadowBatch' ||
      batch.kind === 'backgroundBlurBatch' ||
      batch.kind === 'vectorBatch'
    ) {
      const dataSignature = hashSignature(batch.commands.map((command) => (
        commandCacheVersion(command) || commandDataSignature(command)
      )));
      batch.dataVersion = `${batch.key}:${index}:${dataSignature}`;
    }
  }
  return batches;
}

export function buildOrderedDrawBatchesFromRawCommands(
  commands,
  projectedByIndex,
  version = 0,
  shapeDataVersion = version,
  includeWorldBatches = true,
  directCommandStartIndex = Number.POSITIVE_INFINITY,
  directDataVersion = shapeDataVersion,
) {
  const batches = [];
  let current = null;
  for (let index = 0; index < (commands?.length || 0); index += 1) {
    const command = commands[index];
    if (!command) {
      continue;
    }
    const rawWorldKind = command.screenSpace === true ? null : worldBatchKindForCommand(command);
    if (rawWorldKind && !commandNeedsIsolatedState(command)) {
      if (!includeWorldBatches) {
        current = null;
        continue;
      }
      const commandDataVersion = index >= directCommandStartIndex ? directDataVersion : shapeDataVersion;
      current = appendOrderedBatch(
        batches,
        current,
        command,
        rawWorldKind,
        version,
        'world',
        commandDataVersion,
        worldBatchKeyForCommand(command, rawWorldKind),
      );
      if (current.sourceBatchOrdinal == null) {
        current.sourceBatchOrdinal = index;
      }
      if (index >= directCommandStartIndex && current.sourceCacheOrdinal == null) {
        current.sourceCacheOrdinal = `direct:${index - directCommandStartIndex}`;
      }
      continue;
    }
    const projected = projectedByIndex?.get(index);
    if (projected) {
      const vectorKind = vectorBatchKindForCommand(projected);
      if (vectorKind && !commandNeedsIsolatedState(projected)) {
        current = appendOrderedBatch(
          batches,
          current,
          projected,
          vectorKind,
          version,
          'screen',
          version,
          'vector',
        );
        if (current.sourceBatchOrdinal == null) {
          current.sourceBatchOrdinal = index;
        }
        continue;
      }
      const textureKind = textureBatchKindForCommand(projected);
      if (textureKind && !commandNeedsIsolatedState(projected)) {
        current = appendOrderedBatch(
          batches,
          current,
          projected,
          textureKind,
          version,
          'screen',
          version,
          textureBatchKeyForCommand(projected),
        );
        if (current.sourceBatchOrdinal == null) {
          current.sourceBatchOrdinal = index;
        }
        continue;
      }
      const gradientKind = gradientBatchKindForCommand(projected);
      if (gradientKind && !commandNeedsIsolatedState(projected)) {
        current = appendOrderedBatch(
          batches,
          current,
          projected,
          gradientKind,
          version,
          'screen',
          version,
          'gradient',
        );
        if (current.sourceBatchOrdinal == null) {
          current.sourceBatchOrdinal = index;
        }
        continue;
      }
      const effectKind = effectBatchKindForCommand(projected);
      if (effectKind && !commandNeedsIsolatedState(projected)) {
        current = appendOrderedBatch(
          batches,
          current,
          projected,
          effectKind,
          version,
          'screen',
          version,
          effectKind,
        );
        if (current.sourceBatchOrdinal == null) {
          current.sourceBatchOrdinal = index;
        }
        continue;
      }
      const overlayKind = overlayBatchKindForCommand(projected);
      if (overlayKind && !commandNeedsIsolatedState(projected)) {
        current = appendOrderedBatch(
          batches,
          current,
          projected,
          overlayKind,
          version,
          'screen',
          version,
          `line:${signatureNumber(projected.lineWidth)}:${signatureColor(projected.color).join(',')}`,
        );
        if (current.sourceBatchOrdinal == null) {
          current.sourceBatchOrdinal = index;
        }
        continue;
      }
      current = null;
      batches.push({
        id: `fallback:${version}:${batches.length}`,
        dataVersion: `fallback:${version}:${batches.length}`,
        kind: 'fallback',
        key: `fallback:${batches.length}:${projected.kind || 'unknown'}`,
        commands: [projected],
        sourceBatchOrdinal: index,
      });
    }
  }
  return finalizeOrderedBatchDataVersions(batches);
}

export function attachWorldBatchViewData(batches, camera, bounds) {
  for (const batch of batches || []) {
    if (batch?.coordinateSpace === 'world') {
      batch.camera = camera;
      batch.bounds = bounds;
    }
  }
  return batches;
}

export function splitOrderedDrawBatchesByCoordinateSpace(batches) {
  const world = [];
  const screen = [];
  for (const batch of batches || []) {
    if (batch?.coordinateSpace === 'world') {
      world.push(batch);
    } else {
      screen.push(batch);
    }
  }
  return { world, screen };
}

export function mergeOrderedDrawBatches(worldBatches, screenBatches, camera, bounds) {
  const merged = [];
  let worldIndex = 0;
  let screenIndex = 0;
  while (worldIndex < (worldBatches?.length || 0) || screenIndex < (screenBatches?.length || 0)) {
    const worldBatch = worldBatches?.[worldIndex] || null;
    const screenBatch = screenBatches?.[screenIndex] || null;
    const worldOrdinal = Number.isFinite(worldBatch?.sourceBatchOrdinal) ? worldBatch.sourceBatchOrdinal : Number.POSITIVE_INFINITY;
    const screenOrdinal = Number.isFinite(screenBatch?.sourceBatchOrdinal) ? screenBatch.sourceBatchOrdinal : Number.POSITIVE_INFINITY;
    if (worldBatch && (!screenBatch || worldOrdinal <= screenOrdinal)) {
      merged.push({ ...worldBatch, camera, bounds });
      worldIndex += 1;
    } else if (screenBatch) {
      merged.push(screenBatch);
      screenIndex += 1;
    } else {
      break;
    }
  }
  return merged;
}

export function shapeBatchCacheKey(batch) {
  if (batch?.cacheKey) {
    return batch.cacheKey;
  }
  const coordinateSpace = batch?.coordinateSpace === 'world' ? 'world' : 'screen';
  const fallbackKey = `${batch?.kind || 'shape'}:${batch?.commands?.length || 0}`;
  const dataVersion = batch?.dataVersion || batch?.id || fallbackKey;
  return dataVersion || (coordinateSpace === 'world' ? fallbackKey : batch?.id || fallbackKey);
}

export function normalizeUvPair(value, fallback) {
  if (!Array.isArray(value) || value.length < 2) {
    return fallback.slice();
  }
  return [
    clamp(Number(value[0]) || 0, 0, 1),
    clamp(Number(value[1]) || 0, 0, 1),
  ];
}

export function normalizeCommandBlendMode(value) {
  const mode = String(value || '').trim().toUpperCase();
  return mode && mode !== 'NORMAL' && mode !== 'PASS_THROUGH' ? mode : '';
}

export function normalizeCommandClipRect(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const x = Number(value.x) || 0;
  const y = Number(value.y) || 0;
  const w = Math.max(Number(value.w ?? value.width) || 0, 0);
  const h = Math.max(Number(value.h ?? value.height) || 0, 0);
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

export function normalizeGradientPoint(value, fallback) {
  if (!Array.isArray(value) || value.length < 2) {
    return fallback.slice();
  }
  return [
    clamp(Number(value[0]) || 0, -4, 4),
    clamp(Number(value[1]) || 0, -4, 4),
  ];
}

export function normalizeGradientTransform(value) {
  const source = value instanceof Float32Array || Array.isArray(value)
    ? Array.from(value)
    : [];
  if (source.length !== 6) {
    return [];
  }
  const transform = source.map((entry) => Number(entry));
  return transform.every(Number.isFinite) ? transform : [];
}

export function normalizeGradientStopRange(value) {
  const pair = normalizeUvPair(value, [0, 1]);
  return pair[1] < pair[0] ? [pair[1], pair[0]] : pair;
}

export function normalizeGradientStopColors(value) {
  if (!(value instanceof Float32Array) && !Array.isArray(value)) {
    return null;
  }
  const source = Array.from(value);
  const stopCount = Math.min(Math.floor(source.length / 4), 8);
  if (stopCount < 2) {
    return null;
  }
  return source.slice(0, stopCount * 4).map((channel) => clamp(Number(channel) || 0, 0, 1));
}

export function normalizeGradientStopOffsets(value) {
  if (!Array.isArray(value)) {
    return null;
  }
  const offsets = value.slice(0, 8).map((offset) => clamp(Number(offset) || 0, 0, 1));
  return offsets.length >= 2 ? offsets : null;
}

export function normalizeGradientStopCountValue(value, colors, offsets) {
  const declared = Math.max(2, Math.min(Math.round(Number(value) || 2), 8));
  const available = Array.isArray(colors) && Array.isArray(offsets)
    ? Math.min(Math.floor(colors.length / 4), offsets.length, 8)
    : 0;
  return available >= 2 ? Math.min(declared, available) : declared;
}

export function hasVisibleGradientStops(colors, color0, color1) {
  if (Array.isArray(colors) && colors.length >= 8) {
    return colors.some((channel, index) => index % 4 === 3 && Number(channel) > 0);
  }
  return (color0?.[3] || 0) > 0 || (color1?.[3] || 0) > 0;
}

export function buildCameraSignature(camera) {
  // A fractional zoom change of 0.00048 is 24 screen pixels at x = 50,000.
  // Never reuse a previous projection for a numerically different camera.
  return [
    Number(camera?.panX) || 0,
    Number(camera?.panY) || 0,
    Math.max(Number(camera?.zoom) || 0, 0.001),
    Number(camera?.viewportWidth) || 0,
    Number(camera?.viewportHeight) || 0,
    Number(camera?.dpr) || 1,
  ].join('|');
}

export function buildResourceSignature(resources) {
  if (!resources || typeof resources !== 'object') {
    return '';
  }
  try {
    return JSON.stringify({
      images: Array.isArray(resources.images) ? resources.images.map((entry) => Math.round(Number(entry?.id) || 0)).filter(Boolean).sort((a, b) => a - b) : [],
      textures: Array.isArray(resources.textures) ? resources.textures.map((entry) => Math.round(Number(entry?.id) || 0)).filter(Boolean).sort((a, b) => a - b) : [],
      gradients: Array.isArray(resources.gradients)
        ? resources.gradients.map((entry) => ({
            id: Math.round(Number(entry?.id) || 0),
            start: Array.isArray(entry?.start) ? entry.start.map((value) => roundMetric(Number(value) || 0)) : [],
            end: Array.isArray(entry?.end) ? entry.end.map((value) => roundMetric(Number(value) || 0)) : [],
            kind: Math.max(Math.min(Math.round(Number(entry?.kind) || 0), 3), 0),
            scaleY: roundMetric(Number(entry?.scaleY ?? entry?.scale_y) || 1),
            angle: roundMetric(Number(entry?.angle) || 0),
            transform: normalizeGradientTransform(entry?.transform).map(roundMetric),
            stops: Array.isArray(entry?.stops)
              ? entry.stops.map((stop) => ({
                  offset: roundMetric(Number(stop?.offset) || 0),
                  color: normalizeColor(stop?.color) || zeroColor(),
                }))
              : [],
          })).sort((a, b) => a.id - b.id)
        : [],
    });
  } catch (_) {
    return String(Date.now());
  }
}

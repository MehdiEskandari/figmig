#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function requireWithFallback(moduleName, fallbackPaths) {
  const attempted = [];
  for (const candidate of [moduleName, ...fallbackPaths]) {
    try {
      return require(candidate);
    } catch (error) {
      if (error && error.code !== 'MODULE_NOT_FOUND') {
        throw error;
      }
      attempted.push(candidate);
    }
  }
  throw new Error(`Unable to resolve ${moduleName}; tried ${attempted.join(', ')}`);
}

const kiwi = requireWithFallback('kiwi-schema', [
  path.join(__dirname, 'node_modules', 'kiwi-schema'),
  path.join(__dirname, 'trash', 'node_modules', 'kiwi-schema'),
  path.join(__dirname, 'trash', 'node_modules', 'fig-kiwi', 'node_modules', 'kiwi-schema'),
]);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function guessExtension(data) {
  const buffer = Buffer.from(data || []);
  if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
    return '.png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return '.jpg';
  }
  const gifHeader = buffer.subarray(0, 6).toString('ascii');
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
    return '.gif';
  }
  if (buffer.subarray(0, 4).toString('ascii') === '%PDF') {
    return '.pdf';
  }
  const prefix = buffer.subarray(0, 256).toString('utf8').trimStart();
  if (prefix.startsWith('<svg') || prefix.startsWith('<?xml')) {
    return '.svg';
  }
  return '.bin';
}

function sanitizeAssetName(value) {
  return String(value || 'asset').replace(/[^a-zA-Z0-9._-]/g, '_');
}

function ensureTrailingSlash(value) {
  if (!value) {
    return '';
  }
  return value.endsWith('/') ? value : `${value}/`;
}

function isValidGuid(guid) {
  return !!(
    guid &&
    Number.isInteger(guid.sessionID) &&
    Number.isInteger(guid.localID) &&
    !(guid.sessionID === 0xffffffff && guid.localID === 0xffffffff)
  );
}

function guidKey(guid) {
  return isValidGuid(guid) ? `${guid.sessionID}:${guid.localID}` : null;
}

function variableSetReferenceKey(reference) {
  const localId = guidKey(reference?.guid || reference);
  if (localId) {
    return localId;
  }
  const assetKey = String(reference?.assetRef?.key || '').trim();
  return assetKey || null;
}

function round(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(value * 100) / 100
    : null;
}

function roundTransformValue(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function summarizeOptionalSizeAxis(value, axis) {
  const size = value?.value && typeof value.value === 'object'
    ? value.value
    : value;
  return round(size?.[axis]);
}

function stripEmptyDeep(value) {
  if (value === null || typeof value === 'undefined') {
    return undefined;
  }
  if (Array.isArray(value)) {
    const filtered = value
      .map((entry) => stripEmptyDeep(entry))
      .filter((entry) => typeof entry !== 'undefined');
    return filtered.length ? filtered : undefined;
  }
  if (typeof value !== 'object') {
    return value;
  }

  for (const key of Object.keys(value)) {
    const nextValue = stripEmptyDeep(value[key]);
    if (typeof nextValue === 'undefined') {
      delete value[key];
    } else {
      value[key] = nextValue;
    }
  }

  return Object.keys(value).length ? value : undefined;
}

function summarizeExportConstraint(constraint) {
  if (!constraint || typeof constraint !== 'object') {
    return undefined;
  }
  const type = String(constraint.type || '').trim().toUpperCase();
  const value = round(constraint.value);
  if (!type || value === null) {
    return undefined;
  }
  return { type, value };
}

function summarizeExportSetting(setting) {
  if (!setting || typeof setting !== 'object') {
    return undefined;
  }
  const imageType = String(setting.imageType || '').trim().toUpperCase();
  const format = imageType === 'JPEG' ? 'JPG' : imageType || null;
  const constraint = summarizeExportConstraint(setting.constraint);
  const constraintType = constraint?.type || '';
  const constraintMode = constraintType === 'WIDTH' ? 'width' : constraintType === 'HEIGHT' ? 'height' : 'scale';
  return stripEmptyDeep({
    format,
    suffix: setting.suffix || null,
    constraintMode,
    constraintValue: constraint?.value ?? null,
    colorProfile: setting.colorProfile === 'DISPLAY_P3'
      ? 'Display P3'
      : setting.colorProfile === 'SRGB'
        ? 'sRGB'
        : 'sRGB (same as file)',
    imageResampling: setting.useBicubicSampler ? 'Detailed' : 'Basic',
    ignoreOverlappingLayers: setting.contentsOnly === true,
    includeBoundingBox: setting.useAbsoluteBounds === true,
    quality: round(setting.quality),
    contentsOnly: typeof setting.contentsOnly === 'boolean' ? setting.contentsOnly : undefined,
    useAbsoluteBounds: typeof setting.useAbsoluteBounds === 'boolean' ? setting.useAbsoluteBounds : undefined,
    useBicubicSampler: typeof setting.useBicubicSampler === 'boolean' ? setting.useBicubicSampler : undefined,
    rawConstraint: constraint,
  });
}

function identityMatrix() {
  return { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
}

function multiplyMatrix(a, b) {
  return {
    m00: a.m00 * b.m00 + a.m01 * b.m10,
    m01: a.m00 * b.m01 + a.m01 * b.m11,
    m02: a.m00 * b.m02 + a.m01 * b.m12 + a.m02,
    m10: a.m10 * b.m00 + a.m11 * b.m10,
    m11: a.m10 * b.m01 + a.m11 * b.m11,
    m12: a.m10 * b.m02 + a.m11 * b.m12 + a.m12,
  };
}

function transformPoint(matrix, x, y) {
  return {
    x: matrix.m00 * x + matrix.m01 * y + matrix.m02,
    y: matrix.m10 * x + matrix.m11 * y + matrix.m12,
  };
}

function boundsFromMatrix(matrix, size) {
  if (!size || typeof size.x !== 'number' || typeof size.y !== 'number') {
    return null;
  }

  const points = [
    transformPoint(matrix, 0, 0),
    transformPoint(matrix, size.x, 0),
    transformPoint(matrix, 0, size.y),
    transformPoint(matrix, size.x, size.y),
  ];

  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  return {
    x: round(minX),
    y: round(minY),
    w: round(maxX - minX),
    h: round(maxY - minY),
  };
}

function unionBounds(boundsList) {
  const usable = boundsList.filter(Boolean);
  if (!usable.length) {
    return null;
  }

  const minX = Math.min(...usable.map((bounds) => bounds.x));
  const minY = Math.min(...usable.map((bounds) => bounds.y));
  const maxX = Math.max(...usable.map((bounds) => bounds.x + bounds.w));
  const maxY = Math.max(...usable.map((bounds) => bounds.y + bounds.h));
  return {
    x: round(minX),
    y: round(minY),
    w: round(maxX - minX),
    h: round(maxY - minY),
  };
}

function comparePosition(left, right) {
  if (left && right && left !== right) {
    return left < right ? -1 : 1;
  }
  if (left && !right) {
    return -1;
  }
  if (!left && right) {
    return 1;
  }
  return 0;
}

function rgba(color, opacity) {
  if (!color) {
    return null;
  }

  const alpha = Math.max(0, Math.min(1, (color.a ?? 1) * (opacity ?? 1)));
  return `rgba(${Math.round((color.r ?? 0) * 255)}, ${Math.round((color.g ?? 0) * 255)}, ${Math.round((color.b ?? 0) * 255)}, ${round(alpha)})`;
}

function toHex(value) {
  if (!value) {
    return null;
  }

  try {
    return Buffer.from(value).toString('hex');
  } catch (error) {
    return null;
  }
}

function imageRefForPaint(paint) {
  const hash = paint?.image?.hash ? toHex(paint.image.hash) : null;
  if (hash) {
    return hash;
  }
  if (Number.isInteger(paint?.image?.dataBlob)) {
    return `blob-${paint.image.dataBlob}`;
  }
  return null;
}

function summarizeMatrix(matrix) {
  if (!matrix) {
    return null;
  }
  return {
    // Matrix coefficients amplify error when the viewer inverts a gradient or
    // composes nested transforms. Preserve float32-level precision here even
    // though display metrics remain rounded to hundredths.
    m00: roundTransformValue(matrix.m00),
    m01: roundTransformValue(matrix.m01),
    m02: roundTransformValue(matrix.m02),
    m10: roundTransformValue(matrix.m10),
    m11: roundTransformValue(matrix.m11),
    m12: roundTransformValue(matrix.m12),
  };
}

function summarizeConnectorEndpoint(endpoint) {
  if (!endpoint || typeof endpoint !== 'object') {
    return undefined;
  }
  return stripEmptyDeep({
    nodeId: guidKey(endpoint.endpointNodeID?.guid || endpoint.endpointNodeID),
    position: endpoint.position
      ? {
          x: round(endpoint.position.x),
          y: round(endpoint.position.y),
        }
      : null,
    magnet: endpoint.magnet || null,
  });
}

function summarizeConnectorControlPoint(controlPoint) {
  if (!controlPoint || typeof controlPoint !== 'object') {
    return undefined;
  }
  return stripEmptyDeep({
    position: controlPoint.position
      ? {
          x: round(controlPoint.position.x),
          y: round(controlPoint.position.y),
        }
      : null,
    axis: controlPoint.axis
      ? {
          x: round(controlPoint.axis.x),
          y: round(controlPoint.axis.y),
        }
      : null,
  });
}

function summarizeConnectorTextMidpoint(midpoint) {
  if (!midpoint || typeof midpoint !== 'object') {
    return undefined;
  }
  return stripEmptyDeep({
    section: midpoint.section || null,
    offset: round(midpoint.offset),
  });
}

function summarizeConnectorAppearance(node, summarizedStrokes = []) {
  if (!node || node.type !== 'CONNECTOR') {
    return { strokes: summarizedStrokes };
  }
  const authoredStrokes = Array.isArray(summarizedStrokes)
    ? summarizedStrokes.filter(Boolean)
    : [];
  return {
    // The connector records in Figma's Variables design-system file store
    // zero/empty generic stroke fields even though live Figma resolves these
    // exact values in the inspector and on canvas. Preserve authored values
    // when present and materialize the proven implicit connector defaults.
    strokes: authoredStrokes.length
      ? authoredStrokes
      : [{ type: 'SOLID', color: 'rgba(179, 179, 179, 1)', opacity: 1 }],
    strokeWeight: Number(node.strokeWeight) > 0 ? round(node.strokeWeight) : 3,
    strokeStartCap: node.connectorStartCap || node.strokeStartCap || node.strokeCap || null,
    strokeEndCap: node.connectorEndCap || node.strokeEndCap || node.strokeCap || null,
    cornerRadius: typeof node.cornerRadius === 'number' && Number.isFinite(node.cornerRadius)
      ? round(node.cornerRadius)
      : 24,
  };
}

function summarizePrototypeKeyTrigger(trigger) {
  if (!trigger || typeof trigger !== 'object') {
    return undefined;
  }
  const keyCodes = Array.isArray(trigger.keyCodes)
    ? trigger.keyCodes
      .filter((value) => Number.isInteger(value))
      .slice(0, 16)
    : [];
  return stripEmptyDeep({
    keyCodes,
    triggerDevice: String(trigger.triggerDevice || '').trim().toUpperCase() || null,
  });
}

function summarizePrototypeEvent(event) {
  if (!event || typeof event !== 'object') {
    return undefined;
  }
  return stripEmptyDeep({
    interactionType: String(event.interactionType || '').trim().toUpperCase() || null,
    transitionTimeout: roundTransformValue(event.transitionTimeout),
    interactionMaintained: typeof event.interactionMaintained === 'boolean'
      ? event.interactionMaintained
      : undefined,
    interactionDuration: roundTransformValue(event.interactionDuration),
    mediaHitTime: roundTransformValue(event.mediaHitTime),
    keyTrigger: summarizePrototypeKeyTrigger(event.keyTrigger),
  });
}

function summarizePrototypeAction(action, depth = 0) {
  if (!action || typeof action !== 'object' || depth > 12) {
    return undefined;
  }
  const easingFunction = Array.isArray(action.easingFunction)
    ? action.easingFunction
      .map(roundTransformValue)
      .filter((value) => value !== null)
      .slice(0, 4)
    : [];
  const variableId = variableSetReferenceKey(action.targetVariable?.id)
    || variableSetReferenceKey(action.targetVariableID);
  const variableValue = summarizeVariableDataValue(action.targetVariableData)
    || (
      action.targetVariableValue
        ? summarizeVariableDataValue({ value: action.targetVariableValue })
        : null
    );
  const conditionalBlocks = depth < 12 && Array.isArray(action.conditionalActions)
    ? action.conditionalActions
      .map((block) => stripEmptyDeep({
        condition: summarizeVariableDataValue(block?.condition),
        actions: Array.isArray(block?.actions)
          ? block.actions
            .map((nestedAction) => summarizePrototypeAction(nestedAction, depth + 1))
            .filter(Boolean)
            .slice(0, 32)
          : [],
      }))
      .filter(Boolean)
      .slice(0, 16)
    : [];
  return stripEmptyDeep({
    destinationId: guidKey(action.transitionNodeID),
    navigationType: String(action.navigationType || '').trim().toUpperCase() || null,
    connectionType: String(action.connectionType || '').trim().toUpperCase() || null,
    url: typeof action.connectionURL === 'string'
      ? action.connectionURL.trim()
      : null,
    openInNewTab: typeof action.openUrlInNewTab === 'boolean'
      ? action.openUrlInNewTab
      : undefined,
    overlayRelativePosition: action.overlayRelativePosition
      ? {
          x: roundTransformValue(action.overlayRelativePosition.x),
          y: roundTransformValue(action.overlayRelativePosition.y),
        }
      : undefined,
    transitionType: String(action.transitionType || '').trim().toUpperCase() || null,
    transitionDuration: roundTransformValue(action.transitionDuration),
    easingType: String(action.easingType || '').trim().toUpperCase() || null,
    easingFunction,
    transitionShouldSmartAnimate: typeof action.transitionShouldSmartAnimate === 'boolean'
      ? action.transitionShouldSmartAnimate
      : undefined,
    preserveScroll: typeof action.transitionPreserveScroll === 'boolean'
      ? action.transitionPreserveScroll
      : undefined,
    resetVideoPosition: typeof action.transitionResetVideoPosition === 'boolean'
      ? action.transitionResetVideoPosition
      : undefined,
    resetInteractiveComponents: typeof action.transitionResetInteractiveComponents === 'boolean'
      ? action.transitionResetInteractiveComponents
      : undefined,
    mediaAction: String(action.mediaAction || '').trim().toUpperCase() || null,
    mediaSkipToTime: roundTransformValue(action.mediaSkipToTime),
    mediaSkipByAmount: roundTransformValue(action.mediaSkipByAmount),
    mediaPlaybackRate: roundTransformValue(action.mediaPlaybackRate),
    animationTimelineAction: String(action.animationTimelineAction || '').trim().toUpperCase() || null,
    animationTimelineDefId: guidKey(action.animationTimelineDefId),
    animationSkipToTime: roundTransformValue(action.animationSkipToTime),
    variableId,
    variableValue,
    variableCollectionId: variableSetReferenceKey(action.targetVariableSetID)
      || String(action.targetVariableSetKey || '').trim()
      || null,
    variableModeId: guidKey(action.targetVariableModeID),
    conditions: Array.isArray(action.conditions)
      ? action.conditions
        .map((condition) => summarizeVariableDataValue(condition))
        .filter(Boolean)
        .slice(0, 16)
      : [],
    conditionalBlocks,
  });
}

function summarizeVideoPlayback(playback) {
  if (!playback || typeof playback !== 'object') {
    return undefined;
  }
  return stripEmptyDeep({
    autoplay: typeof playback.autoplay === 'boolean' ? playback.autoplay : undefined,
    loop: typeof playback.mediaLoop === 'boolean'
      ? playback.mediaLoop
      : typeof playback.loop === 'boolean'
        ? playback.loop
        : undefined,
    muted: typeof playback.muted === 'boolean' ? playback.muted : undefined,
    showControls: typeof playback.showControls === 'boolean' ? playback.showControls : undefined,
    startTimeMs: roundTransformValue(playback.startTimeMs),
    endTimeMs: roundTransformValue(playback.endTimeMs),
    playbackRate: roundTransformValue(playback.playbackRate),
  });
}

function summarizePrototypeOverlayFields(node) {
  if (!node || typeof node !== 'object') {
    return {};
  }
  const appearance = node.overlayBackgroundAppearance;
  return stripEmptyDeep({
    destinationIsOverlay: typeof node.destinationIsOverlay === 'boolean'
      ? node.destinationIsOverlay
      : undefined,
    overlayPositionType: String(node.overlayPositionType || '').trim().toUpperCase() || null,
    overlayRelativePosition: node.overlayRelativePosition
      ? {
          x: roundTransformValue(node.overlayRelativePosition.x),
          y: roundTransformValue(node.overlayRelativePosition.y),
        }
      : undefined,
    overlayBackgroundInteraction: String(node.overlayBackgroundInteraction || '').trim().toUpperCase() || null,
    overlayBackgroundAppearance: appearance
      ? {
          backgroundType: String(appearance.backgroundType || '').trim().toUpperCase() || null,
          backgroundColor: rgba(appearance.backgroundColor),
        }
      : undefined,
  }) || {};
}

function summarizePrototypeInteraction(interaction) {
  if (!interaction || typeof interaction !== 'object' || interaction.isDeleted === true) {
    return undefined;
  }
  const event = summarizePrototypeEvent(interaction.event);
  const actions = Array.isArray(interaction.actions)
    ? interaction.actions.map(summarizePrototypeAction).filter(Boolean).slice(0, 16)
    : [];
  if (!event && !actions.length) {
    return undefined;
  }
  return stripEmptyDeep({
    id: guidKey(interaction.id),
    event,
    actions,
    stateManagementVersion: Number.isInteger(interaction.stateManagementVersion)
      ? interaction.stateManagementVersion
      : undefined,
  });
}

function summarizePrototypeInteractions(node) {
  const interactions = Array.isArray(node?.prototypeInteractions)
    ? node.prototypeInteractions.map(summarizePrototypeInteraction).filter(Boolean).slice(0, 64)
    : [];
  if (interactions.length || !node?.transitionNodeID) {
    return interactions;
  }

  const legacy = summarizePrototypeInteraction({
    event: {
      interactionType: node.interactionType,
    },
    actions: [{
      transitionNodeID: node.transitionNodeID,
      transitionType: node.transitionType,
      transitionDuration: node.transitionDuration,
      connectionType: node.connectionType,
      navigationType: node.navigationType,
      transitionPreserveScroll: node.transitionPreserveScroll,
    }],
  });
  return legacy ? [legacy] : [];
}

function summarizePrototypeStartingPoint(startingPoint) {
  if (!startingPoint || typeof startingPoint !== 'object') {
    return undefined;
  }
  return stripEmptyDeep({
    name: String(startingPoint.name || '').trim() || null,
    description: String(startingPoint.description || '').trim() || null,
    position: String(startingPoint.position || '').trim() || null,
  });
}

function summarizePrototypeDevice(device) {
  if (!device || typeof device !== 'object') {
    return undefined;
  }
  const type = String(device.type || '').trim().toUpperCase();
  const presetIdentifier = String(
    device.presetIdentifier || device.presetId || '',
  ).trim().toUpperCase();
  const rotation = String(device.rotation || '').trim().toUpperCase();
  const width = round(device.size?.x ?? device.size?.width);
  const height = round(device.size?.y ?? device.size?.height);
  if (!type && !presetIdentifier && width === null && height === null) {
    return undefined;
  }
  return stripEmptyDeep({
    type: type || null,
    size: width !== null || height !== null
      ? {
          x: width,
          y: height,
        }
      : null,
    presetIdentifier: presetIdentifier || null,
    rotation: rotation || null,
  });
}

function summarizeHyperlinkFields(node) {
  if (!node || typeof node !== 'object') {
    return {};
  }
  const hyperlink = node.hyperlink && typeof node.hyperlink === 'object'
    ? node.hyperlink
    : {};
  const boxes = Array.isArray(node.derivedTextData?.hyperlinkBoxes)
    ? node.derivedTextData.hyperlinkBoxes
      .map((box) => stripEmptyDeep({
        targetId: guidKey(box?.guid),
        url: typeof box?.url === 'string' ? box.url.trim() : null,
        hyperlinkId: Number.isInteger(box?.hyperlinkID) ? box.hyperlinkID : undefined,
        bounds: box?.bounds ? {
          x: roundTransformValue(box.bounds.x),
          y: roundTransformValue(box.bounds.y),
          width: roundTransformValue(box.bounds.w ?? box.bounds.width),
          height: roundTransformValue(box.bounds.h ?? box.bounds.height),
        } : undefined,
      }))
      .filter(Boolean)
    : [];
  return stripEmptyDeep({
    hyperlinkTargetId: guidKey(hyperlink.guid),
    hyperlinkUrl: typeof hyperlink.url === 'string' ? hyperlink.url.trim() : null,
    hyperlinkBoxes: boxes,
  }) || {};
}

function summarizePrototypeScrollFields(node) {
  if (!node || typeof node !== 'object') {
    return undefined;
  }
  const scrollDirection = String(node.scrollDirection || '').trim().toUpperCase();
  const rawScrollBehavior = String(node.scrollBehavior || '').trim().toUpperCase();
  const scrollBehavior = rawScrollBehavior === 'STICKY'
    ? 'STICKY_SCROLLS'
    : rawScrollBehavior;
  const allowedDirections = new Set(['NONE', 'HORIZONTAL', 'VERTICAL', 'BOTH']);
  const allowedBehaviors = new Set([
    'SCROLLS',
    'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME',
    'STICKY_SCROLLS',
  ]);
  return stripEmptyDeep({
    scrollDirection: allowedDirections.has(scrollDirection) ? scrollDirection : null,
    scrollBehavior: allowedBehaviors.has(scrollBehavior) ? scrollBehavior : null,
    scrollOffset: node.scrollOffset && typeof node.scrollOffset === 'object'
      ? {
        x: roundTransformValue(node.scrollOffset.x),
        y: roundTransformValue(node.scrollOffset.y),
      }
      : null,
  });
}

function readFloatPair(buffer, offset, normalize = round) {
  return {
    x: normalize(buffer.readFloatLE(offset)),
    y: normalize(buffer.readFloatLE(offset + 4)),
  };
}

function decodePathBlob(blob, options = {}) {
  const buffer = Buffer.from(blob?.bytes || blob || []);
  if (!buffer.length) {
    return null;
  }

  let offset = 0;
  const segments = [];
  const normalizePoint = options.preservePrecision === true
    ? roundTransformValue
    : round;
  while (offset < buffer.length) {
    const opcode = buffer[offset++];
    if (opcode === 0) {
      segments.push({ command: 'Z' });
      continue;
    }
    if (opcode === 1 || opcode === 2) {
      if (offset + 8 > buffer.length) {
        return null;
      }
      const point = readFloatPair(buffer, offset, normalizePoint);
      offset += 8;
      segments.push({ command: opcode === 1 ? 'M' : 'L', ...point });
      continue;
    }
    if (opcode === 3) {
      if (offset + 16 > buffer.length) {
        return null;
      }
      const control = readFloatPair(buffer, offset, normalizePoint);
      const point = readFloatPair(buffer, offset + 8, normalizePoint);
      offset += 16;
      segments.push({ command: 'Q', cx: control.x, cy: control.y, x: point.x, y: point.y });
      continue;
    }
    if (opcode === 4) {
      if (offset + 24 > buffer.length) {
        return null;
      }
      const controlA = readFloatPair(buffer, offset, normalizePoint);
      const controlB = readFloatPair(buffer, offset + 8, normalizePoint);
      const point = readFloatPair(buffer, offset + 16, normalizePoint);
      offset += 24;
      segments.push({
        command: 'C',
        c1x: controlA.x,
        c1y: controlA.y,
        c2x: controlB.x,
        c2y: controlB.y,
        x: point.x,
        y: point.y,
      });
      continue;
    }
    return null;
  }

  const svgPath = segments.map((segment) => {
    if (segment.command === 'Z') {
      return 'Z';
    }
    if (segment.command === 'C') {
      return `C ${segment.c1x} ${segment.c1y} ${segment.c2x} ${segment.c2y} ${segment.x} ${segment.y}`;
    }
    if (segment.command === 'Q') {
      return `Q ${segment.cx} ${segment.cy} ${segment.x} ${segment.y}`;
    }
    return `${segment.command} ${segment.x} ${segment.y}`;
  }).join(' ');

  return { svgPath, segments };
}

function vectorPathPaintOverrides(vectorData) {
  const overrides = new Map();
  for (const entry of vectorData?.styleOverrideTable || []) {
    const styleId = Number(entry?.styleID);
    if (!Number.isInteger(styleId)) {
      continue;
    }
    const fillStyleRef = summarizeStyleRef(entry?.styleIdForFill);
    const paints = summarizePaintList(entry?.fillPaints) || [];
    if (!fillStyleRef && !paints.length) {
      continue;
    }
    overrides.set(styleId, stripEmptyDeep({
      fillStyleRef,
      paints,
    }));
  }
  return overrides;
}

function decodeGeometryPaths(geometries, blobs, vectorData = null) {
  if (!Array.isArray(geometries) || !geometries.length || !Array.isArray(blobs)) {
    return [];
  }

  const paintOverrides = vectorPathPaintOverrides(vectorData);
  const paths = [];
  for (const geometry of geometries) {
    if (typeof geometry.commandsBlob !== 'number' || geometry.commandsBlob < 0 || geometry.commandsBlob >= blobs.length) {
      continue;
    }
    const decoded = decodePathBlob(blobs[geometry.commandsBlob]);
    if (!decoded) {
      continue;
    }
    const paintOverride = paintOverrides.get(Number(geometry.styleID)) || null;
    paths.push(stripEmptyDeep({
      blobId: geometry.commandsBlob,
      windingRule: geometry.windingRule || null,
      styleID: geometry.styleID ?? null,
      svgPath: decoded.svgPath,
      segmentCount: decoded.segments.length,
      fillStyleRef: paintOverride?.fillStyleRef || null,
      paints: paintOverride?.paints || [],
    }));
  }
  return paths;
}

function summarizePaint(paint) {
  if (!paint) {
    return null;
  }

  const summary = {
    type: paint.type || 'UNKNOWN',
  };

  if (typeof paint.opacity === 'number') {
    summary.opacity = round(paint.opacity);
  }
  if (paint.visible === false) {
    summary.visible = false;
  }
  if (paint.color) {
    // Keep intrinsic color alpha and paint opacity separate. Viewer paint paths
    // apply opacity during compositing; baking it here would square the alpha.
    summary.color = rgba(paint.color, 1);
  }
  const colorVariableId = summarizeVariableAlias(paint.colorVar?.value);
  if (colorVariableId) {
    summary.colorVariableId = colorVariableId;
  }
  if (Array.isArray(paint.stops) && paint.stops.length) {
    summary.stops = paint.stops.map((stop) => ({
      color: rgba(stop.color, 1),
      position: round(stop.position),
    })).filter((stop) => stop.color !== null && stop.position !== null);
  }
  if (paint.transform) {
    summary.transform = summarizeMatrix(paint.transform);
  }
  if (paint.image?.hash) {
    summary.imageHash = toHex(paint.image.hash);
  }
  if (Number.isInteger(paint.image?.dataBlob)) {
    summary.imageBlob = paint.image.dataBlob;
  }
  const imageRef = imageRefForPaint(paint);
  if (imageRef) {
    summary.imageRef = imageRef;
  }
  if (paint.video?.hash) {
    const videoRef = toHex(paint.video.hash);
    summary.videoHash = videoRef;
    summary.videoRef = videoRef;
  }
  if (paint.imageThumbnail?.hash) {
    summary.thumbnailRef = toHex(paint.imageThumbnail.hash);
  }
  if (paint.image?.name) {
    summary.imageName = paint.image.name;
  }
  if (paint.imageScaleMode) {
    summary.imageScaleMode = paint.imageScaleMode;
  }
  if (typeof paint.originalImageWidth === 'number') {
    summary.originalImageWidth = round(paint.originalImageWidth);
  }
  if (typeof paint.originalImageHeight === 'number') {
    summary.originalImageHeight = round(paint.originalImageHeight);
  }
  if (typeof paint.scale === 'number') {
    summary.scale = round(paint.scale);
  }
  if (typeof paint.rotation === 'number') {
    summary.rotation = round(paint.rotation);
  }
  if (paint.blendMode) {
    summary.blendMode = paint.blendMode;
  }

  return summary;
}

function summarizeEffect(effect) {
  if (!effect || !effect.type) {
    return null;
  }

  const summary = {
    type: effect.type === 'GRAIN' ? 'TEXTURE' : effect.type,
  };

  if (effect.visible === false) {
    summary.visible = false;
  }
  if (effect.color) {
    summary.color = rgba(effect.color, 1);
  }
  if (effect.offset) {
    summary.offset = {
      x: round(effect.offset.x),
      y: round(effect.offset.y),
    };
  }
  if (typeof effect.radius === 'number') {
    summary.radius = round(effect.radius);
  }
  // GLASS shares `radius` with blur effects for its frost amount, but its
  // remaining optical controls are independent fields. Preserve the decoded
  // values verbatim (apart from manifest rounding) so the viewer can normalize
  // the API's 0..1 values without losing older fig-kiwi 0..100 records.
  for (const field of ['lightIntensity', 'lightAngle', 'refraction', 'depth', 'dispersion', 'splay']) {
    if (typeof effect[field] === 'number') {
      summary[field] = round(effect[field]);
    }
  }
  // Noise and Texture share the current Effect API's scalar/vector size
  // contract. Older fig-kiwi payloads can expose an object in `noiseSize` or
  // the local `textureSize` alias; normalize those records without throwing
  // away the anisotropic Y value.
  const legacySizeVector = effect.noiseSize && typeof effect.noiseSize === 'object'
    ? effect.noiseSize
    : effect.textureSize && typeof effect.textureSize === 'object'
      ? effect.textureSize
      : null;
  const sizeVector = effect.noiseSizeVector && typeof effect.noiseSizeVector === 'object'
    ? effect.noiseSizeVector
    : legacySizeVector;
  const scalarNoiseSize = typeof effect.noiseSize === 'number'
    ? effect.noiseSize
    : typeof sizeVector?.x === 'number'
      ? sizeVector.x
      : null;
  if (typeof scalarNoiseSize === 'number') {
    summary.noiseSize = round(scalarNoiseSize);
  }
  if (sizeVector && (typeof sizeVector.x === 'number' || typeof sizeVector.y === 'number')) {
    const x = typeof sizeVector.x === 'number' ? sizeVector.x : scalarNoiseSize;
    const y = typeof sizeVector.y === 'number' ? sizeVector.y : x;
    summary.noiseSizeVector = {
      x: round(x),
      y: round(y),
    };
  }
  if (effect.noiseType) {
    summary.noiseType = effect.noiseType;
  }
  for (const field of ['density', 'opacity']) {
    if (typeof effect[field] === 'number') {
      summary[field] = round(effect[field]);
    }
  }
  if (effect.secondaryColor) {
    summary.secondaryColor = rgba(effect.secondaryColor, 1);
  }
  if (typeof effect.clipToShape === 'boolean') {
    summary.clipToShape = effect.clipToShape;
  }
  if (typeof effect.spread === 'number') {
    summary.spread = round(effect.spread);
  }
  if (typeof effect.showShadowBehindNode === 'boolean') {
    summary.showShadowBehindNode = effect.showShadowBehindNode;
  }
  if (effect.blendMode) {
    summary.blendMode = effect.blendMode;
  }

  return summary;
}

function summarizeGuidPath(guidPath) {
  const path = Array.isArray(guidPath?.guids)
    ? guidPath.guids.map(guidKey).filter(Boolean)
    : [];
  if (!path.length) {
    return null;
  }
  return {
    path,
    pathKey: path.join('/'),
  };
}

function textMetricUnit(metric) {
  return metric?.units || metric?.unit || null;
}

function uniformDerivedTextLineHeight(source) {
  const baselines = Array.isArray(source?.derivedTextData?.baselines)
    ? source.derivedTextData.baselines
    : [];
  const lineHeights = Array.from(
    new Set(
      baselines
        .map((baseline) => round(baseline?.lineHeight))
        .filter((value) => value !== null && value > 0),
    ),
  );
  return lineHeights.length === 1 ? lineHeights[0] : null;
}

function uniformDerivedTextBaseline(source) {
  const baselines = Array.isArray(source?.derivedTextData?.baselines)
    ? source.derivedTextData.baselines
    : [];
  if (baselines.length !== 1) {
    return null;
  }
  const baseline = baselines[0] || null;
  const baselineY = round(baseline?.position?.y);
  const baselineX = round(baseline?.position?.x);
  const lineAscent = round(baseline?.lineAscent);
  const lineHeight = round(baseline?.lineHeight);
  const lineWidth = round(baseline?.width);
  if (
    baselineY === null ||
    lineAscent === null ||
    lineHeight === null ||
    lineWidth === null
  ) {
    return null;
  }
  return {
    baselineX,
    baselineY,
    lineAscent,
    lineHeight,
    lineWidth,
    lineTop: round(baselineY - lineAscent),
  };
}

function summarizeDerivedTextLineSegments(source) {
  const text = String(source?.textData?.characters || '');
  const baselines = Array.isArray(source?.derivedTextData?.baselines)
    ? source.derivedTextData.baselines
    : [];
  if (!baselines.length || !text) {
    return [];
  }
  let previousEnd = 0;
  const segments = [];
  for (const baseline of baselines) {
    const startCharacter = Number(baseline?.firstCharacter);
    const endCharacter = Number(baseline?.endCharacter);
    const baselineX = round(baseline?.position?.x);
    const baselineY = round(baseline?.position?.y);
    const lineWidth = round(baseline?.width);
    const lineHeight = round(baseline?.lineHeight);
    const lineAscent = round(baseline?.lineAscent);
    if (
      !Number.isInteger(startCharacter) ||
      !Number.isInteger(endCharacter) ||
      startCharacter !== previousEnd ||
      endCharacter < startCharacter ||
      endCharacter > text.length ||
      baselineX === null ||
      baselineY === null ||
      lineWidth === null ||
      lineHeight === null ||
      lineAscent === null ||
      lineWidth < 0 ||
      lineHeight <= 0 ||
      lineAscent < 0
    ) {
      return [];
    }
    segments.push({
      startCharacter,
      endCharacter,
      baselineX,
      baselineY,
      lineY: round(baseline?.lineY),
      lineWidth,
      lineHeight,
      lineAscent,
      lineTop: round(baselineY - lineAscent),
    });
    previousEnd = endCharacter;
  }
  return previousEnd === text.length ? segments : [];
}

function derivedTextLayoutHeight(source) {
  const height = round(source?.derivedTextData?.layoutSize?.y ?? source?.size?.y);
  return height !== null && height > 0 ? height : null;
}

function derivedTextBaselineCount(source) {
  return Array.isArray(source?.derivedTextData?.baselines)
    ? source.derivedTextData.baselines.length
    : 0;
}

function rawPixelTextLineHeight(value, unit, fontSize) {
  if (value === null) {
    return null;
  }
  if (unit === 'PIXELS') {
    return value;
  }
  if (!fontSize || fontSize <= 0) {
    return null;
  }
  if (unit === 'RAW') {
    return value * fontSize;
  }
  if (unit === 'PERCENT') {
    return (value / 100) * fontSize;
  }
  return null;
}

function normalizedTextLineHeight(source, resolvedFontSize = null) {
  const value = round(source?.lineHeight?.value);
  if (value === null) {
    return {
      value: null,
      unit: null,
    };
  }
  const unit = textMetricUnit(source?.lineHeight);
  const derivedLineHeight = uniformDerivedTextLineHeight(source);
  const fontSize = resolvedFontSize && resolvedFontSize > 0
    ? resolvedFontSize
    : round(source?.fontSize);
  const rawPixelHeight = rawPixelTextLineHeight(value, unit, fontSize);
  const layoutHeight = derivedTextLayoutHeight(source);
  const singleLineAutoText = source?.textAutoResize === 'WIDTH_AND_HEIGHT' && derivedTextBaselineCount(source) === 1;
  if (singleLineAutoText && layoutHeight !== null && rawPixelHeight !== null && Math.abs(layoutHeight - rawPixelHeight) > 1) {
    if (unit === 'PERCENT' && Math.abs(value - 100) < 0.01) {
      return {
        value: layoutHeight,
        unit: 'AUTO',
      };
    }
    return {
      value: layoutHeight,
      unit: 'PIXELS',
    };
  }
  if (unit === 'RAW') {
    return {
      value: round(value * 100),
      unit: 'PERCENT',
    };
  }
  if (singleLineAutoText && layoutHeight !== null && rawPixelHeight === null) {
    return {
      value: layoutHeight,
      unit: 'PIXELS',
    };
  }
  if (derivedLineHeight !== null && rawPixelHeight === null) {
    return {
      value: derivedLineHeight,
      unit: 'PIXELS',
    };
  }
  return {
    value,
    unit,
  };
}

function uniformDerivedTextFontSize(source) {
  const glyphs = Array.isArray(source?.derivedTextData?.glyphs)
    ? source.derivedTextData.glyphs
    : [];
  const sizes = Array.from(
    new Set(
      glyphs
        .map((glyph) => round(glyph?.fontSize))
        .filter((value) => value !== null && value > 0),
    ),
  );
  return sizes.length === 1 ? sizes[0] : null;
}

function uniformDerivedTextFontMeta(source) {
  const fontMeta = Array.isArray(source?.derivedTextData?.fontMetaData)
    ? source.derivedTextData.fontMetaData
    : [];
  const fonts = Array.from(
    new Set(
      fontMeta
        .map((entry) => {
          const family = String(entry?.key?.family || '').trim();
          const style = String(entry?.key?.style || '').trim();
          return family || style ? `${family}\u0000${style}` : '';
        })
        .filter(Boolean),
    ),
  );
  if (fonts.length !== 1) {
    return null;
  }
  const [family = '', style = ''] = fonts[0].split('\u0000');
  const weights = Array.from(
    new Set(
      fontMeta
        .map((entry) => round(entry?.fontWeight))
        .filter((value) => value !== null && value > 0),
    ),
  );
  return {
    family: family || null,
    style: style || null,
    weight: weights.length === 1 ? weights[0] : null,
  };
}

function derivedTextFontMetaForName(source, fontName) {
  const family = String(fontName?.family || '').trim();
  const style = String(fontName?.style || '').trim();
  if (!family && !style) {
    return null;
  }
  const fontMeta = Array.isArray(source?.derivedTextData?.fontMetaData)
    ? source.derivedTextData.fontMetaData
    : [];
  const match = fontMeta.find((entry) => (
    String(entry?.key?.family || '').trim() === family &&
    String(entry?.key?.style || '').trim() === style
  ));
  return {
    family: family || String(match?.key?.family || '').trim() || null,
    style: style || String(match?.key?.style || '').trim() || null,
    weight: round(match?.fontWeight),
  };
}

function derivedTextResolvedStyle(source, override = null) {
  const sourceFontName = source?.fontName || null;
  const fontName = override?.fontName || sourceFontName;
  const fontMeta = derivedTextFontMetaForName(source, fontName);
  const sourceFontMeta = derivedTextFontMetaForName(source, sourceFontName);
  const fontSize = round(override?.fontSize) ?? uniformDerivedTextFontSize(source) ?? round(source?.fontSize);
  const letterSpacingValue = round(override?.letterSpacing?.value ?? source?.letterSpacing?.value);
  const letterSpacingSource = override?.letterSpacing || source?.letterSpacing;
  return stripEmptyDeep({
    fontFamily: fontMeta?.family || sourceFontMeta?.family || null,
    fontStyle: fontMeta?.style || sourceFontMeta?.style || null,
    fontWeight: fontMeta?.weight ?? sourceFontMeta?.weight ?? round(override?.fontWeight ?? source?.fontWeight),
    fontSize,
    letterSpacing: letterSpacingValue,
    letterSpacingUnit: letterSpacingValue === null ? null : textMetricUnit(letterSpacingSource),
    textDecoration: override?.textDecoration || source?.textDecoration || null,
    textCase: override?.textCase || source?.textCase || null,
    hyperlinkUrl: override?.hyperlink?.url || null,
  }) || {};
}

function summarizeDerivedTextStyleSegments(source) {
  const text = String(source?.textData?.characters || '');
  const characterStyleIDs = Array.isArray(source?.textData?.characterStyleIDs)
    ? source.textData.characterStyleIDs
    : [];
  const styleOverrideTable = Array.isArray(source?.textData?.styleOverrideTable)
    ? source.textData.styleOverrideTable
    : [];
  const baselines = Array.isArray(source?.derivedTextData?.baselines)
    ? source.derivedTextData.baselines
    : [];
  const glyphs = Array.isArray(source?.derivedTextData?.glyphs)
    ? source.derivedTextData.glyphs
    : [];
  if (
    !text ||
    characterStyleIDs.length !== text.length ||
    !styleOverrideTable.length ||
    !baselines.length ||
    !glyphs.length
  ) {
    return [];
  }
  const overrideById = new Map(
    styleOverrideTable
      .map((entry) => [Number(entry?.styleID), entry])
      .filter(([styleId]) => Number.isInteger(styleId)),
  );
  const baseStyle = derivedTextResolvedStyle(source);
  const resolvedStyleById = new Map();
  const styleForId = (styleId) => {
    if (!resolvedStyleById.has(styleId)) {
      resolvedStyleById.set(styleId, {
        ...baseStyle,
        ...derivedTextResolvedStyle(source, overrideById.get(styleId) || null),
      });
    }
    return resolvedStyleById.get(styleId);
  };
  const normalizedGlyphs = glyphs
    .map((glyph) => ({
      firstCharacter: Number(glyph?.firstCharacter),
      x: round(glyph?.position?.x),
      y: round(glyph?.position?.y),
    }))
    .filter((glyph) => Number.isInteger(glyph.firstCharacter) && glyph.x !== null && glyph.y !== null)
    .sort((left, right) => left.firstCharacter - right.firstCharacter);
  const segments = [];
  for (const [lineIndex, baseline] of baselines.entries()) {
    const lineStart = Number(baseline?.firstCharacter);
    const lineEnd = Number(baseline?.endCharacter);
    const lineBaselineX = round(baseline?.position?.x);
    const lineBaselineY = round(baseline?.position?.y);
    const lineWidth = round(baseline?.width);
    if (
      !Number.isInteger(lineStart) ||
      !Number.isInteger(lineEnd) ||
      lineStart < 0 ||
      lineEnd < lineStart ||
      lineEnd > text.length ||
      lineBaselineX === null ||
      lineBaselineY === null ||
      lineWidth === null ||
      lineWidth < 0
    ) {
      return [];
    }
    const lineGlyphs = normalizedGlyphs.filter((glyph) => (
      glyph.firstCharacter >= lineStart && glyph.firstCharacter < lineEnd
    ));
    let segmentStart = lineStart;
    while (segmentStart < lineEnd) {
      const styleId = Number(characterStyleIDs[segmentStart]) || 0;
      let segmentEnd = segmentStart + 1;
      while (
        segmentEnd < lineEnd &&
        (Number(characterStyleIDs[segmentEnd]) || 0) === styleId
      ) {
        segmentEnd += 1;
      }
      const fragmentText = text.slice(segmentStart, segmentEnd);
      const firstGlyph = lineGlyphs.find((glyph) => glyph.firstCharacter === segmentStart);
      if (!firstGlyph) {
        if (fragmentText.replace(/[\r\n]/g, '').trim()) {
          return [];
        }
        segmentStart = segmentEnd;
        continue;
      }
      const nextGlyph = lineGlyphs.find((glyph) => glyph.firstCharacter >= segmentEnd);
      const segmentEndX = nextGlyph?.x ?? round(lineBaselineX + lineWidth);
      const advanceWidth = round(segmentEndX - firstGlyph.x);
      if (advanceWidth === null || advanceWidth < 0) {
        return [];
      }
      segments.push({
        lineIndex,
        startCharacter: segmentStart,
        endCharacter: segmentEnd,
        baselineX: firstGlyph.x,
        baselineY: lineBaselineY,
        advanceWidth,
        styleId,
        ...styleForId(styleId),
      });
      segmentStart = segmentEnd;
    }
  }
  const styleSignatures = new Set(segments.map((segment) => JSON.stringify([
    segment.fontFamily || '',
    segment.fontStyle || '',
    segment.fontWeight ?? null,
    segment.fontSize ?? null,
    segment.letterSpacing ?? null,
    segment.letterSpacingUnit || '',
    segment.textDecoration || '',
    segment.textCase || '',
    segment.hyperlinkUrl || '',
  ])));
  return styleSignatures.size > 1 ? segments : [];
}

function summarizeDerivedTextDecorationRects(source) {
  const decorations = Array.isArray(source?.derivedTextData?.decorations)
    ? source.derivedTextData.decorations
    : [];
  const rects = [];
  for (const decoration of decorations) {
    const styleId = Number(decoration?.styleID) || 0;
    for (const rect of decoration?.rects || []) {
      const x = round(rect?.x);
      const y = round(rect?.y);
      const width = round(rect?.w ?? rect?.width);
      const height = round(rect?.h ?? rect?.height);
      if (x === null || y === null || width === null || height === null || width <= 0 || height <= 0) {
        continue;
      }
      rects.push({ x, y, width, height, styleId });
    }
  }
  return rects;
}

function summarizeDerivedTextGlyphs(source, options = {}) {
  const text = String(source?.textData?.characters || '');
  const characterStyleIDs = Array.isArray(source?.textData?.characterStyleIDs)
    ? source.textData.characterStyleIDs
    : [];
  const glyphs = Array.isArray(source?.derivedTextData?.glyphs)
    ? source.derivedTextData.glyphs
    : [];
  const allowMissingText = options.allowMissingText === true;
  const derivedCharacterCount = (source?.derivedTextData?.baselines || []).reduce(
    (maximum, baseline) => Math.max(maximum, Number(baseline?.endCharacter) || 0),
    0,
  );
  const characterCount = text.length || derivedCharacterCount;
  if ((!text && (!allowMissingText || characterCount <= 0)) || !glyphs.length) {
    return [];
  }
  const summarized = [];
  for (const glyph of glyphs) {
    const pathId = Number(glyph?.commandsBlob);
    const firstCharacter = Number(glyph?.firstCharacter);
    const x = roundTransformValue(glyph?.position?.x);
    const y = roundTransformValue(glyph?.position?.y);
    const fontSize = roundTransformValue(glyph?.fontSize);
    const advance = roundTransformValue(glyph?.advance);
    const rotation = roundTransformValue(glyph?.rotation);
    if (
      !Number.isInteger(pathId) ||
      pathId < 0 ||
      !Number.isInteger(firstCharacter) ||
      firstCharacter < 0 ||
      firstCharacter >= characterCount ||
      x === null ||
      y === null ||
      fontSize === null ||
      fontSize <= 0
    ) {
      return [];
    }
    summarized.push(stripEmptyDeep({
      pathId,
      firstCharacter,
      x,
      y,
      fontSize,
      advance,
      rotation,
      styleId: characterStyleIDs.length === text.length
        ? (Number(characterStyleIDs[firstCharacter]) || 0)
        : 0,
    }));
  }
  return summarized;
}

function collectDerivedTextGlyphPaths(nodes, blobs) {
  if (!Array.isArray(nodes) || !Array.isArray(blobs)) {
    return {};
  }
  const pathIds = new Set();
  for (const node of nodes) {
    const glyphSources = [node, ...(Array.isArray(node?.derivedSymbolData) ? node.derivedSymbolData : [])];
    for (const source of glyphSources) {
      for (const glyph of source?.derivedTextData?.glyphs || []) {
        const pathId = Number(glyph?.commandsBlob);
        if (Number.isInteger(pathId) && pathId >= 0 && pathId < blobs.length) {
          pathIds.add(pathId);
        }
      }
    }
  }
  const paths = {};
  for (const pathId of pathIds) {
    const decoded = decodePathBlob(blobs[pathId], { preservePrecision: true });
    if (!decoded?.svgPath) {
      continue;
    }
    // Text outline blobs can start with a close command, while whitespace-only
    // glyphs can consist solely of that command. Drop the inert prefix so the
    // same path strings are valid for SVG and Canvas Path2D consumers.
    paths[pathId] = decoded.svgPath.replace(/^Z(?:\s+|$)/, '').trim();
  }
  return paths;
}

function summarizeTextFields(source, blobs = null) {
  if (!source) {
    return {};
  }
  const textData = source.textData || null;
  const fontMeta = uniformDerivedTextFontMeta(source) || derivedTextFontMetaForName(source, source.fontName);
  const fontSize = uniformDerivedTextFontSize(source) ?? round(source.fontSize);
  const lineHeight = normalizedTextLineHeight(source, fontSize);
  const derivedBaseline = uniformDerivedTextBaseline(source);
  const letterSpacingValue = round(source.letterSpacing?.value);
  const textMetricDebugTarget = String(process.env.FIGMA_VIEWER_DEBUG_TEXT_NODE_ID || '').trim();
  const sourceTextNodeId = guidKey(source?.guid || source?.id);
  const includeTextMetricDebug = process.env.FIGMA_VIEWER_DEBUG_TEXT_METRICS === '1' && (
    !textMetricDebugTarget || textMetricDebugTarget === sourceTextNodeId
  );
  return {
    text: textData?.characters || null,
    fontFamily: fontMeta?.family || source.fontName?.family || null,
    fontStyle: fontMeta?.style || source.fontName?.style || null,
    fontWeight: fontMeta?.weight ?? round(source.fontWeight),
    fontSize,
    lineHeight: lineHeight.value,
    lineHeightUnit: lineHeight.unit,
    letterSpacing: letterSpacingValue,
    letterSpacingUnit: letterSpacingValue === null ? null : textMetricUnit(source.letterSpacing),
    textAlignHorizontal: source.textAlignHorizontal || null,
    textAlignVertical: source.textAlignVertical || null,
    textAutoResize: source.textAutoResize || null,
    textTruncation: source.textTruncation || null,
    textTruncationStartIndex: round(source.derivedTextData?.truncationStartIndex),
    textTruncatedHeight: round(source.derivedTextData?.truncatedHeight),
    textLineBaselineX: derivedBaseline?.baselineX,
    textLineBaselineY: derivedBaseline?.baselineY,
    textLineAscent: derivedBaseline?.lineAscent,
    textLineTop: derivedBaseline?.lineTop,
    textLineWidth: derivedBaseline?.lineWidth,
    textLineSegments: summarizeDerivedTextLineSegments(source),
    textStyledLineSegments: summarizeDerivedTextStyleSegments(source),
    textDecorationRects: summarizeDerivedTextDecorationRects(source),
    textGlyphs: summarizeDerivedTextGlyphs(source),
    paragraphIndent: round(source.paragraphIndent),
    paragraphSpacing: round(source.paragraphSpacing),
    textCase: source.textCase || null,
    textDecoration: source.textDecoration || null,
    ...(includeTextMetricDebug ? {
      textMetricDebug: {
        lineHeight: source.lineHeight || null,
        sourceTextData: source.textData || null,
        derivedTextDataKeys: Object.keys(source?.derivedTextData || {}),
        derivedLayoutSize: source?.derivedTextData?.layoutSize || null,
        derivedBaselines: Array.isArray(source?.derivedTextData?.baselines)
          ? source.derivedTextData.baselines
          : [],
        derivedGlyphs: Array.isArray(source?.derivedTextData?.glyphs)
          ? source.derivedTextData.glyphs
          : [],
        derivedDecorations: Array.isArray(source?.derivedTextData?.decorations)
          ? source.derivedTextData.decorations
          : [],
        derivedLines: Array.isArray(source?.derivedTextData?.derivedLines)
          ? source.derivedTextData.derivedLines
          : [],
        derivedGlyphPaths: Array.isArray(blobs)
          ? Object.fromEntries(Array.from(new Set(
              (source?.derivedTextData?.glyphs || [])
                .map((glyph) => Number(glyph?.commandsBlob))
                .filter((blobId) => Number.isInteger(blobId) && blobId >= 0 && blobId < blobs.length),
            )).map((blobId) => [blobId, decodePathBlob(blobs[blobId])]))
          : {},
        derivedFontMetaData: Array.isArray(source?.derivedTextData?.fontMetaData)
          ? source.derivedTextData.fontMetaData
          : [],
      },
    } : {}),
  };
}

function summarizePropPayload(value, dataType = null) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const textSource = value.textDataValue ?? value.textValue ?? null;
  const text = typeof textSource === 'string'
    ? textSource
    : textSource?.characters || null;
  const summary = {
    type: dataType || null,
    boolValue: typeof value.boolValue === 'boolean' ? value.boolValue : null,
    symbolId: guidKey(value.symbolIdValue?.guid || value.symbolIdValue || value.guidValue),
    text,
    numberValue: round(value.numberValue ?? value.floatValue ?? value.intValue),
  };

  if (!summary.type && summary.boolValue === null && !summary.symbolId && summary.text === null && summary.numberValue === null) {
    return null;
  }
  return summary;
}

function summarizeVariableAlias(value) {
  return variableSetReferenceKey(value?.alias)
    || variableSetReferenceKey(value?.guid);
}

function summarizeVariableMapEntries(mapValue, depth = 0) {
  if (!Array.isArray(mapValue?.values) || depth > 12) {
    return null;
  }
  const entries = mapValue.values.map((entry) => stripEmptyDeep({
    key: typeof entry?.key === 'string' ? entry.key : null,
    guidKey: guidKey(entry?.guidKey),
    value: summarizeVariableDataValue(entry?.value, depth + 1),
  })).filter(Boolean);
  return entries.length ? entries : null;
}

function summarizeVariableDataValue(variableData, depth = 0) {
  if (!variableData || typeof variableData !== 'object' || depth > 12) {
    return null;
  }
  const value = variableData.value || {};
  const aliasId = summarizeVariableAlias(value);
  const expressionValue = value.expressionValue;
  const summary = {
    type: variableData.dataType || null,
    resolvedType: variableData.resolvedDataType || null,
    aliasId,
    boolValue: typeof value.boolValue === 'boolean' ? value.boolValue : null,
    numberValue: round(value.floatValue ?? value.numberValue ?? value.intValue),
    stringValue: typeof value.textValue === 'string'
      ? value.textValue
      : typeof value.stringValue === 'string'
        ? value.stringValue
        : null,
    color: value.colorValue ? rgba(value.colorValue, 1) : null,
    expression: expressionValue && depth < 12
      ? stripEmptyDeep({
        function: String(expressionValue.expressionFunction || '').trim().toUpperCase() || null,
        arguments: Array.isArray(expressionValue.expressionArguments)
          ? expressionValue.expressionArguments
            .map((argument) => summarizeVariableDataValue(argument, depth + 1))
            .filter(Boolean)
            .slice(0, 32)
          : [],
      })
      : null,
    mapEntries: summarizeVariableMapEntries(value.mapValue, depth),
    fontStyle: value.fontStyleValue
      ? summarizeVariableDataValue(value.fontStyleValue.asString || value.fontStyleValue, depth + 1)
      : null,
  };
  if (!summary.type && !summary.resolvedType && !summary.aliasId && summary.boolValue === null && summary.numberValue === null && summary.stringValue === null && !summary.color && !summary.expression && !summary.mapEntries && !summary.fontStyle) {
    return null;
  }
  return stripEmptyDeep(summary);
}

function summarizeVariableDataValues(values) {
  if (!Array.isArray(values?.entries)) {
    return [];
  }
  return values.entries.map((entry) => stripEmptyDeep({
    modeId: guidKey(entry?.modeID),
    value: summarizeVariableDataValue(entry?.variableData),
  })).filter(Boolean);
}

function summarizeVariableConsumptionMap(map) {
  if (!Array.isArray(map?.entries)) {
    return null;
  }
  const entries = map.entries.map((entry) => stripEmptyDeep({
    field: entry?.variableField || null,
    value: summarizeVariableDataValue(entry?.variableData),
  })).filter(Boolean);
  return entries.length ? entries : null;
}

function summarizeVariableScopes(scopes) {
  if (!Array.isArray(scopes)) {
    return [];
  }
  return scopes.map((scope) => String(scope || '').trim()).filter(Boolean);
}

function summarizeVariableModeBySetMap(map) {
  if (!Array.isArray(map?.entries)) {
    return null;
  }
  const entries = map.entries.map((entry) => stripEmptyDeep({
    setId: guidKey(entry?.variableSetID?.guid || entry?.variableSetID || entry?.setID?.guid || entry?.setID),
    modeId: guidKey(entry?.variableModeID?.guid || entry?.variableModeID || entry?.modeID?.guid || entry?.modeID),
  })).filter(Boolean);
  return entries.length ? entries : null;
}

function summarizeVariableLibraries(nodes) {
  const librariesByKey = new Map();
  for (const node of nodes || []) {
    if (node?.type !== 'VARIABLE' && node?.type !== 'VARIABLE_SET') {
      continue;
    }
    const key = String(node.sourceLibraryKey || '').trim();
    if (!key) {
      continue;
    }
    if (!librariesByKey.has(key)) {
      librariesByKey.set(key, {
        key,
        importedOnly: true,
        collectionKeys: [],
        variableKeys: [],
      });
    }
    const library = librariesByKey.get(key);
    if (node.type === 'VARIABLE_SET') {
      const collectionKey = String(node.key || '').trim();
      if (collectionKey && !library.collectionKeys.includes(collectionKey)) {
        library.collectionKeys.push(collectionKey);
      }
    } else {
      const variableKey = String(node.key || '').trim();
      const collectionKey = variableSetReferenceKey(node.variableSetID);
      if (variableKey && !library.variableKeys.includes(variableKey)) {
        library.variableKeys.push(variableKey);
      }
      if (collectionKey && !library.collectionKeys.includes(collectionKey)) {
        library.collectionKeys.push(collectionKey);
      }
    }
  }
  return Array.from(librariesByKey.values());
}

function summarizePropValue(source) {
  const varValue = summarizePropPayload(
    source?.varValue?.value,
    source?.varValue?.resolvedDataType || source?.varValue?.dataType || null,
  );
  if (varValue) {
    return varValue;
  }
  return summarizePropPayload(source?.value || source?.initialValue || null, null);
}

function summarizeComponentPropDef(entry) {
  const id = guidKey(entry?.id);
  if (!id) {
    return null;
  }
  return {
    id,
    parentPropDefId: guidKey(entry.parentPropDefId),
    name: entry.name || null,
    type: entry.type || null,
    sortPosition: entry.sortPosition || null,
    defaultValue: summarizePropValue(entry),
    preferredSymbolIds: Array.isArray(entry.preferredValues?.instanceSwapValues)
      ? entry.preferredValues.instanceSwapValues.map((value) => guidKey(value?.guid || value)).filter(Boolean).slice(0, 24)
      : [],
  };
}

function summarizeComponentMetadata(node) {
  const componentDescription = typeof node?.symbolDescription === 'string'
    ? node.symbolDescription
    : '';
  const componentDocumentationLinks = Array.isArray(node?.symbolLinks)
    ? node.symbolLinks.map((entry) => String(entry?.uri || '').trim()).filter(Boolean)
    : [];
  return {
    ...(componentDescription ? { componentDescription } : {}),
    ...(componentDocumentationLinks.length
      ? {
          componentDocumentationLink: componentDocumentationLinks[0],
          componentDocumentationLinks,
        }
      : {}),
    ...(typeof node?.propsAreBubbled === 'boolean'
      ? { propsAreBubbled: node.propsAreBubbled }
      : {}),
  };
}

function summarizeGridTrackEntry(track, axis, index) {
  const source = track && typeof track === 'object' && !Array.isArray(track)
    ? track
    : { value: track };
  const mode = source.mode ?? source.sizingMode ?? source.sizing ?? source.type ?? null;
  const value = source.value ?? source.trackSize ?? source.size ?? source.fraction ?? source.flex ?? source.weight ?? null;
  const resolvedSize = source.resolvedSize ?? source.computedSize ?? source.actualSize ?? source.resolvedValue ?? null;
  return {
    id: source.id ?? source.trackId ?? source.key ?? `grid-${axis}-${index + 1}`,
    axis,
    mode,
    value: typeof value === 'number' ? round(value) : value,
    resolvedSize: typeof resolvedSize === 'number' ? round(resolvedSize) : resolvedSize,
  };
}

function summarizeGridTrackList(value, axis) {
  return Array.isArray(value)
    ? value.map((track, index) => summarizeGridTrackEntry(track, axis, index))
    : null;
}

function summarizeLayoutGrid(grid) {
  if (!grid || typeof grid !== 'object' || Array.isArray(grid)) {
    return null;
  }
  const sourcePattern = String(grid.pattern || '').trim().toUpperCase();
  const sourceAxis = String(grid.axis || '').trim().toUpperCase();
  if (
    !['GRID', 'STRIPES'].includes(sourcePattern) ||
    (sourcePattern === 'STRIPES' && !['X', 'Y'].includes(sourceAxis))
  ) {
    return null;
  }
  const type = sourcePattern === 'GRID'
    ? 'GRID'
    : sourceAxis === 'Y'
      ? 'ROWS'
      : 'COLUMNS';
  const alignment = String(grid.type || grid.alignment || 'STRETCH').trim().toUpperCase();
  const count = round(grid.numSections ?? grid.sectionCount ?? grid.count);
  const margin = round(grid.offset ?? grid.margin);
  return stripEmptyDeep({
    pattern: type,
    type,
    alignment,
    visible: grid.visible !== false,
    count,
    sectionCount: count,
    sectionSize: round(grid.sectionSize ?? grid.size ?? grid.gridSize),
    gutterSize: round(grid.gutterSize ?? grid.gutter),
    margin,
    offset: margin,
    color: rgba(grid.color),
  }) || null;
}

function summarizeLayoutGrids(value) {
  return Array.isArray(value)
    ? value.map(summarizeLayoutGrid).filter(Boolean)
    : null;
}

function summarizeLayoutFields(entry) {
  if (!entry) {
    return {};
  }
  const itemReverseZIndex = entry.itemReverseZIndex ?? entry.stackReverseZIndex;
  const canvasStacking = entry.layoutCanvasStacking ?? entry.canvasStacking ?? (
    typeof itemReverseZIndex === 'boolean'
      ? (itemReverseZIndex ? 'FIRST_ON_TOP' : 'LAST_ON_TOP')
      : null
  );
  const sharedPadding = entry.padding ?? entry.stackPadding;
  const horizontalPadding = entry.horizontalPadding ?? entry.stackHorizontalPadding ?? sharedPadding;
  const verticalPadding = entry.verticalPadding ?? entry.stackVerticalPadding ?? sharedPadding;
  const gridColumnTracks = summarizeGridTrackList(
    entry.gridColumnTracks ?? (Array.isArray(entry.gridColumns) ? entry.gridColumns : null) ?? entry.gridTracks?.columns ?? entry.gridTracks?.column,
    'column',
  );
  const gridRowTracks = summarizeGridTrackList(
    entry.gridRowTracks ?? (Array.isArray(entry.gridRows) ? entry.gridRows : null) ?? entry.gridTracks?.rows ?? entry.gridTracks?.row,
    'row',
  );
  return {
    layoutMode: entry.layoutMode || entry.stackMode || null,
    stackMode: entry.stackMode || null,
    layoutWrap: entry.layoutWrap ?? entry.layoutWrapMode ?? entry.stackWrap ?? null,
    itemReverseZIndex: typeof itemReverseZIndex === 'boolean' ? itemReverseZIndex : null,
    layoutCanvasStacking: canvasStacking,
    canvasStacking,
    itemSpacing: round(entry.itemSpacing ?? entry.primaryAxisSpacing ?? entry.stackSpacing),
    primaryAxisSpacing: round(entry.primaryAxisSpacing ?? entry.stackSpacing ?? entry.itemSpacing),
    counterAxisSpacing: round(entry.counterAxisSpacing ?? entry.stackCounterSpacing),
    stackSpacing: round(entry.stackSpacing),
    paddingTop: round(entry.paddingTop ?? entry.stackPaddingTop ?? verticalPadding),
    paddingRight: round(entry.paddingRight ?? entry.stackPaddingRight ?? horizontalPadding),
    paddingBottom: round(entry.paddingBottom ?? entry.stackPaddingBottom ?? verticalPadding),
    paddingLeft: round(entry.paddingLeft ?? entry.stackPaddingLeft ?? horizontalPadding),
    stackPadding: round(entry.stackPadding),
    stackHorizontalPadding: round(entry.stackHorizontalPadding),
    stackVerticalPadding: round(entry.stackVerticalPadding),
    primaryAxisAlignItems: entry.primaryAxisAlignItems ?? entry.primaryAxisAlignment ?? entry.stackPrimaryAlignItems ?? entry.stackJustify ?? null,
    counterAxisAlignItems: entry.counterAxisAlignItems ?? entry.counterAxisAlignment ?? entry.stackCounterAlignItems ?? entry.stackCounterAlign ?? null,
    primaryAxisSizingMode: entry.primaryAxisSizingMode ?? entry.stackPrimarySizing ?? null,
    counterAxisSizingMode: entry.counterAxisSizingMode ?? entry.stackCounterSizing ?? null,
    layoutSizingHorizontal: entry.layoutSizingHorizontal || null,
    layoutSizingVertical: entry.layoutSizingVertical || null,
    counterAxisAlignContent: entry.counterAxisAlignContent ?? entry.alignContent ?? entry.stackCounterAlignContent ?? null,
    alignContent: entry.alignContent ?? entry.counterAxisAlignContent ?? entry.stackCounterAlignContent ?? null,
    layoutAlign: entry.layoutAlign ?? entry.stackChildAlignSelf ?? null,
    layoutGrow: round(entry.layoutGrow ?? entry.stackChildPrimaryGrow),
    gridColumnCount: round(entry.gridColumnCount ?? entry.gridColumns ?? entry.layoutGridColumns),
    gridRowCount: round(entry.gridRowCount ?? entry.gridRows ?? entry.layoutGridRows),
    gridAutoPosition: entry.gridAutoPosition ?? entry.gridAutoFlow ?? entry.layoutGridAutoPosition ?? null,
    gridItemsPositioning: entry.gridItemsPositioning ?? entry.layoutGridItemsPositioning ?? null,
    gridColumnSpan: round(entry.gridColumnSpan ?? entry.layoutGridColumnSpan),
    gridRowSpan: round(entry.gridRowSpan ?? entry.layoutGridRowSpan),
    gridColumnAnchorIndex: round(entry.gridColumnAnchorIndex ?? entry.layoutGridColumnAnchorIndex),
    gridRowAnchorIndex: round(entry.gridRowAnchorIndex ?? entry.layoutGridRowAnchorIndex),
    gridChildHorizontalAlign: entry.gridChildHorizontalAlign ?? entry.layoutGridChildHorizontalAlign ?? null,
    gridChildVerticalAlign: entry.gridChildVerticalAlign ?? entry.layoutGridChildVerticalAlign ?? null,
    gridColumnTracks,
    gridRowTracks,
    layoutPositioning: entry.layoutPositioning ?? entry.stackPositioning ?? null,
  };
}

function summarizeConstraintFields(entry) {
  if (!entry) {
    return {};
  }
  const horizontal = entry.horizontalConstraint || null;
  const vertical = entry.verticalConstraint || null;
  return {
    constraints: horizontal || vertical
      ? {
        horizontal,
        vertical,
      }
      : null,
    horizontalConstraint: horizontal,
    verticalConstraint: vertical,
  };
}

const SHAPE_NODE_TYPES = new Set([
  'BOOLEAN_OPERATION',
  'ELLIPSE',
  'LINE',
  'POLYGON',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'STAR',
  'VECTOR',
]);

function hasSymbolChildren(nodeId, childrenById, byId) {
  return (childrenById.get(nodeId) || []).some((childId) => byId.get(childId)?.type === 'SYMBOL');
}

function isComponentSetEntry(entry, nodeId, childrenById, byId) {
  return !!(
    entry &&
    entry.type === 'FRAME' &&
    Array.isArray(entry.componentPropDefs) &&
    entry.componentPropDefs.length &&
    hasSymbolChildren(nodeId, childrenById, byId)
  );
}

function deriveNodeKind(entry, nodeId, parentId, childrenById, byId) {
  const rawType = entry?.type || 'UNKNOWN';
  if (rawType === 'CANVAS') {
    return 'PAGE';
  }
  if (isComponentSetEntry(entry, nodeId, childrenById, byId)) {
    return 'COMPONENT_SET';
  }
  if (rawType === 'SYMBOL') {
    const parent = parentId ? byId.get(parentId) : null;
    return isComponentSetEntry(parent, parentId, childrenById, byId) ? 'VARIANT' : 'COMPONENT';
  }
  if (rawType === 'INSTANCE') {
    return 'INSTANCE';
  }
  if (rawType === 'TEXT') {
    return 'TEXT';
  }
  if (rawType === 'GROUP' || (rawType === 'FRAME' && entry?.resizeToFit === true)) {
    return 'GROUP';
  }
  if (rawType === 'FRAME') {
    return 'FRAME';
  }
  if (SHAPE_NODE_TYPES.has(rawType)) {
    return 'SHAPE';
  }
  return rawType;
}

function deriveShapeType(entry) {
  const rawType = entry?.type || 'UNKNOWN';
  if (!SHAPE_NODE_TYPES.has(rawType)) {
    return null;
  }
  if (rawType === 'ROUNDED_RECTANGLE') {
    const radii = [
      entry.cornerRadius,
      entry.rectangleTopLeftCornerRadius,
      entry.rectangleTopRightCornerRadius,
      entry.rectangleBottomRightCornerRadius,
      entry.rectangleBottomLeftCornerRadius,
    ];
    const hasRoundedCorner = radii.some((value) => typeof value === 'number' && Math.abs(value) > 0.001);
    return hasRoundedCorner ? rawType : 'RECTANGLE';
  }
  return rawType;
}

function summarizeComponentPropAssignment(entry) {
  const defId = guidKey(entry?.defID);
  if (!defId) {
    return null;
  }
  return {
    defId,
    value: summarizePropValue(entry),
  };
}

function summarizeComponentPropRef(entry) {
  const defId = guidKey(entry?.defID);
  if (!defId) {
    return null;
  }
  return {
    defId,
    field: entry.componentPropNodeField || null,
  };
}

function summarizeVariantPropSpec(entry) {
  const defId = guidKey(entry?.propDefId);
  if (!defId) {
    return null;
  }
  return {
    defId,
    value: typeof entry.value === 'string' ? entry.value : null,
  };
}

function summarizePaintList(paints) {
  if (!Array.isArray(paints)) {
    return null;
  }
  // Every authored paint participates in Figma's compositing stack. Truncating
  // this list changes pixels: a fifth LIGHTEN fill, for example, can recolor
  // all four layers beneath it.
  return paints.map(summarizePaint).filter(Boolean);
}

function summarizeEffectList(effects, limit) {
  if (!Array.isArray(effects)) {
    return null;
  }
  return effects.map(summarizeEffect).filter(Boolean).slice(0, limit);
}

// Figma's per-kind limits can legitimately produce more than eight effects on
// one layer (for example eight drop shadows plus eight inner shadows). Keep a
// defensive envelope without truncating any currently valid combination.
const MAX_SUMMARIZED_EFFECTS = 32;

function summarizeStyleRef(ref) {
  if (!ref) {
    return null;
  }
  if (ref.assetRef?.key && ref.assetRef?.version) {
    return {
      assetId: `${ref.assetRef.key}@${ref.assetRef.version}`,
      key: ref.assetRef.key,
      version: ref.assetRef.version,
    };
  }
  const nodeId = guidKey(ref.guid);
  return nodeId ? { nodeId } : null;
}

function summarizeStyleFields(entry) {
  return {
    fillStyleRef: summarizeStyleRef(entry?.styleIdForFill),
    strokeStyleRef: summarizeStyleRef(entry?.styleIdForStrokeFill),
    effectStyleRef: summarizeStyleRef(entry?.styleIdForEffect),
    textStyleRef: summarizeStyleRef(entry?.styleIdForText),
    gridStyleRef: summarizeStyleRef(entry?.styleIdForGrid),
  };
}

function summarizeInstanceOverride(entry) {
  const guidPath = summarizeGuidPath(entry?.guidPath);
  if (!guidPath) {
    return null;
  }

  const fills = summarizePaintList(entry.fillPaints);
  const strokes = summarizePaintList(entry.strokePaints);
  const effects = summarizeEffectList(entry.effects, MAX_SUMMARIZED_EFFECTS);

  const summary = {
    ...guidPath,
    name: entry.name || null,
    componentPropAssignments: Array.isArray(entry.componentPropAssignments)
      ? entry.componentPropAssignments.map(summarizeComponentPropAssignment).filter(Boolean).slice(0, 24)
      : [],
    ...summarizeTextFields(entry),
    ...summarizeHyperlinkFields(entry),
    ...summarizeLayoutFields(entry),
    ...summarizeStyleFields(entry),
    visible: typeof entry.visible === 'boolean' ? entry.visible : null,
    opacity: round(entry.opacity),
    width: round(entry.size?.x),
    height: round(entry.size?.y),
    transform: summarizeMatrix(entry.transform),
    fills,
    strokes,
    effects,
    strokeWeight: round(entry.strokeWeight),
    cornerRadius: round(entry.cornerRadius),
    cornerRadii: {
      topLeft: round(entry.rectangleTopLeftCornerRadius),
      topRight: round(entry.rectangleTopRightCornerRadius),
      bottomRight: round(entry.rectangleBottomRightCornerRadius),
      bottomLeft: round(entry.rectangleBottomLeftCornerRadius),
    },
    overriddenSymbolId: guidKey(entry.overriddenSymbolID),
  };

  return stripEmptyDeep(summary);
}

function summarizeInstanceDerived(entry, blobs, options = {}) {
  const guidPath = summarizeGuidPath(entry?.guidPath);
  if (!guidPath) {
    return null;
  }

  const layoutSize = entry.derivedTextData?.layoutSize || null;
  const fills = summarizePaintList(entry.fillPaints);
  const strokes = summarizePaintList(entry.strokePaints);
  const textGlyphs = summarizeDerivedTextGlyphs(entry, { allowMissingText: true });
  const textGlyphSourceText = textGlyphs.length && options.textByPath instanceof Map
    ? options.textByPath.get(guidPath.pathKey)
    : null;
  return stripEmptyDeep({
    ...guidPath,
    ...summarizeTextFields(entry),
    textGlyphs,
    textGlyphSourceText: typeof textGlyphSourceText === 'string'
      ? textGlyphSourceText
      : null,
    ...summarizeHyperlinkFields(entry),
    ...summarizeLayoutFields(entry),
    ...summarizeStyleFields(entry),
    width: round(entry.size?.x ?? layoutSize?.x),
    height: round(entry.size?.y ?? layoutSize?.y),
    transform: summarizeMatrix(entry.transform),
    fills,
    strokes,
    vectorPaths: decodeGeometryPaths(entry.fillGeometry, blobs, entry.vectorData),
    strokeVectorPaths: decodeGeometryPaths(entry.strokeGeometry, blobs),
    strokeWeight: round(entry.strokeWeight),
    effects: summarizeEffectList(entry.effects, MAX_SUMMARIZED_EFFECTS),
    textLayoutWidth: round(layoutSize?.x),
    textLayoutHeight: round(layoutSize?.y),
  });
}

function inflateRawSegment(buffer, offset) {
  const inflator = new zlib.InflateRaw();
  try {
    const output = inflator._processChunk(buffer.subarray(offset), zlib.constants.Z_FINISH);
    return {
      output: Buffer.from(output),
      used: inflator.bytesWritten,
    };
  } catch (error) {
    throw new Error(error?.message || `inflateRaw failed at offset ${offset}`);
  } finally {
    try {
      inflator.close();
    } catch (error) {
      // `_processChunk()` may already finalize the zlib handle.
    }
  }
}

function isZstdFrame(buffer) {
  return buffer.length >= 4
    && buffer[0] === 0x28
    && buffer[1] === 0xb5
    && buffer[2] === 0x2f
    && buffer[3] === 0xfd;
}

function decodeArchiveChunk(buffer, label) {
  if (!buffer.length) {
    return { output: Buffer.alloc(0), codec: 'empty' };
  }

  const attempts = [];
  const addZstdAttempt = () => {
    attempts.push(['zstd', () => {
      if (typeof zlib.zstdDecompressSync !== 'function') {
        throw new Error('zstd decompression is unavailable in this Node.js build');
      }
      return zlib.zstdDecompressSync(buffer);
    }]);
  };

  if (isZstdFrame(buffer)) {
    addZstdAttempt();
  }

  attempts.push(['raw-deflate', () => zlib.inflateRawSync(buffer)]);
  attempts.push(['zlib-deflate', () => zlib.inflateSync(buffer)]);

  if (!isZstdFrame(buffer)) {
    addZstdAttempt();
  }

  const failures = [];
  for (const [codec, decode] of attempts) {
    try {
      return {
        output: Buffer.from(decode()),
        codec,
      };
    } catch (error) {
      failures.push(`${codec}: ${error?.message || error}`);
    }
  }

  throw new Error(`Unable to decode ${label}; tried ${failures.join('; ')}`);
}

function decodeLegacyCanvasArchive(buffer) {
  const prelude = buffer.subarray(0, 9).toString('ascii');
  if (prelude !== 'fig-kiwi_') {
    throw new Error(`Unexpected canvas prelude: ${prelude}`);
  }

  let offset = 13;
  let schema = null;
  let schemaBytes = null;
  let skippedSegments = 0;

  while (offset < buffer.length) {
    const segment = inflateRawSegment(buffer, offset);
    if (!segment.used) {
      throw new Error(`Empty raw-deflate segment at offset ${offset}`);
    }
    offset += segment.used;
    try {
      schema = kiwi.decodeBinarySchema(segment.output);
      schemaBytes = segment.output;
      break;
    } catch (error) {
      skippedSegments += 1;
    }
  }

  if (!schema || !schemaBytes) {
    throw new Error('Unable to locate kiwi schema in canvas.fig');
  }

  if (offset + 4 > buffer.length) {
    throw new Error('Canvas payload length is missing');
  }

  const compressedSize = buffer.readUInt32LE(offset);
  offset += 4;
  if (offset + compressedSize > buffer.length) {
    throw new Error('Canvas payload is truncated');
  }

  const messageCompressed = buffer.subarray(offset, offset + compressedSize);
  const messageBytes = zlib.zstdDecompressSync(messageCompressed);

  return {
    header: {
      prelude,
      rawVersionLE: buffer.readUInt32LE(9),
      rawVersionBE: buffer.readUInt32BE(9),
      skippedSegments,
      schemaSize: schemaBytes.length,
      messageCompressedSize: compressedSize,
      messageSize: messageBytes.length,
    },
    schema,
    messageBytes,
    previewBytes: null,
    format: 'legacy-canvas',
  };
}

function decodeRawFigArchive(buffer) {
  const prelude = buffer.subarray(0, 8).toString('ascii');
  if (prelude !== 'fig-kiwi') {
    throw new Error(`Unexpected archive prelude: ${prelude}`);
  }

  const version = buffer.readUInt32LE(8);
  let offset = 12;
  const files = [];

  while (offset + 4 <= buffer.length) {
    const size = buffer.readUInt32LE(offset);
    offset += 4;
    if (offset + size > buffer.length) {
      throw new Error('Raw fig archive is truncated');
    }
    files.push(buffer.subarray(offset, offset + size));
    offset += size;
  }

  if (files.length < 2) {
    throw new Error('Raw fig archive is missing schema or message data');
  }

  const schemaChunk = decodeArchiveChunk(files[0], 'schema chunk');
  const messageChunk = decodeArchiveChunk(files[1], 'message chunk');
  const schemaBytes = schemaChunk.output;
  const messageBytes = messageChunk.output;
  const schema = kiwi.decodeBinarySchema(schemaBytes);
  const previewBytes = files.slice(2).find((entry) => {
    const ext = guessExtension(entry);
    return ext === '.png' || ext === '.jpg' || ext === '.gif' || ext === '.svg';
  }) || null;

  return {
    header: {
      prelude,
      version,
      fileCount: files.length,
      schemaCompressedSize: files[0].length,
      schemaCodec: schemaChunk.codec,
      schemaSize: schemaBytes.length,
      messageCompressedSize: files[1].length,
      messageCodec: messageChunk.codec,
      messageSize: messageBytes.length,
      previewSize: previewBytes ? previewBytes.length : 0,
    },
    schema,
    messageBytes,
    previewBytes,
    format: 'raw-fig-archive',
  };
}

function decodeFigFile(buffer) {
  const legacyPrelude = buffer.subarray(0, 9).toString('ascii');
  if (legacyPrelude === 'fig-kiwi_') {
    return decodeLegacyCanvasArchive(buffer);
  }

  const archivePrelude = buffer.subarray(0, 8).toString('ascii');
  if (archivePrelude === 'fig-kiwi') {
    return decodeRawFigArchive(buffer);
  }

  throw new Error(`Unexpected fig prelude: ${buffer.subarray(0, 12).toString('ascii')}`);
}

function collectEmbeddedImageBlobRefs(nodes, blobs) {
  const refToBlobIndex = new Map();
  function maybeTrackPaint(paint) {
    const imageRef = imageRefForPaint(paint);
    const blobIndex = paint?.image?.dataBlob;
    if (!imageRef || !Number.isInteger(blobIndex) || blobIndex < 0 || blobIndex >= blobs.length) {
      return;
    }
    if (!refToBlobIndex.has(imageRef)) {
      refToBlobIndex.set(imageRef, blobIndex);
    }
  }

  for (const node of nodes) {
    const pending = [node];
    const seen = new Set();
    while (pending.length) {
      const value = pending.pop();
      if (!value || typeof value !== 'object' || seen.has(value)) {
        continue;
      }
      seen.add(value);

      if (Array.isArray(value)) {
        for (const entry of value) {
          pending.push(entry);
        }
        continue;
      }

      for (const [key, entry] of Object.entries(value)) {
        if (key.endsWith('Paints') && Array.isArray(entry)) {
          for (const paint of entry) {
            maybeTrackPaint(paint);
          }
          continue;
        }
        if (entry && typeof entry === 'object' && !Buffer.isBuffer(entry) && !ArrayBuffer.isView(entry)) {
          pending.push(entry);
        }
      }
    }
  }

  return refToBlobIndex;
}

function extractEmbeddedImages(nodes, blobs, imagesDir, imagePrefix) {
  if (!imagesDir || !Array.isArray(nodes) || !Array.isArray(blobs) || !blobs.length) {
    return {};
  }

  const refToBlobIndex = collectEmbeddedImageBlobRefs(nodes, blobs);

  if (!refToBlobIndex.size) {
    return {};
  }

  fs.mkdirSync(imagesDir, { recursive: true });
  const normalizedPrefix = ensureTrailingSlash(imagePrefix || 'assets/images');
  const imageMap = {};

  for (const [imageRef, blobIndex] of refToBlobIndex.entries()) {
    const blobBytes = Buffer.from(blobs[blobIndex]?.bytes || []);
    if (!blobBytes.length) {
      continue;
    }

    const ext = guessExtension(blobBytes);
    const fileName = `${sanitizeAssetName(imageRef)}${ext}`;
    const targetPath = path.join(imagesDir, fileName);
    if (!fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, blobBytes);
    }
    imageMap[imageRef] = `${normalizedPrefix}${fileName}`;
  }

  return imageMap;
}

function main() {
  const [, , inputPath, outputPath, imagesDir, imagePrefix, previewPath] = process.argv;
  if (!inputPath || !outputPath) {
    fail('Usage: node parse_canvas.cjs <input.fig> <summary.json> [images_dir] [image_prefix] [preview_path]');
  }

  const buffer = fs.readFileSync(inputPath);
  const { header, schema, messageBytes, previewBytes, format } = decodeFigFile(buffer);
  const compiled = kiwi.compileSchema(schema);
  const message = compiled.decodeMessage(messageBytes);
  const nodes = Array.isArray(message.nodeChanges) ? message.nodeChanges : [];
  const blobs = Array.isArray(message.blobs) ? message.blobs : [];
  const extractedImageMap = extractEmbeddedImages(nodes, blobs, imagesDir, imagePrefix);

  if (previewBytes && previewPath) {
    fs.mkdirSync(path.dirname(previewPath), { recursive: true });
    fs.writeFileSync(previewPath, previewBytes);
  }

  const byId = new Map();
  const childrenById = new Map();
  for (const node of nodes) {
    byId.set(guidKey(node.guid), node);
  }
  for (const node of nodes) {
    const parentId = guidKey(node.parentIndex?.guid);
    if (!parentId) {
      continue;
    }
    if (!childrenById.has(parentId)) {
      childrenById.set(parentId, []);
    }
    childrenById.get(parentId).push(guidKey(node.guid));
  }

  const memo = new Map();
  function computeNode(nodeId) {
    if (memo.has(nodeId)) {
      return memo.get(nodeId);
    }

    const node = byId.get(nodeId);
    const localMatrix = node?.transform || identityMatrix();
    const parentId = guidKey(node?.parentIndex?.guid);
    let matrix = localMatrix;
    let pageId = node?.type === 'CANVAS' ? nodeId : null;

    if (parentId && byId.has(parentId)) {
      const parentComputed = computeNode(parentId);
      matrix = multiplyMatrix(parentComputed.matrix, localMatrix);
      pageId = byId.get(parentId).type === 'CANVAS' ? parentId : parentComputed.pageId;
    }

    const computed = {
      matrix,
      pageId,
      bounds: boundsFromMatrix(matrix, node?.size),
      rotation: round(Math.atan2(matrix.m10, matrix.m00) * 180 / Math.PI),
    };
    memo.set(nodeId, computed);
    return computed;
  }

  const summaryNodes = [];
  const typeCounts = new Map();
  const pageNodeCounts = new Map();

  for (const [index, node] of nodes.entries()) {
    const nodeId = guidKey(node.guid);
    const parentId = guidKey(node.parentIndex?.guid);
    const computed = computeNode(nodeId);
    const kind = deriveNodeKind(node, nodeId, parentId, childrenById, byId);
    const shapeType = deriveShapeType(node);
    const fills = summarizePaintList(node.fillPaints) || [];
    const strokes = summarizePaintList(node.strokePaints) || [];
    const connectorAppearance = summarizeConnectorAppearance(node, strokes);
    const effects = Array.isArray(node.effects)
      ? node.effects.map(summarizeEffect).filter(Boolean).slice(0, MAX_SUMMARIZED_EFFECTS)
      : [];
    const instanceOverrides = Array.isArray(node.symbolData?.symbolOverrides)
      ? node.symbolData.symbolOverrides.map(summarizeInstanceOverride).filter(Boolean).slice(0, 240)
      : [];
    const instanceOverrideTextByPath = new Map(
      instanceOverrides
        .filter((entry) => entry?.pathKey && typeof entry.text === 'string')
        .map((entry) => [entry.pathKey, entry.text]),
    );
    const instanceDerived = Array.isArray(node.derivedSymbolData)
      ? node.derivedSymbolData
          .map((entry) => summarizeInstanceDerived(entry, blobs, {
            textByPath: instanceOverrideTextByPath,
          }))
          .filter(Boolean)
          .slice(0, 240)
      : [];

    const summaryNode = {
      index,
      id: nodeId,
      parentId,
      parentPosition: node.parentIndex?.position || null,
      sortPosition: node.sortPosition || null,
      isPublishable: typeof node.isPublishable === 'boolean' ? node.isPublishable : null,
      isSoftDeleted: typeof node.isSoftDeleted === 'boolean' ? node.isSoftDeleted : null,
      pageId: computed.pageId,
      type: kind === 'GROUP' ? 'GROUP' : node.type || 'UNKNOWN',
      kind,
      shapeType,
      name: node.name || node.type || nodeId,
      visible: node.visible !== false,
      locked: !!node.locked,
      opacity: round(node.opacity ?? 1),
      blendMode: node.blendMode || null,
      backgroundColor: rgba(node.backgroundColor, node.backgroundOpacity),
      backgroundVisible: typeof node.backgroundEnabled === 'boolean' ? node.backgroundEnabled : null,
      prototypeBackgroundColor: rgba(node.prototypeBackgroundColor, 1),
      prototypeDevice: summarizePrototypeDevice(node.prototypeDevice),
      prototypeStartingPoint: summarizePrototypeStartingPoint(node.prototypeStartingPoint),
      prototypeInteractions: summarizePrototypeInteractions(node),
      videoPlayback: summarizeVideoPlayback(node.videoPlayback),
      ...summarizeHyperlinkFields(node),
      ...summarizePrototypeScrollFields(node),
      ...summarizePrototypeOverlayFields(node),
      x: computed.bounds ? computed.bounds.x : round(computed.matrix.m02),
      y: computed.bounds ? computed.bounds.y : round(computed.matrix.m12),
      width: computed.bounds ? computed.bounds.w : round(node.size?.x),
      height: computed.bounds ? computed.bounds.h : round(node.size?.y),
      localWidth: round(node.size?.x),
      localHeight: round(node.size?.y),
      minWidth: summarizeOptionalSizeAxis(node.minSize, 'x'),
      minHeight: summarizeOptionalSizeAxis(node.minSize, 'y'),
      maxWidth: summarizeOptionalSizeAxis(node.maxSize, 'x'),
      maxHeight: summarizeOptionalSizeAxis(node.maxSize, 'y'),
      localTransform: summarizeMatrix(node.transform),
      absoluteTransform: summarizeMatrix(computed.matrix),
      rotation: computed.rotation,
      childCount: childrenById.get(nodeId)?.length || 0,
      mask: !!node.mask,
      resizeToFit: typeof node.resizeToFit === 'boolean' ? node.resizeToFit : null,
      frameMaskDisabled: typeof node.frameMaskDisabled === 'boolean' ? node.frameMaskDisabled : null,
      proportionsConstrained: typeof node.proportionsConstrained === 'boolean'
        ? node.proportionsConstrained
        : null,
      constrainProportions: typeof node.proportionsConstrained === 'boolean'
        ? node.proportionsConstrained
        : null,
      clipsContent: kind === 'GROUP'
        ? false
        : typeof node.frameMaskDisabled === 'boolean'
          ? !node.frameMaskDisabled
          : null,
      text: node.textData?.characters || null,
      fontFamily: node.fontName?.family || null,
      fontStyle: node.fontName?.style || null,
      fontSize: round(node.fontSize),
      lineHeight: round(node.lineHeight?.value),
      lineHeightUnit: node.lineHeight?.value == null ? null : node.lineHeight?.units || null,
      letterSpacing: round(node.letterSpacing?.value),
      letterSpacingUnit: node.letterSpacing?.value == null ? null : node.letterSpacing?.units || null,
      textAlignHorizontal: node.textAlignHorizontal || null,
      textAlignVertical: node.textAlignVertical || null,
      fills,
      strokes: connectorAppearance.strokes,
      effects,
      symbolId: guidKey(node.symbolData?.symbolID),
      detachedSymbolId: guidKey(node.detachedSymbolId?.guid || node.detachedSymbolId),
      overrideKey: guidKey(node.overrideKey),
      instanceOverrides,
      instanceDerived,
      vectorPaths: decodeGeometryPaths(node.fillGeometry, blobs, node.vectorData),
      strokeVectorPaths: decodeGeometryPaths(node.strokeGeometry, blobs),
      booleanOperation: node.booleanOperation || null,
      strokeWeight: connectorAppearance.strokeWeight ?? round(node.strokeWeight),
      strokeAlign: node.strokeAlign || null,
      strokeCap: node.strokeCap || null,
      strokeStartCap: connectorAppearance.strokeStartCap || node.strokeStartCap || null,
      strokeEndCap: connectorAppearance.strokeEndCap || node.strokeEndCap || null,
      strokeJoin: node.strokeJoin || null,
      dashPattern: Array.isArray(node.dashPattern) ? node.dashPattern.map(round).filter((value) => value !== null).slice(0, 16) : [],
      miterLimit: round(node.miterLimit),
      connectorStart: summarizeConnectorEndpoint(node.connectorStart),
      connectorEnd: summarizeConnectorEndpoint(node.connectorEnd),
      connectorLineStyle: node.connectorLineStyle || null,
      connectorStartCap: node.connectorStartCap || null,
      connectorEndCap: node.connectorEndCap || null,
      connectorControlPoints: Array.isArray(node.connectorControlPoints)
        ? node.connectorControlPoints.map(summarizeConnectorControlPoint).filter(Boolean).slice(0, 32)
        : [],
      connectorTextMidpoint: summarizeConnectorTextMidpoint(node.connectorTextMidpoint),
      cornerRadius: connectorAppearance.cornerRadius ?? round(node.cornerRadius),
      cornerSmoothing: round(node.cornerSmoothing),
      cornerRadii: {
        topLeft: round(node.rectangleTopLeftCornerRadius),
        topRight: round(node.rectangleTopRightCornerRadius),
        bottomRight: round(node.rectangleBottomRightCornerRadius),
        bottomLeft: round(node.rectangleBottomLeftCornerRadius),
      },
      imageHash: fills.find((fill) => fill?.imageHash)?.imageHash || null,
      imageRef: fills.find((fill) => fill?.imageRef)?.imageRef || null,
      key: node.key || null,
      version: node.version || node.userFacingVersion || null,
      styleType: node.styleType || null,
      styleDescription: node.styleDescription || null,
      ...summarizeStyleFields(node),
      ...summarizeTextFields(node, blobs),
      ...summarizeLayoutFields(node),
      layoutGrids: summarizeLayoutGrids(node.layoutGrids),
      ...summarizeConstraintFields(node),
      componentKey: node.componentKey || null,
      ...summarizeComponentMetadata(node),
      variantProps: Array.isArray(node.variantPropSpecs)
        ? node.variantPropSpecs.map(summarizeVariantPropSpec).filter(Boolean).slice(0, 16)
        : [],
      componentPropDefs: Array.isArray(node.componentPropDefs)
        ? node.componentPropDefs.map(summarizeComponentPropDef).filter(Boolean).slice(0, 24)
        : [],
      componentPropAssignments: Array.isArray(node.componentPropAssignments)
        ? node.componentPropAssignments.map(summarizeComponentPropAssignment).filter(Boolean).slice(0, 24)
        : [],
      componentPropRefs: Array.isArray(node.componentPropRefs)
        ? node.componentPropRefs.map(summarizeComponentPropRef).filter(Boolean).slice(0, 16)
        : [],
      variableSetId: variableSetReferenceKey(node.variableSetID),
      variableResolvedType: node.variableResolvedType || null,
      variableValues: summarizeVariableDataValues(node.variableDataValues),
      variableScopes: summarizeVariableScopes(node.variableScopes),
      variableBindings: summarizeVariableConsumptionMap(node.variableConsumptionMap),
      variableModeBySet: summarizeVariableModeBySetMap(node.variableModeBySetMap),
      sourceLibraryKey: node.sourceLibraryKey || null,
      remote: node.sourceLibraryKey ? true : null,
      publishId: guidKey(node.publishID?.guid || node.publishID),
      exportSettings: Array.isArray(node.exportSettings)
        ? node.exportSettings.map(summarizeExportSetting).filter(Boolean).slice(0, 24)
        : [],
    };

    summaryNodes.push(stripEmptyDeep(summaryNode));
    typeCounts.set(summaryNode.type, (typeCounts.get(summaryNode.type) || 0) + 1);
    if (summaryNode.pageId) {
      pageNodeCounts.set(summaryNode.pageId, (pageNodeCounts.get(summaryNode.pageId) || 0) + 1);
    }
  }

  const pages = summaryNodes
    .filter((node) => node.type === 'CANVAS')
    .map((page) => {
      const topLevelIds = (childrenById.get(page.id) || []).slice();
      const topLevelNodes = topLevelIds
        .map((id) => summaryNodes.find((node) => node.id === id))
        .filter(Boolean)
        .sort((a, b) =>
          comparePosition(a.parentPosition, b.parentPosition) ||
          (a.index - b.index) ||
          (a.y - b.y) ||
          (a.x - b.x) ||
          a.name.localeCompare(b.name)
        );
      const topLevelLayerOrder = topLevelNodes.slice().reverse();
      const bounds = unionBounds(topLevelNodes.map((node) => ({
        x: node.x || 0,
        y: node.y || 0,
        w: node.width || 0,
        h: node.height || 0,
      })));

      return {
        id: page.id,
        name: page.name,
        nodeCount: pageNodeCounts.get(page.id) || 0,
        bounds,
        backgroundColor: page.backgroundColor,
        backgroundVisible: page.backgroundVisible,
        prototypeBackgroundColor: page.prototypeBackgroundColor,
        prototypeDevice: page.prototypeDevice,
        // Figma's Layers panel lists page roots in the opposite order from the
        // raw canvas stacking sequence returned by the archive.
        topLevelIds: topLevelLayerOrder.map((node) => node.id),
      };
    });

  const variableCollections = summaryNodes
    .filter((node) => node.type === 'VARIABLE_SET')
    .map((node) => stripEmptyDeep({
      id: node.id,
      name: node.name,
      key: node.key,
      version: node.version,
      sourceLibraryKey: node.sourceLibraryKey,
      remote: node.remote,
      publishId: node.publishId,
      isPublishable: node.isPublishable,
      isSoftDeleted: node.isSoftDeleted,
      modes: Array.isArray(byId.get(node.id)?.variableSetModes)
        ? byId.get(node.id).variableSetModes.map((mode) => stripEmptyDeep({
          id: guidKey(mode?.id),
          name: mode?.name || null,
          sortPosition: mode?.sortPosition || null,
        })).filter(Boolean)
        : [],
    }))
    .filter(Boolean);

  const variables = summaryNodes
    .filter((node) => node.type === 'VARIABLE')
    .map((node) => stripEmptyDeep({
      id: node.id,
      name: node.name,
      collectionId: node.variableSetId,
      key: node.key,
      version: node.version,
      sourceLibraryKey: node.sourceLibraryKey,
      remote: node.remote,
      publishId: node.publishId,
      resolvedType: node.variableResolvedType,
      sortPosition: node.sortPosition,
      isPublishable: node.isPublishable,
      isSoftDeleted: node.isSoftDeleted,
      scopes: node.variableScopes,
      values: node.variableValues,
    }))
    .filter(Boolean);

  const glyphPaths = collectDerivedTextGlyphPaths(nodes, blobs);

  const summary = stripEmptyDeep({
    format,
    header,
    extractedImageMap,
    embeddedPreview: {
      available: !!previewBytes,
      size: previewBytes ? previewBytes.length : 0,
    },
    stats: {
      nodeCount: summaryNodes.length,
      pageCount: pages.length,
      blobCount: blobs.length,
      typeCounts: Object.fromEntries(
        Array.from(typeCounts.entries()).sort((a, b) => b[1] - a[1]),
      ),
    },
    roots: summaryNodes.filter((node) => !node.parentId).map((node) => node.id),
    glyphPaths,
    pages,
    nodes: summaryNodes,
    variableCollections,
    variables,
    variableLibraries: summarizeVariableLibraries(nodes),
  });

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(summary));
}

if (require.main === module) {
  main();
}

module.exports = {
  collectEmbeddedImageBlobRefs,
  collectDerivedTextGlyphPaths,
  decodeFigFile,
  decodePathBlob,
  deriveNodeKind,
  guidKey,
  normalizedTextLineHeight,
  summarizeVariableLibraries,
  vectorPathPaintOverrides,
  summarizeConnectorAppearance,
  summarizeConnectorControlPoint,
  summarizeConnectorEndpoint,
  summarizeConnectorTextMidpoint,
  summarizeComponentMetadata,
  summarizeEffect,
  summarizeEffectList,
  summarizeDerivedTextDecorationRects,
  summarizeDerivedTextGlyphs,
  summarizeDerivedTextLineSegments,
  summarizeDerivedTextStyleSegments,
  summarizeMatrix,
  summarizeOptionalSizeAxis,
  summarizePaint,
  summarizePaintList,
  summarizePrototypeAction,
  summarizePrototypeEvent,
  summarizePrototypeInteraction,
  summarizePrototypeInteractions,
  summarizePrototypeKeyTrigger,
  summarizePrototypeOverlayFields,
  summarizePrototypeDevice,
  summarizePrototypeStartingPoint,
  summarizePrototypeScrollFields,
  summarizeHyperlinkFields,
  summarizeInstanceDerived,
  summarizeInstanceOverride,
  summarizeLayoutFields,
  summarizeLayoutGrid,
  summarizeLayoutGrids,
  summarizeTextFields,
  summarizeVideoPlayback,
  summarizeVariableDataValue,
  summarizeVariableMapEntries,
  uniformDerivedTextFontMeta,
  variableSetReferenceKey,
};

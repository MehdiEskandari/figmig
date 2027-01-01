import { nativeLineGeometryFromEndpoints, nativeLineWorldBounds } from './native-line-geometry-utils.js';
import { sceneNodeKey } from './scene-hierarchy-model.js';

const SUPPORTED_KINDS = new Set(['frame', 'rectangle', 'ellipse', 'line', 'text']);

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function positiveNumber(value, fallback = 1) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function nonNegativeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function cloneValue(value) {
  if (Array.isArray(value)) {
    return value.map(cloneValue);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, cloneValue(entry)]));
  }
  return value;
}

function normalizedOwner(value) {
  return value === 'document' || value === 'local' ? value : null;
}

function normalizedKind(item) {
  const kind = String(item?.kind || '').trim().toLowerCase();
  return SUPPORTED_KINDS.has(kind) ? kind : '';
}

function typeForKind(kind) {
  return {
    frame: 'FRAME',
    rectangle: 'RECTANGLE',
    ellipse: 'ELLIPSE',
    line: 'LINE',
    text: 'TEXT',
  }[kind] || '';
}

function renderClassForKind(kind) {
  return kind === 'text' ? 'text' : 'paintedBox';
}

function cornerGeometry(item) {
  const uniform = nonNegativeNumber(item?.cornerRadius, 0);
  const supplied = item?.cornerRadii && typeof item.cornerRadii === 'object'
    ? item.cornerRadii
    : {};
  const radii = {
    topLeft: nonNegativeNumber(supplied.topLeft, uniform),
    topRight: nonNegativeNumber(supplied.topRight, uniform),
    bottomRight: nonNegativeNumber(supplied.bottomRight, uniform),
    bottomLeft: nonNegativeNumber(supplied.bottomLeft, uniform),
  };
  return {
    cornerRadius: uniform,
    cornerRadii: radii,
    rectangleCornerRadii: [radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft],
  };
}

function approximateTextBounds(item) {
  const x = finiteNumber(item?.x);
  const y = finiteNumber(item?.y);
  const fontSize = positiveNumber(item?.fontSize, 16);
  const lineHeight = positiveNumber(item?.lineHeightPx ?? item?.lineHeight, fontSize * 1.5);
  const lines = String(item?.text || '').split(/\r?\n/);
  const letterSpacing = finiteNumber(item?.letterSpacing, 0);
  const longestLineWidth = Math.max(...lines.map((line) => (
    Math.max(line.length, 1) * fontSize * 0.56
    + Math.max(line.length - 1, 0) * letterSpacing
  )));
  return {
    x,
    y,
    width: positiveNumber(item?.width, Math.max(Math.ceil(longestLineWidth), 1)),
    height: positiveNumber(item?.height, Math.max(Math.ceil(lines.length * lineHeight), lineHeight)),
  };
}

function rectangularBounds(item, kind) {
  if (kind === 'text') {
    return approximateTextBounds(item);
  }
  return {
    x: finiteNumber(item?.x),
    y: finiteNumber(item?.y),
    width: positiveNumber(item?.width, 1),
    height: positiveNumber(item?.height, 1),
  };
}

function normalizedBounds(bounds, fallback) {
  const source = bounds && typeof bounds === 'object' ? bounds : fallback;
  if (!source) return null;
  const width = Number(source.width ?? source.w);
  const height = Number(source.height ?? source.h);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) {
    return fallback || null;
  }
  return {
    x: finiteNumber(source.x),
    y: finiteNumber(source.y),
    width,
    height,
  };
}

function sourceParentFields(item, options) {
  const parentId = item?.parentId == null || item.parentId === '' ? null : String(item.parentId);
  const parentOwner = normalizedOwner(item?.parentOwner)
    || normalizedOwner(options?.parentOwner)
    || normalizedOwner(options?.defaultParentOwner);
  return {
    parentId,
    parentOwner,
    parentSceneKey: parentId && parentOwner ? sceneNodeKey(parentOwner, parentId) : '',
    parentPosition: item?.parentPosition ?? null,
  };
}

function commonSourceNode(item, kind, sceneKey, geometry, options) {
  const type = typeForKind(kind);
  const parent = sourceParentFields(item, options);
  const x = finiteNumber(geometry.x);
  const y = finiteNumber(geometry.y);
  const width = Math.max(finiteNumber(geometry.width), 0);
  const height = Math.max(finiteNumber(geometry.height), 0);
  const rotation = finiteNumber(geometry.rotation ?? item.rotation);
  return {
    id: sceneKey,
    sceneKey,
    sourceOwner: 'local',
    sourceLocalObjectId: String(item.id),
    pageId: String(item.pageId || options?.pageId || ''),
    ...parent,
    name: String(item.label || item.name || type),
    type,
    kind: kind === 'frame' ? 'FRAME' : kind === 'text' ? 'TEXT' : 'SHAPE',
    shapeType: kind === 'frame' || kind === 'text' ? undefined : type,
    nativeToolKind: kind,
    x,
    y,
    width,
    height,
    localWidth: width,
    localHeight: height,
    vectorViewWidth: width,
    vectorViewHeight: height,
    rotation,
    absoluteTransform: {
      m00: 1,
      m01: 0,
      m02: x,
      m10: 0,
      m11: 1,
      m12: y,
    },
    localTransform: {
      m00: 1,
      m01: 0,
      m02: x,
      m10: 0,
      m11: 1,
      m12: y,
    },
    fills: cloneValue(Array.isArray(item.fills) ? item.fills : []),
    strokes: cloneValue(Array.isArray(item.strokes) ? item.strokes : []),
    strokeWeight: nonNegativeNumber(item.strokeWeight, 0),
    strokeAlign: String(item.strokeAlign || (kind === 'line' ? 'CENTER' : 'INSIDE')).toUpperCase(),
    strokeCap: item.strokeCap || (kind === 'line' ? 'NONE' : null),
    strokeJoin: item.strokeJoin || 'MITER',
    opacity: finiteNumber(item.opacity, 1),
    blendMode: item.blendMode || 'NORMAL',
    visible: item.visible !== false,
    locked: item.locked === true,
    clipsContent: item.clipsContent === true,
    frameMaskDisabled: item.frameMaskDisabled === true,
    mask: item.mask === true,
    isMask: item.isMask === true,
    effects: cloneValue(Array.isArray(item.effects) ? item.effects : []),
    childCount: nonNegativeNumber(item.childCount, 0),
  };
}

function lineSourceNode(item, sceneKey, options) {
  const lineGeometry = nativeLineGeometryFromEndpoints(item.x1, item.y1, item.x2, item.y2);
  if (!lineGeometry) return null;
  const sourceNode = commonSourceNode(item, 'line', sceneKey, lineGeometry, options);
  sourceNode.height = 0;
  sourceNode.localHeight = 0;
  sourceNode.vectorViewHeight = 0;
  sourceNode.localLineStartX = lineGeometry.localStartX;
  sourceNode.localLineStartY = lineGeometry.localStartY;
  sourceNode.localLineEndX = lineGeometry.localEndX;
  sourceNode.localLineEndY = lineGeometry.localEndY;
  return sourceNode;
}

function textSourceNode(item, sceneKey, geometry, options) {
  const sourceNode = commonSourceNode(item, 'text', sceneKey, geometry, options);
  sourceNode.text = String(item.text || '');
  sourceNode.characters = sourceNode.text;
  sourceNode.fontFamily = item.fontFamily || 'Inter';
  sourceNode.fontStyle = item.fontStyle || 'Regular';
  sourceNode.fontWeight = positiveNumber(item.fontWeight, 400);
  sourceNode.fontSize = positiveNumber(item.fontSize, 16);
  sourceNode.lineHeight = item.lineHeight;
  sourceNode.lineHeightPx = positiveNumber(item.lineHeightPx ?? item.lineHeight, sourceNode.fontSize * 1.5);
  sourceNode.lineHeightUnit = item.lineHeightUnit || 'PIXELS';
  sourceNode.lineHeightPercent = item.lineHeightPercent;
  sourceNode.letterSpacing = finiteNumber(item.letterSpacing, 0);
  sourceNode.letterSpacingUnit = item.letterSpacingUnit || 'PIXELS';
  sourceNode.textAlignHorizontal = item.textAlignHorizontal || 'LEFT';
  sourceNode.textAlignVertical = item.textAlignVertical || 'TOP';
  sourceNode.textAutoResize = item.textAutoResize || 'WIDTH_AND_HEIGHT';
  sourceNode.textCase = item.textCase || 'ORIGINAL';
  sourceNode.textDecoration = item.textDecoration || 'NONE';
  sourceNode.textDirection = item.textDirection;
  sourceNode.paragraphDirection = item.paragraphDirection;
  return sourceNode;
}

function resolvedSortOrder(item, index, sceneKey, options) {
  if (typeof options?.resolveSortOrder === 'function') {
    const resolved = Number(options.resolveSortOrder(item, index, sceneKey));
    if (Number.isFinite(resolved)) return resolved;
  }
  if (options?.sortOrderBySceneKey instanceof Map) {
    const resolved = Number(options.sortOrderBySceneKey.get(sceneKey));
    if (Number.isFinite(resolved)) return resolved;
  }
  const explicit = Number(options?.sortOrder);
  return Number.isFinite(explicit) ? explicit : index;
}

export function adaptCommittedLocalObjectToDocumentSceneNode(item, options = {}) {
  const kind = normalizedKind(item);
  if (!kind || !item?.id) return null;
  if (options.pageId && String(item.pageId || '') !== String(options.pageId)) return null;

  const sceneKey = sceneNodeKey('local', item.id);
  let fallbackBounds = null;
  let sourceNode = null;
  if (kind === 'line') {
    sourceNode = lineSourceNode(item, sceneKey, options);
    if (!sourceNode) return null;
    fallbackBounds = nativeLineWorldBounds(
      sourceNode,
      Math.max(nonNegativeNumber(sourceNode.strokeWeight, 1), 0.01),
    );
  } else {
    fallbackBounds = rectangularBounds(item, kind);
    const suppliedBounds = typeof options.resolveWorldBounds === 'function'
      ? options.resolveWorldBounds(item, sceneKey)
      : options.worldBounds;
    const geometry = normalizedBounds(suppliedBounds, fallbackBounds);
    if (!geometry) return null;
    sourceNode = kind === 'text'
      ? textSourceNode(item, sceneKey, geometry, options)
      : commonSourceNode(item, kind, sceneKey, geometry, options);
    if (kind === 'frame' || kind === 'rectangle') {
      Object.assign(sourceNode, cornerGeometry(item));
    }
  }

  const suppliedBounds = typeof options.resolveWorldBounds === 'function'
    ? options.resolveWorldBounds(item, sceneKey)
    : options.worldBounds;
  const worldBounds = normalizedBounds(suppliedBounds, fallbackBounds);
  if (!worldBounds) return null;
  const sortOrder = resolvedSortOrder(item, finiteNumber(options.index, 0), sceneKey, options);
  return {
    id: `renderable:${sceneKey}`,
    sceneKey,
    sourceOwner: 'local',
    sourceLocalObjectId: String(item.id),
    parentId: sourceNode.parentId,
    parentOwner: sourceNode.parentOwner,
    parentSceneKey: sourceNode.parentSceneKey,
    parentPosition: sourceNode.parentPosition,
    sourceId: sceneKey,
    interactionSourceId: sceneKey,
    sourceNode,
    renderClass: renderClassForKind(kind),
    sortOrder,
    worldBounds,
    visibleWorldBounds: { ...worldBounds },
  };
}

export function adaptCommittedLocalObjectsToDocumentSceneNodes(items, options = {}) {
  return (Array.isArray(items) ? items : [])
    .map((item, index) => adaptCommittedLocalObjectToDocumentSceneNode(item, {
      ...options,
      index,
      sortOrder: undefined,
    }))
    .filter(Boolean)
    .sort((left, right) => left.sortOrder - right.sortOrder);
}

export const COMMITTED_LOCAL_DOCUMENT_SCENE_KINDS = Object.freeze([...SUPPORTED_KINDS]);

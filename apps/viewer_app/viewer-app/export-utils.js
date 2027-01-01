import {
  LOCAL_EXPORT_MAX_DIMENSION,
  LOCAL_EXPORT_MAX_PIXELS,
} from './editor-constants.js';

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

export function sanitizeDownloadFilename(value, fallback = 'frame') {
  const token = String(value || '').trim().replace(/[^a-zA-Z0-9._-]/g, '_');
  return token || fallback;
}

export function triggerBlobDownload(blob, filename) {
  if (!blob) {
    return false;
  }
  let url = '';
  let anchor = null;
  try {
    url = URL.createObjectURL(blob);
    anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch (error) {
    anchor?.remove?.();
    if (url) URL.revokeObjectURL(url);
    console.warn('viewer: browser download could not be started', error);
    return false;
  }
}

export function localExportScaleValue(value) {
  const scale = Number(value);
  return Number.isFinite(scale) && scale > 0 ? clamp(scale, 0.01, 64) : 1;
}

export function localExportPixelSize(width, height, scale = 1) {
  const rawWidth = Math.max(Number(width) || 0, 0);
  const rawHeight = Math.max(Number(height) || 0, 0);
  const rawScale = localExportScaleValue(scale);
  if (!(rawWidth > 0) || !(rawHeight > 0)) {
    return null;
  }
  let pixelWidth = Math.max(Math.round(rawWidth * rawScale), 1);
  let pixelHeight = Math.max(Math.round(rawHeight * rawScale), 1);
  const dimensionClamp = Math.min(
    1,
    LOCAL_EXPORT_MAX_DIMENSION / Math.max(pixelWidth, pixelHeight, 1),
    Math.sqrt(LOCAL_EXPORT_MAX_PIXELS / Math.max(pixelWidth * pixelHeight, 1)),
  );
  if (dimensionClamp < 1) {
    pixelWidth = Math.max(Math.floor(pixelWidth * dimensionClamp), 1);
    pixelHeight = Math.max(Math.floor(pixelHeight * dimensionClamp), 1);
  }
  return {
    width: pixelWidth,
    height: pixelHeight,
    clamped: dimensionClamp < 1,
  };
}

export function exportSettingWithFormat(setting = {}, format = 'PNG') {
  const normalizedFormat = String(format || 'PNG').trim().toUpperCase();
  const next = {
    ...setting,
    format: ['PNG', 'JPG', 'SVG', 'PDF'].includes(normalizedFormat) ? normalizedFormat : 'PNG',
  };
  if (next.format === 'SVG' || next.format === 'PDF') {
    delete next.constraint;
    next.constraintMode = 'scale';
    next.constraintValue = 1;
    if (next.rawConstraint && typeof next.rawConstraint === 'object') {
      next.rawConstraint = {
        ...next.rawConstraint,
        type: 'CONTENT_SCALE',
        value: 1,
      };
    }
  }
  return next;
}

export function resolveExportSettingsOwner(node, options = {}) {
  if (!node) {
    return null;
  }
  const getNodeById = typeof options.getNodeById === 'function'
    ? options.getNodeById
    : () => null;
  const supportsExportSettings = typeof options.supportsExportSettings === 'function'
    ? options.supportsExportSettings
    : () => false;
  if (String(node.nativeToolKind || '').trim() || supportsExportSettings(node)) {
    return node;
  }

  let current = node;
  let fallback = supportsExportSettings(node) ? node : null;
  while (current) {
    if (Array.isArray(current.exportSettings) && current.exportSettings.length) {
      return current;
    }
    if (!fallback && supportsExportSettings(current)) {
      fallback = current;
    }
    current = current.parentId ? getNodeById(current.parentId) : null;
  }
  return fallback;
}

export function exportSceneNodesWithFrameBackgroundVisibility(sceneNodes = []) {
  return (Array.isArray(sceneNodes) ? sceneNodes : []).map((sceneNode) => {
    const node = sceneNode?.sourceNode || sceneNode;
    if (
      !node
      || String(node.type || '').toUpperCase() !== 'FRAME'
      || node.backgroundVisible !== false
      || !Array.isArray(node.fills)
      || !node.fills.length
    ) {
      return sceneNode;
    }
    const exportNode = {
      ...node,
      fills: [],
    };
    return sceneNode?.sourceNode
      ? {
          ...sceneNode,
          sourceNode: exportNode,
        }
      : exportNode;
  });
}

export function exportSceneNodesForTarget(
  sceneNodes = [],
  targetNodeIds = [],
  {
    ignoreOverlappingLayers = true,
    nodeIsDescendantOf = () => false,
  } = {},
) {
  const nodes = Array.isArray(sceneNodes) ? sceneNodes : [];
  const rootIds = [...new Set(Array.from(targetNodeIds || [])
    .map((nodeId) => String(nodeId || ''))
    .filter(Boolean))];
  if (!rootIds.length || ignoreOverlappingLayers === false) {
    return nodes;
  }
  return nodes.filter((sceneNode) => {
    const node = sceneNode?.sourceNode || sceneNode;
    return !!node && rootIds.some((rootId) => (
      String(node.id || '') === rootId || nodeIsDescendantOf(node, rootId)
    ));
  });
}

const MAX_CLIPBOARD_TEXT_BYTES = 64 * 1024 * 1024;
const MAX_CLIPBOARD_NODES = 100_000;
const MAX_CLIPBOARD_OBJECTS = 500_000;
const MAX_CLIPBOARD_DEPTH = 96;
const BLOCKED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function clipboardValueIsStructurallySafe(value) {
  const stack = [{ value, depth: 0 }];
  const seen = new Set();
  let objectCount = 0;

  while (stack.length) {
    const current = stack.pop();
    if (!current?.value || typeof current.value !== 'object') continue;
    if (seen.has(current.value)) continue;
    seen.add(current.value);
    objectCount += 1;
    if (objectCount > MAX_CLIPBOARD_OBJECTS || current.depth > MAX_CLIPBOARD_DEPTH) {
      return false;
    }
    if (!Array.isArray(current.value)) {
      const keys = Object.keys(current.value);
      if (keys.some((key) => BLOCKED_OBJECT_KEYS.has(key))) {
        return false;
      }
    }
    for (const child of Object.values(current.value)) {
      if (child && typeof child === 'object') {
        stack.push({ value: child, depth: current.depth + 1 });
      }
    }
  }
  return true;
}

function clipboardAssetUrlIsSafe(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > MAX_CLIPBOARD_TEXT_BYTES) {
    return false;
  }
  try {
    return ['http:', 'https:', 'blob:', 'data:'].includes(new URL(rawUrl).protocol);
  } catch (_) {
    return false;
  }
}

function validViewerClipboardDependencies(dependencies) {
  if (dependencies == null) return true;
  if (typeof dependencies !== 'object' || Array.isArray(dependencies)) return false;
  const components = dependencies.components == null ? [] : dependencies.components;
  const styles = dependencies.styles == null ? [] : dependencies.styles;
  if (!Array.isArray(components) || !Array.isArray(styles)) return false;
  if (components.length + styles.length > MAX_CLIPBOARD_NODES) return false;

  const dependencyIds = new Set();
  for (const node of [...components, ...styles]) {
    const nodeId = typeof node?.id === 'string' ? node.id.trim() : '';
    if (
      !nodeId
      || dependencyIds.has(nodeId)
      || String(node?.type || '').toUpperCase() === 'PAGE'
    ) {
      return false;
    }
    dependencyIds.add(nodeId);
  }
  if (styles.some((style) => !String(style?.styleType || '').trim())) return false;

  const componentIds = new Set(components.map((node) => node.id));
  const componentRoots = dependencies.component_root_ids == null
    ? []
    : dependencies.component_root_ids;
  if (!Array.isArray(componentRoots)) return false;
  const rootIds = new Set();
  for (const rootId of componentRoots) {
    if (
      typeof rootId !== 'string'
      || !componentIds.has(rootId)
      || rootIds.has(rootId)
    ) {
      return false;
    }
    rootIds.add(rootId);
  }

  const imageMap = dependencies.image_map == null ? {} : dependencies.image_map;
  if (!imageMap || typeof imageMap !== 'object' || Array.isArray(imageMap)) return false;
  for (const [imageRef, imageUrl] of Object.entries(imageMap)) {
    if (!imageRef || !clipboardAssetUrlIsSafe(imageUrl)) return false;
  }
  return true;
}

export function validViewerClipboardPayload(payload, clipboardKey) {
  if (
    !payload
    || typeof payload !== 'object'
    || Array.isArray(payload)
    || payload[clipboardKey] !== '1'
    || !Array.isArray(payload.nodes)
    || !payload.nodes.length
    || payload.nodes.length > MAX_CLIPBOARD_NODES
    || !Array.isArray(payload.root_ids)
    || !payload.root_ids.length
    || payload.root_ids.length > payload.nodes.length
    || !clipboardValueIsStructurallySafe(payload)
    || !validViewerClipboardDependencies(payload.dependencies)
  ) {
    return false;
  }
  if (payload.version != null && String(payload.version) !== '1') {
    return false;
  }
  if (payload.operation != null && !['copy', 'cut'].includes(payload.operation)) {
    return false;
  }

  const nodeIds = new Set();
  for (const node of payload.nodes) {
    const nodeId = typeof node?.id === 'string' ? node.id.trim() : '';
    if (
      !nodeId
      || nodeIds.has(nodeId)
      || String(node?.type || '').toUpperCase() === 'PAGE'
    ) {
      return false;
    }
    nodeIds.add(nodeId);
  }

  const rootIds = new Set();
  for (const rawRootId of payload.root_ids) {
    const rootId = typeof rawRootId === 'string' ? rawRootId.trim() : '';
    if (!rootId || rootIds.has(rootId) || !nodeIds.has(rootId)) {
      return false;
    }
    rootIds.add(rootId);
  }

  const parentById = new Map();
  for (const node of payload.nodes) {
    const parentId = typeof node.parentId === 'string' ? node.parentId : '';
    if (!rootIds.has(node.id) && (!parentId || !nodeIds.has(parentId))) {
      return false;
    }
    parentById.set(node.id, parentId);
  }

  for (const nodeId of nodeIds) {
    const ancestry = new Set();
    let currentId = nodeId;
    while (nodeIds.has(currentId)) {
      if (ancestry.has(currentId)) {
        return false;
      }
      ancestry.add(currentId);
      currentId = parentById.get(currentId) || '';
    }
  }
  return true;
}

export function parseViewerClipboardPayloadText(rawText, clipboardKey) {
  if (
    typeof rawText !== 'string'
    || !rawText.trim()
    || rawText.length > MAX_CLIPBOARD_TEXT_BYTES
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(rawText);
    return validViewerClipboardPayload(parsed, clipboardKey) ? parsed : null;
  } catch (_) {
    return null;
  }
}

export function viewerClipboardPayloadHtml(payload, clipboardKey) {
  if (!validViewerClipboardPayload(payload, clipboardKey)) return '';
  return `<meta charset="utf-8"><span data-figmig-clipboard="${encodeURIComponent(JSON.stringify(payload))}"></span>`;
}

export function parseViewerClipboardPayloadHtml(rawHtml, clipboardKey) {
  if (
    typeof rawHtml !== 'string'
    || !rawHtml
    || rawHtml.length > MAX_CLIPBOARD_TEXT_BYTES
  ) {
    return null;
  }
  const match = rawHtml.match(/\bdata-figmig-clipboard="([^"]+)"/i);
  if (!match) return null;
  try {
    return parseViewerClipboardPayloadText(decodeURIComponent(match[1]), clipboardKey);
  } catch (_) {
    return null;
  }
}

export function nativeFrameCreationParentId(pointParentId, extentParentId, options = {}) {
  const nodeById = options.nodeById;
  const isAutoLayout = typeof options.isAutoLayout === 'function'
    ? options.isAutoLayout
    : () => false;
  const pageId = String(options.pageId || '');
  const initialId = String(pointParentId || extentParentId || pageId || '');
  const boundaryId = String(extentParentId || pageId || initialId);
  if (!initialId || initialId === pageId) {
    return boundaryId || initialId;
  }

  let currentId = initialId;
  let sharedAutoLayoutId = '';
  const visited = new Set();
  while (currentId && currentId !== pageId && !visited.has(currentId)) {
    visited.add(currentId);
    const current = nodeById?.get?.(currentId) || null;
    if (!current) {
      break;
    }
    if (isAutoLayout(current)) {
      sharedAutoLayoutId = currentId;
    }
    if (currentId === boundaryId) {
      break;
    }
    currentId = String(current.parentId || '');
  }

  return sharedAutoLayoutId || boundaryId || initialId;
}

import { autoLayoutIsActive } from './auto-layout-advanced-utils.js';

export function layerTreeSceneOrder(ids) {
  return Array.isArray(ids) ? ids.slice() : [];
}

export function layerTreeSceneOrderFromPageRoots(ids) {
  return Array.isArray(ids) ? ids.slice().reverse() : [];
}

export function layerTreeSceneIndexForStoredSibling(index, siblingCount, pageRoot = false) {
  const normalizedIndex = Math.max(Number(index) || 0, 0);
  if (!pageRoot) {
    return normalizedIndex;
  }
  return Math.max((Math.max(Number(siblingCount) || 0, 0) - 1) - normalizedIndex, 0);
}

export function layerTreeDisplayOrder(ids) {
  return Array.isArray(ids) ? ids.slice().reverse() : [];
}

export function layerTreeDisplayOrderForParent(ids, parentRecord = null) {
  return autoLayoutIsActive(parentRecord)
    ? layerTreeSceneOrder(ids)
    : layerTreeDisplayOrder(ids);
}

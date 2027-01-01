const LAYER_TREE_SELECTION_PARAM = 'layer';
const FIGMA_NUMERIC_LOCATION_ID = /^I?\d+[:-]\d+(?:;\d+[:-]\d+)*$/;

export function normalizeViewerLocationId(value) {
  const raw = String(value || '').trim();
  return FIGMA_NUMERIC_LOCATION_ID.test(raw) ? raw.replace(/-/g, ':') : raw;
}

export function viewerLocationIdForUrl(value) {
  const raw = String(value || '').trim();
  return FIGMA_NUMERIC_LOCATION_ID.test(raw) ? raw.replace(/:/g, '-') : raw;
}

export function readViewerLayerTreeSelection(params) {
  return String(params?.get?.(LAYER_TREE_SELECTION_PARAM) || '').trim();
}

export function syncViewerLayerTreeSelection(params, selection = {}) {
  const selectedId = String(selection.selectedId || '').trim();
  const selectedLayerTreeId = String(selection.selectedLayerTreeId || '').trim();
  if (
    selection.targetKind === 'doc'
    && selectedId
    && selectedLayerTreeId
    && selectedLayerTreeId !== selectedId
  ) {
    params.set(LAYER_TREE_SELECTION_PARAM, selectedLayerTreeId);
  } else {
    params.delete(LAYER_TREE_SELECTION_PARAM);
  }
  return params;
}

export function resolveViewerLayerTreeSelection({
  layerTree,
  requestedLayerTreeId,
  selectedId,
} = {}) {
  const requestedId = String(requestedLayerTreeId || '').trim();
  const fallbackId = String(selectedId || '').trim();
  if (!requestedId || !fallbackId) {
    return fallbackId;
  }
  const layerNode = layerTree?.byId?.get?.(requestedId) || null;
  if (!layerNode || layerNode.layerSelectionKind === 'local') {
    return fallbackId;
  }
  const selectionTargetId = String(layerNode.layerSelectionTargetId || layerNode.id || '').trim();
  return selectionTargetId === fallbackId ? requestedId : fallbackId;
}

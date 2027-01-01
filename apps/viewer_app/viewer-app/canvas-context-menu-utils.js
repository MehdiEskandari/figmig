export const CANVAS_CONTEXT_MENU_TARGET = Object.freeze({
  NATIVE: 'native',
  SELECTION: 'selection',
  CANVAS: 'canvas',
  DIRECT_SELECTION: 'direct-selection',
  NONE: 'none',
});

export function normalizeCanvasSelectLayerCandidates(candidates = []) {
  const seen = new Set();
  const normalized = [];
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const id = String(candidate?.id || '');
    if (!id || seen.has(id) || candidate?.visible === false) {
      continue;
    }
    seen.add(id);
    normalized.push({
      id,
      label: String(candidate?.name || candidate?.type || 'Untitled layer').trim() || 'Untitled layer',
      locked: candidate?.locked === true,
    });
  }
  return normalized;
}

export function resolveCanvasContextMenuTarget(options = {}) {
  const button = Number(options.button);
  const primaryModifier = options.primaryModifier === true;
  const editableTarget = options.editableTarget === true;
  const moveToolReady = options.moveToolReady !== false;
  const selectedNodeId = String(options.selectedNodeId || '');
  const directNodeId = String(options.directNodeId || '');

  if (!primaryModifier && (editableTarget || button === 0)) {
    return { kind: CANVAS_CONTEXT_MENU_TARGET.NATIVE, nodeId: '' };
  }
  if (!primaryModifier) {
    return selectedNodeId
      ? { kind: CANVAS_CONTEXT_MENU_TARGET.SELECTION, nodeId: selectedNodeId }
      : { kind: CANVAS_CONTEXT_MENU_TARGET.CANVAS, nodeId: '' };
  }
  if (button === 0 || !moveToolReady || !directNodeId) {
    return { kind: CANVAS_CONTEXT_MENU_TARGET.NONE, nodeId: '' };
  }
  return {
    kind: CANVAS_CONTEXT_MENU_TARGET.DIRECT_SELECTION,
    nodeId: directNodeId,
  };
}

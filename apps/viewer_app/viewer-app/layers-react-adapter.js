// The document model, native selection and hierarchy mutations stay authoritative.
// This boundary accepts UI metadata and measured row rectangles, never HTML or nodes.
const bridgeMethods = [
  'connectLayers', 'publishLayersTree', 'publishLayersSelection', 'publishLayersFields',
  'isLayersActive', 'hasExpandedLayer', 'changeLayerDisclosure', 'restoreLayerDisclosure',
  'serializeLayerDisclosure', 'pruneLayerDisclosurePages', 'beginLayerRename', 'cancelLayerRename',
  'isLayerRenaming', 'isLayersDragging', 'cancelLayersDrag',
];
export function createLayersReactAdapter({
  getContext, projectTree, getSelection, getCapabilities, runCommand, getDragIds, resolveDrop,
  persistDisclosure, treePublished, focusCanvas, revealConsumed,
  editorUi = globalThis.window?.FigmigEditorUI,
}) {
  if (!editorUi || bridgeMethods.some(name => typeof editorUi[name] !== 'function')) {
    throw new Error('Editor interface could not load. Refresh the page.');
  }
  const current = expected => {
    const context = getContext();
    return !!context.active && context.scopeKey === expected?.scopeKey && context.pageId === expected?.pageId
      && (context.mode || 'layers') === (expected?.mode || 'layers');
  };
  const capabilities = id => typeof id === 'string' && id ? getCapabilities(id) : null;
  const validIds = ids => Array.isArray(ids) && ids.length > 0 && ids.every(id => capabilities(id)?.canDrag);
  const targetValid = target => !!target && typeof target.rowId === 'string' && !!capabilities(target.rowId)
    && typeof target.parentKey === 'string' && Number.isInteger(target.index) && target.index >= 0
    && Number.isFinite(target.depth) && target.depth >= 0 && ['before', 'after', 'inside'].includes(target.placement);
  editorUi.connectLayers({
    context: getContext,
    tree: expandedIds => projectTree(expandedIds),
    selection: getSelection,
    run(command, expected) {
      if (!current(expected) || !command) return false;
      let allowed = false;
      switch (command.type) {
        case 'select': allowed = !!capabilities(command.id); break;
        case 'rename': allowed = !!capabilities(command.id)?.canRename && typeof command.name === 'string'; break;
        case 'visibility': allowed = !!capabilities(command.id)?.canChangeVisibility; break;
        case 'lock': allowed = !!capabilities(command.id)?.canLock; break;
        case 'hover': allowed = command.id === null || !!capabilities(command.id); break;
        case 'context-menu': allowed = !!capabilities(command.id) && Number.isFinite(command.x) && Number.isFinite(command.y); break;
        case 'navigate': allowed = typeof command.command === 'string' && typeof command.key === 'string'; break;
        case 'reparent': allowed = validIds(command.ids) && command.ids.includes(command.primaryId) && targetValid(command.target); break;
        default: return false;
      }
      // Recheck after live membership resolution, which can retire the document context.
      return !!allowed && current(expected) && runCommand(command, expected) === true;
    },
    dragIds(id, expected) {
      if (!current(expected) || !capabilities(id)?.canDrag) return [];
      const ids = getDragIds(id);
      return validIds(ids) && ids.includes(id) && current(expected) ? [...new Set(ids)] : [];
    },
    resolveDrop(ids, pointer, rows, expected) {
      if (!current(expected) || !validIds(ids) || !Number.isFinite(pointer?.x) || !Number.isFinite(pointer?.y)) return null;
      const target = resolveDrop(ids, pointer, rows);
      return targetValid(target) && current(expected) ? { ...target } : null;
    },
    persistDisclosure, treePublished, focusCanvas, revealConsumed,
  });
  return {
    publishLayersTree: () => editorUi.publishLayersTree(),
    publishLayersSelection: () => editorUi.publishLayersSelection(),
    publishLayersFields: (patches, options) => editorUi.publishLayersFields(patches, options),
    isLayersActive: () => editorUi.isLayersActive(),
    hasExpandedLayer: (pageId, id) => editorUi.hasExpandedLayer(pageId, id),
    changeLayerDisclosure: (change, options) => editorUi.changeLayerDisclosure(change, options),
    restoreLayerDisclosure: entries => editorUi.restoreLayerDisclosure(entries),
    serializeLayerDisclosure: () => editorUi.serializeLayerDisclosure(),
    pruneLayerDisclosurePages: ids => editorUi.pruneLayerDisclosurePages(ids),
    beginLayerRename: id => editorUi.beginLayerRename(id),
    cancelLayerRename: () => editorUi.cancelLayerRename(),
    isLayerRenaming: () => editorUi.isLayerRenaming(),
    isLayersDragging: () => editorUi.isLayersDragging(),
    cancelLayersDrag: () => editorUi.cancelLayersDrag(),
  };
}

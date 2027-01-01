// The engine supplies command eligibility and checked values; React/Zustand
// owns menu markup, visibility, nested navigation, placement, and focus.
export function createSidebarMainMenuUtils({
  state,
  el,
  SIDEBAR_MAIN_SUBMENUS,
  SIDEBAR_MAIN_NESTED_SUBMENUS,
  SIDEBAR_MAIN_MENU_HINTS = {},
  SIDEBAR_MAIN_MENU_READONLY_HINT = 'This mirrored menu is read-only in the local viewer for now.',
  canArrangeSelectionMode,
  sidebarPositionRootCount,
  sidebarObjectCommands,
  canApplyBooleanOperation,
  canJoinVectorSelection,
  canDeleteAndHealVectorSelection,
  canSplitVectorSelection,
  canSimplifyVectorSelection,
  canOffsetVectorSelection,
  canPasteOverSelection,
  canEditSelection,
  sidebarSelectionCommand,
  canEditSelectedText,
  canPlaceMedia,
  canUndoHistory,
  canRedoHistory,
  userVisiblePages,
  selectedNode,
  closeContextMenu,
  closeZoomMenu,
  closePrototypeViewMenu,
  closeProfileMenu,
  closeSidebarProjectMenu,
  closeActiveDesignFlyouts,
  runSidebarMainItemAction,
  flashToolHint,
  navigateToFiles = () => { window.location.href = '/files/'; },
  editorUi = window.FigmigEditorUI,
}) {
  if (!editorUi) throw new Error('Editor interface could not load. Refresh the page.');
  function sidebarMainMenuActionCheckedState(action) {
    switch (action) {
      case 'view.toggle-layout-guides':
        return !!state.showLayoutGuides;
      case 'view.toggle-multiplayer-cursors':
        return !!state.showMultiplayerCursors;
      case 'view.panel.toggle-variables':
        return !!state.variablesManagerOpen;
      case 'view.toggle-pixel-grid':
        return !!state.showPixelGrid;
      case 'view.toggle-rulers':
        return !!state.showRulers;
      case 'view.toggle-comments':
        return !!state.showComments;
      case 'view.toggle-annotations':
        return state.showAnnotations !== false;
      case 'view.toggle-property-labels':
        return !!state.showPropertyLabels;
      case 'view.outline-show':
        return !!state.showOutlines;
      case 'view.outline-hidden-layers':
        return !!state.outlinesIncludeHiddenLayers;
      case 'view.outline-object-bounds':
        return !!state.outlinesIncludeObjectBounds;
      case 'preferences.toggle-snap-geometry':
        return !!state.snapToGeometry;
      case 'preferences.toggle-snap-objects':
        return !!state.snapToObjects;
      case 'preferences.toggle-snap-pixel-grid':
        return !!state.snapToPixelGrid;
      case 'preferences.toggle-highlight-layers-on-hover':
        return state.highlightLayersOnHover !== false;
      case 'preferences.toggle-show-dimensions':
        return !!state.showDimensionsOnObjects;
      case 'preferences.toggle-flip-objects-while-resizing':
        return state.flipObjectsWhileResizing !== false;
      default:
        return null;
    }
  }

  function sidebarMainMenuActionDisabledState(action, positionRoots) {
    switch (action) {
      case 'history.undo':
        return typeof canUndoHistory !== 'function' || !canUndoHistory();
      case 'history.redo':
        return typeof canRedoHistory !== 'function' || !canRedoHistory();
      case 'selection.align-left':
      case 'selection.align-h-center':
      case 'selection.align-right':
      case 'selection.align-top':
      case 'selection.align-v-center':
      case 'selection.align-bottom':
        return positionRoots < 1;
      case 'layout.distribute-horizontal':
      case 'layout.distribute-vertical':
      case 'layout.tidy':
        return positionRoots < 3;
      case 'arrange.bring-forward':
        return !canArrangeSelectionMode('bring-forward');
      case 'arrange.send-backward':
        return !canArrangeSelectionMode('send-backward');
      case 'arrange.bring-to-front':
        return !canArrangeSelectionMode('bring-to-front');
      case 'arrange.send-to-back':
        return !canArrangeSelectionMode('send-to-back');
      case 'boolean.union':
      case 'boolean.subtract':
      case 'boolean.intersect':
      case 'boolean.exclude':
        return !canApplyBooleanOperation(action.replace('boolean.', ''));
      case 'vector.join-selection':
      case 'vector.smooth-join-selection':
        return typeof canJoinVectorSelection !== 'function' || !canJoinVectorSelection();
      case 'vector.delete-heal-points':
        return typeof canDeleteAndHealVectorSelection !== 'function' || !canDeleteAndHealVectorSelection();
      case 'vector.split':
        return typeof canSplitVectorSelection !== 'function' || !canSplitVectorSelection();
      case 'vector.simplify':
        return typeof canSimplifyVectorSelection !== 'function' || !canSimplifyVectorSelection();
      case 'vector.offset':
        return typeof canOffsetVectorSelection !== 'function' || !canOffsetVectorSelection();
      case 'shape.image':
        return !canPlaceMedia?.();
      case 'tool.pick-color':
        return !!state.activeLocalObjectId || !canEditSelection?.();
      case 'selection.paste-properties':
        return !canEditSelection?.();
      case 'copy-as-code-css':
      case 'copy-as-code-css-all':
      case 'selection.select-matching':
        return !selectedNode() || !!state.activeLocalObjectId;
      case 'selection.deselect':
      case 'selection.copy-properties':
      case 'clipboard.copy-as-svg':
      case 'clipboard.copy-as-png':
        return !selectedNode() && !state.activeLocalObjectId;
      case 'clipboard.paste-over-selection':
        return typeof canPasteOverSelection !== 'function' || !canPasteOverSelection();
      case 'view.zoom-selection':
        return !selectedNode();
      case 'view.previous-page': {
        const pages = userVisiblePages();
        const index = pages.findIndex((page) => page.id === state.pageId);
        return index <= 0;
      }
      case 'view.next-page': {
        const pages = userVisiblePages();
        const index = pages.findIndex((page) => page.id === state.pageId);
        return index === -1 || index >= pages.length - 1;
      }
      default:
        return null;
    }
  }

  function resolvedSidebarMainMenuItem(item, textEditable, positionRoots, objectCommands) {
    if (!item || item === 'separator') {
      return item;
    }
    if (item.objectSelection) {
      return { ...item, disabled: !objectCommands?.has(item.action) };
    }
    if (item.action === 'selection.delete' || item.action === 'selection.duplicate') {
      const command = sidebarSelectionCommand?.(item.action);
      return { ...item, action: command || item.action, disabled: !command };
    }
    const resolved = { ...item };
    const checked = resolved.action ? sidebarMainMenuActionCheckedState(resolved.action) : null;
    if (typeof checked === 'boolean') {
      resolved.checked = checked;
    }
    const disabled = resolved.action?.startsWith('text.')
      ? !textEditable
      : resolved.action ? sidebarMainMenuActionDisabledState(resolved.action, positionRoots) : null;
    if (typeof disabled === 'boolean') {
      resolved.disabled = disabled;
    }
    return resolved;
  }

  function resolvedMenus(source, textEditable, positionRoots, objectCommands) {
    return Object.fromEntries(Object.entries(source).map(([key, config]) => [key, {
      label: config.label,
      width: config.width,
      items: config.items.map(item => resolvedSidebarMainMenuItem(item, textEditable, positionRoots, objectCommands)),
    }]));
  }

  editorUi.connectMainMenu({
    snapshot() {
      const textEditable = canEditSelectedText?.() === true;
      const positionRoots = sidebarPositionRootCount?.() ?? 0;
      const objectCommands = sidebarObjectCommands?.();
      return {
        submenus: resolvedMenus(SIDEBAR_MAIN_SUBMENUS, textEditable, positionRoots, objectCommands),
        nestedSubmenus: resolvedMenus(SIDEBAR_MAIN_NESTED_SUBMENUS, textEditable, positionRoots, objectCommands),
      };
    },
    resolveAnchor(preferred) {
      const triggers = {
        'left-rail': el.sidebarLeftRailMainMenuTrigger,
        header: el.sidebarMainMenuTrigger,
      };
      if (triggers[preferred]?.offsetParent) return preferred;
      return ['left-rail', 'header'].find(anchor => triggers[anchor]?.offsetParent) || null;
    },
    closeOtherMenus() {
      closeContextMenu();
      closeZoomMenu({ restoreInput: true });
      closePrototypeViewMenu();
      closeProfileMenu();
      closeSidebarProjectMenu();
      closeActiveDesignFlyouts();
    },
    dispatch({ scope, action, label }) {
      if (scope === 'main') {
        if (action === 'back-to-files') navigateToFiles();
        else if (action === 'quick-actions') runSidebarMainItemAction('quick-actions');
        else if (action === 'libraries') runSidebarMainItemAction('view.panel.libraries');
        else flashToolHint(SIDEBAR_MAIN_MENU_HINTS[action] || SIDEBAR_MAIN_MENU_READONLY_HINT, 1600);
      } else if (action) runSidebarMainItemAction(action);
      else flashToolHint(`${label} is mirrored for parity only right now.`, 1600);
    },
  });

  return {
    renderSidebarMainMenu: () => editorUi.publishMainMenu(),
    closeSidebarMainMenu: (options = {}) => editorUi.closeMainMenu(options),
  };
}

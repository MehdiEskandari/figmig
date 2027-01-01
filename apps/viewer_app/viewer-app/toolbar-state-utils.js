export function createToolbarStateUtils({
  state,
  closeToolbarMenus,
  TOOLBAR_GROUP_CONFIG,
  MOVE_TOOL_CONFIG,
  FRAME_TOOL_CONFIG,
  SHAPE_TOOL_CONFIG,
  PEN_TOOL_CONFIG,
  TYPE_TOOL_CONFIG,
  QUICK_TOOL_CONFIG,
}) {
  function currentToolbarGroupValue(groupKey) {
    const group = TOOLBAR_GROUP_CONFIG[groupKey];
    if (!group) {
      return '';
    }
    const currentValue = state[group.stateKey];
    return group.items[currentValue] ? currentValue : group.defaultItem;
  }

  function currentToolbarGroupItem(groupKey) {
    const group = TOOLBAR_GROUP_CONFIG[groupKey];
    if (!group) {
      return null;
    }
    return group.items[currentToolbarGroupValue(groupKey)] || null;
  }

  function currentMoveTool() {
    return currentToolbarGroupItem('move') || MOVE_TOOL_CONFIG.move;
  }

  function currentFrameTool() {
    return currentToolbarGroupItem('frame') || FRAME_TOOL_CONFIG.frame;
  }

  function currentShapeTool() {
    return currentToolbarGroupItem('shape') || SHAPE_TOOL_CONFIG.rectangle;
  }

  function currentPenTool() {
    return currentToolbarGroupItem('pen') || PEN_TOOL_CONFIG.pen;
  }

  function currentTypeTool() {
    return currentToolbarGroupItem('text') || TYPE_TOOL_CONFIG.text;
  }

  function currentDrawToolLabel() {
    const labels = {
      pen: 'Pen',
      brush: 'Brush',
      pencil: 'Pencil',
    };
    return labels[state.activeDrawTool] || '';
  }

  function currentActiveToolbarItem() {
    if (state.activeToolbarMode === 'illustration' && state.activeTool === 'pen' && state.activeDrawTool) {
      return {
        label: currentDrawToolLabel(),
        shortcut: '',
      };
    }
    if (state.activeTool === 'move') {
      return currentMoveTool();
    }
    if (state.activeTool === 'frame') {
      return currentFrameTool();
    }
    if (state.activeTool === 'shape') {
      return currentShapeTool();
    }
    if (state.activeTool === 'pen') {
      return currentPenTool();
    }
    if (state.activeTool === 'text') {
      return currentTypeTool();
    }
    return QUICK_TOOL_CONFIG[state.activeTool] || null;
  }

  function returnToMoveToolAfterCreation() {
    state.activeTool = 'move';
    state.activeMoveTool = 'move';
    state.localVectorEditObjectId = null;
    state.localVectorEditCompanionObjectIds = [];
    state.activeVectorEditTool = 'move';

    state.vectorLasso = null;
    closeToolbarMenus();
  }

  return {
    currentToolbarGroupValue,
    currentToolbarGroupItem,
    currentMoveTool,
    currentFrameTool,
    currentShapeTool,
    currentPenTool,
    currentTypeTool,
    currentDrawToolLabel,
    currentActiveToolbarItem,
    returnToMoveToolAfterCreation,
  };
}

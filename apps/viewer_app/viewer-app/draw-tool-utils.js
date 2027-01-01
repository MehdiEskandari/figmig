export function createDrawToolUtils({
  state,
  roundMetric,
  getActiveDrawStrokeSize,
  getActiveBrushPreset,
  getPencilPresetById,
  defaultPencilPresetId,
  pencilPresets,
}) {
  function drawToolStrokeWeight(drawTool) {
    if (drawTool === 'brush') {
      const preset = getActiveBrushPreset();
      return roundMetric(
        getActiveDrawStrokeSize('brush') * Math.max(Number(preset?.weightMultiplier) || 1, 0.1),
        2,
      );
    }
    if (drawTool === 'pencil') {
      return getActiveDrawStrokeSize('pencil');
    }
    return getActiveDrawStrokeSize('pen');
  }

  function pencilPresetById(presetId) {
    return getPencilPresetById(presetId)
      || getPencilPresetById(defaultPencilPresetId)
      || pencilPresets[0];
  }

  function drawPencilPresetVector(presetId) {
    const library = globalThis?.window?.FIGMA_DRAW_PENCIL_PRESET_VECTORS || {};
    return library[presetId] || library[defaultPencilPresetId] || null;
  }

  function drawToolMinimumPointDistance(drawTool) {
    if (drawTool === 'brush') {
      return 1.8;
    }
    if (drawTool === 'pencil') {
      const preset = pencilPresetById(state.draftObject?.pencilPreset || state.drawPencilPreset);
      return preset?.pointDistance || 1.2;
    }
    return 0.8;
  }

  function activeCanvasFreehandTool() {
    if (state.activeTool !== 'pen') {
      return '';
    }
    if (state.activeToolbarMode === 'illustration' && isDrawTool(state.activeDrawTool)) {
      return state.activeDrawTool;
    }
    if (state.activeToolbarMode === 'design' && state.activePenTool === 'pencil') {
      return 'pencil';
    }
    return '';
  }

  function activeDrawToolIsFreehand() {
    return !!activeCanvasFreehandTool();
  }

  function activeDrawToolShowsSizeCursorRing() {
    return activeDrawToolIsFreehand();
  }

  function isDrawModeSidebar() {
    return state.activeToolbarMode === 'illustration'
      && isDrawTool(state.activeDrawTool);
  }

  function isDrawTool(value) {
    return value === 'pen' || value === 'brush' || value === 'pencil';
  }

  return {
    drawToolStrokeWeight,
    pencilPresetById,
    drawPencilPresetVector,
    drawToolMinimumPointDistance,
    activeCanvasFreehandTool,
    activeDrawToolIsFreehand,
    activeDrawToolShowsSizeCursorRing,
    isDrawModeSidebar,
  };
}

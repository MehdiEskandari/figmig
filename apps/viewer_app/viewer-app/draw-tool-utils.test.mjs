import assert from 'node:assert/strict';
import test from 'node:test';

import { createDrawToolUtils } from './draw-tool-utils.js';

function createUtils(overrides = {}) {
  const state = {
    activeTool: 'pen',
    activeToolbarMode: 'illustration',
    activeDrawTool: 'pen',
    activePenTool: 'pen',
    drawPenSize: 4,
    drawBrushSize: 8,
    drawPencilSize: 3,
    drawPencilPreset: 'smooth',
    drawBrushPreset: 'heist',
    draftObject: null,
    ...overrides.state,
  };

  const presetById = new Map([
    ['smooth', { id: 'smooth', weightMultiplier: 2 }],
    ['rough', { id: 'rough', pointDistance: 2.4 }],
  ]);

  const utils = createDrawToolUtils({
    state,
    roundMetric: (value, _digits) => Math.round(Number(value) * 100) / 100,
    getActiveDrawStrokeSize: (tool) => ({
      pen: state.drawPenSize,
      brush: state.drawBrushSize,
      pencil: state.drawPencilSize,
    })[tool],
    getActiveBrushPreset: () => ({ weightMultiplier: 1.5 }),
    getPencilPresetById: (id) => presetById.get(id),
    defaultPencilPresetId: 'smooth',
    pencilPresets: [{ id: 'smooth', pointDistance: 1.2 }],
    ...overrides.utils,
  });

  return { state, ...utils };
}

test('draw tool mode checks the current toolbar state', () => {
  const { isDrawModeSidebar, activeCanvasFreehandTool, activeDrawToolIsFreehand, activeDrawToolShowsSizeCursorRing } = createUtils();
  assert.equal(isDrawModeSidebar(), true);
  assert.equal(activeCanvasFreehandTool(), 'pen');
  assert.equal(activeDrawToolIsFreehand(), true);
  assert.equal(activeDrawToolShowsSizeCursorRing(), true);
});

test('design-mode Pencil uses the freehand canvas pipeline without opening Draw mode', () => {
  const { isDrawModeSidebar, activeCanvasFreehandTool, activeDrawToolIsFreehand } = createUtils({
    state: {
      activeToolbarMode: 'design',
      activeDrawTool: '',
      activePenTool: 'pencil',
    },
  });
  assert.equal(activeCanvasFreehandTool(), 'pencil');
  assert.equal(activeDrawToolIsFreehand(), true);
  assert.equal(isDrawModeSidebar(), false);
});

test('draw tool helpers report false when draw mode is not active', () => {
  const { isDrawModeSidebar, activeDrawToolIsFreehand, activeDrawToolShowsSizeCursorRing } = createUtils({
    state: {
      activeToolbarMode: 'move',
      activeTool: 'move',
      activeDrawTool: 'move',
    },
  });
  assert.equal(isDrawModeSidebar(), false);
  assert.equal(activeDrawToolIsFreehand(), false);
  assert.equal(activeDrawToolShowsSizeCursorRing(), false);
});

test('pencil presets fall back correctly from lookup and draw tool distance uses it', () => {
  const { state, pencilPresetById, drawToolMinimumPointDistance } = createUtils();
  assert.equal(pencilPresetById('rough').id, 'rough');
  assert.equal(pencilPresetById('unknown')?.id, 'smooth');
  state.draftObject = { pencilPreset: 'rough' };
  assert.equal(drawToolMinimumPointDistance('pencil'), 2.4);
});

test('brush weight scales from stroke size and brush preset multiplier', () => {
  const { drawToolStrokeWeight, drawToolMinimumPointDistance } = createUtils({
    state: {
      drawBrushSize: 10,
      drawPencilSize: 6,
      drawPenSize: 4,
      drawBrushPreset: 'rough',
    },
    utils: {
      getActiveBrushPreset: () => ({ weightMultiplier: 1.25 }),
    },
  });
  assert.equal(drawToolStrokeWeight('brush'), 12.5);
  assert.equal(drawToolStrokeWeight('pencil'), 6);
  assert.equal(drawToolStrokeWeight('pen'), 4);
  assert.equal(drawToolMinimumPointDistance('brush'), 1.8);
  assert.equal(drawToolMinimumPointDistance('pen'), 0.8);
});

test('pencil vector lookup reads the shared preset vector library', () => {
  const originalWindow = globalThis.window;
  globalThis.window = {
    FIGMA_DRAW_PENCIL_PRESET_VECTORS: {
      smooth: '<svg/>',
      fallback: '<fallback/>',
    },
  };
  try {
    const { drawPencilPresetVector } = createUtils();
    assert.equal(drawPencilPresetVector('smooth'), '<svg/>');
    assert.equal(drawPencilPresetVector('missing'), '<svg/>');
  } finally {
    globalThis.window = originalWindow;
  }
});

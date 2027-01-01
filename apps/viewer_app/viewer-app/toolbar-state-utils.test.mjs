import assert from 'node:assert/strict';
import test from 'node:test';

import { createToolbarStateUtils } from './toolbar-state-utils.js';

const TOOLBAR_GROUP_CONFIG = {
  move: {
    stateKey: 'activeMoveTool',
    items: { move: { id: 'move' }, pan: { id: 'pan' } },
    defaultItem: 'move',
  },
  frame: {
    stateKey: 'activeFrameTool',
    items: { frame: { id: 'frame' }, slice: { id: 'slice' } },
    defaultItem: 'frame',
  },
  shape: {
    stateKey: 'activeShapeTool',
    items: { rectangle: { id: 'rectangle' }, line: { id: 'line' } },
    defaultItem: 'rectangle',
  },
  pen: {
    stateKey: 'activePenTool',
    items: { pen: { id: 'pen' }, line: { id: 'line' } },
    defaultItem: 'pen',
  },
  text: {
    stateKey: 'activeTypeTool',
    items: { text: { id: 'text' }, frame: { id: 'frame-text' } },
    defaultItem: 'text',
  },
};

function createUtils(overrides = {}) {
  const state = {
    activeToolbarMode: 'illustration',
    activeDrawTool: 'pen',
    activeTool: 'move',
    activeMoveTool: 'move',
    activeFrameTool: 'frame',
    activeShapeTool: 'rectangle',
    activePenTool: 'pen',
    activeTypeTool: 'text',
    localVectorEditCompanionObjectIds: [],
    ...overrides.state,
  };

  const menuCloses = [];
  const utils = createToolbarStateUtils({
    state,
    closeToolbarMenus: () => menuCloses.push([state.activeTool, state.localVectorEditObjectId]),
    TOOLBAR_GROUP_CONFIG,
    MOVE_TOOL_CONFIG: { move: { id: 'move' } },
    FRAME_TOOL_CONFIG: { frame: { id: 'frame' } },
    SHAPE_TOOL_CONFIG: { rectangle: { id: 'rectangle' } },
    PEN_TOOL_CONFIG: { pen: { id: 'pen' } },
    TYPE_TOOL_CONFIG: { text: { id: 'text' } },
    QUICK_TOOL_CONFIG: {
      move: { id: 'move' },
      frame: { id: 'frame' },
      shape: { id: 'shape' },
      pen: { id: 'pen' },
      text: { id: 'text' },
      unknown: { id: 'unknown' },
    },
    ...overrides.utils,
  });

  return { state, menuCloses, ...utils };
}

test('toolbar group helpers return fallback defaults when stored tool is invalid', () => {
  const { currentToolbarGroupValue, currentToolbarGroupItem, state } = createUtils({
    state: {
      activeMoveTool: 'invalid',
      activeFrameTool: 'invalid',
      activeShapeTool: 'line',
    },
  });
  assert.equal(currentToolbarGroupValue('move'), 'move');
  assert.equal(currentToolbarGroupItem('shape').id, 'line');
  assert.equal(state.activeMoveTool, 'invalid');
});

test('Draw mode remembers the brush preset while the active toolbar item follows tool changes', () => {
  const { state, currentActiveToolbarItem, currentDrawToolLabel } = createUtils({
    state: { activeToolbarMode: 'illustration', activeDrawTool: 'brush', activeTool: 'pen' },
  });
  assert.equal(currentActiveToolbarItem().label, 'Brush');
  state.activeTool = 'move';
  assert.equal(currentActiveToolbarItem().id, 'move');
  state.activeTool = 'frame';
  assert.equal(currentActiveToolbarItem().id, 'frame');
  assert.equal(currentDrawToolLabel(), 'Brush');
  state.activeTool = 'pen';
  assert.equal(currentActiveToolbarItem().label, 'Brush');
});

test('active toolbar item maps active non-draw tools by active tool key', () => {
  const { currentActiveToolbarItem } = createUtils({
    state: {
      activeToolbarMode: 'move',
      activeTool: 'text',
    },
  });
  assert.equal(currentActiveToolbarItem().id, 'text');
});

test('returnToMoveToolAfterCreation resets move mode and toolbar state', () => {
  const { returnToMoveToolAfterCreation, state, menuCloses } = createUtils({
    state: {
      activeTool: 'pen',
      activeMoveTool: 'pan',
      localVectorEditCompanionObjectIds: ['path-2'],
    },
  });
  returnToMoveToolAfterCreation();
  assert.equal(state.activeTool, 'move');
  assert.equal(state.activeMoveTool, 'move');
  assert.equal(state.localVectorEditObjectId, null);
  assert.deepEqual(state.localVectorEditCompanionObjectIds, []);
  assert.deepEqual(menuCloses, [['move', null]]);
  assert.equal('toolbarMenuOpen' in state, false);
  assert.equal('vectorEditMoreMenuOpen' in state, false);
});

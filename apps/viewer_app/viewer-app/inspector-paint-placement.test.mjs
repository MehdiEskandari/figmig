import assert from 'node:assert/strict';
import test from 'node:test';
import { createInspectorPaintPlacement } from './inspector-paint-placement.js';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { clamp } from '../core/utils.js';

function harness(entrance = 'paint', collection = 'fills') {
  const env = { state: { colorPickerPopoverPositions: {} }, utils: { clamp }, window: { innerWidth: 1280, innerHeight: 900 },
    el: { inspectorBody: { getBoundingClientRect: () => ({ left: 1000, top: 80 }) } } };
  const native = Object.fromEntries(['colorPickerPopoverPosition', 'inspectorSideColorPickerPopoverPosition',
    'inspectorVariableColorPickerPopoverPosition', 'mediaColorPickerPopoverPosition'].map(name => [name, installedNative(name, env)]));
  const rect = { left: 1020, right: 1040, top: 650, bottom: 680, width: 20, height: 30 };
  return { env, rect, position: createInspectorPaintPlacement(native, { collection, index: 2, entrance }, rect) };
}
const snapshot = (extra = {}) => ({ metrics: { width: 240, height: 427 }, libraries: { activeVariableId: '' }, media: null, ...extra });

test('all Pencil entrances use the native Inspector side placement and canonical tool key', () => {
  for (const entrance of ['paint', 'apply-style', 'pencil-variable', 'pencil-detached']) {
    const h = harness(entrance, 'designPencilStrokes');
    assert.deepEqual(h.position('token', snapshot()), { left: 760, top: 80 });
    assert.deepEqual(h.position('token', snapshot({ libraries: { activeVariableId: 'color' }, media: { kind: 'IMAGE' } })), { left: 760, top: 80 });
    h.env.state.colorPickerPopoverPositions['designPencilStrokes-2'] = { left: 440, top: 100 };
    assert.deepEqual(h.position('token', snapshot()), { left: 440, top: 100 });
    h.env.window.innerWidth = 500;h.env.window.innerHeight = 300;
    assert.deepEqual(h.position('token', snapshot()), { left: 248, top: 12 });
  }
});

test('captured entrance selects ordinary, variable, image and Apply styles native placement', () => {
  const h = harness();
  assert.deepEqual(h.position('token', snapshot()), { left: 758, top: 457 });
  assert.deepEqual(h.position('token', snapshot({ libraries: { activeVariableId: 'color' } })), { left: 759, top: 457 });
  assert.deepEqual(h.position('token', snapshot({ media: { kind: 'IMAGE' } })), { left: 760, top: 451 });
  assert.deepEqual(harness('apply-style').position('token', snapshot()), { left: 760, top: 80 });
  assert.deepEqual(harness('apply-style').position('token', snapshot({ libraries: { activeVariableId: 'color' } })), { left: 760, top: 80 });
  h.rect.left = 0;h.rect.top = 0;
  assert.deepEqual(h.position('token', snapshot()), { left: 758, top: 457 }, 'Anchor rectangle is captured, not read again');
});

test('all native entrances retain remembered origin and adapt to current picker dimensions/viewport', () => {
  for (const entrance of ['paint', 'apply-style']) {
    const h = harness(entrance);h.env.state.colorPickerPopoverPositions['fills-2'] = { left: 440, top: 100 };
    for (const extra of [{}, { media: { kind: 'VIDEO' } }, { libraries: { activeVariableId: 'color' } }]) {
      assert.deepEqual(h.position('token', snapshot(extra)), { left: 440, top: 100 });
      h.env.window.innerWidth = 500;h.env.window.innerHeight = 300;
      assert.deepEqual(h.position('token', snapshot(extra)), { left: 248, top: 12 });
      h.env.window.innerWidth = 1280;h.env.window.innerHeight = 900;
    }
  }
});

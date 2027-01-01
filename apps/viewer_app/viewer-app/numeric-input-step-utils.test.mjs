import assert from 'node:assert/strict';
import test from 'node:test';

import { inspectorNumericArrowAdjustment } from './numeric-input-step-utils.js';
import { createInspectorAppearanceStore } from '../inspector/inspector-appearance-react-test-support.mjs';
import { createInstalledAppearanceHarness, connectInstalledAppearanceStore } from './inspector-appearance-native-test-support.mjs';

test('ordinary Inspector numeric inputs step by one and Shift steps by ten', () => {
  assert.deepEqual(
    inspectorNumericArrowAdjustment({ key: 'ArrowUp' }, { property: 'cornerRadius' }),
    { delta: 1, step: 1 },
  );
  assert.deepEqual(
    inspectorNumericArrowAdjustment({ key: 'ArrowDown' }, { property: 'width' }),
    { delta: -1, step: 1 },
  );
  assert.deepEqual(
    inspectorNumericArrowAdjustment({ key: 'ArrowUp', shiftKey: true }, { action: 'paint-opacity' }),
    { delta: 10, step: 10 },
  );
  assert.deepEqual(
    inspectorNumericArrowAdjustment({ key: 'ArrowDown', shiftKey: true }, { property: 'paddingLeft' }),
    { delta: -10, step: 10 },
  );
});

test('Option does not change the keyboard step and unrelated controls are ignored', () => {
  assert.deepEqual(
    inspectorNumericArrowAdjustment({ key: 'ArrowUp', altKey: true }, { property: 'fontSize' }),
    { delta: 1, step: 1 },
  );
  assert.equal(inspectorNumericArrowAdjustment({ key: 'ArrowLeft' }, { property: 'width' }), null);
  assert.equal(inspectorNumericArrowAdjustment({ key: 'ArrowUp' }, { property: 'blendMode' }), null);
  assert.equal(inspectorNumericArrowAdjustment({ key: 'ArrowUp', metaKey: true }, { property: 'width' }), null);
  assert.equal(inspectorNumericArrowAdjustment({ key: 'ArrowUp' }, { property: 'rotation' }), null);
});

test('Export scale keeps its Figma-specific half/whole step while dimensions use one/ten', () => {
  assert.deepEqual(
    inspectorNumericArrowAdjustment(
      { key: 'ArrowUp' },
      { action: 'export-setting-number', ariaValueText: '3x' },
    ),
    { delta: 0.5, step: 0.5 },
  );
  assert.deepEqual(
    inspectorNumericArrowAdjustment(
      { key: 'ArrowDown', shiftKey: true },
      { action: 'export-setting-number', ariaValueText: '3x' },
    ),
    { delta: -1, step: 1 },
  );
  assert.deepEqual(
    inspectorNumericArrowAdjustment(
      { key: 'ArrowUp', shiftKey: true },
      { action: 'export-setting-number', ariaValueText: '640w' },
    ),
    { delta: 10, step: 10 },
  );
});


test('retired Appearance action names cannot enter the legacy arrow dispatcher', () => {
  for (const action of ['corner-radius', 'appearance-opacity', 'appearance-count', 'appearance-star-ratio']) {
    assert.equal(inspectorNumericArrowAdjustment({ key: 'ArrowUp' }, { action }), null, action);
  }
});

test('typed Appearance arrows retain one/ten steps through the installed transaction', () => {
  const h = createInstalledAppearanceHarness();
  const original = structuredClone(h.documents.get('shape'));
  const store = connectInstalledAppearanceStore(h, createInspectorAppearanceStore);
  assert.equal(store.getState().step('opacity', 'ArrowUp'), true);
  assert.equal(h.documents.get('shape').opacity, 0.81);
  assert.equal(store.getState().step('opacity', 'ArrowUp', true), true);
  assert.equal(h.documents.get('shape').opacity, 0.91);
  assert.equal(store.getState().step('opacity', 'ArrowDown', false, true), true);
  assert.equal(h.documents.get('shape').opacity, 0.90, 'Option does not change keyboard step');
  assert.equal(store.getState().finishEdit(), true);
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, original);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, { ...original, opacity: 0.90 });
  store.getState().disconnect();
});

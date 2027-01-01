import assert from 'node:assert/strict';
import test from 'node:test';
import { createPaintEditorRecordActions } from './paint-editor-record-actions.js';
import { createRecordPaintEditorEngine } from './paint-editor-record-gesture.js';
import { createRecordPaintTestHarness } from './paint-editor-record-test-support.mjs';

function harness(options = {}) {
  const hints = [], presets = [{ id: 'mesh', name: 'Mesh gradient', preview: 'linear-gradient(red, blue)' }];
  const faults = {};
  const h = createRecordPaintTestHarness({ mixed: true, ...options, engineFactory({ native, engine }) {
    return createRecordPaintEditorEngine({ native, engine: { ...engine,
      createCommands({ planRecords, install }) { return createPaintEditorRecordActions({
        shaderPresets: presets, defaultPaintForType: native.defaultPaintForType, hint: (...args) => hints.push(args),
        planRecords: (...args) => { faults.plan?.();return planRecords(...args); },
        install: (...args) => faults.reject ? false : install(...args),
      }); },
    } });
  } });
  return { ...h, hints, presets, faults };
}

test('preset changes exact mixed slots through one native history unit and full Undo/Redo', () => {
  const h = harness(), before = h.records();h.open();
  h.ui().updateUi({ shaderOpen: true, shaderSearch: 'mesh' });
  assert.equal(h.ui().execute({ kind: 'shader-preset', id: 'mesh', name: 'Untrusted replacement', preview: 'wrong' }), true);
  assert.equal(h.count(), 1);assert.equal(h.ui().ui.shaderOpen, false);assert.equal(h.ui().ui.shaderSearch, '');
  const after = h.records();
  for (const record of [h.documents.get('shape'), h.state.localObjects[0]]) {
    assert.equal(record.fills[0].type, 'CUSTOM');assert.equal(record.fills[0].shaderPreset, 'mesh');
    assert.equal(record.fills[0].shaderName, 'Mesh gradient');
    assert.equal(record.fills[0].shaderPreview, 'linear-gradient(red, blue)');
  }
  assert.equal(h.env.undoLocalHistory(), true);assert.deepEqual(h.records(), before);
  assert.equal(h.env.redoLocalHistory(), true);assert.deepEqual(h.records(), after);
  assert.deepEqual(h.calls.reports, []);assert.deepEqual(h.hints, []);
});

test('Shader radio opens its catalog without mutating paint or creating history; another paint type retires auxiliary UI', () => {
  const h = harness(), before = h.records();h.open();
  assert.equal(h.ui().execute({ kind: 'paint-type', value: 'CUSTOM' }), true);
  assert.equal(h.ui().ui.shaderOpen, true);assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  h.ui().updateUi({ contrastOpen: true, blendMenuOpen: true, swatchMenuOpen: true, patternSourcePicking: true });
  assert.equal(h.ui().execute({ kind: 'paint-type', value: 'IMAGE' }), true);
  for (const key of ['shaderOpen', 'contrastOpen', 'blendMenuOpen', 'swatchMenuOpen', 'patternSourcePicking']) assert.equal(h.ui().ui[key], false);
  assert.equal(h.count(), 1);
});

test('unknown preset, failed install and retired scope produce no history, UI success or hints', () => {
  for (const kind of ['unknown', 'reject', 'retired']) {
    const h = harness(), before = h.records();h.open();h.ui().updateUi({ shaderOpen: true, shaderSearch: 'mesh' });
    if (kind === 'reject') h.faults.reject = true;
    if (kind === 'retired') h.faults.plan = () => { h.scope.generation++; };
    assert.equal(h.ui().execute({ kind: 'shader-preset', id: kind === 'unknown' ? 'invented' : 'mesh' }), false);
    assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);assert.deepEqual(h.hints, []);
    assert.equal(h.ui().editorToken, null, 'Rejected capture retires its picker instead of publishing a success UI patch');
    assert.equal(h.ui().snapshot, null);
  }
});

test('shader create owns only upgrade UI; informational actions preserve records and history', () => {
  const h = harness(), before = h.records();h.open();h.ui().updateUi({ shaderOpen: true });
  assert.equal(h.ui().execute({ kind: 'shader-action', action: 'create' }), true);
  assert.equal(h.ui().ui.shaderOpen, false);assert.equal(h.ui().ui.shaderUpgradeOpen, true);
  assert.equal(h.ui().execute({ kind: 'shader-action', action: 'agents' }), true);
  assert.equal(h.ui().execute({ kind: 'shader-action', action: 'upgrade' }), true);
  assert.equal(h.ui().execute({ kind: 'make-image' }), true);
  assert.equal(h.ui().execute({ kind: 'shader-action', action: 'invented' }), false);
  assert.equal(h.hints.length, 3);assert.ok(h.hints[2][0].includes('not available'));
  assert.deepEqual(h.records(), before);assert.equal(h.count(), 0);
  h.scope.permissionEpoch++;h.scope.editable = false;
  assert.equal(h.ui().execute({ kind: 'make-image' }), false);assert.equal(h.hints.length, 3);
});

test('preset catalog metadata is pinned independently of later caller mutation', () => {
  const h = harness();h.presets[0].name = 'Changed outside';h.presets[0].preview = 'changed';h.open();
  assert.equal(h.ui().execute({ kind: 'shader-preset', id: 'mesh' }), true);
  assert.equal(h.documents.get('shape').fills[0].shaderName, 'Mesh gradient');
});

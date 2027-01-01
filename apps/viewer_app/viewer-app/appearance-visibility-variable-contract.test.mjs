import assert from 'node:assert/strict';
import test from 'node:test';
import { createInstalledAppearanceHarness, connectInstalledAppearanceStore } from './inspector-appearance-native-test-support.mjs';
import { createInspectorAppearanceStore, renderAppearanceSnapshot, appearanceTestAnchor } from '../inspector/inspector-appearance-react-test-support.mjs';

const records = h => structuredClone([...h.documents.values()]);

test('Appearance Boolean bindings use authoritative eligibility and one complete persisted native transaction', () => {
  const h = createInstalledAppearanceHarness(), before = records(h);
  for (const variableId of ['missing', 'opacity']) {
    assert.equal(h.execute({ kind: 'bind-visibility', variableId }), false);
    assert.deepEqual(records(h), before);assert.deepEqual(h.localHistory.undo, []);
  }
  assert.equal(h.execute({ kind: 'bind-visibility', variableId: 'visible' }), true);
  const bound = h.documents.get('shape');
  assert.deepEqual(bound, { ...before[0], visible: true,
    variableBindings: [{ field: 'VISIBLE', value: { type: 'ALIAS', resolvedType: 'BOOLEAN', aliasId: 'visible' } }] });
  assert.equal(h.localHistory.undo.length, 1);
  assert.deepEqual(h.localHistory.undo[0].changes[0].before, before[0]);
  assert.deepEqual(h.localHistory.undo[0].changes[0].after, bound);
  assert.equal(h.execute({ kind: 'detach-variable', property: 'visibility' }), true);
  assert.deepEqual(h.documents.get('shape'), before[0]);
  assert.equal(h.localHistory.undo.length, 2);
  assert.equal(h.events.filter(event => event[0] === 'persist').length, 2);
});

test('manual Appearance visibility resolves then detaches only its Boolean binding before toggling', () => {
  const h = createInstalledAppearanceHarness({ bound: true });
  assert.equal(h.execute({ kind: 'bind-visibility', variableId: 'visible' }), true);
  const before = records(h)[0];
  assert.equal(h.execute({ kind: 'toggle-visibility' }), true);
  assert.deepEqual(h.documents.get('shape'), { ...before, visible: false,
    variableBindings: before.variableBindings.filter(binding => binding.field !== 'VISIBLE') });
  assert.equal(h.localHistory.undo.length, 2);
  assert.deepEqual(h.localHistory.undo[1].changes[0].before, before);
  assert.deepEqual(h.localHistory.undo[1].changes[0].after, h.documents.get('shape'));
});

test('current eye/picker store owns keyboard binding and safe close without legacy delegates', () => {
  const h = createInstalledAppearanceHarness(), store = connectInstalledAppearanceStore(h, createInspectorAppearanceStore);
  const get = store.getState;
  try {
    assert.match(renderAppearanceSnapshot(get().snapshot), /role="checkbox" aria-checked="false"[^>]*aria-haspopup="dialog"/);
    assert.equal(get().openMenu({ kind: 'visibility-variables' }, appearanceTestAnchor, true), true);
    assert.deepEqual(get().catalog.rows.map(row => row.id), ['visible']);
    assert.equal(get().pickerKey('Home'), true);
    assert.equal(get().pickerKey('Enter'), true);
    assert.equal(h.localHistory.undo.length, 1);
    assert.equal(get().ui.menu, null);
    assert.equal(get().snapshot.visibility.binding.id, 'visible');
    assert.equal(get().openMenu({ kind: 'visibility-variables' }, appearanceTestAnchor, true), true);
    assert.equal(get().pickerKey('Escape'), true);
    assert.equal(get().ui.menu, null);
    assert.equal(get().focus.key, 'menu:visibility-variables');
    assert.equal(h.localHistory.undo.length, 1, 'Escape cannot commit another binding');
    assert.equal(get().openMenu({ kind: 'visibility-variables' }, appearanceTestAnchor, true), true);
    h.actor('replacement-actor');get().publish();
    assert.equal(get().ui.menu, null);assert.equal(get().focus, null);
    assert.equal(h.localHistory.undo.length, 1);
  } finally { get().disconnect(); }
});

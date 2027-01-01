import assert from 'node:assert/strict';
import test from 'node:test';
import { createInspectorEffectsNativeTestHarness as fixture, effectsReactApi } from './viewer-app/inspector-effects-react-test-support.mjs';
import { DESIGN_SHADER_FILL_PRESETS } from './viewer-app/shader-presets.js';

test('captured Shader preset commands preserve complete document/local/mixed owners, native history and unchanged receipts', () => {
  for (const selectedIds of [['rect'], ['local'], ['rect', 'local']]) {
    const f = fixture({ selectedIds }), s = f.store.getState(), before = [structuredClone(f.document), structuredClone(f.local)], preset = DESIGN_SHADER_FILL_PRESETS[0];
    assert.equal(s.command(f.token, { kind: 'shader-preset', index: 0, id: preset.id }), false);
    assert.equal(s.openMenu(f.token, { kind: 'settings', index: 0 }), true);assert.equal(s.openShader(f.token, 0), true);
    assert.deepEqual(f.store.getState().snapshot.shaderPresets.map(item => item.id), DESIGN_SHADER_FILL_PRESETS.map(item => item.id));
    assert.equal(s.shaderQuery(f.token, 'water'), true);assert.equal(f.store.getState().shader.query, 'water');
    assert.equal(s.command(f.token, { kind: 'shader-preset', index: 1, id: preset.id }), false);
    assert.equal(s.command(f.token, { kind: 'shader-preset', index: 0, id: 'foreign-shader' }), false);assert.equal(f.env.localHistory.undo.length, 0);
    assert.equal(s.command(f.token, { kind: 'shader-preset', index: 0, id: preset.id }), true);
    for (const [index, id] of ['rect', 'local'].entries()) {
      const next = id === 'rect' ? f.env.nodeById.get(id) : f.env.localObjectForId(id), expected = structuredClone(before[index]);
      if (selectedIds.includes(id)) {
        expected.effects[0] = { ...expected.effects[0], type: 'SHADER', shaderPreset: preset.id, shaderName: preset.name, shaderPreview: preset.preview };delete expected.effects[0].showShadowBehindNode;
      }
      assert.deepEqual(next, expected);
    }
    assert.equal(f.env.localHistory.undo.length, 1);assert.equal(f.store.getState().shader, null);
    assert.equal(s.openShader(f.token, 0), true);const records = [f.env.nodeById.get('rect'), f.env.localObjectForId('local')];
    assert.equal(s.command(f.token, { kind: 'shader-preset', index: 0, id: preset.id }), true);
    assert.equal(f.env.localHistory.undo.length, 1);assert.equal(f.env.nodeById.get('rect'), records[0]);assert.equal(f.env.localObjectForId('local'), records[1]);assert.deepEqual(f.errors, []);
  }
});

test('Shader promotional actions stay scoped and never author records; page and permission retirement revoke callbacks', () => {
  const f = fixture(), s = f.store.getState();s.openMenu(f.token, { kind: 'settings', index: 0 });assert.equal(s.openShader(f.token, 0), true);
  assert.equal(s.shaderAction(f.token, 'upgrade'), false);assert.equal(s.shaderAction(f.token, 'agents'), true);
  assert.equal(s.shaderAction(f.token, 'create'), true);assert.equal(f.store.getState().shader.upgradeOpen, true);
  assert.equal(s.shaderQuery(f.token, 'changed'), false);assert.equal(s.shaderAction(f.token, 'agents'), false);
  assert.equal(s.shaderAction(f.token, 'upgrade'), true);assert.equal(s.closeShader(f.token), true);
  assert.deepEqual(f.env.nodeById.get('rect'), f.document);assert.equal(f.env.localHistory.undo.length, 0);
  assert.equal(f.events.filter(event => event[0] === 'hint').length, 2);assert.equal(f.events.filter(event => ['persist','nodes'].includes(event[0])).length, 0);
  assert.equal(s.openShader(f.token, 0), true);f.env.state.pageId = 'other';f.store.getState().publish();
  assert.equal(f.store.getState().shader, null);assert.equal(s.shaderAction(f.token, 'agents'), false);assert.equal(s.command(f.token, { kind: 'shader-preset', index: 0, id: 'nebula' }), false);
  f.env.state.pageId = 'page';f.scope.editable = false;f.store.getState().publish();const next = f.store.getState().token;
  assert.equal(s.openMenu(next, { kind: 'settings', index: 0 }), true);assert.equal(s.openShader(next, 0), false);assert.deepEqual(f.errors, []);
});

test('actual Effects capture and record kernel preserve document/local geometry with one native history batch', () => {
  const f = fixture(), before = structuredClone(f.document), localBefore = structuredClone(f.local);
  f.scope.ids = ['rect', 'local'];f.env.state.selectedLayerTreeIds = f.scope.ids;f.store.getState().publish();const token = f.store.getState().token;
  assert.equal(f.store.getState().snapshot.mixedNumericOnly, true);assert.equal(f.store.getState().command(token, { kind: 'type', index: 0, value: 'INNER_SHADOW' }), true);
  assert.deepEqual(f.env.nodeById.get('rect'), { ...before, effects: [{ ...before.effects[0], type: 'INNER_SHADOW' }, before.effects[1]] });
  assert.deepEqual(f.env.localObjectForId('local'), { ...localBefore, effects: [{ ...localBefore.effects[0], type: 'INNER_SHADOW' }, localBefore.effects[1]] });
  assert.equal(f.env.localHistory.undo.length, 1);assert.equal(f.store.getState().token, token);assert.equal(f.events.find(event => event[0] === 'nodes')[3], true);
  assert.ok(f.events.filter(event => event[0] === 'render').every(event => event[1]));assert.deepEqual(f.errors, []);
});

test('live multi-field input and repeated Enter preserve a retained draft and one native history receipt', () => {
  const f = fixture(), s = f.store.getState(), id = s.begin(f.token, { index: 0, field: 'offset.x' });assert.ok(id);
  assert.equal(s.input(f.token, id, '1'), true);assert.equal(s.input(f.token, id, '10'), true);assert.equal(s.input(f.token, id, '100'), true);
  assert.equal(f.env.nodeById.get('rect').effects[0].offset.x, 100);assert.equal(f.store.getState().edit.draft, '100');assert.equal(f.store.getState().token, f.token);
  assert.equal(f.env.localHistory.undo.length, 0);assert.equal(s.finish(f.token, id, 'enter'), true);assert.equal(s.finish(f.token, id, 'enter'), false);
  assert.equal(f.env.localHistory.undo.length, 1);assert.deepEqual(f.env.localHistory.undo[0].document, [f.document]);assert.deepEqual(f.errors, []);
});

test('Escape and invalid blur restore authored effect metadata without clearing native redo', () => {
  for (const invalid of [false, true]) {
    const f = fixture(), s = f.store.getState(), id = s.begin(f.token, { index: 0, field: 'radius' });assert.ok(id);
    assert.equal(s.input(f.token, id, '40'), true);
    if (invalid) { assert.equal(s.input(f.token, id, '-'), true);assert.equal(s.finish(f.token, id, 'enter'), false);assert.equal(f.store.getState().edit.invalid, true); }
    assert.equal(s.finish(f.token, id, invalid ? 'blur' : 'cancel'), true);
    assert.deepEqual(f.env.nodeById.get('rect'), f.document);assert.equal(f.env.localHistory.undo.length, 0);assert.deepEqual(f.env.localHistory.redo, ['retained-redo']);assert.deepEqual(f.errors, []);
  }
});

test('composition preserves pending effects input and strict expressions only commit after composition ends', () => {
  const f = fixture(), s = f.store.getState(), id = s.begin(f.token, { index: 0, field: 'radius' });
  assert.equal(s.input(f.token, id, '2 + 10', true), true);assert.equal(s.finish(f.token, id, 'enter'), false);assert.equal(f.env.nodeById.get('rect'), f.document);
  assert.equal(s.input(f.token, id, '2 + 10', false), true);assert.equal(f.env.nodeById.get('rect').effects[0].radius, 12);
  assert.equal(s.finish(f.token, id, 'enter'), true);assert.equal(f.env.localHistory.undo.length, 1);assert.deepEqual(f.errors, []);
});

test('native coordinator cancels the original effect preview before another inspector mutation captures records', () => {
  const f = fixture(), s = f.store.getState(), id = s.begin(f.token, { index: 0, field: 'spread' });s.input(f.token, id, '44');
  assert.equal(f.sessions.beforeMutation({ interactionId: 'other-inspector' }), true);
  assert.deepEqual(f.env.nodeById.get('rect'), f.document);assert.equal(f.env.localHistory.undo.length, 0);assert.equal(f.store.getState().edit, null);
  assert.equal(f.env.nativeInspectorEffects.interaction(), null);assert.deepEqual(f.errors, []);
});

test('selected effect styles detach and remove across complete owners while field mutation remains blocked', () => {
  const f = fixture();f.env.styles.set('effect-style', { id: 'effect-style', name: 'Folder/Shadow', type: 'EFFECT' });
  const ref = { nodeId: 'effect-style' };
  f.env.nodeById.set('rect', { ...f.document, effectStyleRef: ref, effectStyleName: 'Folder/Shadow' });
  f.env.state.localObjects = [{ ...f.local, effectStyleRef: ref, effectStyleName: 'Folder/Shadow' }];
  f.scope.ids = ['rect', 'local'];f.env.state.selectedLayerTreeIds = f.scope.ids;f.store.getState().publish();let token = f.store.getState().token;
  assert.equal(f.store.getState().snapshot.styleName, 'Folder/Shadow');assert.equal(f.store.getState().begin(token, { index: 0, field: 'radius' }), null);
  assert.equal(f.store.getState().command(token, { kind: 'type', index: 0, value: 'NOISE' }), false);
  assert.equal(f.store.getState().command(token, { kind: 'detach-style' }), true);
  for (const record of [f.env.nodeById.get('rect'), f.env.localObjectForId('local')]) { assert.equal(record.effectStyleRef, null);assert.equal(record.effectStyleName, '');assert.equal(record.effects.length, 2); }
  token = f.store.getState().token;assert.equal(f.store.getState().command(token, { kind: 'remove-style' }), true);
  for (const record of [f.env.nodeById.get('rect'), f.env.localObjectForId('local')]) assert.deepEqual(record.effects, []);
  assert.equal(f.env.localHistory.undo.length, 2);assert.deepEqual(f.errors, []);
});

test('read-only settings inspection remains available and observed actor/source ABA permanently retires callbacks', () => {
  const f = fixture();f.scope.editable = false;f.store.getState().publish();const token = f.store.getState().token;
  assert.equal(f.store.getState().snapshot.editable, false);assert.equal(f.store.getState().openMenu(token, { kind: 'settings', index: 0 }), true);
  assert.equal(f.store.getState().command(token, { kind: 'add' }), false);assert.equal(f.store.getState().begin(token, { index: 0, field: 'radius' }), null);
  f.env.viewerContext.me = { id: 'other' };assert.equal(f.env.nativeInspectorEffects.isCurrent(token), false);
  f.env.viewerContext.me = { id: 'actor' };assert.equal(f.env.nativeInspectorEffects.isCurrent(token), false);
  assert.equal(f.store.getState().command(token, { kind: 'add' }), false);assert.equal(f.env.localHistory.undo.length, 0);assert.deepEqual(f.errors, []);
});

test('a failed native successor ACK preserves a foreign record and publishes no history/realtime/persistence', () => {
  const f = fixture(), second = { ...f.document, id: 'second' }, foreign = { ...second, width: 999, effects: [{ ...f.effect, radius: 333 }], remote: true };
  f.env.nodeById.set('second', second);f.scope.ids = ['rect', 'second'];f.env.state.selectedLayerTreeIds = f.scope.ids;f.store.getState().publish();const token = f.store.getState().token;
  const writer = f.env.syncNodeRecord;f.env.syncNodeRecord = (id, record) => { const accepted = writer(id, record);if (id === 'second' && record !== second) f.env.nodeById.set(id, foreign);return accepted; };
  assert.equal(f.store.getState().command(token, { kind: 'add' }), false);
  assert.equal(f.env.nodeById.get('rect'), f.document);assert.equal(f.env.nodeById.get('second'), foreign);
  assert.equal(f.env.localHistory.undo.length, 0);assert.deepEqual(f.env.localHistory.redo, ['retained-redo']);assert.deepEqual(f.events, []);assert.deepEqual(f.errors, []);
});

test('the Effects projection excludes canonical records and JSX renders the current reverse stack and defaults', () => {
  const f = fixture(), state = f.store.getState(), snapshot = state.snapshot;
  assert.doesNotMatch(JSON.stringify(snapshot), /privateEffect|privateNode|privateLocal|fills|"record"|"width"/);assert.equal(Object.isFrozen(snapshot.rows[0].fields), true);
  const html = effectsReactApi.renderToStaticMarkup(effectsReactApi.createElement(effectsReactApi.InspectorEffectsHost, { store: { ...f.store, getInitialState: f.store.getState } }));
  assert.ok(html.indexOf('effect-settings-1') < html.indexOf('effect-settings-0'));assert.match(html, /data-inspector-effects="react"/);
  assert.equal(f.store.getState().command(f.token, { kind: 'add' }), true);
  const effect = f.env.nodeById.get('rect').effects.at(-1);assert.equal(effect.radius, 4);assert.deepEqual(effect.offset, { x: 0, y: 4 });assert.equal(effect.color, 'rgba(0,0,0,0.25)');
  assert.deepEqual(f.errors, []);
});

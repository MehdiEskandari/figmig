import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import { createEffectStylesReactAdapter } from './viewer-app/effect-styles-react-adapter.js';
import { createInspectorEffectsNativeTestHarness as fixture, effectsReactApi } from './viewer-app/inspector-effects-react-test-support.mjs';

function scoped() {
  const context = { available: true, editable: true, actor: 'a', page: 'page', epoch: 1 }, writes = [], errors = [];
  let source = { catalogKey: 'catalog', targets: [{ owner: 'document', id: 'node', record: { id: 'node', privateData: true }, version: 1, model: { effects: [{}] } }] };
  const native = {
    getContext: () => ({ ...context }), readSource: () => source,
    project: () => Object.freeze({ editable: context.editable, canCreate: true, common: true, rows: [], styles: [], editor: null, preview: '<g />', types: [] }),
    beforeMutation: metadata => metadata.isCurrent(), place: () => ({ left: 8, top: 8, width: 216, height: 80 }),
    command(_source, intent, metadata) { writes.push([intent, metadata.interactionId]);source = { ...source, targets: source.targets.map(target => ({ ...target, record: { ...target.record }, version: target.version + 1 })) };return true; },
    canAdoptChild: (_before, _after, index) => native.childWriter === index,
  };
  const engine = createEffectStylesReactAdapter(native), store = effectsReactApi.createEffectStylesStore(error => errors.push(error));
  store.getState().connect(engine);assert.equal(store.getState().open(), true);
  return { context, native, engine, store, writes, errors, source: () => source, replace: value => { source = value; } };
}

test('Effect Style metadata stays a private UI draft and cancellation does not write or roll back live Properties', () => {
  const f = scoped(), s = f.store.getState();assert.equal(s.create(), true);s.draft('name', 'Pending name');s.draft('description', 'Pending description');
  assert.equal(f.writes.length, 0);assert.equal(f.store.getState().form.name, 'Pending name');assert.equal('targets' in f.store.getState().snapshot, false);
  assert.equal(s.command({ kind: 'property', action: 'add' }), true);assert.equal(f.writes.length, 1);
  assert.equal(f.store.getState().form.name, 'Pending name');s.closeForm();assert.equal(f.store.getState().form, null);assert.equal(f.writes.length, 1);assert.deepEqual(f.errors, []);
});

test('Effect Style apply/create close the acknowledged entrance and cannot be repeated by a released lease', () => {
  for (const intent of [{ kind: 'apply', styleId: 'style' }, { kind: 'create', name: 'Name', description: '' }]) {
    const f = scoped(), token = f.store.getState().token;
    assert.equal(f.store.getState().command(intent), true);assert.equal(f.store.getState().token, null);assert.equal(f.engine.isCurrent(token), false);
    assert.equal(f.store.getState().command(intent), false);assert.equal(f.writes.length, 1);assert.deepEqual(f.errors, []);
  }
});

test('Actor/page/permission/catalog and record ABA retire Effect Style drafts before another command', () => {
  for (const kind of ['actor', 'page', 'editable', 'catalog', 'record']) {
    const f = scoped(), token = f.store.getState().token, original = f.source();f.store.getState().create();
    if (kind === 'catalog') f.replace({ ...original, catalogKey: 'successor' });
    else if (kind === 'record') f.replace({ ...original, targets: original.targets.map(target => ({ ...target, record: { ...target.record } })) });
    else f.context[kind] = kind === 'editable' ? false : 'successor';
    assert.equal(f.engine.isCurrent(token), false);
    f.replace(original);Object.assign(f.context, { editable: true, actor: 'a', page: 'page' });
    assert.equal(f.engine.isCurrent(token), false);f.store.getState().publish();assert.equal(f.store.getState().token, null);assert.equal(f.writes.length, 0);
  }
});

test('Only an explicitly armed Effect Style Create child can acknowledge an identified Effects writer', () => {
  const f = scoped(), s = f.store.getState();s.create();assert.equal(s.armChild(0), true);
  const previous = f.source();f.native.childWriter = 0;f.replace({ ...previous, targets: previous.targets.map(target => ({ ...target, record: { ...target.record, effects: [{}] }, version: 2 })) });
  s.publish();assert.ok(f.store.getState().token);assert.equal(f.store.getState().form.kind, 'create');
  f.native.childWriter = 1;f.replace({ ...f.source(), targets: f.source().targets.map(target => ({ ...target, record: { ...target.record } })) });
  s.publish();assert.equal(f.store.getState().token, null);assert.equal(f.writes.length, 0);
});

test('Closing the form disarms its private child lease before another same-index writer can be adopted', () => {
  const f = scoped(), s = f.store.getState();s.create();s.armChild(0);s.closeForm();assert.equal(f.store.getState().form, null);
  const previous = f.source();f.native.childWriter = 0;
  f.replace({ ...previous, targets: previous.targets.map(target => ({ ...target, record: { ...target.record, effects: [{}] }, version: 2 })) });
  s.publish();assert.equal(f.store.getState().token, null);assert.equal(f.writes.length, 0);assert.deepEqual(f.errors, []);
});

test('Actual installed Style Properties writer changes complete document/local Effects only in one native batch', () => {
  const errors = [], styles = effectsReactApi.createEffectStylesStore(error => errors.push(error)), f = fixture({ selectedIds: ['rect', 'local'], stylesStore: styles });
  const before = structuredClone(f.document), localBefore = structuredClone(f.local);
  assert.equal(styles.getState().open(), true);assert.equal(styles.getState().create(), true);styles.getState().draft('name', 'Discardable');
  assert.equal(styles.getState().command({ kind: 'property', action: 'remove', index: 1 }), true);
  assert.deepEqual(f.env.nodeById.get('rect'), { ...before, effects: [before.effects[0]] });
  assert.deepEqual(f.env.localObjectForId('local'), { ...localBefore, effects: [localBefore.effects[0]] });
  assert.equal(f.env.localHistory.undo.length, 1);assert.equal(styles.getState().form.name, 'Discardable');
  styles.getState().closeForm();assert.equal(f.env.localHistory.undo.length, 1);assert.deepEqual(errors, []);assert.deepEqual(f.errors, []);
});

test('Actual captured Style application owns complete single and mixed records without entering a foreign legacy interaction', () => {
  for (const selectedIds of [['rect'], ['local'], ['rect', 'local']]) {
    const errors = [], styles = effectsReactApi.createEffectStylesStore(error => errors.push(error)), f = fixture({ selectedIds, stylesStore: styles });
    const style = { id: 'effect-style', key: 'effect-style', version: 'local:1', styleType: 'EFFECT', name: 'Shared/Effect',
      effects: [{ ...structuredClone(f.effect), radius: 18.25 }], privateStyle: { retained: true } };
    f.env.styles.set(style.id, style);f.env.nodeById.set(style.id, style);
    f.env.applyDocumentStyleToSelection = () => { throw new Error('Foreign legacy interaction'); };
    const before = new Map([['rect', structuredClone(f.document)], ['local', structuredClone(f.local)]]);
    assert.equal(styles.getState().open(), true);assert.equal(styles.getState().command({ kind: 'apply', styleId: style.id }), true);
    for (const id of selectedIds) {
      const record = id === 'local' ? f.env.localObjectForId(id) : f.env.nodeById.get(id);
      assert.deepEqual(record, { ...before.get(id), ...f.env.effectStylePatch(style) });
    }
    assert.equal(f.env.localHistory.undo.length, 1);assert.equal(f.env.localHistory.undo[0].label, 'apply effect style');
    assert.equal(styles.getState().token, null);assert.equal(styles.getState().open(), true);
    assert.equal(styles.getState().command({ kind: 'apply', styleId: style.id }), true);
    assert.equal(f.env.localHistory.undo.length, 1);assert.deepEqual(errors, []);assert.deepEqual(f.errors, []);
  }
});

test('Actual Style Properties keep an empty Create form open and allow a shared native default to be added', () => {
  const errors = [], styles = effectsReactApi.createEffectStylesStore(error => errors.push(error)), f = fixture({ selectedIds: ['rect', 'local'], stylesStore: styles });
  styles.getState().open();styles.getState().create();styles.getState().draft('description', 'Kept description');
  assert.equal(styles.getState().command({ kind: 'property', action: 'remove', index: 1 }), true);
  assert.equal(styles.getState().command({ kind: 'property', action: 'remove', index: 0 }), true);
  assert.equal(styles.getState().snapshot.canCreate, false);assert.equal(styles.getState().form.description, 'Kept description');
  assert.equal(styles.getState().command({ kind: 'property', action: 'add', type: 'DROP_SHADOW' }), true);
  const effect = f.env.nodeById.get('rect').effects[0];assert.equal(effect.offset.x, 0);assert.equal(effect.offset.y, 4);assert.equal(effect.radius, 4);assert.equal(effect.color, 'rgba(0,0,0,0.25)');
  assert.deepEqual(f.env.localObjectForId('local').effects, f.env.nodeById.get('rect').effects);assert.equal(f.env.localHistory.undo.length, 3);assert.deepEqual(errors, []);
});

test('Actual captured Create installs one complete definition/consumer history and realtime batch', () => {
  for (const selectedIds of [['rect'], ['local'], ['rect', 'local']]) {
    const errors = [], styles = effectsReactApi.createEffectStylesStore(error => errors.push(error)), f = fixture({ selectedIds, stylesStore: styles });
    const beforeDocument = structuredClone(f.document), beforeLocal = structuredClone(f.local);
    styles.getState().open();styles.getState().create();
    assert.equal(styles.getState().command({ kind: 'create', name: 'Created/Shared', description: 'Both owners' }), true);
    const definition = [...f.env.nodeById.values()].find(record => record.styleType === 'EFFECT');assert.ok(definition);
    assert.equal(definition.name, 'Created/Shared');assert.equal(definition.styleDescription, 'Both owners');
    assert.deepEqual(definition.effects, beforeDocument.effects);
    for (const id of selectedIds) assert.deepEqual(id === 'local' ? f.env.localObjectForId(id) : f.env.nodeById.get(id),
      { ...(id === 'local' ? beforeLocal : beforeDocument), ...f.env.effectStylePatch(definition) });
    assert.equal(f.env.localHistory.undo.length, 1);assert.equal(f.env.localHistory.undo[0].label, 'create effect style');
    assert.deepEqual(f.env.localHistory.undo[0].document, [beforeDocument]);assert.deepEqual(f.env.localHistory.undo[0].locals, [beforeLocal]);
    const batches = f.events.filter(event => event[0] === 'nodes');assert.equal(batches.length, 1);
    assert.deepEqual(new Set(batches[0][1].map(entry => entry.nodeId)), new Set([...selectedIds.filter(id => id !== 'local'), definition.id]));
    assert.equal(batches[0][2].get(definition.id), null);assert.equal(styles.getState().token, null);assert.deepEqual(errors, []);
  }
});

test('A failed Create definition or foreign catalog successor rolls back only its owned consumer/definition batch', () => {
  for (const fault of ['definition-write', 'foreign-catalog']) {
    const styles = effectsReactApi.createEffectStylesStore(), f = fixture({ selectedIds: ['rect', 'local'], stylesStore: styles });
    const beforeDocument = structuredClone(f.document), beforeLocal = structuredClone(f.local), write = f.env.syncNodeRecord;
    let foreign = null;
    f.env.syncNodeRecord = (id, record) => {
      if (record?.styleType === 'EFFECT') {
        if (fault === 'definition-write') return false;
        foreign = { ...record, id: 'foreign-effect-style', key: 'foreign-effect-style', name: 'Foreign' };write(foreign.id, foreign);
      }
      return write(id, record);
    };
    styles.getState().open();styles.getState().create();
    assert.equal(styles.getState().command({ kind: 'create', name: 'Created', description: '' }), false);
    assert.deepEqual(f.env.nodeById.get('rect'), beforeDocument);assert.deepEqual(f.env.localObjectForId('local'), beforeLocal);
    assert.equal(f.env.localHistory.undo.length, 0);assert.equal(f.events.some(event => ['nodes', 'persist'].includes(event[0])), false);
    const definitions = [...f.env.nodeById.values()].filter(record => record.styleType === 'EFFECT');
    assert.deepEqual(definitions, foreign ? [foreign] : []);assert.equal(f.env.styleNodeByRef.size, 0);
  }
});

test('Actual child acknowledgement excludes geometry and rejects a foreign effect index', () => {
  for (const foreign of ['geometry', 'effect']) {
    const styles = effectsReactApi.createEffectStylesStore(), f = fixture({ stylesStore: styles });styles.getState().open();styles.getState().create();styles.getState().armChild(0);
    const token = styles.getState().token, next = structuredClone(f.document);
    if (foreign === 'geometry') next.width += 1;else next.effects[1].radius += 1;
    assert.ok(f.store.getState().begin(f.store.getState().token, { index: 0, field: 'radius' }));
    f.env.syncNodeRecord(next.id, next);styles.getState().publish();assert.equal(styles.getState().token, null);assert.equal(f.env.nativeEffectsStyles.isCurrent(token), false);
  }
});

function linkedNative(options = {}) {
  const f = fixture(options), style = { id: 'effect-style', key: 'effect-style', version: 'local:1', styleType: 'EFFECT', name: 'Shared/Effect', effects: structuredClone(f.document.effects), privateStyle: { kept: true } };
  const reference = { nodeId: style.id, key: style.key, version: style.version };
  f.env.syncNodeRecord(f.document.id, { ...f.document, effectStyleRef: reference, effectStyleName: style.name });
  f.env.state.localObjects = [{ ...f.local, effectStyleRef: reference, effectStyleName: style.name }];f.env.nodeById.set(style.id, style);
  Object.assign(f.env, { nodes: [...f.env.nodeById.values()], styleNodeByRef: new Map([[style.id, style]]), replaceLocalObjectsState: records => { f.env.state.localObjects = records; },
    pushLocalHistorySnapshot: label => f.env.localHistory.undo.push(f.env.createLocalHistorySnapshot(label)), renderInspector() {}, flashToolHint() {} });
  const write = f.env.syncNodeRecord;f.env.syncNodeRecord = (id, record) => {
    const result = write(id, record);f.env.nodes = [...f.env.nodeById.values()];return result;
  };
  const viewer = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8'), names = ['styleRefForNode', 'effectStylePatch', 'updateLinkedNodesForStyle', 'deleteDocumentStyle', 'commitEffectStyleDefinition', 'pushLocalHistorySnapshot'];
  Object.assign(f.env, new Function('env', `with(env) { ${names.map(name => viewerFunctionSource(viewer, name)).join('\n')}return {${names.join(',')}}; }`)(f.env));
  return { ...f, style };
}

test('Actual shared definition propagation preserves complete local geometry and metadata as well as document consumers', () => {
  const f = linkedNative(), before = structuredClone(f.env.localObjectForId('local'));
  const updated = { ...f.style, name: 'Renamed', effects: f.style.effects.map(effect => ({ ...effect, visible: false })) };
  assert.equal(f.env.updateLinkedNodesForStyle(updated), 2);
  const local = f.env.localObjectForId('local');assert.equal(local.effectStyleName, 'Renamed');assert.equal(local.effects[0].visible, false);
  const expected = { ...before, effectStyleName: 'Renamed', effects: structuredClone(local.effects), effectStyleRef: local.effectStyleRef };assert.deepEqual(local, expected);
  assert.deepEqual(local.effects, f.env.nodeById.get('rect').effects);assert.equal(local.width, 21.95);assert.deepEqual(local.privateLocal, { kept: true });
});

test('Captured definition edit and delete pass their own interaction to native history and preserve the retained form', () => {
  const errors = [], styles = effectsReactApi.createEffectStylesStore(error => errors.push(error)), f = linkedNative({ selectedIds: ['rect', 'local'], stylesStore: styles });
  styles.getState().open();assert.equal(styles.getState().edit(f.style.id), true);styles.getState().draft('name', 'Renamed');
  assert.equal(styles.getState().commitField('name'), true);assert.equal(styles.getState().form.kind, 'edit');
  assert.equal(styles.getState().snapshot.editor.name, 'Renamed');assert.equal(f.env.nodeById.get('rect').effectStyleName, 'Renamed');assert.equal(f.env.localObjectForId('local').effectStyleName, 'Renamed');
  assert.equal(f.env.localHistory.undo.length, 1);assert.equal(styles.getState().commitField('name'), true);assert.equal(f.env.localHistory.undo.length, 1);
  assert.equal(styles.getState().command({ kind: 'edit-property', styleId: f.style.id, action: 'visibility', index: 0 }), true);
  for (const node of [f.env.nodeById.get(f.style.id), f.env.nodeById.get('rect'), f.env.localObjectForId('local')]) assert.equal(node.effects[0].visible, false);
  assert.equal(f.env.localHistory.undo.length, 2);assert.equal(styles.getState().command({ kind: 'delete', styleId: f.style.id }), true);
  assert.equal(f.env.localHistory.undo.length, 3);assert.equal(styles.getState().form, null);assert.equal(f.env.inspectorEffectsCancelPending, false);assert.deepEqual(errors, []);
});

test('An armed Create field detaches a consumed Style in its captured gesture and Cancel restores the complete linked record', () => {
  for (const selectedIds of [['rect'], ['local'], ['rect', 'local']]) {
  const errors = [], styles = effectsReactApi.createEffectStylesStore(error => errors.push(error)), f = linkedNative({ selectedIds, stylesStore: styles });
  f.env.styles.set(f.style.id, f.style);f.env.publishInspectorEffects();
  const before = new Map(selectedIds.map(id => [id, structuredClone(id === 'local' ? f.env.localObjectForId(id) : f.env.nodeById.get(id))]));
  assert.equal(f.store.getState().begin(f.store.getState().token, { index: 0, field: 'radius' }), null, 'Ordinary consumed styles remain guarded');
  assert.equal(f.store.getState().openMenu(f.store.getState().token, { kind: 'settings', index: 0, anchor: 'effect-style-create' }), false, 'A UI anchor alone cannot grant a consumed-style child');
  styles.getState().open();styles.getState().create();styles.getState().draft('name', 'Kept');styles.getState().armChild(0);
  const token = f.store.getState().token, menu = { kind: 'settings', index: 0, anchor: 'effect-style-create' };
  assert.equal(f.store.getState().openMenu(token, menu), true);assert.deepEqual(f.store.getState().menu, menu);
  assert.equal(f.store.getState().openMenu(token, { ...menu, kind: 'type' }), true);assert.equal(f.store.getState().closeMenu(token, true), true);assert.deepEqual(f.store.getState().menu, menu);
  const unchanged = f.store.getState().begin(token, { index: 0, field: 'radius' });assert.ok(unchanged);
  assert.equal(f.store.getState().input(token, unchanged, String(before.values().next().value.effects[0].radius)), true);
  assert.equal(f.store.getState().finish(token, unchanged, 'commit'), true);
  for (const [id, record] of before) assert.deepEqual(id === 'local' ? f.env.localObjectForId(id) : f.env.nodeById.get(id), record);
  assert.equal(f.env.localHistory.undo.length, 0, 'Unchanged Properties must preserve the consumed reference and history');
  const gesture = f.store.getState().begin(token, { index: 0, field: 'radius' });assert.ok(gesture);
  assert.equal(f.store.getState().input(token, gesture, '12.5'), true);
  for (const [id, record] of before) assert.deepEqual(id === 'local' ? f.env.localObjectForId(id) : f.env.nodeById.get(id),
    { ...record, effects: [{ ...record.effects[0], radius: 12.5 }, record.effects[1]], effectStyleRef: null, effectStyleName: '' });
  assert.equal(styles.getState().form.name, 'Kept');assert.equal(f.store.getState().finish(token, gesture, 'cancel'), true);
  for (const [id, record] of before) assert.deepEqual(id === 'local' ? f.env.localObjectForId(id) : f.env.nodeById.get(id), record);
  assert.equal(styles.getState().form.name, 'Kept');assert.deepEqual(f.store.getState().menu, menu);assert.equal(f.env.localHistory.undo.length, 0);assert.deepEqual(errors, []);
  }
});

test('Actual Effect Style deletion detaches both owner references and preserves complete painted Effects in its history snapshot', () => {
  const f = linkedNative(), local = structuredClone(f.env.localObjectForId('local')), document = structuredClone(f.env.nodeById.get('rect'));
  assert.equal(f.env.deleteDocumentStyle(f.style.id), true);
  assert.deepEqual(f.env.localObjectForId('local'), { ...local, effectStyleRef: null, effectStyleName: '' });
  assert.deepEqual(f.env.nodeById.get('rect'), { ...document, effectStyleRef: null, effectStyleName: '' });
  assert.deepEqual(f.env.localHistory.undo[0].locals, [local]);assert.ok(f.env.localHistory.undo[0].document.some(record => record.id === f.style.id));
});

test('An armed linked Create Shader child detaches only Effect identity through one native complete-record receipt', () => {
  const styles = effectsReactApi.createEffectStylesStore(), f = linkedNative({ selectedIds: ['rect', 'local'], stylesStore: styles });
  f.env.styles.set(f.style.id, f.style);f.env.publishInspectorEffects();
  const before = [structuredClone(f.env.nodeById.get('rect')), structuredClone(f.env.localObjectForId('local'))], definition = structuredClone(f.style);
  styles.getState().open();styles.getState().create();styles.getState().draft('name', 'Shader draft kept');styles.getState().armChild(0);
  const state = f.store.getState(), token = state.token;
  assert.equal(state.openMenu(token, { kind: 'settings', index: 0, anchor: 'effect-style-create' }), true);
  assert.equal(state.openShader(token, 0), true);assert.equal(state.command(token, { kind: 'shader-preset', index: 0, id: 'nebula' }), true);
  const preset = f.store.getState().snapshot.shaderPresets.find(item => item.id === 'nebula');
  for (const [index, id] of ['rect', 'local'].entries()) {
    const expected = structuredClone(before[index]);expected.effects[0] = { ...expected.effects[0], type: 'SHADER', shaderPreset: preset.id, shaderName: preset.name, shaderPreview: preset.preview };
    delete expected.effects[0].showShadowBehindNode;expected.effectStyleRef = null;expected.effectStyleName = '';
    assert.deepEqual(id === 'rect' ? f.env.nodeById.get(id) : f.env.localObjectForId(id), expected);
  }
  assert.deepEqual(f.env.nodeById.get(f.style.id), definition);assert.equal(f.env.localHistory.undo.length, 1);
  assert.equal(styles.getState().form.name, 'Shader draft kept');assert.equal(f.store.getState().menu.anchor, 'effect-style-create');assert.deepEqual(f.errors, []);
});

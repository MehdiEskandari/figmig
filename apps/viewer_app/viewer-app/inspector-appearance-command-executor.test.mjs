import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createInspectorAppearanceCommandExecutor, inspectorAppearanceCommandAllowed } from './inspector-appearance-command-executor.js';
import { createInspectorAppearancePresentation } from './inspector-appearance-presentation.js';
import { createInspectorAppearanceNativeCommands } from './inspector-appearance-native-commands.js';
import { createInspectorAppearanceReactAdapter } from './inspector-appearance-react-adapter.js';
import { createInspectorAppearanceVisibilityCatalog } from './inspector-appearance-visibility-catalog.js';
import { nodeWithoutAppearanceVariableBindings } from '../inspector/appearance-variable-binding-utils.js';

const { outputFiles } = await build({
  stdin: { contents: "export * from './src/features/inspector-appearance/policy';export {createInspectorAppearanceStore} from './src/features/inspector-appearance/store';",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const typed = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const binding = (field, aliasId) => ({ field, value: { type: 'ALIAS', aliasId } });

function harness(extra = {}) {
  let node = { id: 'shape', pageId: 'page-a', type: 'RECTANGLE', width: 100, height: 80, opacity: 0.7, visible: true,
    cornerRadius: 4, blendMode: 'MULTIPLY', blendModeApplied: true,
    variableBindings: [binding('VISIBLE', 'shown'), binding('OPACITY', 'opacity')], ...extra };
  const scope = { scopeKey: 'doc:actor:epoch1', pageId: 'page-a', pageRevision: 1,
    selectionKey: 'shape:source1', available: true, editable: true };
  const collections = new Map([
    ['theme', { id: 'theme', name: 'Theme', defaultModeId: 'light', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] }],
    ['unused', { id: 'unused', name: 'Unused', defaultModeId: 'base', modes: [{ id: 'base', name: 'Base' }, { id: 'alt', name: 'Alt' }] }],
  ]);
  const variables = new Map([
    ['shown', { id: 'shown', name: 'Visibility/Shown', type: 'BOOLEAN', collectionId: 'theme', value: true }],
    ['disabled', { id: 'disabled', name: 'Visibility/Removed', type: 'BOOLEAN', collectionId: 'theme', value: false, disabled: true, isSoftDeleted: true }],
    ['opacity', { id: 'opacity', name: 'Opacity', type: 'FLOAT', collectionId: 'theme', value: 0.25 }],
    ['radius', { id: 'radius', name: 'Radius', type: 'FLOAT', collectionId: 'theme', value: 8 }],
  ]);
  let route = 'node', individualCornersOpen = false, revision = 1, focus = 'appearance';
  const calls = [], writes = [];
  const projector = createInspectorAppearancePresentation({ nodeById: new Map(), childrenById: new Map(),
    variableById: variables, variableCollectionById: collections,
    formatMetric: String, formatPercent: value => `${Math.round(value * 100)}%`, variableDisplayName: variable => variable.name,
    selectionHasVariantOwner: () => false, variableBindingRevision: () => revision,
    activeVariableModesForNode: record => new Map((record.variableModeBySet || []).map(row => [row.setId, row.modeId])),
    inheritedVariableModesForNode: () => new Map([['theme', 'light']]),
  });
  const input = () => ({ active: true, route, node, editable: scope.editable });
  const catalog = createInspectorAppearanceVisibilityCatalog({ getVariables: () => [...variables.values()],
    getCollections: () => [...collections.values()], variableById: variables });
  const ports = {
    getContext() { calls.push(['context']);return scope; },
    read() { calls.push(['read']);return projector.read(input(), { individualCornersOpen }); },
    menu(descriptor) { calls.push(['menu', descriptor]);return projector.menu(input(), descriptor); },
    visibilityVariables(query, sourceId) {
      calls.push(['catalog', query, sourceId]);
      return catalog.read(input(), query, sourceId);
    },
    validate(command, operation) {
      calls.push(['validate', command, operation]);
      if (!operation.isCurrent()) return false;
      if (command.kind === 'bind-visibility') {
        const value = variables.get(command.variableId);
        return value?.type === 'BOOLEAN' && value.disabled !== true && collections.has(value.collectionId);
      }
      if (command.kind === 'open-variable-source') return variables.has(command.variableId);
      if (command.kind === 'variable-mode') {
        const collection = collections.get(command.collectionId);
        return !!collection && collection.isSoftDeleted !== true
          && (command.modeId === 'INHERIT' || collection.modes.some(row => row.id === command.modeId));
      }
      return true;
    },
    records(command, operation) { writes.push(['records', command, operation]);return true; },
    openVariableSource(property, variableId, operation) { writes.push(['source', property, variableId, operation]);focus = 'variable-manager';return true; },
    applyVariableProperty(operation) { writes.push(['property', operation]);focus = 'property-manager';return true; },
    history(direction, operation) { writes.push(['history', direction, operation]);return true; },
  };
  const operation = () => {
    const captured = { ...scope };
    return { ...captured, isCurrent: () => captured.scopeKey === scope.scopeKey
      && captured.pageId === scope.pageId && captured.pageRevision === scope.pageRevision
      && captured.selectionKey === scope.selectionKey && scope.available && scope.editable };
  };
  const execute = createInspectorAppearanceCommandExecutor(ports);
  return { ports, execute, operation, scope, variables, collections, projector, input, calls, writes,
    node: () => node, replace: value => { node = value;revision++; }, focus: () => focus,
    setRoute: value => { route = value; }, expand: () => { individualCornersOpen = true; } };
}

test('inactive, readonly, player and unsupported routes reject before command/resolver side effects', () => {
  for (const reason of ['unavailable', 'readonly', 'page', 'vector-point', 'player', 'tool']) {
    const h = harness(), operation = h.operation();
    if (reason === 'unavailable') h.scope.available = false;
    else if (reason === 'readonly') h.scope.editable = false;
    else h.setRoute(reason);
    assert.equal(h.execute({ kind: 'toggle-visibility' }, operation), false);
    assert.equal(h.writes.length, 0);assert.equal(h.calls.some(call => call[0] === 'validate'), false);
    assert.equal(h.calls.some(call => call[0] === 'catalog' || call[0] === 'menu'), false);
    if (['unavailable', 'readonly'].includes(reason)) assert.equal(h.calls.some(call => call[0] === 'read'), false);
  }
});

test('only the typed discrete command shape is accepted; numeric/Blend tokens and malformed IDs stay outside this executor', () => {
  const h = harness();
  for (const command of [null, {}, { kind: 'opacity', value: 12 }, { kind: 'blend-set', value: 'NORMAL' },
    { kind: 'history', direction: 'reset' }, { kind: 'bind-visibility', variableId: {} },
    { kind: 'variable-mode', collectionId: 'theme', modeId: '' }, { kind: 'detach-variable', property: 'width' },
    { kind: 'open-variable-source', property: 'opacity', variableId: '  ' }]) {
    assert.equal(h.execute(command, h.operation()), false);
  }
  assert.equal(h.calls.length, 0);assert.equal(h.writes.length, 0);
});

test('live bindings, explicit Blend and visibility use exact native record-plan names', () => {
  const h = harness();
  for (const [command, mapped] of [
    [{ kind: 'toggle-visibility' }, { kind: 'visibility-toggle' }],
    [{ kind: 'remove-blend' }, { kind: 'blend-remove' }],
    [{ kind: 'detach-variable', property: 'opacity' }, { kind: 'detach-variable', target: 'opacity' }],
    [{ kind: 'detach-variable', property: 'visibility' }, { kind: 'detach-variable', target: 'visibility' }],
  ]) {
    assert.equal(h.execute(command, h.operation()), true);
    assert.deepEqual(h.writes.at(-1)[1], mapped);assert.equal(Object.isFrozen(h.writes.at(-1)[1]), true);
    assert.equal(h.writes.at(-1)[2].isCurrent(), true);
  }
  h.replace({ ...h.node(), blendMode: 'NORMAL', blendModeApplied: false, variableBindings: [] });
  for (const command of [{ kind: 'remove-blend' }, { kind: 'detach-variable', property: 'opacity' },
    { kind: 'open-variable-source', property: 'opacity', variableId: 'opacity' }]) assert.equal(h.execute(command, h.operation()), false);
  assert.equal(h.writes.length, 4);
});

test('individual-corner binding commands require the currently presented field, not another bound radius', () => {
  const h = harness({ variableBindings: [binding('RECTANGLE_TOP_LEFT_CORNER_RADIUS', 'radius')] });
  const command = { kind: 'detach-variable', property: 'topLeft' };
  assert.equal(h.execute(command, h.operation()), false);h.expand();
  assert.equal(h.execute(command, h.operation()), true);
  assert.equal(h.execute({ kind: 'detach-variable', property: 'bottomLeft' }, h.operation()), false);
  assert.equal(h.writes.length, 1);
});

test('Boolean binding uses the full live catalog plus required authoritative identity/capability validation', () => {
  const h = harness();
  assert.equal(h.execute({ kind: 'bind-visibility', variableId: 'shown' }, h.operation()), true);
  assert.deepEqual(h.writes[0][1], { kind: 'visibility-bind', variableId: 'shown' });
  assert.ok(h.calls.some(call => call[0] === 'catalog' && call[1] === '' && call[2] === 'ALL_LIBRARIES'));
  for (const variableId of ['opacity', 'disabled', 'absent']) assert.equal(h.execute({ kind: 'bind-visibility', variableId }, h.operation()), false);
  h.ports.validate = () => false;
  assert.equal(h.execute({ kind: 'bind-visibility', variableId: 'shown' }, h.operation()), false);
  assert.equal(h.writes.length, 1);
  assert.throws(() => createInspectorAppearanceCommandExecutor({ ...h.ports, validate: undefined }), /require validate/);
});

test('mode selection uses actual consumed collection menus, inherited rows and exact live mode identity', () => {
  const h = harness();
  assert.equal(h.execute({ kind: 'variable-mode', collectionId: 'theme', modeId: 'dark' }, h.operation()), true);
  assert.deepEqual(h.calls.find(call => call[0] === 'menu')[1], { kind: 'variable-mode', collectionId: 'theme', source: 'main' });
  for (const [collectionId, modeId] of [['unused', 'alt'], ['theme', 'missing'], ['absent', 'dark']])
    assert.equal(h.execute({ kind: 'variable-mode', collectionId, modeId }, h.operation()), false);
  h.replace({ ...h.node(), variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] });
  assert.equal(h.execute({ kind: 'variable-mode', collectionId: 'theme', modeId: 'INHERIT' }, h.operation()), true);
  assert.deepEqual(h.calls.filter(call => call[0] === 'menu').at(-1)[1], { kind: 'variable-mode', collectionId: 'theme', source: 'row' });
  h.collections.get('theme').isSoftDeleted = true;
  assert.equal(h.execute({ kind: 'variable-mode', collectionId: 'theme', modeId: 'dark' }, h.operation()), false);
  assert.equal(h.writes.length, 2);
});

test('manager navigation requires exact bound identity and preserves acknowledged destination focus after scope changes', () => {
  const h = harness();
  assert.equal(h.execute({ kind: 'open-variable-source', property: 'opacity', variableId: 'shown' }, h.operation()), false);
  const nativeOpen = h.ports.openVariableSource;
  h.ports.openVariableSource = (...args) => { const result = nativeOpen(...args);h.scope.selectionKey = 'manager';return result; };
  assert.equal(h.execute({ kind: 'open-variable-source', property: 'opacity', variableId: 'opacity' }, h.operation()), true);
  assert.equal(h.focus(), 'variable-manager');assert.equal(h.writes[0][3].isCurrent(), false);
  assert.equal(h.writes.some(call => call[0] === 'records'), false);
  const text = harness({ type: 'TEXT', variableBindings: [] });
  assert.equal(text.execute({ kind: 'apply-variable-property' }, text.operation()), true);
  assert.equal(text.focus(), 'property-manager');assert.equal(text.writes[0][0], 'property');
  const ordinary = harness({ variableBindings: [] });
  assert.equal(ordinary.execute({ kind: 'apply-variable-property' }, ordinary.operation()), false);
});

test('history has its own guarded port and strict acknowledgement, never a record-plan or focus side effect', () => {
  const h = harness();
  h.ports.history = (direction, operation) => { assert.equal(operation.isCurrent(), true);h.scope.pageRevision++;h.writes.push(['history', direction]);return true; };
  assert.equal(h.execute({ kind: 'history', direction: 'undo' }, h.operation()), true);
  assert.deepEqual(h.writes, [['history', 'undo']]);assert.equal(h.focus(), 'appearance');
  for (const result of [undefined, false, {}, Promise.resolve(true)]) {
    h.ports.history = () => result;
    assert.equal(h.execute({ kind: 'history', direction: 'redo' }, h.operation()), false);
  }
});

test('page/actor ABA, selection and capability retirement during any synchronous read reject before dispatch', () => {
  const stages = [
    ['read', { kind: 'toggle-visibility' }], ['menu', { kind: 'variable-mode', collectionId: 'theme', modeId: 'dark' }],
    ['visibilityVariables', { kind: 'bind-visibility', variableId: 'shown' }], ['validate', { kind: 'toggle-visibility' }],
  ];
  for (const [stage, command] of stages) for (const change of ['page-aba', 'actor-aba', 'selection', 'permission']) {
    const h = harness(), original = h.ports[stage];
    h.ports[stage] = (...args) => {
      const result = original(...args);
      if (change === 'page-aba') h.scope.pageRevision += 2;
      if (change === 'actor-aba') h.scope.scopeKey = 'doc:actor:epoch3';
      if (change === 'selection') h.scope.selectionKey = 'other';
      if (change === 'permission') h.scope.editable = false;
      return result;
    };
    assert.equal(h.execute(command, h.operation()), false, `${stage}/${change}`);assert.equal(h.writes.length, 0);
  }
});

test('operation check reentry cannot pass using the context read before it, and copied command cannot change during validation', () => {
  const h = harness(), op = h.operation();
  op.isCurrent = () => { h.scope.pageRevision += 2;return true; };
  assert.equal(h.execute({ kind: 'toggle-visibility' }, op), false);assert.equal(h.writes.length, 0);
  const command = { kind: 'bind-visibility', variableId: 'shown' }, nativeRead = h.ports.read;
  h.ports.read = () => { command.variableId = 'disabled';return nativeRead(); };
  assert.equal(h.execute(command, h.operation()), true);
  assert.deepEqual(h.writes[0][1], { kind: 'visibility-bind', variableId: 'shown' });
});

test('native policy agrees with the actual typed policy for valid visible commands and live catalog/menu DTOs', () => {
  const h = harness(), snapshot = h.ports.read(), catalog = h.ports.visibilityVariables('', 'ALL_LIBRARIES');
  const menu = h.ports.menu({ kind: 'variable-mode', collectionId: 'theme', source: 'main' });
  for (const command of [{ kind: 'toggle-visibility' }, { kind: 'bind-visibility', variableId: 'shown' },
    { kind: 'bind-visibility', variableId: 'disabled' }, { kind: 'detach-variable', property: 'opacity' },
    { kind: 'detach-variable', property: 'topLeft' }, { kind: 'remove-blend' },
    { kind: 'variable-mode', collectionId: 'theme', modeId: 'dark' }, { kind: 'variable-mode', collectionId: 'theme', modeId: 'INHERIT' },
    { kind: 'open-variable-source', property: 'visibility', variableId: 'shown' }, { kind: 'apply-variable-property' }, { kind: 'history', direction: 'undo' }]) {
    assert.equal(inspectorAppearanceCommandAllowed(snapshot, command, catalog, menu),
      typed.appearanceCommandAllowed(snapshot, command, catalog, menu), JSON.stringify(command));
  }
});

test('mapped native plan names execute the actual existing pure policy rather than a void legacy choice wrapper', () => {
  const h = harness();
  const plans = createInspectorAppearanceNativeCommands({
    blendModes: ['NORMAL', 'MULTIPLY'], activeVariableModes: () => new Map(),
    resolveBindingScalar: () => true,
    resolveNodeBindings: node => ({ ...node, opacity: 0.25 }),
  });
  h.ports.records = command => {
    const plan = plans.record(command);assert.ok(plan, command.kind);
    h.replace(plan.mutate(h.node()));return true;
  };
  assert.equal(h.execute({ kind: 'detach-variable', property: 'opacity' }, h.operation()), true);
  assert.equal(h.node().opacity, 0.25);
  assert.deepEqual(h.node().variableBindings, nodeWithoutAppearanceVariableBindings({ variableBindings: [binding('VISIBLE', 'shown'), binding('OPACITY', 'opacity')] }, 'opacity').variableBindings);
  assert.equal(h.execute({ kind: 'toggle-visibility' }, h.operation()), true);assert.equal(h.node().visible, false);
  assert.equal(h.execute({ kind: 'remove-blend' }, h.operation()), true);assert.equal(Object.hasOwn(h.node(), 'blendMode'), false);
});

test('real six-method adapter/store/executor preserves acknowledged manager transitions and rejects old focus tickets', () => {
  for (const changesScope of [false, true]) {
    const h = harness(), origin = {}, destination = {}, body = {};
    let activeElement = origin;
    const store = typed.createInspectorAppearanceStore({ report: error => { throw error; },
      focusEnvironment: () => ({ activeElement, body }) });
    const state = store.getState;
    const nativeSource = h.ports.openVariableSource;
    h.ports.openVariableSource = (...args) => {
      const accepted = nativeSource(...args);activeElement = destination;
      if (changesScope) h.scope.selectionKey = 'manager';
      return accepted;
    };
    const adapter = createInspectorAppearanceReactAdapter({
      ...h.ports, execute: h.execute,
      format: String, begin: () => null, preview: () => false, finish: () => false, completion: () => null,
      beginBlend: () => null, chooseBlend: () => false, cancelBlend: () => false, uiChanged() {},
      editorUi: {
        connectInspectorAppearance: owner => state().connect(owner), publishInspectorAppearance: () => state().publish(),
        readInspectorAppearanceUi: () => state().readUi(), changeInspectorAppearanceUi: change => state().changeUi(change),
        cancelInspectorAppearanceInteractions: () => state().cancelInteractions(), disconnectInspectorAppearance: () => state().disconnect(),
      },
    });
    assert.equal(state().openMenu({ kind: 'visibility-variables' }, { left: 400, right: 420, top: 300, bottom: 320 }, true), true);
    const ticket = state().focus;assert.equal(ticket.key, 'visibility-search');
    assert.equal(state().execute({ kind: 'open-variable-source', property: 'visibility', variableId: 'shown' }), true);
    assert.equal(h.focus(), 'variable-manager');assert.equal(state().menus.length, 0);
    assert.equal(state().canApplyFocus(ticket.sequence), false, 'the newly focused native destination wins');
    assert.ok(!state().focus || state().focus.sequence === ticket.sequence, 'no return-focus request is invented');
    assert.equal(state().execute({ kind: 'open-variable-source', property: 'opacity', variableId: 'wrong' }), false);
    assert.equal(h.focus(), 'variable-manager');assert.equal(h.writes.length, 1);
    adapter.dispose();
  }
});

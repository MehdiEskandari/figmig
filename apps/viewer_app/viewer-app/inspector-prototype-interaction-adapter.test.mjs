import assert from 'node:assert/strict';
import test from 'node:test';
import { createInspectorPrototypeReactAdapter } from './inspector-prototype-react-adapter.js';

const clone = value => structuredClone(value);
const fp = value => JSON.stringify(value);
const root = actionIndex => ({ scope: 'root', actionIndex, branchIndex: null, branchActionIndex: null });
const branch = (branchIndex, branchActionIndex) => ({ scope: 'branch', actionIndex: 2, branchIndex, branchActionIndex });
const control = () => ({ visible: true, enabled: true });
const options = (...values) => values.map(value => ({ kind: 'option', value, visible: true, disabled: false }));
function action(address, draft = false) {
  return { address, draft, canSelect: address.scope === 'root', canRemove: !draft,
    canMoveUp: !draft, canMoveDown: !draft, canDrag: !draft && address.scope === 'root',
    actionControl: control(), actionOptions: options('URL', 'NAVIGATE', 'CONDITIONAL'),
    link: { ...control(), newTabControl: control() },
    variable: { ...control(), options: options('variable'), value: { ...control(), resolvedType: 'FLOAT' } },
    variableMode: { collection: control(), collectionOptions: options('collection'), mode: control(), modeOptions: options('mode') },
    animation: { target: control(), targets: options('animation'), behaviorControl: control(), behaviors: options('PLAY'), playhead: control() },
    media: { target: control(), targets: options('video'), behaviorControl: control(), behaviors: options('PLAY'),
      directionControl: control(), directions: options('SKIP_BACKWARD'), timestamp: control(), offset: control() },
    destination: { ...control(), options: options('frame-2') },
    overlay: { positionControl: control(), positions: options('CENTER'), closeOutsideControl: control(),
      backgroundControl: control(), color: control(), opacity: control() },
    transition: { control: control(), options: options('DISSOLVE'), directionControl: control(), directions: options('LEFT'),
      easingControl: control(), easings: options('CUSTOM_CUBIC'), duration: control(), bezierInput: control(),
      matchingControl: control(), flipControl: control() },
    resetState: { visible: true, canUpdate: true, scrollControl: control(), videoControl: control() }, condition: null };
}
function interactionSnapshot() {
  const rootActions = [action(root(0)), action(root(1)), action(root(2))];
  rootActions[2].condition = { visible: true, variable: control(), variableOptions: options('variable'),
    operatorControl: control(), operatorOptions: options('EQUALS'), value: { ...control(), resolvedType: 'STRING' },
    branches: [0, 1].map(branchIndex => ({ branchIndex, canAdd: true,
      actions: [action(branch(branchIndex, 0))], appendAction: action(branch(branchIndex, 1), true) })) };
  return { authorityKey: 'opening-1', editable: true, canAdd: true,
    activeAddress: root(1), rootActions, appendAction: action(root(3), true),
    matching: { canSelect: true }, trigger: { menu: { entries: options('ON_CLICK', 'ON_KEY_DOWN') },
      keyboard: control(), delay: control(), mediaHit: control() } };
}
function catalog(authorityKey, revision = 'animations-1', negativeIds = []) {
  return Object.freeze({ authorityKey, animationRevision: revision,
    navigationIds: Object.freeze(['frame-1', 'frame-2']), variantIds: Object.freeze([]),
    scrollIds: Object.freeze(['frame-2']), videoIds: Object.freeze([]),
    animationIds: Object.freeze(['animation']), negativeIds: Object.freeze([...negativeIds]),
    privateRecord: { mustNotEscape: true } });
}
function fixture(overrides = {}) {
  const state = { context: { available: true, editable: true, pageId: 'page-1', selectionId: 'frame-1',
      editorMode: 'PROTOTYPE', fileId: 'file-1', documentId: 'doc-1', actorId: 'actor-1',
      permission: 'edit', ingressEpoch: 3, uiEpoch: 1 },
    records: [{ id: 'page-1', type: 'PAGE', children: ['frame-1', 'frame-2'], unknown: { page: [1, false] } },
      { id: 'frame-1', type: 'FRAME', parentId: 'page-1', name: 'Source',
        prototypeInteractions: [{ id: 'interaction-1', actions: [{ type: 'URL', url: 'before' }] }], unknown: { frame: ['keep', null] } },
      { id: 'frame-2', type: 'FRAME', parentId: 'page-1', name: 'Destination', unknown: { target: ['keep', 9] } }],
    versions: ['0', '7', '12'], topology: 'page|source|destination', scope: [0, 1, 2], selectedIndex: 1,
    catalog: catalog('opening-1'), animationRevision: 'animations-1', snapshot: interactionSnapshot(), mainVisible: true,
    inWrite: false, events: [], executeCalls: [], metadata: null, projectionSource: null, assertionFailure: null };
  const source = () => state.context.available ? { page: state.records[0], node: state.records[state.selectedIndex] ?? null,
    topology: state.topology, records: state.scope.map(index => ({ owner: index ? 'document' : 'page',
      id: state.records[index].id, record: state.records[index], version: state.versions[index], fingerprint: fp(state.records[index]) })),
    ...(state.catalog ? { interactionCatalog: state.catalog } : {}) } : null;
  const native = new Proxy({ getContext: () => state.context, readSource: source,
    project(captured) { state.projectionSource = captured;return { visible: state.mainVisible, editable: state.context.editable,
      settings: { backgroundHex: 'FFFFFF' }, interaction: state.snapshot,
      node: { editable: state.context.editable, interactionsVisible: true, interactions: [{ id: 'interaction-1' }] } }; },
    executeNative(captured, command, metadata, operation) {
      state.executeCalls.push({ captured, command, operation });state.metadata = metadata;return true;
    },
    closeTransient: () => true, layout() {},
    withWrite(callback) {
      state.inWrite = true;state.events.push('write:enter');
      try { return callback(); } finally { state.inWrite = false;state.events.push('write:exit'); }
    }, ...overrides }, {
    get(target, key) {
      const value = target[key];if (typeof value !== 'function') return value;
      return (...args) => { try { return value(...args); }
        catch (error) { if (error?.code === 'ERR_ASSERTION') state.assertionFailure = error;throw error; } };
    },
  });
  const adapter = createInspectorPrototypeReactAdapter(native);
  const operation = (token, controller = new AbortController()) => ({ sectionToken: token,
    signal: controller.signal, isCurrent: () => adapter.isCurrent(token) });
  const plan = (index, after) => ({ owner: index ? 'document' : 'page', id: state.records[index].id,
    before: state.records[index], after, afterVersion: index ? String(Number(state.versions[index]) + 1) : '0' });
  const install = plans => { for (const item of plans) {
    const index = state.records.findIndex(record => record.id === item.id);state.records[index] = item.after;state.versions[index] = item.afterVersion;
  } };
  const allowOwnUi = () => {
    native.readDeferredSourceRecord = (owner, id) => {
      const index = state.records.findIndex(record => record.id === id);
      return index >= 0 && owner === (index ? 'document' : 'page')
        ? { record: state.records[index], version: state.versions[index] } : null;
    };
    native.deferredUiContextCurrent = (before, after) => Object.keys(before).length === Object.keys(after).length
      && Object.keys(before).every(key => Object.hasOwn(after, key)
        && (['selectionId', 'uiEpoch', 'available'].includes(key) || Object.is(before[key], after[key])));
    native.deferredInteractionCatalogCurrent = captured => captured.animationRevision === state.animationRevision
      && captured.negativeIds.every(id => !state.records.some(record => record.id === id));
  };
  const closeUi = () => { state.snapshot = null;state.catalog = null;state.context.uiEpoch++;return true; };
  return { state, native, adapter, operation, plan, install, source, allowOwnUi, closeUi };
}
const command = (kind, values = {}) => ({ kind, authorityKey: 'opening-1', ...values });
const field = (address = root(0)) => command('action-field', { address, field: 'link', value: 'after' });
function checked(f, value) { if (f.state.assertionFailure) throw f.state.assertionFailure;return value; }
function execute(f, value = field(), token = f.adapter.capture(), operation = f.operation(token)) {
  return checked(f, f.adapter.execute(token, value, operation));
}
const keyboardInput = () => ({ key: 'Enter', code: 'Enter', keyCode: 13,
  repeat: false, isComposing: false, shiftKey: false, ctrlKey: true, altKey: false, metaKey: false });

test('full Interaction union dispatches through the same section adapter with exact scalar commands', () => {
  const f = fixture(), token = f.adapter.capture();f.state.mainVisible = false;
  const values = [command('interaction-trigger', { value: 'ON_KEY_DOWN' }), command('interaction-delay', { value: '1.5' }),
    command('interaction-media-hit', { value: '2.5' }), command('interaction-keyboard', { keyCodes: [17, 13], triggerDevice: 'KEYBOARD' }),
    command('action-type', { address: root(0), value: 'NAVIGATE' }), command('action-select', { address: root(1) }),
    command('action-add', { address: root(3) }), command('action-remove', { address: root(0) }),
    command('action-move', { address: root(1), direction: -1 }), command('action-reorder', { address: root(0), targetIndex: 1 }),
    field(branch(1, 0)), command('action-boolean', { address: root(0), field: 'open-in-new-tab', value: false }),
    command('action-value', { address: root(0), field: 'variable-value', value: '3 + 4' }),
    command('condition-field', { address: root(2), field: 'operator', value: 'EQUALS' }),
    command('condition-value', { address: root(2), value: 'expected' }), command('easing-flip', { address: root(0) }),
    command('state-update', { address: root(0) }), command('matching-select'), command('interaction-close', { reason: 'outside' }),
    command('interaction-shift', { hidden: true })];
  for (const value of values) assert.equal(execute(f, value, token), true, value.kind);
  assert.deepEqual(f.state.executeCalls.map(call => call.command), values);
  assert.equal(f.adapter.isCurrent(token), true);assert.equal(f.adapter.interaction(), null);
});

test('main Prototype intents and absent Interaction/catalog ports retain compatibility', () => {
  const f = fixture();f.state.snapshot = null;f.state.catalog = null;
  assert.equal(execute(f, { kind: 'background', value: '112233' }), true);
  assert.equal(execute(f, { kind: 'interaction-open', interactionId: 'interaction-1' }), true);
  assert.equal(f.adapter.keyboardChord(f.adapter.capture(), keyboardInput()), null);
  for (const port of ['keyboardChord', 'readDeferredSourceRecord', 'deferredUiContextCurrent', 'deferredInteractionCatalogCurrent'])
    assert.throws(() => createInspectorPrototypeReactAdapter({ ...f.native, [port]: false }), new RegExp(port));
});

test('Interaction command capture strips private objects and freezes exact root/branch/keyboard copies', () => {
  const f = fixture(), address = branch(1, 0), value = { ...field(address), nodeRecord: f.state.records[1], callback() {}, activeActionIndex: 0 };
  assert.equal(execute(f, value), true);const captured = f.state.executeCalls[0].command;
  assert.deepEqual(captured, field(branch(1, 0)));assert.equal(Object.isFrozen(captured), true);
  assert.equal(Object.isFrozen(captured.address), true);assert.notEqual(captured.address, address);
  address.branchIndex = 0;assert.equal(captured.address.branchIndex, 1);
  const keyCodes = [17, 13];assert.equal(execute(f, command('interaction-keyboard', { keyCodes, triggerDevice: 'KEYBOARD', nodeRecord: {} })), true);
  keyCodes[0] = 91;assert.deepEqual(f.state.executeCalls[1].command.keyCodes, [17, 13]);
  assert.equal(Object.isFrozen(f.state.executeCalls[1].command.keyCodes), true);
});

test('stale opening, absent exact addresses and cross-root conditional commands cannot reach native', () => {
  const f = fixture(), token = f.adapter.capture();
  const values = [{ ...field(), authorityKey: 'opening-old' }, { ...field(), address: undefined },
    field({ ...branch(0, 0), actionIndex: 0 }), field({ ...branch(1, 0), branchIndex: 2 }),
    field(branch(0, 3)), command('state-update', { address: branch(0, 0) }),
    command('condition-field', { address: root(0), field: 'operator', value: 'EQUALS' }),
    command('action-reorder', { address: branch(0, 0), targetIndex: 1 }),
    command('action-field', { address: root(0), field: 'destination', value: 'foreign' })];
  for (const value of values) assert.equal(execute(f, value, token), false);
  assert.equal(f.state.executeCalls.length, 0);assert.equal(f.adapter.isCurrent(token), true);
});

test('readonly Interaction browsing remains possible while durable fields and State updates are denied', () => {
  const f = fixture();f.state.context.editable = false;f.state.context.permission = 'view';f.state.snapshot.editable = false;
  const token = f.adapter.capture();
  for (const value of [field(), command('interaction-trigger', { value: 'ON_CLICK' }),
    command('action-remove', { address: root(0) }), command('state-update', { address: root(0) })])
    assert.equal(execute(f, value, token), false);
  for (const value of [command('action-select', { address: root(0) }), command('matching-select'),
    command('interaction-close', { reason: 'escape' }), command('interaction-shift', { hidden: true })])
    assert.equal(execute(f, value, token), true);
  assert.equal(f.state.executeCalls.length, 4);
});

test('capabilities are reprojected inside the native writer before dispatch', () => {
  const f = fixture();f.native.withWrite = callback => { f.state.snapshot.rootActions[0].link.enabled = false;return callback(); };
  const token = f.adapter.capture();assert.equal(execute(f, field(), token), false);
  assert.equal(f.state.executeCalls.length, 0);assert.equal(f.adapter.isCurrent(token), true);
});

test('private source catalog passes only frozen declared scalars into native projection', () => {
  const f = fixture(), token = f.adapter.capture();assert.ok(f.adapter.read(token));
  const captured = f.state.projectionSource.interactionCatalog;
  assert.equal(Object.isFrozen(captured), true);assert.equal('privateRecord' in captured, false);
  assert.notEqual(captured, f.state.catalog);assert.notEqual(captured.navigationIds, f.state.catalog.navigationIds);
  assert.equal(Object.isFrozen(captured.navigationIds), true);assert.equal(captured.authorityKey, 'opening-1');
});

test('unfrozen malformed catalogs and mismatched projected opening authority fail closed', () => {
  for (const transform of [value => ({ ...value }), value => Object.freeze({ ...value, navigationIds: ['frame-1'] }),
    value => Object.freeze({ ...value, animationRevision: '' }),
    value => Object.freeze({ ...value, navigationIds: Object.freeze(['frame-1', 'frame-1']) })]) {
    const f = fixture();f.state.catalog = transform(f.state.catalog);assert.equal(f.adapter.capture(), null);
  }
  const f = fixture(), token = f.adapter.capture();f.state.snapshot.authorityKey = 'other-opening';
  assert.equal(f.adapter.read(token), null);assert.equal(f.adapter.isCurrent(token), false);
});

test('same-ID reopening and complete animation catalog revision changes retire old section receipts', () => {
  for (const next of [catalog('opening-2'), catalog('opening-1', 'animations-2')]) {
    const f = fixture(), token = f.adapter.capture();f.state.catalog = next;
    assert.equal(f.adapter.isCurrent(token), false);f.state.catalog = catalog('opening-1');
    assert.equal(execute(f, field(), token), false);assert.equal(f.state.executeCalls.length, 0);
  }
});

test('Interaction complete-record field prepare/install/ACK retains the held token and unknown fields', () => {
  const f = fixture(), before = clone(f.state.records), token = f.adapter.capture();
  f.native.executeNative = (source, value, metadata) => {
    const after = clone(source.node);after.prototypeInteractions[0].actions[0].url = value.value;
    const plans = [f.plan(1, after)];assert.equal(metadata.prepareInstall(plans), true);
    assert.equal(metadata.isInstallingCurrent(), true);f.install(plans);
    assert.equal(metadata.isInstallingCurrent(), true);assert.equal(metadata.acknowledgeInstall(plans), true);
    assert.equal(metadata.isCurrent(), true);return true;
  };
  assert.equal(execute(f, field(branch(1, 0)), token), true);
  before[1].prototypeInteractions[0].actions[0].url = 'after';assert.deepEqual(f.state.records, before);
  assert.deepEqual(f.state.versions, ['0', '8', '12']);assert.equal(f.adapter.isCurrent(token), true);
});

test('deferred terminal runs once only after ACK, native writer release and adapter held release', () => {
  const f = fixture();f.allowOwnUi();const token = f.adapter.capture();let calls = 0, saved, published;
  f.native.executeNative = (source, value, metadata) => {
    saved = metadata;const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];
    assert.equal(metadata.prepareInstall(plans), true);f.install(plans);assert.equal(metadata.acknowledgeInstall(plans), true);
    f.state.events.push('ack');assert.equal(metadata.deferUi(() => {
      calls++;f.state.events.push('terminal');assert.equal(f.state.inWrite, false);
      assert.equal(f.adapter.interaction(), null);assert.equal(metadata.isCurrent(), false);
      f.closeUi();f.adapter.release(token);published = f.adapter.capture();assert.ok(f.adapter.read(published));return true;
    }), true);return true;
  };
  assert.equal(execute(f, command('action-type', { address: root(0), value: 'URL' }), token), true);
  assert.deepEqual(f.state.events, ['write:enter', 'ack', 'write:exit', 'terminal']);assert.equal(calls, 1);
  assert.equal(f.adapter.isCurrent(token), false);assert.equal(f.adapter.isCurrent(published), true);
  assert.equal(saved.deferUi(() => { calls++;return true; }), false);assert.equal(calls, 1);
});

test('own transition marker acknowledges only the validated retired synchronous terminal exactly once', () => {
  const f = fixture();f.allowOwnUi();const token = f.adapter.capture();let acknowledgments = 0;
  const operation = { ...f.operation(token), acknowledgeOwnUiTransition() {
    acknowledgments++;assert.equal(f.adapter.isCurrent(token), false);assert.equal(f.adapter.interaction(), null);
    assert.equal(f.state.inWrite, false);return true;
  } };
  f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => f.closeUi());
  assert.equal(execute(f, command('interaction-close', { reason: 'escape' }), token, operation), true);
  assert.equal(acknowledgments, 1);
});

test('rejected terminals and unchanged ordinary operations never acknowledge an own scope retirement', () => {
  for (const mode of ['ordinary', 'no-op', 'terminal-false', 'foreign-record']) {
    const f = fixture();f.allowOwnUi();const token = f.adapter.capture();let acknowledgments = 0;
    const operation = { ...f.operation(token), acknowledgeOwnUiTransition() { acknowledgments++;return true; } };
    f.native.executeNative = (source, value, metadata) => {
      if (mode === 'ordinary') return true;
      return metadata.deferUi(() => {
        if (mode === 'no-op') return true;f.closeUi();
        if (mode === 'foreign-record') f.state.records[1] = clone(f.state.records[1]);return mode !== 'terminal-false';
      });
    };
    assert.equal(execute(f, field(), token, operation), ['ordinary', 'no-op'].includes(mode), mode);
    assert.equal(acknowledgments, 0, mode);
  }
});

test('a supplied own transition marker must accept synchronously without replacing the validated successor', () => {
  for (const mode of ['false', 'promise', 'throw', 'not-function', 'context', 'scope', 'record']) {
    const f = fixture();f.allowOwnUi();const token = f.adapter.capture();let acknowledgments = 0;
    const operation = { ...f.operation(token), acknowledgeOwnUiTransition: mode === 'not-function' ? true : () => {
      acknowledgments++;if (mode === 'false') return false;if (mode === 'promise') return Promise.resolve(true);
      if (mode === 'throw') throw new Error('marker failed');if (mode === 'context') f.state.context.actorId = 'foreign';
      if (mode === 'scope') f.state.topology += '|foreign';if (mode === 'record') f.state.records[2] = clone(f.state.records[2]);return true;
    } };
    f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => f.closeUi());
    assert.equal(execute(f, field(), token, operation), false, mode);
    assert.equal(acknowledgments, mode === 'not-function' ? 0 : 1, mode);
  }
});

test('deferred selection may replace the UI scope only with exact canonical readers and native identity fence', () => {
  const f = fixture();f.allowOwnUi();const token = f.adapter.capture();
  f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => {
    f.state.selectedIndex = 2;f.state.scope = [0, 2];f.state.context.selectionId = 'frame-2';f.state.context.uiEpoch++;
    f.state.topology = 'page|destination';f.closeUi();return true;
  });
  assert.equal(execute(f, command('matching-select'), token), true);assert.equal(f.adapter.isCurrent(token), false);
  assert.ok(f.adapter.capture());
});

test('deferred UI disappearance can finish after own unavailable context without omitting canonical record validation', () => {
  const f = fixture();f.allowOwnUi();const token = f.adapter.capture();
  f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => {
    f.state.context.available = false;f.state.context.uiEpoch++;f.state.snapshot = null;return true;
  });
  assert.equal(execute(f, command('interaction-close', { reason: 'escape' }), token), true);
  assert.equal(f.adapter.capture(), null);assert.equal(f.adapter.isCurrent(token), false);
});

test('optional deferred compatibility fallback accepts exact scope/no-op terminal and rejects omitted owner receipts', () => {
  const same = fixture(), token = same.adapter.capture();let calls = 0;
  same.native.executeNative = (source, value, metadata) => metadata.deferUi(() => { calls++;return true; });
  assert.equal(execute(same, field(), token), true);assert.equal(calls, 1);assert.equal(same.adapter.isCurrent(token), true);
  const omitted = fixture();omitted.native.executeNative = (source, value, metadata) => metadata.deferUi(() => {
    omitted.state.scope = [0, 1];omitted.state.topology = 'page|source';return true;
  });
  assert.equal(execute(omitted), false);
  const changed = fixture();changed.native.executeNative = (source, value, metadata) => metadata.deferUi(() => {
    changed.state.context.uiEpoch++;return true;
  });assert.equal(execute(changed), false);
});

test('direct source/UI changes without a deferred terminal retain strict rejection', () => {
  const f = fixture();f.allowOwnUi();f.native.executeNative = () => f.closeUi();
  const token = f.adapter.capture();assert.equal(execute(f, command('interaction-close', { reason: 'outside' }), token), false);
  assert.equal(f.adapter.isCurrent(token), false);
});

test('pending or unprepared Interaction successors never reach the deferred terminal', () => {
  for (const mode of ['pending', 'foreign', 'wrong-ack']) {
    const f = fixture();f.allowOwnUi();let calls = 0;
    f.native.executeNative = (source, value, metadata) => {
      assert.equal(metadata.deferUi(() => { calls++;return f.closeUi(); }), true);
      const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];
      if (mode !== 'foreign') assert.equal(metadata.prepareInstall(plans), true);
      f.install(mode === 'wrong-ack' ? [{ ...plans[0], after: clone(plans[0].after) }] : plans);
      if (mode === 'wrong-ack') assert.equal(metadata.acknowledgeInstall(plans), false);return true;
    };
    assert.equal(execute(f), false, mode);assert.equal(calls, 0, mode);
  }
});

test('defer registration while pending cannot sneak past the install ACK phase', () => {
  const f = fixture();f.allowOwnUi();let calls = 0;
  f.native.executeNative = (source, value, metadata) => {
    const plans = [f.plan(1, { ...source.node, name: 'Renamed' })];assert.equal(metadata.prepareInstall(plans), true);
    assert.equal(metadata.deferUi(() => { calls++;return true; }), false);f.install(plans);
    assert.equal(metadata.acknowledgeInstall(plans), true);return true;
  };
  assert.equal(execute(f), true);assert.equal(calls, 0);
});

test('failed/asynchronous native results and failed schedulers discard deferred terminals', () => {
  for (const mode of ['native-false', 'native-promise', 'scheduler-false', 'scheduler-promise']) {
    const f = fixture();f.allowOwnUi();let calls = 0;
    f.native.executeNative = (source, value, metadata) => {
      assert.equal(metadata.deferUi(() => { calls++;return f.closeUi(); }), true);
      return mode === 'native-false' ? false : mode === 'native-promise' ? Promise.resolve(true) : true;
    };
    if (mode.startsWith('scheduler')) f.native.withWrite = callback => { callback();return mode === 'scheduler-false' ? false : Promise.resolve(true); };
    assert.equal(execute(f), false, mode);assert.equal(calls, 0, mode);
  }
});

test('duplicate terminal registration fails the whole terminal instead of choosing a second owner', () => {
  const f = fixture();let calls = 0;
  f.native.executeNative = (source, value, metadata) => {
    assert.equal(metadata.deferUi(() => { calls++;return true; }), true);
    assert.equal(metadata.deferUi(() => { calls++;return true; }), false);return true;
  };
  assert.equal(execute(f), false);assert.equal(calls, 0);
});

test('abort/release/dispose/foreign context after native writer callback suppresses deferred work', () => {
  for (const mode of ['abort', 'release', 'dispose', 'foreign-context']) {
    const f = fixture(), token = f.adapter.capture(), controller = new AbortController();let calls = 0;
    f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => { calls++;return true; });
    f.native.withWrite = callback => {
      const outcome = callback();
      if (mode === 'abort') controller.abort();else if (mode === 'release') f.adapter.release(token);
      else if (mode === 'dispose') f.adapter.dispose();else f.state.context.actorId = 'actor-foreign';return outcome;
    };
    assert.equal(execute(f, field(), token, f.operation(token, controller)), false, mode);assert.equal(calls, 0, mode);
  }
});

test('terminal must return explicit synchronous acceptance and cannot finish after disposal', () => {
  for (const mode of ['false', 'undefined', 'promise', 'throw', 'dispose']) {
    const f = fixture();f.allowOwnUi();let calls = 0;
    f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => {
      calls++;f.closeUi();if (mode === 'false') return false;if (mode === 'undefined') return;
      if (mode === 'promise') return Promise.resolve(true);if (mode === 'throw') throw new Error('terminal failed');
      f.adapter.dispose();return true;
    });
    assert.equal(execute(f), false, mode);assert.equal(calls, 1, mode);
  }
});

test('nested commands and saved install metadata have no writer authority during deferred publication', () => {
  const f = fixture();f.allowOwnUi();const token = f.adapter.capture();let fresh;
  f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => {
    assert.equal(f.adapter.execute(token, field(), f.operation(token)), false);
    assert.equal(f.adapter.closeTransient(token, f.operation(token)), false);
    assert.equal(metadata.deferUi(() => true), false);assert.equal(metadata.prepareInstall([f.plan(1, { ...source.node, name: 'foreign' })]), false);
    f.closeUi();fresh = f.adapter.capture();assert.ok(f.adapter.read(fresh));
    assert.equal(f.adapter.execute(fresh, { kind: 'background', value: '334455' }, f.operation(fresh)), false);return true;
  });
  assert.equal(execute(f, command('interaction-close', { reason: 'escape' }), token), true);
  assert.equal(f.adapter.isCurrent(fresh), true);
});

test('a deferred scope shrink cannot conceal foreign replacements, versions, in-place edits or missing records', () => {
  for (const mode of ['ref', 'version', 'in-place', 'missing']) {
    const f = fixture();f.allowOwnUi();f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => {
      f.state.scope = [0, 2];f.state.selectedIndex = 2;f.state.context.selectionId = 'frame-2';f.state.context.uiEpoch++;f.closeUi();
      if (mode === 'ref') f.state.records[1] = clone(f.state.records[1]);
      else if (mode === 'version') f.state.versions[1] = 'foreign';
      else if (mode === 'in-place') f.state.records[1].unknown.frame.push('remote');
      else f.native.readDeferredSourceRecord = (owner, id) => id === 'frame-1' ? null : {
        record: f.state.records.find(value => value.id === id), version: id === 'page-1' ? '0' : '12' };
      return true;
    });assert.equal(execute(f), false, mode);
  }
});

test('native identity fence denies actor/permission/ingress changes even inside an explicit own terminal', () => {
  for (const [key, value] of [['actorId', 'foreign'], ['permission', 'owner'], ['ingressEpoch', 4], ['documentId', 'other-doc']]) {
    const f = fixture();f.allowOwnUi();f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => {
      f.closeUi();f.state.context[key] = value;return true;
    });assert.equal(execute(f), false, key);
  }
});

test('reentrant native terminal fence cannot replace its accepted UI context, scope or canonical records', () => {
  for (const mode of ['context', 'scope', 'record']) {
    const f = fixture();f.allowOwnUi();f.native.deferredUiContextCurrent = () => {
      if (mode === 'context') f.state.context.actorId = 'foreign';
      else if (mode === 'scope') { f.state.scope = [0, 1];f.state.topology += '|foreign'; }
      else f.state.records[2] = clone(f.state.records[2]);return true;
    };
    f.native.executeNative = (source, value, metadata) => metadata.deferUi(() => f.closeUi());
    assert.equal(execute(f), false, mode);
  }
});

function catalogCloseFixture() {
  const f = fixture();f.allowOwnUi();
  const keyframes = { 'frame-2': { opacity: [{ time: 0, value: 1 }] }, 'unreferenced-motion': {} };
  const revision = () => JSON.stringify({ keyframes,
    labels: Object.keys(keyframes).map(id => [id, f.state.records.find(record => record.id === id)?.name || '']) });
  f.state.catalog = catalog('opening-1', revision(), ['missing-target', 'unreferenced-motion']);
  const capturedCatalogs = [];
  f.native.deferredInteractionCatalogCurrent = captured => {
    capturedCatalogs.push(captured);
    return captured.animationRevision === revision()
      && captured.negativeIds.every(id => !f.state.records.some(record => record.id === id));
  };
  const project = f.native.project;
  f.native.project = source => ({ ...project(source), interactionOpen: !!f.state.snapshot });
  f.native.mainPanelFollowUpContextCurrent = (before, after) => !f.state.snapshot
    && Object.keys(before).length === Object.keys(after).length
    && Object.keys(before).every(key => Object.hasOwn(after, key)
      && (key === 'uiEpoch' || Object.is(before[key], after[key])));
  const close = () => { f.state.scope = [0, 1];f.state.topology = 'page|source';return f.closeUi(); };
  const change = kind => {
    if (kind === 'negative-target') {
      f.state.records.push({ id: 'missing-target', type: 'FRAME', name: 'Late target' });f.state.versions.push('1');
    } else if (kind === 'unreferenced-motion-track') keyframes['unreferenced-motion'].x = [{ time: 1, value: 30 }];
    else keyframes['new-unreferenced-motion'] = { opacity: [{ time: 0, value: 0.5 }] };
  };
  return { ...f, close, change, capturedCatalogs, revision };
}

for (const followUp of [false, true]) {
  test(`deferred Close retains the exact dropped negative and full Motion predecessor fence${followUp ? ' for its pinned main successor' : ''}`, () => {
    const f = catalogCloseFixture(), before = clone(f.state.records), versions = [...f.state.versions], token = f.adapter.capture();let markers = 0;
    const operation = { ...f.operation(token), acknowledgeOwnUiTransition() { markers++;return true; } };
    f.native.executeNative = (_source, _value, metadata) => metadata.deferUi(f.close);
    f.native.closeTransient = (_source, metadata) => metadata.deferUi(f.close);
    const accepted = followUp ? f.adapter.closeTransientForFollowUp(token, operation)
      : execute(f, command('interaction-close', { reason: 'escape' }), token, operation);
    if (followUp) {
      assert.equal(typeof accepted, 'string');assert.notEqual(accepted, token);assert.equal(f.adapter.isCurrent(accepted), true);
      assert.equal(f.adapter.read(accepted).interactionOpen, false);
    } else assert.equal(accepted, true);
    assert.equal(markers, 1);assert.equal(f.adapter.isCurrent(token), false);
    assert.deepEqual(f.state.records, before);assert.deepEqual(f.state.versions, versions);
    assert.ok(f.capturedCatalogs.length >= (followUp ? 5 : 3));
    assert.ok(f.capturedCatalogs.every(value => value.authorityKey === 'opening-1' && value.animationRevision === f.revision()
      && Object.isFrozen(value) && Object.isFrozen(value.negativeIds) && !Object.hasOwn(value, 'privateRecord')));
  });
}

for (const phase of ['terminal', 'marker', 'main-fence']) {
  for (const dependency of ['negative-target', 'unreferenced-motion-track', 'unreferenced-motion-add']) {
    test(`deferred Close denies ${dependency} arriving during ${phase} after the opened catalog is dropped`, () => {
      const f = catalogCloseFixture(), original = [...f.state.records], before = clone(original), versions = [...f.state.versions], token = f.adapter.capture();let markers = 0;
      const operation = { ...f.operation(token), acknowledgeOwnUiTransition() {
        markers++;if (phase === 'marker') f.change(dependency);return true;
      } };
      f.native.executeNative = (_source, _value, metadata) => metadata.deferUi(() => {
        f.close();if (phase === 'terminal') f.change(dependency);return true;
      });
      f.native.closeTransient = (_source, metadata) => metadata.deferUi(() => {
        f.close();if (phase === 'terminal') f.change(dependency);return true;
      });
      const mainFence = f.native.mainPanelFollowUpContextCurrent;
      f.native.mainPanelFollowUpContextCurrent = (beforeContext, afterContext) => {
        const accepted = mainFence(beforeContext, afterContext);if (phase === 'main-fence') f.change(dependency);return accepted;
      };
      const result = phase === 'main-fence' ? checked(f, f.adapter.closeTransientForFollowUp(token, operation))
        : execute(f, command('interaction-close', { reason: 'escape' }), token, operation);
      assert.equal(result, phase === 'main-fence' ? null : false);
      assert.equal(markers, phase === 'terminal' ? 0 : 1);assert.equal(f.adapter.isCurrent(token), false);
      // Positive acknowledged records and versions never changed. Only the
      // omitted negative/native Motion dependency invalidates this handoff.
      assert.deepEqual(f.state.records.slice(0, original.length), before);
      assert.deepEqual(f.state.versions.slice(0, versions.length), versions);
      original.forEach((record, index) => assert.equal(f.state.records[index], record));
      assert.equal(f.state.snapshot, null);assert.equal(f.state.catalog, null);
    });
  }
}

test('a dropped Interaction catalog cannot use optional exact-source compatibility without its native predecessor fence', () => {
  const f = catalogCloseFixture(), token = f.adapter.capture();delete f.native.deferredInteractionCatalogCurrent;let markers = 0;
  const operation = { ...f.operation(token), acknowledgeOwnUiTransition() { markers++;return true; } };
  f.native.executeNative = (_source, _value, metadata) => metadata.deferUi(f.close);
  assert.equal(execute(f, command('interaction-close', { reason: 'escape' }), token, operation), false);
  assert.equal(markers, 0);assert.equal(f.adapter.isCurrent(token), false);
});

for (const mode of ['false', 'promise', 'throw']) {
  test(`the deferred catalog fence must accept synchronously and denies ${mode}`, () => {
    const f = catalogCloseFixture(), token = f.adapter.capture();let markers = 0;
    const operation = { ...f.operation(token), acknowledgeOwnUiTransition() { markers++;return true; } };
    f.native.deferredInteractionCatalogCurrent = () => {
      if (mode === 'throw') throw new Error('catalog read failed');return mode === 'promise' ? Promise.resolve(true) : false;
    };
    f.native.executeNative = (_source, _value, metadata) => metadata.deferUi(f.close);
    assert.equal(execute(f, command('interaction-close', { reason: 'escape' }), token, operation), false);
    assert.equal(markers, 0);assert.equal(f.adapter.isCurrent(token), false);
  });
}

test('keyboard reader copies and freezes input/output under the current editable keyboard capability', () => {
  const f = fixture(), token = f.adapter.capture(), input = { ...keyboardInput(), document: f.state.records[1] }, codes = [17, 13];let received;
  f.native.keyboardChord = value => { received = value;return { keyCodes: codes, triggerDevice: 'KEYBOARD', record: {} }; };
  const result = checked(f, f.adapter.keyboardChord(token, input));
  assert.deepEqual(received, keyboardInput());assert.equal(Object.isFrozen(received), true);assert.notEqual(received, input);
  assert.deepEqual(result, { keyCodes: [17, 13], triggerDevice: 'KEYBOARD' });
  assert.equal(Object.isFrozen(result), true);assert.equal(Object.isFrozen(result.keyCodes), true);
  codes[0] = 91;input.key = 'Escape';assert.deepEqual(result.keyCodes, [17, 13]);assert.equal(received.key, 'Enter');
  assert.equal(f.state.executeCalls.length, 0);
});

test('keyboard read rejects stale/wrong token, readonly, hidden/disabled control and malformed input before native', () => {
  for (const mode of ['wrong-token', 'stale', 'readonly-context', 'readonly-interaction', 'hidden', 'disabled', 'key', 'code', 'keyCode', 'boolean']) {
    const f = fixture(), token = f.adapter.capture(), input = keyboardInput();let calls = 0;
    f.native.keyboardChord = () => { calls++;return { keyCodes: [13], triggerDevice: 'KEYBOARD' }; };
    if (mode === 'stale') f.state.catalog = catalog('opening-2');
    else if (mode === 'readonly-context') f.state.context.editable = false;
    else if (mode === 'readonly-interaction') f.state.snapshot.editable = false;
    else if (mode === 'hidden') f.state.snapshot.trigger.keyboard.visible = false;
    else if (mode === 'disabled') f.state.snapshot.trigger.keyboard.enabled = false;
    else if (mode === 'key') input.key = {};else if (mode === 'code') input.code = null;
    else if (mode === 'keyCode') input.keyCode = 13.5;else if (mode === 'boolean') input.repeat = 'false';
    assert.equal(f.adapter.keyboardChord(mode === 'wrong-token' ? 'unknown' : token, input), null, mode);assert.equal(calls, 0, mode);
  }
});

test('keyboard reader denies asynchronous, malformed device/codes and invalid complete scalar output', () => {
  for (const value of [null, Promise.resolve({ keyCodes: [13], triggerDevice: 'KEYBOARD' }),
    { keyCodes: [], triggerDevice: 'KEYBOARD' }, { keyCodes: [0], triggerDevice: 'KEYBOARD' },
    { keyCodes: [13.5], triggerDevice: 'KEYBOARD' }, { keyCodes: Array(17).fill(13), triggerDevice: 'KEYBOARD' },
    { keyCodes: [13], triggerDevice: 'MOUSE' }, { keyCodes: [Infinity], triggerDevice: 'GAMEPAD' }]) {
    const f = fixture({ keyboardChord: () => value });assert.equal(f.adapter.keyboardChord(f.adapter.capture(), keyboardInput()), null);
  }
});

test('keyboard reader rechecks source/context after native reads and after scalar getter copying', () => {
  for (const mode of ['native-context', 'native-record', 'output-getter', 'input-getter']) {
    const f = fixture(), token = f.adapter.capture(), input = keyboardInput();let calls = 0, outputReads = 0;
    f.native.keyboardChord = () => {
      calls++;if (mode === 'native-context') f.state.context.actorId = 'foreign';
      if (mode === 'native-record') f.state.records[2] = clone(f.state.records[2]);
      if (mode === 'output-getter') return { keyCodes: [13], get triggerDevice() {
        if (++outputReads === 2) f.state.context.actorId = 'foreign';return 'KEYBOARD';
      } };return { keyCodes: [13], triggerDevice: 'KEYBOARD' };
    };
    if (mode === 'input-getter') Object.defineProperty(input, 'shiftKey', { get() { f.state.context.actorId = 'foreign';return false; } });
    assert.equal(f.adapter.keyboardChord(token, input), null, mode);assert.equal(calls, mode === 'input-getter' ? 0 : 1, mode);
  }
});

test('keyboard reading cannot reenter a held durable writer or its deferred UI terminal', () => {
  const f = fixture();f.allowOwnUi();const token = f.adapter.capture();let calls = 0;
  f.native.keyboardChord = () => { calls++;return { keyCodes: [13], triggerDevice: 'KEYBOARD' }; };
  f.native.executeNative = (source, value, metadata) => {
    assert.equal(f.adapter.keyboardChord(token, keyboardInput()), null);
    return metadata.deferUi(() => { assert.equal(f.adapter.keyboardChord(token, keyboardInput()), null);return f.closeUi(); });
  };
  assert.equal(execute(f, field(), token), true);assert.equal(calls, 0);
});

test('the synchronous keyboard reader cannot recursively read chords or acquire a competing writer', () => {
  const f = fixture(), token = f.adapter.capture();let calls = 0;
  f.native.keyboardChord = () => {
    calls++;assert.equal(f.adapter.keyboardChord(token, keyboardInput()), null);
    assert.equal(f.adapter.execute(token, field(), f.operation(token)), false);
    assert.equal(f.adapter.closeTransient(token, f.operation(token)), false);
    assert.ok(f.adapter.read(token));return { keyCodes: [13], triggerDevice: 'KEYBOARD' };
  };
  assert.deepEqual(checked(f, f.adapter.keyboardChord(token, keyboardInput())), { keyCodes: [13], triggerDevice: 'KEYBOARD' });
  assert.equal(calls, 1);assert.equal(f.state.executeCalls.length, 0);
});

test('readonly browsing cannot acquire durable install authority through native command dispatch', () => {
  const f = fixture();f.state.context.editable = false;f.state.snapshot.editable = false;
  f.native.executeNative = (source, value, metadata) => {
    assert.equal(metadata.prepareInstall([f.plan(1, { ...source.node, name: 'forged readonly edit' })]), false);return true;
  };
  assert.equal(execute(f, command('action-select', { address: root(0) })), true);
  assert.equal(f.state.records[1].name, 'Source');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Bundle the actual typed Zustand store in memory; no source-string substitute.
const { outputFiles } = await build({ stdin: { contents: `export * from './src/features/inspector-prototype/store';`,
  resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorPrototypeStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const tick = async () => { await Promise.resolve();await Promise.resolve();await Promise.resolve(); };

/** Scoped native ports exercise presentation ownership and dispatch. Canonical
 * records stay in this fixture, independently asserted in full; actual native
 * planners/history/DOM and mounted IME behavior belong to integration gates. */
function fixture({ store, errors = [], rawToken, label = 'a' } = {}) {
  store ||= createInspectorPrototypeStore(error => errors.push(error));
  const native = { epoch: 0, editable: true, visible: true, interactionOpen: true,
    page: { id: `page-${label}`, prototypeDevice: 'PHONE', width: 320, height: 640, privateMetadata: { retained: [1, 2] } },
    node: { id: `node-${label}`, name: 'Screen', flowName: 'Original flow', description: 'Original description',
      descriptionHtml: '<p>Original <strong>description</strong></p>', interaction: { id: 'original', data: { retained: 'native' } }, privateMetadata: [3, 4] },
    history: [] };
  const calls = { capture: [], read: [], current: [], release: [], execute: [], close: [], layout: [] }, hooks = {}, captured = new Map();
  const model = () => ({ visible: native.visible, editable: native.editable,
    settings: { mode: 'PRESET', value: native.page.prototypeDevice, orientation: 'PORTRAIT', width: String(native.page.width), height: String(native.page.height),
      model: 'phone-a', models: [{ value: 'phone-a', label: 'Phone A' }, { value: 'phone-b', label: 'Phone B' }, { value: 'disabled', label: 'Disabled', disabled: true }],
      deviceGroups: [[{ value: 'PHONE', meta: 'Phone' }, { value: 'TABLET', meta: 'Tablet' }]], backgroundHex: 'EEEEEE', thumbnailUrl: '/thumb.png', thumbnailLabel: 'Thumbnail' },
    flows: [{ nodeId: native.node.id, name: native.node.flowName }],
    startingPoint: { nodeId: native.node.id, nodeName: native.node.name, name: native.node.flowName,
      description: native.node.description, descriptionHtml: native.node.descriptionHtml,
      destinations: [{ value: 'other-node', label: 'Other node' }], editable: native.editable },
    node: { id: native.node.id, editable: native.editable, makeVisible: true, interactionsVisible: true, ownInteractionCount: 1,
      interactions: [{ id: 'original', eventLabel: 'On click', actionLabel: 'Navigate to', changeTo: false, active: native.interactionOpen, inherited: false }],
      positionVisible: true, positionValue: 'SCROLL', positionOptions: [{ value: 'SCROLL', label: 'Scroll with parent' }, { value: 'FIXED', label: 'Fixed' }],
      overflowVisible: true, overflowEnabled: true, overflowValue: 'VERTICAL', overflowOptions: [{ value: 'VERTICAL', label: 'Vertical' }],
      video: { autoplay: false, loop: true, sound: false } },
    help: [{ id: 'connections', title: 'Connections', copy: 'Connect screens', icon: 'connection' },
      { id: 'running', title: 'Running', copy: 'Preview flows', icon: 'running' }], interactionOpen: native.interactionOpen });
  const records = () => structuredClone({ page: native.page, node: native.node });
  const engine = {
    capture() { const token = rawToken || `native-${label}-${calls.capture.length + 1}`;
      calls.capture.push(token);captured.set(token, native.epoch);hooks.capture?.(token);return token; },
    isCurrent(token) { calls.current.push(token);hooks.current?.(token);return captured.get(token) === native.epoch; },
    read(token) { calls.read.push(token);return hooks.read ? hooks.read(token) : model(); },
    execute(token, command, operation) {
      calls.execute.push({ token, command, operation });
      assert.equal(operation.sectionToken, token);assert.equal(operation.signal.aborted, false);assert.equal(operation.isCurrent(), true);
      if (hooks.execute) return hooks.execute(token, command, operation);
      const before = records();
      if (command.kind === 'flow-rename') native.node.flowName = command.value;
      else if (command.kind === 'flow-description') { native.node.description = command.text;native.node.descriptionHtml = command.html; }
      else if (command.kind === 'device') native.page.prototypeDevice = command.value;
      else throw new Error('Unimplemented fixture command: ' + command.kind);
      native.history.push({ before, after: records() });return true;
    },
    closeTransient(token, operation) {
      calls.close.push({ token, operation });assert.equal(operation.sectionToken, token);
      if (hooks.close) return hooks.close(token, operation);
      native.interactionOpen = false;return operation.isCurrent();
    },
    layout(token) { calls.layout.push(token);hooks.layout?.(token); },
    release(token) { calls.release.push(token);captured.delete(token);hooks.release?.(token); },
  };
  return { store, errors, native, engine, calls, hooks, model, records, captured,
    connect() { store.getState().connect(engine);return store.getState().token; },
    foreign(patch) { patch?.(native);native.epoch++; },
  };
}
const ui = state => ({ token: state.token, settingsExpanded: state.settingsExpanded, dismissedHints: state.dismissedHints,
  menu: state.menu, titleEditing: state.titleEditing, titleDraft: state.titleDraft,
  descriptionEditing: state.descriptionEditing, descriptionText: state.descriptionText, descriptionHtml: state.descriptionHtml });
const cleared = token => ({ token, settingsExpanded: false, dismissedHints: [], menu: null,
  titleEditing: false, titleDraft: '', descriptionEditing: false, descriptionText: '', descriptionHtml: '' });
function ownedCloseSuccessor(h, change = () => {}) {
  let sequence = 0;
  h.engine.closeTransientForFollowUp = (token, operation) => {
    h.calls.close.push({ token, operation });
    assert.equal(operation.sectionToken, token);assert.equal(operation.isCurrent(), true);
    h.native.interactionOpen = false;h.native.epoch++;
    const next = `owned-close-${++sequence}`;h.captured.set(next, h.native.epoch);
    change({ token, next, operation });
    assert.equal(operation.acknowledgeOwnUiTransition(), true);
    return next;
  };
}

for (const intent of [{ kind: 'menu', menu: 'device' }, { kind: 'menu', menu: 'model' }, { kind: 'menu', menu: 'position' },
  { kind: 'menu', menu: 'overflow' }, { kind: 'menu', menu: 'flow-destination' }, { kind: 'title' }, { kind: 'description' }]) {
  test(`owned close opens ${intent.kind === 'menu' ? intent.menu : intent.kind} once with the exact successor receipt`, () => {
    const h = fixture(), before = h.records(), receipt = h.connect(), anchor = { isConnected: true };
    ownedCloseSuccessor(h);const next = h.store.getState().followUp(receipt, intent, anchor);
    assert.ok(next);assert.notEqual(next, receipt);assert.equal(next, h.store.getState().token);
    assert.equal(h.calls.close.length, 1);assert.equal(h.calls.close[0].operation.anchor, anchor);
    assert.equal(h.calls.close[0].operation.signal.aborted, true);
    assert.equal(h.calls.close[0].operation.acknowledgeOwnUiTransition(), false, 'late marker grants no authority');
    assert.deepEqual(h.calls.capture, ['native-a-1'], 'handoff must not fresh-capture by owner ID');
    assert.deepEqual(h.calls.release, ['native-a-1']);assert.deepEqual(h.records(), before);assert.deepEqual(h.native.history, []);
    const state = h.store.getState();
    assert.equal(state.menu, intent.kind === 'menu' ? intent.menu : null);
    assert.equal(state.titleEditing, intent.kind === 'title');assert.equal(state.descriptionEditing, intent.kind === 'description');
    assert.equal(state.updateTitle(receipt, 'foreign'), false);assert.equal(state.updateDescription(receipt, 'foreign', ''), false);
    assert.equal(state.openMenu(receipt, 'device'), false);assert.equal(state.command(receipt, { kind: 'device', value: 'TABLET' }), false);
    assert.equal(h.calls.execute.length, 0);assert.deepEqual(h.errors, []);
  });
}

test('owned Show settings to Device keeps its explicit settings state while native history remains unchanged', () => {
  const h = fixture(), receipt = h.connect(), before = h.records();
  h.store.getState().showSettings(receipt);h.store.getState().dismissHint(receipt, 'running');ownedCloseSuccessor(h);
  const next = h.store.getState().followUp(receipt, { kind: 'menu', menu: 'device' });
  assert.ok(next);assert.equal(h.store.getState().settingsExpanded, true);
  assert.deepEqual(h.store.getState().dismissedHints, ['running']);assert.equal(h.store.getState().menu, 'device');
  assert.deepEqual(h.records(), before);assert.deepEqual(h.native.history, []);
  h.foreign();h.store.getState().publish();assert.equal(h.store.getState().settingsExpanded, false);
  assert.deepEqual(h.store.getState().dismissedHints, []);assert.equal(h.store.getState().menu, null);
});

for (const kind of ['title', 'description']) {
  test(`an owned ${kind} draft writes its successor exactly once and preserves all complete unknown fields`, () => {
    const h = fixture(), receipt = h.connect(), before = h.records();ownedCloseSuccessor(h);
    const next = h.store.getState().followUp(receipt, { kind });assert.ok(next);
    if (kind === 'title') {
      assert.equal(h.store.getState().updateTitle(next, 'After'), true);assert.equal(h.store.getState().finishTitle(next, true), true);
      assert.equal(h.store.getState().finishTitle(next, true), false);before.node.flowName = 'After';
    } else {
      assert.equal(h.store.getState().updateDescription(next, 'After', '<p>After</p>'), true);
      assert.equal(h.store.getState().finishDescription(next, true), true);assert.equal(h.store.getState().finishDescription(next, true), false);
      before.node.description = 'After';before.node.descriptionHtml = '<p>After</p>';
    }
    assert.deepEqual(h.records(), before);assert.equal(h.native.history.length, 1);
    assert.equal(h.calls.execute.length, 1);assert.equal(h.calls.execute[0].token, 'owned-close-1');
  });
}

for (const mode of ['missing-marker', 'disconnected-anchor', 'withdrawn-capability', 'foreign-read', 'subscriber-disconnect']) {
  test(`main follow-up denies ${mode} without applying UI to a guessed successor`, () => {
    const h = fixture(), receipt = h.connect(), before = h.records(), anchor = { isConnected: true };
    let off = () => {};
    if (mode === 'missing-marker') {
      h.engine.closeTransientForFollowUp = () => { h.native.epoch++;h.native.interactionOpen = false;
        h.captured.set('unmarked', h.native.epoch);return 'unmarked'; };
    } else {
      ownedCloseSuccessor(h, () => {
        if (mode === 'disconnected-anchor') anchor.isConnected = false;
        if (mode === 'withdrawn-capability') h.native.editable = false;
      });
    }
    if (mode === 'foreign-read') h.hooks.read = raw => {
      if (raw === 'owned-close-1') { delete h.hooks.read;h.store.getState().disconnect();return h.model(); }
      return h.model();
    };
    if (mode === 'subscriber-disconnect') off = h.store.subscribe(state => {
      if (state.token && state.token !== receipt) h.store.getState().disconnect();
    });
    assert.equal(h.store.getState().followUp(receipt, { kind: 'description' }, anchor), null);off();
    assert.equal(h.store.getState().descriptionEditing, false);assert.equal(h.store.getState().titleEditing, false);
    assert.equal(h.store.getState().menu, null);assert.deepEqual(h.calls.execute, []);
    assert.deepEqual(h.records(), before);assert.deepEqual(h.native.history, []);
    assert.ok(h.calls.release.includes(mode === 'missing-marker' ? 'unmarked' : 'owned-close-1'));
  });
}

test('a busy owned successor read cannot execute an old or new receipt reentrantly', () => {
  const h = fixture(), receipt = h.connect();ownedCloseSuccessor(h);
  h.hooks.read = token => {
    assert.equal(h.store.getState().command(receipt, { kind: 'device', value: 'TABLET' }), false);
    assert.equal(h.store.getState().followUp(h.store.getState().token, { kind: 'title' }), null);
    return h.model();
  };
  assert.ok(h.store.getState().followUp(receipt, { kind: 'menu', menu: 'device' }));assert.deepEqual(h.calls.execute, []);
});

test('capture/read/publication never closes the retained native Interaction editor; UI receipts translate to native tokens', () => {
  const h = fixture(), token = h.connect();
  assert.ok(token);assert.notEqual(token, h.calls.capture[0]);assert.equal(h.store.getState().snapshot.interactionOpen, true);
  h.store.getState().publish();h.store.getState().connect(h.engine);h.store.getState().layout(token);
  assert.deepEqual(h.calls.capture, ['native-a-1']);assert.deepEqual(h.calls.layout, ['native-a-1']);assert.deepEqual(h.calls.close, []);
  assert.equal(h.store.getState().token, token);assert.deepEqual(h.native.history, []);assert.deepEqual(h.errors, []);
});

test('the actual store copies and freezes only scalar DTOs, excluding complete records and DOM carriers', () => {
  const h = fixture(), raw = h.model(), anchor = { isConnected: true };
  raw.pageRecord = h.native.page;raw.startingPoint.record = h.native.node;raw.node.interactions[0].record = h.native.node.interaction;
  raw.settings.anchor = anchor;raw.settings.models[0].node = h.native.node;
  h.hooks.read = () => raw;h.connect();const snapshot = h.store.getState().snapshot;
  assert.notEqual(snapshot, raw);assert.notEqual(snapshot.settings, raw.settings);assert.notEqual(snapshot.startingPoint, raw.startingPoint);
  assert.equal('pageRecord' in snapshot, false);assert.equal('record' in snapshot.startingPoint, false);
  assert.equal('record' in snapshot.node.interactions[0], false);assert.equal('node' in snapshot.settings.models[0], false);assert.equal('anchor' in snapshot.settings, false);
  assert.equal(Object.isFrozen(snapshot), true);assert.equal(Object.isFrozen(snapshot.settings.deviceGroups[0][0]), true);
  assert.equal(Object.isFrozen(snapshot.node.interactions[0]), true);assert.equal(Object.isFrozen(snapshot.startingPoint.destinations), true);
  raw.startingPoint.name = 'Changed after read';raw.settings.models[0].label = 'Changed after read';
  assert.equal(snapshot.startingPoint.name, 'Original flow');assert.equal(snapshot.settings.models[0].label, 'Phone A');
});

test('UI settings/hints/menu no-ops cause no canonical write, history allocation or redundant state notification', () => {
  const h = fixture(), token = h.connect(), before = h.records();
  assert.equal(h.store.getState().showSettings(token), true);assert.equal(h.store.getState().dismissHint(token, 'connections'), true);
  assert.equal(h.store.getState().openMenu(token, 'device'), true);
  let notifications = 0;const off = h.store.subscribe(() => notifications++), reads = h.calls.read.length, closes = h.calls.close.length;
  assert.equal(h.store.getState().showSettings(token), false);assert.equal(h.store.getState().dismissHint(token, 'connections'), false);
  assert.equal(h.store.getState().dismissHint(token, 'unknown'), false);assert.equal(h.store.getState().openMenu(token, 'device'), false);
  assert.equal(h.store.getState().finishTitle(token, true), false);assert.equal(h.store.getState().finishDescription(token, true), false);
  assert.equal(notifications, 0);assert.equal(h.calls.read.length, reads);assert.equal(h.calls.close.length, closes);off();
  assert.equal(h.store.getState().closeMenu(token), true);assert.equal(h.store.getState().closeMenu(token), false);
  assert.deepEqual(h.records(), before);assert.deepEqual(h.native.history, []);assert.deepEqual(h.calls.execute, []);
});

test('readonly controls reject draft and mutation menu entrances while retaining harmless settings/help UI', () => {
  const h = fixture();h.native.editable = false;const token = h.connect(), before = h.records();
  assert.equal(h.store.getState().beginTitle(token), false);assert.equal(h.store.getState().beginDescription(token), false);
  for (const menu of ['device', 'model', 'position', 'overflow', 'flow-destination']) assert.equal(h.store.getState().openMenu(token, menu), false);
  assert.equal(h.store.getState().showSettings(token), true);assert.equal(h.store.getState().dismissHint(token, 'running'), true);
  assert.deepEqual(h.calls.close, []);assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.records(), before);
});

test('menu reachability uses current scalar capabilities and publication retires an unavailable menu', () => {
  const h = fixture(), token = h.connect();assert.equal(h.store.getState().openMenu(token, 'model'), true);
  h.hooks.read = () => { const value = h.model();value.settings.mode = 'CUSTOM';value.node.overflowEnabled = false;value.startingPoint.destinations = [];return value; };
  h.store.getState().publish();assert.equal(h.store.getState().menu, null);assert.equal(h.store.getState().token, token);
  for (const menu of ['model', 'overflow', 'flow-destination']) assert.equal(h.store.getState().openMenu(token, menu), false);
  assert.equal(h.store.getState().openMenu(token, 'position'), true);assert.deepEqual(h.calls.execute, []);
});

test('title composition drafts remain private UI until the component authorizes one terminal; Enter/blur cannot duplicate it', () => {
  const h = fixture(), token = h.connect(), before = h.records();
  assert.equal(h.store.getState().beginTitle(token), true);assert.equal(h.store.getState().beginTitle(token), false);
  // The component withholds terminal during IME composition. Store inputs have
  // no native preview or composition/DOM state, including intermediate text.
  assert.equal(h.store.getState().updateTitle(token, 'あ'), true);assert.equal(h.store.getState().updateTitle(token, 'あい'), true);
  assert.deepEqual(h.records(), before);assert.deepEqual(h.calls.execute, []);assert.equal('composing' in h.store.getState(), false);
  assert.equal(h.store.getState().finishTitle(token, true), true);assert.equal(h.store.getState().finishTitle(token, true), false);
  assert.deepEqual(h.records(), { page: before.page, node: { ...before.node, flowName: 'あい' } });
  assert.equal(h.native.history.length, 1);assert.deepEqual(h.native.history[0], { before, after: h.records() });
  assert.equal(h.calls.execute.length, 1);assert.equal(h.calls.execute[0].command.kind, 'flow-rename');
  assert.equal(h.store.getState().titleEditing, false);assert.equal(h.store.getState().snapshot.startingPoint.name, 'あい');
});

test('rich description retains independent text/html drafts and sends one complete terminal command', () => {
  const h = fixture(), token = h.connect(), before = h.records();
  assert.equal(h.store.getState().beginDescription(token), true);
  assert.equal(h.store.getState().descriptionText, before.node.description);assert.equal(h.store.getState().descriptionHtml, before.node.descriptionHtml);
  const text = 'Rich\nsecond line', html = '<p><strong>Rich</strong></p><p>second line</p>';
  assert.equal(h.store.getState().updateDescription(token, text, html), true);assert.equal(h.store.getState().updateDescription(token, text, html), false);
  h.store.getState().publish();assert.equal(h.store.getState().descriptionHtml, html);assert.deepEqual(h.records(), before);
  assert.equal(h.store.getState().finishDescription(token, true), true);assert.equal(h.store.getState().finishDescription(token, true), false);
  assert.deepEqual(h.calls.execute.map(value => value.command), [{ kind: 'flow-description', text, html }]);
  assert.deepEqual(h.records(), { page: before.page, node: { ...before.node, description: text, descriptionHtml: html } });
  assert.deepEqual(h.native.history, [{ before, after: h.records() }]);
});

test('unchanged and cancelled draft terminals close UI without native writes or rollback', () => {
  const h = fixture(), token = h.connect(), before = h.records();
  h.store.getState().beginTitle(token);assert.equal(h.store.getState().finishTitle(token, true), true);
  h.store.getState().beginTitle(token);h.store.getState().updateTitle(token, 'Discard');assert.equal(h.store.getState().finishTitle(token, false), true);
  h.store.getState().beginDescription(token);assert.equal(h.store.getState().finishDescription(token, true), true);
  h.store.getState().beginDescription(token);h.store.getState().updateDescription(token, 'Discard', '<p>Discard</p>');assert.equal(h.store.getState().finishDescription(token, false), true);
  assert.deepEqual(h.records(), before);assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.native.history, []);
  assert.deepEqual(ui(h.store.getState()), cleared(token));
});

test('same-lease publications preserve drafts only while their exact scalar baseline still matches', () => {
  const h = fixture(), token = h.connect();h.store.getState().beginTitle(token);h.store.getState().updateTitle(token, 'Private title');
  h.native.page.width = 400;h.store.getState().publish();assert.equal(h.store.getState().titleDraft, 'Private title');
  // Deliberately weak native test port: even if it wrongly reports current, the
  // presentation publisher must not preserve a draft over changed metadata.
  h.native.node.flowName = 'Other writer';h.store.getState().publish();
  assert.equal(h.store.getState().titleEditing, false);assert.equal(h.store.getState().titleDraft, '');assert.equal(h.store.getState().snapshot.startingPoint.name, 'Other writer');
  assert.equal(h.store.getState().finishTitle(token, true), false);
  h.store.getState().beginDescription(token);h.store.getState().updateDescription(token, 'Private description', '<p>Private</p>');
  h.store.getState().publish();assert.equal(h.store.getState().descriptionText, 'Private description');
  h.native.node.descriptionHtml = '<p>Other writer</p>';h.store.getState().publish();
  assert.equal(h.store.getState().descriptionEditing, false);assert.equal(h.store.getState().descriptionHtml, '');assert.equal(h.store.getState().finishDescription(token, true), false);
  assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.native.history, []);
});

test('foreign metadata invalidation clears every scoped UI field and releases once without overwriting foreign records', () => {
  const h = fixture(), token = h.connect();h.store.getState().showSettings(token);h.store.getState().dismissHint(token, 'connections');
  h.store.getState().openMenu(token, 'device');h.store.getState().beginDescription(token);h.store.getState().updateDescription(token, 'Discard', '<p>Discard</p>');
  const operation = h.calls.close.at(-1).operation;
  h.foreign(native => { native.node.description = 'Foreign';native.node.descriptionHtml = '<p>Foreign</p>'; });const foreign = h.records();
  h.store.getState().publish();const next = h.store.getState().token;
  assert.ok(next);assert.notEqual(next, token);assert.deepEqual(ui(h.store.getState()), cleared(next));assert.deepEqual(h.records(), foreign);
  assert.equal(operation.signal.aborted, true);assert.equal(operation.isCurrent(), false);assert.deepEqual(h.calls.release, ['native-a-1']);
  assert.equal(h.store.getState().finishDescription(token, true), false);assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.native.history, []);
});

test('stale displayed receipt is rejected before publication while authoritative current scope is recaptured', () => {
  const h = fixture(), token = h.connect();h.foreign(native => { native.node.id = 'node-new';native.node.flowName = 'New flow'; });
  assert.equal(h.store.getState().command(token, { kind: 'flow-rename', value: 'Stale' }), false);
  const next = h.store.getState().token;assert.notEqual(next, token);assert.equal(h.store.getState().snapshot.startingPoint.name, 'New flow');
  assert.equal(h.store.getState().openMenu(token, 'device'), false);assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.calls.release, ['native-a-1']);
});

test('disconnect/reconnect protects against native-token ABA with a new displayed receipt', () => {
  const h = fixture({ rawToken: 'reused-native-token' }), first = h.connect();h.store.getState().disconnect();const second = h.connect();
  assert.notEqual(first, second);assert.deepEqual(h.calls.capture, ['reused-native-token', 'reused-native-token']);
  assert.equal(h.store.getState().command(first, { kind: 'flow-rename', value: 'Old' }), false);assert.equal(h.store.getState().beginTitle(first), false);
  assert.equal(h.store.getState().command(second, { kind: 'device', value: 'TABLET' }), true);
  assert.equal(h.calls.execute[0].token, 'reused-native-token');assert.equal(h.calls.execute[0].operation.sectionToken, 'reused-native-token');
});

test('release reentrancy cannot overwrite a newer engine connection', async () => {
  const a = fixture({ label: 'a' }), b = fixture({ store: a.store, label: 'b' }), c = fixture({ store: a.store, label: 'c' });
  a.connect();a.hooks.release = () => c.connect();a.store.getState().connect(b.engine);await tick();
  assert.equal(a.store.getState().snapshot.node.id, 'node-c');assert.deepEqual(a.calls.release, ['native-a-1']);
  assert.equal(b.calls.capture.length, 0);assert.deepEqual(c.calls.capture, ['native-c-1']);assert.deepEqual(c.calls.release, []);
});

test('capture reentrancy releases the orphaned capture exactly once and publishes the new connection', async () => {
  const a = fixture(), b = fixture({ store: a.store, label: 'b' });a.hooks.capture = () => b.connect();a.connect();await tick();
  assert.equal(a.store.getState().snapshot.node.id, 'node-b');assert.deepEqual(a.calls.release, ['native-a-1']);assert.deepEqual(a.calls.read, []);
  assert.deepEqual(b.calls.capture, ['native-b-1']);assert.deepEqual(b.calls.release, []);assert.deepEqual(a.calls.close, []);
});

test('read reentrancy and an old read exception cannot retire the replacement connection', async () => {
  const a = fixture(), b = fixture({ store: a.store, label: 'b' });
  a.hooks.read = () => { b.connect();throw new Error('old read failed'); };a.connect();await tick();
  assert.equal(a.store.getState().snapshot.node.id, 'node-b');assert.deepEqual(a.calls.release, ['native-a-1']);assert.deepEqual(b.calls.release, []);
  assert.equal(a.errors.length, 1);assert.match(a.errors[0].message, /old read failed/);
});

test('isCurrent reentrancy disconnects safely before an action can reach native execution', () => {
  const h = fixture(), token = h.connect();h.hooks.current = () => { delete h.hooks.current;h.store.getState().disconnect(); };
  assert.equal(h.store.getState().command(token, { kind: 'device', value: 'TABLET' }), false);
  assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.calls.release, ['native-a-1']);assert.deepEqual(ui(h.store.getState()), cleared(null));
});

test('disconnect during native execution aborts the held operation and prevents any late UI acceptance', () => {
  const h = fixture(), token = h.connect();let held;
  h.hooks.execute = (_token, _command, operation) => { held = operation;h.store.getState().disconnect();assert.equal(operation.signal.aborted, true);assert.equal(operation.isCurrent(), false);return true; };
  assert.equal(h.store.getState().command(token, { kind: 'device', value: 'TABLET' }), false);
  assert.equal(held.signal.aborted, true);assert.deepEqual(h.calls.release, ['native-a-1']);assert.deepEqual(ui(h.store.getState()), cleared(null));
  assert.equal(h.store.getState().command(token, { kind: 'device', value: 'PHONE' }), false);assert.equal(h.calls.execute.length, 1);
});

test('a throwing title terminal is consumed once, reported and released, with no retry on blur', () => {
  const h = fixture(), token = h.connect(), before = h.records();h.store.getState().beginTitle(token);h.store.getState().updateTitle(token, 'Changed');
  h.hooks.execute = () => { throw new Error('native terminal failed'); };
  assert.equal(h.store.getState().finishTitle(token, true), false);assert.equal(h.store.getState().finishTitle(token, true), false);
  assert.equal(h.calls.execute.length, 1);assert.equal(h.errors.length, 1);assert.deepEqual(h.calls.release, ['native-a-1']);
  assert.notEqual(h.store.getState().token, token);assert.equal(h.store.getState().titleEditing, false);assert.deepEqual(h.records(), before);assert.deepEqual(h.native.history, []);
});

test('release exceptions do not block cleanup or overwrite a replacement connection', () => {
  const a = fixture(), b = fixture({ store: a.store, label: 'b' });a.connect();a.hooks.release = () => { throw new Error('release failed'); };
  a.store.getState().connect(b.engine);assert.equal(a.store.getState().snapshot.node.id, 'node-b');assert.equal(a.errors.length, 1);
  assert.deepEqual(a.calls.release, ['native-a-1']);assert.deepEqual(b.calls.release, []);a.store.getState().publish();assert.deepEqual(a.calls.release, ['native-a-1']);
});

test('rejected and throwing explicit openers install no draft/menu and never allocate history', () => {
  const h = fixture(), token = h.connect();h.hooks.close = () => false;
  assert.equal(h.store.getState().openMenu(token, 'device'), false);assert.equal(h.store.getState().beginTitle(token), false);
  assert.equal(h.store.getState().beginDescription(token), false);assert.deepEqual(ui(h.store.getState()), cleared(token));
  h.hooks.close = () => { throw new Error('close failed'); };
  assert.equal(h.store.getState().beginTitle(token), false);assert.notEqual(h.store.getState().token, token);
  assert.equal(h.errors.length, 1);assert.deepEqual(h.calls.release, ['native-a-1']);assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.native.history, []);
});

test('UI cancellation clears private draft/menu without closing the native editor or rewriting records; idle cancellation is a no-op', () => {
  const h = fixture(), token = h.connect(), before = h.records();h.store.getState().showSettings(token);h.store.getState().dismissHint(token, 'running');
  h.store.getState().beginTitle(token);h.store.getState().updateTitle(token, 'Discard');const closes = h.calls.close.length;
  h.store.getState().cancelInteractions();assert.equal(h.store.getState().titleEditing, false);assert.equal(h.store.getState().titleDraft, '');
  assert.equal(h.store.getState().settingsExpanded, true);assert.deepEqual(h.store.getState().dismissedHints, ['running']);assert.equal(h.calls.close.length, closes);
  const reads = h.calls.read.length;
  let notified = 0;const off = h.store.subscribe(() => notified++);h.store.getState().cancelInteractions();assert.equal(notified, 0);off();
  assert.equal(h.calls.read.length, reads, 'idle cancellation must not read or republish native presentation');
  assert.deepEqual(h.records(), before);assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.native.history, []);
});

test('layout uses the native capture token without read/publication feedback or transient closure; anchors remain operation-local', () => {
  const h = fixture(), token = h.connect(), reads = h.calls.read.length, captures = h.calls.capture.length;
  h.store.getState().layout(token);assert.equal(h.calls.read.length, reads);assert.equal(h.calls.capture.length, captures);assert.deepEqual(h.calls.close, []);
  assert.deepEqual(h.calls.layout, ['native-a-1']);const anchor = { isConnected: true, fixture: 'ephemeral' };
  assert.equal(h.store.getState().command(token, { kind: 'device', value: 'TABLET' }, anchor), true);
  assert.equal(h.calls.execute[0].operation.anchor, anchor);assert.equal(Object.isFrozen(h.calls.execute[0].command), true);
  assert.equal(Object.isFrozen(h.calls.execute[0].operation), true);assert.equal('anchor' in h.store.getState(), false);
  assert.equal(JSON.stringify(ui(h.store.getState())).includes('ephemeral'), false);
  assert.equal(h.store.getState().command(token, { kind: 'device', value: 'PHONE' }, { isConnected: false }), false);assert.equal(h.calls.execute.length, 1);
});

test('busy native layout rejects reentrant commands and coalesces its publication without a layout loop', () => {
  const h = fixture(), token = h.connect(), reads = h.calls.read.length;h.hooks.layout = () => {
    assert.equal(h.store.getState().command(token, { kind: 'device', value: 'TABLET' }), false);h.store.getState().publish();
  };
  h.store.getState().layout(token);assert.equal(h.calls.read.length, reads + 1);assert.equal(h.calls.layout.length, 1);assert.deepEqual(h.calls.execute, []);
});

test('native navigation may retire its lease after executing; the old receipt never owns the new scope', () => {
  const h = fixture(), token = h.connect();h.store.getState().showSettings(token);
  h.hooks.execute = (_token, command) => { assert.deepEqual(command, { kind: 'flow-select', nodeId: 'destination' });
    h.foreign(native => { native.node.id = 'destination';native.node.flowName = 'Destination flow'; });return true; };
  assert.equal(h.store.getState().command(token, { kind: 'flow-select', nodeId: 'destination' }), false);
  const next = h.store.getState().token;assert.notEqual(next, token);assert.equal(h.store.getState().snapshot.node.id, 'destination');
  assert.equal(h.store.getState().settingsExpanded, false);assert.equal(h.store.getState().beginTitle(token), false);assert.equal(h.calls.execute.length, 1);
});

test('a publication requested from read is deferred, then coalesced without closing native interaction', async () => {
  const h = fixture();h.hooks.read = () => { delete h.hooks.read;h.store.getState().publish();h.store.getState().publish();return h.model(); };
  const token = h.connect();await tick();assert.equal(h.store.getState().token, token);assert.equal(h.calls.read.length, 2);
  assert.equal(h.calls.capture.length, 1);assert.deepEqual(h.calls.close, []);assert.deepEqual(h.calls.release, []);
});

test('subscriber retirement during draft consumption prevents native dispatch instead of writing a foreign owner', () => {
  const h = fixture(), token = h.connect(), before = h.records();h.store.getState().beginTitle(token);h.store.getState().updateTitle(token, 'Discard');
  const off = h.store.subscribe(state => { if (!state.titleEditing) h.store.getState().disconnect(); });
  assert.equal(h.store.getState().finishTitle(token, true), false);off();
  assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.records(), before);assert.deepEqual(h.calls.release, ['native-a-1']);assert.equal(h.store.getState().token, null);
});

test('an invisible or missing presentation retires the held lease and all scoped UI without any rollback', () => {
  for (const missing of [false, true]) {
    const h = fixture(), token = h.connect();h.store.getState().showSettings(token);h.store.getState().dismissHint(token, 'running');
    h.store.getState().beginDescription(token);h.store.getState().updateDescription(token, 'Discard', '<p>Discard</p>');const before = h.records();
    if (missing) h.hooks.read = () => null;else h.native.visible = false;
    h.store.getState().publish();assert.deepEqual(ui(h.store.getState()), cleared(null));
    assert.deepEqual(h.calls.release, ['native-a-1']);assert.deepEqual(h.records(), before);assert.deepEqual(h.calls.execute, []);assert.deepEqual(h.native.history, []);
  }
});

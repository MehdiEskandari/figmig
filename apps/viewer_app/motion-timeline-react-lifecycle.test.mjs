import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createMotionTimelineNativeAdapter } from './viewer-app/motion-timeline-native-adapter.js';
import { createMotionTimelineController } from './viewer-app/motion-timeline-controller.js';
import { readMotionTimelinePresentation } from './viewer-app/motion-timeline-presentation.js';

const actual = await build({ stdin: { resolveDir: fileURLToPath(new URL('.', import.meta.url)), contents: `
  export * from './src/features/motion-timeline/store';
  export * from './src/features/motion-timeline/controller';
  export * from './src/features/motion-timeline/host';
  export { createElement } from 'react';export { renderToStaticMarkup } from 'react-dom/server';` },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import { createRequire } from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const ui = await import(`data:text/javascript;base64,${Buffer.from(actual.outputFiles[0].contents).toString('base64')}`);
const clone = value => structuredClone(value);
const numeric = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity', 'cornerRadius'];
const fixtures = [];
afterEach(() => {
  for (const h of fixtures.splice(0)) {
    h.facade.dispose();h.controller.stopPlayback();h.adapter.dispose();
    assert.deepEqual(h.errors, [], 'dependency/assertion errors cannot masquerade as stale-scope denial');
  }
});

/** Real Zustand, native adapter, native controller/planners and scalar projector.
 * Canonical records, private installed-receipt WeakSets and complete history are
 * explicit bounded ports. These are lifecycle tests, not main-app ACK, mounted
 * caret, realtime receiver, rendering, or native RAF performance acceptance. */
function fixture() {
  const node = { id: 'alpha', name: 'Alpha', type: 'FRAME', x: 10.25, y: 20.5, width: 120, height: 90,
    rotation: 5, opacity: .75, cornerRadius: 6, fills: [{ type: 'SOLID', color: '#ABCDEF', private: ['keep'] }],
    strokes: [{ type: 'SOLID', color: '#112233' }], strokeWeight: 2, effects: [{ type: 'DROP_SHADOW', radius: 8 }], private: { keep: true } };
  const state = { activeToolbarMode: 'motion', motionCurrentTimeMs: 250, motionDurationMs: 2000, motionZoomPercent: 100,
    motionPlaying: false, motionLoop: false, motionAutoKeyframe: false,
    motionKeyframes: { alpha: { unknownImported: [{ time: 10, value: { private: ['keep'] } }] },
      other: { x: [{ time: 10, value: 33, unknown: ['keep'] }] } },
    motionValuesByNode: { other: { width: 75, unknown: ['keep'] } }, unknown: ['keep'] };
  const scope = { epoch: 0, revision: 0, editable: true, available: true, selected: 'alpha' };
  const history = [], hooks = {}, errors = [], calls = { capture: [], successor: [], execute: [], release: [], persisted: 0 };
  const sources = new WeakSet(), receipts = new WeakSet();let run = null, controller, adapter, store;
  const facts = () => ({ node, nodeJSON: JSON.stringify(node), keyframes: state.motionKeyframes, values: state.motionValuesByNode,
    keyframesJSON: JSON.stringify(state.motionKeyframes), valuesJSON: JSON.stringify(state.motionValuesByNode),
    scope: JSON.stringify(scope), duration: state.motionDurationMs, zoom: state.motionZoomPercent,
    playing: state.motionPlaying, loop: state.motionLoop, auto: state.motionAutoKeyframe,
    historyJSON: JSON.stringify(history) });
  const equal = (a, b) => Object.keys(a).every(key => a[key] === b[key]);
  const records = () => clone({ node, state, history });
  const eligible = kind => scope.available && state.activeToolbarMode === 'motion'
    && (kind !== 'author' || scope.editable && scope.selected === node.id);
  const exact = source => sources.has(source) && eligible(source.kind) && equal(source.facts, facts());
  const receiptCurrent = receipt => receipts.has(receipt) && receipt.installed && equal(receipt.after, facts());
  const invoke = (name, ...args) => {
    try { return hooks[name]?.(...args); } catch (error) { errors.push(error);throw error; }
  };
  const captureSource = kind => {
    invoke('capture', kind);if (!eligible(kind)) return null;
    const source = { kind, facts: facts(), state: { ...state }, node, nodeId: node.id };
    sources.add(source);return source;
  };
  const view = () => readMotionTimelinePresentation({ state, node,
    target: { kind: 'document', id: scope.selected, title: node.name, selectionCount: 1, primaryOnly: false },
    available: eligible('transport'), editable: eligible('author'), timelineVisible: true, inspectorVisible: true,
    displayVersion: scope.revision, frameVersion: state.motionCurrentTimeMs });
  controller = createMotionTimelineController({ state, root: null,
    windowRef: { performance: { now: () => 100 }, requestAnimationFrame: () => 1, cancelAnimationFrame() {} },
    getActiveNodeId: () => scope.selected, getActiveNode: () => scope.selected === node.id ? node : null,
    getNodeById: id => id === node.id ? node : null,
    commitAuthoring(request) {
      if (!run || !request.operation.isCurrent() || !exact(run.source)) return false;
      const before = records(), plan = request.createPlan(run.source);
      if (!plan || !request.operation.isCurrent() || !exact(run.source)) return false;
      state.motionKeyframes = plan.keyframes;state.motionValuesByNode = plan.valuesByNode;state.motionCurrentTimeMs = plan.currentTimeMs;
      scope.revision++;history.push({ before, label: plan.metadata.label });
      const receipt = { source: run.source, plan, installed: true, persisted: false, after: facts() };
      receipts.add(receipt);run.receipt = receipt;invoke('installed', receipt, request.operation);
      if (!request.operation.isCurrent() || !receiptCurrent(receipt) || request.publish(plan) !== true) return false;
      return true;
    },
    onPresentation() { invoke('publish'); },
    onCommit() { if (run?.receipt && receiptCurrent(run.receipt)) { run.receipt.persisted = true;calls.persisted++; } },
  });
  adapter = createMotionTimelineNativeAdapter({ captureSource,
    sourceCurrent(source, receipt) {
      invoke('current', source, receipt);
      if (exact(source)) return true;
      const expected = receipt || run?.source === source && run.receipt;
      return !!expected && expected.source === source && receiptCurrent(expected);
    },
    presentation: view,
    prepare: operation => operation.isCurrent() === true,
    run(source, command, operation) {
      calls.execute.push({ token: operation.token, command: clone(command), operation });
      run = { source, command, operation, receipt: null };invoke('run', operation, command);
      if (!operation.isCurrent()) return null;
      if (hooks.bareResult !== undefined) return hooks.bareResult;
      let accepted;
      if (command.kind === 'value') accepted = controller.setMotionValue(command.property, command.value, operation);
      else if (command.kind === 'keyframe') accepted = controller.addKeyframes([command.property],
        Object.hasOwn(command, 'value') ? { values: { [command.property]: command.value } } : {}, operation);
      else if (command.kind === 'add-animation') accepted = controller.addKeyframe('x', command.value, operation);
      else {
        if (command.kind === 'time' || command.kind === 'seek') controller.setCurrentTime(command.value);
        else if (command.kind === 'duration') controller.setDuration(command.value);
        else if (command.kind === 'zoom') controller.setZoom(command.value);
        else if (command.kind === 'play') controller.togglePlayback();
        else if (command.kind === 'loop') controller.setLoop(!state.motionLoop);
        else if (command.kind === 'auto') controller.setAutoKeyframe(!state.motionAutoKeyframe);
        else if (command.kind === 'collapse') controller.stopPlayback();
        const receipt = { source, installed: true, persisted: true, after: facts() };receipts.add(receipt);run.receipt = receipt;accepted = true;
      }
      invoke('ran', operation, command);return accepted ? run.receipt : null;
    },
    accept(source, command, receipt) {
      if (!run || run.source !== source || run.command !== command || run.receipt !== receipt
        || !receiptCurrent(receipt) || !receipt.persisted) return null;
      const successor = captureSource(source.kind);receipt.acceptedSource = successor;return successor;
    },
    finalize(source, command, receipt, operation) { return exact(source) && receiptCurrent(receipt) && operation.isCurrent(); },
  });
  // Count only UI openings, not private native source projections/ACK reads.
  const engine = { ...adapter,
    capture(kind) { calls.capture.push(kind);return adapter.capture(kind); },
    captureSuccessor(token, kind) { calls.successor.push({ token, kind });return adapter.captureSuccessor(token, kind); },
    release(token) { calls.release.push(token);return adapter.release(token); },
  };
  store = ui.createMotionTimelineStore(error => errors.push(error));const facade = ui.createMotionTimelineReactController(store);
  const h = { node, state, scope, history, hooks, calls, errors, controller, adapter, engine, store, facade, view, records,
    s: () => store.getState(), begin(field = 'x', value) {
      const initial = value ?? (field === 'currentTime' ? view().transport.currentTimeText : field === 'duration' ? view().transport.durationText
        : view().numericFields.find(entry => entry.property === field).valueText);
      const receipt = store.getState().begin(field, initial);assert.ok(receipt);return receipt;
    }, foreign() { scope.epoch++;adapter.cancel();store.getState().publish(view()); } };
  facade.install(engine);facade.publish(view());fixtures.push(h);return h;
}

test('scalar snapshots freeze declared metadata, keep unknown decorative tracks and exclude native records', () => {
  const h = fixture(), raw = clone(h.view());raw.secret = h.node;raw.transport.secret = () => {};
  raw.numericFields[0].record = h.node;raw.tracks[0].markers[0].nativeValue = { paints: ['private'] };
  const copied = ui.copyMotionTimelineSnapshot(raw);assert.ok(Object.isFrozen(copied) && Object.isFrozen(copied.numericFields[0]));
  assert.equal(copied.secret, undefined);assert.equal(copied.transport.secret, undefined);assert.equal(copied.numericFields[0].record, undefined);
  assert.equal(copied.tracks[0].markers[0].nativeValue, undefined);assert.equal(h.calls.capture.length, 0);
  raw.numericFields[0].valueText = 'foreign';assert.notEqual(copied.numericFields[0].valueText, 'foreign');
});

for (const property of numeric) test(`${property}: drafts are UI-only and Enter plus blur creates one native terminal`, () => {
  const h = fixture(), before = h.records(), receipt = h.begin(property);h.s().input(receipt, '37.125');
  assert.deepEqual(h.records(), before);assert.equal(h.calls.execute.length, 0);
  assert.equal(h.s().finish(receipt, 'enter', '37.125'), true);assert.equal(h.s().finish(receipt, 'blur', '99'), false);
  assert.equal(h.s().input(receipt, 'late'), false);assert.equal(h.calls.execute.length, 1);assert.equal(h.history.length, 1);
  assert.deepEqual(h.calls.execute[0].command, { kind: 'value', property, value: '37.125' });
  assert.equal(typeof receipt, 'string');assert.deepEqual(h.s().fields, {});
  assert.deepEqual(h.state.motionKeyframes.other, before.state.motionKeyframes.other);assert.deepEqual(h.node, before.node);
});

test('Escape and clean blur release once without native authoring; late events cannot reacquire', () => {
  const h = fixture(), before = h.records(), first = h.begin();h.s().input(first, 'discard');
  assert.equal(h.s().finish(first, 'escape', 'discard'), true);assert.equal(h.s().finish(first, 'blur', 'discard'), false);
  const second = h.begin();assert.equal(h.s().finish(second, 'blur', h.view().numericFields[0].valueText), true);
  assert.equal(h.calls.execute.length, 0);assert.equal(h.calls.release.length, 2);assert.deepEqual(h.records(), before);
});

test('native frame publications preserve exact draft/lease without recapture', () => {
  const h = fixture(), receipt = h.begin();h.s().input(receipt, '12.345 unfinished');
  for (const time of [300, 500, 750]) { h.state.motionCurrentTimeMs = time;h.s().publish(h.view()); }
  assert.deepEqual(h.s().fields.x, { receipt, value: '12.345 unfinished' });assert.equal(h.calls.capture.length, 1);
  assert.equal(h.s().snapshot.transport.currentTimeMs, 750);assert.equal(h.calls.execute.length, 0);
});

for (const [field, kind, values] of [['currentTime', 'time', ['400', '625']], ['duration', 'duration', ['3000', '4000']]]) {
  test(`${field} preserves historical live preferences on one exact lease and adds no blur history`, () => {
    const h = fixture(), receipt = h.begin(field), beforeHistory = clone(h.history);
    for (const value of values) assert.equal(h.s().input(receipt, value), true);
    assert.equal(h.s().finish(receipt, 'blur', values.at(-1)), true);assert.equal(h.s().finish(receipt, 'enter', '9'), false);
    assert.equal(h.calls.capture.length, 1);assert.equal(h.calls.execute.length, 2);
    assert.equal(h.calls.execute[0].token, h.calls.execute[1].token);assert.deepEqual(h.calls.execute.map(entry => entry.command.kind), [kind, kind]);
    assert.deepEqual(h.history, beforeHistory);assert.equal(h.calls.persisted, 0);assert.equal(h.calls.release.length, 1);
  });
}

for (const field of ['seek', 'zoom']) for (const reason of ['end', 'cancel']) test(`${field} range ${reason} retires once and preserves applied preferences`, () => {
  const h = fixture(), receipt = h.s().beginRange(field);assert.ok(receipt);
  for (const value of field === 'seek' ? ['350', '700'] : ['125', '150']) assert.equal(h.s().inputRange(receipt, value), true);
  const expected = field === 'seek' ? 700 : 150;
  h.s().publish(h.view());assert.equal(h.s().ranges[field].receipt, receipt);
  assert.equal(h.s().finishRange(receipt, reason), true);assert.equal(h.s().finishRange(receipt, 'end'), false);
  assert.equal(h.s().inputRange(receipt, '99'), false);assert.equal(h.calls.capture.length, 1);assert.equal(h.calls.release.length, 1);
  assert.equal(h.calls.execute[0].token, h.calls.execute[1].token);assert.equal(h.history.length, 0);
  assert.equal(field === 'seek' ? h.state.motionCurrentTimeMs : h.state.motionZoomPercent, expected);
});

test('IME blur queues one terminal until compositionend; no intermediate numeric authoring', () => {
  const h = fixture(), receipt = h.begin();h.s().composition(receipt, true, '3');h.s().input(receipt, '37');
  assert.equal(h.s().finish(receipt, 'blur', '37'), false);assert.equal(h.s().finish(receipt, 'blur', '37'), false);
  assert.equal(h.calls.execute.length, 0);assert.equal(h.s().composition(receipt, false, '37.5'), true);
  assert.equal(h.calls.execute.length, 1);assert.equal(h.calls.execute[0].command.value, '37.5');assert.equal(h.history.length, 1);
  assert.equal(h.s().composition(receipt, false, 'late'), false);
});

test('IME outgoing command queues on its exact opening and retains the initiating input string', () => {
  const h = fixture(), receipt = h.begin(), command = { kind: 'keyframe', property: 'x', value: '0037.500' };
  h.s().composition(receipt, true, '0037.500');const gesture = h.s().beginCommand(command);
  assert.equal(h.s().command(command, gesture), false);assert.equal(h.calls.execute.length, 0);
  assert.equal(h.s().composition(receipt, false, '0037.500'), true);
  assert.deepEqual(h.calls.execute.map(entry => entry.command), [{ kind: 'value', property: 'x', value: '0037.500' }, command]);
  assert.equal(h.history.length, 2);assert.equal(h.calls.successor.length, 1);
});

test('foreign publication drops composing queue and draft without replay or same-ID reacquisition', () => {
  const h = fixture(), receipt = h.begin();h.s().composition(receipt, true, '77');h.s().beforeTransition();h.foreign();
  assert.deepEqual(h.s().fields, {});assert.equal(h.s().composition(receipt, false, '77'), false);
  assert.equal(h.s().input(receipt, '77'), false);assert.equal(h.calls.execute.length, 0);assert.equal(h.calls.capture.length, 1);
});

test('transport composition delays live updates and applies only the final native preference once', () => {
  const h = fixture(), receipt = h.begin('duration');h.s().composition(receipt, true, '3');h.s().input(receipt, '3500');
  assert.equal(h.calls.execute.length, 0);assert.equal(h.s().composition(receipt, false, '3500'), true);
  assert.equal(h.calls.execute.length, 1);assert.equal(h.state.motionDurationMs, 3500);assert.equal(h.history.length, 0);
  assert.equal(h.s().finish(receipt, 'blur', '3500'), true);assert.equal(h.calls.execute.length, 1);
});

for (const command of [{ kind: 'keyframe', property: 'x', value: '0037.500' }, { kind: 'keyframe', property: 'fill' },
  { kind: 'add-animation', value: '0037.500' }, { kind: 'play' }]) test(`${command.kind}/${command.property || ''} dirty blur→click uses exact completion, preserving raw value`, () => {
  const h = fixture(), receipt = h.begin();h.s().input(receipt, '0037.500');const gesture = h.s().beginCommand(command);
  assert.ok(gesture);assert.equal(h.s().finish(receipt, 'blur', '0037.500'), true);
  assert.equal(h.s().command(command, gesture), true);assert.equal(h.s().command(command, gesture), false);
  assert.deepEqual(h.calls.execute.map(entry => entry.command), [{ kind: 'value', property: 'x', value: '0037.500' }, command]);
  assert.equal(h.calls.capture.length, 1);assert.equal(h.calls.successor.length, 1);
  assert.equal(h.calls.successor[0].token, h.calls.execute[0].token);
  assert.equal(h.history.length, command.kind === 'play' ? 1 : 2);assert.equal(h.calls.persisted, command.kind === 'play' ? 1 : 2);
});

test('clean diamond adds only a keyframe, while advanced diamonds omit explicit structured values', () => {
  const h = fixture(), receipt = h.begin(), command = { kind: 'keyframe', property: 'x', value: '10.25' }, gesture = h.s().beginCommand(command);
  assert.equal(h.s().finish(receipt, 'blur', '10.25'), true);assert.equal(h.s().command(command, gesture), true);
  assert.deepEqual(h.calls.execute.map(entry => entry.command), [command]);assert.equal(h.history.length, 1);
  assert.equal(h.s().command({ kind: 'keyframe', property: 'dropShadow' }), true);
  assert.deepEqual(h.calls.execute.at(-1).command, { kind: 'keyframe', property: 'dropShadow' });
});

test('dirty keyboard diamond settles one value then separately authors original raw string', () => {
  const h = fixture(), receipt = h.begin();h.s().input(receipt, '008.250');
  assert.equal(h.s().command({ kind: 'keyframe', property: 'x', value: '008.250' }), true);
  assert.deepEqual(h.calls.execute.map(entry => entry.command), [{ kind: 'value', property: 'x', value: '008.250' }, { kind: 'keyframe', property: 'x', value: '008.250' }]);
  assert.equal(h.calls.successor.length, 1);assert.equal(h.history.length, 2);
});

test('accepted live preference blur→button also uses the exact native transport completion', () => {
  const h = fixture(), receipt = h.begin('duration');h.s().composition(receipt, true, '3000');
  const command = { kind: 'loop' }, gesture = h.s().beginCommand(command);h.s().command(command, gesture);
  assert.equal(h.s().composition(receipt, false, '3000'), true);
  assert.deepEqual(h.calls.execute.map(entry => entry.command), [{ kind: 'duration', value: '3000' }, command]);
  assert.equal(h.calls.successor.length, 1);assert.equal(h.calls.successor[0].token.kind, 'transport');assert.equal(h.history.length, 0);
});

for (const change of ['canonical', 'access', 'cancel', 'missing-successor']) test(`deferred click refuses ${change} after its accepted blur`, () => {
  const h = fixture(), receipt = h.begin(), command = { kind: 'keyframe', property: 'x', value: '44' };
  h.s().input(receipt, '44');const gesture = h.s().beginCommand(command);assert.equal(h.s().finish(receipt, 'blur', '44'), true);
  if (change === 'canonical') h.state.motionValuesByNode = clone(h.state.motionValuesByNode);
  if (change === 'access') h.scope.epoch++;
  if (change === 'cancel') h.s().cancelInteractions();
  if (change === 'missing-successor') h.engine.captureSuccessor = undefined;
  const before = h.records();assert.equal(h.s().command(command, gesture), false);assert.deepEqual(h.records(), before);
  assert.equal(h.calls.capture.length, 1);assert.equal(h.calls.execute.length, 1);assert.equal(h.history.length, 1);
});

test('cancelled/mismatched pointer receipts cannot fall back to a fresh native capture', () => {
  const h = fixture(), command = { kind: 'play' }, receipt = h.s().beginCommand(command);h.s().cancelCommand(receipt);
  assert.equal(h.s().command(command, receipt), false);const next = h.s().beginCommand(command);
  assert.equal(h.s().command({ kind: 'loop' }, next), false);assert.equal(h.calls.capture.length, 0);assert.equal(h.calls.execute.length, 0);
});

test('operation lifetime remains current through exact native install and consumed author token', () => {
  const h = fixture(), receipt = h.begin();let checked = 0;
  h.hooks.installed = (_nativeReceipt, operation) => { assert.equal(operation.isCurrent(), true);assert.equal(h.s().writing(), true);checked++; };
  h.hooks.ran = operation => { assert.equal(operation.isCurrent(), true);checked++; };
  assert.equal(h.s().finish(receipt, 'enter', '21'), true);assert.equal(checked, 2);
  assert.equal(h.calls.execute[0].operation.isCurrent(), false);assert.equal(h.s().writing(), false);
});

test('cancel during actual private execution denies it and aborts the old operation', () => {
  const h = fixture(), receipt = h.begin(), before = h.records();
  h.hooks.run = operation => { h.s().cancelInteractions();assert.equal(operation.isCurrent(), false); };
  assert.equal(h.s().finish(receipt, 'enter', '21'), false);assert.deepEqual(h.records(), before);
  assert.equal(h.calls.execute[0].operation.signal.aborted, true);assert.equal(h.s().input(receipt, 'late'), false);
});

test('idle native preparation cancellation cannot reject a legitimate first opening', () => {
  const h = fixture();let notifications = 0;const unsubscribe = h.store.subscribe(() => notifications++);
  h.s().cancelInteractions();assert.equal(notifications, 0);
  h.hooks.capture = () => h.s().cancelInteractions();assert.ok(h.begin());assert.equal(h.calls.capture.length, 1);unsubscribe();
});

test('readonly denies author fields/keyframes/Add but retains allowed native transport controls', () => {
  const h = fixture();h.scope.editable = false;h.s().publish(h.view());const before = h.records();
  assert.equal(h.s().begin('x', '10'), null);assert.equal(h.s().command({ kind: 'keyframe', property: 'x', value: '10' }), false);
  assert.equal(h.s().command({ kind: 'add-animation', value: '10' }), false);assert.equal(h.s().command({ kind: 'loop' }), true);
  assert.deepEqual(h.node, before.node);assert.deepEqual(h.state.motionKeyframes, before.state.motionKeyframes);assert.equal(h.history.length, 0);
});

test('a bare native true is rejected by the actual adapter and never authors/history-commits', () => {
  const h = fixture(), receipt = h.begin(), before = h.records();h.hooks.bareResult = true;
  assert.equal(h.s().finish(receipt, 'enter', '55'), false);assert.deepEqual(h.records(), before);assert.equal(h.calls.persisted, 0);
});

test('invalid publication drops an active draft and reports it without any native authoring', () => {
  const h = fixture(), receipt = h.begin(), raw = clone(h.view());h.s().input(receipt, 'pending');raw.progressRatio = NaN;
  h.s().publish(raw);assert.equal(h.s().snapshot, null);assert.deepEqual(h.s().fields, {});assert.equal(h.calls.execute.length, 0);
  assert.equal(h.errors.length, 1);assert.match(h.errors[0].message, /Invalid Motion presentation/);h.errors.length = 0;
});

// Small explicit connected-element/capture-listener ports. They model DOM
// ownership/fences only; the separate mounted browser QA owns browser focus,
// native event ordering, IME platform behavior, and retained caret assertions.
function dom() {
  const listeners = new Map(), windowListeners = new Map();
  const add = (map, name, fn) => { const list = map.get(name) || [];list.push(fn);map.set(name, list); };
  const remove = (map, name, fn) => map.set(name, (map.get(name) || []).filter(value => value !== fn));
  const doc = { addEventListener: (name, fn) => add(listeners, name, fn), removeEventListener: (name, fn) => remove(listeners, name, fn),
    defaultView: { addEventListener: (name, fn) => add(windowListeners, name, fn), removeEventListener: (name, fn) => remove(windowListeners, name, fn) } };
  function element(attributes = {}, classes = [], parent = null) {
    const own = { nodeType: 1, isConnected: true, ownerDocument: doc, attributes, classes, parent, children: [], value: '',
      getAttribute: key => Object.hasOwn(attributes, key) ? attributes[key] : null, hasAttribute: key => Object.hasOwn(attributes, key),
      contains(other) { return other === own || own.children.some(child => child.contains(other)); },
      matches(selector) { return selector.split(',').some(part => {
        const s = part.trim();if (s.startsWith('.')) return classes.includes(s.slice(1));
        const match = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(s);
        return !!match && own.hasAttribute(match[1]) && (match[2] === undefined || own.getAttribute(match[1]) === match[2]);
      }); },
      closest(selector) { return own.matches(selector) ? own : parent?.closest(selector) || null; },
      querySelectorAll(selector) { return own.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); } };
    parent?.children.push(own);return own;
  }
  const root = element(), outside = element(), row = element({}, ['motion-inspector-field'], root), input = element({ 'data-motion-field': 'x' }, [], row);
  input.value = '0012.250';const diamond = element({ 'data-motion-keyframe': 'x' }, [], row);
  const play = element({ 'data-motion-play': '' }, [], root), addButton = element({ 'data-motion-add-animation': '' }, [], root);
  const event = target => ({ target, composedPath: () => [target], prevented: 0, stopped: 0,
    preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; }, stopImmediatePropagation() {} });
  const send = (type, target, extra = {}) => { const e = Object.assign(event(target), extra);for (const fn of [...listeners.get(type) || []]) fn(e);return e; };
  return { doc, root, outside, input, diamond, play, addButton, element, listeners, windowListeners, send,
    blur: () => { for (const fn of [...windowListeners.get('blur') || []]) fn(); } };
}

test('controller reads initiating numeric/X input raw strings and refuses ambiguous/disconnected roots', () => {
  const d = dom();assert.deepEqual(ui.motionCommandForElement(d.diamond, d.root), { kind: 'keyframe', property: 'x', value: '0012.250' });
  assert.deepEqual(ui.motionCommandForElement(d.addButton, d.root), { kind: 'add-animation', value: '0012.250' });
  d.input.isConnected = false;assert.equal(ui.motionCommandForElement(d.diamond, d.root), null);d.input.isConnected = true;
  d.element({ 'data-motion-field': 'x' }, [], d.root);assert.equal(ui.motionCommandForElement(d.addButton, d.root), null);
});

test('outside pointer settles dirty field once; a composing outside pointer+click stays blocked', () => {
  const h = fixture(), d = dom();h.facade.render('inspector', d.root);const first = h.begin();h.s().input(first, '33');
  assert.equal(d.send('pointerdown', d.outside).prevented, 0);assert.equal(h.history.length, 1);assert.deepEqual(h.s().fields, {});
  const next = h.begin();h.s().composition(next, true, '44');assert.equal(d.send('pointerdown', d.outside).prevented, 1);
  assert.equal(h.s().composition(next, false, '44'), true);assert.equal(d.send('click', d.outside).prevented, 1);
  assert.equal(h.history.length, 2);assert.equal(h.calls.execute.length, 2);
});

test('owned composing diamond queues exact command and blocks its outgoing click companion', () => {
  const h = fixture(), d = dom();h.facade.render('inspector', d.root);const receipt = h.begin();h.s().composition(receipt, true, d.input.value);
  assert.equal(d.send('pointerdown', d.diamond).prevented, 1);assert.equal(h.calls.execute.length, 0);
  assert.equal(h.s().composition(receipt, false, d.input.value), true);assert.equal(d.send('click', d.diamond).prevented, 1);
  assert.deepEqual(h.calls.execute.at(-1).command, { kind: 'keyframe', property: 'x', value: '0012.250' });assert.equal(h.history.length, 2);
});

test('window loss cancels unresolved composition without delayed authoring; ordinary dirty blur settles once', () => {
  const h = fixture(), d = dom();h.facade.render('inspector', d.root);const first = h.begin();h.s().composition(first, true, '55');d.blur();
  assert.equal(h.s().composition(first, false, '55'), false);assert.equal(h.calls.execute.length, 0);
  const next = h.begin();h.s().input(next, '22');d.blur();assert.equal(h.history.length, 1);assert.equal(h.calls.execute.length, 1);
});

test('disconnect/rebootstrap keeps retained slots and one capture fence without duplicate listeners', () => {
  const h = fixture(), d = dom(), remove = h.facade.render('inspector', d.root), timeline = d.element();h.facade.render('timeline', timeline);
  assert.equal(d.listeners.get('pointerdown').length, 1);const receipt = h.begin();h.s().input(receipt, '88');h.facade.disconnect();
  assert.equal(h.s().finish(receipt, 'blur', '88'), false);assert.equal(h.calls.execute.length, 0);assert.equal(d.listeners.get('pointerdown').length, 1);
  h.facade.install(h.engine);h.facade.publish(h.view());const next = h.begin();h.s().input(next, '99');d.send('pointerdown', d.outside);
  assert.equal(h.calls.execute.length, 1);remove();assert.equal(d.listeners.get('pointerdown').length, 1);h.facade.dispose();
  assert.equal(d.listeners.get('pointerdown').length, 0);assert.equal(d.windowListeners.get('blur').length, 0);
});

test('actual hosts SSR share the same retained draft and scalar ranges without native recapture', () => {
  const h = fixture(), receipt = h.begin();h.s().input(receipt, '0012.250');const original = h.store.getInitialState;h.store.getInitialState = h.store.getState;
  try {
    const inspector = ui.renderToStaticMarkup(ui.createElement(ui.MotionInspectorHost, { store: h.store, controller: h.facade, container: {} }));
    const timeline = ui.renderToStaticMarkup(ui.createElement(ui.MotionTimelineHost, { store: h.store, controller: h.facade, container: {} }));
    assert.match(inspector, /data-motion-inspector="react"/);assert.match(inspector, /value="0012\.250"/);assert.match(timeline, /data-motion-scrubber/);
    assert.equal(h.calls.capture.length, 1);assert.equal(h.calls.execute.length, 0);
  } finally { h.store.getInitialState = original; }
});

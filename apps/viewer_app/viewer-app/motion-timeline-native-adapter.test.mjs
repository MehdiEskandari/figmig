/** Actual adapter + native Motion transaction/controller/planner/presentation.
 * Canonical capture, installation, exact receipt WeakSets and history/storage
 * are explicit fixture ports, not main-app acceptance or browser/latency proof.
 * No fixture port grants permission from a UI snapshot or a bare true ACK.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createMotionTimelineNativeAdapter } from './motion-timeline-native-adapter.js';
import { createMotionAuthoringTransaction } from './motion-authoring-transaction.js';
import { createMotionTimelineController } from './motion-timeline-controller.js';
import { readMotionTimelinePresentation } from './motion-timeline-presentation.js';

const clone = value => structuredClone(value);
const numeric = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity', 'cornerRadius'];
const advanced = ['fill', 'strokePaint', 'strokeWeight', 'dropShadow'];
const guard = () => ({ isCurrent: () => true }); // UI execution identity, never a native permission or ACK.

function fixture() {
  const node = { id: 'alpha', type: 'FRAME', name: 'Alpha', x: 17.25, y: 24.5,
    width: 150, height: 90, rotation: 5, opacity: .735, cornerRadius: 6.25,
    fills: [{ type: 'SOLID', color: '#ABCDEF', privatePaint: { expression: ['retained'] } }],
    strokes: [{ type: 'SOLID', color: '#112233' }], strokeWeight: 2.5,
    effects: [{ type: 'DROP_SHADOW', color: '#000000', radius: 8 }],
    privateNode: { retained: ['canonical native record'] } };
  const parent = { id: 'frame', locked: false, unknown: { retained: true } };
  const style = { id: 'style', paints: [{ privateExpression: { retained: true } }] };
  const page = { id: 'page', privatePage: ['retained'] };
  const state = { activeToolbarMode: 'motion', motionDurationMs: 2000,
    motionCurrentTimeMs: 375, motionZoomPercent: 125, motionLoop: true,
    motionAutoKeyframe: true, motionPlaying: false,
    motionKeyframes: {
      alpha: { rotation: [{ time: 0, value: 5 }, { time: 1200, value: 35, privateKeyframe: 'retained' }],
        unknownImported: [{ time: 500, value: { expression: ['never DTO'] }, privateField: true }] },
      unrelated: { fill: [{ time: 250, value: { privatePaint: ['retained'] } }] },
    },
    motionValuesByNode: { alpha: { cornerRadius: 6.25, privateValue: { retained: ['authored'] } },
      unrelated: { x: 11.125, privateValue: { retained: true } } },
    privateState: { preserved: true } };
  const scope = { page, actor: 'actor-A', account: 'account-A', file: 'file-A',
    epoch: 0, revision: 0, recordVersion: 1, variablesRevision: 3,
    selection: ['alpha'], kind: 'document', editable: true, available: true,
    historyApplying: false, historyDepth: 0 };
  const nodes = new Map([['alpha', node]]), parents = new Map([['frame', parent]]), styles = new Map([['style', style]]);
  const history = { undo: [{ label: 'foreign undo', unknown: true }], redo: [{ label: 'foreign redo' }] };
  const hooks = {}, events = [], sources = new WeakSet(), installed = new WeakSet(), transports = new WeakSet();
  let uiRun = null, adapter, transaction, controller;
  const h = { state, scope, nodes, parents, styles, history, hooks, events,
    counts: { captures: 0, prepare: 0, run: 0, install: 0, history: 0, persist: 0, finalize: 0 } };
  const invoke = (name, ...args) => hooks[name]?.(...args);
  function facts() {
    const selected = nodes.get(scope.selection[0]) || null;
    return { page: scope.page, node: selected, parent: parents.get('frame'), style: styles.get('style'),
      keyframes: state.motionKeyframes, values: state.motionValuesByNode,
      scope: JSON.stringify({ ...scope, page: undefined }),
      pageJSON: JSON.stringify(scope.page), nodeJSON: JSON.stringify(selected),
      parentJSON: JSON.stringify(parents.get('frame')), styleJSON: JSON.stringify(styles.get('style')),
      keyframesJSON: JSON.stringify(state.motionKeyframes), valuesJSON: JSON.stringify(state.motionValuesByNode),
      mode: state.activeToolbarMode, duration: state.motionDurationMs, zoom: state.motionZoomPercent,
      loop: state.motionLoop, auto: state.motionAutoKeyframe, playing: state.motionPlaying };
  }
  const equal = (a, b, omit = []) => Object.keys(a).every(key => omit.includes(key) || a[key] === b[key]);
  const eligible = kind => scope.available && !!scope.page && state.activeToolbarMode === 'motion'
    && (kind !== 'author' || scope.editable && !parents.get('frame')?.locked
      && !nodes.get(scope.selection[0])?.locked && ['document', 'local'].includes(scope.kind)
      && !!nodes.get(scope.selection[0]));
  function captureSource(kind) {
    h.counts.captures++;invoke('capture', kind);
    if (!eligible(kind)) return null;
    const source = { kind, facts: facts(), node: nodes.get(scope.selection[0]) || null,
      state: { ...state }, nodeId: scope.selection[0] || '', privateNativeSource: { expression: ['secret'] } };
    sources.add(source);return source;
  }
  function exact(source) { return sources.has(source) && eligible(source.kind) && equal(source.facts, facts()); }
  function receiptCurrent(receipt) {
    return !!receipt && (installed.has(receipt) || transports.has(receipt))
      && equal(receipt.after, facts());
  }
  function nativeCurrent(source, receipt) {
    if (exact(source.ui)) return true;
    return installed.has(receipt) && receipt.source === source && receiptCurrent(receipt);
  }
  function undoCurrent(receipt) {
    return installed.has(receipt) && receipt.historyCommitted
      && history.undo === receipt.undo && history.redo === receipt.redo
      && JSON.stringify(history.undo) === receipt.undoJSON && JSON.stringify(history.redo) === receipt.redoJSON;
  }
  transaction = createMotionAuthoringTransaction({
    prepare(metadata) { return !!uiRun && uiRun.operation.isCurrent() === true
      && !scope.historyApplying && scope.historyDepth === 0 && eligible('author')
      && typeof metadata.interactionId === 'string'; },
    capture() {
      const ui = captureSource('author');
      return ui && equal(ui.facts, uiRun.source.facts) ? { ui, state: ui.state, node: ui.node, nodeId: ui.nodeId } : null;
    },
    current: nativeCurrent,
    stageHistory(source, plan, metadata) {
      if (!nativeCurrent(source) || metadata.isCurrent() !== true) return null;
      return { undo: history.undo, redo: history.redo, before: clone({ keyframes: state.motionKeyframes,
        values: state.motionValuesByNode, time: state.motionCurrentTimeMs }), plan };
    },
    install(source, plan, staged, metadata) {
      if (!nativeCurrent(source) || staged.plan !== plan || metadata.isCurrent() !== true) return null;
      const before = { keyframes: state.motionKeyframes, values: state.motionValuesByNode,
        time: state.motionCurrentTimeMs, revision: scope.revision };
      state.motionKeyframes = plan.keyframes;state.motionValuesByNode = plan.valuesByNode;
      state.motionCurrentTimeMs = plan.currentTimeMs;scope.revision++;
      const receipt = { source, plan, staged, before, after: facts(), historyCommitted: false, persisted: false };
      installed.add(receipt);uiRun.receipt = receipt;h.counts.install++;
      invoke('installed', receipt);return receipt;
    },
    acknowledge(source, plan, staged, receipt) {
      const observed = invoke('ack', receipt);
      if (observed !== undefined && observed !== true) return false;
      return installed.has(receipt) && receipt.source === source && receipt.plan === plan
        && receipt.staged === staged && receiptCurrent(receipt);
    },
    commitHistory(staged, receipt, metadata) {
      if (!receiptCurrent(receipt) || receipt.staged !== staged || metadata.isCurrent() !== true) return false;
      const entry = { label: `motion ${receipt.plan.metadata.label.toLowerCase()}`, before: staged.before };
      history.undo = [...history.undo, entry];history.redo = [];
      Object.assign(receipt, { entry, undo: history.undo, redo: history.redo,
        undoJSON: JSON.stringify(history.undo), redoJSON: JSON.stringify(history.redo), historyCommitted: true });
      h.counts.history++;return true;
    },
    historyCurrent: (_staged, receipt) => undoCurrent(receipt),
    rollbackHistory(_staged, receipt) {
      if (undoCurrent(receipt)) { history.undo = receipt.staged.undo;history.redo = receipt.staged.redo; }
    },
    rollback(_source, _plan, receipt) {
      if (!receiptCurrent(receipt)) return;
      state.motionKeyframes = receipt.before.keyframes;state.motionValuesByNode = receipt.before.values;
      state.motionCurrentTimeMs = receipt.before.time;scope.revision = receipt.before.revision;
    },
  });
  controller = createMotionTimelineController({ state, root: null,
    windowRef: { performance: { now: () => 100 }, requestAnimationFrame: () => 1, cancelAnimationFrame() {} },
    getActiveNodeId: () => scope.selection[0] || '', getActiveNode: () => nodes.get(scope.selection[0]) || null,
    getNodeById: id => nodes.get(id) || null, commitAuthoring: request => transaction.commit(request),
    onPresentation() { events.push('presentation');invoke('publish'); },
    onInspectorChange() { events.push('inspector'); },
    onCommit() { if (uiRun?.receipt && installed.has(uiRun.receipt)) {
      uiRun.receipt.persisted = true;h.counts.persist++;events.push('persist'); } },
  });
  const native = {
    captureSource,
    sourceCurrent(source, expectedReceipt) {
      invoke('current', source, expectedReceipt);
      if (expectedReceipt?.acceptedSource === source) return receiptCurrent(expectedReceipt) && exact(source)
        && (!installed.has(expectedReceipt) || undoCurrent(expectedReceipt) && expectedReceipt.persisted);
      if (exact(source)) return true;
      const receipt = expectedReceipt || uiRun?.source === source && uiRun.receipt;
      return uiRun?.source === source && uiRun.receipt === receipt && receiptCurrent(receipt);
    },
    presentation() {
      invoke('presentation');
      const current = nodes.get(scope.selection[0]) || null;
      const view = readMotionTimelinePresentation({ state, node: current,
        target: { kind: current ? scope.kind : 'none', id: current?.id || '', title: current?.name || '',
          selectionCount: scope.selection.length, primaryOnly: scope.selection.length > 1 },
        available: eligible('transport'), editable: eligible('author'), timelineVisible: true, inspectorVisible: !!current,
        displayVersion: scope.revision, frameVersion: Math.floor(state.motionCurrentTimeMs) });
      return hooks.view ? hooks.view(view) : view;
    },
    prepare(operation) {
      h.counts.prepare++;invoke('prepare', operation);
      return operation.isCurrent() === true && !scope.historyApplying && scope.historyDepth === 0;
    },
    run(source, command, operation) {
      h.counts.run++;uiRun = { source, command, operation, receipt: null, accepted: false };
      invoke('run', operation);
      if (operation.isCurrent() !== true) return null;
      if (command.kind === 'value') uiRun.accepted = controller.setMotionValue(command.property, command.value, operation);
      else if (command.kind === 'keyframe') uiRun.accepted = controller.addKeyframes([command.property],
        Object.hasOwn(command, 'value') ? { values: { [command.property]: command.value } } : {}, operation);
      else if (command.kind === 'add-animation') uiRun.accepted = controller.addKeyframe('x', command.value, operation);
      else {
        const excluded = []; // Author revision and complete scope are unchanged for native transport.
        const ownPreference = { duration: 'duration', zoom: 'zoom', loop: 'loop', auto: 'auto', play: 'playing', collapse: 'playing' }[command.kind];
        if (ownPreference) excluded.push(ownPreference);
        if (['time', 'seek'].includes(command.kind)) controller.setCurrentTime(command.value);
        else if (command.kind === 'duration') controller.setDuration(command.value);
        else if (command.kind === 'zoom') controller.setZoom(command.value);
        else if (command.kind === 'loop') controller.setLoop(!state.motionLoop);
        else if (command.kind === 'auto') controller.setAutoKeyframe(!state.motionAutoKeyframe);
        else if (command.kind === 'play') controller.togglePlayback();
        else if (command.kind === 'collapse') controller.stopPlayback();
        const after = facts();
        if (!equal(source.facts, after, excluded)) return null;
        const receipt = { source, command, after };
        transports.add(receipt);uiRun.receipt = receipt;uiRun.accepted = true;
      }
      invoke('ran', uiRun.receipt);
      return uiRun.accepted ? uiRun.receipt : null;
    },
    accept(source, command, receipt) {
      invoke('accept', receipt);
      if (!uiRun?.accepted || uiRun.source !== source || uiRun.command !== command
        || uiRun.receipt !== receipt || !receiptCurrent(receipt)
        || installed.has(receipt) && (!undoCurrent(receipt) || !receipt.persisted)) return null;
      const successor = captureSource(source.kind);
      if (successor && exact(successor)) receipt.acceptedSource = successor;
      return successor;
    },
    finalize(source, command, receipt, operation) {
      h.counts.finalize++;invoke('finalize', source, operation);
      if (command.kind !== 'collapse' || !transports.has(receipt) || !exact(source)
        || operation.isCurrent() !== true || adapter.writing()) return false;
      state.activeToolbarMode = 'design';return true;
    },
  };
  adapter = createMotionTimelineNativeAdapter(native);
  return Object.assign(h, { native, adapter, controller, transaction, facts,
    durable: () => clone({ state, scope: { ...scope, page: scope.page }, nodes: [...nodes], parents: [...parents],
      styles: [...styles], history }),
    author: command => { const opening = adapter.capture('author');assert.ok(opening);
      return { opening, accepted: adapter.execute(opening.token, command, guard()) }; },
  });
}

function assertFrozenScalars(value) {
  if (value && typeof value === 'object') {
    assert.ok(Object.isFrozen(value));
    for (const entry of Object.values(value)) assertFrozenScalars(entry);
  } else assert.ok(['string', 'number', 'boolean'].includes(typeof value), `non-scalar ${typeof value}`);
}

test('actual presentation stays frozen, explicit and source-private, including unknown imported tracks', () => {
  const h = fixture(), before = h.durable();
  h.hooks.view = view => ({ ...view, record: h.nodes.get('alpha'), history: h.history,
    expression: { secret: true }, callback() {}, element: { nodeType: 1 },
    target: { ...view.target, node: h.nodes.get('alpha') },
    tracks: view.tracks.map(track => ({ ...track, nativeValue: { secret: true } })) });
  const opening = h.adapter.capture('author');assert.ok(opening);assertFrozenScalars(opening.snapshot);
  assert.deepEqual(opening.snapshot.numericFields.map(field => field.property), numeric);
  assert.deepEqual(opening.snapshot.advancedFields.map(field => field.property), advanced);
  assert.deepEqual(Object.keys(opening), ['token', 'snapshot']);
  assert.equal(JSON.stringify(opening).includes('secret'), false);
  assert.equal(JSON.stringify(opening).includes('privateNativeSource'), false);
  assert.ok(opening.snapshot.tracks.some(track => track.property === 'unknownImported'));
  assert.deepEqual(h.durable(), before);
  assertFrozenScalars(h.adapter.read(opening.token));
});

test('tokens are exact opaque identities, one opening, and never author authority by copied ID', () => {
  const h = fixture(), a = h.adapter.capture('author'), b = h.adapter.capture('author');
  assert.ok(Object.isFrozen(a.token));assert.equal(h.adapter.isCurrent(a.token), false);
  assert.equal(h.adapter.isCurrent({ ...b.token }), false);
  assert.equal(h.adapter.execute({ ...b.token }, { kind: 'value', property: 'x', value: '42' }, guard()), false);
  assert.equal(h.adapter.isCurrent(b.token), true);assert.equal(h.adapter.release(a.token), false);
  assert.equal(h.adapter.release(b.token), true);assert.equal(h.adapter.isCurrent(b.token), false);
});

for (const [name, change] of [
  ['record replacement', h => h.nodes.set('alpha', clone(h.nodes.get('alpha')))],
  ['record in-place field', h => h.nodes.get('alpha').privateNode.retained.push('changed')],
  ['record version', h => h.scope.recordVersion++],
  ['ancestor lock', h => { h.parents.get('frame').locked = true; }],
  ['ancestor replacement', h => h.parents.set('frame', clone(h.parents.get('frame')))],
  ['style dependency', h => h.styles.get('style').paints.push({ privatePaint: true })],
  ['Page replacement', h => { h.scope.page = clone(h.scope.page); }],
  ['Page membership', h => { h.scope.selection = []; }],
  ['actor replacement', h => { h.scope.actor = 'actor-B'; }],
  ['access ABA', h => { h.scope.editable = false;h.scope.epoch++;h.scope.editable = true; }],
  ['actor ABA', h => { h.scope.actor = 'actor-B';h.scope.epoch++;h.scope.actor = 'actor-A'; }],
  ['file', h => { h.scope.file = 'file-B'; }],
  ['account', h => { h.scope.account = 'account-B'; }],
  ['variables revision', h => h.scope.variablesRevision++],
  ['keyframe root replacement', h => { h.state.motionKeyframes = clone(h.state.motionKeyframes); }],
  ['values in-place', h => { h.state.motionValuesByNode.unrelated.x = 88; }],
  ['authoring revision', h => h.scope.revision++],
  ['duration', h => h.controller.setDuration('1800')],
  ['zoom', h => h.controller.setZoom('175')],
  ['loop', h => h.controller.setLoop(false)],
  ['auto-keyframe', h => h.controller.setAutoKeyframe(false)],
]) {
  for (const kind of ['author', 'transport']) test(`${kind} lease refuses silent ${name} without recapture or writes`, () => {
    const h = fixture(), opening = h.adapter.capture(kind);assert.ok(opening);
    change(h);const before = h.durable(), captures = h.counts.captures;
    assert.equal(h.adapter.isCurrent(opening.token), false);assert.equal(h.adapter.read(opening.token), null);
    assert.equal(h.adapter.execute(opening.token, kind === 'author'
      ? { kind: 'value', property: 'x', value: '42' } : { kind: 'seek', value: '400' }, guard()), false);
    assert.equal(h.counts.captures, captures);assert.equal(h.counts.run, 0);assert.deepEqual(h.durable(), before);
  });
}

for (const kind of ['author', 'transport']) test(`${kind} field/range lease survives native RAF time observations only`, () => {
  const h = fixture(), opening = h.adapter.capture(kind), roots = [h.state.motionKeyframes, h.state.motionValuesByNode];
  for (const time of [376, 450.125, 912.75]) {
    h.state.motionCurrentTimeMs = time;
    assert.equal(h.adapter.isCurrent(opening.token), true);assert.equal(h.adapter.read(opening.token).transport.currentTimeMs, time);
  }
  assert.strictEqual(h.state.motionKeyframes, roots[0]);assert.strictEqual(h.state.motionValuesByNode, roots[1]);
  assert.equal(h.counts.history, 0);assert.equal(h.counts.persist, 0);
});

for (const property of numeric) test(`actual ${property} value transaction consumes author token with one history/persist and full roots`, () => {
  const h = fixture(), before = h.durable(), { opening, accepted } = h.author({ kind: 'value', property, value: '42.5 px' });
  assert.equal(accepted, true);assert.equal(h.adapter.isCurrent(opening.token), false);
  assert.equal(h.state.motionValuesByNode.alpha[property], 42.5);
  assert.deepEqual(h.state.motionKeyframes.alpha[property].find(frame => frame.time === 375).value, 42.5);
  assert.deepEqual(h.state.motionKeyframes.unrelated, before.state.motionKeyframes.unrelated);
  assert.deepEqual(h.state.motionKeyframes.alpha.unknownImported, before.state.motionKeyframes.alpha.unknownImported);
  assert.deepEqual(h.state.motionValuesByNode.unrelated, before.state.motionValuesByNode.unrelated);
  assert.deepEqual(h.state.motionValuesByNode.alpha.privateValue, before.state.motionValuesByNode.alpha.privateValue);
  assert.deepEqual([...h.nodes], before.nodes);assert.deepEqual(h.state.privateState, before.state.privateState);
  assert.equal(h.counts.install, 1);assert.equal(h.counts.history, 1);assert.equal(h.counts.persist, 1);
  assert.equal(h.history.undo.length, before.history.undo.length + 1);assert.deepEqual(h.history.redo, []);
  assert.equal(h.adapter.writing(), false);assert.equal(h.transaction.writing(), false);
});

for (const property of [...numeric, ...advanced]) test(`actual ${property} keyframe samples canonical private native values`, () => {
  const h = fixture(), before = h.durable(), { accepted } = h.author({ kind: 'keyframe', property });
  assert.equal(accepted, true);assert.ok(h.state.motionKeyframes.alpha[property].some(frame => frame.time === 375));
  assert.deepEqual(h.state.motionKeyframes.unrelated, before.state.motionKeyframes.unrelated);
  assert.equal(h.counts.history, 1);assert.equal(h.counts.persist, 1);
});

test('actual Add X and numeric explicit diamond preserve raw values and use captured terminal native clock', () => {
  const h = fixture(), opening = h.adapter.capture('author');h.state.motionCurrentTimeMs = 812.5;
  assert.equal(h.adapter.execute(opening.token, { kind: 'keyframe', property: 'x', value: '73.125' }, guard()), true);
  assert.deepEqual(h.state.motionKeyframes.alpha.x, [{ time: 813, value: '73.125' }]);
  assert.equal(h.author({ kind: 'add-animation', value: ' 6e1 ' }).accepted, true);
  assert.deepEqual(h.state.motionKeyframes.alpha.x, [{ time: 813, value: ' 6e1 ' }]);
  assert.equal(h.counts.history, 2);assert.equal(h.counts.persist, 2);
});

for (const [name, setup] of [
  ['readonly', h => { h.scope.editable = false; }],
  ['locked parent', h => { h.parents.get('frame').locked = true; }],
  ['locked target', h => { h.nodes.get('alpha').locked = true; }],
  ['unsupported target', h => { h.scope.kind = 'unsupported'; }],
  ['no selection', h => { h.scope.selection = []; }],
]) test(`${name} denies author but keeps actual global transport controls`, () => {
  const h = fixture();setup(h);assert.equal(h.adapter.capture('author'), null);
  const opening = h.adapter.capture('transport');assert.ok(opening);assert.equal(opening.snapshot.controls.addAnimation, false);
  const roots = [h.state.motionKeyframes, h.state.motionValuesByNode];
  assert.equal(h.adapter.execute(opening.token, { kind: 'seek', value: '800' }, guard()), true);
  assert.equal(h.state.motionCurrentTimeMs, 800);assert.equal(h.adapter.isCurrent(opening.token), true);
  assert.strictEqual(h.state.motionKeyframes, roots[0]);assert.strictEqual(h.state.motionValuesByNode, roots[1]);
  assert.equal(h.counts.history, 0);assert.equal(h.counts.persist, 0);
});

for (const command of [
  { kind: 'value', property: 'privateValue', value: '42' }, { kind: 'value', property: 'strokeWeight', value: '42' },
  { kind: 'value', property: 'x', value: { expression: true } }, { kind: 'value', property: 'x', value: '42', record: {} },
  { kind: 'keyframe', property: 'fill', value: 'red' }, { kind: 'keyframe', property: 'unknownImported' },
  { kind: 'add-animation', value: 'fade-in', history: {} }, { kind: 'seek', value: '400', [Symbol('lease')]: true },
  { kind: 'play', value: true }, { kind: 'unknown', value: '1' },
]) test(`scalar command boundary rejects ${JSON.stringify(command)} without native preparation`, () => {
  const h = fixture(), opening = h.adapter.capture(['seek', 'play'].includes(command.kind) ? 'transport' : 'author'), before = h.durable();
  assert.equal(h.adapter.execute(opening.token, command, guard()), false);
  assert.equal(h.counts.prepare, 0);assert.equal(h.counts.run, 0);assert.deepEqual(h.durable(), before);
});

test('presentation capability cannot be substituted by command kind or forged scalar permissions', () => {
  const h = fixture(), a = h.adapter.capture('author');
  assert.equal(h.adapter.execute(a.token, { kind: 'seek', value: '800' }, guard()), false);
  const b = h.adapter.capture('transport');assert.equal(h.adapter.execute(b.token, { kind: 'value', property: 'x', value: '1' }, guard()), false);
  h.hooks.view = view => ({ ...view, numericFields: view.numericFields.map(field => ({ ...field, canSetValue: false })) });
  const c = h.adapter.capture('author');assert.equal(h.adapter.execute(c.token, { kind: 'value', property: 'x', value: '1' }, guard()), false);
  assert.equal(h.counts.run, 0);
});

for (const [name, value] of [['function', () => {}], ['object', { nodeType: 1 }], ['NaN', NaN]]) {
  test(`known DTO scalar field refuses ${name} rather than leaking it`, () => {
    const h = fixture();h.hooks.view = view => ({ ...view, displayVersion: value });
    assert.equal(h.adapter.capture('author'), null);assert.equal(h.adapter.read(), null);
  });
}

for (const [name, result] of [['bare true', true], ['false', false], ['undefined', undefined], ['array', []],
  ['promise', Promise.resolve({})], ['unregistered receipt', { installed: true }]]) {
  test(`${name} run result cannot authorize native acceptance`, () => {
    const h = fixture(), opening = h.adapter.capture('author'), before = h.durable();
    h.native.run = () => result;
    assert.equal(h.adapter.execute(opening.token, { kind: 'value', property: 'x', value: '42' }, guard()), false);
    assert.equal(h.adapter.isCurrent(opening.token), false);assert.deepEqual(h.durable(), before);
  });
}

test('actual native transaction denies negative ACK and restores owned complete roots before any history/persistence', () => {
  const h = fixture(), before = h.durable(), opening = h.adapter.capture('author');h.hooks.ack = () => false;
  assert.equal(h.adapter.execute(opening.token, { kind: 'value', property: 'x', value: '42' }, guard()), false);
  assert.equal(h.counts.install, 1);assert.equal(h.counts.history, 0);assert.equal(h.counts.persist, 0);
  assert.deepEqual(h.durable(), before);assert.equal(h.adapter.captureSuccessor(opening.token, 'author'), null);
});

for (const [name, replacement] of [['bare true', true], ['false', false], ['undefined', undefined],
  ['arbitrary source', { privateNativeSource: 'forged' }], ['Promise', Promise.resolve({})]]) {
  test(`unverified ${name} accept result cannot mint completion proof`, () => {
    const h = fixture(), opening = h.adapter.capture('author');h.native.accept = () => replacement;
    assert.equal(h.adapter.execute(opening.token, { kind: 'value', property: 'x', value: '42' }, guard()), false);
    assert.equal(h.adapter.captureSuccessor(opening.token, 'author'), null);assert.equal(h.adapter.writing(), false);
    // The actual native transaction already committed. This UI denial cannot
    // invent a second rollback or history write after the transaction unwinds.
    assert.equal(h.counts.history, 1);assert.equal(h.counts.persist, 1);
  });
}

for (const [name, change] of [
  ['prepare cancel', h => { h.hooks.prepare = () => h.adapter.requestCancel(); }],
  ['run reentry', h => { h.hooks.run = () => h.adapter.capture('transport'); }],
  ['publication cancel', h => { h.hooks.publish = () => h.adapter.cancel(); }],
  ['publication abort', (h, signal) => { h.hooks.publish = () => signal.abort(); }],
  ['foreign record during publication', h => { h.hooks.publish = () => h.nodes.set('alpha', clone(h.nodes.get('alpha'))); }],
  ['accept release', h => { h.hooks.accept = () => h.adapter.release(h.opening.token); }],
]) test(`${name} cannot leave a current token or permit follow-up`, () => {
  const h = fixture(), signal = new AbortController();h.opening = h.adapter.capture('author');change(h, signal);
  assert.equal(h.adapter.execute(h.opening.token, { kind: 'value', property: 'x', value: '42' },
    { ...guard(), signal: signal.signal }), false);
  assert.equal(h.adapter.isCurrent(h.opening.token), false);assert.equal(h.adapter.captureSuccessor(h.opening.token, 'author'), null);
  assert.equal(h.adapter.writing(), false);assert.equal(h.transaction.writing(), false);
});

test('writing coordinator cancellation vetoes transition and actual transaction rolls back its exact owned successor', () => {
  const h = fixture(), before = h.durable(), opening = h.adapter.capture('author');
  let observed = false;
  h.hooks.publish = () => {
    observed = true;assert.equal(h.adapter.writing(), true);assert.equal(h.transaction.writing(), true);
    assert.match(h.adapter.interaction().id, /^motion-ui-write-/);
    assert.equal(h.adapter.requestCancel(), false);
  };
  assert.equal(h.adapter.execute(opening.token, { kind: 'value', property: 'x', value: '42' }, guard()), false);
  assert.equal(observed, true);assert.deepEqual(h.durable(), before);assert.equal(h.counts.persist, 0);
});

test('failed subscriber preserves foreign Motion root and foreign history instead of rolling them back', () => {
  const h = fixture(), opening = h.adapter.capture('author');
  let foreignRoot, foreignEntry;
  h.hooks.publish = () => {
    foreignRoot = { foreign: { unknown: [{ expression: 'kept' }] } };h.state.motionKeyframes = foreignRoot;
    foreignEntry = { label: 'foreign history after publication', unknown: true };h.history.undo.push(foreignEntry);
  };
  assert.equal(h.adapter.execute(opening.token, { kind: 'value', property: 'x', value: '42' }, guard()), false);
  assert.strictEqual(h.state.motionKeyframes, foreignRoot);assert.strictEqual(h.history.undo.at(-1), foreignEntry);
  assert.equal(h.counts.persist, 0);
});

for (const external of [undefined, false, Promise.resolve(true)]) test(`non-true external execution guard ${String(external)} denies before native run`, () => {
  const h = fixture(), opening = h.adapter.capture('author');
  assert.equal(h.adapter.execute(opening.token, { kind: 'value', property: 'x', value: '42' }, { isCurrent: () => external }), false);
  assert.equal(h.counts.run, 0);
});

for (const command of [
  { kind: 'time', value: '500' }, { kind: 'seek', value: '750' }, { kind: 'duration', value: '1200' },
  { kind: 'zoom', value: '175' }, { kind: 'loop' }, { kind: 'auto' }, { kind: 'play' },
]) test(`actual native ${command.kind} retains exact transport token with verified own successor and no author history`, () => {
  const h = fixture(), opening = h.adapter.capture('transport'), before = h.durable();
  assert.equal(h.adapter.execute(opening.token, command, guard()), true);
  assert.equal(h.adapter.isCurrent(opening.token), true);assertFrozenScalars(h.adapter.read(opening.token));
  assert.deepEqual(h.state.motionKeyframes, before.state.motionKeyframes);assert.deepEqual(h.state.motionValuesByNode, before.state.motionValuesByNode);
  assert.deepEqual(h.history, before.history);assert.equal(h.counts.history, 0);assert.equal(h.counts.persist, 0);
});

test('transport own preference does not allow another preference or canonical record to change', () => {
  for (const change of [h => h.nodes.set('alpha', clone(h.nodes.get('alpha'))), h => h.controller.setDuration('1800')]) {
    const h = fixture(), opening = h.adapter.capture('transport');h.hooks.publish = () => { h.hooks.publish = null;change(h); };
    assert.equal(h.adapter.execute(opening.token, { kind: 'zoom', value: '175' }, guard()), false);
    assert.equal(h.adapter.isCurrent(opening.token), false);assert.equal(h.counts.history, 0);
  }
});

test('Collapse clears writer and consumes token before exact root Design finalization', () => {
  const h = fixture(), opening = h.adapter.capture('transport');
  h.hooks.finalize = (source, operation) => {
    assert.equal(h.adapter.writing(), false);assert.equal(h.adapter.interaction(), null);
    assert.equal(h.adapter.isCurrent(opening.token), false);assert.equal(operation.isCurrent(), true);
    assert.equal(source.node, h.nodes.get('alpha'));
  };
  assert.equal(h.adapter.execute(opening.token, { kind: 'collapse' }, guard()), true);
  assert.equal(h.state.activeToolbarMode, 'design');assert.equal(h.counts.finalize, 1);assert.equal(h.counts.history, 0);
});

test('Collapse missing/failing/stale finalizer never reports accepted Design transition', () => {
  for (const mode of ['missing', 'false', 'stale']) {
    const h = fixture();
    if (mode === 'missing') delete h.native.finalize;
    if (mode === 'false') h.native.finalize = () => false;
    if (mode === 'stale') h.hooks.finalize = () => { h.scope.actor = 'actor-B'; };
    const opening = h.adapter.capture('transport');
    assert.equal(h.adapter.execute(opening.token, { kind: 'collapse' }, guard()), false);
    assert.equal(h.state.activeToolbarMode, 'motion');assert.equal(h.adapter.isCurrent(opening.token), false);
  }
});

test('accepted blur → diamond uses one exact completed author successor, preserving both single histories', () => {
  const h = fixture(), { opening, accepted } = h.author({ kind: 'value', property: 'x', value: '77.5' });assert.equal(accepted, true);
  assert.equal(h.adapter.captureSuccessor({ ...opening.token }, 'author'), null);
  assert.equal(h.adapter.captureSuccessor(opening.token, 'author'), null, 'A wrong proof attempt also consumes the one-use completion');
  const next = h.author({ kind: 'value', property: 'x', value: '81.25' });assert.equal(next.accepted, true);
  h.state.motionCurrentTimeMs = 450;
  const follow = h.adapter.captureSuccessor(next.opening.token, 'author');assert.ok(follow);
  assert.notStrictEqual(follow.token, next.opening.token);assert.equal(h.adapter.captureSuccessor(next.opening.token, 'author'), null);
  assert.equal(h.adapter.execute(follow.token, { kind: 'keyframe', property: 'x', value: '81.25' }, guard()), true);
  assert.equal(h.counts.history, 3);assert.equal(h.counts.persist, 3);
});

test('accepted transport blur hands off its exact one-use successor while preserving normal retained-token behavior', () => {
  const h = fixture(), opening = h.adapter.capture('transport');
  assert.equal(h.adapter.execute(opening.token, { kind: 'duration', value: '1800' }, guard()), true);
  assert.equal(h.adapter.isCurrent(opening.token), true);
  const follow = h.adapter.captureSuccessor(opening.token, 'author');assert.ok(follow);
  assert.equal(h.adapter.isCurrent(opening.token), false);
  assert.equal(h.adapter.captureSuccessor(opening.token, 'author'), null);
  assert.equal(h.adapter.execute(follow.token, { kind: 'keyframe', property: 'x' }, guard()), true);
  assert.equal(h.state.motionDurationMs, 1800);assert.equal(h.counts.history, 1);
});

test('completed transport handoff refuses silent canonical replacement and release retires the retained opening too', () => {
  for (const mode of ['replacement', 'release']) {
    const h = fixture(), opening = h.adapter.capture('transport');
    assert.equal(h.adapter.execute(opening.token, { kind: 'zoom', value: '175' }, guard()), true);
    if (mode === 'replacement') h.nodes.set('alpha', clone(h.nodes.get('alpha')));
    else assert.equal(h.adapter.release(opening.token), true);
    assert.equal(h.adapter.captureSuccessor(opening.token, 'author'), null);
    assert.equal(h.adapter.isCurrent(opening.token), false);assert.equal(h.counts.history, 0);
  }
});

for (const [name, change] of [
  ['silent canonical replacement', h => h.nodes.set('alpha', clone(h.nodes.get('alpha')))],
  ['silent root replacement', h => { h.state.motionValuesByNode = clone(h.state.motionValuesByNode); }],
  ['actor ABA', h => { h.scope.actor = 'B';h.scope.epoch++;h.scope.actor = 'actor-A'; }],
  ['Page replacement', h => { h.scope.page = clone(h.scope.page); }],
  ['cancel', h => h.adapter.cancel()], ['release completed token', (h, token) => h.adapter.release(token)],
  ['dispose', h => h.adapter.dispose()], ['ordinary capture', h => h.adapter.capture('transport')],
  ['foreign attempted execution', h => h.adapter.execute({ id: 'forged' }, { kind: 'play' }, guard())],
]) test(`completed author proof denies ${name} before pointer follow-up`, () => {
  const h = fixture(), { opening, accepted } = h.author({ kind: 'value', property: 'x', value: '42' });assert.equal(accepted, true);
  change(h, opening.token);const before = h.durable(), captures = h.counts.captures;
  assert.equal(h.adapter.captureSuccessor(opening.token, 'author'), null);assert.deepEqual(h.durable(), before);
  assert.equal(h.counts.captures, captures);assert.equal(h.counts.history, 1);
});

for (const phase of ['capture', 'presentation']) test(`completed author proof fences silent replacement during next ${phase}`, () => {
  const h = fixture(), { opening, accepted } = h.author({ kind: 'value', property: 'x', value: '42' });assert.equal(accepted, true);
  h.hooks[phase] = () => { h.hooks[phase] = null;h.nodes.set('alpha', clone(h.nodes.get('alpha'))); };
  assert.equal(h.adapter.captureSuccessor(opening.token, 'author'), null);
  assert.equal(h.adapter.captureSuccessor(opening.token, 'author'), null);assert.equal(h.counts.history, 1);
});

test('accepted author completion retains exact native history receipt rather than only source identity', () => {
  const h = fixture(), { opening, accepted } = h.author({ kind: 'value', property: 'x', value: '42' });assert.equal(accepted, true);
  h.history.undo = clone(h.history.undo);const captures = h.counts.captures;
  assert.equal(h.adapter.captureSuccessor(opening.token, 'author'), null);assert.equal(h.counts.captures, captures);
});

test('capture and projection callbacks cannot mint a replacement opening through reentry', () => {
  const h = fixture();h.hooks.capture = () => { h.hooks.capture = null;assert.equal(h.adapter.capture('transport'), null); };
  assert.equal(h.adapter.capture('author'), null);
  h.hooks.presentation = () => { h.hooks.presentation = null;h.adapter.cancel(); };
  assert.equal(h.adapter.capture('author'), null);assert.equal(h.adapter.writing(), false);
});

test('constructor requires real ports; disposal retires both current and completed authority', () => {
  assert.throws(() => createMotionTimelineNativeAdapter({}), /requires captureSource/);
  const h = fixture(), opening = h.adapter.capture('transport');h.adapter.dispose();
  assert.equal(h.adapter.isCurrent(opening.token), false);assert.equal(h.adapter.capture('transport'), null);
  assert.equal(h.adapter.read(), null);assert.equal(h.adapter.execute(opening.token, { kind: 'play' }, guard()), false);
});

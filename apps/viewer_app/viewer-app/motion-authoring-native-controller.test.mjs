/** Actual Motion controller and its deferred native authoring planners.
 * The transaction/installer, history, renderer and persistence are explicit
 * observed ports here. These contracts prove controller ordering and private
 * successor ownership, not the main application's native capture/ACK adapter,
 * mounted timeline, transport, or browser pixels.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createMotionTimelineController } from './motion-timeline-controller.js';

const clone = value => structuredClone(value);
const entrances = [
  { name: 'addKeyframes', type: 'keyframe', properties: ['x', 'y'], label: 'Position X / Position Y',
    invoke: controller => controller.addKeyframes(['x', 'y']) },
  { name: 'applyAnimationStyle', type: 'animation-style', properties: ['opacity'], label: 'Fade in',
    invoke: controller => controller.applyAnimationStyle('fade-in') },
  { name: 'setMotionValue', type: 'value', properties: ['x'], label: 'Position X',
    invoke: controller => controller.setMotionValue('x', '42.5 px') },
];

function harness({ headless = false, ...options } = {}) {
  const alpha = { id: 'alpha', name: 'Alpha', type: 'FRAME', x: 17.25, y: 24.5,
    width: 150, height: 90, rotation: 5, opacity: .735, cornerRadius: 6.25,
    fills: [{ type: 'SOLID', color: '#ABCDEF', privatePaint: { retained: true } }],
    privateNode: { retained: ['alpha-record'] } };
  const beta = { id: 'beta', name: 'Beta', type: 'FRAME', x: 63.5, y: 71.25,
    width: 190, height: 120, rotation: 12, opacity: .61, cornerRadius: 2,
    privateNode: { retained: ['beta-record'] } };
  const nodes = new Map([[alpha.id, alpha], [beta.id, beta]]);
  const state = { selectedId: alpha.id, activeToolbarMode: 'motion', motionDurationMs: 2000,
    motionCurrentTimeMs: 375, motionZoomPercent: 125, motionLoop: true,
    motionAutoKeyframe: true, motionPlaying: false,
    motionKeyframes: {
      alpha: { rotation: [{ time: 0, value: 5 }, { time: 1200, value: 35, privateKeyframe: 'retained' }] },
      beta: { y: [{ time: 0, value: 71.25 }, { time: 2000, value: 121.25 }] },
      unrelated: { fill: [{ time: 250, value: { type: 'SOLID', color: '#556677', privatePaint: { retained: true } } }] },
    },
    motionValuesByNode: { alpha: { cornerRadius: 6.25, privateValue: { retained: ['authored'] } },
      beta: { width: 190 }, unrelated: { x: 11.125, privateValue: { retained: true } } },
    privateState: { retained: ['non-Motion-owner'] } };
  const native = { activeId: alpha.id };
  const events = [], history = { undo: [{ label: 'foreign undo', privateEntry: true }],
    redo: [{ label: 'foreign redo', privateEntry: true }] };
  const root = headless ? null : { childElementCount: 1, addEventListener() {}, querySelector: () => null,
    style: { setProperty() {} }, set hidden(value) { events.push(['render', value]); } };
  const h = { state, nodes, native, events, history };
  const controller = createMotionTimelineController({ state, root,
    windowRef: { performance: { now: () => 100 }, requestAnimationFrame: () => 1, cancelAnimationFrame() {} },
    getActiveNodeId: () => native.activeId, getActiveNode: () => nodes.get(native.activeId) || null,
    getNodeById: id => nodes.get(id) || null,
    onPreviewFrame: (frame, node) => events.push(['preview', clone(frame), node.id]),
    onInspectorChange: () => events.push(['inspector']),
    onStatus: message => events.push(['status', message]),
    onCommit: metadata => events.push(['commit', clone(metadata)]),
    ...options,
  });
  return { ...h, controller };
}

function durable(h) {
  return { state: clone(h.state), nodes: clone([...h.nodes]), history: clone(h.history) };
}

function motionRoots(state) {
  return { keyframes: clone(state.motionKeyframes), valuesByNode: clone(state.motionValuesByNode),
    currentTimeMs: state.motionCurrentTimeMs };
}

function expectedRoots(h, entrance, nodeId = h.native.activeId) {
  const roots = motionRoots(h.state), node = h.nodes.get(nodeId), time = roots.currentTimeMs;
  if (entrance.name === 'addKeyframes') {
    // Alpha has no prior X/Y tracks or authored X/Y values. These literal
    // native samples are deliberately independent of the planner helpers.
    roots.keyframes[nodeId].x = [{ time, value: node.x }];
    roots.keyframes[nodeId].y = [{ time, value: node.y }];
    roots.valuesByNode[nodeId].x = node.x;roots.valuesByNode[nodeId].y = node.y;
  } else if (entrance.name === 'applyAnimationStyle') {
    roots.keyframes[nodeId].opacity = [{ time, value: 0 }, { time: time + 600, value: node.opacity * 100 }];
    roots.valuesByNode[nodeId].opacity = node.opacity * 100;
  } else {
    roots.keyframes[nodeId].x = [{ time, value: 42.5 }];roots.valuesByNode[nodeId].x = 42.5;
  }
  return roots;
}

function assertNoPublication(h) {
  assert.deepEqual(h.events, [], 'Denial must not render, preview, notify Inspector, report success, or commit');
}

function assertMetadata(plan, entrance, nodeId) {
  assert.deepEqual(plan.metadata, { type: entrance.type, nodeId,
    properties: entrance.properties, label: entrance.label });
}

for (const entrance of entrances) {
  test(`${entrance.name}: refused native transaction never creates a plan, mutates, publishes, or records history`, () => {
    let transactions = 0;
    const h = harness({ commitAuthoring({ createPlan, publish }) {
      transactions++;assert.equal(typeof createPlan, 'function');assert.equal(typeof publish, 'function');
      return false;
    } });
    const before = durable(h), roots = [h.state.motionKeyframes, h.state.motionValuesByNode];
    const snapshot = clone(h.controller.snapshot());
    let samplerReads = 0;
    const alpha = h.nodes.get('alpha'), x = alpha.x;
    Object.defineProperty(alpha, 'x', { configurable: true, enumerable: true,
      get() { samplerReads++;return x; } });
    assert.equal(entrance.invoke(h.controller), false);assert.equal(transactions, 1);
    assert.equal(samplerReads, 0, 'Refusal before createPlan must not sample node properties for a discarded plan');
    assert.deepEqual(durable(h), before);assert.strictEqual(h.state.motionKeyframes, roots[0]);
    assert.strictEqual(h.state.motionValuesByNode, roots[1]);assert.deepEqual(h.controller.snapshot(), snapshot);
    assertNoPublication(h);
  });

  test(`${entrance.name}: deferred planning uses the transaction's supplied complete Motion source without installing it`, () => {
    let h, transactions = 0;
    h = harness({ commitAuthoring({ createPlan }) {
      transactions++;
      const capturedState = clone(h.state), capturedNode = clone(h.nodes.get('alpha'));
      capturedState.motionDurationMs = 1400;capturedState.motionCurrentTimeMs = 1200;
      capturedState.motionKeyframes.captureOnly = { x: [{ time: 0, value: 314.125 }] };
      capturedState.motionValuesByNode.captureOnly = { privateValue: { retained: 'native captured source' } };
      capturedNode.x = 82.5;capturedNode.y = 19.75;capturedNode.opacity = .42;
      const sourceBefore = clone({ state: capturedState, node: capturedNode });
      const plan = createPlan({ state: capturedState, node: capturedNode, nodeId: 'alpha' });
      assert.ok(plan);assertMetadata(plan, entrance, 'alpha');
      assert.deepEqual({ state: capturedState, node: capturedNode }, sourceBefore, 'Planning cannot mutate its captured source');
      const expected = motionRoots(capturedState);
      if (entrance.name === 'addKeyframes') {
        expected.keyframes.alpha.x = [{ time: 1200, value: 82.5 }];expected.keyframes.alpha.y = [{ time: 1200, value: 19.75 }];
        expected.valuesByNode.alpha.x = 82.5;expected.valuesByNode.alpha.y = 19.75;
      } else if (entrance.name === 'applyAnimationStyle') {
        expected.keyframes.alpha.opacity = [{ time: 800, value: 0 }, { time: 1400, value: 42 }];
        expected.valuesByNode.alpha.opacity = 42;expected.currentTimeMs = 800;
      } else {
        expected.keyframes.alpha.x = [{ time: 1200, value: 42.5 }];expected.valuesByNode.alpha.x = 42.5;
      }
      assert.deepEqual({ keyframes: plan.keyframes, valuesByNode: plan.valuesByNode, currentTimeMs: plan.currentTimeMs }, expected);
      assert.equal(h.controller.snapshot().currentTimeMs, 375);
      assert.equal(Object.hasOwn(h.controller.snapshot().tracks, 'x'), false);
      return false;
    } });
    const before = durable(h);
    assert.equal(entrance.invoke(h.controller), false);assert.equal(transactions, 1);
    assert.deepEqual(durable(h), before);assertNoPublication(h);
  });

  test(`${entrance.name}: a privately created but rejected complete successor cannot reach the live snapshot`, () => {
    let h, transactions = 0, created = 0, plan;
    h = harness({ commitAuthoring({ createPlan }) {
      transactions++;const before = durable(h), snapshot = clone(h.controller.snapshot());
      plan = createPlan();created++;assert.ok(plan);assertMetadata(plan, entrance, 'alpha');
      assert.deepEqual({ keyframes: plan.keyframes, valuesByNode: plan.valuesByNode, currentTimeMs: plan.currentTimeMs }, expectedRoots(h, entrance));
      assert.notStrictEqual(plan.keyframes, h.state.motionKeyframes);assert.notStrictEqual(plan.valuesByNode, h.state.motionValuesByNode);
      assert.deepEqual(durable(h), before);assert.deepEqual(h.controller.snapshot(), snapshot);
      return false;
    } });
    const before = durable(h), snapshot = clone(h.controller.snapshot());
    assert.equal(entrance.invoke(h.controller), false);assert.equal(transactions, 1);assert.equal(created, 1);
    assert.deepEqual(durable(h), before);assert.deepEqual(h.controller.snapshot(), snapshot);
    assertNoPublication(h);
  });

  test(`${entrance.name}: transaction refusal preserves a native active-target and sampler successor without installing its private plan`, () => {
    let h, transactions = 0, plan;
    h = harness({ commitAuthoring({ createPlan }) {
      transactions++;
      // This is an observed native successor during capture, not an authored
      // controller write or a fabricated successful native receipt.
      h.native.activeId = 'beta';h.nodes.get('beta').x = 91.75;h.nodes.get('beta').opacity = .42;
      plan = createPlan({ state: h.state, node: h.nodes.get('beta'), nodeId: 'beta' });
      assert.ok(plan);assertMetadata(plan, entrance, 'beta');
      return false;
    } });
    const stateBefore = clone(h.state), historyBefore = clone(h.history), alphaBefore = clone(h.nodes.get('alpha'));
    assert.equal(entrance.invoke(h.controller), false);assert.equal(transactions, 1);
    assert.deepEqual(h.state, stateBefore);assert.deepEqual(h.history, historyBefore);
    assert.deepEqual(h.nodes.get('alpha'), alphaBefore);assert.equal(h.nodes.get('beta').x, 91.75);
    const snapshot = h.controller.snapshot();assert.strictEqual(snapshot.tracks, h.state.motionKeyframes.beta);
    assert.equal(snapshot.frame.nodeId, 'beta');assert.equal(snapshot.frame.values.x, 91.75);
    assertNoPublication(h);
  });

  test(`${entrance.name}: accepted private installation publishes once and commits only after explicit transaction acceptance`, () => {
    let h, transactions = 0, created = 0, installed = 0, published = 0;
    const order = [];
    h = harness({ onBeforeCommit: () => assert.fail('A native transaction must not also run the standalone history owner'),
      commitAuthoring({ createPlan, publish }) {
        transactions++;order.push('transaction');const before = durable(h), snapshot = clone(h.controller.snapshot());
        const plan = createPlan();created++;order.push('plan');assert.ok(plan);assertMetadata(plan, entrance, 'alpha');
        assert.deepEqual({ keyframes: plan.keyframes, valuesByNode: plan.valuesByNode, currentTimeMs: plan.currentTimeMs }, expectedRoots(h, entrance));
        assert.deepEqual(durable(h), before);assert.deepEqual(h.controller.snapshot(), snapshot);assertNoPublication(h);
        // Explicit observed installer: only this native port replaces the live
        // complete roots and creates its one history entry.
        h.history.undo.push({ label: `motion ${plan.metadata.label.toLowerCase()}`, before: motionRoots(h.state) });
        h.history.redo = [];
        h.state.motionKeyframes = plan.keyframes;h.state.motionValuesByNode = plan.valuesByNode;
        h.state.motionCurrentTimeMs = plan.currentTimeMs;installed++;order.push('install');
        publish(plan);published++;order.push('publish');
        assert.equal(h.events.some(([kind]) => kind === 'commit'), false, 'Persistence must wait for explicit accepted transaction result');
        order.push('accept');return true;
      } });
    const before = durable(h), expected = expectedRoots(h, entrance);
    assert.equal(entrance.invoke(h.controller), true);
    assert.equal(transactions, 1);assert.equal(created, 1);assert.equal(installed, 1);assert.equal(published, 1);
    assert.deepEqual(order, ['transaction', 'plan', 'install', 'publish', 'accept']);
    assert.deepEqual(motionRoots(h.state), expected);assert.deepEqual([...h.nodes], before.nodes);
    assert.deepEqual(h.state.privateState, before.state.privateState);
    assert.deepEqual(h.state.motionKeyframes.unrelated, before.state.motionKeyframes.unrelated);
    assert.deepEqual(h.state.motionValuesByNode.unrelated, before.state.motionValuesByNode.unrelated);
    assert.equal(h.history.undo.length, before.history.undo.length + 1);
    assert.deepEqual(h.history.undo[0], before.history.undo[0]);assert.deepEqual(h.history.redo, []);
    for (const kind of ['render', 'preview', 'inspector', 'commit']) assert.equal(h.events.filter(([value]) => value === kind).length, 1, kind);
    assert.equal(h.events.at(-1)[0], 'commit');assert.deepEqual(h.events.at(-1)[1], {
      type: entrance.type, nodeId: 'alpha', properties: entrance.properties, label: entrance.label });
    const snapshot = h.controller.snapshot();assert.strictEqual(snapshot.tracks, h.state.motionKeyframes.alpha);
    assert.deepEqual(snapshot.tracks, expected.keyframes.alpha);
  });

  for (const [name, result] of [['undefined', undefined], ['truthy number', 1], ['Promise', Promise.resolve(true)]]) {
    test(`${entrance.name}: ${name} native result cannot authorize a controller write or terminal commit`, () => {
      let transactions = 0;
      const h = harness({ commitAuthoring() { transactions++;return result; } });
      const before = durable(h), snapshot = clone(h.controller.snapshot());
      assert.equal(entrance.invoke(h.controller), false);assert.equal(transactions, 1);
      assert.deepEqual(durable(h), before);assert.deepEqual(h.controller.snapshot(), snapshot);assertNoPublication(h);
    });
  }

  for (const [name, result] of [['false', false], ['null', null], ['undefined', undefined]]) {
    test(`${entrance.name}: present standalone onBeforeCommit returning ${name} denies mutation and publication`, () => {
      let beforeCalls = 0;
      const h = harness({ onBeforeCommit() { beforeCalls++;return result; } });
      const before = durable(h), snapshot = clone(h.controller.snapshot());
      assert.equal(entrance.invoke(h.controller), false);assert.equal(beforeCalls, 1);
      assert.deepEqual(durable(h), before);assert.deepEqual(h.controller.snapshot(), snapshot);assertNoPublication(h);
    });
  }

  for (const [name, historyState] of [['applying', { applying: true, suppressRecordDepth: 0 }],
    ['suppressed', { applying: false, suppressRecordDepth: 1 }]]) {
    test(`${entrance.name}: the standalone history owner's ${name} refusal cannot become an unrecorded authoring write`, () => {
      let beforeCalls = 0, h;
      h = harness({ onBeforeCommit() {
        beforeCalls++;
        if (historyState.applying || historyState.suppressRecordDepth > 0) return false;
        h.history.undo.push({ label: 'standalone motion' });return true;
      } });
      const before = durable(h);
      assert.equal(entrance.invoke(h.controller), false);assert.equal(beforeCalls, 1);
      assert.deepEqual(durable(h), before);assertNoPublication(h);
    });
  }

  test(`${entrance.name}: omitted standalone hook retains headless authoring without a native transaction`, () => {
    const h = harness({ headless: true }), expected = expectedRoots(h, entrance), before = durable(h);
    assert.equal(entrance.invoke(h.controller), true);assert.deepEqual(motionRoots(h.state), expected);
    assert.deepEqual([...h.nodes], before.nodes);assert.deepEqual(h.history, before.history);
    assert.equal(h.events.filter(([kind]) => kind === 'commit').length, 1);
    assert.equal(h.events.filter(([kind]) => kind === 'preview').length, 1);
    assert.equal(h.events.filter(([kind]) => kind === 'inspector').length, 1);
  });

  test(`${entrance.name}: explicit true standalone hook owns one history entry before installation and one commit afterward`, () => {
    let h, beforeCalls = 0, atHistory;
    h = harness({ onBeforeCommit(metadata) {
      beforeCalls++;atHistory = motionRoots(h.state);
      h.history.undo.push({ label: metadata.label, before: clone(atHistory) });h.history.redo = [];
      return true;
    } });
    const before = durable(h), expected = expectedRoots(h, entrance);
    assert.equal(entrance.invoke(h.controller), true);assert.equal(beforeCalls, 1);
    assert.deepEqual(atHistory, motionRoots(before.state));assert.deepEqual(motionRoots(h.state), expected);
    assert.equal(h.history.undo.length, before.history.undo.length + 1);assert.deepEqual(h.history.redo, []);
    assert.equal(h.events.filter(([kind]) => kind === 'commit').length, 1);
  });
}

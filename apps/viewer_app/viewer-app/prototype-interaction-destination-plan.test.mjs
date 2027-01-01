import test from 'node:test';
import assert from 'node:assert/strict';
import { planPrototypeInteractionDestinationBatch } from './prototype-interaction-destination-plan.js';

const clone = value => structuredClone(value);
const fp = value => JSON.stringify(value);
const record = (id, extra = {}) => ({ id, pageId: 'page', parentId: 'page', type: 'FRAME', name: id,
  prototypeInteractions: [{ id: `i-${id}`, actions: [{ navigationType: 'NAVIGATE', destinationId: '' }],
    unknownInteraction: { retained: [null, false, id] } }],
  unknownDecoded: { payload: [17, null, false, { unchanged: id }] }, ...extra });

function fixture(actionType = 'NAVIGATE') {
  const state = { nodes: new Map(['source', 'peer', 'destination', 'flow'].map(id => [id, record(id)])),
    versions: new Map(['source', 'peer', 'destination', 'flow'].map((id, index) => [id, `${index}:0:0`])),
    locked: new Set(), current: true, calls: [], installed: [], assertionFailure: null };
  const capture = () => [...state.nodes.values()].map(node => ({ owner: 'document', id: node.id, record: node,
    version: state.versions.get(node.id), fingerprint: fp(node) }));
  const sourceTransform = ({ node, interactionId, actionIndex, address, destination }) => {
    state.calls.push(['source', node.id, interactionId, actionIndex, address]);
    node.prototypeInteractions.find(interaction => interaction.id === interactionId).actions[actionIndex].destinationId = destination.id;
    return node;
  };
  const options = { pageId: 'page', actionType, destinationId: 'destination', capturedRecords: capture(),
    targets: [{ nodeId: 'source', interactionId: 'i-source', actionIndex: 0 },
      { nodeId: 'peer', interactionId: 'i-peer', actionIndex: 0 }],
    getNodeById: id => state.nodes.get(id), readRecordVersion: id => state.versions.get(id),
    nodeEffectivelyLocked: node => state.locked.has(node.id), isCurrent: () => state.current,
    cloneRecord: clone, transformSource: sourceTransform, firstFlow: { required: true, nodeId: 'flow',
      transform: ({ node }) => { state.calls.push(['flow', node.id]);return { ...node, prototypeStartingPoint: { name: 'Flow 1' } }; } },
    initializeOverlayDestination: ({ node }) => { state.calls.push(['overlay', node.id]);return { ...node, destinationIsOverlay: true }; } };
  const wrap = callback => (...args) => {
    try { return callback(...args); }
    catch (error) { if (error?.code === 'ERR_ASSERTION') state.assertionFailure = error;throw error; }
  };
  const run = changes => {
    const actual = { ...options, ...changes };
    for (const name of ['transformSource', 'initializeOverlayDestination', 'getNodeById', 'readRecordVersion', 'nodeEffectivelyLocked', 'isCurrent', 'cloneRecord'])
      if (typeof actual[name] === 'function') actual[name] = wrap(actual[name]);
    const result = planPrototypeInteractionDestinationBatch(actual);
    if (state.assertionFailure) throw state.assertionFailure;
    return result;
  };
  return { state, options, capture, run };
}

test('plans all source/peer/first-flow records without installation or mutation and preserves unknown full fields', () => {
  const f = fixture(), before = clone([...f.state.nodes]), result = f.run();
  assert.ok(result);assert.deepEqual(result.entries.map(entry => entry.nodeId), ['source', 'peer', 'flow']);
  assert.deepEqual([...f.state.nodes], before);assert.deepEqual(f.state.installed, []);
  for (const entry of result.entries) {
    assert.equal(entry.before, f.state.nodes.get(entry.nodeId));assert.notEqual(entry.node, entry.before);
    assert.deepEqual(entry.node.unknownDecoded, entry.before.unknownDecoded);
    assert.deepEqual(entry.node.prototypeInteractions[0].unknownInteraction, entry.before.prototypeInteractions[0].unknownInteraction);
  }
  assert.equal(result.entries[0].node.prototypeInteractions[0].actions[0].destinationId, 'destination');
  assert.deepEqual(result.entries[2].node.prototypeStartingPoint, { name: 'Flow 1' });
  assert.equal(Object.isFrozen(result), true);assert.equal(Object.isFrozen(result.entries), true);
});

test('every required source/cohort/overlay/first-flow owner preflights before any callback', () => {
  for (const [actionType, id] of [['NAVIGATE', 'source'], ['NAVIGATE', 'peer'], ['NAVIGATE', 'flow'], ['OVERLAY', 'destination']]) {
    for (const denial of ['locked', 'missing', 'version', 'foreign-page', 'same-id-successor']) {
      const f = fixture(actionType);
      if (denial === 'locked') f.state.locked.add(id);
      if (denial === 'missing') f.state.nodes.delete(id);
      if (denial === 'version') f.state.versions.set(id, 'foreign');
      if (denial === 'foreign-page') f.state.nodes.get(id).pageId = 'other';
      if (denial === 'same-id-successor') f.state.nodes.set(id, clone(f.state.nodes.get(id)));
      assert.equal(f.run(), null, `${actionType}:${id}:${denial}`);assert.deepEqual(f.state.calls, []);
    }
  }
});

test('missing explicit first-flow decision denies NAVIGATE before source callbacks', () => {
  const f = fixture();assert.equal(f.run({ firstFlow: undefined }), null);assert.deepEqual(f.state.calls, []);
  assert.equal(f.run({ firstFlow: {} }), null);assert.deepEqual(f.state.calls, []);
  const result = f.run({ firstFlow: { required: false } });assert.ok(result);
  assert.deepEqual(result.entries.map(entry => entry.nodeId), ['source', 'peer']);
});

test('overlay initialization stays in the same batch and cannot be omitted or bypassed by a no-op callback', () => {
  for (const actionType of ['OVERLAY', 'SWAP', 'SWAP_OVERLAY']) {
    const f = fixture(actionType), before = clone([...f.state.nodes]);
    assert.equal(f.run({ initializeOverlayDestination: undefined }), null);assert.deepEqual(f.state.calls, []);
    const result = f.run();assert.ok(result);
    assert.deepEqual(result.entries.map(entry => entry.nodeId), ['source', 'peer', 'destination']);
    assert.equal(result.entries[2].node.destinationIsOverlay, true);assert.deepEqual([...f.state.nodes], before);
    const locked = fixture(actionType);locked.state.locked.add('destination');
    assert.equal(locked.run({ initializeOverlayDestination: () => null }), null);assert.deepEqual(locked.state.calls, []);
  }
});

test('an explicit native no-initialization decision allows a locked read-only overlay reference', () => {
  const f = fixture('OVERLAY');f.state.locked.add('destination');
  const result = f.run({ overlayInitialization: { required: false, transform: () => { throw new Error('must not run'); } } });
  assert.ok(result);assert.deepEqual(result.entries.map(entry => entry.nodeId), ['source', 'peer']);
});

test('a locked destination reference is allowed for NAVIGATE when it has no incidental write intent', () => {
  const f = fixture();f.state.locked.add('destination');const result = f.run({ firstFlow: { required: false } });
  assert.ok(result);assert.deepEqual(result.entries.map(entry => entry.nodeId), ['source', 'peer']);
});

test('multiple exact root/conditional addresses on one node merge once and are forwarded unchanged', () => {
  const f = fixture();f.state.nodes.get('source').prototypeInteractions[0].actions.push({ navigationType: 'CONDITIONAL',
    conditionalBlocks: [{ actions: [{ navigationType: 'NAVIGATE', destinationId: '', nestedUnknown: 'keep' }] }] });
  const address = { rootIndex: 1, branch: 'THEN', branchIndex: 0, actionIndex: 0 }, forwarded = [];
  const result = f.run({ capturedRecords: f.capture(), targets: [f.options.targets[0],
    { nodeId: 'source', interactionId: 'i-source', actionIndex: 1, address }],
    firstFlow: { required: true, nodeId: 'source', transform: ({ node }) => ({ ...node, prototypeStartingPoint: { name: 'Same-record flow' } }) },
    transformSource: ({ node, interactionId, actionIndex, address: actual, destination }) => {
      forwarded.push(actual);const action = node.prototypeInteractions.find(interaction => interaction.id === interactionId).actions[actionIndex];
      if (actual) action.conditionalBlocks[actual.branchIndex].actions[actual.actionIndex].destinationId = destination.id;
      else action.destinationId = destination.id;
      return node;
    } });
  assert.ok(result);assert.equal(result.entries.length, 1);assert.deepEqual(forwarded, [undefined, address]);
  const after = result.entries[0].node;assert.equal(after.prototypeInteractions[0].actions[0].destinationId, 'destination');
  assert.equal(after.prototypeInteractions[0].actions[1].conditionalBlocks[0].actions[0].destinationId, 'destination');
  assert.equal(after.prototypeInteractions[0].actions[1].conditionalBlocks[0].actions[0].nestedUnknown, 'keep');
  assert.equal(after.prototypeStartingPoint.name, 'Same-record flow');
  assert.equal(f.state.nodes.get('source').prototypeStartingPoint, undefined);
});

test('required no-op incidental transformations retain source changes and all no-op sources avoid incidental edits', () => {
  const f = fixture(), result = f.run({ firstFlow: { required: true, nodeId: 'flow', transform: () => null } });
  assert.ok(result);assert.deepEqual(result.entries.map(entry => entry.nodeId), ['source', 'peer']);
  const g = fixture('OVERLAY'), before = clone([...g.state.nodes]);
  const noop = g.run({ transformSource: ({ node }) => { node.unknownDecoded.payload.push('discard');return null; } });
  assert.deepEqual(noop.entries, []);assert.deepEqual(g.state.calls, []);assert.deepEqual([...g.state.nodes], before);
});

test('exact stale captured content/version or canonical pointer denies before callbacks', () => {
  for (const denial of ['in-place-content', 'version', 'pointer', 'context']) {
    const f = fixture();
    if (denial === 'in-place-content') f.state.nodes.get('peer').unknownDecoded.payload.push('remote');
    if (denial === 'version') f.state.versions.set('peer', 'remote');
    if (denial === 'pointer') f.state.nodes.set('peer', clone(f.state.nodes.get('peer')));
    if (denial === 'context') f.state.current = false;
    assert.equal(f.run(), null, denial);assert.deepEqual(f.state.calls, []);
  }
});

test('reentrant source callbacks changing canonical records, versions, locks or context deny the complete uninstalled plan', () => {
  for (const change of ['pointer', 'version', 'lock', 'context']) {
    const f = fixture();const result = f.run({ transformSource: args => {
      const after = f.options.transformSource(args);
      if (args.node.id === 'source') {
        if (change === 'pointer') f.state.nodes.set('peer', clone(f.state.nodes.get('peer')));
        if (change === 'version') f.state.versions.set('flow', 'remote');
        if (change === 'lock') f.state.locked.add('destination');
        if (change === 'context') f.state.current = false;
      }
      return after;
    }, ...(change === 'lock' ? { actionType: 'OVERLAY' } : {}) });
    assert.equal(result, null, change);assert.deepEqual(f.state.installed, []);
    assert.equal(f.state.nodes.get('source').prototypeInteractions[0].actions[0].destinationId, '');
  }
});

test('duplicate exact targets, unisolated clones, partial successors and async transforms fail closed', () => {
  const a = fixture();assert.equal(a.run({ targets: [a.options.targets[0], a.options.targets[0]] }), null);assert.deepEqual(a.state.calls, []);
  const b = fixture();assert.equal(b.run({ cloneRecord: node => ({ ...node }) }), null);assert.deepEqual(b.state.calls, []);
  const c = fixture();assert.equal(c.run({ transformSource: ({ node }) => ({ id: node.id, pageId: node.pageId }) }), null);
  const d = fixture();assert.equal(d.run({ transformSource: () => Promise.resolve(null) }), null);
});

test('destination snapshots are immutable isolated reads and callback assertions remain observable', () => {
  const f = fixture(), original = clone([...f.state.nodes]);
  const result = f.run({ firstFlow: { required: false }, transformSource: args => {
    assert.notEqual(args.destination, f.state.nodes.get('destination'));
    assert.equal(Object.isFrozen(args.destination.unknownDecoded.payload), true);
    return f.options.transformSource(args);
  } });
  assert.ok(result);assert.deepEqual([...f.state.nodes], original);
});

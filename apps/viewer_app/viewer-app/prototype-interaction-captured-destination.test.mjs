/** Actual retained root/conditional transformation chain, instance resolution,
 * first-Flow owner and captured installer/history boundary. Canonical ingress,
 * permission/lease/install receipts and publication effects are explicit fixture
 * ports. Change-to/Scroll-to catalog eligibility is a fixture port here; their
 * separate native catalog tests remain the evidence for those menus. This file
 * does not establish mounted React, browser authoring or canvas latency. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { createPrototypeInteractionCapturedDestination } from './prototype-interaction-captured-destination.js';
import { createPrototypeInteractionAuthority } from './prototype-interaction-authority.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { resolvePrototypeInstanceInteractions } from './prototype-playback-utils.js';
import { prototypeActionOwnsConditionalBlocks } from './prototype-variable-actions.js';
import { prototypeFirstFlowStartingPointOwner, prototypeNodeWithFlowStartingPoint } from './prototype-flow-starting-point.js';
import { orderedPrototypeFlowStartingPoints } from './prototype-flow-list.js';

const sourceText = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const clone = value => structuredClone(value), fp = value => JSON.stringify(value);
const future = tag => ({ vendor: tag, opaque: { array: [null, false, 0, { futureField: 'preserved' }] } });
const nav = (type = 'NAVIGATE') => ({ connectionType: 'INTERNAL_NODE', navigationType: type,
  destinationId: '', transitionType: 'MOVE_FROM_BOTTOM', transitionDuration: 0.7,
  easingType: 'CUSTOM_CUBIC', easingFunction: [0.25, -0.1, 0.8, 1.1],
  expression: { function: 'FUTURE_EXPRESSION', arguments: [{ aliasId: 'variable-never-parsed' }] },
  privateNativeFuture: future(`action:${type}`) });
const rootAddress = index => ({ scope: 'root', actionIndex: index, branchIndex: null, branchActionIndex: null });
const branchAddress = (root, branch, child) => ({ scope: 'branch', actionIndex: root, branchIndex: branch, branchActionIndex: child });
const names = ['prepareInspectorSessionMutation', 'prototypeResolvedInteractions', 'prototypeInteractionById',
  'prototypeInteractionMutationTargets', 'prototypeInteractionActionAt', 'prototypeEditorActionIndex',
  'prototypeInteractionActionType', 'prototypePlaybackParentNode', 'prototypeTopLevelFrameId',
  'prototypeNavigateDestinationOptions', 'prototypeDestinationOptions', 'mutatePrototypeInteractionAction',
  'mutatePrototypeConditional', 'mutatePrototypeConditionalBranch', 'setPrototypeInteractionDestination',
  'setPrototypeConditionalBranchDestination', 'prototypeNodeCanOwnFlowStartingPoint', 'prototypeStartingPointsForPage',
  'applyMixedAutoLayoutEntries', 'applyInspectorCapturedDocumentEntries', 'commitInspectorCapturedHistory'];
const declarations = names.map(name => viewerFunctionSource(sourceText, name)).join('\n');

// Read the actual retained setter's incidental transform with AST boundaries;
// do not duplicate overlay defaults or use the next function as a delimiter.
const destinationSetter = viewerFunctionSource(sourceText, 'setPrototypeInteractionDestination');
const ast = parseAst(destinationSetter), pendingNodes = [ast], overlayCallbacks = [];
while (pendingNodes.length) {
  const node = pendingNodes.pop();if (!node || typeof node !== 'object') continue;
  if (node.type === 'CallExpression' && node.callee?.name === 'updateNodeById'
    && node.arguments[0]?.type === 'MemberExpression' && node.arguments[0].object?.name === 'destination'
    && ['ArrowFunctionExpression', 'FunctionExpression'].includes(node.arguments[1]?.type)) {
    const callback = destinationSetter.slice(node.arguments[1].start, node.arguments[1].end);
    if (callback.includes('destinationIsOverlay')) overlayCallbacks.push(callback);
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) pendingNodes.push(...value);
    else if (value && typeof value === 'object') pendingNodes.push(value);
  }
}
assert.equal(overlayCallbacks.length, 1, 'One actual native overlay initialization callback');
const initializeOverlayDestination = Function(`return (${overlayCallbacks[0]});`)();

function fixture({ type = 'NAVIGATE', address = rootAddress(1), matching = true, inherited = false } = {}) {
  const page = { id: 'page', name: 'Page', topLevelIds: ['frame', 'peer-frame', 'destination'], pageFuture: future('page') };
  const condition = { type: 'EXPRESSION', resolvedType: 'BOOLEAN', expression: { function: 'LESS_THAN',
    arguments: [{ type: 'ALIAS', aliasId: 'private-variable' }, { type: 'FLOAT', numberValue: 3 }] } };
  const conditional = { connectionType: 'CONDITIONAL', rootFuture: future('conditional'), conditionalBlocks: [
    { condition, unknownThen: future('then'), actions: [nav(type), nav(type)] },
    { unknownElse: future('else'), actions: [nav(type), nav(type)] },
  ] };
  const row = id => ({ id, event: { interactionType: 'ON_CLICK', importedFuture: future('event') },
    stateManagementVersion: 1, interactionFuture: future(id), actions: [
      { connectionType: 'URL', url: 'https://untouched.example/', privateFuture: future('inactive-root') },
      address.scope === 'branch' ? clone(conditional) : nav(type),
      { connectionType: 'SET_VARIABLE', variableId: 'untouched-variable',
        variableValue: { type: 'EXPRESSION', expression: clone(condition.expression), customFuture: future('value') } },
    ] });
  const record = (id, fields = {}) => ({ id, pageId: page.id, parentId: page.id, type: 'FRAME', name: id,
    nodeFuture: future(id), fills: [{ type: 'SOLID', color: 'rgba(12, 23, 34, 0.5)', paintFuture: future('paint') }], ...fields });
  const source = record('source', { type: inherited ? 'INSTANCE' : 'RECTANGLE', parentId: 'frame',
    ...(inherited ? { symbolId: 'master', prototypeInteractions: [] } : { prototypeInteractions: [row('row')] }) });
  const peer = record('peer', { type: 'RECTANGLE', parentId: 'peer-frame', prototypeInteractions: [row('peer-row')] });
  const nodes = [record('frame'), record('peer-frame'), source, ...(matching ? [peer] : []), record('destination'),
    ...(inherited ? [record('master', { type: 'SYMBOL', prototypeInteractions: [row('row')] })] : [])];
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const calls = { transforms: [], installs: [], prepared: [], writes: [], mirrors: [], snapshots: [], events: [] };
  const authority = createPrototypeInteractionAuthority(), coordinator = createInspectorSessionCoordinator();
  const interactionToken = Symbol('captured destination transaction');
  const env = { page, nodes, nodeById, currentPage: () => page,
    initialNodeById: new Map(nodes.map(node => [node.id, clone(node)])),
    pageNodeIds: new Map([[page.id, nodes.map(node => node.id)]]),
    state: { prototypeInteractionEditor: { nodeId: 'source', interactionId: 'row', actionIndex: 0,
      ...(matching ? { matchingTargets: [{ nodeId: 'source', interactionId: 'row' }, { nodeId: 'peer', interactionId: 'peer-row' }] } : {}) } },
    actor: 'actor-one', readonly: false, retired: false, writing: false, failWrite: null, failAck: false,
    localHistory: { undo: [], redo: [{ staleRedo: true }], applying: false, suppressRecordDepth: 0 },
    CONST: { LOCAL_HISTORY_LIMIT: 100 }, inspectorPositionRecordVersions: new Map(nodes.map(node => [`document:${node.id}`, 0])),
    persistedDocumentChangedNodeIds: new Set(), inspectorPositionRollbackDepth: 0,
    inspectorRecordBatchDepth: 0, agentsPresentationReady: false,
    inspectorSessions: coordinator, cloneLocalObject: clone, resolvePrototypeInstanceInteractions,
    prototypeActionOwnsConditionalBlocks, orderedPrototypeFlowStartingPoints,
    viewerSessionAllowsMutation: () => !env.readonly,
    nodeEffectivelyLocked: node => node?.locked === true,
    nodeEffectivelyVisible: node => node?.visible !== false,
    updateNodeById: () => assert.fail('Planner entered the unguarded native record writer'),
    ensureFirstPrototypeFlowStartingPoint: () => assert.fail('Planner entered the incremental first-Flow writer'),
    withRealtimeNodeMirrorSuppressed: callback => callback(), withLocalHistorySuppressed: callback => callback(),
    readInspectorPositionTarget: (owner, id) => ({ record: owner === 'page' ? page : nodeById.get(id),
      version: owner === 'page' ? 'page:0' : String(env.inspectorPositionRecordVersions.get(`document:${id}`) ?? 0) }),
    nextPaintNodeRecordVersion: (owner, id) => String((env.inspectorPositionRecordVersions.get(`${owner}:${id}`) ?? 0) + 1),
    syncNodeRecord(id, node) {
      calls.writes.push(id);nodeById.set(id, node);
      env.inspectorPositionRecordVersions.set(`document:${id}`, (env.inspectorPositionRecordVersions.get(`document:${id}`) ?? 0) + 1);
      env.persistedDocumentChangedNodeIds.add(id);
      return env.inspectorPositionRollbackDepth > 0 || id !== env.failWrite;
    },
    mirrorNodeMutationBatchToRealtime: entries => { calls.mirrors.push(entries);calls.events.push('mirror'); },
    publishContextMenu: () => calls.events.push('publish'),
  };
  // Explicit fixture catalogs; actual Navigate destination owner is retained.
  env.prototypeChangeDestinationOptions = node => api.prototypeNavigateDestinationOptions(node);
  env.prototypeScrollDestinationOptions = node => api.prototypeNavigateDestinationOptions(node);
  let activeItems = null, transformedItems;
  env.mutatePrototypeInteractions = (nodeId, label, mutator) => {
    assert.ok(activeItems, 'Only isolated test transform may invoke this port');
    transformedItems = mutator(activeItems);return false; // no legacy incidental writer
  };
  const api = Function('env', `with(env){${declarations};return {${names.join(',')}};}`)(env);
  Object.assign(env, api);
  const scope = () => JSON.stringify([page.id, env.actor, env.readonly]);
  const openingKey = authority.observe(env.state.prototypeInteractionEditor, scope());
  const captured = [{ owner: 'page', id: page.id, record: page, version: 'page:0', fingerprint: fp(page) },
    ...nodes.map(node => ({ owner: 'document', id: node.id, record: node, version: '0', fingerprint: fp(node) }))];
  const capturedSource = { page, node: source, records: captured, interactionCatalog: { authorityKey: openingKey } };
  const accepted = new Map(captured.map(entry => [`${entry.owner}:${entry.id}`, entry]));
  let plans = null;
  const permission = scope();
  const baseCurrent = () => !env.retired && !env.readonly && scope() === permission
    && coordinator.isInteractionActive(interactionToken)
    && authority.isCurrent(openingKey, env.state.prototypeInteractionEditor, scope());
  function recordsCurrent() {
    return captured.every(entry => {
      const key = `${entry.owner}:${entry.id}`, target = env.readInspectorPositionTarget(entry.owner, entry.id);
      const plan = plans?.find(value => value.owner === entry.owner && value.id === entry.id);
      if (plan && target.record === plan.after) return target.version === plan.afterVersion && fp(target.record) === fp(plan.after);
      const expected = accepted.get(key);
      return target.record === expected.record && target.version === expected.version && fp(target.record) === expected.fingerprint;
    });
  }
  coordinator.register('prototype', { interactionId: () => interactionToken, writing: () => env.writing,
    requestCancel: () => { env.retired = true; }, cancel: () => { env.retired = true;return true; } });
  const metadata = { interactionId: interactionToken,
    isCurrent: () => baseCurrent() && recordsCurrent(),
    isInstallingCurrent: () => !!plans && baseCurrent() && recordsCurrent(),
    prepareInstall(batch) {
      if (!baseCurrent() || !recordsCurrent() || plans) return false;
      if (batch.some(plan => plan.owner !== 'document' || !captured.some(entry => entry.owner === plan.owner
        && entry.id === plan.id && entry.record === plan.before))) return false;
      plans = batch;calls.prepared.push(batch);calls.events.push('prepare');return true;
    },
    acknowledgeInstall(batch) {
      if (env.failAck || batch !== plans || !baseCurrent() || !recordsCurrent()
        || batch.some(plan => nodeById.get(plan.id) !== plan.after
          || env.readInspectorPositionTarget('document', plan.id).version !== plan.afterVersion)) return false;
      for (const plan of batch) accepted.set(`document:${plan.id}`, { record: plan.after, version: plan.afterVersion, fingerprint: fp(plan.after) });
      calls.events.push('ack');return true;
    },
  };
  function transform(payload, branch = false) {
    calls.transforms.push({ nodeId: payload.sourceNode.id, interactionId: payload.interactionId,
      root: payload.actionIndex, branch: payload.branchIndex, child: payload.branchActionIndex });
    activeItems = payload.items;transformedItems = null;
    try {
      if (branch) api.setPrototypeConditionalBranchDestination(payload.sourceNode.id, payload.interactionId,
        payload.branchIndex, payload.branchActionIndex, payload.destination.id, null, payload.actionIndex);
      else api.setPrototypeInteractionDestination(payload.sourceNode.id, payload.interactionId,
        payload.destination.id, payload.actionIndex);
      return transformedItems;
    } finally { activeItems = null; }
  }
  const ports = {
    getNodeById: id => nodeById.get(id) || null,
    readRecordVersion: (owner, id) => env.readInspectorPositionTarget(owner, id).version,
    currentPage: env.currentPage, getInteractionEditor: () => env.state.prototypeInteractionEditor,
    getAuthorityKey: editor => authority.observe(editor, scope()), allowsMutation: env.viewerSessionAllowsMutation,
    prepareMutation: api.prepareInspectorSessionMutation, getResolvedInteractions: api.prototypeResolvedInteractions,
    prototypeInteractionMutationTargets: api.prototypeInteractionMutationTargets,
    nodeEffectivelyLocked: env.nodeEffectivelyLocked, cloneRecord: clone,
    prototypeInteractionActionType: api.prototypeInteractionActionType,
    prototypeDestinationOptions: api.prototypeDestinationOptions,
    prototypeStartingPointsForPage: api.prototypeStartingPointsForPage,
    prototypeFirstFlowStartingPointOwner, prototypeNodeCanOwnFlowStartingPoint: api.prototypeNodeCanOwnFlowStartingPoint,
    prototypeNodeWithFlowStartingPoint,
    transformRootActionInteractions: payload => transform(payload),
    transformBranchActionInteractions: payload => transform(payload, true), initializeOverlayDestination,
    installBatch(entries, { metadata: passedMetadata, historyLabel }) {
      assert.equal(passedMetadata, metadata);calls.installs.push(entries);
      const history = { label: historyLabel, before: clone([...nodeById]), fullPrivateHistory: future('history') };
      calls.snapshots.push(history);env.writing = true;
      try {
        const outcome = api.applyMixedAutoLayoutEntries(entries, { inspectorMutationMetadata: passedMetadata,
          commitHistory: () => { api.commitInspectorCapturedHistory(history);calls.events.push('history'); } });
        if (outcome.installed) calls.events.push('refresh', 'persist', 'inspector', 'flyout');
        return outcome;
      } finally { env.writing = false; }
    },
  };
  const command = { nodeId: source.id, interactionId: 'row', destinationId: 'destination', address, authorityKey: openingKey };
  const run = (change = {}, portChange = {}) => createPrototypeInteractionCapturedDestination({ ...ports, ...portChange })
    .commit(change.source || capturedSource, { ...command, ...change }, change.metadata || metadata);
  return { env, api, ports, calls, capturedSource, command, metadata, run, authority, scope, accepted };
}

test('root Navigate installs source, translated peer and real first-Flow owner in one acknowledged history/publication batch', () => {
  const f = fixture(), before = clone([...f.env.nodeById]);
  assert.equal(f.run(), true);
  assert.equal(f.calls.installs.length, 1);assert.equal(f.calls.prepared.length, 1);
  assert.deepEqual(f.calls.installs[0].map(entry => entry.nodeId), ['source', 'peer', 'frame']);
  assert.deepEqual(f.calls.transforms.map(value => [value.nodeId, value.interactionId, value.root]),
    [['source', 'row', 1], ['peer', 'row', 1]]);
  assert.equal(f.env.nodeById.get('peer').prototypeInteractions[0].id, 'peer-row');
  for (const id of ['source', 'peer']) {
    const original = before.find(([key]) => key === id)[1], current = f.env.nodeById.get(id);
    assert.deepEqual(current.nodeFuture, original.nodeFuture);assert.deepEqual(current.fills, original.fills);
    assert.deepEqual(current.prototypeInteractions[0].actions[0], original.prototypeInteractions[0].actions[0]);
    assert.deepEqual(current.prototypeInteractions[0].actions[2], original.prototypeInteractions[0].actions[2]);
    assert.equal(current.prototypeInteractions[0].actions[1].destinationId, 'destination');
    assert.deepEqual(current.prototypeInteractions[0].actions[1].expression, original.prototypeInteractions[0].actions[1].expression);
  }
  assert.deepEqual(f.env.nodeById.get('frame').prototypeStartingPoint, { name: 'Flow 1' });
  assert.equal(f.calls.snapshots.length, 1);assert.equal(f.env.localHistory.undo.length, 1);
  assert.deepEqual(f.env.localHistory.redo, []);assert.equal(f.calls.mirrors.length, 1);
  assert.ok(f.calls.events.indexOf('ack') < f.calls.events.indexOf('history'));
  assert.ok(f.calls.events.indexOf('history') < f.calls.events.indexOf('mirror'));
  assert.deepEqual(f.calls.events.slice(-4), ['refresh', 'persist', 'inspector', 'flyout']);
});

test('resolved inherited native interactions materialize without altering the master, conditions or private expressions', () => {
  const f = fixture({ inherited: true, matching: false }), master = f.env.nodeById.get('master'), originalMaster = clone(master);
  assert.deepEqual(f.env.nodeById.get('source').prototypeInteractions, []);
  assert.equal(f.run(), true);
  const after = f.env.nodeById.get('source').prototypeInteractions[0];
  assert.equal(after.id, 'row');assert.equal(after.actions[1].destinationId, 'destination');
  assert.deepEqual(after.actions[2], master.prototypeInteractions[0].actions[2]);
  assert.equal(f.env.nodeById.get('master'), master);assert.deepEqual(master, originalMaster);
  assert.equal(f.env.localHistory.undo.length, 1);
});

test('root Change-to and Scroll-to preserve their real native action fields without automatic flow or overlay intents', () => {
  for (const type of ['SWAP_STATE', 'SCROLL_TO']) {
    const f = fixture({ type }), original = clone(f.env.nodeById.get('source'));
    assert.equal(f.run(), true, type);
    const after = f.env.nodeById.get('source').prototypeInteractions[0].actions[1];
    assert.deepEqual(after, { ...original.prototypeInteractions[0].actions[1], destinationId: 'destination' });
    assert.deepEqual(f.calls.installs[0].map(entry => entry.nodeId), ['source', 'peer']);
    assert.equal(f.env.nodeById.get('frame').prototypeStartingPoint, undefined);
    assert.equal(f.env.nodeById.get('destination').destinationIsOverlay, undefined);
    assert.equal(f.env.localHistory.undo.length, 1);
  }
});

test('coexisting unknown full interactions and native decoded destination defaults survive root transformation', () => {
  const f = fixture({ type: 'OVERLAY' }), untouched = { id: 'unrelated-row', futureRow: future('unrelated'),
    event: { interactionType: 'FUTURE_TRIGGER', futureEvent: future('future-event') },
    actions: [{ navigationType: 'FUTURE_ACTION', variableValue: { expression: { function: 'FUTURE', arguments: [future('arg')] } } }] };
  for (const id of ['source', 'peer']) f.env.nodeById.get(id).prototypeInteractions.push(clone(untouched));
  Object.assign(f.env.nodeById.get('destination'), { overlayPositionType: 'MANUAL',
    overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE',
    overlayBackgroundAppearance: { backgroundType: 'SOLID_COLOR', backgroundColor: 'rgba(1, 2, 3, 0.6)', imported: future('background') } });
  const destinationBefore = clone(f.env.nodeById.get('destination'));
  for (const entry of f.capturedSource.records) entry.fingerprint = fp(entry.record);
  assert.equal(f.run(), true);
  for (const id of ['source', 'peer']) assert.deepEqual(f.env.nodeById.get(id).prototypeInteractions[1], untouched);
  assert.deepEqual(f.env.nodeById.get('destination'), { ...destinationBefore, destinationIsOverlay: true });
});

test('root Overlay/Swap initialize exact native destination defaults once while preserving complete records', () => {
  for (const type of ['OVERLAY', 'SWAP']) {
    const f = fixture({ type }), destination = f.env.nodeById.get('destination'), before = clone(destination);
    assert.equal(f.run(), true, type);
    assert.deepEqual(f.calls.installs[0].map(entry => entry.nodeId), ['source', 'peer', 'destination']);
    const after = f.env.nodeById.get('destination');
    assert.deepEqual(after, initializeOverlayDestination(before));assert.deepEqual(destination, before);
    assert.equal(after.destinationIsOverlay, true);assert.equal(after.overlayPositionType, 'CENTER');
    assert.deepEqual(after.overlayBackgroundAppearance, { backgroundType: 'NONE', backgroundColor: 'rgba(0, 0, 0, 0.25)' });
    assert.equal(f.env.localHistory.undo.length, 1);assert.equal(f.calls.mirrors.length, 1);
    assert.equal(f.env.nodeById.get('frame').prototypeStartingPoint, undefined);
  }
});

test('initialized locked overlay destinations can be referenced without an incidental destination write', () => {
  const f = fixture({ type: 'OVERLAY' }), destination = f.env.nodeById.get('destination');
  Object.assign(destination, { destinationIsOverlay: true, locked: true,
    overlayPositionType: 'MANUAL', overlayBackgroundAppearance: { backgroundType: 'SOLID_COLOR', colorFuture: future('overlay') } });
  const receipt = f.capturedSource.records.find(entry => entry.id === destination.id);receipt.fingerprint = fp(destination);
  f.accepted.get('document:destination').fingerprint = fp(destination);
  assert.equal(f.run(), true);assert.equal(f.env.nodeById.get('destination'), destination);
  assert.deepEqual(f.calls.installs[0].map(entry => entry.nodeId), ['source', 'peer']);
});

for (const branch of [0, 1]) test(`${branch === 0 ? 'Then' : 'Else'} destination targets the explicit inactive root/child and preserves child-only incidental behavior`, () => {
  for (const type of ['NAVIGATE', 'OVERLAY', 'SWAP']) {
    const f = fixture({ type, address: branchAddress(1, branch, 1) }), original = clone(f.env.nodeById.get('source'));
    const destination = f.env.nodeById.get('destination');
    assert.equal(f.run(), true, type);
    const after = f.env.nodeById.get('source'), selected = after.prototypeInteractions[0].actions[1];
    assert.equal(selected.conditionalBlocks[branch].actions[1].destinationId, 'destination');
    assert.deepEqual(selected.conditionalBlocks[branch].actions[0], original.prototypeInteractions[0].actions[1].conditionalBlocks[branch].actions[0]);
    assert.deepEqual(selected.conditionalBlocks[1 - branch], original.prototypeInteractions[0].actions[1].conditionalBlocks[1 - branch]);
    assert.deepEqual(selected.conditionalBlocks[0].condition, original.prototypeInteractions[0].actions[1].conditionalBlocks[0].condition);
    assert.deepEqual(selected.rootFuture, original.prototypeInteractions[0].actions[1].rootFuture);
    assert.deepEqual(f.calls.installs[0].map(entry => entry.nodeId), ['source', 'peer']);
    assert.equal(f.env.nodeById.get('destination'), destination);assert.equal(destination.destinationIsOverlay, undefined);
    assert.equal(f.env.nodeById.get('frame').prototypeStartingPoint, undefined);
    assert.equal(f.env.localHistory.undo.length, 1);
  }
});

test('every missing/locked/stale cohort or required incidental capture denies the entire batch before transforms', () => {
  for (const [type, id] of [['NAVIGATE', 'source'], ['NAVIGATE', 'peer'], ['NAVIGATE', 'frame'], ['OVERLAY', 'destination']]) {
    for (const denial of ['missing-capture', 'locked', 'pointer', 'version']) {
      const f = fixture({ type });
      if (denial === 'missing-capture') f.capturedSource.records = f.capturedSource.records.filter(entry => entry.id !== id);
      if (denial === 'locked') f.env.nodeById.get(id).locked = true;
      if (denial === 'pointer') f.env.nodeById.set(id, clone(f.env.nodeById.get(id)));
      if (denial === 'version') f.env.inspectorPositionRecordVersions.set(`document:${id}`, 7);
      if (denial === 'locked') f.capturedSource.records.find(entry => entry.id === id).fingerprint = fp(f.env.nodeById.get(id));
      assert.equal(f.run(), false, `${type}:${id}:${denial}`);
      assert.deepEqual(f.calls.transforms, []);assert.deepEqual(f.calls.installs, []);
      assert.deepEqual(f.env.localHistory.undo, []);assert.deepEqual(f.calls.mirrors, []);
    }
  }
});

test('a locked Navigate reference remains legal and an existing native flow prevents duplicate starting-point history', () => {
  const f = fixture(), destination = f.env.nodeById.get('destination'), frame = f.env.nodeById.get('frame');
  destination.locked = true;frame.prototypeStartingPoint = { name: 'Existing Flow', position: 'decoded-position', imported: future('flow') };
  for (const entry of f.capturedSource.records) entry.fingerprint = fp(entry.record);
  assert.equal(f.run(), true);assert.equal(f.env.nodeById.get('destination'), destination);
  assert.equal(f.env.nodeById.get('frame'), frame);
  assert.deepEqual(f.calls.installs[0].map(entry => entry.nodeId), ['source', 'peer']);
  assert.equal(f.env.localHistory.undo.length, 1);assert.equal(f.calls.snapshots.length, 1);
});

test('the full matching opening rejects missing peer interactions, translation collisions and different addressed action families', () => {
  for (const denial of ['missing-interaction', 'collision', 'wrong-family', 'ineligible', 'duplicate-peer']) {
    const f = fixture(), peer = f.env.nodeById.get('peer');
    if (denial === 'missing-interaction') peer.prototypeInteractions = [];
    if (denial === 'collision') peer.prototypeInteractions.push({ id: 'row', actions: [nav()] });
    if (denial === 'wrong-family') peer.prototypeInteractions[0].actions[1] = { connectionType: 'URL', url: 'https://peer.example/' };
    if (denial === 'duplicate-peer') f.env.state.prototypeInteractionEditor.matchingTargets.push({ nodeId: 'peer', interactionId: 'peer-row' });
    for (const entry of f.capturedSource.records) entry.fingerprint = fp(entry.record);
    for (const entry of f.accepted.values()) entry.fingerprint = fp(entry.record);
    const port = denial === 'ineligible' ? { prototypeDestinationOptions: node => node.id === 'peer'
      ? [{ value: 'destination', disabled: true }] : f.ports.prototypeDestinationOptions(node, 'NAVIGATE') } : {};
    assert.equal(f.run({}, port), false, denial);assert.deepEqual(f.calls.transforms, []);assert.deepEqual(f.calls.installs, []);
  }
});

test('foreign opening/actor/readonly/lease/page changes and unleased native playhead drafts cannot write', () => {
  for (const denial of ['reopen', 'actor', 'readonly', 'lease', 'page', 'draft', 'foreign-metadata', 'wrong-key']) {
    const f = fixture();
    if (denial === 'reopen') f.env.state.prototypeInteractionEditor = clone(f.env.state.prototypeInteractionEditor);
    if (denial === 'actor') f.env.actor = 'actor-two';
    if (denial === 'readonly') f.env.readonly = true;
    if (denial === 'lease') f.env.retired = true;
    if (denial === 'page') f.env.page.name = 'Foreign Page edit';
    if (denial === 'draft') f.env.state.prototypeInteractionEditor.playheadDraft = { value: '4', actionIndex: 0 };
    const change = denial === 'foreign-metadata' ? { metadata: { ...f.metadata, interactionId: Symbol('foreign writer') } }
      : denial === 'wrong-key' ? { authorityKey: 'same-node-foreign-opening' } : {};
    assert.equal(f.run(change), false, denial);assert.deepEqual(f.calls.installs, []);
    assert.deepEqual(f.env.localHistory.undo, []);assert.deepEqual(f.calls.mirrors, []);
  }
});

test('invalid root/branch/append addresses are denied without consulting legacy active positions', () => {
  for (const address of [rootAddress(-1), rootAddress(99), branchAddress(1, 2, 0),
    branchAddress(1, 0, 99), { ...rootAddress(1), branchIndex: 0 }, { ...rootAddress(1), actionIndex: 1.5 }]) {
    const f = fixture();assert.equal(f.run({ address }), false);assert.deepEqual(f.calls.installs, []);
  }
});

test('reentrant pure readers/transforms retire foreign dependencies before install or history publication', () => {
  for (const change of ['pointer', 'version', 'actor', 'readonly', 'editor', 'lock']) {
    const f = fixture(), before = clone(f.env.nodeById.get('source'));
    const wrapped = payload => {
      const items = f.ports.transformRootActionInteractions(payload);
      if (payload.sourceNode.id === 'source') {
        if (change === 'pointer') f.env.nodeById.set('peer', clone(f.env.nodeById.get('peer')));
        if (change === 'version') f.env.inspectorPositionRecordVersions.set('document:peer', 9);
        if (change === 'actor') f.env.actor = 'foreign';
        if (change === 'readonly') f.env.readonly = true;
        if (change === 'editor') f.env.state.prototypeInteractionEditor = clone(f.env.state.prototypeInteractionEditor);
        if (change === 'lock') f.env.nodeById.get('frame').locked = true;
      }
      return items;
    };
    assert.equal(f.run({}, { transformRootActionInteractions: wrapped }), false, change);
    assert.deepEqual(f.env.nodeById.get('source'), before);assert.deepEqual(f.calls.installs, []);
    assert.deepEqual(f.calls.mirrors, []);assert.deepEqual(f.env.localHistory.undo, []);
  }
});

test('all no-op sources skip incidental overlay edits and the single install/history callback', () => {
  const f = fixture({ type: 'OVERLAY' });
  for (const id of ['source', 'peer']) {
    const node = f.env.nodeById.get(id);node.prototypeInteractions[0].actions[1].destinationId = 'destination';
    f.capturedSource.records.find(entry => entry.id === id).fingerprint = fp(node);
    f.accepted.get(`document:${id}`).fingerprint = fp(node);
  }
  assert.equal(f.run(), false);assert.deepEqual(f.calls.installs, []);
  assert.equal(f.env.nodeById.get('destination').destinationIsOverlay, undefined);
  assert.deepEqual(f.calls.snapshots, []);assert.deepEqual(f.env.localHistory.undo, []);
});

test('a same-record source/first-Flow successor merges into one canonical entry and one history snapshot', () => {
  const f = fixture({ matching: false }), sourceNode = f.env.nodeById.get('source');
  sourceNode.type = 'FRAME';sourceNode.parentId = 'page';
  f.capturedSource.records.find(entry => entry.id === sourceNode.id).fingerprint = fp(sourceNode);
  f.accepted.get('document:source').fingerprint = fp(sourceNode);
  assert.equal(f.run(), true);assert.deepEqual(f.calls.installs[0].map(entry => entry.nodeId), ['source']);
  const after = f.env.nodeById.get('source');assert.equal(after.prototypeInteractions[0].actions[1].destinationId, 'destination');
  assert.deepEqual(after.prototypeStartingPoint, { name: 'Flow 1' });assert.equal(f.env.localHistory.undo.length, 1);
});

test('actual captured installer rolls back its partial source/peer/overlay writes before any history or mirror escapes', () => {
  for (const failure of ['peer', 'destination', 'ack']) {
    const f = fixture({ type: 'OVERLAY' }), originals = new Map(f.env.nodeById), values = clone([...originals]);
    if (failure === 'ack') f.env.failAck = true;else f.env.failWrite = failure;
    assert.equal(f.run(), false, failure);assert.equal(f.calls.installs.length, 1);
    assert.deepEqual([...f.env.nodeById], values);
    for (const [id, record] of originals) assert.equal(f.env.nodeById.get(id), record);
    assert.deepEqual(f.env.localHistory.undo, []);assert.deepEqual(f.calls.mirrors, []);
    assert.equal(f.calls.events.includes('persist'), false);
  }
});

test('factory requires executable native ports and rejects asynchronous transform or install outcomes', () => {
  assert.throws(() => createPrototypeInteractionCapturedDestination({}), /requires native getNodeById/);
  const f = fixture();assert.equal(f.run({}, { transformRootActionInteractions: async () => [] }), false);
  assert.deepEqual(f.calls.installs, []);
  const g = fixture();assert.equal(g.run({}, { installBatch: () => Promise.resolve({ installed: true }) }), false);
  assert.deepEqual(g.env.localHistory.undo, []);
});

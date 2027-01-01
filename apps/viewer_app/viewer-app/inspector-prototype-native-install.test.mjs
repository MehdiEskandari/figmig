/** Captured Prototype writes through the installed native record boundary.
 * Executes actual updater, installer, version, history-commit and publication
 * scheduling declarations. Realtime transport, history snapshot serialization,
 * canvas/UI, Assets and session coordinator are explicit fixture ports.
 * These tests do not claim full Prototype UI, history restoration or canvas QA.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const declarations = ['readInspectorPositionTarget', 'nextPaintNodeRecordVersion',
  'paintAuxiliaryRecordVersion', 'prepareInspectorSessionMutation',
  'withRealtimeNodeMirrorSuppressed', 'withLocalHistorySuppressed',
  'scheduleCollaborationGeometryChanged', 'syncNodeRecord',
  'commitInspectorCapturedHistory', 'applyInspectorCapturedDocumentEntries',
  'applyMixedAutoLayoutEntries', 'updateNodeById', 'updatePageRecord'];
const publicationKinds = new Set(['realtime-node', 'realtime-batch', 'realtime-page',
  'context', 'make', 'persist', 'sidebar', 'inspector', 'canvas', 'refresh', 'geometry']);
const clone = value => structuredClone(value);

function harness() {
  const first = { id: 'first', pageId: 'page', type: 'FRAME', name: 'First',
    prototypeStartingPoint: { id: 'flow', name: 'Entry', description: 'Keep', position: { x: 9, y: 13 } },
    privateNode: { untouched: true } };
  const second = { id: 'second', pageId: 'page', type: 'FRAME', name: 'Second', privateNode: { untouched: true } };
  const page = { id: 'page', name: 'Page', prototypeDevice: { type: 'NONE' }, privatePage: { untouched: true } };
  const redo = { id: 'preexisting-redo' }, events = [], frames = [], staged = [];
  const ids = new WeakMap();let identity = 0;
  const env = {
    nodes: [first, second], nodeById: new Map([[first.id, first], [second.id, second]]),
    data: { pages: [page] }, pageById: new Map([[page.id, page]]),
    state: { draftObject: null, localObjects: [] },
    localHistory: { undo: [], redo: [redo], applying: false, suppressRecordDepth: 0 },
    CONST: { LOCAL_HISTORY_LIMIT: 3 }, applyingRealtimeUpdate: false,
    readonly: false, inspectorPositionRollbackDepth: 0, inspectorRecordBatchDepth: 0,
    suppressRealtimeNodeMirrorDepth: 0, agentsMutationVersion: 0,
    inspectorPositionRecordVersions: new Map([['document:first', 7], ['document:second', 11]]),
    paintAuxiliaryRecordVersions: new WeakMap(), persistedDocumentChangedNodeIds: new Set(['second']),
    pendingRealtimeDocumentNodeIds: new Set(), persistedDocumentStateCacheRevision: 5,
    persistedDocumentStateCache: { cached: true }, instancesByMasterId: new Map(),
    pendingCollaborationGeometryNodeIds: new Set(), collaborationGeometryChangeFrame: 0,
    agentsPresentationReady: true, useIncrementalDerive: false, pendingSoftDeriveNodeIds: null,
    viewerSessionAllowsMutation: () => !env.readonly,
    contextMenuIdentity(record) {
      if (!record || typeof record !== 'object') return 0;
      if (!ids.has(record)) ids.set(record, ++identity);
      return ids.get(record);
    },
    localObjectForId: () => null,
    inspectorSessions: { beforeMutation(options) { events.push({ kind: 'coordinator', options });return true; } },
    createLocalHistorySnapshot(label, options = {}) {
      const snapshot = { label, options, nodes: clone(env.nodes), pages: clone(env.data.pages) };
      staged.push(snapshot);events.push({ kind: 'stage-history', snapshot });return snapshot;
    },
    pushLocalHistorySnapshot(label, options = {}) {
      const snapshot = env.createLocalHistorySnapshot(label, options);
      env.localHistory.undo.push(snapshot);env.localHistory.redo = [];
      events.push({ kind: 'legacy-history', snapshot });
    },
    assetsSourceRevisions: { changed: () => false },
    scheduleAssetsPublication() { events.push({ kind: 'schedule-assets' }); },
    documentAssetResolver: { registerNode() {}, unregisterNode() {} },
    schedulePendingViewerLocationSelectionRestore() {},
    mirrorNodeMutationToRealtime(id, after, before) {
      if (!env.suppressRealtimeNodeMirrorDepth && !env.applyingRealtimeUpdate)
        events.push({ kind: 'realtime-node', id, after, before, history: env.localHistory.undo.length });
    },
    mirrorNodeMutationBatchToRealtime(entries, before) {
      events.push({ kind: 'realtime-batch', entries: entries.slice(), before: new Map(before),
        history: env.localHistory.undo.length });
    },
    mirrorPageMutationToRealtime(id, after, index) {
      events.push({ kind: 'realtime-page', id, after, index, history: env.localHistory.undo.length });
    },
    publishContextMenu() { events.push({ kind: 'context', history: env.localHistory.undo.length }); },
    makeSourceTracker: { invalidate(ids) { events.push({ kind: 'make', ids }); } },
    window: {
      requestAnimationFrame(callback) { frames.push(callback);return frames.length; },
      dispatchEvent(event) { events.push({ kind: 'geometry', event }); },
    },
    CustomEvent: class { constructor(type, options) { this.type = type;this.detail = options.detail; } },
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    stableAutoLayoutDraftForReflow: (_before, after) => after,
    autoLayoutReflowEntriesForDraft: after => [{ nodeId: after.id, node: after }],
    nodeMutationNeedsComponentRefresh: () => false,
    replaceLocalObjectsState() { assert.fail('Captured document installer must not install local records'); },
    persistLocalScene() { events.push({ kind: 'persist' }); },
    renderSidebarPanel() { events.push({ kind: 'sidebar' }); },
    renderInspector() { events.push({ kind: 'inspector' }); },
    renderCanvas(...args) { events.push({ kind: 'canvas', args }); },
    refreshAfterNodeMutation(options) { events.push({ kind: 'refresh', options }); },
  };
  for (const name of declarations) {
    env[name] = Function('env', `with (env) { ${viewerFunctionSource(source, name)};return ${name}; }`)(env);
  }
  const nextFirst = { ...clone(first), name: 'Moved source', prototypeStartingPoint: undefined };
  const nextSecond = { ...clone(second), name: 'Moved destination', prototypeStartingPoint: clone(first.prototypeStartingPoint) };
  const entries = [{ nodeId: first.id, node: nextFirst }, { nodeId: second.id, node: nextSecond }];
  const metadata = {
    current: true, installing: true,
    isCurrent() { return this.current; },
    isInstallingCurrent() { return this.installing; },
    prepareInstall(plans) { events.push({ kind: 'prepare', plans });return true; },
    acknowledgeInstall(plans) { events.push({ kind: 'ack', plans });return true; },
  };
  function replaceDocument(id, record, advance = true) {
    env.nodes[env.nodes.findIndex(node => node.id === id)] = record;env.nodeById.set(id, record);
    if (advance) env.inspectorPositionRecordVersions.set(`document:${id}`,
      (env.inspectorPositionRecordVersions.get(`document:${id}`) || 0) + 1);
  }
  function replacePage(record) { env.data.pages[0] = record;env.pageById.set(page.id, record); }
  return { env, first, second, page, redo, events, frames, staged, entries, metadata,
    nextFirst, nextSecond, replaceDocument, replacePage,
    publications: () => events.filter(event => publicationKinds.has(event.kind)),
    install(commitHistory) { return env.applyMixedAutoLayoutEntries(entries, { inspectorMutationMetadata: metadata, commitHistory }); },
    flushGeometry() { for (const frame of frames.splice(0)) frame(); },
  };
}

function assertDocumentBaseline(h) {
  assert.equal(h.env.nodeById.get('first'), h.first);assert.equal(h.env.nodes[0], h.first);
  assert.equal(h.env.nodeById.get('second'), h.second);assert.equal(h.env.nodes[1], h.second);
  assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '7:0:0');
  assert.equal(h.env.readInspectorPositionTarget('document', 'second').version, '11:0:0');
  assert.deepEqual([...h.env.persistedDocumentChangedNodeIds], ['second']);
}
function assertNoCommittedEffects(h) {
  assert.equal(h.env.localHistory.undo.length, 0);assert.deepEqual(h.env.localHistory.redo, [h.redo]);
  assert.deepEqual(h.publications(), []);
  assert.equal(h.env.localHistory.suppressRecordDepth, 0);assert.equal(h.env.suppressRealtimeNodeMirrorDepth, 0);
  assert.equal(h.env.inspectorPositionRollbackDepth, 0);
}
function assertPageBaseline(h) {
  assert.equal(h.env.pageById.get('page'), h.page);assert.equal(h.env.data.pages[0], h.page);
}

test('captured two-record batch adopts exact plans before one history, realtime, Context and Make publication', () => {
  const h = harness(), { env, metadata } = h;
  const snapshot = env.createLocalHistorySnapshot('move flow');
  metadata.prepareInstall = plans => {
    h.events.push({ kind: 'prepare', plans });assert.equal(Object.isFrozen(plans), true);
    assert.equal(plans.length, 2);
    for (let i = 0; i < plans.length; i++) {
      assert.equal(Object.isFrozen(plans[i]), true);assert.equal(plans[i].owner, 'document');
      assert.equal(plans[i].id, h.entries[i].nodeId);assert.equal(plans[i].before, i ? h.second : h.first);
      assert.equal(plans[i].after, h.entries[i].node);assert.equal(plans[i].afterVersion, i ? '12:0:0' : '8:0:0');
    }
    assertDocumentBaseline(h);assertNoCommittedEffects(h);return true;
  };
  metadata.acknowledgeInstall = plans => {
    h.events.push({ kind: 'ack', plans });
    for (const plan of plans) {
      assert.equal(env.nodeById.get(plan.id), plan.after);
      assert.equal(env.nodes.find(node => node.id === plan.id), plan.after);
      assert.equal(env.readInspectorPositionTarget('document', plan.id).version, plan.afterVersion);
    }
    assertNoCommittedEffects(h);return true;
  };
  const result = h.install(() => env.commitInspectorCapturedHistory(snapshot));
  assert.equal(result.installed, true);assert.equal(result.documentEntries.length, 2);
  assert.equal(result.previousNodesById.get('first'), h.first);assert.equal(result.previousNodesById.get('second'), h.second);
  assert.deepEqual(env.localHistory.undo, [snapshot]);assert.deepEqual(env.localHistory.redo, []);
  assert.deepEqual(h.publications().map(event => event.kind), ['realtime-batch', 'context', 'make']);
  const mirror = h.publications()[0];assert.equal(mirror.history, 1);
  assert.equal(mirror.entries[0].node, h.nextFirst);assert.equal(mirror.entries[1].node, h.nextSecond);
  assert.equal(mirror.before.get('first'), h.first);assert.equal(mirror.before.get('second'), h.second);
  assert.deepEqual(h.nextSecond.prototypeStartingPoint, h.first.prototypeStartingPoint);
  assert.deepEqual(h.nextSecond.privateNode, h.second.privateNode);
  assert.equal(env.agentsMutationVersion, 2);
  assert.equal(env.readInspectorPositionTarget('document', 'first').version, '8:0:0');
  assert.equal(env.readInspectorPositionTarget('document', 'second').version, '12:0:0');
  assert.equal(h.frames.length, 1);h.flushGeometry();
  assert.deepEqual(h.publications().at(-1).event.detail.nodeIds, ['first', 'second']);
});

for (const fault of ['reject', 'stale', 'foreign-before', 'mutated-before', 'mutated-draft', 'advanced-before-version', 'throw']) {
  test(`document prepare ${fault} cannot install, publish or commit history`, () => {
    const h = harness();let foreign;
    h.metadata.prepareInstall = () => {
      if (fault === 'reject') return false;
      if (fault === 'stale') h.metadata.current = false;
      if (fault === 'foreign-before') {
        foreign = { ...clone(h.first), name: 'Foreign before' };h.replaceDocument('first', foreign);
      }
      if (fault === 'mutated-before') h.first.privateNode.peer = true;
      if (fault === 'mutated-draft') h.nextFirst.privateNode.peer = true;
      if (fault === 'advanced-before-version') h.env.inspectorPositionRecordVersions.set('document:first', 8);
      if (fault === 'throw') throw new Error('prepare failure');
      return true;
    };
    let commits = 0;
    if (fault === 'throw') assert.throws(() => h.install(() => commits++), /prepare failure/);
    else assert.equal(h.install(() => commits++).installed, false);
    assert.equal(commits, 0);assertNoCommittedEffects(h);
    if (fault === 'foreign-before') {
      assert.equal(h.env.nodeById.get('first'), foreign);assert.equal(h.env.nodes[0], foreign);
      assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '8:0:0');
      assert.equal(h.env.nodeById.get('second'), h.second);
    } else if (fault === 'advanced-before-version') {
      assert.equal(h.env.nodeById.get('first'), h.first);
      assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '8:0:0');
    } else assertDocumentBaseline(h);
    assert.equal(h.env.agentsMutationVersion, 0);
  });
}

for (const fault of ['reject', 'throw', 'stale', 'foreign-false', 'foreign-true', 'in-place-false', 'in-place-true', 'advanced-version']) {
  test(`document ACK ${fault} rolls back only exact owned successors without history or publication`, () => {
    const h = harness();let foreign;
    h.metadata.acknowledgeInstall = () => {
      assert.equal(h.env.nodeById.get('first'), h.nextFirst);assert.equal(h.env.nodeById.get('second'), h.nextSecond);
      assertNoCommittedEffects(h);
      if (fault === 'throw') throw new Error('ACK failure');
      if (fault === 'stale') h.metadata.current = false;
      if (fault.startsWith('foreign')) {
        foreign = { ...clone(h.nextFirst), name: 'Foreign successor' };h.replaceDocument('first', foreign);
      }
      if (fault.startsWith('in-place')) h.nextFirst.privateNode.peer = true;
      if (fault === 'advanced-version') h.env.inspectorPositionRecordVersions.set('document:first', 9);
      return ['foreign-true', 'in-place-true', 'advanced-version', 'stale'].includes(fault);
    };
    let commits = 0;
    if (fault === 'throw') assert.throws(() => h.install(() => commits++), /ACK failure/);
    else assert.equal(h.install(() => commits++).installed, false);
    assert.equal(commits, 0);assertNoCommittedEffects(h);
    assert.equal(h.env.nodeById.get('second'), h.second);assert.equal(h.env.nodes[1], h.second);
    assert.equal(h.env.readInspectorPositionTarget('document', 'second').version, '11:0:0');
    if (fault.startsWith('foreign')) {
      assert.equal(h.env.nodeById.get('first'), foreign);assert.equal(h.env.nodes[0], foreign);
      assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '9:0:0');
    } else if (fault.startsWith('in-place') || fault === 'advanced-version') {
      assert.equal(h.env.nodeById.get('first'), h.nextFirst);assert.equal(h.env.nodes[0], h.nextFirst);
      if (fault.startsWith('in-place')) assert.equal(h.nextFirst.privateNode.peer, true);
      assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, fault === 'advanced-version' ? '9:0:0' : '8:0:0');
    } else assertDocumentBaseline(h);
  });
}

test('captured install rejection retains foreign Undo/Redo appended during ACK', () => {
  const h = harness(), foreignUndo = { id: 'foreign-undo' }, foreignRedo = { id: 'foreign-redo' };
  h.metadata.acknowledgeInstall = () => {
    h.env.localHistory.undo.push(foreignUndo);h.env.localHistory.redo.push(foreignRedo);return false;
  };
  assert.equal(h.install(() => assert.fail('Own history cannot commit')).installed, false);
  assertDocumentBaseline(h);assert.deepEqual(h.env.localHistory.undo, [foreignUndo]);
  assert.deepEqual(h.env.localHistory.redo, [h.redo, foreignRedo]);assert.deepEqual(h.publications(), []);
});

test('captured batch mirrors exact records before a synchronous Context subscriber installs a successor', () => {
  const h = harness(), foreign = { ...clone(h.nextFirst), name: 'Context successor' };
  h.env.publishContextMenu = () => {
    const mirrors = h.events.filter(event => event.kind === 'realtime-batch');assert.equal(mirrors.length, 1);
    assert.equal(mirrors[0].entries[0].node, h.nextFirst);h.replaceDocument('first', foreign);
    h.events.push({ kind: 'context' });
  };
  assert.equal(h.install().installed, true);assert.equal(h.env.nodeById.get('first'), foreign);
  assert.equal(h.env.nodes[0], foreign);assert.equal(h.events.filter(event => event.kind === 'realtime-batch').length, 1);
  assert.deepEqual(h.publications().map(event => event.kind), ['realtime-batch', 'context', 'make']);
});

test('partial installation losing its writer rolls back the installed first record and leaves second untouched', () => {
  const h = harness();
  h.env.documentAssetResolver.registerNode = record => { if (record === h.nextFirst) h.metadata.installing = false; };
  assert.equal(h.install().installed, false);assertDocumentBaseline(h);assertNoCommittedEffects(h);
});

test('partial installation becoming read-only still rolls back its own records through the private rollback guard', () => {
  const h = harness();
  h.env.documentAssetResolver.registerNode = record => { if (record === h.nextFirst) h.env.readonly = true; };
  assert.equal(h.install().installed, false);assertDocumentBaseline(h);assertNoCommittedEffects(h);
});

test('synchronous native bookkeeping failure before version advancement restores only the partially installed own record', () => {
  const h = harness();
  h.env.documentAssetResolver.registerNode = record => {
    if (record === h.nextFirst) throw new Error('native asset bookkeeping failure');
  };
  assert.throws(() => h.install(() => assert.fail('Failed installation cannot commit history')),
    /native asset bookkeeping failure/);
  assertDocumentBaseline(h);assertNoCommittedEffects(h);
});

test('rejected installation restores an absent document version entry as absent rather than synthesizing zero', () => {
  const h = harness();h.env.inspectorPositionRecordVersions.delete('document:first');
  h.metadata.acknowledgeInstall = plans => {
    assert.equal(plans[0].afterVersion, '1:0:0');
    assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '1:0:0');return false;
  };
  assert.equal(h.install().installed, false);assert.equal(h.env.nodeById.get('first'), h.first);
  assert.equal(h.env.nodes[0], h.first);assert.equal(h.env.inspectorPositionRecordVersions.has('document:first'), false);
  assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '0:0:0');
  assert.equal(h.env.nodeById.get('second'), h.second);assertNoCommittedEffects(h);
});

for (const invalid of ['empty', 'duplicate', 'missing', 'readonly', 'local']) {
  test(`captured ${invalid} batch fails closed before record writes`, () => {
    const h = harness();
    const entries = invalid === 'empty' ? [] : invalid === 'duplicate' ? [h.entries[0], h.entries[0]]
      : invalid === 'missing' ? [{ nodeId: 'missing', node: { id: 'missing' } }]
      : invalid === 'local' ? [...h.entries, { owner: 'local', localObjectId: 'local', object: { id: 'local' } }] : h.entries;
    if (invalid === 'readonly') h.env.readonly = true;
    assert.equal(h.env.applyMixedAutoLayoutEntries(entries, { inspectorMutationMetadata: h.metadata }).installed, false);
    assertDocumentBaseline(h);assertNoCommittedEffects(h);
  });
}

test('generic captured node updater stages a complete before snapshot but failed ACK leaves history and refresh empty', () => {
  const h = harness(), token = { owner: 'Prototype', interactionId: 'opaque-operation' };
  h.metadata.acknowledgeInstall = () => false;
  const options = { inspectorMutationMetadata: h.metadata, interactionId: token, historyLabel: 'rename flow',
    historyOptions: { includePrototypeState: true } };
  assert.equal(h.env.updateNodeById('first', record => ({ ...record, name: 'Next' }), options), null);
  assert.equal(h.staged.length, 1);assert.equal(h.staged[0].label, 'rename flow');
  assert.deepEqual(h.staged[0].options, { includePrototypeState: true });
  assert.deepEqual(h.staged[0].nodes, [h.first, h.second]);
  assert.equal(h.events.find(event => event.kind === 'coordinator').options, options);
  assert.equal(options.interactionId, token);assertDocumentBaseline(h);assertNoCommittedEffects(h);
});

test('generic captured node updater commits one complete history after ACK and refreshes only accepted records', () => {
  const h = harness();
  h.metadata.acknowledgeInstall = plans => {
    assert.equal(plans.length, 1);assert.equal(h.staged.length, 1);assertNoCommittedEffects(h);return true;
  };
  const result = h.env.updateNodeById('first', record => ({ ...record, name: 'Next', privateNode: clone(record.privateNode) }),
    { inspectorMutationMetadata: h.metadata, historyLabel: 'rename flow' });
  assert.equal(result, h.env.nodeById.get('first'));assert.equal(result.name, 'Next');
  assert.deepEqual(result.privateNode, h.first.privateNode);
  assert.deepEqual(h.env.localHistory.undo, h.staged);assert.equal(h.staged.length, 1);
  assert.deepEqual(h.publications().map(event => event.kind), ['realtime-batch', 'context', 'make', 'refresh']);
  assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '8:0:0');
});

test('generic captured no-op, stale writer, read-only and applying-history reject without staging history', () => {
  for (const reason of ['no-op', 'stale', 'readonly', 'history']) {
    const h = harness();
    if (reason === 'stale') h.metadata.current = false;
    if (reason === 'readonly') h.env.readonly = true;
    if (reason === 'history') h.env.localHistory.applying = true;
    const result = h.env.updateNodeById('first', record => reason === 'no-op' ? record : { ...record, name: 'Next' },
      { inspectorMutationMetadata: h.metadata });
    assert.equal(result, reason === 'no-op' ? h.first : null, reason);assert.equal(h.staged.length, 0, reason);
    assertDocumentBaseline(h);assertNoCommittedEffects(h);
  }
});

test('captured Page adopts exact auxiliary version before history, realtime, persistence and rendering', () => {
  const h = harness(), draft = { ...clone(h.page), prototypeDevice: { type: 'PHONE', model: 'test' } };
  h.metadata.prepareInstall = plans => {
    assert.equal(Object.isFrozen(plans), true);assert.equal(Object.isFrozen(plans[0]), true);
    assert.deepEqual(plans.map(plan => [plan.owner, plan.id]), [['page', 'page']]);
    assert.equal(plans[0].before, h.page);assert.equal(plans[0].after, draft);
    assert.equal(plans[0].afterVersion, h.env.paintAuxiliaryRecordVersion(draft));
    assertPageBaseline(h);assertNoCommittedEffects(h);return true;
  };
  h.metadata.acknowledgeInstall = plans => {
    assert.equal(h.env.pageById.get('page'), draft);assert.equal(h.env.data.pages[0], draft);
    assert.equal(h.env.paintAuxiliaryRecordVersion(draft), plans[0].afterVersion);
    assertNoCommittedEffects(h);return true;
  };
  assert.equal(h.env.updatePageRecord('page', () => draft, { inspectorMutationMetadata: h.metadata,
    historyLabel: 'device', refreshDocumentScene: true }), draft);
  assert.equal(h.staged.length, 1);assert.deepEqual(h.staged[0].pages, [h.page]);
  assert.deepEqual(h.env.localHistory.undo, h.staged);assert.deepEqual(h.env.localHistory.redo, []);
  assert.deepEqual(h.publications().map(event => event.kind), ['realtime-page', 'persist', 'sidebar', 'inspector', 'refresh']);
  assert.equal(h.publications()[0].after, draft);assert.equal(h.publications()[0].index, 0);
  assert.equal(h.publications()[0].history, 1);assert.deepEqual(draft.privatePage, h.page.privatePage);
});

for (const fault of ['reject', 'stale', 'foreign-before', 'mutated-before', 'mutated-draft', 'throw']) {
  test(`Page prepare ${fault} cannot overwrite canonical or foreign records`, () => {
    const h = harness(), draft = { ...clone(h.page), name: 'Next Page' };let foreign;
    h.metadata.prepareInstall = () => {
      if (fault === 'reject') return false;
      if (fault === 'stale') h.metadata.current = false;
      if (fault === 'foreign-before') { foreign = { ...clone(h.page), name: 'Foreign Page' };h.replacePage(foreign); }
      if (fault === 'mutated-before') h.page.privatePage.peer = true;
      if (fault === 'mutated-draft') draft.privatePage.peer = true;
      if (fault === 'throw') throw new Error('Page prepare failure');return true;
    };
    const update = () => h.env.updatePageRecord('page', () => draft, { inspectorMutationMetadata: h.metadata });
    if (fault === 'throw') assert.throws(update, /Page prepare failure/);else assert.equal(update(), null);
    if (foreign) { assert.equal(h.env.pageById.get('page'), foreign);assert.equal(h.env.data.pages[0], foreign); }
    else assertPageBaseline(h);
    assertNoCommittedEffects(h);
  });
}

for (const fault of ['reject', 'throw', 'stale', 'foreign-false', 'foreign-true', 'in-place-false', 'in-place-true', 'advanced-version']) {
  test(`Page ACK ${fault} never overwrites a foreign successor or commits own history`, () => {
    const h = harness(), draft = { ...clone(h.page), name: 'Next Page' };let foreign;
    h.metadata.acknowledgeInstall = () => {
      assert.equal(h.env.pageById.get('page'), draft);assert.equal(h.env.data.pages[0], draft);assertNoCommittedEffects(h);
      if (fault === 'throw') throw new Error('Page ACK failure');
      if (fault === 'stale') h.metadata.current = false;
      if (fault.startsWith('foreign')) { foreign = { ...clone(draft), name: 'Peer Page' };h.replacePage(foreign); }
      if (fault.startsWith('in-place')) draft.privatePage.peer = true;
      if (fault === 'advanced-version') h.env.paintAuxiliaryRecordVersions.set(draft, 1);
      return ['foreign-true', 'in-place-true', 'advanced-version', 'stale'].includes(fault);
    };
    const update = () => h.env.updatePageRecord('page', () => draft, { inspectorMutationMetadata: h.metadata });
    if (fault === 'throw') assert.throws(update, /Page ACK failure/);else assert.equal(update(), null);
    if (foreign) { assert.equal(h.env.pageById.get('page'), foreign);assert.equal(h.env.data.pages[0], foreign); }
    else if (fault.startsWith('in-place') || fault === 'advanced-version') {
      assert.equal(h.env.pageById.get('page'), draft);assert.equal(h.env.data.pages[0], draft);
      if (fault.startsWith('in-place')) assert.equal(draft.privatePage.peer, true);
      if (fault === 'advanced-version') assert.equal(h.env.paintAuxiliaryRecordVersions.get(draft), 1);
    } else assertPageBaseline(h);
    assertNoCommittedEffects(h);
  });
}

test('captured Page no-op, stale writer, read-only and applying-history leave all records and history untouched', () => {
  for (const reason of ['no-op', 'stale', 'readonly', 'history']) {
    const h = harness();
    if (reason === 'stale') h.metadata.current = false;
    if (reason === 'readonly') h.env.readonly = true;
    if (reason === 'history') h.env.localHistory.applying = true;
    const result = h.env.updatePageRecord('page', record => reason === 'no-op' ? record : { ...record, name: 'Next' },
      { inspectorMutationMetadata: h.metadata });
    assert.equal(result, reason === 'no-op' ? h.page : null, reason);assert.equal(h.staged.length, 0, reason);
    assertPageBaseline(h);assertNoCommittedEffects(h);
  }
});

test('ordinary mixed installer keeps immediate per-record Context/Make, one version each and final batch mirror', () => {
  const h = harness(), result = h.env.applyMixedAutoLayoutEntries(h.entries);
  assert.equal(Object.hasOwn(result, 'installed'), false);assert.equal(h.env.nodeById.get('first'), h.nextFirst);
  assert.equal(h.env.nodeById.get('second'), h.nextSecond);
  assert.deepEqual(h.publications().map(event => event.kind), ['context', 'make', 'context', 'make', 'realtime-batch']);
  assert.equal(h.env.localHistory.undo.length, 0);assert.deepEqual(h.env.localHistory.redo, [h.redo]);
  assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '8:0:0');
  assert.equal(h.env.readInspectorPositionTarget('document', 'second').version, '12:0:0');
});

test('ordinary direct native record sync preserves boolean return, history and immediate realtime/Context/Make defaults', () => {
  const h = harness();assert.equal(h.env.syncNodeRecord('first', h.nextFirst), true);
  assert.equal(h.env.nodeById.get('first'), h.nextFirst);assert.equal(h.env.nodes[0], h.nextFirst);
  assert.equal(h.env.localHistory.undo.length, 1);assert.equal(h.env.localHistory.undo[0].label, 'node');
  assert.deepEqual(h.publications().map(event => event.kind), ['realtime-node', 'context', 'make']);
  assert.equal(h.publications()[0].before, h.first);assert.equal(h.publications()[0].after, h.nextFirst);
  assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '8:0:0');
  h.env.readonly = true;assert.equal(h.env.syncNodeRecord('second', h.nextSecond), false);
  assert.equal(h.env.nodeById.get('second'), h.second);assert.equal(h.env.localHistory.undo.length, 1);
});

test('ordinary node updater still records one native history, mirrors once and refreshes without capture metadata', () => {
  const h = harness();
  const result = h.env.updateNodeById('first', record => ({ ...record, name: 'Ordinary' }), { historyLabel: 'ordinary node' });
  assert.equal(result.name, 'Ordinary');assert.equal(h.env.localHistory.undo.length, 1);
  assert.equal(h.env.localHistory.undo[0].label, 'ordinary node');assert.deepEqual(h.env.localHistory.redo, []);
  assert.deepEqual(h.publications().map(event => event.kind), ['context', 'make', 'realtime-batch', 'refresh']);
  assert.equal(h.env.readInspectorPositionTarget('document', 'first').version, '8:0:0');
  assert.equal(h.events.some(event => ['prepare', 'ack'].includes(event.kind)), false);
});

test('ordinary Page updater keeps default history, realtime, persistence and canvas sequence without capture metadata', () => {
  const h = harness(), draft = { ...h.page, name: 'Ordinary Page' };
  assert.equal(h.env.updatePageRecord('page', () => draft, { historyLabel: 'ordinary page' }), draft);
  assert.equal(h.env.localHistory.undo.length, 1);assert.equal(h.env.localHistory.undo[0].label, 'ordinary page');
  assert.deepEqual(h.publications().map(event => event.kind), ['realtime-page', 'persist', 'sidebar', 'inspector', 'canvas']);
  assert.equal(h.events.some(event => ['coordinator', 'prepare', 'ack'].includes(event.kind)), false);
});

test('captured history commit enforces native limit and clears redo only when a snapshot is committed', () => {
  const h = harness(), snapshots = [0, 1, 2, 3].map(id => ({ id }));
  h.env.commitInspectorCapturedHistory(null);assert.deepEqual(h.env.localHistory.redo, [h.redo]);
  for (const snapshot of snapshots) h.env.commitInspectorCapturedHistory(snapshot);
  assert.deepEqual(h.env.localHistory.undo, snapshots.slice(1));assert.deepEqual(h.env.localHistory.redo, []);
});

/** Executes the mounted main factory's actual private bindings. Catalog,
 * adapter publication and canonical installation are explicit ports here;
 * full dialog lifecycle and real native writers need the browser suite. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const copy = value => structuredClone(value);
function fixture() {
  const page = { id: 'page', topLevelIds: ['source', 'destination'] };
  const node = { id: 'source', pageId: page.id, name: 'Source', prototypeInteractions: [] };
  const destination = { id: 'destination', pageId: page.id, name: 'Destination' };
  const captured = {}, events = [], nodeById = new Map([[node.id, node], [destination.id, destination]]);
  const state = { prototypeInteractionEditor: { nodeId: node.id, interactionId: 'interaction', actionIndex: 0,
    conditionalBranchIndex: 1, conditionalBranchActionIndex: 2, canvasAnchor: { x: 41, y: 83 }, provisional: true },
  motionKeyframes: { source: { opacity: [{ time: 0, value: 0 }, { time: 1, value: 1 }] } } };
  const ports = {
    state, nodes: [node, destination], nodeById, variableById: new Map(), variableCollectionById: new Map(),
    initialNodeById: new Map(), pageNodeIds: new Map(), childrenById: new Map(),
    Object, String, Number, Array, Set, Map, JSON,
    window: { innerHeight: 733, FigmigEditorUI: { connectInspectorPrototype(adapter) { captured.connected = adapter; } } },
    currentPage: () => page, getInspectorPrototypeContext: () => ({ available: true, editable: true }),
    inspectorPrototypeInteractionOpeningKey: editor => editor === state.prototypeInteractionEditor ? 'opening' : '',
    inspectorPrototypeInteractionReferences: () => ({ referenceIds: ['destination'], animationIds: [] }),
    inspectorPrototypeNativeScopeKey: () => 'stable-scope',
    createInspectorPrototypeInteractionCatalog: value => { captured.catalog = value;return { readInteractionCatalog() {} }; },
    createInspectorPrototypeNativeSource: value => { captured.source = value;return () => null; },
    createInspectorPrototypePresentation: () => () => Object.freeze({ visible: true }),
    createInspectorPrototypeInteractionPresentation: value => { captured.presentation = value;return { project(input) { captured.projected = input;return Object.freeze({ authorityKey: input.authorityKey }); } }; },
    createPrototypeInteractionCapturedDestination: value => { captured.destination = value;return { commit: () => true }; },
    createInspectorPrototypeInteractionNativeCommands: value => { captured.router = value;return { execute: () => true }; },
    createInspectorPrototypeReactAdapter: value => { captured.adapter = value;return value; },
    prototypeInteractionById: () => ({ id: 'interaction', actions: [] }),
    prototypeDestinationOptions: () => [{ value: destination.id }],
    prototypeActionOwnsConditionalBlocks: action => Array.isArray(action?.conditionalBlocks),
    cloneLocalObject: copy, localHistory: { applying: false, suppressRecordDepth: 0 },
    viewerSessionAllowsMutation: () => true,
    createLocalHistorySnapshot: label => { events.push(['snapshot', label]);return { label }; },
    commitInspectorCapturedHistory: history => { events.push(['history', history.label]);return true; },
    nodeMutationNeedsComponentRefresh: () => false,
    applyMixedAutoLayoutEntries(entries, options) {
      events.push(['install', entries]);if (!options.inspectorMutationMetadata.isCurrent()) return false;
      options.commitHistory();return { installed: true };
    },
    refreshAfterNodeMutation: options => events.push(['refresh', options]),
    persistLocalScene: () => events.push(['persist']), renderInspector: () => events.push(['inspector']),
    renderDesignFlyouts: () => events.push(['flyouts']),
  };
  // Unknown direct helper shorthands are inert native ports in this test. The
  // selected bindings under test execute the actual main closure body below.
  const scope = new Proxy(ports, { has: () => true, get(target, key) {
    if (key === Symbol.unscopables) return undefined;
    return key in target ? target[key] : () => false;
  } });
  Function('scope', `with(scope) { ${viewerFunctionSource(source, 'createNativeInspectorPrototype')}\ncreateNativeInspectorPrototype(); }`)(scope);
  return { ports, captured, page, node, destination, state, events };
}

test('main mounts one catalog/source, native router, scalar projection and real canvas/branch address', () => {
  const f = fixture();
  assert.equal(f.captured.connected, f.captured.adapter);
  assert.equal(f.captured.source.getScopeKey(), 'stable-scope');
  f.captured.adapter.project({ interactionCatalog: { authorityKey: 'opening' } });
  assert.equal(f.captured.projected.node, f.node);
  assert.deepEqual(f.captured.projected.activeAddress, { scope: 'branch', actionIndex: 0, branchIndex: 1, branchActionIndex: 2 });
  assert.deepEqual(f.captured.projected.anchor, { canvasX: 41, canvasY: 83 });
  assert.equal(f.captured.projected.viewportHeight, 733);
  f.captured.projected = null;
  f.captured.adapter.project({ interactionCatalog: { authorityKey: 'retired-opening' } });
  assert.equal(f.captured.projected, null);
});

test('mounted motion revision changes on actual track contents and retains inactive opening references', () => {
  const f = fixture(), read = () => f.captured.catalog.readAnimationCatalog({ getNodeById: id => f.ports.nodeById.get(id) });
  const before = read();assert.deepEqual(before.candidateIds, ['source']);
  f.state.motionKeyframes.source.opacity[1].value = 0.25;
  assert.notEqual(read().animationRevision, before.animationRevision);
  f.ports.inspectorPrototypeInteractionReferences = () => ({ referenceIds: [], animationIds: ['destination'] });
  assert.deepEqual(read().candidateIds, ['source', 'destination']);
});

test('actual main follow-up context accepts only a closed opening with exact non-UI authority', () => {
  const f = fixture(), port = f.captured.adapter.mainPanelFollowUpContextCurrent;
  const before = { scopeKey: 'scope', documentId: 'document', actorKey: 'actor:1', pageId: 'page',
    routeKey: 'prototype:design:move', selectionKey: 'exact-selection', generation: 2,
    permissionEpoch: 3, editorEpoch: 4, variableRevision: 5, permissionKey: 'editor:edit',
    initialIdentity: 6, available: true, editable: true };
  const own = { ...before, permissionEpoch: 7, editorEpoch: 8 };
  assert.equal(port(before, own), false, 'A still-open Interaction cannot transfer authority');
  f.state.prototypeInteractionEditor = null;
  assert.equal(port(before, own), true);
  for (const key of Object.keys(before).filter(key => !['permissionEpoch', 'editorEpoch'].includes(key))) {
    const changed = { ...own, [key]: typeof own[key] === 'number' ? own[key] + 1 : typeof own[key] === 'boolean' ? !own[key] : `${own[key]}-foreign` };
    assert.equal(port(before, changed), false, `Foreign ${key} cannot enter the follow-up`);
  }
  assert.equal(port(before, { ...own, extraAuthority: 'foreign' }), false);
  const missing = { ...own }; delete missing.selectionKey;
  assert.equal(port(before, missing), false);
});

test('actual deferred catalog fence preserves missing targets and the complete Motion revision after Close', () => {
  const f = fixture(), port = f.captured.adapter.deferredInteractionCatalogCurrent;
  const animationRevision = f.captured.catalog.readAnimationCatalog({ getNodeById: id => f.ports.nodeById.get(id) }).animationRevision;
  const catalog = { negativeIds: ['missing-target'], animationRevision };
  f.state.prototypeInteractionEditor = null;
  assert.equal(port(catalog), true);
  f.ports.nodeById.set('missing-target', { id: 'missing-target' });
  assert.equal(port(catalog), false);
  f.ports.nodeById.delete('missing-target');
  f.state.motionKeyframes.source.opacity[1].value = 0.75;
  assert.equal(port(catalog), false);
  f.state.motionKeyframes.source.opacity[1].value = 1;
  f.node.name = 'Renamed source';
  assert.equal(port(catalog), false);
  f.node.name = 'Source';
  assert.equal(port(catalog), true);
  for (const invalid of [null, { negativeIds: [], animationRevision: 1 },
    { negativeIds: null, animationRevision }, { negativeIds: [null], animationRevision },
    { negativeIds: [''], animationRevision }]) assert.equal(port(invalid), false);
});

test('mounted isolated destination transforms preserve complete unknown records and native defaults', () => {
  const f = fixture(), unknown = { vendor: { opaque: [false, { future: 9 }] } };
  const nav = { connectionType: 'INTERNAL_NODE', navigationType: 'NAVIGATE', destinationId: 'old', unknown };
  const branch = { connectionType: 'URL', conditionalBlocks: [{ actions: [{ ...nav, childUnknown: copy(unknown) }] }, { actions: [] }], rootUnknown: copy(unknown) };
  const items = [{ id: 'interaction', actions: [nav, branch], interactionUnknown: copy(unknown) }], before = copy(items);
  const root = f.captured.destination.transformRootActionInteractions({ items, interactionId: 'interaction', actionIndex: 0, sourceNode: f.node, destination: f.destination });
  assert.deepEqual(items, before);
  assert.deepEqual(root, [{ ...before[0], actions: [{ ...nav, destinationId: 'destination', transitionType: 'INSTANT_TRANSITION', transitionDuration: 0 }, before[0].actions[1]] }]);
  const child = f.captured.destination.transformBranchActionInteractions({ items, interactionId: 'interaction', actionIndex: 1, branchIndex: 0, branchActionIndex: 0, sourceNode: f.node, destination: f.destination });
  assert.deepEqual(items, before);
  assert.deepEqual(child[0].actions[1].conditionalBlocks[0].actions[0], { ...nav, childUnknown: unknown, destinationId: 'destination' });
  assert.deepEqual(child[0].actions[0], before[0].actions[0]);
  const defaults = f.captured.destination.initializeOverlayDestination({ ...f.destination, unknown });
  assert.deepEqual(defaults, { ...f.destination, unknown, destinationIsOverlay: true, overlayPositionType: 'CENTER',
    overlayBackgroundInteraction: 'NONE', overlayBackgroundAppearance: { backgroundType: 'NONE', backgroundColor: 'rgba(0, 0, 0, 0.25)' } });
});

test('mounted batch installer publishes after one captured history and never publishes a denied install', () => {
  const f = fixture(), entries = [{ before: f.node, node: { ...f.node, name: 'Changed' } }];
  assert.deepEqual(f.captured.destination.installBatch(entries, { metadata: { isCurrent: () => true }, historyLabel: 'one edit' }), { installed: true });
  assert.deepEqual(f.events.map(event => event[0]), ['snapshot', 'install', 'history', 'refresh', 'persist', 'inspector', 'flyouts']);
  f.events.length = 0;
  assert.equal(f.captured.destination.installBatch(entries, { metadata: { isCurrent: () => false }, historyLabel: 'denied' }), false);
  assert.deepEqual(f.events, []);
});

test('root UI transitions retain canvas/provisional/matching data and discard only stale child addresses', () => {
  const original = { nodeId: 'source', interactionId: 'interaction', actionIndex: 0, conditionalBranchIndex: 1,
    conditionalBranchActionIndex: 3, canvasAnchor: { x: 10, y: 20 }, provisional: true,
    matchingTargets: [{ nodeId: 'source', interactionId: 'interaction' }], futureNativeFlag: true };
  const state = { prototypeInteractionEditor: original };
  const editorState = Function('state', `${viewerFunctionSource(source, 'prototypeInteractionEditorState')};return prototypeInteractionEditorState;`)(state);
  const next = editorState('source', 'interaction', { actionIndex: 2 });
  assert.equal(next.canvasAnchor, original.canvasAnchor);assert.equal(next.provisional, true);
  assert.equal(next.matchingTargets, original.matchingTargets);assert.equal(next.futureNativeFlag, true);
  assert.equal(Object.hasOwn(next, 'conditionalBranchIndex'), false);
  assert.equal(Object.hasOwn(next, 'conditionalBranchActionIndex'), false);
  assert.deepEqual(editorState('another', 'interaction', { actionIndex: 0 }), { nodeId: 'another', interactionId: 'interaction', actionIndex: 0 });
  assert.equal(state.prototypeInteractionEditor, original);
});

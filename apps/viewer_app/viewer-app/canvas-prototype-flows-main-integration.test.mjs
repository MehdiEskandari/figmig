/** Actual main Flow context/source, selection preparation and pointer lifetime
 * boundaries. Selection commits use the real controller. Visibility, version,
 * DOM classification and render sinks are explicit fixture ports; this is not
 * mounted canvas, browser focus, realtime or performance evidence. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createSelectionController } from '../state/selection-controller.js';
import { prototypeFlowStartingPointBadgeModel } from './prototype-canvas-chrome.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const names = ['getCanvasPrototypeFlowContext', 'prototypeNodeCanOwnFlowStartingPoint',
  'canvasPrototypeFlowEligible', 'captureCanvasPrototypeFlowSource', 'canvasPrototypeFlowSourceCurrent',
  'canvasPrototypeFlowCommandAllowed', 'prepareCanvasPrototypeFlowOpening', 'focusDocumentSelection',
  'canvasPrototypeFlowEventOwnsTarget', 'retireCanvasPrototypeFlowBeforePointerTransition',
  'invalidateCanvasPrototypeFlowAccessScope', 'invalidateCanvasPrototypeFlowStorageScope'];

function fixture() {
  const page = { id: 'page', type: 'PAGE', privatePage: { retain: true } };
  const node = { id: 'flow', type: 'FRAME', parentId: page.id, pageId: page.id,
    prototypeStartingPoint: { name: 'Flow', privateFlow: ['retain', { nested: true }] }, privateNode: { retain: true } };
  const events = [], identities = new WeakMap();let identity = 0;
  const carrier = {}, sessionStorage = {};
  const env = {
    page, node, actorEpoch: 2, fileScope: 'file', ui: { tab: 'prototype' }, readonly: false,
    visible: true, locked: false, beforeTransition: () => true, selectionBeforeCommit: () => true,
    canvasPrototypeFlowsReady: true, prototypePlayerSurface: false, canvasPrototypeFlowAccessEpoch: 0,
    pageSwitchSettleToken: 3, variableDefinitionRevision: 4, applyingRealtimeUpdate: false,
    initialNodeById: new Map(), nodeById: new Map([[node.id, node]]),
    pageNodeIds: new Map([[page.id, [node.id]]]), versions: new Map([[node.id, 'node:1'], [page.id, 'page:1']]),
    state: { pageId: page.id, selectedId: 'other', selectedLayerTreeId: 'other', selectedLayerTreeIds: ['other'],
      activeLocalObjectId: null, pageSwitchSettling: false, prototypePlaybackActive: false,
      activeToolbarMode: 'design', activeTool: 'move', activeMoveTool: 'move', spacePanActive: false,
      suppressSceneClick: false, draftObject: null, vectorEditNodeId: null, localVectorEditObjectId: null },
    viewerContext: { documentId: 'doc', me: { id: 'actor' }, yourRole: 'editor' },
    versionHistory: { open: false }, localHistory: { applying: false, suppressRecordDepth: 0 },
    currentPage: () => env.page, inspectorUiValue: () => env.ui,
    viewerSessionAllowsMutation: () => !env.readonly, fileHeaderContextKey: () => env.fileScope,
    contextMenuIdentity(value) {
      if (!value || typeof value !== 'object') return 0;
      if (!identities.has(value)) identities.set(value, ++identity);return identities.get(value);
    },
    nodeEffectivelyVisible: () => env.visible, nodeEffectivelyLocked: () => env.locked,
    paintAuxiliaryRecordVersion: record => env.versions.get(record.id),
    readInspectorPositionTarget(owner, id) {
      const record = env.nodeById.get(id);return record ? { record, version: env.versions.get(id) } : null;
    },
    gradientEditSceneInteractionSuppressed: () => false,
    cancelInspectorSessionsBeforeTransition: () => env.beforeTransition(),
    captureInspectorSelectionState: () => structuredClone(env.state),
    setAutoLayoutHover() {},
    rememberTextToolTypography: () => events.push('typography'),
    expandSelectionTrail: () => events.push('expand'),
    syncSelectionSurfaces: () => events.push('render'),
    document: { getElementById: id => id === 'editor-prototype-flow-carrier' ? carrier : null,
      body: { classList: { contains: () => false } } },
    window: { sessionStorage,
      FigmaViewerSessionAccess: { role: 'editor', mode: 'edit' },
      FigmaViewerComments: { service: { getScopeEpoch: () => env.actorEpoch } },
      FigmigEditorUI: { settleCanvasPrototypeFlowsBeforePointer: () => { events.push('settle');return env.settle !== false; } } },
    nativeCanvasPrototypeFlows: { cancel: () => { events.push(['cancel', env.canvasPrototypeFlowAccessEpoch]);return true; } },
  };
  env.selectionController = createSelectionController(env.state, { beforeCommit: () => env.selectionBeforeCommit() });
  for (const name of names) env[name] = Function('env', `with(env){${viewerFunctionSource(source, name)};return ${name};}`)(env);
  return { env, page, node, events, carrier, sessionStorage };
}

test('actual opening prepares an unselected canonical flow through an acknowledged real selection commit', () => {
  const h = fixture(), captured = h.env.captureCanvasPrototypeFlowSource(h.node);
  assert.equal(h.env.prepareCanvasPrototypeFlowOpening(h.node.id), true);
  assert.equal(h.env.state.selectedId, h.node.id);
  assert.deepEqual(h.env.state.selectedLayerTreeIds, [h.node.id]);
  assert.equal(h.env.canvasPrototypeFlowSourceCurrent(captured), false);
  assert.equal(h.env.canvasPrototypeFlowSourceCurrent(captured, { ownedSelection: true }), true);
  assert.deepEqual(h.events, ['typography', 'expand', 'render']);
});

test('actual selection-controller veto cannot be reported as a prepared Flow opening', () => {
  const h = fixture(), previous = structuredClone(h.env.state);
  h.env.selectionBeforeCommit = () => false;
  assert.equal(h.env.prepareCanvasPrototypeFlowOpening(h.node.id), false);
  assert.deepEqual(h.env.state, previous);assert.deepEqual(h.events, []);
});

test('actual opening rejects a pre-existing history-suppressed writer before selection', () => {
  const h = fixture(), previous = structuredClone(h.env.state);
  h.env.localHistory.suppressRecordDepth = 1;
  assert.equal(h.env.prepareCanvasPrototypeFlowOpening(h.node.id), false);
  assert.deepEqual(h.env.state, previous);assert.deepEqual(h.events, []);
});

test('actual selection-controller reentry retires the older Flow preparation', () => {
  const h = fixture(), nested = [];
  h.env.selectionBeforeCommit = () => {
    nested.push(h.env.selectionController.commit({ targetKind: 'doc', selectedId: 'foreign' }));return true;
  };
  assert.equal(h.env.prepareCanvasPrototypeFlowOpening(h.node.id), false);
  assert.equal(nested.length, 1);assert.equal(nested[0].cancelled, true);
  assert.equal(h.env.state.selectedId, 'other');assert.deepEqual(h.events, []);
});

const invalidations = [
  ['missing FRAME', h => h.env.nodeById.delete(h.node.id)],
  ['same-ID FRAME replacement', h => h.env.nodeById.set(h.node.id, structuredClone(h.node))],
  ['FRAME version', h => h.env.versions.set(h.node.id, 'node:2')],
  ['FRAME unknown field', h => { h.node.privateNode.retain = false; }],
  ['same-ID Page replacement', h => { h.env.page = structuredClone(h.page); }],
  ['Page version', h => h.env.versions.set(h.page.id, 'page:2')],
  ['Page unknown field', h => { h.page.privatePage.retain = false; }],
  ['ordered topology', h => h.env.pageNodeIds.set(h.page.id, ['other', h.node.id])],
  ['actor scope', h => { h.env.actorEpoch += 1; }],
  ['access ABA', h => h.env.invalidateCanvasPrototypeFlowAccessScope()],
  ['history restore', h => { h.env.localHistory.applying = true; }],
  ['realtime apply', h => { h.env.applyingRealtimeUpdate = true; }],
  ['permission', h => { h.env.readonly = true; }],
  ['tool route', h => { h.env.state.activeMoveTool = 'hand'; }],
];
for (const [label, change] of invalidations) test(`actual captured Flow source denies ${label} even during owned selection`, () => {
  const h = fixture(), captured = h.env.captureCanvasPrototypeFlowSource(h.node);change(h);
  assert.equal(h.env.canvasPrototypeFlowSourceCurrent(captured, { ownedSelection: true }), false);
});

test('preparation cannot adopt a same-ID FRAME installed by a cancellation callback', () => {
  const h = fixture();h.env.beforeTransition = () => {
    h.env.nodeById.set(h.node.id, structuredClone(h.node));return true;
  };
  assert.equal(h.env.prepareCanvasPrototypeFlowOpening(h.node.id), false);
  assert.equal(h.env.state.selectedId, 'other');assert.deepEqual(h.events, []);
});

test('actual eligibility supports readonly inspection but rejects hidden/locked mutation targets', () => {
  const h = fixture();h.env.readonly = true;
  assert.equal(h.env.canvasPrototypeFlowEligible(h.node), true);
  assert.equal(h.env.getCanvasPrototypeFlowContext().editable, false);
  assert.equal(h.env.prepareCanvasPrototypeFlowOpening(h.node.id), false);
  h.env.locked = true;
  assert.equal(h.env.canvasPrototypeFlowEligible(h.node), true);
  assert.equal(h.env.canvasPrototypeFlowEligible(h.node, { editable: true }), false);
  h.env.visible = false;assert.equal(h.env.canvasPrototypeFlowEligible(h.node), false);
});

test('actual outside-pointer boundary settles only primary foreign pointers and fences active composition', () => {
  const h = fixture(), events = [];
  const pointer = { button: 0, target: { closest: () => null }, composedPath: () => [],
    preventDefault: () => events.push('prevent'), stopImmediatePropagation: () => events.push('stop') };
  h.env.retireCanvasPrototypeFlowBeforePointerTransition({ ...pointer, composedPath: () => [h.carrier] });
  h.env.retireCanvasPrototypeFlowBeforePointerTransition({ ...pointer, button: 1 });
  assert.deepEqual(h.events, []);
  h.env.settle = false;h.env.retireCanvasPrototypeFlowBeforePointerTransition(pointer);
  assert.deepEqual(h.events, ['settle']);assert.deepEqual(events, ['prevent', 'stop']);
});

test('actual access invalidator increments the ABA fence before the lifetime terminal', () => {
  const h = fixture();h.env.invalidateCanvasPrototypeFlowStorageScope({ key: 'unrelated', storageArea: h.sessionStorage });
  assert.deepEqual(h.events, []);
  h.env.invalidateCanvasPrototypeFlowStorageScope({ key: 'figma.auth', storageArea: {} });
  assert.deepEqual(h.events, []);
  h.env.invalidateCanvasPrototypeFlowStorageScope({ key: null, storageArea: h.sessionStorage });
  h.env.invalidateCanvasPrototypeFlowStorageScope({ key: 'figma.viewer.auth' });
  assert.deepEqual(h.events, [['cancel', 1], ['cancel', 2]]);
});

for (const scale of [0.001, 0.5, 1, 2, 3.75, 256]) {
  test(`actual Flow projection converts client drag pixels to world units at zoom ${scale}`, () => {
    const h = fixture();
    const drag = { nodeId: h.node.id, didDrag: true, dx: 80.25, dy: -35.5 };
    Object.assign(h.env, {
      prototypeFlowStartingPointDrag: drag,
      pageBounds: () => ({ x: 0, y: 0, width: 780, height: 620 }),
      localChromeInverseScale: () => Math.round(1 / scale * 1000000) / 1000000,
      el: { sceneStage: { getBoundingClientRect: () => ({ width: 1000, height: 1000 }) } },
      worldViewportRect: () => ({ x: -1000000, y: -1000000, width: 2000000, height: 2000000 }),
      prototypeStartingPointsForPage: () => [h.node],
      prototypeCanvasConnectionNodeRect: () => ({ x: 40, y: 40, width: 300, height: 300 }),
      prototypeFlowStartingPointBadgeModel,
      roundMetric: value => Math.round(value * 100) / 100,
      sceneOffsetX: value => value, sceneOffsetY: value => value,
    });
    h.env.state.viewport = { scale };
    const project = Function('env', `with(env){${viewerFunctionSource(source, 'readCanvasPrototypeFlowPresentation')};return readCanvasPrototypeFlowPresentation;}`)(h.env);
    const before = JSON.stringify({ node: h.node, page: h.page, drag });
    const projected = project(), badge = projected.badges[0];
    assert.equal(badge.drag.dx * scale, drag.dx);
    assert.equal(badge.drag.dy * scale, drag.dy);
    assert.deepEqual([badge.left, badge.top], [40, 40]);
    assert.equal(Object.isFrozen(projected), true);
    assert.equal(Object.isFrozen(badge.drag), true);
    assert.equal(JSON.stringify({ node: h.node, page: h.page, drag }), before,
      'camera projection cannot rewrite native records, thresholds or drop coordinates');
    drag.didDrag = false;
    assert.equal(project().badges[0].drag, null, 'movement below the native threshold paints no drag');
  });
}

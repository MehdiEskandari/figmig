import { existsSync as hasFixture } from 'node:fs';
const missingFixture = !hasFixture(new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url)) && 'Optional local design not imported';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Y from 'yjs';
import { build } from 'esbuild';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { roundMetric } from '../core/utils.js';
import { createSceneCoordinateUtils } from './scene-coordinate-utils.js';

import {
  PROTOTYPE_FLOW_STARTING_POINT_BADGE_HEIGHT_PX,
  PROTOTYPE_FLOW_STARTING_POINT_BADGE_WIDTH_PX,
  prototypeFlowStartingPointBadgeEligible,
  prototypeFlowStartingPointBadgeGeometry,
  prototypeFlowStartingPointBadgeIntersectsViewport,
  prototypeFlowStartingPointBadgeModel,
} from './prototype-canvas-chrome.js';
import {
  prototypeFlowStartingPointWithName,
} from './prototype-flow-starting-point.js';
import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const viewerPath = path.resolve(dirname, '../viewer-app.js');
const cssPath = path.resolve(dirname, '../viewer.css');
const manifestPath = path.resolve(
  dirname,
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
);
const viewerSource = fs.readFileSync(viewerPath, 'utf8');
const cssSource = fs.readFileSync(cssPath, 'utf8');

// The canonical React tree is compiled in memory, with real React SSR/Zustand.
// No legacy markup builder or test suite is imported as a presentation owner.
const compiled = await build({ stdin: { resolveDir: path.resolve(dirname, '..'), contents: `
  export * from './src/features/canvas-prototype-flows/store';
  export * from './src/components/molecules/CanvasPrototypeFlowBadge';
  export * from './src/components/organisms/CanvasPrototypeFlows';
  export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';` },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import { createRequire } from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
const canvasUi = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].contents).toString('base64')}`);

function nativePresentation(nodes, options = {}) {
  const fixture = { nodes, page: { id: 'page' }, bounds: { x: 0, y: 0, w: 2000, h: 1000 },
    context: { available: true, editable: true }, tab: 'prototype', inverseScale: 1,
    viewport: null, renameNodeId: '', invisible: new Set(), locked: new Set(), ...options };
  fixture.state = { prototypePlaybackActive: false, activeLocalObjectId: '',
    viewport: { panX: 11, panY: 22, scale: 1 }, ...options.state };
  const coordinates = createSceneCoordinateUtils({ state: fixture.state, roundMetric,
    canvasMathHost: () => { throw Error('This projection must not query the engine'); },
    canvasChromeInsets: () => ({ left: 3, top: 4 }), nodeById: new Map(),
    displayRectForNode: node => node, clipRectFromNode: () => null });
  const env = {
    getCanvasPrototypeFlowContext: () => fixture.context, currentPage: () => fixture.page,
    pageBounds: () => fixture.bounds, localChromeInverseScale: () => fixture.inverseScale,
    el: { sceneStage: { getBoundingClientRect: () => ({ width: 800, height: 600 }) } },
    worldViewportRect: () => fixture.viewport,
    nativeCanvasPrototypeFlows: { renameNodeId: () => fixture.renameNodeId },
    prototypeStartingPointsForPage: () => fixture.nodes.filter(node => node.prototypeStartingPoint),
    prototypeFlowStartingPointBadgeModel, prototypeCanvasConnectionNodeRect: node => node,
    inspectorUiValue: () => ({ tab: fixture.tab }), state: fixture.state,
    nodeEffectivelyVisible: node => !fixture.invisible.has(node.id),
    nodeEffectivelyLocked: node => fixture.locked.has(node.id),
    prototypeFlowStartingPointDrag: null, roundMetric,
    sceneOffsetX: coordinates.sceneOffsetX, sceneOffsetY: coordinates.sceneOffsetY,
  };
  fixture.read = new Function(...Object.keys(env), `${viewerFunctionSource(viewerSource, 'readCanvasPrototypeFlowPresentation')};return readCanvasPrototypeFlowPresentation;`)(...Object.values(env));
  return fixture;
}

function badgeProps(badge, overrides = {}) {
  return { badge, rename: null, bindInput() {}, onDraft: () => false, onComposition: () => false,
    onFinish: () => false, onPan: () => false, onBegin: () => false, onSelect: () => false,
    onPreview: () => false, onBeginDrag: () => false, ...overrides };
}
function renderBadge(badge, overrides) {
  return canvasUi.renderToStaticMarkup(canvasUi.createElement(canvasUi.CanvasPrototypeFlowBadge, badgeProps(badge, overrides)));
}
function renderCanvasFlows(store) {
  const initial = store.getInitialState;
  // React SSR's explicit server snapshot must reflect the published fixture.
  store.getInitialState = store.getState;
  try { return canvasUi.renderToStaticMarkup(canvasUi.createElement(canvasUi.CanvasPrototypeFlows, { store })); }
  finally { store.getInitialState = initial; }
}
function pointerEvent(extra = {}) {
  const stats = { stopped: 0, prevented: 0 };
  return { button: 0, pointerId: 1, clientX: 100, clientY: 50, ...extra,
    stopPropagation() { stats.stopped++; }, preventDefault() { stats.prevented++; }, stats };
}

function syncPeerUpdate(source, destination, origin = 'remote-peer') {
  const update = Y.encodeStateAsUpdateV2(
    source,
    Y.encodeStateVector(destination),
  );
  Y.applyUpdateV2(destination, update, origin);
}

test('Videos fixture flow start 1045:2265 yields the decoded canvas badge name', { skip: missingFixture }, () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const frame = manifest.nodes.find((node) => node.id === '1045:2265');
  assert.equal(frame.name, 'Pause');
  assert.deepEqual(frame.prototypeStartingPoint, {
    name: 'Frame Interaction',
    position: '!',
  });

  const model = prototypeFlowStartingPointBadgeModel(frame, {
    nodeRect: frame,
    pageId: '32:1261',
    inspectorTab: 'prototype',
    effectivelyVisible: true,
    inverseScale: 1 / 0.93,
  });
  assert.equal(model.nodeId, '1045:2265');
  assert.equal(model.name, 'Frame Interaction');
  assert.equal(model.geometry.anchorX, 3040);
  assert.equal(model.geometry.anchorY, 0);
  const projected = nativePresentation([frame], { page: { id: '32:1261' }, inverseScale: 1 / 0.93 }).read().badges[0];
  assert.equal(projected.nodeId, model.nodeId);assert.equal(projected.name, model.name);
  assert.deepEqual(projected.worldBounds, model.geometry.worldBounds);
  assert.match(renderBadge(projected), /data-prototype-flow-starting-point-name="Frame Interaction"/);
});

test('flow badge eligibility is limited to visible current-page Prototype canvas state', () => {
  const node = {
    id: 'flow-frame',
    pageId: 'page',
    parentId: 'page',
    type: 'FRAME',
    prototypeStartingPoint: { name: 'Flow 1' },
  };
  assert.equal(prototypeFlowStartingPointBadgeEligible(node, {
    pageId: 'page',
    inspectorTab: 'prototype',
  }), true);
  assert.equal(prototypeFlowStartingPointBadgeEligible(node, {
    pageId: 'other-page',
    inspectorTab: 'prototype',
  }), false);
  assert.equal(prototypeFlowStartingPointBadgeEligible(node, {
    pageId: 'page',
    inspectorTab: 'design',
  }), false);
  assert.equal(prototypeFlowStartingPointBadgeEligible(node, {
    pageId: 'page',
    inspectorTab: 'prototype',
    prototypePlaybackActive: true,
  }), false);
  assert.equal(prototypeFlowStartingPointBadgeEligible(node, {
    pageId: 'page',
    inspectorTab: 'prototype',
    effectivelyVisible: false,
  }), false);
  assert.equal(prototypeFlowStartingPointBadgeEligible({
    ...node,
    parentId: 'nested-frame',
  }, {
    pageId: 'page',
    inspectorTab: 'prototype',
  }), false);
  assert.equal(prototypeFlowStartingPointBadgeEligible({
    ...node,
    type: 'SYMBOL',
  }, {
    pageId: 'page',
    inspectorTab: 'prototype',
  }), false);
  const projection = nativePresentation([{ ...node, x: 0, y: 0, width: 320, height: 200 }]);
  assert.equal(projection.read().badges.length, 1);
  projection.tab = 'design';assert.deepEqual(projection.read().badges, []);
  projection.tab = 'prototype';projection.state.prototypePlaybackActive = true;
  assert.deepEqual(projection.read().badges, []);
  projection.state.prototypePlaybackActive = false;projection.state.activeLocalObjectId = 'local';
  assert.deepEqual(projection.read().badges, []);
  projection.state.activeLocalObjectId = '';projection.invisible.add(node.id);
  assert.deepEqual(projection.read().badges, []);
  projection.invisible.clear();projection.context.available = false;
  assert.deepEqual(projection.read(), { visible: false, pageId: 'page', badges: [] });
});

test('badge geometry stays screen-sized and anchors its right edge to the frame top-left', () => {
  const geometry = prototypeFlowStartingPointBadgeGeometry({
    x: 1000,
    y: 300,
    width: 1280,
    height: 720,
  }, {
    inverseScale: 2,
  });
  assert.equal(PROTOTYPE_FLOW_STARTING_POINT_BADGE_WIDTH_PX, 176);
  assert.equal(PROTOTYPE_FLOW_STARTING_POINT_BADGE_HEIGHT_PX, 24);
  assert.deepEqual(geometry.worldBounds, {
    x: 648,
    y: 300,
    width: 352,
    height: 48,
  });
  assert.equal(
    geometry.worldBounds.x + geometry.worldBounds.width,
    geometry.anchorX,
  );
  const node = { id: 'flow-frame', type: 'FRAME', pageId: 'page', parentId: 'page', x: 1000, y: 300,
    width: 1280, height: 720, prototypeStartingPoint: { name: 'Flow' } };
  const projection = nativePresentation([node], { inverseScale: 2, bounds: { x: 10, y: 20, w: 2000, h: 1000 } });
  const badge = projection.read().badges[0];
  assert.deepEqual(badge.worldBounds, geometry.worldBounds);assert.equal(badge.left, 990);assert.equal(badge.top, 280);
  assert.equal(badge.inverseScale, 2);assert.ok(Object.isFrozen(badge) && Object.isFrozen(badge.worldBounds));
  const markup = renderBadge(badge);
  assert.match(markup, /data-prototype-flow-starting-point-world-bounds="648,300,352,48"/);
  assert.match(markup, /style="left:990px;top:280px;--prototype-flow-badge-inverse-scale:2"/);
});

test('viewport culling retains a visible badge left of an offscreen frame and drops distant badges', () => {
  const geometry = prototypeFlowStartingPointBadgeGeometry({
    x: 1000,
    y: 300,
    width: 1280,
    height: 720,
  });
  assert.equal(prototypeFlowStartingPointBadgeIntersectsViewport(geometry, {
    x: 850,
    y: 280,
    width: 100,
    height: 100,
  }), true);
  assert.equal(prototypeFlowStartingPointBadgeIntersectsViewport(geometry, {
    x: 1001,
    y: 280,
    width: 100,
    height: 100,
  }), false);
  assert.equal(prototypeFlowStartingPointBadgeIntersectsViewport(geometry, {
    x: 0,
    y: 0,
    width: 100,
    height: 100,
  }), false);
  const node = { id: 'frame', type: 'FRAME', pageId: 'page', parentId: 'page', x: 1000, y: 300,
    width: 1280, height: 720, prototypeStartingPoint: { name: 'Flow' } };
  const projection = nativePresentation([node], { viewport: { x: 850, y: 280, width: 100, height: 100 } });
  assert.equal(projection.read().badges.length, 1);
  projection.viewport = { x: 0, y: 0, width: 100, height: 100 };assert.deepEqual(projection.read().badges, []);
  projection.renameNodeId = node.id;assert.equal(projection.read().badges.length, 1, 'viewport-only culling cannot unmount an exact current rename');
  projection.tab = 'design';assert.deepEqual(projection.read().badges, [], 'active rename does not bypass scope eligibility');
});

test('badge lifecycle follows the persisted starting-point record without separate canvas state', () => {
  const frame = {
    id: 'frame',
    pageId: 'page',
    parentId: 'page',
    type: 'FRAME',
    x: 100,
    y: 50,
    width: 320,
    height: 200,
  };
  const model = (node) => prototypeFlowStartingPointBadgeModel(node, {
    nodeRect: node,
    pageId: 'page',
    inspectorTab: 'prototype',
    fallbackName: 'Flow 1',
  });
  assert.equal(model(frame), null);

  const added = {
    ...frame,
    prototypeStartingPoint: { name: 'Flow 1' },
  };
  assert.equal(model(added).name, 'Flow 1');
  const history = [frame, added];
  assert.equal(model(history[0]), null);
  assert.equal(model(history[1]).name, 'Flow 1');
  const reloaded = JSON.parse(JSON.stringify(added));
  assert.equal(model(reloaded).name, 'Flow 1');

  const removed = { ...reloaded };
  delete removed.prototypeStartingPoint;
  assert.equal(model(removed), null);
  const unnamed = { ...frame, prototypeStartingPoint: { name: '   ', position: '!', privateMetadata: [1, false] } };
  const before = structuredClone(unnamed), projection = nativePresentation([unnamed]);
  const badge = projection.read().badges[0];
  assert.equal(model(unnamed).name, 'Flow 1');assert.equal(badge.name, 'Flow 1');assert.equal(badge.renameName, '');
  assert.match(renderBadge(badge), /data-prototype-flow-starting-point-name="Flow 1"/);
  assert.deepEqual(unnamed, before, 'the fallback label is presentation only');
});

test('flow name mutation preserves decoded starting-point metadata and rejects blank names', () => {
  const frame = {
    id: '1045:2265',
    pageId: '32:1261',
    parentId: '32:1261',
    type: 'FRAME',
    prototypeStartingPoint: {
      name: 'Frame Interaction',
      position: '!',
    },
  };
  const renamed = prototypeFlowStartingPointWithName(frame, '  Playback start  ');
  assert.notEqual(renamed, frame);
  assert.deepEqual(renamed.prototypeStartingPoint, {
    name: 'Playback start',
    position: '!',
  });
  assert.equal(frame.prototypeStartingPoint.name, 'Frame Interaction');
  assert.equal(prototypeFlowStartingPointWithName(renamed, '   '), renamed);
  assert.equal(
    prototypeFlowStartingPointWithName(renamed, 'Playback start'),
    renamed,
  );
});

test('Videos flow name converges through author undo, redo, receiver ingress, and reload', { skip: missingFixture }, () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const baseline = manifest.nodes.find((node) => node.id === '1045:2265');
  const author = new Y.Doc();
  const authorNodes = author.getMap('nodes');
  author.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'fixture-bootstrap');

  const receiver = new Y.Doc();
  syncPeerUpdate(author, receiver, 'remote-bootstrap');
  const receiverNodes = receiver.getMap('nodes');
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  let receiverOutboxWrites = 0;
  receiver.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') receiverOutboxWrites += 1;
  });
  const receivedRecord = () => sharedRecordToPlain(receiverNodes.get(baseline.id));
  const beforeRecord = sharedRecordToPlain(authorNodes.get(baseline.id));
  const renamedRecord = prototypeFlowStartingPointWithName(beforeRecord, 'Playback start');
  const receivedBadge = () => prototypeFlowStartingPointBadgeModel(receivedRecord(), {
    nodeRect: receivedRecord(),
    pageId: '32:1261',
    inspectorTab: 'prototype',
  });

  author.transact(() => {
    const current = sharedRecordToPlain(authorNodes.get(baseline.id));
    writeSharedRecord(
      authorNodes,
      baseline.id,
      prototypeFlowStartingPointWithName(current, 'Playback start'),
      {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      },
    );
  }, 'viewer-node');
  authorUndo.stopCapturing();
  syncPeerUpdate(author, receiver);
  assert.deepEqual(receivedRecord(), renamedRecord, 'receiver ingress preserves the complete authored record');
  assert.equal(receivedRecord().prototypeStartingPoint.name, 'Playback start');
  assert.equal(receivedBadge().name, 'Playback start');
  assert.equal(
    receivedRecord().prototypeStartingPoint.name,
    receivedBadge().name,
    'Flow list and canvas badge read the same receiver record',
  );

  authorUndo.undo();
  syncPeerUpdate(author, receiver);
  assert.deepEqual(receivedRecord(), beforeRecord, 'Undo restores every decoded field');
  assert.equal(receivedRecord().prototypeStartingPoint.name, 'Frame Interaction');
  assert.equal(receivedBadge().name, 'Frame Interaction');

  authorUndo.redo();
  syncPeerUpdate(author, receiver);
  assert.deepEqual(receivedRecord(), renamedRecord, 'Redo preserves every field outside the authored name');
  assert.equal(receivedRecord().prototypeStartingPoint.name, 'Playback start');
  assert.equal(receivedBadge().name, 'Playback start');

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(receiver), 'reload');
  const reloaded = sharedRecordToPlain(reload.getMap('nodes').get(baseline.id));
  assert.deepEqual(reloaded, renamedRecord, 'reload reconstructs the complete converged record');
  assert.equal(reloaded.prototypeStartingPoint.name, 'Playback start');
  assert.equal(reloaded.prototypeStartingPoint.position, '!');
  assert.equal(receiverUndo.undoStack.length, 0);
  assert.equal(receiverOutboxWrites, 0);
});

test('canvas badge derives in the synchronous mutation render and previews only its owning flow', () => {
  const addSource = viewerFunctionSource(viewerSource, 'setPrototypeFlowStartingPoint');
  const removeSource = viewerFunctionSource(viewerSource, 'removePrototypeFlowStartingPoint');
  assert.match(addSource, /updateNodeById\([\s\S]*?persistLocalScene\(\);[\s\S]*?renderInspector\(\);/);
  assert.match(removeSource, /updateNodeById\([\s\S]*?persistLocalScene\(\);[\s\S]*?renderInspector\(\);/);
  assert.match(addSource, /historyLabel:\s*'add prototype flow starting point'/);
  assert.match(removeSource, /historyLabel:\s*'remove prototype flow starting point'/);
  assert.match(
    viewerFunctionSource(viewerSource, 'updateNodeById'),
    /refreshAfterNodeMutation\(/,
  );
  assert.match(
    viewerFunctionSource(viewerSource, 'refreshAfterNodeMutation'),
    /renderCanvas\(false,/,
  );
  assert.match(viewerFunctionSource(viewerSource, 'renderCanvas'), /publishCanvasPrototypeFlows\(\);/);
  assert.match(viewerFunctionSource(viewerSource, 'syncSceneRootTransformStyle'), /publishCanvasPrototypeFlows\(\);/);
  assert.match(
    viewerFunctionSource(viewerSource, 'previewPrototypeCanvasFlowStartingPoint'),
    /prototypeFlowPreviewSession\(window\.location\.href, node\)[\s\S]*?openPrototypeInlinePreview\(session\)/,
  );
  assert.match(
    cssSource,
    /\.prototype-flow-starting-point-badge\s*\{[\s\S]*?max-width:\s*176px;[\s\S]*?height:\s*24px;[\s\S]*?transform:\s*scale\(var\(--prototype-flow-badge-inverse-scale,\s*1\)\);[\s\S]*?transform-origin:\s*right top;/,
  );
  const frame = { id: 'frame', pageId: 'page', parentId: 'page', type: 'FRAME', x: 100, y: 50, width: 320, height: 200,
    prototypeStartingPoint: { name: 'Original', position: '!', privateMetadata: [1, false] } };
  const projection = nativePresentation([frame]), previews = [], errors = [];
  const store = canvasUi.createCanvasPrototypeFlowsStore({ report: error => errors.push(error) });
  const engine = { snapshot: projection.read,
    open() { throw Error('Publication/preview must not capture a rename'); }, isCurrent: () => false, release() {},
    finish() { throw Error('Publication/preview must not dispatch a rename'); },
    select: () => false, preview(id) { previews.push(id);return true; }, pan: () => false, beginDrag: () => false };
  store.getState().connect(engine);
  const carrier = { hidden: false }, camera = { style: {} };let publications = 0;
  const env = { canvasPrototypeFlowsReady: true, prototypeFlowStartingPointDrag: null,
    canvasPrototypeFlowSourceCurrent() { throw Error('There is no active drag'); },
    finishPrototypeCanvasFlowStartingPointDrag() { throw Error('There is no active drag'); },
    currentPage: () => projection.page, sceneDomBounds: () => projection.bounds,
    document: { getElementById: id => ({ 'editor-prototype-flow-carrier': carrier, 'editor-prototype-flow-camera': camera })[id] },
    getCanvasPrototypeFlowContext: () => projection.context,
    canvasChromeInsets: () => ({ left: 3, top: 4 }), state: projection.state, roundMetric,
    window: { FigmigEditorUI: { publishCanvasPrototypeFlows() { publications++;store.getState().publish(); } } } };
  const publish = new Function(...Object.keys(env), `${viewerFunctionSource(viewerSource, 'publishCanvasPrototypeFlows')};return publishCanvasPrototypeFlows;`)(...Object.values(env));
  try {
    publish();assert.equal(publications, 1);
    assert.deepEqual(camera.style, { width: '2000px', height: '1000px', transform: 'translate(14px, 26px) scale(1)' });
    assert.equal(carrier.hidden, false);
    let markup = renderCanvasFlows(store);
    assert.match(markup, /data-editor-prototype-flows="react"/);
    assert.match(markup, /data-prototype-flow-starting-point-name-label="frame"/);
    assert.match(markup, /data-prototype-flow-starting-point-name="Original"/);
    const renamed = prototypeFlowStartingPointWithName(frame, 'Renamed');projection.nodes = [renamed];
    publish();assert.equal(publications, 2);
    markup = renderCanvasFlows(store);assert.match(markup, /data-prototype-flow-starting-point-name="Renamed"/);
    assert.doesNotMatch(markup, /data-prototype-flow-starting-point-name="Original"/);
    const actualBadge = canvasUi.CanvasPrototypeFlowBadge(badgeProps(store.getState().snapshot.badges[0], {
      onPreview: id => store.getState().preview(id),
    }));
    const previewButton = actualBadge.props.children.props.children[1], event = pointerEvent();
    previewButton.props.onClick(event);assert.deepEqual(previews, ['frame']);
    assert.deepEqual(event.stats, { stopped: 1, prevented: 1 });
    projection.nodes = [];publish();assert.equal(renderCanvasFlows(store), '');
    assert.deepEqual(frame.prototypeStartingPoint, { name: 'Original', position: '!', privateMetadata: [1, false] });
    assert.deepEqual(errors, []);
  } finally { store.getState().disconnect(); }
});

test('canvas flow name rename uses the retained node authoring lifecycle', () => {
  const renameSource = viewerFunctionSource(viewerSource, 'renamePrototypeFlowStartingPoint');
  assert.match(renameSource, /prototypeFlowStartingPointWithName\(draft, nextName\)/);
  assert.match(renameSource, /historyLabel:\s*'rename prototype flow starting point'/);
  assert.match(renameSource, /persistLocalScene\(\);/);
  assert.match(renameSource, /renderInspector\(\);/);
  const frame = { id: 'frame', type: 'FRAME', pageId: 'page', parentId: 'page', x: 100, y: 50, width: 320, height: 200,
    prototypeStartingPoint: { name: 'Flow 1', position: '!' } };
  const before = structuredClone(frame), badge = nativePresentation([frame]).read().badges[0];
  const calls = [], props = badgeProps(badge, {
    onBegin(id) { calls.push(['begin', id]);return true; },
    onSelect(id) { calls.push(['select', id]);return true; },
    onBeginDrag(id, pointer) { calls.push(['drag', id, pointer]);return true; },
  });
  const actual = canvasUi.CanvasPrototypeFlowBadge(props), label = actual.props.children.props.children[0];
  assert.equal(label.props['data-prototype-flow-starting-point-name-label'], frame.id);
  assert.equal(label.props.title, 'Flow 1');
  const down = pointerEvent();label.props.onPointerDown(down);
  assert.deepEqual(down.stats, { stopped: 1, prevented: 1 });
  assert.deepEqual(calls, [['drag', 'frame', { button: 0, pointerId: 1, clientX: 100, clientY: 50,
    buttons: undefined, altKey: undefined, ctrlKey: undefined, metaKey: undefined, shiftKey: undefined }]]);
  const click = pointerEvent({ detail: 2 });label.props.onClick(click);
  assert.deepEqual(calls.at(-1), ['select', 'frame']);
  assert.equal(calls.filter(call => call[0] === 'begin').length, 0, 'the second click does not duplicate dblclick opening');
  const double = pointerEvent();label.props.onDoubleClick(double);
  assert.deepEqual(double.stats, { stopped: 1, prevented: 1 });assert.deepEqual(calls.at(-1), ['begin', 'frame']);
  assert.equal(calls.filter(call => call[0] === 'begin').length, 1);
  const rename = { receipt: 'local-ui-receipt', nodeId: frame.id, draft: 'Private draft' };
  const editing = canvasUi.CanvasPrototypeFlowBadge({ ...props, rename });
  const input = editing.props.children.props.children[0];
  assert.equal(input.key, rename.receipt);assert.equal(input.props.receipt, rename.receipt);
  assert.equal(input.props.nodeId, frame.id);assert.equal(input.props.value, 'Private draft');
  const markup = renderBadge(badge, { rename });
  assert.match(markup, /data-prototype-flow-starting-point-name-input="frame"/);
  assert.match(markup, /aria-label="Flow name"/);assert.match(markup, /value="Private draft"/);
  assert.match(markup, /autocomplete="off"/i);assert.match(markup, /spellcheck="false"/i);
  assert.doesNotMatch(markup, /data-prototype-flow-starting-point-name-label=/);
  assert.match(markup, /data-prototype-flow-starting-point-preview="frame"/);
  assert.match(markup, /aria-label="Preview Flow 1 flow"/);
  assert.deepEqual(frame, before, 'Atomic presentation and event routing do not author a record');
});

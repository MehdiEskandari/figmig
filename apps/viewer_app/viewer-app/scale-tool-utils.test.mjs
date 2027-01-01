import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { parseInspectorScaleField } from './inspector-scale-field-policy.js';

import {
  scaleAnchorForIndex,
  scaleAnchorIndexForHandle,
  scaleDocumentBranchSnapshots,
  scaleLocalObjectRecord,
  scaleRectFromFactor,
} from './scale-tool-utils.js';
import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));

test('scale anchors match the opposite dragged handle', () => {
  assert.equal(scaleAnchorIndexForHandle('se'), 0);
  assert.equal(scaleAnchorIndexForHandle('nw'), 8);
  assert.equal(scaleAnchorIndexForHandle('e'), 3);
  assert.deepEqual(scaleAnchorForIndex(4), { id: 4, label: 'Align center', x: 0.5, y: 0.5 });
});

test('scaleRectFromFactor preserves the selected anchor', () => {
  assert.deepEqual(scaleRectFromFactor({ x: 10, y: 20, width: 100, height: 50 }, 2, 0), {
    x: 10,
    y: 20,
    width: 200,
    height: 100,
  });
  assert.deepEqual(scaleRectFromFactor({ x: 10, y: 20, width: 100, height: 50 }, 2, 4), {
    x: -40,
    y: -5,
    width: 200,
    height: 100,
  });
});

test('document branch scaling updates descendants and visual metrics', () => {
  const root = { id: 'root', x: 10, y: 20, width: 100, height: 50, strokeWeight: 2 };
  const child = {
    id: 'child',
    x: 35,
    y: 30,
    width: 20,
    height: 10,
    fontSize: 12,
    lineHeight: { unit: 'PIXELS', value: 16 },
    cornerRadii: { topLeft: 2, topRight: 3, bottomRight: 4, bottomLeft: 5 },
    layoutMode: 'HORIZONTAL',
    itemSpacing: 8,
    counterAxisSpacing: 6,
    paddingTop: 4,
    paddingRight: 5,
    paddingBottom: 6,
    paddingLeft: 7,
    layoutGrids: [{ pattern: 'COLUMNS', sectionSize: 20, gutterSize: 8, offset: 4, count: 4 }],
    effects: [{ type: 'DROP_SHADOW', radius: 4, spread: 1, offset: { x: 2, y: 3 } }],
  };
  const entries = scaleDocumentBranchSnapshots(
    new Map([['root', root], ['child', child]]),
    root,
    { ...root, width: 200, height: 100 },
    { anchorIndex: 0 },
  );
  const scaledRoot = entries.find((entry) => entry.nodeId === 'root').node;
  const scaledChild = entries.find((entry) => entry.nodeId === 'child').node;
  assert.deepEqual(
    { x: scaledRoot.x, y: scaledRoot.y, width: scaledRoot.width, height: scaledRoot.height, strokeWeight: scaledRoot.strokeWeight },
    { x: 10, y: 20, width: 200, height: 100, strokeWeight: 4 },
  );
  assert.deepEqual(
    { x: scaledChild.x, y: scaledChild.y, width: scaledChild.width, height: scaledChild.height },
    { x: 60, y: 40, width: 40, height: 20 },
  );
  assert.equal(scaledChild.fontSize, 24);
  assert.equal(scaledChild.lineHeight.value, 32);
  assert.equal(scaledChild.cornerRadii.bottomRight, 8);
  assert.equal(scaledChild.itemSpacing, 16);
  assert.equal(scaledChild.counterAxisSpacing, 12);
  assert.deepEqual(
    [scaledChild.paddingTop, scaledChild.paddingRight, scaledChild.paddingBottom, scaledChild.paddingLeft],
    [8, 10, 12, 14],
  );
  assert.deepEqual(scaledChild.layoutGrids[0], {
    pattern: 'COLUMNS',
    sectionSize: 40,
    gutterSize: 16,
    offset: 8,
    count: 4,
  });
  assert.deepEqual(scaledChild.effects[0].offset, { x: 4, y: 6 });
});

test('document multi-selection scaling uses the union rect as a pseudo root', () => {
  const pseudoRoot = { id: 'scale-selection:a|b', x: 0, y: 0, width: 30, height: 10 };
  const entries = scaleDocumentBranchSnapshots(
    new Map([
      ['a', { id: 'a', x: 0, y: 0, width: 10, height: 10 }],
      ['b', { id: 'b', x: 20, y: 0, width: 10, height: 10 }],
    ]),
    pseudoRoot,
    { ...pseudoRoot, x: -15, y: -5, width: 60, height: 20 },
    { anchorIndex: 4 },
  );
  assert.deepEqual(entries.map((entry) => ({
    id: entry.nodeId,
    x: entry.node.x,
    y: entry.node.y,
    width: entry.node.width,
    height: entry.node.height,
  })), [
    { id: 'a', x: -15, y: -5, width: 20, height: 20 },
    { id: 'b', x: 25, y: -5, width: 20, height: 20 },
  ]);
});

test('local vector scaling transforms curve controls, variable widths, and stroke width', () => {
  const scaled = scaleLocalObjectRecord({
    id: 'path',
    kind: 'pen',
    strokeWeight: 2,
    points: [
      { x: 10, y: 10, controlOut: { x: 15, y: 5 } },
      { x: 30, y: 20, controlIn: { x: 25, y: 25 } },
    ],
    vectorWidthControls: [{ segmentIndex: 0, t: 0.5, width: 6, side: -1 }],
  }, 2, { x: 10, y: 10 });
  assert.equal(scaled.strokeWeight, 4);
  assert.deepEqual(scaled.points, [
    { x: 10, y: 10, controlIn: undefined, controlOut: { x: 20, y: 0 } },
    { x: 50, y: 30, controlIn: { x: 40, y: 40 }, controlOut: undefined },
  ]);
  assert.deepEqual(scaled.vectorWidthControls, [{ segmentIndex: 0, t: 0.5, width: 12, side: -1 }]);
});

test('local line and text-path coordinates scale with their owning geometry', () => {
  const scaled = scaleLocalObjectRecord({
    id: 'line-text-path',
    x: 20,
    y: 30,
    width: 100,
    height: 40,
    localLineStartX: 5,
    localLineStartY: 10,
    localLineEndX: 95,
    localLineEndY: 30,
    textPathLocalStartX: 5,
    textPathLocalStartY: 10,
    textPathLocalEndX: 95,
    textPathLocalEndY: 30,
    textPathStartOffset: 12,
  }, 0.5, { x: 20, y: 30 });
  assert.deepEqual({
    localLineStartX: scaled.localLineStartX,
    localLineStartY: scaled.localLineStartY,
    localLineEndX: scaled.localLineEndX,
    localLineEndY: scaled.localLineEndY,
    textPathLocalStartX: scaled.textPathLocalStartX,
    textPathLocalStartY: scaled.textPathLocalStartY,
    textPathLocalEndX: scaled.textPathLocalEndX,
    textPathLocalEndY: scaled.textPathLocalEndY,
    textPathStartOffset: scaled.textPathStartOffset,
  }, {
    localLineStartX: 2.5,
    localLineStartY: 5,
    localLineEndX: 47.5,
    localLineEndY: 15,
    textPathLocalStartX: 2.5,
    textPathLocalStartY: 5,
    textPathLocalEndX: 47.5,
    textPathLocalEndY: 15,
    textPathStartOffset: 6,
  });
});

test('Scale Inspector sends guarded commands to the native session without replaying DOM events', () => {
  const factory = viewerFunctionSource(viewerSource, 'createNativeInspectorScale');
  assert.match(factory, /createInspectorScaleReactAdapter/);
  assert.match(factory, /applyScaleToolFactor\(factor, \{ historyLabel: 'scale node', isCurrent \}\)/);
  assert.doesNotMatch(factory, /dispatchEvent|input\.value\s*=/);
  assert.match(viewerSource, /getScaleToolAuditSnapshot/);
});

test('multi-selection Scale returns to Move through the installed native command adapter', () => {
  const factory = viewerFunctionSource(viewerSource, 'createNativeInspectorScale');
  assert.match(factory, /accepted && session\.rootIds\?\.length > 1[\s\S]*?setActiveToolbarGroupItem\('move', 'move'/);
});

test('Scale rejects malformed factors before native commands while preserving nonpositive exit and minimum dimensions', () => {
  const factory = viewerFunctionSource(viewerSource, 'createNativeInspectorScale');
  assert.match(factory, /field === 'factor' && value <= 0[\s\S]*?setActiveToolbarGroupItem\('move', 'move'/);
  assert.match(factory, /field === 'factor' \? value : Math\.max\(value, 1\)/);
  for (const text of ['1e', '12junk', 'Infinity']) assert.equal(parseInspectorScaleField('factor', text), null);
  assert.equal(parseInspectorScaleField('factor', '0x'), 0);
  assert.equal(parseInspectorScaleField('width', '-3px'), -3);
});

test('Scale validation distinguishes factors from dimensions like Figma', () => {
  assert.match(
    viewerSource,
    /field === 'factor' && \(!Number\.isFinite\(parsed\) \|\| parsed <= 0\)[\s\S]*?setActiveToolbarGroupItem\('move', 'move'/,
  );
  assert.match(
    viewerSource,
    /field === 'width' \|\| field === 'height'[\s\S]*?Math\.max\(parsed, 1\)/,
  );
});

test('Scale commits and handle releases use incremental reversible document history', () => {
  assert.match(viewerSource, /kind: 'document-node-changes'/);
  assert.match(
    viewerSource,
    /commitScaleDocumentEntriesFast[\s\S]*?pushDocumentNodeChangesHistorySnapshot/,
  );
  assert.match(
    viewerSource,
    /resizeState\.scaleMode[\s\S]*?pushDocumentNodeChangesHistorySnapshot/,
  );
  assert.match(
    viewerSource,
    /snapshot\.kind === 'document-node-changes'[\s\S]*?restoreDocumentNodeChangesHistorySnapshot/,
  );
});

test('local Scale commits and handles stay in the local-object history domain', () => {
  assert.match(
    viewerSource,
    /pushLocalObjectsHistorySnapshot\(options\.historyLabel \|\| 'scale local object'\)/,
  );
  assert.match(
    viewerSource,
    /if \(scaleMode\) \{\s*pushLocalObjectsHistorySnapshot\('scale local object'\)/,
  );
  const localResizeStart = viewerSource.slice(
    viewerSource.indexOf('function startLocalResize(objectId, handle, event)'),
    viewerSource.indexOf('function startLocalRadiusDrag(objectId, corner, event)'),
  );
  assert.match(localResizeStart, /el\.viewport\.setPointerCapture\(event\.pointerId\)/);
  assert.match(localResizeStart, /syncScaleToolInspectorDom\(\)/);
  assert.match(localResizeStart, /syncLocalSelectionDom\(\)/);
  assert.doesNotMatch(localResizeStart, /renderCanvas\(/);
  assert.match(
    viewerSource,
    /const requestedScaleRect = scaleMode && snapshotRect[\s\S]*?resizeRectWithModifiers\(snapshotRect,[\s\S]*?const resizedRect = requestedScaleRect \|\| worldRectForItem\(resized\)/,
  );
  assert.match(
    viewerSource,
    /const earlyLocalHandleEl = event\.target\.closest\('\[data-local-handle\]'\)[\s\S]*?startLocalResize\([\s\S]*?if \(!state\.vectorEditNodeId\) \{\s*const resizeHandle = selectionHandleAtClientPoint/,
  );
  assert.match(
    viewerSource,
    /const showMoveSelectionBox = isSelected && state\.activeTool === 'move' && \([\s\S]*?state\.activeMoveTool === 'move' \|\| state\.activeMoveTool === 'scale'[\s\S]*?\) && !editsCompletedPath/,
  );
  assert.match(viewerSource, /roundMetric: roundScaleMetric/);
  assert.match(
    viewerSource,
    /const publication = syncLocalObjectBranchRecordsFast\([\s\S]*?source: presentationOptions\.source[\s\S]*?interactionId: presentationOptions\.interactionId[\s\S]*?phase: presentationOptions\.phase[\s\S]*?const didPatchScaleObjects = publication\.surfaceResults\.canvas === true[\s\S]*?if \(didPatchScaleObjects\)[\s\S]*?scaleToolAudit\.lastRenderMs = 0[\s\S]*?else \{[\s\S]*?renderCanvas\(/,
  );
  assert.match(
    viewerSource,
    /function restoreLocalObjectsHistorySnapshot[\s\S]*?state\.scaleToolSession = null;\s*restoredScaleSession = ensureScaleToolSession\(\)[\s\S]*?syncLocalObjectsDom\(\[restoredScaleSession\.sourceId\]\)[\s\S]*?syncScaleToolInspectorDom\(\)[\s\S]*?syncLocalSelectionDom\(\)/,
  );
});

test('multi-selection Scale handles use the union resize path', () => {
  assert.match(viewerSource, /const multiScale = !!\(scaleMode && scaleSession\?\.rootIds\?\.length > 1\)/);
  assert.match(viewerSource, /selectedDocumentIds\.length > 1 && !multiScale/);
  assert.match(viewerSource, /multiScale \? scaleToolCurrentRect\(scaleSession\) : selectedNodeResizeRect\(node\)/);
});

test('decoded Videos Scale handles publish one stable lifecycle through the shared atomic sink', () => {
  const fixtureNode = videosManifest.nodes.find((node) => node.id === '557:1758');
  assert.deepEqual({
    id: fixtureNode?.id,
    name: fixtureNode?.name,
    type: fixtureNode?.type,
    pageId: fixtureNode?.pageId,
    width: fixtureNode?.width,
    height: fixtureNode?.height,
  }, {
    id: '557:1758',
    name: 'Copy',
    type: 'FRAME',
    pageId: '32:1260',
    width: 513,
    height: 384,
  });

  const startNodeResize = viewerSource.slice(
    viewerSource.indexOf('function startNodeResize(handle, event)'),
    viewerSource.indexOf('function cancelNodeResize(event = null)'),
  );
  const cancelNodeResize = viewerSource.slice(
    viewerSource.indexOf('function cancelNodeResize(event = null)'),
    viewerSource.indexOf('function updateNodeResize(event)'),
  );
  const updateNodeResize = viewerSource.slice(
    viewerSource.indexOf('function updateNodeResize(event)'),
    viewerSource.indexOf('function finishNodeResize(event)'),
  );
  const finishNodeResize = viewerSource.slice(
    viewerSource.indexOf('function finishNodeResize(event)'),
    viewerSource.indexOf('function rotatedNodeRecord(node, rotation)'),
  );
  assert.match(startNodeResize, /nextImmediatePointerInteractionId\(\s*'document-native-resize'/);
  assert.match(startNodeResize, /publishScaleToolSessionPhase\(scaleSession, scaleBranchSnapshots,[\s\S]*?source: 'canvas-document-scale'[\s\S]*?phase: 'start'/);
  assert.match(updateNodeResize, /syncNodeBranchRecordsFast\([\s\S]*?source: 'canvas-document-scale'[\s\S]*?interactionId: state\.nodeResize\.interactionId[\s\S]*?phase: 'update'/);
  assert.match(cancelNodeResize, /syncNodeBranchRecordsFast\([\s\S]*?source: 'canvas-document-scale'[\s\S]*?interactionId: resizeState\.interactionId[\s\S]*?phase: 'cancel'/);
  assert.match(finishNodeResize, /publishScaleToolSessionPhase\(state\.scaleToolSession, resizeState\.scaleBranchSnapshots,[\s\S]*?source: 'canvas-document-scale'[\s\S]*?interactionId: resizeState\.interactionId[\s\S]*?phase: 'commit'/);
  assert.match(finishNodeResize, /pushDocumentNodeChangesHistorySnapshot\(\s*'scale node'/);
  assert.match(finishNodeResize, /finalizeInteractiveDerivedCaches\(\);[\s\S]*?persistLocalScene\(\)/);

  const scaled = scaleDocumentBranchSnapshots(
    new Map([[fixtureNode.id, fixtureNode]]),
    fixtureNode,
    { ...fixtureNode, width: 641.25, height: 480 },
    { anchorIndex: 0 },
  )[0].node;
  assert.deepEqual([scaled.width, scaled.height], [641.25, 480]);

  const presenter = createImmediateLocalPresentation();
  const phasesBySurface = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presenter.subscribe(surface, (snapshot) => {
      phasesBySurface.get(surface).push({
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        revision: snapshot.revision,
        width: snapshot.record.width,
      });
      return true;
    });
  });
  const interactionId = 'document-scale:557:1758:pointer-19';
  [
    { phase: 'start', record: fixtureNode, previousRecord: fixtureNode },
    { phase: 'update', record: scaled, previousRecord: fixtureNode },
    { phase: 'commit', record: scaled, previousRecord: fixtureNode },
  ].forEach((entry) => presenter.publish({
    owner: 'document',
    interactionId,
    source: 'canvas-document-scale',
    ...entry,
  }));
  const expectedLifecycle = [
    { interactionId, phase: 'start', revision: 1, width: 513 },
    { interactionId, phase: 'update', revision: 2, width: 641.25 },
    { interactionId, phase: 'commit', revision: 3, width: 641.25 },
  ];
  phasesBySurface.forEach((events) => assert.deepEqual(events, expectedLifecycle));

  const persisted = JSON.parse(JSON.stringify(scaled));
  assert.deepEqual({ width: fixtureNode.width, height: fixtureNode.height }, { width: 513, height: 384 });
  assert.deepEqual({ width: persisted.width, height: persisted.height }, { width: 641.25, height: 480 });
});

test('Scale cancellation is terminal and local Scale uses the same lifecycle sink', () => {
  const fixtureNode = videosManifest.nodes.find((node) => node.id === '557:1758');
  const scaled = { ...fixtureNode, width: 1026, height: 768 };
  const interactionId = 'document-scale:557:1758:pointer-20';
  const presenter = createImmediateLocalPresentation();
  const phases = [];
  presenter.subscribe('canvas', (snapshot) => {
    phases.push(snapshot.phase);
    return true;
  });
  [
    { phase: 'start', record: fixtureNode, previousRecord: fixtureNode },
    { phase: 'update', record: scaled, previousRecord: fixtureNode },
    { phase: 'cancel', record: fixtureNode, previousRecord: scaled },
    { phase: 'update', record: scaled, previousRecord: fixtureNode },
  ].forEach((entry) => presenter.publish({
    owner: 'document',
    interactionId,
    ...entry,
  }));
  assert.deepEqual(phases, ['start', 'update', 'cancel']);
  assert.equal(presenter.getInstrumentation().suppressedCount, 1);

  const startLocalResize = viewerSource.slice(
    viewerSource.indexOf('function startLocalResize(objectId, handle, event)'),
    viewerSource.indexOf('function startLocalRadiusDrag(objectId, corner, event)'),
  );
  const cancelLocalResize = viewerSource.slice(
    viewerSource.indexOf('function cancelLocalResize(event = null)'),
    viewerSource.indexOf('function updateLocalResize(event)'),
  );
  const updateLocalResize = viewerSource.slice(
    viewerSource.indexOf('function updateLocalResize(event)'),
    viewerSource.indexOf('function finishLocalResize(event)'),
  );
  const finishLocalResize = viewerSource.slice(
    viewerSource.indexOf('function finishLocalResize(event)'),
    viewerSource.indexOf("function pixelSnappedDraftPoint(point, tool, frameTool = '')"),
  );
  assert.match(startLocalResize, /nextImmediatePointerInteractionId\(\s*'local-resize'/);
  assert.match(startLocalResize, /source: 'canvas-local-resize'[\s\S]*?phase: 'start'/);
  assert.match(updateLocalResize, /source: 'canvas-local-resize'[\s\S]*?phase: 'update'/);
  assert.match(cancelLocalResize, /source: 'canvas-local-resize'[\s\S]*?phase: 'cancel'/);
  assert.match(finishLocalResize, /source: 'canvas-local-resize'[\s\S]*?phase: 'commit'/);
  assert.match(finishLocalResize, /persistLocalScene\(\)/);
});

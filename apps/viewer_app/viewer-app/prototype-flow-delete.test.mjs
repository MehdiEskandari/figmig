import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as Y from 'yjs';

import {
  prototypeFlowRemovalUrl,
  prototypeFlowStartingPointDragOutcome,
  prototypeNodeWithoutFlowStartingPoint,
} from './prototype-flow-delete.js';
import { prototypeFlowDeepLink } from './prototype-flow-list.js';
import { prototypeFlowStartingPointBadgeModel } from './prototype-canvas-chrome.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, prototypeTestUi, renderPrototypeComponent } from './prototype-react-render-test-support.mjs';
import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const manifest = JSON.parse(fs.readFileSync(new URL(
  '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  import.meta.url,
)));
const fixtureNode = manifest.nodes.find((node) => node.id === '1045:2265');

function syncPeerUpdate(source, destination, origin = 'remote-peer') {
  const update = Y.encodeStateAsUpdateV2(source, Y.encodeStateVector(destination));
  Y.applyUpdateV2(destination, update, origin);
}

function elements(root) {
  const pending = [root], result = [];
  while (pending.length) {
    const element = pending.pop();
    if (Array.isArray(element)) { pending.push(...element);continue; }
    if (!element || typeof element !== 'object' || !element.props) continue;
    result.push(element);pending.push(element.props.children);
  }
  return result;
}

test('FLOW-007 removes only the Videos starting-point record', () => {
  const enriched = {
    ...fixtureNode,
    prototypeStartingPoint: {
      ...fixtureNode.prototypeStartingPoint,
      description: 'Pause before continuing.',
      descriptionHtml: '<p><strong>Pause</strong> before continuing.</p>',
    },
  };
  const deleted = prototypeNodeWithoutFlowStartingPoint(enriched);
  assert.equal(deleted.prototypeStartingPoint, undefined);
  assert.equal(deleted.id, enriched.id);
  assert.equal(deleted.name, enriched.name);
  assert.deepEqual(deleted.interactions, enriched.interactions);
  assert.equal(prototypeFlowDeepLink('http://127.0.0.1:8123/design/', deleted), '');
  assert.equal(prototypeFlowStartingPointBadgeModel(deleted, {
    nodeRect: deleted,
    pageId: deleted.pageId,
    inspectorTab: 'prototype',
    effectivelyVisible: true,
  }), null);
});

test('matching flow identity is removed from the URL while selection and mode survive', () => {
  const removed = prototypeFlowRemovalUrl(
    'http://127.0.0.1:8123/design/?doc=fixture#page=32-1261&selection=1045-2265&mode=prototype&flow=1045-2265',
    '1045:2265',
  );
  const params = new URL(removed).hash.slice(1);
  assert.match(params, /page=32-1261/);
  assert.match(params, /selection=1045-2265/);
  assert.match(params, /mode=prototype/);
  assert.doesNotMatch(params, /flow=/);
  assert.match(
    prototypeFlowRemovalUrl(
      'http://127.0.0.1:8123/design/#flow=524-1753',
      '1045:2265',
    ),
    /flow=524-1753/,
  );
});

test('drag-off deletes only after a real drag onto empty canvas outside the owner', () => {
  const ownerRect = { x: 100, y: 100, width: 300, height: 200 };
  assert.equal(prototypeFlowStartingPointDragOutcome({
    didDrag: true,
    insideViewport: true,
    ownerRect,
    worldPoint: { x: 50, y: 50 },
  }), 'delete');
  for (const input of [
    { didDrag: false, insideViewport: true, worldPoint: { x: 50, y: 50 } },
    { didDrag: true, insideViewport: false, worldPoint: { x: 50, y: 50 } },
    { didDrag: true, insideViewport: true, worldPoint: { x: 150, y: 150 } },
    { didDrag: true, insideViewport: true, worldPoint: { x: 50, y: 50 }, hitNodeId: 'other-frame' },
  ]) {
    assert.equal(prototypeFlowStartingPointDragOutcome({ ownerRect, ...input }), 'cancel');
  }
});

test('delete converges through realtime, Undo, Redo, and reload with exact restoration', () => {
  const baseline = {
    ...fixtureNode,
    prototypeStartingPoint: {
      ...fixtureNode.prototypeStartingPoint,
      description: 'Pause before continuing.',
      descriptionHtml: '<p><strong>Pause</strong> before continuing.</p>',
    },
  };
  const author = new Y.Doc();
  const receiver = new Y.Doc();
  const authorNodes = author.getMap('nodes');
  author.transact(() => {
    writeSharedRecord(authorNodes, baseline.id, baseline, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'fixture-bootstrap');
  syncPeerUpdate(author, receiver);
  const undo = new Y.UndoManager(authorNodes, {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  author.transact(() => {
    writeSharedRecord(
      authorNodes,
      baseline.id,
      prototypeNodeWithoutFlowStartingPoint(baseline),
      {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
      },
    );
  }, 'viewer-node');
  undo.stopCapturing();
  syncPeerUpdate(author, receiver);
  assert.equal(
    sharedRecordToPlain(receiver.getMap('nodes').get(baseline.id)).prototypeStartingPoint,
    undefined,
  );

  undo.undo();
  syncPeerUpdate(author, receiver);
  assert.deepEqual(
    sharedRecordToPlain(receiver.getMap('nodes').get(baseline.id)).prototypeStartingPoint,
    baseline.prototypeStartingPoint,
  );

  undo.redo();
  syncPeerUpdate(author, receiver);
  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(receiver), 'reload');
  const reloaded = sharedRecordToPlain(reload.getMap('nodes').get(baseline.id));
  assert.equal(reloaded.prototypeStartingPoint, undefined);
  assert.deepEqual(reloaded.interactions, baseline.interactions);
});

test('Atomic Inspector removal and native canvas drag-off reuse the guarded history mutation', () => {
  const page = manifest.pages.find(entry => entry.id === fixtureNode.pageId);
  const snapshot = projectPrototypeFixture({ page, node: fixtureNode, nodes: [fixtureNode] });
  const commands = [];
  const props = {
    start: snapshot.startingPoint, editable: snapshot.editable, titleEditing: false, titleDraft: '',
    descriptionEditing: false, menu: null, menuRef: null, open() {}, choose() {}, keydown() {},
    command: command => commands.push(command), beginTitle() {}, updateTitle() {}, finishTitle() {}, beginDescription() {},
  };
  const remove = elements(prototypeTestUi.InspectorPrototypeStartingPoint(props))
    .find(element => element.props['data-prototype-flow-starting-point-remove'] !== undefined);
  assert.ok(remove, 'the actual Atomic starting-point owner exposes removal');
  assert.equal(remove.props['aria-label'], 'Remove flow starting point');
  assert.equal(remove.props.disabled, false);
  remove.props.onClick();
  assert.deepEqual(commands, [{ kind: 'flow-remove' }]);
  const readonlyMarkup = renderPrototypeComponent('InspectorPrototypeStartingPoint', { ...props, editable: false });
  const readonlyRemove = readonlyMarkup.match(/<button\b[^>]*data-prototype-flow-starting-point-remove=""[^>]*>/)?.[0];
  assert.ok(readonlyRemove);
  assert.match(readonlyRemove, /aria-label="Remove flow starting point"/);
  assert.match(readonlyRemove, /disabled=""/);

  const native = viewerFunctionSource(viewerSource, 'createNativeInspectorPrototype');
  assert.match(native, /case 'flow-remove': return canonical && removePrototypeFlowStartingPoint\(node\.id, metadata\)/);
  const removeOwner = viewerFunctionSource(viewerSource, 'removePrototypeFlowStartingPoint');
  assert.match(removeOwner, /mutationMetadata && !mutationMetadata\.isCurrent\(\)/);
  assert.match(removeOwner, /!prototypeNodeCanOwnFlowStartingPoint\(node\)[\s\S]*?nodeEffectivelyLocked\(node\)/);
  assert.match(removeOwner, /updateNodeById\(node\.id, prototypeNodeWithoutFlowStartingPoint,/);
  assert.match(removeOwner, /prototypeInspectorMutationOptions\(mutationMetadata\)/);
  assert.match(removeOwner, /historyLabel: 'remove prototype flow starting point'/);
  assert.match(removeOwner, /prototypeFlowRemovalUrl\(window\.location\.href, node\.id\)/);
  assert.match(removeOwner, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(removeOwner, /persistLocalScene\(\);\s*renderInspector\(\)/);
  assert.match(viewerFunctionSource(viewerSource, 'beginPrototypeCanvasFlowStartingPointDrag'), /nodeEffectivelyLocked\(node\)/);
  assert.match(viewerFunctionSource(viewerSource, 'updatePrototypeCanvasFlowStartingPointDrag'), /Math\.hypot\(dx, dy\) >= 4/);
  const finish = viewerFunctionSource(viewerSource, 'finishPrototypeCanvasFlowStartingPointDrag');
  assert.match(finish, /if \(options\.cancel === true \|\| localHistory\.applying \|\| localHistory\.suppressRecordDepth > 0\s*\|\| !canvasPrototypeFlowSourceCurrent\(drag\.source\)\)[\s\S]*?return true/);
  assert.match(finish, /outcome === 'delete'[\s\S]*?removePrototypeFlowStartingPoint\(drag\.nodeId\)/);
  assert.match(viewerSource, /finishPrototypeCanvasFlowStartingPointDrag\(event, \{ cancel: true \}\)/);
});

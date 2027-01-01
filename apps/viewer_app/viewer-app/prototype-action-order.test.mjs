import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';

import { prototypeReorderedActions } from './prototype-action-order.js';
import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const fixture = JSON.parse(await readFile(new URL(
  './prototype-variable-actions-community.fixture.json',
  import.meta.url,
), 'utf8'));

test('Community stacked actions reorder without changing either complete action record', () => {
  const node = fixture.nodes.find(({ id }) => id === fixture.sourceRuntimeRoute.baselineVariantId);
  const actions = node.prototypeInteractions[0].actions;
  const reordered = prototypeReorderedActions(actions, 0, 1);

  assert.equal(reordered[0], actions[1]);
  assert.equal(reordered[1], actions[0]);
  assert.equal(reordered[1].conditionalBlocks[0].actions[0].variableId, '85:1483');
  assert.equal(reordered[0].variableId, '85:1517');
  assert.deepEqual(JSON.parse(JSON.stringify(reordered)), reordered);
  assert.deepEqual(prototypeReorderedActions(reordered, 1, 0), actions);
});

test('arbitrary action moves preserve order and fail closed for invalid destinations', () => {
  const actions = [{ id: 'first' }, null, { id: 'third' }, { connectionType: 'UNKNOWN' }];

  assert.deepEqual(
    prototypeReorderedActions(actions, 0, 3),
    [null, { id: 'third' }, { connectionType: 'UNKNOWN' }, { id: 'first' }],
  );
  assert.deepEqual(
    prototypeReorderedActions(actions, 3, 1),
    [{ id: 'first' }, { connectionType: 'UNKNOWN' }, null, { id: 'third' }],
  );
  assert.equal(prototypeReorderedActions(actions, 1, 1), null);
  assert.equal(prototypeReorderedActions(actions, -1, 1), null);
  assert.equal(prototypeReorderedActions(actions, 0, actions.length), null);
  assert.equal(prototypeReorderedActions({}, 0, 1), null);
});

test('exact stacked records converge through cancel, undo, redo, reload, and peer ingress', () => {
  const baselineNode = fixture.nodes.find(
    ({ id }) => id === fixture.sourceRuntimeRoute.baselineVariantId,
  );
  const baselineActions = baselineNode.prototypeInteractions[0].actions;
  const committedActions = prototypeReorderedActions(baselineActions, 0, 1);
  const withActions = (actions) => ({
    ...structuredClone(baselineNode),
    prototypeInteractions: [{
      ...structuredClone(baselineNode.prototypeInteractions[0]),
      actions: structuredClone(actions),
    }],
  });
  const cancelled = withActions(baselineActions);
  const committedNode = withActions(committedActions);
  const authorDoc = new Y.Doc();
  const authorNodes = authorDoc.getMap('nodes');
  const sharedOptions = {
    createMap: () => new Y.Map(),
    createText: () => new Y.Text(),
  };
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baselineNode.id, baselineNode, sharedOptions);
  }, 'viewer-node-baseline');
  const undoManager = new Y.UndoManager(authorNodes, {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  authorDoc.transact(() => {
    writeSharedRecord(authorNodes, baselineNode.id, committedNode, sharedOptions);
  }, 'viewer-node');
  undoManager.stopCapturing();

  const readAuthorNode = () => sharedRecordToPlain(authorNodes.get(baselineNode.id));
  const redo = readAuthorNode();
  const reloaded = JSON.parse(JSON.stringify(redo));
  undoManager.undo();
  const undo = readAuthorNode();
  undoManager.redo();
  const redone = readAuthorNode();
  const peerDoc = new Y.Doc();
  Y.applyUpdateV2(peerDoc, Y.encodeStateAsUpdateV2(authorDoc));
  const peerIngress = sharedRecordToPlain(peerDoc.getMap('nodes').get(baselineNode.id));

  assert.deepEqual(cancelled.prototypeInteractions[0].actions, baselineActions);
  assert.deepEqual(undo.prototypeInteractions[0].actions, baselineActions);
  for (const state of [redo, redone, reloaded, peerIngress]) {
    const actions = state.prototypeInteractions[0].actions;
    assert.equal(actions[0].variableId, '85:1517');
    assert.equal(actions[1].conditionalBlocks[0].actions[0].variableId, '85:1483');
    assert.equal(actions[1].conditionalBlocks[0].actions[0].destinationId, '94:2037');
  }
});

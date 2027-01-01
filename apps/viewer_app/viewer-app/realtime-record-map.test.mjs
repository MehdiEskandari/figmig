import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';

import {
  isSharedText,
  remapTextSelection,
  isSharedRecordMap,
  replayPendingSharedRecords,
  seedMissingSharedRecords,
  sharedRecordKeysFromEvents,
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

function connectDocs(left, right) {
  const leftState = Y.encodeStateAsUpdateV2(left);
  const rightState = Y.encodeStateAsUpdateV2(right);
  Y.applyUpdateV2(left, rightState, 'remote');
  Y.applyUpdateV2(right, leftState, 'remote');
}

function exchangeIncremental(left, right, leftVector, rightVector) {
  const leftUpdate = Y.encodeStateAsUpdateV2(left, rightVector);
  const rightUpdate = Y.encodeStateAsUpdateV2(right, leftVector);
  Y.applyUpdateV2(left, rightUpdate, 'remote');
  Y.applyUpdateV2(right, leftUpdate, 'remote');
}

test('shared node records merge concurrent edits to different properties', () => {
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');

  left.transact(() => {
    writeSharedRecord(leftNodes, 'node-1', {
      id: 'node-1',
      x: 10,
      y: 20,
      opacity: 1,
      name: 'Card',
    }, { createMap: () => new Y.Map() });
  }, 'baseline');
  connectDocs(left, right);

  const leftVector = Y.encodeStateVector(left);
  const rightVector = Y.encodeStateVector(right);
  left.transact(() => {
    writeSharedRecord(leftNodes, 'node-1', {
      ...sharedRecordToPlain(leftNodes.get('node-1')),
      x: 42,
    }, { createMap: () => new Y.Map() });
  }, 'left-edit');
  right.transact(() => {
    writeSharedRecord(rightNodes, 'node-1', {
      ...sharedRecordToPlain(rightNodes.get('node-1')),
      opacity: 0.45,
    }, { createMap: () => new Y.Map() });
  }, 'right-edit');
  exchangeIncremental(left, right, leftVector, rightVector);

  const leftRecord = sharedRecordToPlain(leftNodes.get('node-1'));
  const rightRecord = sharedRecordToPlain(rightNodes.get('node-1'));
  assert.deepEqual(leftRecord, rightRecord);
  assert.equal(leftRecord.x, 42);
  assert.equal(leftRecord.opacity, 0.45);
  assert.equal(leftRecord.y, 20);
  assert.equal(leftRecord.name, 'Card');
});

test('text node records use Y.Text and preserve concurrent edits to the same text field', () => {
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  const options = {
    createMap: () => new Y.Map(),
    createText: () => new Y.Text(),
  };

  left.transact(() => {
    writeSharedRecord(leftNodes, 'text-1', {
      id: 'text-1',
      type: 'TEXT',
      text: 'middle',
      name: 'middle',
      x: 10,
    }, options);
  }, 'baseline');
  connectDocs(left, right);

  assert.equal(isSharedText(leftNodes.get('text-1').get('text')), true);
  assert.equal(isSharedText(rightNodes.get('text-1').get('text')), true);

  const leftVector = Y.encodeStateVector(left);
  const rightVector = Y.encodeStateVector(right);
  left.transact(() => {
    writeSharedRecord(leftNodes, 'text-1', {
      ...sharedRecordToPlain(leftNodes.get('text-1')),
      text: 'left middle',
    }, options);
  }, 'left-text-edit');
  right.transact(() => {
    writeSharedRecord(rightNodes, 'text-1', {
      ...sharedRecordToPlain(rightNodes.get('text-1')),
      text: 'middle right',
    }, options);
  }, 'right-text-edit');
  exchangeIncremental(left, right, leftVector, rightVector);

  const leftRecord = sharedRecordToPlain(leftNodes.get('text-1'));
  const rightRecord = sharedRecordToPlain(rightNodes.get('text-1'));
  assert.deepEqual(leftRecord, rightRecord);
  assert.equal(leftRecord.text, 'left middle right');
  assert.equal(leftRecord.x, 10);
});

test('nested text edits remain in the node observer and local undo scope', () => {
  const doc = new Y.Doc();
  const nodes = doc.getMap('nodes');
  const options = {
    createMap: () => new Y.Map(),
    createText: () => new Y.Text(),
  };
  doc.transact(() => {
    writeSharedRecord(nodes, 'text-undo', {
      id: 'text-undo',
      type: 'TEXT',
      text: 'base',
    }, options);
  }, 'baseline');
  const touched = new Set();
  nodes.observeDeep((events) => {
    sharedRecordKeysFromEvents(events, nodes).forEach((key) => touched.add(key));
  });
  const undoManager = new Y.UndoManager([nodes], {
    trackedOrigins: new Set(['viewer-node']),
  });

  doc.transact(() => {
    writeSharedRecord(nodes, 'text-undo', {
      ...sharedRecordToPlain(nodes.get('text-undo')),
      text: 'base!',
    }, options);
  }, 'viewer-node');
  assert.deepEqual([...touched], ['text-undo']);
  assert.equal(sharedRecordToPlain(nodes.get('text-undo')).text, 'base!');

  undoManager.undo();
  assert.equal(sharedRecordToPlain(nodes.get('text-undo')).text, 'base');
});

test('text selection remapping keeps the caret attached across peer insertions', () => {
  assert.deepEqual(remapTextSelection('middle', 'left middle', 6, 6), {
    start: 11,
    end: 11,
  });
  assert.deepEqual(remapTextSelection('middle', 'middle right', 3, 5), {
    start: 3,
    end: 5,
  });
  assert.deepEqual(remapTextSelection('abcdef', 'abXYef', 3, 4), {
    start: 4,
    end: 4,
  });
});

test('same-property conflicts converge deterministically and deletion remains a tombstone', () => {
  const left = new Y.Doc();
  const right = new Y.Doc();
  const leftNodes = left.getMap('nodes');
  const rightNodes = right.getMap('nodes');
  left.transact(() => {
    writeSharedRecord(leftNodes, 'node-1', {
      id: 'node-1',
      x: 10,
      y: 20,
    }, { createMap: () => new Y.Map() });
  }, 'baseline');
  connectDocs(left, right);

  let leftVector = Y.encodeStateVector(left);
  let rightVector = Y.encodeStateVector(right);
  leftNodes.get('node-1').set('x', 100);
  rightNodes.get('node-1').set('x', -25);
  exchangeIncremental(left, right, leftVector, rightVector);
  assert.deepEqual(
    sharedRecordToPlain(leftNodes.get('node-1')),
    sharedRecordToPlain(rightNodes.get('node-1')),
  );

  leftVector = Y.encodeStateVector(left);
  rightVector = Y.encodeStateVector(right);
  leftNodes.set('node-1', null);
  rightNodes.get('node-1').set('y', 88);
  exchangeIncremental(left, right, leftVector, rightVector);
  assert.equal(leftNodes.get('node-1'), null);
  assert.equal(rightNodes.get('node-1'), null);
});

test('legacy plain records upgrade in place and deep events resolve to the root id', () => {
  const doc = new Y.Doc();
  const nodes = doc.getMap('nodes');
  nodes.set('legacy', { id: 'legacy', x: 1, y: 2 });
  const observedKeys = new Set();
  nodes.observeDeep((events) => {
    sharedRecordKeysFromEvents(events, nodes).forEach((key) => observedKeys.add(key));
  });

  doc.transact(() => {
    writeSharedRecord(nodes, 'legacy', {
      id: 'legacy',
      x: 5,
      opacity: 0.7,
    }, { createMap: () => new Y.Map() });
  }, 'upgrade');
  assert.equal(isSharedRecordMap(nodes.get('legacy')), true);
  assert.deepEqual(sharedRecordToPlain(nodes.get('legacy')), {
    id: 'legacy',
    x: 5,
    opacity: 0.7,
  });

  observedKeys.clear();
  nodes.get('legacy').set('x', 9);
  assert.deepEqual([...observedKeys], ['legacy']);
});

test('local recovery seeds only missing records and preserves remote winners', () => {
  const doc = new Y.Doc();
  const nodes = doc.getMap('nodes');
  nodes.set('remote', { id: 'remote', width: 320 });
  nodes.set('deleted-remotely', null);

  let written = [];
  doc.transact(() => {
    written = seedMissingSharedRecords(nodes, [
      ['remote', { id: 'remote', width: 100 }],
      ['deleted-remotely', { id: 'deleted-remotely', width: 80 }],
      ['local-only', { id: 'local-only', width: 164.13 }],
      ['local-tombstone', null],
    ], { createMap: () => new Y.Map() });
  }, 'viewer-node-recovery');

  assert.deepEqual(written, ['local-only', 'local-tombstone']);
  assert.deepEqual(nodes.get('remote'), { id: 'remote', width: 320 });
  assert.equal(nodes.get('deleted-remotely'), null);
  assert.deepEqual(sharedRecordToPlain(nodes.get('local-only')), {
    id: 'local-only',
    width: 164.13,
  });
  assert.equal(nodes.get('local-tombstone'), null);
});

test('offline recovery replays only explicitly pending records over remote state', () => {
  const doc = new Y.Doc();
  const nodes = doc.getMap('nodes');
  nodes.set('pending-move', { id: 'pending-move', x: 12, y: 18 });
  nodes.set('remote-winner', { id: 'remote-winner', width: 320 });
  nodes.set('pending-delete', { id: 'pending-delete', width: 80 });
  nodes.set('already-synced', { id: 'already-synced', x: 33 });

  let written = [];
  doc.transact(() => {
    written = replayPendingSharedRecords(nodes, [
      ['pending-move', { id: 'pending-move', x: 44, y: 90 }],
      ['remote-winner', { id: 'remote-winner', width: 100 }],
      ['pending-delete', null],
      ['already-synced', { id: 'already-synced', x: 33 }],
    ], new Set(['pending-move', 'pending-delete', 'already-synced']), {
      createMap: () => new Y.Map(),
    });
  }, 'viewer-node-recovery');

  assert.deepEqual(written, ['pending-move', 'pending-delete']);
  assert.deepEqual(sharedRecordToPlain(nodes.get('pending-move')), {
    id: 'pending-move',
    x: 44,
    y: 90,
  });
  assert.deepEqual(nodes.get('remote-winner'), { id: 'remote-winner', width: 320 });
  assert.equal(nodes.get('pending-delete'), null);
  assert.deepEqual(nodes.get('already-synced'), { id: 'already-synced', x: 33 });
});

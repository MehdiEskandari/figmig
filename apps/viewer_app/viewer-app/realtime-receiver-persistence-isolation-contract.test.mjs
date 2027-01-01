import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as Y from 'yjs';
import { createAssetsSourceRevisions } from './assets-source-revisions.js';

import {
  replayPendingSharedRecords,
  sharedRecordKeysFromEvents,
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';
import {
  createPendingRealtimeNodePatch,
} from './realtime-pending-mutations.js';
import {
  compactPersistedNodeRecord,
  expandPersistedNodeRecord,
} from './persisted-node-delta.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const loaderSource = await readFile(new URL('../viewer-loader.js', import.meta.url), 'utf8');
const iosFixtureManifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function loaderSourceBetween(startMarker, endMarker) {
  const start = loaderSource.indexOf(startMarker);
  const end = loaderSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing loader source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing loader source marker: ${endMarker}`);
  return loaderSource.slice(start, end);
}

function connectDocs(left, right) {
  Y.applyUpdateV2(right, Y.encodeStateAsUpdateV2(left), 'remote-bootstrap');
  Y.applyUpdateV2(left, Y.encodeStateAsUpdateV2(right), 'remote-bootstrap');
}

function createInjectedNodeIngress(initialNode) {
  const applySource = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );
  const syncSource = sourceBetween(
    'function syncNodeRecord(nodeId, nextNode)',
    'function applyMixedAutoLayoutEntries(nextEntries, options = {})',
  );
  const persistedStateSource = sourceBetween(
    'function buildTrackedPersistedDocumentState()',
    'function rebuildNodeCollections()',
  );
  const nodes = [structuredClone(initialNode)];
  const nodeById = new Map([[initialNode.id, nodes[0]]]);
  const initialNodeById = new Map([[initialNode.id, structuredClone(initialNode)]]);
  const persistedDocumentChangedNodeIds = new Set();
  const pendingRealtimeDocumentNodeIds = new Set();
      const localHistory = {
        applying: false,
        suppressRecordDepth: 0,
        pushes: 0,
      };

  return Function(
    'nodes',
    'nodeById',
    'initialNodeById',
    'persistedDocumentChangedNodeIds',
    'pendingRealtimeDocumentNodeIds',
    'localHistory',
    'sharedRecordToPlain',
    'compactPersistedNodeRecord',
    'createAssetsSourceRevisions',
    `"use strict";
      let applyingRealtimeUpdate = false;
      const instancesByMasterId = new Map();
      const assetsSourceRevisions = createAssetsSourceRevisions({ getNode: id => nodeById.get(id), isSource: node => node.type === 'SYMBOL' || node.type === 'COMPONENT_SET' });
      const scheduleAssetsPublication = () => {};
      let documentContentRevision = 1;
      const initialDocumentContentRevision = 0;
      let persistedDocumentStateCacheRevision = -1;
      let persistedDocumentStateCache = null;
      const state = { persistedDocumentChangeCount: 0 };
      const documentAssetResolver = {
        registerNode() {},
        unregisterNode() {},
      };
      const viewerSessionAllowsMutation = () => true;
      const pushLocalHistorySnapshot = () => { localHistory.pushes += 1; };
      const cloneNodeRecord = (value) => structuredClone(value);
      const applyNodeStyleRefs = (value) => value;
      const repairLegacyEmptyDetachedInstance = (value) => value;
      const realtimeNodeCollectionsNeedRebuild = () => false;
      const textContentForNode = (node) => String(node?.characters || node?.text || '');
      const persistenceSignature = (value) => JSON.stringify(value ?? null);
      const initialNodeSignature = (nodeId) => persistenceSignature(initialNodeById.get(nodeId) || null);
      const syncActiveDocumentTextEditorFromRealtime = () => {};
      const schedulePendingViewerLocationSelectionRestore = () => {};
      const mirrorNodeMutationToRealtime = () => {};
      const scheduleCollaborationGeometryChanged = () => {};
      ${applySource}
      ${syncSource}
      ${persistedStateSource}
      return {
        applyRealtimeNodeEntry,
        syncNodeRecord,
        buildTrackedPersistedDocumentState,
        persistedDocumentStateForStorage,
        nodes,
        nodeById,
        persistedDocumentChangedNodeIds,
        pendingRealtimeDocumentNodeIds,
        localHistory,
      };`,
  )(
    nodes,
    nodeById,
    initialNodeById,
    persistedDocumentChangedNodeIds,
    pendingRealtimeDocumentNodeIds,
    localHistory,
    sharedRecordToPlain,
    compactPersistedNodeRecord,
    createAssetsSourceRevisions,
  );
}

test('remote iOS frame records never become receiver-owned local persistence changes', () => {
  const fixtureNode = iosFixtureManifest.nodes.find((node) => node.id === '9:1606');
  assert.deepEqual(
    {
      id: fixtureNode?.id,
      name: fixtureNode?.name,
      type: fixtureNode?.type,
      pageId: fixtureNode?.pageId,
      parentId: fixtureNode?.parentId,
      width: fixtureNode?.width,
      height: fixtureNode?.height,
    },
    {
      id: '9:1606',
      name: 'Content',
      type: 'FRAME',
      pageId: '5:54',
      parentId: '9:1605',
      width: 273,
      height: 92,
    },
  );

  const author = new Y.Doc();
  const receiver = new Y.Doc();
  const authorNodes = author.getMap('nodes');
  const receiverNodes = receiver.getMap('nodes');
  author.transact(() => {
    writeSharedRecord(authorNodes, fixtureNode.id, fixtureNode, {
      createMap: () => new Y.Map(),
    });
  }, 'baseline');
  connectDocs(author, receiver);
  const undoManager = new Y.UndoManager(authorNodes, {
    trackedOrigins: new Set(['author-node']),
    captureTimeout: 0,
  });
  const runtime = createInjectedNodeIngress(fixtureNode);
  const publications = [];
  receiverNodes.observeDeep((events) => {
    const touched = sharedRecordKeysFromEvents(events, receiverNodes);
    touched.forEach((nodeId) => {
      runtime.applyRealtimeNodeEntry(nodeId, receiverNodes.get(nodeId));
    });
    publications.push(structuredClone(runtime.nodeById.get(fixtureNode.id)));
  });

  function publishAuthorDelta(action) {
    const receiverVector = Y.encodeStateVector(receiver);
    action();
    Y.applyUpdateV2(
      receiver,
      Y.encodeStateAsUpdateV2(author, receiverVector),
      'remote-peer',
    );
  }

  publishAuthorDelta(() => {
    author.transact(() => {
      writeSharedRecord(authorNodes, fixtureNode.id, {
        ...sharedRecordToPlain(authorNodes.get(fixtureNode.id)),
        locked: true,
        opacity: 0.72,
      }, {
        createMap: () => new Y.Map(),
      });
    }, 'author-node');
  });
  assert.equal(runtime.nodeById.get(fixtureNode.id)?.locked, true);
  assert.equal(runtime.nodeById.get(fixtureNode.id)?.opacity, 0.72);
  assert.deepEqual([...runtime.persistedDocumentChangedNodeIds], []);
  assert.equal(runtime.buildTrackedPersistedDocumentState(), null);
  assert.equal(runtime.localHistory.pushes, 0);

  publishAuthorDelta(() => undoManager.undo());
  assert.equal(runtime.nodeById.get(fixtureNode.id)?.locked, fixtureNode.locked);
  assert.equal(runtime.nodeById.get(fixtureNode.id)?.opacity, fixtureNode.opacity);
  assert.deepEqual([...runtime.persistedDocumentChangedNodeIds], []);
  assert.equal(runtime.buildTrackedPersistedDocumentState(), null);

  publishAuthorDelta(() => undoManager.redo());
  assert.equal(runtime.nodeById.get(fixtureNode.id)?.locked, true);
  assert.equal(runtime.nodeById.get(fixtureNode.id)?.opacity, 0.72);
  assert.deepEqual([...runtime.persistedDocumentChangedNodeIds], []);
  assert.equal(runtime.buildTrackedPersistedDocumentState(), null);

  // An ordinary stale local record is server-subordinate. A new peer record
  // must remove its local persistence ownership while publishing the value.
  runtime.persistedDocumentChangedNodeIds.add(fixtureNode.id);
  publishAuthorDelta(() => {
    author.transact(() => {
      writeSharedRecord(authorNodes, fixtureNode.id, {
        ...sharedRecordToPlain(authorNodes.get(fixtureNode.id)),
        name: 'Content from peer',
      }, {
        createMap: () => new Y.Map(),
      });
    }, 'author-node');
  });
  assert.equal(runtime.nodeById.get(fixtureNode.id)?.name, 'Content from peer');
  assert.deepEqual([...runtime.persistedDocumentChangedNodeIds], []);
  assert.equal(runtime.buildTrackedPersistedDocumentState(), null);

  // Explicitly pending offline author intent is the only receiver-side
  // persistence owner that an inbound snapshot must preserve until ACK.
  runtime.persistedDocumentChangedNodeIds.add(fixtureNode.id);
  runtime.pendingRealtimeDocumentNodeIds.add(fixtureNode.id);
  publishAuthorDelta(() => {
    author.transact(() => {
      writeSharedRecord(authorNodes, fixtureNode.id, {
        ...sharedRecordToPlain(authorNodes.get(fixtureNode.id)),
        visible: false,
      }, {
        createMap: () => new Y.Map(),
      });
    }, 'author-node');
  });
  assert.equal(runtime.nodeById.get(fixtureNode.id)?.visible, false);
  assert.deepEqual([...runtime.persistedDocumentChangedNodeIds], [fixtureNode.id]);
  assert.deepEqual(
    runtime.buildTrackedPersistedDocumentState()?.updatedNodes?.map((node) => node.id),
    [fixtureNode.id],
  );
  assert.equal(publications.length, 5);

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(author), 'reload');
  assert.deepEqual(
    {
      name: sharedRecordToPlain(reload.getMap('nodes').get(fixtureNode.id))?.name,
      locked: sharedRecordToPlain(reload.getMap('nodes').get(fixtureNode.id))?.locked,
      opacity: sharedRecordToPlain(reload.getMap('nodes').get(fixtureNode.id))?.opacity,
      visible: sharedRecordToPlain(reload.getMap('nodes').get(fixtureNode.id))?.visible,
    },
    {
      name: 'Content from peer',
      locked: true,
      opacity: 0.72,
      visible: false,
    },
  );

  undoManager.destroy();
  author.destroy();
  receiver.destroy();
  reload.destroy();
});

test('local node edits still own history and persistence tracking', () => {
  const fixtureNode = iosFixtureManifest.nodes.find((node) => node.id === '9:1606');
  const runtime = createInjectedNodeIngress(fixtureNode);
  runtime.syncNodeRecord(fixtureNode.id, {
    ...structuredClone(fixtureNode),
    locked: true,
  });

  assert.deepEqual([...runtime.persistedDocumentChangedNodeIds], [fixtureNode.id]);
  assert.equal(runtime.localHistory.pushes, 1);
  assert.deepEqual(
    runtime.buildTrackedPersistedDocumentState()?.updatedNodes?.map((node) => node.id),
    [fixtureNode.id],
  );
});

test('authoritative realtime recovery waits until stale local-scene restore completes', () => {
  const realtimeState = sourceBetween(
    'let applyingRealtimeUpdate = false;',
    'function realtimeNodesMap()',
  );
  const bind = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );
  const bootstrapRestore = sourceBetween(
    'state.persistenceKey = buildPersistenceKey();',
    'restoreTextToolTypographyMemory();',
  );

  assert.match(realtimeState, /let localSceneRestoreCompleted = false;/);
  assert.match(
    bind,
    /if \(realtimeBound \|\| !localSceneRestoreCompleted\) return;/,
  );
  assert.ok(bootstrapRestore.indexOf("restoreLocalScene();") >= 0);
  assert.ok(
    bootstrapRestore.indexOf("restoreLocalScene();")
      < bootstrapRestore.indexOf("localSceneRestoreCompleted = true;"),
    "realtime readiness must follow the completed local restore even with intervening audit work",
  );
  assert.match(
    bootstrapRestore,
    /localSceneRestoreCompleted = true;\s*bindRealtimeMutationMirror\(\);/,
  );
});

test('remote tombstones clear ordinary recovery while pending local deletion survives replay and reload', () => {
  const fixtureNode = iosFixtureManifest.nodes.find((node) => node.id === '9:1606');

  const ordinaryReceiver = createInjectedNodeIngress(fixtureNode);
  ordinaryReceiver.persistedDocumentChangedNodeIds.add(fixtureNode.id);
  ordinaryReceiver.applyRealtimeNodeEntry(fixtureNode.id, null);
  assert.equal(ordinaryReceiver.nodeById.has(fixtureNode.id), false);
  assert.deepEqual([...ordinaryReceiver.persistedDocumentChangedNodeIds], []);
  assert.equal(ordinaryReceiver.buildTrackedPersistedDocumentState(), null);

  const pendingReceiver = createInjectedNodeIngress(fixtureNode);
  pendingReceiver.syncNodeRecord(fixtureNode.id, null);
  pendingReceiver.pendingRealtimeDocumentNodeIds.add(fixtureNode.id);
  assert.deepEqual([...pendingReceiver.persistedDocumentChangedNodeIds], [fixtureNode.id]);
  assert.deepEqual(
    pendingReceiver.buildTrackedPersistedDocumentState()?.removedNodeIds,
    [fixtureNode.id],
  );

  const recoveryDoc = new Y.Doc();
  const recoveryNodes = recoveryDoc.getMap('nodes');
  recoveryDoc.transact(() => {
    writeSharedRecord(recoveryNodes, fixtureNode.id, fixtureNode, {
      createMap: () => new Y.Map(),
    });
  }, 'server-baseline');
  const replayed = [];
  recoveryDoc.transact(() => {
    replayed.push(...replayPendingSharedRecords(
      recoveryNodes,
      [[fixtureNode.id, null]],
      pendingReceiver.pendingRealtimeDocumentNodeIds,
      { createMap: () => new Y.Map() },
    ));
  }, 'viewer-node-recovery');
  assert.deepEqual(replayed, [fixtureNode.id]);
  assert.equal(recoveryNodes.get(fixtureNode.id), null);

  pendingReceiver.applyRealtimeNodeEntry(
    fixtureNode.id,
    recoveryNodes.get(fixtureNode.id),
  );
  assert.equal(pendingReceiver.nodeById.has(fixtureNode.id), false);
  assert.deepEqual([...pendingReceiver.persistedDocumentChangedNodeIds], [fixtureNode.id]);

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(recoveryDoc), 'reload');
  assert.equal(reload.getMap('nodes').has(fixtureNode.id), true);
  assert.equal(reload.getMap('nodes').get(fixtureNode.id), null);

  recoveryDoc.destroy();
  reload.destroy();
});

test('pending local field recovery cannot overwrite unrelated peer fields on the same iOS node', () => {
  const fixtureNode = iosFixtureManifest.nodes.find((node) => node.id === '9:1606');
  const server = new Y.Doc();
  const serverNodes = server.getMap('nodes');
  const peerRecord = {
    ...structuredClone(fixtureNode),
    name: 'Content from peer',
    locked: true,
    opacity: 0.72,
  };
  server.transact(() => {
    writeSharedRecord(serverNodes, fixtureNode.id, peerRecord, {
      createMap: () => new Y.Map(),
    });
  }, 'server-baseline');

  const recoveredLocalRecord = {
    ...structuredClone(fixtureNode),
    x: fixtureNode.x + 24,
  };
  const pendingMutations = [{
    token: 'viewer-node:local-x',
    nodeIds: [fixtureNode.id],
    patches: {
      [fixtureNode.id]: createPendingRealtimeNodePatch(
        fixtureNode,
        recoveredLocalRecord,
      ),
    },
  }];

  let replayed = [];
  server.transact(() => {
    replayed = replayPendingSharedRecords(
      serverNodes,
      [[fixtureNode.id, recoveredLocalRecord]],
      new Set([fixtureNode.id]),
      {
        createMap: () => new Y.Map(),
        pendingMutations,
      },
    );
  }, 'viewer-node-recovery');

  assert.deepEqual(replayed, [fixtureNode.id]);
  assert.deepEqual(
    {
      x: sharedRecordToPlain(serverNodes.get(fixtureNode.id))?.x,
      name: sharedRecordToPlain(serverNodes.get(fixtureNode.id))?.name,
      locked: sharedRecordToPlain(serverNodes.get(fixtureNode.id))?.locked,
      opacity: sharedRecordToPlain(serverNodes.get(fixtureNode.id))?.opacity,
    },
    {
      x: fixtureNode.x + 24,
      name: 'Content from peer',
      locked: true,
      opacity: 0.72,
    },
  );

  server.destroy();
});

test('restored pending tokens wait for their actual Yjs record before entering fallback persistence', () => {
  const restore = sourceBetween(
    'function restoreLocalScene()',
    'function replaceLocalObjectsState(nextObjects, options = {})',
  );
  const pendingRestoreIndex = restore.indexOf(
    'const restoredPendingRealtimeMutations = restorePendingRealtimeMutations(',
  );
  const documentRestoreIndex = restore.indexOf(
    'applyPersistedDocumentState(parsed.documentState);',
  );

  assert.ok(pendingRestoreIndex >= 0, 'pending mutation metadata must restore');
  assert.ok(documentRestoreIndex > pendingRestoreIndex, 'document payload restore must follow token decode');
  assert.doesNotMatch(
    restore,
    /pendingRealtimeDocumentNodeIds\.forEach\([^)]*persistedDocumentChangedNodeIds\.add/,
  );

  const fixtureNode = iosFixtureManifest.nodes.find((node) => node.id === '9:1606');
  const runtime = createInjectedNodeIngress(fixtureNode);
  runtime.pendingRealtimeDocumentNodeIds.add(fixtureNode.id);
  assert.deepEqual([...runtime.persistedDocumentChangedNodeIds], []);

  runtime.applyRealtimeNodeEntry(fixtureNode.id, {
    ...structuredClone(fixtureNode),
    name: 'Materialized pending edit',
    locked: true,
  });
  assert.equal(runtime.nodeById.get(fixtureNode.id)?.name, 'Materialized pending edit');
  assert.deepEqual([...runtime.persistedDocumentChangedNodeIds], [fixtureNode.id]);
  assert.deepEqual(
    runtime.buildTrackedPersistedDocumentState()?.updatedNodes?.map((node) => node.id),
    [fixtureNode.id],
  );
});

test('a durable-outbox failure immediately persists materialized pending node fallback state', () => {
  const handlerSource = sourceBetween(
    'function persistPendingRealtimeDocumentFallbackIfNeeded(offlineChanges)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );
  assert.match(handlerSource, /resolvedOfflineChanges\?\.durable === true/);
  assert.match(handlerSource, /pendingNodeIds\?\.size/);
  assert.match(handlerSource, /persistedNodeIds\.has\(nodeId\)/);
  assert.match(handlerSource, /persistLocalScene\(\)/);
  assert.match(
    handlerSource,
    /function handleRealtimeOfflineChangesChanged\(event\)[\s\S]*event\?\.detail/,
  );

  const pendingRealtimeDocumentNodeIds = new Set();
  const persistedDocumentChangedNodeIds = new Set();
  let persistenceWrites = 0;
  const runtime = Function(
    'pendingRealtimeDocumentNodeIds',
    'persistedDocumentChangedNodeIds',
    'persistLocalScene',
    `"use strict";
      ${handlerSource}
      return {
        handle: handleRealtimeOfflineChangesChanged,
        persist: persistPendingRealtimeDocumentFallbackIfNeeded,
      };`,
  )(
    pendingRealtimeDocumentNodeIds,
    persistedDocumentChangedNodeIds,
    () => { persistenceWrites += 1; },
  );

  assert.equal(runtime.handle({ detail: { durable: true } }), false);
  assert.equal(runtime.handle({ detail: { durable: false } }), false);
  pendingRealtimeDocumentNodeIds.add('9:1606');
  assert.equal(runtime.handle({ detail: { durable: false } }), false);
  persistedDocumentChangedNodeIds.add('9:1606');
  assert.equal(runtime.handle({ detail: { durable: true } }), false);
  assert.equal(runtime.handle({ detail: { durable: false } }), true);
  assert.equal(persistenceWrites, 1);

  const snapshotApply = sourceBetween(
    'function applyRealtimeNodeSnapshot(nodesMap)',
    'function applyRealtimeNodeEntry(nodeId, value)',
  );
  const realtimeObserver = sourceBetween(
    'rt.nodes.observeDeep((events) => {',
    'rt.meta.observeDeep((events) => {',
  );
  assert.match(snapshotApply, /persistPendingRealtimeDocumentFallbackIfNeeded\(\)/);
  assert.match(realtimeObserver, /persistPendingRealtimeDocumentFallbackIfNeeded\(\)/);
});

test('a document revision fence invalidates pending local node recovery before reload', () => {
  const handlerSource = sourceBetween(
    'function handleRealtimeDocumentRevisionInvalidated(event)',
    'function persistPendingRealtimeDocumentFallbackIfNeeded(offlineChanges)',
  );
  const revisionFenceSource = loaderSourceBetween(
    'const reloadForDocumentRevision = (nextRevision, source, options = {}) => {',
    'const observeDocumentRevision = (candidate, source) => {',
  );
  const invalidationIndex = revisionFenceSource.indexOf(
    "new CustomEvent('figma:document-revision-invalidated'",
  );
  const quarantineIndex = revisionFenceSource.indexOf('realtimeOutbox.quarantine({');
  assert.ok(invalidationIndex >= 0, 'revision fence must synchronously invalidate local recovery');
  assert.ok(
    quarantineIndex > invalidationIndex,
    'local recovery invalidation must not wait for IndexedDB quarantine',
  );
  assert.match(
    revisionFenceSource,
    /reason: 'document-revision-changed'/,
  );
  const realtimeListeners = sourceBetween(
    "window.addEventListener(\n        'figma:realtime-mutations-acknowledged'",
    '// ── /M14.7',
  );
  assert.match(
    realtimeListeners,
    /'figma:document-revision-invalidated',\s*handleRealtimeDocumentRevisionInvalidated/,
  );

  const pendingRealtimeMutations = new Map([
    ['pending-9-1606', new Set(['9:1606'])],
  ]);
  const pendingRealtimeDocumentNodeIds = new Set(['9:1606']);
  const persistedDocumentChangedNodeIds = new Set(['9:1606']);
  let persistenceWrites = 0;
  const handle = Function(
    'pendingRealtimeMutations',
    'pendingRealtimeDocumentNodeIds',
    'persistedDocumentChangedNodeIds',
    'persistLocalScene',
    `"use strict";
      ${handlerSource}
      return handleRealtimeDocumentRevisionInvalidated;`,
  )(
    pendingRealtimeMutations,
    pendingRealtimeDocumentNodeIds,
    persistedDocumentChangedNodeIds,
    () => { persistenceWrites += 1; },
  );

  assert.equal(handle({ detail: { reason: 'unrelated' } }), false);
  assert.equal(pendingRealtimeMutations.size, 1);
  assert.equal(handle({ detail: { reason: 'document-revision-changed' } }), true);
  assert.equal(pendingRealtimeMutations.size, 0);
  assert.equal(pendingRealtimeDocumentNodeIds.size, 0);
  assert.equal(persistedDocumentChangedNodeIds.size, 0);
  assert.equal(persistenceWrites, 1);
});

test('access revocation invalidates pending local node recovery before quarantine and reload', () => {
  const handlerSource = sourceBetween(
    'function handleRealtimeDocumentAccessRevoked()',
    'function persistPendingRealtimeDocumentFallbackIfNeeded(offlineChanges)',
  );
  const accessFenceSource = loaderSourceBetween(
    'const hardCloseRevokedDocument = (mint) => {',
    'const isAccessLossStatus = (mint) => (',
  );
  const invalidationIndex = accessFenceSource.indexOf(
    "new CustomEvent('figma:document-access-revoked'",
  );
  const quarantineIndex = accessFenceSource.indexOf('realtimeOutbox.quarantine({');
  assert.ok(invalidationIndex >= 0, 'access revocation must synchronously notify the viewer');
  assert.ok(
    quarantineIndex > invalidationIndex,
    'local recovery invalidation must not wait for IndexedDB quarantine',
  );
  const realtimeListeners = sourceBetween(
    "window.addEventListener(\n        'figma:realtime-mutations-acknowledged'",
    '// ── /M14.7',
  );
  assert.match(
    realtimeListeners,
    /'figma:document-access-revoked',\s*handleRealtimeDocumentAccessRevoked/,
  );

  const pendingRealtimeMutations = new Map([
    ['pending-9-1606', new Set(['9:1606'])],
  ]);
  const pendingRealtimeDocumentNodeIds = new Set(['9:1606']);
  const persistedDocumentChangedNodeIds = new Set(['9:1606']);
  let persistenceWrites = 0;
  const handle = Function(
    'pendingRealtimeMutations',
    'pendingRealtimeDocumentNodeIds',
    'persistedDocumentChangedNodeIds',
    'persistLocalScene',
    `"use strict";
      ${handlerSource}
      return handleRealtimeDocumentAccessRevoked;`,
  )(
    pendingRealtimeMutations,
    pendingRealtimeDocumentNodeIds,
    persistedDocumentChangedNodeIds,
    () => { persistenceWrites += 1; },
  );

  assert.equal(handle(), true);
  assert.equal(pendingRealtimeMutations.size, 0);
  assert.equal(pendingRealtimeDocumentNodeIds.size, 0);
  assert.equal(persistedDocumentChangedNodeIds.size, 0);
  assert.equal(persistenceWrites, 1);
});

test('local node publication registers pending intent before fallback persistence can run', () => {
  const syncSource = sourceBetween(
    'function syncNodeRecord(nodeId, nextNode)',
    'function applyMixedAutoLayoutEntries(nextEntries, options = {})',
  );
  const singleMirrorSource = sourceBetween(
    'function mirrorNodeMutationToRealtime(nodeId, nextNode, previousNode = null)',
    'function mirrorNodeMutationBatchToRealtime(entries, previousNodesById = new Map())',
  );
  const batchMirrorSource = sourceBetween(
    'function mirrorNodeMutationBatchToRealtime(entries, previousNodesById = new Map())',
    'function withRealtimeNodeMirrorSuppressed(callback)',
  );

  const localTrackerIndex = syncSource.indexOf(
    'persistedDocumentChangedNodeIds.add(nodeId);',
  );
  const mirrorIndex = syncSource.indexOf(
    'mirrorNodeMutationToRealtime(nodeId, nextNode, previousNode);',
  );
  assert.ok(localTrackerIndex >= 0);
  assert.ok(
    mirrorIndex > localTrackerIndex,
    'local fallback ownership must exist before the shared mirror returns',
  );
  assert.doesNotMatch(
    syncSource.slice(0, mirrorIndex),
    /persistLocalScene\(\)/,
  );

  const singlePendingIndex = singleMirrorSource.indexOf(
    'const mutationToken = markPendingRealtimeDocumentNodes(',
  );
  const singleMapIndex = singleMirrorSource.indexOf(
    'const map = realtimeNodesMap();',
  );
  assert.ok(singlePendingIndex >= 0);
  assert.ok(
    singleMapIndex > singlePendingIndex,
    'an unavailable realtime map must still leave recoverable pending intent',
  );

  const batchPendingIndex = batchMirrorSource.indexOf(
    'const mutationToken = markPendingRealtimeDocumentNodes(',
  );
  const batchMapIndex = batchMirrorSource.indexOf(
    'const map = realtimeNodesMap();',
  );
  assert.ok(batchPendingIndex >= 0);
  assert.ok(
    batchMapIndex > batchPendingIndex,
    'batch publication must register every pending node before map lookup',
  );
});

test('local persistence captures and restores token-scoped record patches before replay', () => {
  const singleMirrorSource = sourceBetween(
    'function mirrorNodeMutationToRealtime(nodeId, nextNode, previousNode = null)',
    'function mirrorNodeMutationBatchToRealtime(entries, previousNodesById = new Map())',
  );
  const batchMirrorSource = sourceBetween(
    'function mirrorNodeMutationBatchToRealtime(entries, previousNodesById = new Map())',
    'function withRealtimeNodeMirrorSuppressed(callback)',
  );
  const persistenceSource = sourceBetween(
    'function persistLocalScene()',
    'function portableEditorStateForStorage()',
  );
  const restoreSource = sourceBetween(
    'function restoreLocalScene()',
    'function replaceLocalObjectsState(nextObjects, options = {})',
  );
  const bindSource = sourceBetween(
    'function bindRealtimeMutationMirror()',
    'function renderAfterRealtimePageMutation(previousPageId)',
  );

  assert.match(
    singleMirrorSource,
    /createPendingRealtimeNodePatch\(previousNode, nextNode\)[\s\S]*?markPendingRealtimeDocumentNodes\([\s\S]*?new Map\(\[\[nodeId, nodePatch\]\]\)/,
  );
  assert.match(
    batchMirrorSource,
    /const recordPatches = new Map\([\s\S]*?createPendingRealtimeNodePatch\([\s\S]*?previousNodesById\.get\(nodeId\)[\s\S]*?entry\.node/,
  );
  assert.match(
    persistenceSource,
    /pendingRealtimeMutations: serializePendingRealtimeMutations\(pendingRealtimeMutations\)/,
  );
  assert.match(
    restoreSource,
    /restorePendingRealtimeMutations\([\s\S]*?pendingRealtimeMutations\.set\(token, nodeIds\)/,
  );
  assert.match(
    bindSource,
    /replayPendingSharedRecords\([\s\S]*?pendingMutations: serializePendingRealtimeMutations\([\s\S]*?pendingRealtimeMutations/,
  );
});

test('consecutive node saves cannot reuse a stale persisted document-state cache', () => {
  const fixtureNode = iosFixtureManifest.nodes.find((node) => node.id === '9:1606');
  const runtime = createInjectedNodeIngress(fixtureNode);

  runtime.syncNodeRecord(fixtureNode.id, {
    ...structuredClone(fixtureNode),
    name: 'First recovered name',
    locked: true,
  });
  const firstSnapshot = runtime.persistedDocumentStateForStorage();
  const firstRecord = expandPersistedNodeRecord(firstSnapshot?.updatedNodes?.[0], fixtureNode);
  assert.equal(firstRecord?.name, 'First recovered name');
  assert.equal(firstRecord?.locked, true);

  runtime.syncNodeRecord(fixtureNode.id, {
    ...structuredClone(fixtureNode),
    name: 'Second recovered name',
    locked: false,
  });
  const secondSnapshot = runtime.persistedDocumentStateForStorage();
  const secondRecord = expandPersistedNodeRecord(secondSnapshot?.updatedNodes?.[0], fixtureNode);
  assert.equal(secondRecord?.name, 'Second recovered name');
  assert.equal(secondRecord?.locked, false);
});

test('pending iOS child replacement replays create and delete through authoritative reload', () => {
  const fixtureNode = iosFixtureManifest.nodes.find((node) => node.id === '9:1607');
  assert.deepEqual(
    {
      id: fixtureNode?.id,
      name: fixtureNode?.name,
      type: fixtureNode?.type,
      pageId: fixtureNode?.pageId,
      parentId: fixtureNode?.parentId,
    },
    {
      id: '9:1607',
      name: '✏️ Title',
      type: 'TEXT',
      pageId: '5:54',
      parentId: '9:1606',
    },
  );
  const replacementId = 'recovered:9:1607';
  const replacement = {
    ...structuredClone(fixtureNode),
    id: replacementId,
    name: 'Recovered title',
    characters: 'Recovered title',
    text: 'Recovered title',
    x: fixtureNode.x + 8,
  };
  const server = new Y.Doc();
  const serverNodes = server.getMap('nodes');
  server.transact(() => {
    writeSharedRecord(serverNodes, fixtureNode.id, fixtureNode, {
      createMap: () => new Y.Map(),
      createText: () => new Y.Text(),
    });
  }, 'server-baseline');
  const pendingNodeIds = new Set([replacementId, fixtureNode.id]);
  const pendingMutations = [{
    token: 'viewer-node:replace-title',
    nodeIds: [replacementId, fixtureNode.id],
    patches: {
      [replacementId]: createPendingRealtimeNodePatch(null, replacement),
      [fixtureNode.id]: createPendingRealtimeNodePatch(fixtureNode, null),
    },
  }];
  let replayed = [];
  server.transact(() => {
    replayed = replayPendingSharedRecords(
      serverNodes,
      [
        [replacementId, replacement],
        [fixtureNode.id, null],
      ],
      pendingNodeIds,
      {
        createMap: () => new Y.Map(),
        createText: () => new Y.Text(),
        pendingMutations,
      },
    );
  }, 'viewer-node-recovery');
  assert.deepEqual(replayed, [replacementId, fixtureNode.id]);
  assert.equal(serverNodes.get(fixtureNode.id), null);
  assert.equal(sharedRecordToPlain(serverNodes.get(replacementId))?.parentId, '9:1606');

  const recoveringReceiver = createInjectedNodeIngress(fixtureNode);
  recoveringReceiver.pendingRealtimeDocumentNodeIds.add(replacementId);
  recoveringReceiver.pendingRealtimeDocumentNodeIds.add(fixtureNode.id);
  recoveringReceiver.applyRealtimeNodeEntry(replacementId, serverNodes.get(replacementId));
  recoveringReceiver.applyRealtimeNodeEntry(fixtureNode.id, serverNodes.get(fixtureNode.id));
  assert.deepEqual(
    recoveringReceiver.buildTrackedPersistedDocumentState()?.addedNodes?.map((node) => node.id),
    [replacementId],
  );
  assert.deepEqual(
    recoveringReceiver.buildTrackedPersistedDocumentState()?.removedNodeIds,
    [fixtureNode.id],
  );

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(server), 'reload');
  const reloadedReceiver = createInjectedNodeIngress(fixtureNode);
  reloadedReceiver.applyRealtimeNodeEntry(
    replacementId,
    reload.getMap('nodes').get(replacementId),
  );
  reloadedReceiver.applyRealtimeNodeEntry(
    fixtureNode.id,
    reload.getMap('nodes').get(fixtureNode.id),
  );
  assert.equal(reloadedReceiver.nodeById.has(fixtureNode.id), false);
  assert.equal(reloadedReceiver.nodeById.get(replacementId)?.name, 'Recovered title');
  assert.deepEqual([...reloadedReceiver.persistedDocumentChangedNodeIds], []);
  assert.equal(reloadedReceiver.buildTrackedPersistedDocumentState(), null);

  server.destroy();
  reload.destroy();
});

test('queued realtime checkpoint keeps the revision captured with its encoded Yjs bytes', async () => {
  const checkpointSource = loaderSourceBetween(
    'const persistOfflineRealtimeCheckpoint = async () => {',
    'const scheduleOfflineRealtimeCheckpoint = (delayMs = OFFLINE_CHECKPOINT_DEBOUNCE_MS) => {',
  );
  let releaseQueuedWrite;
  const saved = [];
  const queueOfflineDocumentCacheWrite = (write) => new Promise((resolve, reject) => {
    releaseQueuedWrite = () => Promise.resolve()
      .then(write)
      .then(resolve, reject);
  });
  const runtime = Function(
    'queueOfflineDocumentCacheWrite',
    'saved',
    `"use strict";
      const window = { clearTimeout() {} };
      const hasYjs = true;
      const ydoc = {};
      const doc = { id: 'fixture-doc' };
      const Y = {
        encodeStateAsUpdateV2() {
          return new Uint8Array([7, 9, 16, 7]);
        },
      };
      let documentRevision = 'revision-old';
      let offlineCheckpointTimer = null;
      let offlineCheckpointPersistenceWrites = 0;
      let offlineCheckpointLastError = null;
      let offlineCheckpointByteLength = 0;
      let offlineCheckpointPersistenceInvalidated = false;
      const checkpointDocumentRevision = () => documentRevision;
      const offlineDocumentCache = {
        saveRealtimeState(input) {
          saved.push({
            bytes: Array.from(input.realtimeState),
            revision: input.documentRevision,
          });
          return {
            byteLength: input.realtimeState.byteLength,
          };
        },
      };
      ${checkpointSource}
      return {
        persist: persistOfflineRealtimeCheckpoint,
        setRevision(value) {
          documentRevision = value;
        },
      };`,
  )(queueOfflineDocumentCacheWrite, saved);

  const pendingSave = runtime.persist();
  runtime.setRevision('revision-new');
  await releaseQueuedWrite();
  await pendingSave;
  assert.deepEqual(saved, [{
    bytes: [7, 9, 16, 7],
    revision: 'revision-old',
  }]);

  const checkpointOwnerSource = loaderSourceBetween(
    'let offlineCheckpointTimer = null;',
    'if (\n      hasYjs\n      && ydoc\n      && offlineDocumentCache',
  );
  assert.match(
    checkpointOwnerSource,
    /const invalidateOfflineRealtimeCheckpointPersistence = \(\) => \{[\s\S]*window\.clearTimeout\(offlineCheckpointTimer\)/,
  );
  const revisionFenceSource = loaderSourceBetween(
    'const reloadForDocumentRevision = (nextRevision, source, options = {}) => {',
    'const observeDocumentRevision = (candidate, source) => {',
  );
  assert.ok(
    revisionFenceSource.indexOf('invalidateOfflineRealtimeCheckpointPersistence();')
      < revisionFenceSource.indexOf('documentRevision = normalized;'),
    'checkpoint writes must be fenced before the revision owner changes',
  );
  const accessFenceSource = loaderSourceBetween(
    'const hardCloseRevokedDocument = (mint) => {',
    'const isAccessLossStatus = (mint) => (',
  );
  assert.ok(
    accessFenceSource.indexOf('invalidateOfflineRealtimeCheckpointPersistence();')
      < accessFenceSource.indexOf('teardownPipeline();'),
    'access teardown must fence checkpoint writes before destroying the session',
  );
});

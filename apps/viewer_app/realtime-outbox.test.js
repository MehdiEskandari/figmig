const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Y = require('yjs');

const {
  DurableRealtimeOutbox,
  MemoryRealtimeOutboxStorage,
  ResilientRealtimeOutboxStorage,
} = require('./realtime-outbox.js');

const DOC = '01234567-89ab-cdef-0123-456789abcdef';
const PAGE = 'page-1';
const IOS_MANIFEST_PATH = path.join(
  __dirname,
  '../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
);

function ids() {
  let next = 1;
  return () => `entry-${next++}`;
}

function yUpdate(text) {
  const doc = new Y.Doc();
  doc.getText('text').insert(0, text);
  return Y.encodeStateAsUpdateV2(doc);
}

function updateSharedNode(doc, nodeId, nextNode) {
  const before = Y.encodeStateVector(doc);
  doc.getMap('nodes').set(nodeId, structuredClone(nextNode));
  return Y.encodeStateAsUpdateV2(doc, before);
}

function makeOutbox(storage, options = {}) {
  return new DurableRealtimeOutbox({
    documentId: DOC,
    pageId: PAGE,
    storage,
    idFactory: options.idFactory || ids(),
    mergeUpdates: (updates) => Y.mergeUpdatesV2(updates),
    batchSize: options.batchSize || 128,
  });
}

function memoryKeyValueStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    getItem(key) { return values.has(String(key)) ? values.get(String(key)) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
  };
}

test('durable outbox restores persisted Yjs updates after a reload-shaped rebuild', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const first = makeOutbox(storage);
  await first.enqueue(yUpdate('offline edit'));

  const reloaded = makeOutbox(storage);
  const doc = new Y.Doc();
  const result = await reloaded.restore((update) => Y.applyUpdateV2(doc, update));

  assert.equal(result.restored, 1);
  assert.equal(doc.getText('text').toString(), 'offline edit');
  assert.equal(reloaded.pendingCount, 1);
});

test('entries remain pending when the transport drops before ACK', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const outbox = makeOutbox(storage);
  await outbox.enqueue(yUpdate('retain me'));

  await assert.rejects(
    outbox.flush(async () => {
      throw new Error('connection closed before ACK');
    }),
    /before ACK/,
  );

  assert.equal((await storage.list(outbox.scopeKey)).length, 1);
  assert.equal(outbox.pendingCount, 1);
  assert.equal(outbox.state, 'pending');
});

test('entries are deleted only after sendUpdate resolves from ACK_SEQ', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const acknowledged = [];
  const outbox = new DurableRealtimeOutbox({
    documentId: DOC,
    pageId: PAGE,
    storage,
    idFactory: ids(),
    mergeUpdates: (updates) => Y.mergeUpdatesV2(updates),
    onEntriesAcknowledged: (entries) => acknowledged.push(...entries),
  });
  await outbox.enqueue(yUpdate('ack me'), {
    origin: 'viewer-node',
    mutationToken: 'node-edit-1',
  });

  let releaseAck;
  const ack = new Promise((resolve) => { releaseAck = resolve; });
  const flushing = outbox.flush(() => ack);
  await Promise.resolve();
  assert.equal((await storage.list(outbox.scopeKey)).length, 1);
  assert.equal(acknowledged.length, 0);

  releaseAck({ clientSeq: 1, batchSeq: 2n });
  const result = await flushing;
  assert.equal(result.sent, 1);
  assert.equal((await storage.list(outbox.scopeKey)).length, 0);
  assert.equal(outbox.state, 'synced');
  assert.equal(acknowledged.length, 1);
  assert.equal(acknowledged[0].origin, 'viewer-node');
  assert.equal(acknowledged[0].mutationToken, 'node-edit-1');
});

test('updates added during an ACK wait are drained in the same serialized flush', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const outbox = makeOutbox(storage, { batchSize: 1 });
  await outbox.enqueue(yUpdate('first'));

  let firstAck;
  const sent = [];
  const flushing = outbox.flush(async (update) => {
    sent.push(update);
    if (sent.length === 1) {
      await new Promise((resolve) => { firstAck = resolve; });
    }
  });
  await Promise.resolve();
  await outbox.enqueue(yUpdate('second'));
  firstAck();
  await flushing;

  assert.equal(sent.length, 2);
  assert.equal(outbox.pendingCount, 0);
});

test('iOS editor commit acknowledges its stable token only after reconnect drains the latest update', { skip: !fs.existsSync(IOS_MANIFEST_PATH) && 'Optional local design not imported' }, async () => {
  const manifest = JSON.parse(fs.readFileSync(IOS_MANIFEST_PATH, 'utf8'));
  const fixtureNode = manifest.nodes.find((node) => node.id === '9:1606');
  assert.deepEqual(
    {
      id: fixtureNode?.id,
      name: fixtureNode?.name,
      type: fixtureNode?.type,
      pageId: fixtureNode?.pageId,
      parentId: fixtureNode?.parentId,
      x: fixtureNode?.x,
      width: fixtureNode?.width,
    },
    {
      id: '9:1606',
      name: 'Content',
      type: 'FRAME',
      pageId: '5:54',
      parentId: '9:1605',
      x: 13806,
      width: 273,
    },
  );

  const author = new Y.Doc();
  const baseline = updateSharedNode(author, fixtureNode.id, fixtureNode);
  const previewUpdate = updateSharedNode(author, fixtureNode.id, {
    ...fixtureNode,
    x: fixtureNode.x + 8,
  });
  const commitUpdate = updateSharedNode(author, fixtureNode.id, {
    ...fixtureNode,
    x: fixtureNode.x + 16,
  });
  const storage = new MemoryRealtimeOutboxStorage();
  const mutationToken = `viewer-node:${fixtureNode.id}:interaction-1`;
  const acknowledgedTokens = [];
  const firstSession = new DurableRealtimeOutbox({
    documentId: DOC,
    pageId: fixtureNode.pageId,
    storage,
    idFactory: ids(),
    mergeUpdates: (updates) => Y.mergeUpdatesV2(updates),
    batchSize: 1,
    onEntriesAcknowledged: (entries) => {
      acknowledgedTokens.push(...entries.map((entry) => entry.mutationToken));
    },
  });
  await firstSession.enqueue(previewUpdate, {
    origin: 'viewer-node',
    mutationToken,
  });

  let releaseFirstAck;
  let markFirstSendStarted;
  const firstSendStarted = new Promise((resolve) => { markFirstSendStarted = resolve; });
  let firstSessionSends = 0;
  const disconnectingFlush = firstSession.flush(async () => {
    firstSessionSends += 1;
    if (firstSessionSends === 1) {
      markFirstSendStarted();
      await new Promise((resolve) => { releaseFirstAck = resolve; });
      return;
    }
    throw new Error('connection closed before terminal commit ACK');
  });
  await firstSendStarted;
  await firstSession.enqueue(commitUpdate, {
    origin: 'viewer-node',
    mutationToken,
  });
  releaseFirstAck();
  await assert.rejects(disconnectingFlush, /terminal commit ACK/);

  assert.equal(firstSessionSends, 2);
  assert.deepEqual(
    acknowledgedTokens,
    [],
    'the preview ACK must not clear a token that still owns a queued terminal update',
  );
  assert.equal((await storage.list(firstSession.scopeKey)).length, 1);

  const reloadedDoc = new Y.Doc();
  Y.applyUpdateV2(reloadedDoc, baseline, 'fixture-baseline');
  Y.applyUpdateV2(reloadedDoc, previewUpdate, 'server-acked-preview');
  const reconnectSession = new DurableRealtimeOutbox({
    documentId: DOC,
    pageId: fixtureNode.pageId,
    storage,
    idFactory: ids(),
    mergeUpdates: (updates) => Y.mergeUpdatesV2(updates),
    batchSize: 1,
    onEntriesAcknowledged: (entries) => {
      acknowledgedTokens.push(...entries.map((entry) => entry.mutationToken));
    },
  });
  const restored = await reconnectSession.restore((update) => {
    Y.applyUpdateV2(reloadedDoc, update, 'outbox-restore');
  });
  assert.equal(restored.restored, 1);
  assert.equal(reloadedDoc.getMap('nodes').get(fixtureNode.id).x, fixtureNode.x + 16);

  let reconnectSends = 0;
  await reconnectSession.flush(async (update) => {
    reconnectSends += 1;
    Y.applyUpdateV2(reloadedDoc, update, 'reconnect-ack');
  });
  assert.equal(reconnectSends, 1);
  assert.deepEqual(acknowledgedTokens, [mutationToken]);
  assert.equal(reconnectSession.pendingCount, 0);
  assert.equal(reloadedDoc.getMap('nodes').get(fixtureNode.id).x, fixtureNode.x + 16);

  Y.applyUpdateV2(reloadedDoc, previewUpdate, 'stale-preview-replay');
  assert.equal(
    reloadedDoc.getMap('nodes').get(fixtureNode.id).x,
    fixtureNode.x + 16,
    'an older accepted update cannot roll the terminal local record back',
  );

  const remotePeer = new Y.Doc();
  Y.applyUpdateV2(remotePeer, Y.encodeStateAsUpdateV2(reloadedDoc), 'remote-bootstrap');
  const localVector = Y.encodeStateVector(reloadedDoc);
  updateSharedNode(remotePeer, fixtureNode.id, {
    ...remotePeer.getMap('nodes').get(fixtureNode.id),
    x: fixtureNode.x + 24,
  });
  Y.applyUpdateV2(
    reloadedDoc,
    Y.encodeStateAsUpdateV2(remotePeer, localVector),
    'causally-newer-remote',
  );
  assert.equal(
    reloadedDoc.getMap('nodes').get(fixtureNode.id).x,
    fixtureNode.x + 24,
  );
});

test('offline iOS edit undo redo restores and sends only the causal terminal record', { skip: !fs.existsSync(IOS_MANIFEST_PATH) && 'Optional local design not imported' }, async () => {
  const manifest = JSON.parse(fs.readFileSync(IOS_MANIFEST_PATH, 'utf8'));
  const fixtureNode = manifest.nodes.find((node) => node.id === '9:1606');
  const author = new Y.Doc();
  const baseline = updateSharedNode(author, fixtureNode.id, fixtureNode);
  const editedNode = { ...fixtureNode, x: fixtureNode.x + 16 };
  const editUpdate = updateSharedNode(author, fixtureNode.id, editedNode);
  const undoUpdate = updateSharedNode(author, fixtureNode.id, fixtureNode);
  const redoUpdate = updateSharedNode(author, fixtureNode.id, editedNode);
  const mutationToken = `viewer-node:${fixtureNode.id}:offline-history-1`;
  const storage = new MemoryRealtimeOutboxStorage();
  const acknowledgedTokens = [];
  const offline = new DurableRealtimeOutbox({
    documentId: DOC,
    pageId: fixtureNode.pageId,
    storage,
    idFactory: ids(),
    mergeUpdates: (updates) => Y.mergeUpdatesV2(updates),
    onEntriesAcknowledged: (entries) => {
      acknowledgedTokens.push(...entries.map((entry) => entry.mutationToken));
    },
  });
  for (const update of [editUpdate, undoUpdate, redoUpdate]) {
    await offline.enqueue(update, {
      origin: 'viewer-node',
      mutationToken,
    });
  }

  const reloadedDoc = new Y.Doc();
  Y.applyUpdateV2(reloadedDoc, baseline, 'fixture-baseline');
  const restoredRecords = [];
  reloadedDoc.getMap('nodes').observeDeep(() => {
    restoredRecords.push(structuredClone(reloadedDoc.getMap('nodes').get(fixtureNode.id)));
  });
  const restored = await offline.restore((update) => {
    Y.applyUpdateV2(reloadedDoc, update, 'offline-history-restore');
  });
  assert.equal(restored.restored, 3);
  assert.equal(restoredRecords.length, 1);
  assert.deepEqual(
    {
      x: restoredRecords[0]?.x,
      width: restoredRecords[0]?.width,
      height: restoredRecords[0]?.height,
    },
    { x: fixtureNode.x + 16, width: 273, height: 92 },
  );

  const serverDoc = new Y.Doc();
  Y.applyUpdateV2(serverDoc, baseline, 'server-baseline');
  let sends = 0;
  await offline.flush(async (update) => {
    sends += 1;
    Y.applyUpdateV2(serverDoc, update, 'reconnect');
  });
  assert.equal(sends, 1);
  assert.deepEqual(acknowledgedTokens, [mutationToken]);
  assert.equal(serverDoc.getMap('nodes').get(fixtureNode.id).x, fixtureNode.x + 16);

  const remotePeer = new Y.Doc();
  Y.applyUpdateV2(remotePeer, Y.encodeStateAsUpdateV2(serverDoc), 'remote-bootstrap');
  const serverVector = Y.encodeStateVector(serverDoc);
  updateSharedNode(remotePeer, fixtureNode.id, {
    ...remotePeer.getMap('nodes').get(fixtureNode.id),
    x: fixtureNode.x + 24,
  });
  Y.applyUpdateV2(
    serverDoc,
    Y.encodeStateAsUpdateV2(remotePeer, serverVector),
    'causally-newer-remote',
  );
  assert.equal(serverDoc.getMap('nodes').get(fixtureNode.id).x, fixtureNode.x + 24);
});

test('concurrent flush calls share one sender and do not duplicate a batch', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const outbox = makeOutbox(storage);
  await outbox.enqueue(yUpdate('once'));
  let sends = 0;
  const sender = async () => { sends += 1; };
  const first = outbox.flush(sender);
  const second = outbox.flush(sender);
  assert.equal(first, second);
  await first;
  assert.equal(sends, 1);
});

test('revision fencing quarantines rather than replays stale offline edits', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const outbox = makeOutbox(storage);
  await outbox.enqueue(yUpdate('stale local branch'));

  const result = await outbox.quarantine({
    reason: 'document-revision-changed',
    revision: 9,
  });

  assert.equal(result.quarantined, 1);
  assert.equal((await storage.list(outbox.scopeKey)).length, 0);
  const conflicts = await outbox.listConflicts();
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].revision, 9);
  assert.equal(outbox.state, 'conflict');
});

test('shared durable storage lets another tab flush the first tab pending update', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const tabA = makeOutbox(storage);
  const tabB = makeOutbox(storage);
  await tabA.enqueue(yUpdate('cross-tab'));

  let sent = 0;
  await tabB.flush(async () => { sent += 1; });
  await tabA.refresh();

  assert.equal(sent, 1);
  assert.equal(tabA.pendingCount, 0);
});

test('resilient storage falls back to volatile memory when IndexedDB fails', async () => {
  const failure = new Error('quota exceeded');
  const primary = {
    durable: true,
    async put() { throw failure; },
    async list() { throw failure; },
    async deleteMany() { throw failure; },
    async quarantine() { throw failure; },
    async listConflicts() { throw failure; },
  };
  const storage = new ResilientRealtimeOutboxStorage(primary);
  const outbox = makeOutbox(storage);
  await outbox.enqueue(yUpdate('volatile fallback'));

  assert.equal(outbox.pendingCount, 1);
  assert.equal(storage.durable, false);
  assert.match(String(storage.lastError?.message), /quota exceeded/);

  await outbox.flush(async () => {});
  assert.equal(outbox.pendingCount, 0);
  assert.equal(outbox.state, 'synced');
});

test('resilient storage retains a pending fixture mutation when healthy IndexedDB fails later', async () => {
  const primary = new MemoryRealtimeOutboxStorage();
  const durableList = primary.list.bind(primary);
  let failDurableReads = false;
  primary.list = async (key) => {
    if (failDurableReads) throw new Error('IndexedDB became unreadable');
    return durableList(key);
  };

  const storage = new ResilientRealtimeOutboxStorage(
    primary,
    new MemoryRealtimeOutboxStorage(),
  );
  const author = makeOutbox(storage);
  await author.enqueue(yUpdate('iOS Auto Layout parent 9:1606'), {
    origin: 'viewer-node',
    mutationToken: 'viewer-node:9:1606',
  });

  assert.equal((await durableList(author.scopeKey)).length, 1);
  failDurableReads = true;

  const pending = await storage.list(author.scopeKey);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].origin, 'viewer-node');
  assert.equal(pending[0].mutationToken, 'viewer-node:9:1606');

  const reloaded = makeOutbox(storage);
  const recovered = new Y.Doc();
  const result = await reloaded.restore((update) => Y.applyUpdateV2(recovered, update));
  assert.equal(result.restored, 1);
  assert.equal(recovered.getText('text').toString(), 'iOS Auto Layout parent 9:1606');
  assert.equal(storage.durable, false);
});

test('failed ACK deletion keeps the mirrored pending mutation recoverable after storage loss', async () => {
  const primary = new MemoryRealtimeOutboxStorage();
  const durableList = primary.list.bind(primary);
  const durableDeleteMany = primary.deleteMany.bind(primary);
  let failDurableReads = false;
  let failDurableDeletes = false;
  primary.list = async (key) => {
    if (failDurableReads) throw new Error('IndexedDB read failed after ACK');
    return durableList(key);
  };
  primary.deleteMany = async (entryIds) => {
    if (failDurableDeletes) throw new Error('IndexedDB ACK deletion failed');
    return durableDeleteMany(entryIds);
  };

  const storage = new ResilientRealtimeOutboxStorage(
    primary,
    new MemoryRealtimeOutboxStorage(),
  );
  const author = makeOutbox(storage);
  await author.enqueue(yUpdate('iOS Auto Layout child 9:1607'), {
    origin: 'viewer-node',
    mutationToken: 'viewer-node:9:1607',
  });

  failDurableDeletes = true;
  await assert.rejects(author.flush(async () => {}), /ACK deletion failed/);
  assert.equal(author.pendingCount, 1);

  failDurableReads = true;
  const recovered = await storage.list(author.scopeKey);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].mutationToken, 'viewer-node:9:1607');
});

test('a peer ACK reconciles another tab durable mirror without replaying stale local intent', async () => {
  const durable = new MemoryRealtimeOutboxStorage();
  const tabAStorage = new ResilientRealtimeOutboxStorage(
    durable,
    new MemoryRealtimeOutboxStorage(),
  );
  const tabBStorage = new ResilientRealtimeOutboxStorage(
    durable,
    new MemoryRealtimeOutboxStorage(),
  );
  const tabA = makeOutbox(tabAStorage);
  const tabB = makeOutbox(tabBStorage);
  await tabA.enqueue(yUpdate('peer-owned ACK for 9:1606'), {
    origin: 'viewer-node',
    mutationToken: 'viewer-node:9:1606',
  });

  let sends = 0;
  await tabB.flush(async () => { sends += 1; });
  await tabA.refresh();

  assert.equal(sends, 1);
  assert.equal(tabA.pendingCount, 0);
  assert.equal((await tabAStorage.list(tabA.scopeKey)).length, 0);
});

test('a failed durable quarantine fences only stale fixture intent across reload recovery', async () => {
  const primary = new MemoryRealtimeOutboxStorage();
  const durableQuarantine = primary.quarantine.bind(primary);
  const quarantineFenceStorage = memoryKeyValueStorage();
  let failDurableQuarantine = true;
  primary.quarantine = async (key, metadata) => {
    if (failDurableQuarantine) throw new Error('IndexedDB conflict transaction failed');
    return durableQuarantine(key, metadata);
  };

  const authorStorage = new ResilientRealtimeOutboxStorage(
    primary,
    new MemoryRealtimeOutboxStorage(),
    { quarantineFenceStorage },
  );
  const author = makeOutbox(authorStorage);
  await author.enqueue(yUpdate('stale iOS parent 9:1606'), {
    origin: 'viewer-node',
    mutationToken: 'viewer-node:9:1606',
  });

  const quarantined = await author.quarantine({
    reason: 'document-revision-changed',
    revision: 42,
  });
  assert.equal(quarantined.quarantined, 1);
  assert.equal(author.state, 'conflict');
  assert.equal(quarantineFenceStorage.length, 1);

  await primary.put({
    id: 'new-revision-entry',
    scopeKey: author.scopeKey,
    documentId: DOC,
    pageId: PAGE,
    update: yUpdate('current iOS child 9:1607'),
    createdAt: Date.now() + 1,
    origin: 'viewer-node',
    mutationToken: 'viewer-node:9:1607',
  });
  failDurableQuarantine = false;

  const reloadStorage = new ResilientRealtimeOutboxStorage(
    primary,
    new MemoryRealtimeOutboxStorage(),
    { quarantineFenceStorage },
  );
  const reloaded = makeOutbox(reloadStorage);
  const recovered = new Y.Doc();
  const restored = await reloaded.restore((update) => Y.applyUpdateV2(recovered, update));

  assert.equal(restored.restored, 1);
  assert.equal(recovered.getText('text').toString(), 'current iOS child 9:1607');
  assert.equal(quarantineFenceStorage.length, 0);
  const conflicts = await reloaded.listConflicts();
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].mutationToken, 'viewer-node:9:1606');
  assert.equal(conflicts[0].revision, 42);
});

test('viewer loads the outbox before viewer-loader and uses the correct revision fence names', () => {
  const root = path.resolve(__dirname);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const loader = fs.readFileSync(path.join(root, 'viewer-loader.js'), 'utf8');
  const outboxIndex = index.indexOf('<script src="./realtime-outbox.js"></script>');
  const loaderMatch = /<script src="\.\/viewer-loader\.js(?:\?[^"]*)?"><\/script>/.exec(index);
  const loaderIndex = loaderMatch?.index ?? -1;

  assert.ok(outboxIndex >= 0 && outboxIndex < loaderIndex);
  assert.match(loader, /currentSync\.stop\(\)/);
  assert.doesNotMatch(loader, /currentSync\.close\(\)/);
  assert.doesNotMatch(loader, /\buserClosing\b/);
  assert.doesNotMatch(loader, /\bCONNECTION\.DISCONNECTED\b/);
  assert.match(loader, /REALTIME_STATES\.DISCONNECTED/);
  const composer = fs.readFileSync(path.join(root, 'src/components/molecules/CommentsComposer.tsx'), 'utf8');
  const store = fs.readFileSync(path.join(root, 'src/features/comments/store.ts'), 'utf8');
  const domain = fs.readFileSync(path.join(root, 'viewer-app/comments-domain-controller.js'), 'utf8');
  const viewer = fs.readFileSync(path.join(root, 'viewer-app.js'), 'utf8');
  assert.match(composer, /onChange=[\s\S]*?setComposerText\(value\.value,/);
  assert.match(store, /setComposerText\(value,[\s\S]*?engine\?\.typing\(draft\.target, value\)/);
  assert.match(domain, /typing\(target, value, captured\)[\s\S]*?room\?\.setTyping\?\.\(\{[\s\S]*?previous\?\.clearTyping\?\.\(\)/);
  assert.match(viewer, /getRealtime: \(\) => window\.FigmaViewerRealtime/);
  assert.match(loader, /window\.FigmaViewerRealtime\.setTyping = \(info\) => setLocalTyping\(/);
  assert.match(loader, /window\.FigmaViewerRealtime\.clearTyping = clearLocalTyping/);
  assert.match(
    loader,
    /const handleBrowserOffline = \(\) => \{[\s\S]*?teardownPipeline\(\);[\s\S]*?REALTIME_STATES\.RECONNECTING/,
  );
  assert.match(loader, /onEntriesAcknowledged: publishAcknowledgedRealtimeMutations/);
  assert.match(loader, /figma:realtime-mutations-acknowledged/);
  assert.match(loader, /transact\(writer, originTag = 'viewer', mutationMetadata = null\)/);
  assert.match(loader, /realtimeOutbox\.enqueue\(update, \{[\s\S]*?mutationToken/);
});

test('transport batches respect byte limits and acknowledge tokens only after all complete updates', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const acknowledged = [], sent = [];
  const outbox = new DurableRealtimeOutbox({
    documentId: DOC, pageId: PAGE, storage, idFactory: ids(), maxUpdateBytes: 5,
    mergeUpdates: updates => Uint8Array.from(updates.flatMap(u => [...u])),
    onEntriesAcknowledged: entries => acknowledged.push(...entries.map(e => e.mutationToken)),
  });
  await outbox.enqueue(Uint8Array.of(1, 2, 3), { mutationToken: 'gesture' });
  await outbox.enqueue(Uint8Array.of(4, 5, 6), { mutationToken: 'gesture' });
  await outbox.enqueue(Uint8Array.of(7), { mutationToken: 'other' });
  await outbox.flush(async update => {
    assert.equal(acknowledged.length, 0);
    assert.ok(update.byteLength <= 5);
    sent.push([...update]);
  });
  assert.deepEqual(sent, [[1, 2, 3], [4, 5, 6, 7]]);
  assert.deepEqual(acknowledged, ['gesture', 'other']);
  assert.equal(await storage.count(outbox.scopeKey), 0);
});

test('oversized durable update fails before merge, preserves every entry and still restores locally', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  let merges = 0, sends = 0;
  const outbox = new DurableRealtimeOutbox({
    documentId: DOC, pageId: PAGE, storage, idFactory: ids(), maxUpdateBytes: 3,
    mergeUpdates: updates => { merges++; return Uint8Array.from(updates.flatMap(u => [...u])); },
  });
  await outbox.enqueue(Uint8Array.of(1, 2, 3, 4));
  await outbox.enqueue(Uint8Array.of(5));
  for (let i = 0; i < 3; i++) {
    await assert.rejects(outbox.flush(async () => { sends++; }), /exceeds transport limit/);
    assert.equal(outbox.state, 'pending');
    assert.equal(outbox.pendingCount, 2);
  }
  assert.equal(merges, 0); assert.equal(sends, 0);
  assert.equal(await storage.count(outbox.scopeKey), 2);
  const restored = [];
  await outbox.restore(update => restored.push(...update));
  assert.deepEqual(restored, [1, 2, 3, 4, 5]);
});

test('merge expansion shrinks the batch without dropping an entry or exceeding the transport limit', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const outbox = new DurableRealtimeOutbox({
    documentId: DOC, pageId: PAGE, storage, idFactory: ids(), maxUpdateBytes: 3,
    mergeUpdates: updates => Uint8Array.from([0, 0, ...updates.flatMap(u => [...u])]),
  });
  await outbox.enqueue(Uint8Array.of(1)); await outbox.enqueue(Uint8Array.of(2));
  const sent = [];
  await outbox.flush(async u => sent.push([...u]));
  assert.deepEqual(sent, [[1], [2]]);
  assert.equal(await storage.count(outbox.scopeKey), 0);
});

test('without a merge function flush sends every update separately before deleting it', async () => {
  const storage = new MemoryRealtimeOutboxStorage();
  const outbox = new DurableRealtimeOutbox({ documentId: DOC, pageId: PAGE, storage, idFactory: ids() });
  await outbox.enqueue(Uint8Array.of(1)); await outbox.enqueue(Uint8Array.of(2));
  const sent = [];
  await outbox.flush(async u => sent.push([...u]));
  assert.deepEqual(sent, [[1], [2]]);
});

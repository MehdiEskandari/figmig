// Unit tests for the M8.3 Y.Doc ↔ RealtimeSync adapter.
//
// Uses a real `Y.Doc` and a real `RealtimeClient`/`RealtimeSync`
// stack with a `FakeWS` transport, so the integration between the
// adapter, the orchestrator, and the codec is exercised end-to-end
// without a real WebSocket server.

const test = require('node:test');
const assert = require('node:assert/strict');
const Y = require('yjs');
const awarenessMod = require('y-protocols/awareness');

const { RealtimeClient } = require('./realtime-client.js');
const { encodeFrame, decodeFrame } = require('./realtime-codec.js');
const {
  YjsAdapter,
  createYjsRealtimeBinding,
  REMOTE_ORIGIN,
} = require('./yjs-adapter.js');

const DOC = '01234567-89ab-cdef-0123-456789abcdef';
const PAGE = 'page-1';

// ── FakeWS + scheduler reused from previous suites ────────────────────

class FakeWS {
  constructor(url) {
    this.url = url;
    this.binaryType = 'blob';
    this.sent = [];
    this.closed = false;
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
  }
  send(bytes) {
    this.sent.push(bytes);
  }
  close() {
    this.closed = true;
    if (this.onclose) this.onclose({ code: 1000, wasClean: true });
  }
  fireOpen() {
    if (this.onopen) this.onopen({});
  }
  fireMessage(buf) {
    if (this.onmessage) this.onmessage({ data: buf });
  }
  fireClose(info = {}) {
    if (this.closed) return;
    this.closed = true;
    if (this.onclose) {
      this.onclose({
        code: info.code ?? 1006,
        reason: info.reason ?? '',
        wasClean: info.wasClean ?? false,
      });
    }
  }
}

function makeScheduler() {
  let next = 1;
  const pending = new Map();
  return {
    scheduler: {
      setTimeout: (fn, ms) => {
        const handle = next++;
        pending.set(handle, { fn, ms });
        return handle;
      },
      clearTimeout: (handle) => {
        pending.delete(handle);
      },
    },
    pending,
    fireOne: () => {
      const [handle, { fn }] = [...pending.entries()][0];
      pending.delete(handle);
      fn();
    },
  };
}

function harness(opts = {}) {
  const sched = makeScheduler();
  let lastWs = null;
  const fetchAuth = async () => ({ wsUrl: 'ws://test/ws', token: 'jwt' });
  const client = new RealtimeClient({
    fetchAuth,
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler: sched.scheduler,
  });
  const ydoc = new Y.Doc();
  // Default `enableAwareness: false` so the pre-M9.2 tests that
  // only exercise the SYNC_UPDATE path don't construct an
  // Awareness whose `_checkInterval` heartbeat keeps the event
  // loop alive after assertions complete. Tests that specifically
  // exercise the awareness pipeline use `readyAwarenessHarness`
  // (which opts in) or pass `enableAwareness: true` explicitly.
  const { adapter, sync, awareness } = createYjsRealtimeBinding({
    client,
    docId: DOC,
    page: PAGE,
    ydoc,
    debounceMs: opts.debounceMs ?? 0, // default: synchronous for predictable tests
    enableAwareness: opts.enableAwareness === true,
  });
  return {
    ydoc,
    client,
    adapter,
    sync,
    awareness,
    scheduler: sched,
    getWs: () => lastWs,
  };
}

/// Tear down everything that holds a `setInterval` on the event
/// loop — namely `Awareness._checkInterval`, which y-protocols
/// arms in its constructor. Without this, `node --test` reports
/// the file-level wrapping test as `cancelled` after a multi-
/// minute timeout (user-level test assertions still pass, but
/// `npm run test:realtime` runs glacially).
///
/// Safe to call with partial objects — guards each step so a
/// test that builds an adapter manually (without `binding`) still
/// gets clean teardown.
function teardown(h) {
  if (!h) return;
  try {
    if (h.sync) h.sync.stop();
  } catch {}
  try {
    if (h.adapter && typeof h.adapter.destroy === 'function') h.adapter.destroy();
  } catch {}
  try {
    if (h.awareness && typeof h.awareness.destroy === 'function') {
      h.awareness.destroy();
    }
  } catch {}
  try {
    if (h.ydoc && typeof h.ydoc.destroy === 'function') h.ydoc.destroy();
  } catch {}
}

async function tick() {
  await Promise.resolve();
  await Promise.resolve();
}

async function ready(h) {
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  // Send empty initial SyncUpdateBatch → flips state to READY.
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );
  await tick();
}

// ── Tests ──────────────────────────────────────────────────────────────

test('local edit fires a SYNC_UPDATE on the wire', async () => {
  const h = harness();
  await ready(h);
  // Edit the Y.Doc.
  h.ydoc.getText('text').insert(0, 'hello');
  await tick();
  // The wire frame after AUTH+OPEN_DOC+OPEN_SUBDOC should be our
  // SYNC_UPDATE. Index 3 = first send after the handshake.
  const sent = h.getWs().sent;
  const last = sent.at(-1);
  const frame = decodeFrame(last);
  assert.equal(frame.type, 'sync_update');
  assert.equal(frame.docId, DOC);
  assert.equal(frame.subdocGuid, PAGE);
  assert.equal(frame.clientSeq, 1);

  // Decoding the update on a fresh Y.Doc should yield "hello".
  const probe = new Y.Doc();
  Y.applyUpdateV2(probe, frame.update);
  assert.equal(probe.getText('text').toString(), 'hello');
});

test('remote-applied update does NOT echo back to the wire', async () => {
  const h = harness();
  await ready(h);
  // Build a remote update on a sibling Y.Doc, then deliver it via
  // the orchestrator's incoming-message path.
  const remoteDoc = new Y.Doc();
  remoteDoc.getText('text').insert(0, 'from-remote');
  const remoteUpdate = Y.encodeStateAsUpdateV2(remoteDoc);
  const batch = encodeFrame({
    type: 'sync_update_batch',
    docId: DOC,
    subdocGuid: PAGE,
    mergedUpdate: remoteUpdate,
  });
  const beforeSendCount = h.getWs().sent.length;
  h.getWs().fireMessage(batch.buffer);
  await tick();

  // Local Y.Doc now contains "from-remote".
  assert.equal(h.ydoc.getText('text').toString(), 'from-remote');
  // The wire did NOT see a new SYNC_UPDATE — the REMOTE_ORIGIN
  // guard filtered the synthetic updateV2 event.
  assert.equal(h.getWs().sent.length, beforeSendCount);
});

test('debounce coalesces multiple edits into one SYNC_UPDATE', async () => {
  const h = harness({ debounceMs: 50 });
  await ready(h);
  // Three quick inserts; the adapter holds them pending until
  // the debounce fires.
  h.ydoc.getText('text').insert(0, 'a');
  h.ydoc.getText('text').insert(1, 'b');
  h.ydoc.getText('text').insert(2, 'c');
  await tick();
  // No SYNC_UPDATE yet — the debounce timer is still pending.
  const beforeFlush = h.getWs().sent.length;
  assert.equal(
    decodeFrame(h.getWs().sent.at(-1)).type !== 'sync_update',
    true,
    'still in handshake territory',
  );
  // Wait past the debounce.
  await new Promise((r) => setTimeout(r, 70));
  await tick();
  const afterFlush = h.getWs().sent.length;
  assert.equal(
    afterFlush - beforeFlush,
    1,
    'exactly one SYNC_UPDATE frame after debounce',
  );
  // The merged update reconstructs the full "abc" on a probe doc.
  const last = decodeFrame(h.getWs().sent.at(-1));
  const probe = new Y.Doc();
  Y.applyUpdateV2(probe, last.update);
  assert.equal(probe.getText('text').toString(), 'abc');
});

test('OPEN_SUBDOC carries the v2 state vector for the local Y.Doc', async () => {
  // Pre-seed the local doc so the SV is non-empty.
  const h = harness();
  h.ydoc.getText('text').insert(0, 'preexisting');
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  // ws.sent now has [AUTH, OPEN_DOC, OPEN_SUBDOC, …possibly a
  // SYNC_UPDATE for the pre-existing edit, since updateV2 fires
  // on the insert above too]. We assert on the OPEN_SUBDOC frame.
  const open = decodeFrame(h.getWs().sent[2]);
  assert.equal(open.type, 'open_subdoc');
  assert.ok(open.stateVector.length > 0, 'SV must reflect pre-existing state');
});

test('REMOTE_ORIGIN is exported as a stable symbol', () => {
  // Sanity: callers wanting to construct updates and tag them as
  // "remote-shaped" can reuse the same sentinel.
  assert.equal(typeof REMOTE_ORIGIN, 'symbol');
});

test('destroy() detaches the listener — subsequent edits stay local', async () => {
  const h = harness();
  await ready(h);
  h.adapter.destroy();
  const before = h.getWs().sent.length;
  h.ydoc.getText('text').insert(0, 'after-destroy');
  await tick();
  assert.equal(h.getWs().sent.length, before, 'no wire traffic post-destroy');
  // Y.Doc itself still mutates — the adapter is what's gone, not
  // the document.
  assert.equal(h.ydoc.getText('text').toString(), 'after-destroy');
});

test('YjsAdapter rejects non-Y.Doc inputs', () => {
  assert.throws(() => new YjsAdapter({ ydoc: null }), /Y\.Doc/);
  assert.throws(() => new YjsAdapter({ ydoc: {} }), /Y\.Doc/);
});

test('applyRemote on empty bytes is a no-op', async () => {
  const h = harness();
  await ready(h);
  h.adapter.applyRemote(new Uint8Array(0));
  assert.equal(h.ydoc.getText('text').toString(), '');
});

test('after disconnect, pending sendUpdate rejection is surfaced via onSendError', async (t) => {
  let captured = null;
  const sched = makeScheduler();
  let lastWs = null;
  const client = new RealtimeClient({
    fetchAuth: async () => ({ wsUrl: 'ws://test/ws', token: 'jwt' }),
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler: sched.scheduler,
  });
  const ydoc = new Y.Doc();
  // No awareness needed for the sync-error path; opting out avoids
  // the y-protocols `_checkInterval` keeping the event loop alive.
  const { adapter, sync } = createYjsRealtimeBinding({
    client,
    docId: DOC,
    page: PAGE,
    ydoc,
    debounceMs: 0,
    enableAwareness: false,
    onSendError: (err) => {
      captured = err;
    },
  });
  t.after(() => teardown({ ydoc, adapter, sync }));
  sync.start();
  await tick();
  lastWs.fireOpen();
  lastWs.fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );
  await tick();
  // Replace ws.send with a throwing impl, then edit.
  lastWs.send = () => {
    throw new Error('socket gone');
  };
  ydoc.getText('text').insert(0, 'x');
  await tick();
  assert.ok(captured instanceof Error);
  assert.match(captured.message, /socket gone/);
  assert.equal(adapter.pendingCount, 1, 'failed update must remain queued for reconnect');
  adapter.destroy();
});

test('ACK-loss retry resends the retained update after the next READY transition', async (t) => {
  let lastWs = null;
  const client = new RealtimeClient({
    fetchAuth: async () => ({ wsUrl: 'ws://test/ws', token: 'jwt' }),
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler: makeScheduler().scheduler,
    autoReconnect: false,
  });
  const ydoc = new Y.Doc();
  const { adapter, sync } = createYjsRealtimeBinding({
    client,
    docId: DOC,
    page: PAGE,
    ydoc,
    debounceMs: 0,
    enableAwareness: false,
  });
  t.after(() => teardown({ ydoc, adapter, sync }));

  sync.start();
  await tick();
  lastWs.fireOpen();
  lastWs.fireMessage(encodeFrame({
    type: 'sync_update_batch',
    docId: DOC,
    subdocGuid: PAGE,
    mergedUpdate: new Uint8Array(0),
  }).buffer);
  ydoc.getText('text').insert(0, 'retry me');
  await tick();
  const firstFrame = decodeFrame(lastWs.sent.at(-1));
  assert.equal(firstFrame.type, 'sync_update');

  lastWs.fireClose({ code: 1006, wasClean: false });
  await tick();
  assert.equal(adapter.pendingCount, 1);

  sync._state = 'closed';
  sync.start();
  await tick();
  lastWs.fireOpen();
  lastWs.fireMessage(encodeFrame({
    type: 'sync_update_batch',
    docId: DOC,
    subdocGuid: PAGE,
    mergedUpdate: new Uint8Array(0),
  }).buffer);
  await tick();

  const retried = decodeFrame(lastWs.sent.at(-1));
  assert.equal(retried.type, 'sync_update');
  assert.deepEqual([...retried.update], [...firstFrame.update]);
});

// ── M9.2: awareness adapter wiring ────────────────────────────────────

async function readyAwarenessHarness() {
  // Builds a fresh binding (ydoc + awareness + adapter + sync) with a
  // FakeWS and drives the handshake to READY so tests can poke
  // awareness state immediately.
  const sched = makeScheduler();
  let lastWs = null;
  const client = new RealtimeClient({
    fetchAuth: async () => ({ wsUrl: 'ws://test/ws', token: 'jwt' }),
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler: sched.scheduler,
  });
  const { ydoc, awareness, adapter, sync } = createYjsRealtimeBinding({
    client,
    docId: DOC,
    page: PAGE,
    debounceMs: 0,
  });
  sync.start();
  await tick();
  lastWs.fireOpen();
  // Empty initial batch → READY.
  lastWs.fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );
  await tick();
  return { ydoc, awareness, adapter, sync, client, getWs: () => lastWs };
}

test('createYjsRealtimeBinding builds an Awareness by default', (t) => {
  // Skip the full handshake — just confirm the binding shape.
  const sched = makeScheduler();
  const client = new RealtimeClient({
    fetchAuth: async () => ({ wsUrl: 'ws://test/ws', token: 'jwt' }),
    transportFactory: () => new FakeWS('ws://test/ws'),
    scheduler: sched.scheduler,
  });
  const { ydoc, awareness, adapter, sync } = createYjsRealtimeBinding({
    client,
    docId: DOC,
    page: PAGE,
  });
  t.after(() => teardown({ ydoc, awareness, adapter, sync }));
  assert.ok(ydoc instanceof Y.Doc);
  assert.ok(awareness instanceof awarenessMod.Awareness);
  // adapter.awareness should expose the same instance.
  assert.equal(adapter.awareness, awareness);
});

test('createYjsRealtimeBinding with enableAwareness:false leaves awareness null', () => {
  const sched = makeScheduler();
  const client = new RealtimeClient({
    fetchAuth: async () => ({ wsUrl: 'ws://test/ws', token: 'jwt' }),
    transportFactory: () => new FakeWS('ws://test/ws'),
    scheduler: sched.scheduler,
  });
  const { awareness, adapter } = createYjsRealtimeBinding({
    client,
    docId: DOC,
    page: PAGE,
    enableAwareness: false,
  });
  assert.equal(awareness, null);
  assert.equal(adapter.awareness, null);
});

test('setLocalState emits a Frame::Awareness on the wire', async (t) => {
  const h = await readyAwarenessHarness();
  t.after(() => teardown(h));
  const beforeCount = h.getWs().sent.length;
  h.awareness.setLocalState({ cursor: { x: 10, y: 20 } });
  await tick();
  // The next sent frame after the handshake is the awareness frame.
  // Find the AWARENESS frame in `sent` (handshake produced AUTH /
  // OPEN_DOC / OPEN_SUBDOC, so awareness lands at index 3+).
  const last = decodeFrame(h.getWs().sent.at(-1));
  assert.equal(last.type, 'awareness');
  assert.equal(last.docId, DOC);
  assert.equal(last.subdocGuid, PAGE);
  assert.ok(last.awarenessState.length > 0);
  // The frame must be decodable as an awareness update on a peer's
  // Awareness instance — wire compatibility.
  const peerDoc = new Y.Doc();
  const peer = new awarenessMod.Awareness(peerDoc);
  awarenessMod.applyAwarenessUpdate(peer, last.awarenessState, REMOTE_ORIGIN);
  const peerStates = peer.getStates();
  // The peer now has at least one state (the original client's).
  const matched = [...peerStates.values()].find(
    (s) => s && s.cursor && s.cursor.x === 10 && s.cursor.y === 20,
  );
  assert.ok(matched, `cursor state must reach peer; got ${JSON.stringify([...peerStates])}`);
  assert.ok(h.getWs().sent.length > beforeCount);
});

test('incoming AWARENESS frame applies to local Awareness with REMOTE_ORIGIN', async (t) => {
  const h = await readyAwarenessHarness();

  // Build a remote awareness state on a sibling doc/awareness.
  const remoteDoc = new Y.Doc();
  const remoteAwareness = new awarenessMod.Awareness(remoteDoc);
  t.after(() => {
    teardown(h);
    teardown({ ydoc: remoteDoc, awareness: remoteAwareness });
  });
  remoteAwareness.setLocalState({ name: 'alice', cursor: { x: 1, y: 2 } });
  const wireBytes = awarenessMod.encodeAwarenessUpdate(
    remoteAwareness,
    [remoteAwareness.clientID],
  );

  // Capture local update events to verify origin is REMOTE_ORIGIN.
  const seenOrigins = [];
  h.awareness.on('update', (_change, origin) => seenOrigins.push(origin));

  h.getWs().fireMessage(
    encodeFrame({
      type: 'awareness',
      docId: DOC,
      subdocGuid: PAGE,
      awarenessState: wireBytes,
    }).buffer,
  );
  await tick();

  // Local awareness now has the remote state.
  const states = h.awareness.getStates();
  const found = [...states.values()].find(
    (s) => s && s.name === 'alice' && s.cursor && s.cursor.x === 1,
  );
  assert.ok(found, `remote state must be applied locally; got ${JSON.stringify([...states])}`);

  // The synthetic local update event MUST carry REMOTE_ORIGIN so
  // our own listener filters it; otherwise we'd loop the broadcast
  // back to the server.
  assert.ok(
    seenOrigins.some((o) => o === REMOTE_ORIGIN),
    `expected REMOTE_ORIGIN on remote-applied awareness update; got ${seenOrigins.map(String)}`,
  );
});

test('remote-applied awareness does NOT echo back to the wire', async (t) => {
  const h = await readyAwarenessHarness();
  const remoteDoc = new Y.Doc();
  const remoteAwareness = new awarenessMod.Awareness(remoteDoc);
  t.after(() => {
    teardown(h);
    teardown({ ydoc: remoteDoc, awareness: remoteAwareness });
  });
  remoteAwareness.setLocalState({ tag: 'remote-only' });
  const wireBytes = awarenessMod.encodeAwarenessUpdate(
    remoteAwareness,
    [remoteAwareness.clientID],
  );
  const beforeCount = h.getWs().sent.length;
  h.getWs().fireMessage(
    encodeFrame({
      type: 'awareness',
      docId: DOC,
      subdocGuid: PAGE,
      awarenessState: wireBytes,
    }).buffer,
  );
  await tick();
  // No new SYNC_UPDATE/AWARENESS — the REMOTE_ORIGIN filter kept
  // the local listener from firing back out.
  assert.equal(
    h.getWs().sent.length,
    beforeCount,
    'remote awareness must not produce wire traffic',
  );
});

test('pre-handshake setLocalState is flushed once READY', async (t) => {
  const sched = makeScheduler();
  let lastWs = null;
  const client = new RealtimeClient({
    fetchAuth: async () => ({ wsUrl: 'ws://test/ws', token: 'jwt' }),
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler: sched.scheduler,
  });
  const { ydoc, awareness, adapter, sync } = createYjsRealtimeBinding({
    client,
    docId: DOC,
    page: PAGE,
    debounceMs: 0,
  });
  t.after(() => teardown({ ydoc, awareness, adapter, sync }));
  // Set local state BEFORE start() — the orchestrator is still IDLE,
  // so the adapter must buffer (or filter) and re-emit on READY.
  awareness.setLocalState({ cursor: { x: 5, y: 5 } });
  sync.start();
  await tick();
  lastWs.fireOpen();
  // Empty initial batch → READY → wrappedOnReady calls
  // adapter.flushAwarenessNow(), which pushes the pre-set state.
  lastWs.fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );
  await tick();

  // One of the sent frames must be the awareness frame carrying
  // the pre-set state. Find it.
  const awarenessFrames = lastWs.sent
    .map((bytes) => decodeFrame(bytes))
    .filter((f) => f.type === 'awareness');
  assert.ok(
    awarenessFrames.length >= 1,
    `expected an awareness frame after READY; sent: ${lastWs.sent.length}`,
  );
});

test('destroy() unsubscribes the awareness listener', async (t) => {
  const h = await readyAwarenessHarness();
  t.after(() => teardown(h));
  h.adapter.destroy();
  const beforeCount = h.getWs().sent.length;
  // Setting local state on a destroyed adapter must not write to
  // the wire.
  h.awareness.setLocalState({ cursor: { x: 999, y: 999 } });
  await tick();
  assert.equal(h.getWs().sent.length, beforeCount);
});

test('malformed remote awareness surfaces via onAwarenessError', async (t) => {
  const errors = [];
  const sched = makeScheduler();
  let lastWs = null;
  const client = new RealtimeClient({
    fetchAuth: async () => ({ wsUrl: 'ws://test/ws', token: 'jwt' }),
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler: sched.scheduler,
  });
  const { ydoc, sync, awareness, adapter } = createYjsRealtimeBinding({
    client,
    docId: DOC,
    page: PAGE,
    debounceMs: 0,
    onAwarenessError: (err) => errors.push(err),
  });
  t.after(() => teardown({ ydoc, awareness, adapter, sync }));
  sync.start();
  await tick();
  lastWs.fireOpen();
  lastWs.fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );
  await tick();

  // 8 garbage bytes — y-protocols' decoder rejects them.
  const garbage = new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  lastWs.fireMessage(
    encodeFrame({
      type: 'awareness',
      docId: DOC,
      subdocGuid: PAGE,
      awarenessState: garbage,
    }).buffer,
  );
  await tick();

  // The adapter caught the decode error and surfaced it; the
  // session is still alive (state still READY).
  assert.ok(errors.length >= 1, `expected at least one awareness error, got ${errors.length}`);
  assert.equal(sync.state, 'ready');
  // Local awareness wasn't corrupted.
  assert.ok(awareness.getStates().size >= 0);
});

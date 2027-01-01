// Tests for the M8.2 RealtimeSync orchestrator.
//
// Drives the orchestrator with a fake transport: each test pumps
// frames through the codec, observes outbound bytes the
// orchestrator hands to `client.send`, and asserts the state
// machine + callback choreography.

const test = require('node:test');
const assert = require('node:assert/strict');

const { RealtimeClient } = require('./realtime-client.js');
const {
  encodeFrame,
  decodeFrame,
  FrameType,
} = require('./realtime-codec.js');
const { RealtimeSync, STATE, MigrateNotice } = require('./realtime-sync.js');

const DOC = '01234567-89ab-cdef-0123-456789abcdef';
const WORKSPACE = '11234567-89ab-cdef-0123-456789abcdef';
const PAGE = 'page-1';

// ── Fake WebSocket + manual scheduler reused from M8.1 ────────────────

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
  close(code, reason) {
    if (this.closed) return;
    this.closed = true;
    if (this.onclose)
      this.onclose({ code: code || 1000, reason, wasClean: true });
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
    if (this.onclose)
      this.onclose({
        code: info.code ?? 1006,
        reason: info.reason ?? '',
        wasClean: info.wasClean ?? false,
      });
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

function fixtureAuth({ wsUrl = 'ws://test/ws', token = 'jwt-token' } = {}) {
  return async () => ({ wsUrl, token });
}

/// Build a freshly-wired RealtimeClient + RealtimeSync pair backed
/// by a recording FakeWS. Returns hooks tests can poke.
function harness(opts = {}) {
  const sched = makeScheduler();
  let lastWs = null;
  const seenUpdates = [];
  const seenAwareness = [];
  const seenFrames = [];
  const seenDocEvents = [];
  const seenMemberEvents = [];
  const seenMigrations = [];
  const seenSessionStatuses = [];
  const errors = [];
  const closes = [];
  let readyCount = 0;
  const client = new RealtimeClient({
    fetchAuth: fixtureAuth(opts.auth),
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler: sched.scheduler,
  });
  const sync = new RealtimeSync({
    client,
    docId: DOC,
    page: PAGE,
    applyUpdate: (bytes) => seenUpdates.push(bytes),
    getStateVector: opts.getStateVector,
    onReady: () => {
      readyCount += 1;
    },
    onError: (e) => errors.push(e),
    onClose: (info) => closes.push(info),
    onAwareness: (bytes) => seenAwareness.push(bytes),
    onDocEvent: (bytes) => seenDocEvents.push(bytes),
    onMemberEvent: (bytes, workspaceId) => seenMemberEvents.push({ bytes, workspaceId }),
    onMigrate: opts.hostOwnsMigrate
      ? (notice) => seenMigrations.push(notice)
      : undefined,
    onSessionStatus: (status) => seenSessionStatuses.push(status),
    onFrame: (frame) => seenFrames.push(frame),
  });
  return {
    sync,
    client,
    scheduler: sched,
    getWs: () => lastWs,
    seenUpdates,
    seenAwareness,
    seenFrames,
    seenDocEvents,
    seenMemberEvents,
    seenMigrations,
    seenSessionStatuses,
    errors,
    closes,
    readyCount: () => readyCount,
  };
}

async function tick() {
  await Promise.resolve();
  await Promise.resolve();
}

// ── Lifecycle: AUTH → OPEN_DOC → OPEN_SUBDOC → READY ──────────────────

test('start() walks the handshake then becomes READY on first batch', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  // Pre-fireOpen the FakeWS has nothing on the wire — AUTH is
  // sent from the transport's onopen handler.
  let ws = h.getWs();
  assert.equal(ws.sent.length, 0);
  ws.fireOpen();
  // After open: transport sends AUTH; orchestrator then sends
  // OPEN_DOC + OPEN_SUBDOC + the Figma-compatible 200-cursor
  // awareness subscription.
  assert.equal(ws.sent.length, 4);
  assert.equal(ws.sent[0][1], FrameType.AUTH);
  const second = decodeFrame(ws.sent[1]);
  const third = decodeFrame(ws.sent[2]);
  assert.equal(second.type, 'open_doc');
  assert.equal(second.docId, DOC);
  assert.equal(third.type, 'open_subdoc');
  assert.equal(third.subdocGuid, PAGE);
  assert.equal(third.stateVector.length, 0);
  const fourth = decodeFrame(ws.sent[3]);
  assert.equal(fourth.type, 'subscribe_awareness');
  assert.equal(fourth.maxOthers, 200);
  assert.equal(h.sync.state, STATE.OPENING_DOC);

  // Server sends back the initial SyncUpdateBatch (the M6.5 catch-up).
  const batch = encodeFrame({
    type: 'sync_update_batch',
    docId: DOC,
    subdocGuid: PAGE,
    mergedUpdate: new Uint8Array([1, 2, 3]),
  });
  ws.fireMessage(batch.buffer);
  assert.equal(h.sync.state, STATE.READY);
  assert.equal(h.readyCount(), 1);
  assert.equal(h.seenUpdates.length, 1);
  assert.deepEqual([...h.seenUpdates[0]], [1, 2, 3]);
});

test('OPEN_SUBDOC carries the client-supplied state vector', async () => {
  const sv = new Uint8Array([0xaa, 0xbb]);
  const h = harness({ getStateVector: () => sv });
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  const open = decodeFrame(h.getWs().sent[2]);
  assert.deepEqual([...open.stateVector], [0xaa, 0xbb]);
});

test('document revision events reach the collaboration-safety callback', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  const payload = new TextEncoder().encode(JSON.stringify({
    kind: 'version_restored', revision: 9, reload_required: true,
  }));
  h.getWs().fireMessage(encodeFrame({
    type: 'doc_event', docId: DOC, payload,
  }).buffer);
  assert.equal(h.seenDocEvents.length, 1);
  assert.deepEqual([...h.seenDocEvents[0]], [...payload]);
});

test('workspace membership events reach the authorization callback', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  const payload = new TextEncoder().encode(JSON.stringify({
    kind: 'role_changed', workspace_id: WORKSPACE, role: 'viewer',
  }));
  h.getWs().fireMessage(encodeFrame({
    type: 'member_event', workspaceId: WORKSPACE, payload,
  }).buffer);
  assert.equal(h.seenMemberEvents.length, 1);
  assert.equal(h.seenMemberEvents[0].workspaceId, WORKSPACE);
  assert.deepEqual([...h.seenMemberEvents[0].bytes], [...payload]);
});

test('empty SyncUpdateBatch (M6.5 fast path) still flips state to READY', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  const batch = encodeFrame({
    type: 'sync_update_batch',
    docId: DOC,
    subdocGuid: PAGE,
    mergedUpdate: new Uint8Array(0),
  });
  h.getWs().fireMessage(batch.buffer);
  assert.equal(h.sync.state, STATE.READY);
  assert.equal(h.seenUpdates.length, 0); // applyUpdate skipped for empty
  assert.equal(h.readyCount(), 1);
});

test('SESSION_STATUS view mode is surfaced and blocks CRDT writes', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  h.getWs().fireMessage(encodeFrame({
    type: 'session_status',
    mode: 'view',
    role: 'editor',
    reason: 'editor_limit',
    participants: 201,
    editors: 200,
    documentRevision: 41n,
  }).buffer);
  assert.equal(h.seenSessionStatuses.length, 1);
  assert.equal(h.sync.sessionStatus.mode, 'view');
  assert.equal(h.sync.sessionStatus.documentRevision, 41);

  h.getWs().fireMessage(encodeFrame({
    type: 'sync_update_batch',
    docId: DOC,
    subdocGuid: PAGE,
    mergedUpdate: new Uint8Array(0),
  }).buffer);
  assert.equal(h.sync.state, STATE.READY);
  assert.throws(
    () => h.sync.sendUpdate(new Uint8Array([1])),
    /read-only/,
  );
});

test('SESSION_STATUS static mode stops the live state machine', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  h.getWs().fireMessage(encodeFrame({
    type: 'session_status',
    mode: 'static',
    role: 'viewer',
    reason: 'participant_limit',
    participants: 500,
    editors: 200,
    documentRevision: 41n,
  }).buffer);
  assert.equal(h.sync.state, STATE.STATIC);
  assert.equal(h.sync.sessionStatus.reason, 'participant_limit');
});

// ── Local updates ─────────────────────────────────────────────────────

test('sendUpdate() encodes SYNC_UPDATE and resolves on ACK_SEQ', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  // Reach READY.
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );

  const update = new Uint8Array([42, 43, 44]);
  const pending = h.sync.sendUpdate(update);
  // Frame was sent on the wire.
  const sent = h.getWs().sent.at(-1);
  const decoded = decodeFrame(sent);
  assert.equal(decoded.type, 'sync_update');
  assert.equal(decoded.docId, DOC);
  assert.equal(decoded.subdocGuid, PAGE);
  assert.deepEqual([...decoded.update], [42, 43, 44]);
  assert.equal(decoded.clientSeq, 1);

  // Server ACKs.
  h.getWs().fireMessage(
    encodeFrame({
      type: 'ack_seq',
      docId: DOC,
      subdocGuid: PAGE,
      clientId: 7n,
      clientSeq: 1,
      batchSeq: 42n,
    }).buffer,
  );
  const ack = await pending;
  assert.equal(ack.clientSeq, 1);
  assert.equal(ack.batchSeq, 42n);
});

test('sendUpdate() before READY throws synchronously', () => {
  const h = harness();
  assert.throws(
    () => h.sync.sendUpdate(new Uint8Array([1])),
    /not ready/,
  );
});

test('sendUpdate() rejects on transport send failure', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );
  // Replace the WS send with a throwing one to simulate a network
  // error mid-send.
  h.getWs().send = () => {
    throw new Error('socket gone');
  };
  await assert.rejects(
    () => h.sync.sendUpdate(new Uint8Array([1])),
    /socket gone/,
  );
});

test('stop() rejects in-flight sendUpdate promises', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );
  const pending = h.sync.sendUpdate(new Uint8Array([1]));
  h.sync.stop();
  await assert.rejects(() => pending, /sync stopped/);
  assert.equal(h.sync.state, STATE.CLOSED);
});

// ── Server-side frames ────────────────────────────────────────────────

test('SYNC_UPDATE_BATCH for the wrong doc surfaces as error', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  const wrongDoc = 'fedcba98-7654-3210-fedc-ba9876543210';
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: wrongDoc,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array([1]),
    }).buffer,
  );
  assert.equal(h.errors.length, 1);
  assert.match(h.errors[0].message, /unexpected doc\/page/);
  assert.notEqual(h.sync.state, STATE.READY);
});

test('ERROR frame is surfaced to onError with the wire code', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  h.getWs().fireMessage(
    encodeFrame({
      type: 'error',
      code: 4029,
      msg: 'user-wide sync rate',
    }).buffer,
  );
  assert.equal(h.errors.length, 1);
  assert.equal(h.errors[0].code, 4029);
  assert.match(h.errors[0].message, /4029/);
});

// ── MIGRATE ───────────────────────────────────────────────────────────

test('MIGRATE: disconnect → reconnect → re-handshake on new transport', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  let ws1 = h.getWs();
  ws1.fireOpen();
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );

  // Server emits MIGRATE.
  ws1.fireMessage(
    encodeFrame({
      type: 'migrate',
      newUrl: 'ws://b/ws',
      nodeId: 'node-b',
      token: '',
    }).buffer,
  );
  // onError received a MigrateNotice — callers can distinguish
  // routing churn from real errors via `instanceof`.
  assert.ok(h.errors.some((e) => e instanceof MigrateNotice));
  // MIGRATE calls disconnect+connect synchronously. After one
  // microtask flush, fetchAuth has resolved and a fresh FakeWS
  // exists. No setTimeout-based retry is needed — the migrate
  // path connects immediately, not after backoff.
  await tick();
  const ws2 = h.getWs();
  assert.notEqual(ws1, ws2);
  // Before fireOpen the new WS has nothing on the wire; after
  // fireOpen the transport sends AUTH and the orchestrator
  // walks the handshake again.
  assert.equal(ws2.sent.length, 0);
  ws2.fireOpen();
  assert.equal(ws2.sent.length, 4);
  assert.equal(ws2.sent[0][1], FrameType.AUTH);
  assert.equal(decodeFrame(ws2.sent[1]).type, 'open_doc');
  assert.equal(decodeFrame(ws2.sent[2]).type, 'open_subdoc');
  assert.equal(decodeFrame(ws2.sent[3]).type, 'subscribe_awareness');
});

test('MIGRATE delegates fresh session minting to a host callback when installed', async () => {
  const h = harness({ hostOwnsMigrate: true });
  h.sync.start();
  await tick();
  const ws1 = h.getWs();
  ws1.fireOpen();
  ws1.fireMessage(encodeFrame({
    type: 'sync_update_batch',
    docId: DOC,
    subdocGuid: PAGE,
    mergedUpdate: new Uint8Array(0),
  }).buffer);

  ws1.fireMessage(encodeFrame({
    type: 'migrate',
    newUrl: '',
    nodeId: '',
    token: '',
  }).buffer);
  await tick();

  assert.equal(h.seenMigrations.length, 1);
  assert.ok(h.seenMigrations[0] instanceof MigrateNotice);
  assert.equal(h.getWs(), ws1, 'sync must not reconnect with its stale token');
  assert.equal(h.sync.state, STATE.MIGRATING);
});

test('MIGRATE rejects all pending sendUpdate promises', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );
  const a = h.sync.sendUpdate(new Uint8Array([1]));
  const b = h.sync.sendUpdate(new Uint8Array([2]));
  h.getWs().fireMessage(
    encodeFrame({
      type: 'migrate',
      newUrl: 'ws://b/ws',
      nodeId: 'node-b',
      token: '',
    }).buffer,
  );
  await assert.rejects(() => a, /migrating/);
  await assert.rejects(() => b, /migrating/);
});

// ── Malformed frame on the wire ───────────────────────────────────────

test('decode failure on incoming bytes surfaces as error, not a crash', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  // Two bytes that don't parse as a valid frame header.
  const bad = new Uint8Array([0x99, 0xee]);
  h.getWs().fireMessage(bad.buffer);
  assert.equal(h.errors.length, 1);
  assert.match(h.errors[0].message, /protocol version/);
});

// ── M9.1: awareness inbound + outbound ────────────────────────────────

test('AWARENESS frame for our doc/page lands in onAwareness', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  // Reach READY first.
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );

  const payload = new Uint8Array([0x01, 0x42, 0x99]);
  h.getWs().fireMessage(
    encodeFrame({
      type: 'awareness',
      docId: DOC,
      subdocGuid: PAGE,
      awarenessState: payload,
    }).buffer,
  );
  assert.equal(h.seenAwareness.length, 1);
  assert.deepEqual([...h.seenAwareness[0]], [0x01, 0x42, 0x99]);
});

test('PONG frame lands in onFrame so hosts can refresh liveness', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();

  h.getWs().fireMessage(encodeFrame({ type: 'pong' }).buffer);

  assert.equal(h.seenFrames.length, 1);
  assert.equal(h.seenFrames[0].type, 'pong');
  assert.equal(h.seenAwareness.length, 0);
  assert.equal(h.seenUpdates.length, 0);
  assert.equal(h.errors.length, 0);
});

test('AWARENESS for a different page is silently ignored', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );

  h.getWs().fireMessage(
    encodeFrame({
      type: 'awareness',
      docId: DOC,
      subdocGuid: 'some-other-page',
      awarenessState: new Uint8Array([1, 2, 3]),
    }).buffer,
  );
  // No onAwareness call. Also no error — wrong-page awareness is
  // a quiet drop, not a protocol violation.
  assert.equal(h.seenAwareness.length, 0);
  assert.equal(h.errors.length, 0);
});

test('sendAwareness encodes a Frame::Awareness with the right doc/page', async () => {
  const h = harness();
  h.sync.start();
  await tick();
  h.getWs().fireOpen();
  h.getWs().fireMessage(
    encodeFrame({
      type: 'sync_update_batch',
      docId: DOC,
      subdocGuid: PAGE,
      mergedUpdate: new Uint8Array(0),
    }).buffer,
  );

  const payload = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]);
  h.sync.sendAwareness(payload);
  const last = decodeFrame(h.getWs().sent.at(-1));
  assert.equal(last.type, 'awareness');
  assert.equal(last.docId, DOC);
  assert.equal(last.subdocGuid, PAGE);
  assert.deepEqual([...last.awarenessState], [0xaa, 0xbb, 0xcc, 0xdd]);
});

test('sendAwareness before READY throws synchronously', () => {
  const h = harness();
  assert.throws(
    () => h.sync.sendAwareness(new Uint8Array([1])),
    /not ready/,
  );
});

test('sendAwareness rejects non-Uint8Array inputs', () => {
  const h = harness();
  // Even before READY, the type check fires first per JS evaluation
  // order — sendAwareness's first guard is the Uint8Array check.
  assert.throws(() => h.sync.sendAwareness('a string'), /Uint8Array/);
  assert.throws(() => h.sync.sendAwareness([1, 2, 3]), /Uint8Array/);
});

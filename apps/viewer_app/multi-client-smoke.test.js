// M8.3 multi-client smoke test.
//
// Wires two Y.Doc instances through the full M8.1 → M8.2 → M8.3
// stack (transport + codec + sync + adapter) against an in-process
// fake server that mimics the Rust realtime pod's broadcast
// behaviour: receives `SYNC_UPDATE` from one client and rebroadcasts
// it to every OTHER client as `SYNC_UPDATE_BATCH`.
//
// What's covered end-to-end:
//
//   - Client A edits its local Y.Doc.
//   - The adapter sees the local `updateV2` event, the orchestrator
//     emits a `SYNC_UPDATE` frame.
//   - The fake server decodes the frame and broadcasts it as a
//     `SYNC_UPDATE_BATCH` to every other connected client.
//   - Client B's transport delivers the bytes; the orchestrator
//     decodes; the adapter applies via `Y.applyUpdateV2(..., REMOTE_ORIGIN)`.
//   - Client B's `updateV2` listener sees the synthetic update but
//     drops it (origin guard).
//   - Both Y.Docs converge.

const test = require('node:test');
const assert = require('node:assert/strict');
const Y = require('yjs');

const { RealtimeClient } = require('./realtime-client.js');
const { encodeFrame, decodeFrame } = require('./realtime-codec.js');
const { createYjsRealtimeBinding } = require('./yjs-adapter.js');

const DOC = '01234567-89ab-cdef-0123-456789abcdef';
const PAGE = 'page-1';

// ── Fake server + cross-wired transport ────────────────────────────────

/// One-process broadcast bus. `connect()` returns a FakeWS that
/// pretends to be a server-side WebSocket. SYNC_UPDATE frames sent
/// from one connection are rebroadcast as SYNC_UPDATE_BATCH frames
/// to every other connection — exactly what figma-realtime's 60Hz
/// outgoing batcher does, minus the merging.
///
/// AUTH / OPEN_DOC / OPEN_SUBDOC are ack'd by sending an initial
/// empty `SYNC_UPDATE_BATCH` (the M6.5 fast-path catch-up) so the
/// orchestrator transitions to READY.
class FakeServer {
  constructor() {
    this._conns = new Set();
  }

  connect() {
    const conn = new FakeServerWs(this);
    this._conns.add(conn);
    return conn;
  }

  disconnect(conn) {
    this._conns.delete(conn);
  }

  /// Called from a client connection when it sends a frame.
  ingest(fromConn, bytes) {
    let frame;
    try {
      frame = decodeFrame(new Uint8Array(bytes));
    } catch {
      return; // malformed; ignore
    }
    switch (frame.type) {
      case 'auth':
      case 'open_doc':
        // No-op on this fake server: we don't enforce auth.
        break;
      case 'open_subdoc': {
        // Reply to the client that opened with an initial
        // empty batch — flips the orchestrator to READY.
        const reply = encodeFrame({
          type: 'sync_update_batch',
          docId: frame.docId,
          subdocGuid: frame.subdocGuid,
          mergedUpdate: new Uint8Array(0),
        });
        fromConn.deliverInbound(reply.buffer);
        break;
      }
      case 'sync_update': {
        // ACK back to the sender.
        const ack = encodeFrame({
          type: 'ack_seq',
          docId: frame.docId,
          subdocGuid: frame.subdocGuid,
          clientId: 1n,
          clientSeq: frame.clientSeq,
          batchSeq: 1n,
        });
        fromConn.deliverInbound(ack.buffer);
        // Broadcast to every other connection as a batch.
        const batch = encodeFrame({
          type: 'sync_update_batch',
          docId: frame.docId,
          subdocGuid: frame.subdocGuid,
          mergedUpdate: frame.update,
        });
        for (const peer of this._conns) {
          if (peer === fromConn) continue;
          peer.deliverInbound(batch.buffer);
        }
        break;
      }
      default:
        // close, awareness, etc — ignored by the fake server.
        break;
    }
  }
}

class FakeServerWs {
  constructor(server) {
    this._server = server;
    this.binaryType = 'blob';
    this.closed = false;
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
  }
  send(bytes) {
    if (this.closed) return;
    this._server.ingest(this, bytes);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this._server.disconnect(this);
    if (this.onclose) this.onclose({ code: 1000, wasClean: true });
  }
  /// Simulate server pushing an open + initial framing through.
  /// Called by the test driver immediately after construct.
  fireOpen() {
    if (this.onopen) this.onopen({});
  }
  deliverInbound(arraybuf) {
    if (this.closed) return;
    if (this.onmessage) this.onmessage({ data: arraybuf });
  }
}

function makeScheduler() {
  let next = 1;
  const pending = new Map();
  return {
    setTimeout: (fn, ms) => {
      const handle = next++;
      pending.set(handle, { fn, ms });
      return handle;
    },
    clearTimeout: (handle) => {
      pending.delete(handle);
    },
  };
}

async function tick(count = 4) {
  for (let i = 0; i < count; i += 1) {
    await Promise.resolve();
  }
}

/// Build one "client" wired to the fake server. Returns the Y.Doc,
/// adapter, sync, and the FakeServerWs so the test can flip the
/// open signal manually.
function makeClient(server, label) {
  let serverWs = null;
  const client = new RealtimeClient({
    fetchAuth: async () => ({
      wsUrl: `ws://fake/${label}`,
      token: `jwt-${label}`,
    }),
    transportFactory: () => {
      serverWs = server.connect();
      return serverWs;
    },
    scheduler: makeScheduler(),
  });
  const binding = createYjsRealtimeBinding({
    client,
    docId: DOC,
    page: PAGE,
    debounceMs: 0,
  });
  return { client, binding, getServerWs: () => serverWs };
}

// ── The test ──────────────────────────────────────────────────────────

test('two clients converge: A inserts text, B sees it', async () => {
  const server = new FakeServer();
  const a = makeClient(server, 'a');
  const b = makeClient(server, 'b');

  // Bring both up to READY.
  a.binding.sync.start();
  b.binding.sync.start();
  await tick();
  a.getServerWs().fireOpen();
  b.getServerWs().fireOpen();
  await tick();
  // Server replies to OPEN_SUBDOC with an empty batch — each
  // adapter's orchestrator transitions to READY.
  assert.equal(a.binding.sync.state, 'ready');
  assert.equal(b.binding.sync.state, 'ready');

  // A edits.
  a.binding.ydoc.getText('text').insert(0, 'hello from A');
  await tick();
  await tick(); // allow ack + batch round-trip

  // B's Y.Doc now reflects A's edit.
  assert.equal(b.binding.ydoc.getText('text').toString(), 'hello from A');
  // A's own Y.Doc is unchanged on top of its local edit (no
  // echo-back broke it).
  assert.equal(a.binding.ydoc.getText('text').toString(), 'hello from A');
});

test('bidirectional convergence: A and B both edit, both see both', async () => {
  const server = new FakeServer();
  const a = makeClient(server, 'a');
  const b = makeClient(server, 'b');
  a.binding.sync.start();
  b.binding.sync.start();
  await tick();
  a.getServerWs().fireOpen();
  b.getServerWs().fireOpen();
  await tick();

  // Interleaved edits.
  a.binding.ydoc.getText('text').insert(0, 'A');
  await tick(2);
  b.binding.ydoc.getText('text').insert(1, 'B');
  await tick(2);
  a.binding.ydoc.getText('text').insert(2, 'A2');
  await tick(2);

  const aText = a.binding.ydoc.getText('text').toString();
  const bText = b.binding.ydoc.getText('text').toString();
  assert.equal(aText, bText, `convergence failed: A="${aText}" B="${bText}"`);
  assert.equal(aText.length, 4); // A, B, and "A2"
});

test('REMOTE_ORIGIN guard prevents A from echoing remote updates', async () => {
  // Specifically asserts the bug we'd hit without the guard:
  // when A applies B's update, A's updateV2 fires synthetically;
  // we must NOT forward that synthetic update back to the server
  // (which would re-broadcast it to B, causing an infinite loop).
  const server = new FakeServer();
  const a = makeClient(server, 'a');
  const b = makeClient(server, 'b');

  // Intercept the server's ingest to count sync_update frames
  // per client — A should only ingest 1 (its initial edit), not
  // a second one after applying B's broadcast.
  const origIngest = server.ingest.bind(server);
  const ingestedFromA = [];
  const ingestedFromB = [];
  server.ingest = (conn, bytes) => {
    const f = decodeFrame(new Uint8Array(bytes));
    if (f.type === 'sync_update') {
      if (conn === a.getServerWs()) ingestedFromA.push(f);
      else if (conn === b.getServerWs()) ingestedFromB.push(f);
    }
    return origIngest(conn, bytes);
  };

  a.binding.sync.start();
  b.binding.sync.start();
  await tick();
  a.getServerWs().fireOpen();
  b.getServerWs().fireOpen();
  await tick();

  b.binding.ydoc.getText('text').insert(0, 'from-B');
  await tick(3);

  // A should not have sent anything (it was the receiver).
  assert.equal(
    ingestedFromA.length,
    0,
    'A must not echo remote updates back to the server',
  );
  // B sent exactly one update (its own insert).
  assert.equal(ingestedFromB.length, 1);
  // A's doc now contains B's content.
  assert.equal(a.binding.ydoc.getText('text').toString(), 'from-B');
});

test('reconnect-style hydration does not trigger a local echo', async () => {
  // Simulates a client that joined after server already had ops
  // from another client — the initial SyncUpdateBatch carries
  // non-trivial bytes, and we must not echo them.
  const server = new FakeServer();
  const a = makeClient(server, 'a');

  // Seed A's pre-existing edit, so the server has state when B joins.
  a.binding.sync.start();
  await tick();
  a.getServerWs().fireOpen();
  await tick();
  a.binding.ydoc.getText('text').insert(0, 'seed from A');
  await tick(3);

  // Now join B. Override the server's open_subdoc handler so B
  // receives a real catch-up batch reflecting A's state instead
  // of the default empty one.
  const baseIngest = server.ingest.bind(server);
  server.ingest = (conn, bytes) => {
    const f = decodeFrame(new Uint8Array(bytes));
    if (f.type === 'open_subdoc' && conn === b?.getServerWs()) {
      const state = Y.encodeStateAsUpdateV2(a.binding.ydoc);
      const batch = encodeFrame({
        type: 'sync_update_batch',
        docId: f.docId,
        subdocGuid: f.subdocGuid,
        mergedUpdate: state,
      });
      conn.deliverInbound(batch.buffer);
      return;
    }
    return baseIngest(conn, bytes);
  };

  // Count B → server frames so we can assert no echo.
  let bSentUpdates = 0;
  const wrapped = server.ingest;
  server.ingest = (conn, bytes) => {
    const f = decodeFrame(new Uint8Array(bytes));
    if (f.type === 'sync_update' && conn === b?.getServerWs()) {
      bSentUpdates += 1;
    }
    return wrapped(conn, bytes);
  };

  // Now bring up B; it'll receive the seeded state immediately
  // after open_subdoc.
  const b = makeClient(server, 'b');
  b.binding.sync.start();
  await tick();
  b.getServerWs().fireOpen();
  await tick(4);

  // B's Y.Doc contains the seeded text.
  assert.equal(b.binding.ydoc.getText('text').toString(), 'seed from A');
  // B did not emit a SYNC_UPDATE in response to the hydration —
  // the REMOTE_ORIGIN guard kept the synthetic updateV2 from
  // flowing back out.
  assert.equal(
    bSentUpdates,
    0,
    'hydration must not produce a local-edit echo',
  );
});

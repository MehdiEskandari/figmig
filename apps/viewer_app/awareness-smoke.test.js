// M9.3 — multi-client awareness smoke test.
//
// End-to-end validation of the M9.1 + M9.2 awareness pipeline,
// layered on top of the M8.3 multi-client transport+sync stack.
// One Node process, two `Y.Doc` clients, a shared in-memory
// `FakeServer` that mirrors the M5 coalescer's broadcast
// semantics (rebroadcast incoming `Frame::Awareness` verbatim to
// every other connection + emit a removal frame on disconnect).
//
// Pipeline under test:
//
//   A.awareness.setLocalState({ cursor: { x, y } })
//     ↓ Awareness fires `update` synchronously
//   YjsAdapter._handleLocalAwarenessUpdate (origin guard, ready gate)
//     ↓ encodeAwarenessUpdate → sync.sendAwareness(bytes)
//   RealtimeSync.sendAwareness → encodeFrame(awareness)
//     ↓ WebSocket
//   FakeServer.ingest('awareness') → applyAwarenessUpdate → rebroadcast
//     ↓
//   B's transport delivers `Frame::Awareness`
//     ↓ RealtimeSync._handleAwareness → onAwareness callback
//   YjsAdapter.applyRemoteAwareness
//     ↓ applyAwarenessUpdate(b.awareness, bytes, REMOTE_ORIGIN)
//   B.awareness.getStates().get(A.clientID).cursor === { x, y }
//
// Disconnect path:
//
//   a.binding.sync.stop()
//     ↓ client.disconnect → ws.close(1000)
//   FakeServerWs.close → FakeServer.disconnect
//     ↓ removeAwarenessStates(server-side aw, [A.clientID]) → encode
//     ↓ broadcast removal frame to remaining conns
//   B applies → A drops out of `b.awareness.getStates()`

const test = require('node:test');
const assert = require('node:assert/strict');
const Y = require('yjs');
const awarenessMod = require('y-protocols/awareness');

const { RealtimeClient } = require('./realtime-client.js');
const { encodeFrame, decodeFrame } = require('./realtime-codec.js');
const { createYjsRealtimeBinding } = require('./yjs-adapter.js');

const DOC = '01234567-89ab-cdef-0123-456789abcdef';
const PAGE = 'page-1';

// ── Fake server with awareness fan-out ────────────────────────────────

/// Cross-wired in-process broadcast bus. Same shape as the
/// `FakeServer` in `multi-client-smoke.test.js`, extended to
/// handle `Frame::Awareness`:
///
///   - Incoming awareness frames are applied to a per-(doc,subdoc)
///     server-side `Awareness` instance (the union view that M5's
///     coalescer maintains) and rebroadcast verbatim to every
///     other connection.
///   - We track which `clientID`s each connection has published
///     state for; on `close()` we emit a removal frame for those
///     IDs so peers prune the leaving user from their `getStates()`
///     — mirroring how the M5 coalescer handles abrupt drops.
class FakeServer {
  constructor() {
    this._conns = new Set();
    this._awarenessByKey = new Map(); // key=`${docId}|${subdocGuid}` → Awareness
    this._connClients = new WeakMap(); // conn → Map<key, Set<clientID>>
  }

  connect() {
    const conn = new FakeServerWs(this);
    this._conns.add(conn);
    this._connClients.set(conn, new Map());
    return conn;
  }

  _getAwareness(docId, subdocGuid) {
    const key = `${docId}|${subdocGuid}`;
    let aw = this._awarenessByKey.get(key);
    if (!aw) {
      aw = new awarenessMod.Awareness(new Y.Doc());
      // The server-side instance is purely a union mirror; it
      // never publishes its own local state. Clear it so the
      // server's own `clientID` never leaks into broadcasts.
      aw.setLocalState(null);
      this._awarenessByKey.set(key, aw);
    }
    return { key, aw };
  }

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
        // Empty initial batch — flips the orchestrator to READY.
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
        const ack = encodeFrame({
          type: 'ack_seq',
          docId: frame.docId,
          subdocGuid: frame.subdocGuid,
          clientId: 1n,
          clientSeq: frame.clientSeq,
          batchSeq: 1n,
        });
        fromConn.deliverInbound(ack.buffer);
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
      case 'awareness': {
        const { key, aw } = this._getAwareness(frame.docId, frame.subdocGuid);
        const before = new Set(aw.getStates().keys());
        try {
          awarenessMod.applyAwarenessUpdate(
            aw,
            frame.awarenessState,
            'server-ingest',
          );
        } catch {
          return; // malformed awareness payload; drop quietly
        }
        // Associate every clientID we just learned about (or
        // refreshed) with this connection. WeakMap-tracked so
        // disconnect can issue removals.
        const connMap = this._connClients.get(fromConn);
        let connSet = connMap.get(key);
        if (!connSet) {
          connSet = new Set();
          connMap.set(key, connSet);
        }
        for (const cid of aw.getStates().keys()) {
          // Any clientID present after apply is either new or
          // owned by fromConn (no client should publish under
          // someone else's ID; if it does, last-writer-wins on
          // the disconnect attribution).
          if (!before.has(cid) || connSet.has(cid)) {
            connSet.add(cid);
          }
        }
        // Rebroadcast — wrap the same payload back into a fresh
        // `Frame::Awareness` so `peer.deliverInbound` receives a
        // proper `ArrayBuffer` (the client's `onmessage` checks
        // `data instanceof ArrayBuffer`; a Uint8Array would be
        // rejected as non-binary).
        const rebroadcast = encodeFrame({
          type: 'awareness',
          docId: frame.docId,
          subdocGuid: frame.subdocGuid,
          awarenessState: frame.awarenessState,
        });
        for (const peer of this._conns) {
          if (peer === fromConn) continue;
          peer.deliverInbound(rebroadcast.buffer);
        }
        break;
      }
      default:
        // close, subscribe_awareness, ping, etc. — ignored.
        break;
    }
  }

  disconnect(fromConn) {
    this._conns.delete(fromConn);
    const connMap = this._connClients.get(fromConn);
    if (!connMap) return;
    for (const [key, clientIDs] of connMap) {
      if (clientIDs.size === 0) continue;
      const aw = this._awarenessByKey.get(key);
      if (!aw) continue;
      // Capture the bytes emitted by `removeAwarenessStates`
      // (which fires `update` with the changed IDs in `removed`).
      let removalBytes = null;
      const handler = ({ added, updated, removed }) => {
        const changed = added.concat(updated, removed);
        if (changed.length === 0) return;
        removalBytes = awarenessMod.encodeAwarenessUpdate(aw, changed);
      };
      aw.on('update', handler);
      awarenessMod.removeAwarenessStates(
        aw,
        [...clientIDs],
        'server-disconnect',
      );
      aw.off('update', handler);
      if (!removalBytes) continue;
      const [docId, subdocGuid] = key.split('|');
      const frame = encodeFrame({
        type: 'awareness',
        docId,
        subdocGuid,
        awarenessState: removalBytes,
      });
      for (const peer of this._conns) {
        peer.deliverInbound(frame.buffer);
      }
    }
    this._connClients.delete(fromConn);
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
  fireOpen() {
    if (this.onopen) this.onopen({});
  }
  deliverInbound(arraybuf) {
    if (this.closed) return;
    if (this.onmessage) this.onmessage({ data: arraybuf });
  }
}

// ── Harness ────────────────────────────────────────────────────────────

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

/// Spin one client wired to `server`. Each client carries its own
/// `Y.Doc`, `Awareness`, adapter, and sync — same shape as the
/// M8.3 smoke test, but the binding's `enableAwareness` default
/// (true) gets us a live `Awareness` instance bound to the doc.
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

async function bringUpReady(...clients) {
  for (const c of clients) c.binding.sync.start();
  await tick();
  for (const c of clients) c.getServerWs().fireOpen();
  await tick();
}

/// Tear down everything that holds a `setInterval` on the event
/// loop — namely `Awareness._checkInterval`, which y-protocols
/// arms in its constructor. Without this, `node --test` reports
/// the file-level wrapping test as `cancelled` after a minutes-
/// long wait (the per-test assertions still pass, but the file
/// never exits cleanly). Calling `awareness.destroy()` clears the
/// interval; `ydoc.destroy()` cascades to the same path via the
/// `doc.on('destroy', …)` hook the Awareness constructor installs.
function teardown(server, ...clients) {
  for (const c of clients) {
    try {
      c.binding.sync.stop();
    } catch {}
    try {
      c.binding.adapter.destroy();
    } catch {}
    try {
      if (c.binding.awareness) c.binding.awareness.destroy();
    } catch {}
    try {
      c.binding.ydoc.destroy();
    } catch {}
  }
  // Server-side mirror Awareness instances also arm their own
  // `_checkInterval`; destroy them too so the test file exits.
  for (const aw of server._awarenessByKey.values()) {
    try {
      aw.destroy();
    } catch {}
  }
}

/// Poll `predicate` over up to `maxTicks` microtask rounds. The
/// user spec explicitly asked us not to depend on tight timing —
/// the server's M5 coalescer broadcasts at 30Hz in production, so
/// presence updates aren't required to arrive on the very next
/// frame. Our fake server delivers synchronously, but this guard
/// keeps the smoke test robust against future M5 changes.
async function waitFor(predicate, maxTicks = 16) {
  for (let i = 0; i < maxTicks; i += 1) {
    if (predicate()) return true;
    await tick();
  }
  return predicate();
}

// ── Tests ──────────────────────────────────────────────────────────────

test('M9.3: A sets cursor → B observes it via awareness.getStates()', async (t) => {
  const server = new FakeServer();
  const a = makeClient(server, 'a');
  const b = makeClient(server, 'b');
  t.after(() => teardown(server, a, b));
  await bringUpReady(a, b);
  assert.equal(a.binding.sync.state, 'ready');
  assert.equal(b.binding.sync.state, 'ready');

  // Distinct client IDs — y-protocols Awareness inherits from
  // Y.Doc.clientID which is a random u32 per Doc. Two Docs in
  // the same Node process get different IDs with overwhelming
  // probability.
  const aClientID = a.binding.awareness.clientID;
  const bClientID = b.binding.awareness.clientID;
  assert.notEqual(aClientID, bClientID, 'preflight: A and B must have distinct clientIDs');

  a.binding.awareness.setLocalState({ cursor: { x: 10, y: 20 } });

  const arrived = await waitFor(() => {
    const peer = b.binding.awareness.getStates().get(aClientID);
    return peer && peer.cursor && peer.cursor.x === 10 && peer.cursor.y === 20;
  });
  assert.ok(
    arrived,
    `B never observed A's awareness state; got ${JSON.stringify([...b.binding.awareness.getStates()])}`,
  );

  const peer = b.binding.awareness.getStates().get(aClientID);
  assert.deepEqual(peer.cursor, { x: 10, y: 20 });

  // A's own local state is unchanged on top of its own write.
  assert.deepEqual(
    a.binding.awareness.getLocalState(),
    { cursor: { x: 10, y: 20 } },
  );
});

test('M9.3: REMOTE_ORIGIN guard — B does not echo A’s awareness back', async (t) => {
  // The whole point of the REMOTE_ORIGIN sentinel: a synthetic
  // `update` event fired on B's Awareness by `applyAwarenessUpdate`
  // must NOT trigger B's adapter to re-broadcast the same bytes
  // back to the server (which would re-broadcast to A → infinite
  // ping-pong). Same shape as the M8.3 SYNC_UPDATE no-echo test.
  const server = new FakeServer();
  const a = makeClient(server, 'a');
  const b = makeClient(server, 'b');
  t.after(() => teardown(server, a, b));

  // Count AWARENESS frames per sender at the server boundary.
  const origIngest = server.ingest.bind(server);
  let awarenessFromA = 0;
  let awarenessFromB = 0;
  server.ingest = (conn, bytes) => {
    const f = decodeFrame(new Uint8Array(bytes));
    if (f.type === 'awareness') {
      if (conn === a.getServerWs()) awarenessFromA += 1;
      else if (conn === b.getServerWs()) awarenessFromB += 1;
    }
    return origIngest(conn, bytes);
  };

  await bringUpReady(a, b);
  // y-protocols' Awareness constructor calls `setLocalState({})`
  // before our adapter attaches its listener, so each side's
  // `flushAwarenessNow` on READY emits a baseline frame for the
  // default `{}` state. Record those counts as the floor — the
  // echo-guard invariant is that A's subsequent `setLocalState`
  // produces zero ADDITIONAL traffic from B.
  await tick(4);
  const baselineA = awarenessFromA;
  const baselineB = awarenessFromB;

  a.binding.awareness.setLocalState({ cursor: { x: 5, y: 6 } });
  await tick(6);

  // A emitted exactly one more frame for the cursor update.
  assert.equal(
    awarenessFromA - baselineA,
    1,
    `A should send one cursor frame; got ${awarenessFromA - baselineA} (baseline=${baselineA})`,
  );
  // B did not produce ANY new awareness traffic in response — the
  // synthetic update from `applyAwarenessUpdate(_, REMOTE_ORIGIN)`
  // is filtered before reaching the wire.
  assert.equal(
    awarenessFromB - baselineB,
    0,
    `B must not echo remote awareness; got ${awarenessFromB - baselineB} new frame(s) (baseline=${baselineB})`,
  );
  // Sanity: B did receive A's state through the wire.
  const peer = b.binding.awareness
    .getStates()
    .get(a.binding.awareness.clientID);
  assert.ok(peer && peer.cursor && peer.cursor.x === 5);
});

test('M9.3: closing A propagates removal — B drops A from getStates()', async (t) => {
  const server = new FakeServer();
  const a = makeClient(server, 'a');
  const b = makeClient(server, 'b');
  // A is closed by the test itself; cleanup still tears down B
  // and the server-side mirror.
  t.after(() => teardown(server, a, b));
  await bringUpReady(a, b);

  // Precondition: A's state must be visible on B before we test
  // its disappearance, otherwise an absent-on-disconnect could
  // be hiding an absent-on-arrival bug.
  a.binding.awareness.setLocalState({ cursor: { x: 1, y: 2 } });
  const aClientID = a.binding.awareness.clientID;
  const visible = await waitFor(() =>
    b.binding.awareness.getStates().has(aClientID),
  );
  assert.ok(visible, 'precondition: B must observe A first');

  // Close A. `sync.stop()` calls `client.disconnect()` which
  // sets `_stopped = true` and closes the underlying WS — so A
  // will NOT auto-reconnect and re-broadcast its state after
  // we've torn it down.
  a.binding.sync.stop();

  const removed = await waitFor(
    () => !b.binding.awareness.getStates().has(aClientID),
  );
  assert.ok(
    removed,
    `B never dropped A's state after disconnect; remaining clientIDs: ${[
      ...b.binding.awareness.getStates().keys(),
    ].join(',')}`,
  );
});

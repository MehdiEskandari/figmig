// Tests for the M8.1 realtime transport (apps/viewer_app/realtime-client.js).
//
// Driven by `node --test` (Node 24+ in this repo). Uses an injected
// fake WebSocket and a manual scheduler so the reconnect logic
// runs without real wall-clock delays.
//
// Run: `npm run test:realtime`

const test = require('node:test');
const assert = require('node:assert/strict');

const { RealtimeClient, STATE } = require('./realtime-client.js');
// The full codec lives in realtime-codec.js as of M8.2; pull the
// AUTH-frame helpers directly from there for the transport tests.
const { encodeAuthFrame, PROTOCOL_VERSION, FrameType } = require('./realtime-codec.js');
const FRAME_TYPE_AUTH = FrameType.AUTH;

// ── Tiny test scheduler ────────────────────────────────────────────────
//
// Records every setTimeout call; tests flush pending timers explicitly
// so we can assert exact backoff intervals without actually sleeping.
function makeScheduler() {
  let next = 1;
  const pending = new Map(); // handle -> { fn, ms }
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
    pendingDelays: () => [...pending.values()].map((e) => e.ms),
  };
}

// ── Fake WebSocket ─────────────────────────────────────────────────────
//
// Implements the surface RealtimeClient touches: onopen, onmessage,
// onclose, onerror, send, close, binaryType. Records sends so tests
// can inspect what bytes went out.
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
    if (this.onclose) this.onclose({ code: code || 1000, reason, wasClean: true });
  }
  /// Simulate server-side open.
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
  fireError(err) {
    if (this.onerror) this.onerror(err || new Error('synthetic'));
  }
}

// ── Fixtures ──────────────────────────────────────────────────────────

function makeAuthFn(opts = {}) {
  const { token = 'jwt-token', wsUrl = 'ws://test/ws', fail = false } = opts;
  let calls = 0;
  const fn = async () => {
    calls += 1;
    if (fail) throw new Error('fetchAuth failed');
    return { token, wsUrl };
  };
  Object.defineProperty(fn, 'calls', { get: () => calls });
  return fn;
}

// (Encoder unit tests live in realtime-codec.test.js — the
// transport tests below verify the transport *invokes* the
// encoder correctly via the happy-path assertions.)

// ── lifecycle tests ───────────────────────────────────────────────────

test('happy path: fetchAuth → open → AUTH sent → onOpen fires', async () => {
  const { scheduler } = makeScheduler();
  const auth = makeAuthFn();
  let opened = 0;
  let lastWs = null;
  const client = new RealtimeClient({
    fetchAuth: auth,
    onOpen: () => {
      opened += 1;
    },
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler,
  });
  client.connect();
  // fetchAuth is async, so let the microtask run.
  await tick();
  assert.equal(auth.calls, 1);
  assert.equal(client.state, STATE.CONNECTING);
  assert.equal(lastWs.url, 'ws://test/ws');
  assert.equal(lastWs.binaryType, 'arraybuffer');

  lastWs.fireOpen();
  assert.equal(client.state, STATE.OPEN);
  assert.equal(opened, 1);
  // AUTH bytes went out.
  assert.equal(lastWs.sent.length, 1);
  const sent = lastWs.sent[0];
  assert.equal(sent[0], PROTOCOL_VERSION);
  assert.equal(sent[1], FRAME_TYPE_AUTH);
});

test('messages forward as ArrayBuffer; text messages surface as errors', async () => {
  const { scheduler } = makeScheduler();
  const seen = [];
  const errors = [];
  let lastWs = null;
  const client = new RealtimeClient({
    fetchAuth: makeAuthFn(),
    onMessage: (buf) => seen.push(buf),
    onError: (e) => errors.push(e),
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler,
  });
  client.connect();
  await tick();
  lastWs.fireOpen();

  const buf = new Uint8Array([1, 2, 3]).buffer;
  lastWs.fireMessage(buf);
  assert.equal(seen.length, 1);
  assert.equal(seen[0], buf);

  // Text messages aren't allowed by the protocol.
  lastWs.fireMessage('hello');
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /non-binary/);
});

test('send() before open throws; after open puts bytes on the wire', async () => {
  const { scheduler } = makeScheduler();
  let lastWs = null;
  const client = new RealtimeClient({
    fetchAuth: makeAuthFn(),
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler,
  });
  assert.throws(() => client.send(new Uint8Array([1])), /state=open/);
  client.connect();
  await tick();
  lastWs.fireOpen();
  client.send(new Uint8Array([42, 43]));
  // First send is the AUTH frame; the explicit send is the second.
  assert.equal(lastWs.sent.length, 2);
  assert.equal(lastWs.sent[1][0], 42);
});

test('disconnect() cancels pending retries and prevents reconnect', async () => {
  const sched = makeScheduler();
  let lastWs = null;
  const client = new RealtimeClient({
    fetchAuth: makeAuthFn(),
    transportFactory: (url) => {
      lastWs = new FakeWS(url);
      return lastWs;
    },
    scheduler: sched.scheduler,
  });
  client.connect();
  await tick();
  lastWs.fireClose({ code: 1011 }); // unclean close — would normally reconnect
  // A retry is now pending.
  assert.equal(sched.pending.size, 1);
  client.disconnect();
  // Disconnect must clear the retry.
  assert.equal(sched.pending.size, 0);
  assert.equal(client.state, STATE.CLOSED);
});

// ── reconnect / backoff tests ─────────────────────────────────────────

test('reconnect: backoff grows exponentially up to maxBackoffMs', async () => {
  const sched = makeScheduler();
  const auth = makeAuthFn();
  const sockets = [];
  // Pin the jitter so we can assert exact (jittered) values.
  const origRandom = Math.random;
  Math.random = () => 1; // jitter factor = 1 (no shrink)
  try {
    const client = new RealtimeClient({
      fetchAuth: auth,
      transportFactory: (url) => {
        const ws = new FakeWS(url);
        sockets.push(ws);
        return ws;
      },
      initialBackoffMs: 250,
      maxBackoffMs: 8_000,
      scheduler: sched.scheduler,
    });
    client.connect();
    await tick();
    sockets[0].fireClose();
    // First retry: 250ms * 1 jitter = 250
    assert.deepEqual(sched.pendingDelays(), [250]);
    sched.fireOne();
    await tick();
    sockets[1].fireClose();
    assert.deepEqual(sched.pendingDelays(), [500]);
    sched.fireOne();
    await tick();
    sockets[2].fireClose();
    assert.deepEqual(sched.pendingDelays(), [1_000]);
    // Fast-forward through 4-7 to test the cap.
    for (let i = 3; i <= 6; i += 1) {
      sched.fireOne();
      await tick();
      sockets[i].fireClose();
    }
    // Attempt 7: 250 * 2^6 = 16_000 → clamped to 8_000.
    assert.deepEqual(sched.pendingDelays(), [8_000]);
  } finally {
    Math.random = origRandom;
  }
});

test('reconnect: fetchAuth is called fresh on every attempt', async () => {
  const sched = makeScheduler();
  const auth = makeAuthFn();
  const sockets = [];
  const client = new RealtimeClient({
    fetchAuth: auth,
    transportFactory: (url) => {
      const ws = new FakeWS(url);
      sockets.push(ws);
      return ws;
    },
    scheduler: sched.scheduler,
  });
  client.connect();
  await tick();
  assert.equal(auth.calls, 1);
  sockets[0].fireClose();
  sched.fireOne();
  await tick();
  // Retry called fetchAuth again so the realtime token isn't stale.
  assert.equal(auth.calls, 2);
});

test('fetchAuth errors trigger reconnect, not a hung state', async () => {
  const sched = makeScheduler();
  let attempts = 0;
  const auth = async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('boom');
    return { token: 'jwt', wsUrl: 'ws://test/ws' };
  };
  const sockets = [];
  const errors = [];
  const client = new RealtimeClient({
    fetchAuth: auth,
    transportFactory: (url) => {
      const ws = new FakeWS(url);
      sockets.push(ws);
      return ws;
    },
    onError: (e) => errors.push(e),
    scheduler: sched.scheduler,
  });
  client.connect();
  await tick();
  // First attempt failed inside fetchAuth.
  assert.equal(sockets.length, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /boom/);
  assert.equal(sched.pending.size, 1);
  // Trigger the retry — this one's fetchAuth succeeds.
  sched.fireOne();
  await tick();
  assert.equal(sockets.length, 1);
});

test('successful open resets the retry counter', async () => {
  const sched = makeScheduler();
  const sockets = [];
  const origRandom = Math.random;
  Math.random = () => 1;
  try {
    const client = new RealtimeClient({
      fetchAuth: makeAuthFn(),
      transportFactory: (url) => {
        const ws = new FakeWS(url);
        sockets.push(ws);
        return ws;
      },
      initialBackoffMs: 250,
      scheduler: sched.scheduler,
    });
    client.connect();
    await tick();
    sockets[0].fireClose();
    assert.deepEqual(sched.pendingDelays(), [250]);
    sched.fireOne();
    await tick();
    sockets[1].fireClose();
    assert.deepEqual(sched.pendingDelays(), [500]);
    // Now succeed.
    sched.fireOne();
    await tick();
    sockets[2].fireOpen();
    sockets[2].fireClose();
    // Counter reset → next backoff is `initial` again, not 1_000.
    assert.deepEqual(sched.pendingDelays(), [250]);
  } finally {
    Math.random = origRandom;
  }
});

test('maxRetries == 1 stops after one failed retry', async () => {
  const sched = makeScheduler();
  const sockets = [];
  const closes = [];
  const client = new RealtimeClient({
    fetchAuth: makeAuthFn(),
    onClose: (info) => closes.push(info),
    transportFactory: (url) => {
      const ws = new FakeWS(url);
      sockets.push(ws);
      return ws;
    },
    maxRetries: 1,
    scheduler: sched.scheduler,
  });
  client.connect();
  await tick();
  sockets[0].fireClose(); // attempt 1 closed → schedule retry (attempt 2)
  assert.equal(sched.pending.size, 1);
  sched.fireOne();
  await tick();
  sockets[1].fireClose(); // attempt 2 closed → would be attempt 3 ≥ maxRetries+1 → give up
  assert.equal(sched.pending.size, 0);
  assert.equal(client.state, STATE.CLOSED);
  assert.equal(closes.length, 2);
});

test('autoReconnect false reports close without scheduling transport retry', async () => {
  const sched = makeScheduler();
  const sockets = [];
  const closes = [];
  const client = new RealtimeClient({
    fetchAuth: makeAuthFn(),
    onClose: (info) => closes.push(info),
    transportFactory: (url) => {
      const ws = new FakeWS(url);
      sockets.push(ws);
      return ws;
    },
    autoReconnect: false,
    scheduler: sched.scheduler,
  });
  client.connect();
  await tick();
  sockets[0].fireOpen();
  sockets[0].fireClose({ code: 1006, wasClean: false });

  assert.equal(sched.pending.size, 0);
  assert.equal(client.state, STATE.CLOSED);
  assert.equal(closes.length, 1);
  assert.equal(closes[0].wasOpen, true);
});

// ── helpers ────────────────────────────────────────────────────────────

// Wait for pending microtasks. Two `await Promise.resolve()` cycles
// is enough to drain `fetchAuth().then()` chains.
async function tick() {
  await Promise.resolve();
  await Promise.resolve();
}

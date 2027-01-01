// Tests for the M8.2 realtime frame codec.
//
// Two layers of coverage per frame:
//   1. **Round-trip** — encodeFrame → decodeFrame → deep-equal the
//      original. Catches symmetric bugs in either direction.
//   2. **Byte-exact** — for representative frames, assert the
//      output bytes match a hand-built fixture derived from the
//      Rust wire spec (`figma-protocol::realtime::Frame`). This is
//      what catches *asymmetric* bugs (both ends agreeing on the
//      wrong layout would pass round-trip but break interop).

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  PROTOCOL_VERSION,
  FrameType,
  encodeFrame,
  decodeFrame,
  encodeAuthFrame,
  uuidParse,
  uuidFormat,
  MAX_STATE_VECTOR_BYTES,
  MAX_UPDATE_BYTES,
  MAX_JWT_BYTES,
} = require('./realtime-codec.js');

// Canonical UUID used in fixtures — chosen to make hex layout
// easy to read: 01234567-89ab-cdef-0123-456789abcdef.
const DOC = '01234567-89ab-cdef-0123-456789abcdef';
const DOC_BYTES = [
  0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0x01, 0x23, 0x45, 0x67, 0x89,
  0xab, 0xcd, 0xef,
];

// ── UUID helpers ──────────────────────────────────────────────────────

test('uuidParse / uuidFormat round-trip', () => {
  const bytes = uuidParse(DOC);
  assert.deepEqual([...bytes], DOC_BYTES);
  assert.equal(uuidFormat(bytes), DOC);
});

test('uuidParse rejects malformed strings', () => {
  assert.throws(() => uuidParse('not-a-uuid'), /malformed uuid/);
  assert.throws(() => uuidParse(''), /malformed uuid/);
  assert.throws(() => uuidParse(42), /must be a string/);
});

// ── Helpers ───────────────────────────────────────────────────────────

function bytes(...arr) {
  return new Uint8Array(arr);
}

function concat(...arrs) {
  const total = arrs.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrs) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

function roundtrip(frame) {
  const enc = encodeFrame(frame);
  const dec = decodeFrame(enc);
  return { enc, dec };
}

// ── Header ────────────────────────────────────────────────────────────

test('every frame starts with ver=0x01 + type byte', () => {
  // AUTH is the only frame we *also* assert exact-layout for below,
  // but we sanity-check the header for several others here too.
  for (const [kind, ty] of [
    ['ping', FrameType.PING],
    ['pong', FrameType.PONG],
  ]) {
    const enc = encodeFrame({ type: kind });
    assert.equal(enc[0], PROTOCOL_VERSION);
    assert.equal(enc[1], ty);
    assert.equal(enc.length, 2);
  }
});

test('decodeFrame rejects unknown protocol version', () => {
  const bad = bytes(0x99, 0x0b);
  assert.throws(() => decodeFrame(bad), /protocol version/);
});

test('decodeFrame rejects unknown frame type', () => {
  const bad = bytes(0x01, 0xee);
  assert.throws(() => decodeFrame(bad), /unknown frame type/);
});

test('decodeFrame rejects trailing bytes after payload', () => {
  const good = encodeFrame({ type: 'ping' });
  const tail = concat(good, bytes(0xab));
  assert.throws(() => decodeFrame(tail), /trailing bytes/);
});

test('decodeFrame rejects truncated frames', () => {
  // AUTH header + a varuint claiming 16 bytes but with no body.
  const trunc = bytes(0x01, 0x00, 0x10);
  assert.throws(() => decodeFrame(trunc), /truncated/);
});

// ── AUTH ──────────────────────────────────────────────────────────────

test('AUTH frame byte layout matches the Rust spec', () => {
  // Wire: [ver=0x01][typ=0x00][varuint(jwt_len)][jwt_bytes…]
  const jwt = 'eyJhbGciOiJSUzI1NiJ9.payload.sig';
  const enc = encodeFrame({ type: 'auth', jwt });
  const expectedJwt = new TextEncoder().encode(jwt);
  // jwt.length is 32 → one-byte varuint
  const expected = concat(bytes(0x01, 0x00, expectedJwt.length), expectedJwt);
  assert.deepEqual([...enc], [...expected]);
});

test('AUTH round-trip preserves the jwt', () => {
  const { dec } = roundtrip({ type: 'auth', jwt: 'tok' });
  assert.equal(dec.type, 'auth');
  assert.equal(dec.jwt, 'tok');
});

test('encodeAuthFrame convenience wraps encodeFrame', () => {
  const a = encodeAuthFrame('hello');
  const b = encodeFrame({ type: 'auth', jwt: 'hello' });
  assert.deepEqual([...a], [...b]);
});

test('AUTH oversized jwt rejected on decode', () => {
  // Build a frame by hand declaring jwt_len > MAX_JWT_BYTES.
  const w = new Writer();
  w.push(0x01);
  w.push(0x00);
  w.varuint(MAX_JWT_BYTES + 1);
  // Don't bother emitting the body — the cap check fires before
  // the truncation check.
  assert.throws(() => decodeFrame(w.toBytes()), /exceeds .* cap/);
});

// ── OPEN_DOC ──────────────────────────────────────────────────────────

test('OPEN_DOC byte layout = ver + typ + 16-byte uuid', () => {
  const enc = encodeFrame({ type: 'open_doc', docId: DOC });
  const expected = new Uint8Array([0x01, 0x01, ...DOC_BYTES]);
  assert.deepEqual([...enc], [...expected]);
});

test('OPEN_DOC round-trip preserves docId', () => {
  const { dec } = roundtrip({ type: 'open_doc', docId: DOC });
  assert.equal(dec.type, 'open_doc');
  assert.equal(dec.docId, DOC);
});

// ── OPEN_SUBDOC ───────────────────────────────────────────────────────

test('OPEN_SUBDOC round-trip with empty state_vector', () => {
  const { dec, enc } = roundtrip({
    type: 'open_subdoc',
    docId: DOC,
    subdocGuid: 'page-1',
    stateVector: new Uint8Array(0),
  });
  // Layout: [01][02][16-byte uuid][varuint(6)]"page-1"[varuint(0)]
  const guid = new TextEncoder().encode('page-1');
  const expected = concat(
    bytes(0x01, 0x02),
    new Uint8Array(DOC_BYTES),
    bytes(guid.length),
    guid,
    bytes(0),
  );
  assert.deepEqual([...enc], [...expected]);
  assert.equal(dec.subdocGuid, 'page-1');
  assert.equal(dec.stateVector.length, 0);
});

test('OPEN_SUBDOC carries non-empty state vector bytes', () => {
  const sv = new Uint8Array([0xaa, 0xbb, 0xcc]);
  const { dec } = roundtrip({
    type: 'open_subdoc',
    docId: DOC,
    subdocGuid: 'page-1',
    stateVector: sv,
  });
  assert.deepEqual([...dec.stateVector], [...sv]);
});

test('OPEN_SUBDOC rejects a state vector above its dedicated cap', () => {
  assert.throws(
    () => encodeFrame({
      type: 'open_subdoc',
      docId: DOC,
      subdocGuid: 'page-1',
      stateVector: new Uint8Array(MAX_STATE_VECTOR_BYTES + 1),
    }),
    /stateVector exceeds .* byte cap/,
  );
});

// ── SYNC_UPDATE ───────────────────────────────────────────────────────

test('SYNC_UPDATE round-trip preserves clientSeq + update bytes', () => {
  const update = new Uint8Array(64).map((_, i) => (i * 7) & 0xff);
  const { dec, enc } = roundtrip({
    type: 'sync_update',
    docId: DOC,
    subdocGuid: 'page-1',
    update,
    clientSeq: 0xdead_beef >>> 0,
  });
  // Last four bytes are the clientSeq big-endian.
  const tail = enc.subarray(enc.length - 4);
  assert.deepEqual([...tail], [0xde, 0xad, 0xbe, 0xef]);
  assert.equal(dec.clientSeq, 0xdead_beef >>> 0);
  assert.deepEqual([...dec.update], [...update]);
});

test('SYNC_UPDATE round-trips a durable replay above the legacy 512 KiB transport cap', () => {
  const update = new Uint8Array(640 * 1024);
  update.fill(0x5a);
  const { dec, enc } = roundtrip({
    type: 'sync_update',
    docId: DOC,
    subdocGuid: 'page-1',
    update,
    clientSeq: 7,
  });
  assert.ok(enc.length > 512 * 1024);
  assert.equal(dec.update.length, update.length);
  assert.equal(dec.update[dec.update.length - 1], 0x5a);
});

test('SYNC_UPDATE rejects a payload above the acknowledged update cap', () => {
  assert.throws(
    () => encodeFrame({
      type: 'sync_update',
      docId: DOC,
      subdocGuid: 'page-1',
      update: new Uint8Array(MAX_UPDATE_BYTES + 1),
      clientSeq: 8,
    }),
    /update exceeds .* byte cap/,
  );
});

// ── SYNC_UPDATE_BATCH ─────────────────────────────────────────────────

test('SYNC_UPDATE_BATCH round-trip preserves merged_update bytes', () => {
  const merged = new Uint8Array(8).map((_, i) => i + 1);
  const { dec } = roundtrip({
    type: 'sync_update_batch',
    docId: DOC,
    subdocGuid: 'page-2',
    mergedUpdate: merged,
  });
  assert.equal(dec.subdocGuid, 'page-2');
  assert.deepEqual([...dec.mergedUpdate], [...merged]);
});

// ── ACK_SEQ ───────────────────────────────────────────────────────────

test('ACK_SEQ round-trip with u64 BigInts at the boundary', () => {
  const big = (1n << 53n) + 7n; // > Number.MAX_SAFE_INTEGER
  const { dec, enc } = roundtrip({
    type: 'ack_seq',
    docId: DOC,
    subdocGuid: 'p',
    clientId: 12345n,
    clientSeq: 1,
    batchSeq: big,
  });
  assert.equal(typeof dec.clientId, 'bigint');
  assert.equal(typeof dec.batchSeq, 'bigint');
  assert.equal(dec.clientId, 12345n);
  assert.equal(dec.batchSeq, big);
  // The final 8 bytes of the encoded frame should equal `big` BE.
  const tail = enc.subarray(enc.length - 8);
  assert.deepEqual(
    [...tail],
    [0, 0x20, 0, 0, 0, 0, 0, 0x07], // big = 0x0020_0000_0000_0007
  );
});

// ── AWARENESS ─────────────────────────────────────────────────────────

test('AWARENESS round-trip carries opaque awareness bytes', () => {
  const aware = new Uint8Array([0x01, 0x42, 0x99]);
  const { dec } = roundtrip({
    type: 'awareness',
    docId: DOC,
    subdocGuid: 'page-1',
    awarenessState: aware,
  });
  assert.deepEqual([...dec.awarenessState], [...aware]);
});

test('DOC_EVENT round-trip matches the Rust revision-invalidation frame', () => {
  const payload = new TextEncoder().encode(JSON.stringify({
    kind: 'version_restored',
    revision: 42,
    reload_required: true,
  }));
  const { enc, dec } = roundtrip({
    type: 'doc_event',
    docId: DOC,
    payload,
  });
  assert.equal(enc[1], FrameType.DOC_EVENT);
  assert.equal(dec.type, 'doc_event');
  assert.equal(dec.docId, DOC);
  assert.deepEqual([...dec.payload], [...payload]);
});

test('SESSION_STATUS round-trip carries admission mode and live counts', () => {
  const { enc, dec } = roundtrip({
    type: 'session_status',
    mode: 'view',
    role: 'editor',
    reason: 'editor_limit',
    participants: 237,
    editors: 200,
    documentRevision: 41n,
  });
  assert.equal(enc[1], FrameType.SESSION_STATUS);
  assert.deepEqual(dec, {
    type: 'session_status',
    mode: 'view',
    role: 'editor',
    reason: 'editor_limit',
    participants: 237,
    editors: 200,
    documentRevision: 41n,
  });
});

test('SESSION_STATUS decoder remains compatible with a protocol-v2 frame without revision', () => {
  const v3 = encodeFrame({
    type: 'session_status',
    mode: 'edit',
    role: 'editor',
    reason: '',
    participants: 2,
    editors: 2,
    documentRevision: 41n,
  });
  const v2 = v3.slice(0, -8);
  assert.deepEqual(decodeFrame(v2), {
    type: 'session_status',
    mode: 'edit',
    role: 'editor',
    reason: '',
    participants: 2,
    editors: 2,
    documentRevision: null,
  });
});

// ── MIGRATE ───────────────────────────────────────────────────────────

test('MIGRATE byte layout = ver + typ + new_url + node_id + token', () => {
  const enc = encodeFrame({
    type: 'migrate',
    newUrl: 'ws://b/ws',
    nodeId: 'node-b',
    token: '',
  });
  const newUrl = new TextEncoder().encode('ws://b/ws');
  const nodeId = new TextEncoder().encode('node-b');
  const expected = concat(
    bytes(0x01, 0x0f),
    bytes(newUrl.length),
    newUrl,
    bytes(nodeId.length),
    nodeId,
    bytes(0), // empty token
  );
  assert.deepEqual([...enc], [...expected]);
});

test('MIGRATE round-trip preserves all three strings', () => {
  const { dec } = roundtrip({
    type: 'migrate',
    newUrl: 'ws://realtime-007.example.com/ws',
    nodeId: 'realtime-007',
    token: 'eyJ...',
  });
  assert.equal(dec.newUrl, 'ws://realtime-007.example.com/ws');
  assert.equal(dec.nodeId, 'realtime-007');
  assert.equal(dec.token, 'eyJ...');
});

// ── ERROR ─────────────────────────────────────────────────────────────

test('ERROR byte layout = ver + typ + u16 code + string msg', () => {
  const enc = encodeFrame({ type: 'error', code: 4001, msg: 'auth_failed' });
  const msg = new TextEncoder().encode('auth_failed');
  // 4001 = 0x0FA1
  const expected = concat(
    bytes(0x01, 0x0d, 0x0f, 0xa1, msg.length),
    msg,
  );
  assert.deepEqual([...enc], [...expected]);
});

test('ERROR round-trip preserves code + msg', () => {
  const { dec } = roundtrip({ type: 'error', code: 4029, msg: 'rate limited' });
  assert.equal(dec.code, 4029);
  assert.equal(dec.msg, 'rate limited');
});

// ── CLOSE / PING / PONG ───────────────────────────────────────────────

test('CLOSE round-trip preserves reason string', () => {
  const { dec } = roundtrip({ type: 'close', reason: 'slow_consumer' });
  assert.equal(dec.reason, 'slow_consumer');
});

test('PING and PONG round-trip to themselves (no payload)', () => {
  const ping = roundtrip({ type: 'ping' });
  assert.equal(ping.dec.type, 'ping');
  assert.equal(ping.enc.length, 2);
  const pong = roundtrip({ type: 'pong' });
  assert.equal(pong.dec.type, 'pong');
});

// ── Tiny ad-hoc writer for the over-cap test (used above) ─────────────

class Writer {
  constructor() {
    this.buf = [];
  }
  push(b) {
    this.buf.push(b);
  }
  varuint(n) {
    let v = BigInt(n);
    while (true) {
      const byte = Number(v & 0x7fn);
      v >>= 7n;
      if (v === 0n) {
        this.buf.push(byte);
        return;
      }
      this.buf.push(byte | 0x80);
    }
  }
  toBytes() {
    return new Uint8Array(this.buf);
  }
}

// ── M14.x: SUBSCRIBE_COMMENTS + COMMENT_EVENT round-trip ──────────────

test('SUBSCRIBE_COMMENTS round-trip preserves docId', () => {
  const { dec } = roundtrip({
    type: 'subscribe_comments',
    docId: '019e44f7-1234-7000-89ab-cdef01234567',
  });
  assert.equal(dec.type, 'subscribe_comments');
  assert.equal(dec.docId, '019e44f7-1234-7000-89ab-cdef01234567');
});

test('COMMENT_EVENT round-trip preserves docId + JSON payload', () => {
  const json = JSON.stringify({
    kind: 'created',
    comment_id: '019e44f7-1111-7000-aaaa-bbbbcccccccc',
    document_id: '019e44f7-1234-7000-89ab-cdef01234567',
    actor_user_id: '019e44f7-2222-7000-dddd-eeeeffff0000',
    body_excerpt: 'Hello @alice@figma.local',
  });
  const payload = new TextEncoder().encode(json);
  const { dec } = roundtrip({
    type: 'comment_event',
    docId: '019e44f7-1234-7000-89ab-cdef01234567',
    payload,
  });
  assert.equal(dec.type, 'comment_event');
  assert.equal(dec.docId, '019e44f7-1234-7000-89ab-cdef01234567');
  assert.deepEqual(Array.from(dec.payload), Array.from(payload));
});

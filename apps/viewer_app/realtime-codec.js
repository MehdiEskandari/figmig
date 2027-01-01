// M8.2 — full binary realtime frame codec.
//
// Mirror of `figma-protocol::realtime::Frame` (see
// backend/crates/figma-protocol/src/realtime.rs). Every frame
// starts with `ver: u8` (0x01) + `typ: u8` (FrameType), followed
// by a type-specific payload.
//
// Wire encodings:
//   varuint     LEB128 unsigned
//   uuid        16 raw bytes, big-endian per RFC 4122
//   string      varuint length + UTF-8 bytes
//   bytes       varuint length + raw bytes
//   u16/u32/u64 fixed-width big-endian
//
// JS-side representation (the `Frame` shapes returned by decode /
// accepted by encode) uses plain objects with a `type` discriminator
// in snake_case so the wire and the runtime shape match by
// inspection. Notable JS-vs-Rust mappings:
//
//   - UUIDs are canonical strings (`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`).
//   - byte buffers (`update`, `state_vector`, `merged_update`,
//     `awareness_state`, `jwt`) are `Uint8Array`s.
//   - u32 fields use Number; u64 fields use `BigInt` because the
//     server can send batch_seq values that exceed 2^53.

(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  } else {
    root.FigmaRealtimeCodec = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PROTOCOL_VERSION = 0x01;

  /// One-to-one with the Rust `FrameType` enum.
  const FrameType = Object.freeze({
    AUTH: 0x00,
    OPEN_DOC: 0x01,
    OPEN_SUBDOC: 0x02,
    CLOSE_SUBDOC: 0x03,
    SYNC_UPDATE: 0x04,
    SYNC_UPDATE_BATCH: 0x05,
    ACK_SEQ: 0x06,
    AWARENESS: 0x07,
    SUBSCRIBE_AWARENESS: 0x08,
    SUBSCRIBE_COMMENTS: 0x09,
    COMMENT_EVENT: 0x0a,
    PING: 0x0b,
    PONG: 0x0c,
    ERROR: 0x0d,
    CLOSE: 0x0e,
    MIGRATE: 0x0f,
    DOC_EVENT: 0x10,
    MEMBER_EVENT: 0x11,
    SESSION_STATUS: 0x12,
  });

  // Wire-format hard caps (Rust source of truth).
  const MAX_STATE_VECTOR_BYTES = 256 * 1024;
  const MAX_UPDATE_BYTES = 8 * 1024 * 1024;
  const MAX_STRING_BYTES = 4 * 1024;
  const MAX_JWT_BYTES = 8 * 1024;
  const MAX_AWARENESS_BYTES = 64 * 1024;
  const MAX_BATCH_BYTES = 8 * 1024 * 1024;

  // ── Writer ────────────────────────────────────────────────────────────

  class Writer {
    constructor() {
      this._chunks = []; // Array<Uint8Array | number[]>
      this._len = 0;
    }
    _push(arr) {
      this._chunks.push(arr);
      this._len += arr.length;
    }
    u8(n) {
      this._push([n & 0xff]);
    }
    u16(n) {
      this._push([(n >>> 8) & 0xff, n & 0xff]);
    }
    u32(n) {
      this._push([
        (n >>> 24) & 0xff,
        (n >>> 16) & 0xff,
        (n >>> 8) & 0xff,
        n & 0xff,
      ]);
    }
    u64(n) {
      const big = typeof n === 'bigint' ? n : BigInt(n);
      const out = new Array(8);
      let v = big & 0xffffffffffffffffn;
      for (let i = 7; i >= 0; i -= 1) {
        out[i] = Number(v & 0xffn);
        v >>= 8n;
      }
      this._push(out);
    }
    varuint(n) {
      let v = typeof n === 'bigint' ? n : BigInt(n);
      const out = [];
      while (true) {
        const byte = Number(v & 0x7fn);
        v >>= 7n;
        if (v === 0n) {
          out.push(byte);
          break;
        }
        out.push(byte | 0x80);
      }
      this._push(out);
    }
    uuid(str) {
      this._push(uuidParse(str));
    }
    bytes(arr) {
      if (!(arr instanceof Uint8Array)) {
        throw new TypeError('codec: bytes() expects Uint8Array');
      }
      this.varuint(arr.length);
      this._push(arr);
    }
    string(str) {
      const enc = new TextEncoder();
      const b = enc.encode(String(str));
      this.varuint(b.length);
      this._push(b);
    }
    finish() {
      const out = new Uint8Array(this._len);
      let off = 0;
      for (const c of this._chunks) {
        if (c instanceof Uint8Array) {
          out.set(c, off);
          off += c.length;
        } else {
          for (let i = 0; i < c.length; i += 1) out[off + i] = c[i];
          off += c.length;
        }
      }
      return out;
    }
  }

  // ── Reader ────────────────────────────────────────────────────────────

  class Reader {
    constructor(bytes) {
      this._bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      this._pos = 0;
    }
    _need(n) {
      if (this._bytes.length - this._pos < n) {
        throw new Error(
          `codec: truncated frame — need ${n} more byte(s) at offset ${this._pos}`,
        );
      }
    }
    eof() {
      return this._pos >= this._bytes.length;
    }
    u8() {
      this._need(1);
      return this._bytes[this._pos++];
    }
    u16() {
      this._need(2);
      const hi = this._bytes[this._pos++];
      const lo = this._bytes[this._pos++];
      return (hi << 8) | lo;
    }
    u32() {
      this._need(4);
      const b = this._bytes;
      const v =
        b[this._pos] * 0x1000000 +
        ((b[this._pos + 1] << 16) | (b[this._pos + 2] << 8) | b[this._pos + 3]);
      this._pos += 4;
      return v >>> 0;
    }
    u64() {
      this._need(8);
      let v = 0n;
      for (let i = 0; i < 8; i += 1) {
        v = (v << 8n) | BigInt(this._bytes[this._pos + i]);
      }
      this._pos += 8;
      return v;
    }
    varuint() {
      let result = 0n;
      let shift = 0n;
      while (true) {
        this._need(1);
        const byte = this._bytes[this._pos++];
        result |= BigInt(byte & 0x7f) << shift;
        if ((byte & 0x80) === 0) {
          // Most varuints are small length prefixes; surface as
          // Number so callers don't have to BigInt-coerce. Anything
          // > MAX_SAFE_INTEGER would mean a pathologically large
          // frame anyway; we throw to signal.
          if (result > Number.MAX_SAFE_INTEGER) {
            throw new Error('codec: varuint exceeds safe integer range');
          }
          return Number(result);
        }
        shift += 7n;
        if (shift >= 64n) {
          throw new Error('codec: varuint overflow (> 64 bits)');
        }
      }
    }
    uuid() {
      this._need(16);
      const out = uuidFormat(this._bytes.subarray(this._pos, this._pos + 16));
      this._pos += 16;
      return out;
    }
    bytes(limit) {
      const n = this.varuint();
      if (n > limit) {
        throw new Error(`codec: bytes payload of ${n} exceeds ${limit}-byte cap`);
      }
      this._need(n);
      const out = this._bytes.slice(this._pos, this._pos + n);
      this._pos += n;
      return out;
    }
    string(limit) {
      const raw = this.bytes(limit);
      return new TextDecoder('utf-8', { fatal: true }).decode(raw);
    }
  }

  // ── UUID helpers ──────────────────────────────────────────────────────

  const UUID_RE = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})$/i;

  function uuidParse(str) {
    if (typeof str !== 'string') {
      throw new TypeError('codec: uuid must be a string');
    }
    const m = UUID_RE.exec(str.toLowerCase());
    if (!m) throw new Error(`codec: malformed uuid: ${str}`);
    const hex = (m[1] + m[2] + m[3] + m[4] + m[5]).toLowerCase();
    const out = new Uint8Array(16);
    for (let i = 0; i < 16; i += 1) {
      out[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return out;
  }

  function uuidFormat(bytes) {
    const hex = [];
    for (let i = 0; i < 16; i += 1) {
      hex.push(bytes[i].toString(16).padStart(2, '0'));
    }
    return (
      hex.slice(0, 4).join('') +
      '-' +
      hex.slice(4, 6).join('') +
      '-' +
      hex.slice(6, 8).join('') +
      '-' +
      hex.slice(8, 10).join('') +
      '-' +
      hex.slice(10, 16).join('')
    );
  }

  // ── Encode ────────────────────────────────────────────────────────────

  function encodeFrame(frame) {
    if (!frame || typeof frame !== 'object' || typeof frame.type !== 'string') {
      throw new TypeError("codec: encodeFrame expects { type: string, ... }");
    }
    const w = new Writer();
    w.u8(PROTOCOL_VERSION);
    switch (frame.type) {
      case 'auth':
        w.u8(FrameType.AUTH);
        w.bytes(textToBytes(frame.jwt));
        break;
      case 'open_doc':
        w.u8(FrameType.OPEN_DOC);
        w.uuid(frame.docId);
        break;
      case 'open_subdoc':
        w.u8(FrameType.OPEN_SUBDOC);
        w.uuid(frame.docId);
        w.string(frame.subdocGuid);
        w.bytes(boundedBytes(frame.stateVector, MAX_STATE_VECTOR_BYTES, 'stateVector'));
        break;
      case 'close_subdoc':
        w.u8(FrameType.CLOSE_SUBDOC);
        w.uuid(frame.docId);
        w.string(frame.subdocGuid);
        break;
      case 'sync_update':
        w.u8(FrameType.SYNC_UPDATE);
        w.uuid(frame.docId);
        w.string(frame.subdocGuid);
        w.bytes(boundedBytes(frame.update, MAX_UPDATE_BYTES, 'update'));
        w.u32(frame.clientSeq >>> 0);
        break;
      case 'sync_update_batch':
        w.u8(FrameType.SYNC_UPDATE_BATCH);
        w.uuid(frame.docId);
        w.string(frame.subdocGuid);
        w.bytes(boundedBytes(frame.mergedUpdate, MAX_BATCH_BYTES, 'mergedUpdate'));
        break;
      case 'ack_seq':
        w.u8(FrameType.ACK_SEQ);
        w.uuid(frame.docId);
        w.string(frame.subdocGuid);
        w.u64(frame.clientId);
        w.u32(frame.clientSeq >>> 0);
        w.u64(frame.batchSeq);
        break;
      case 'awareness':
        w.u8(FrameType.AWARENESS);
        w.uuid(frame.docId);
        w.string(frame.subdocGuid);
        w.bytes(coerceBytes(frame.awarenessState));
        break;
      case 'subscribe_awareness':
        w.u8(FrameType.SUBSCRIBE_AWARENESS);
        w.uuid(frame.docId);
        w.string(frame.subdocGuid);
        w.u16(frame.maxOthers & 0xffff);
        break;
      case 'subscribe_comments':
        // M14.x — opt this connection into live comment events.
        w.u8(FrameType.SUBSCRIBE_COMMENTS);
        w.uuid(frame.docId);
        break;
      case 'comment_event':
        // Server-broadcast only; encode included for symmetry +
        // round-trip tests. Payload is the opaque JSON bytes.
        w.u8(FrameType.COMMENT_EVENT);
        w.uuid(frame.docId);
        w.bytes(coerceBytes(frame.payload));
        break;
      case 'doc_event':
        w.u8(FrameType.DOC_EVENT);
        w.uuid(frame.docId);
        w.bytes(coerceBytes(frame.payload));
        break;
      case 'member_event':
        w.u8(FrameType.MEMBER_EVENT);
        w.uuid(frame.workspaceId);
        w.bytes(coerceBytes(frame.payload));
        break;
      case 'session_status':
        w.u8(FrameType.SESSION_STATUS);
        w.string(frame.mode);
        w.string(frame.role);
        w.string(frame.reason || '');
        w.u16(frame.participants & 0xffff);
        w.u16(frame.editors & 0xffff);
        w.u64(frame.documentRevision || 0);
        break;
      case 'ping':
        w.u8(FrameType.PING);
        break;
      case 'pong':
        w.u8(FrameType.PONG);
        break;
      case 'error':
        w.u8(FrameType.ERROR);
        w.u16(frame.code & 0xffff);
        w.string(frame.msg);
        break;
      case 'close':
        w.u8(FrameType.CLOSE);
        w.string(frame.reason);
        break;
      case 'migrate':
        w.u8(FrameType.MIGRATE);
        w.string(frame.newUrl);
        w.string(frame.nodeId);
        w.string(frame.token);
        break;
      default:
        throw new Error(`codec: unknown frame type "${frame.type}"`);
    }
    return w.finish();
  }

  // ── Decode ────────────────────────────────────────────────────────────

  function decodeFrame(bytes) {
    const r = new Reader(bytes);
    const ver = r.u8();
    if (ver !== PROTOCOL_VERSION) {
      throw new Error(`codec: unknown protocol version 0x${ver.toString(16)}`);
    }
    const typ = r.u8();
    let frame;
    switch (typ) {
      case FrameType.AUTH:
        frame = { type: 'auth', jwt: bytesToText(r.bytes(MAX_JWT_BYTES)) };
        break;
      case FrameType.OPEN_DOC:
        frame = { type: 'open_doc', docId: r.uuid() };
        break;
      case FrameType.OPEN_SUBDOC:
        frame = {
          type: 'open_subdoc',
          docId: r.uuid(),
          subdocGuid: r.string(MAX_STRING_BYTES),
          stateVector: r.bytes(MAX_STATE_VECTOR_BYTES),
        };
        break;
      case FrameType.CLOSE_SUBDOC:
        frame = {
          type: 'close_subdoc',
          docId: r.uuid(),
          subdocGuid: r.string(MAX_STRING_BYTES),
        };
        break;
      case FrameType.SYNC_UPDATE:
        frame = {
          type: 'sync_update',
          docId: r.uuid(),
          subdocGuid: r.string(MAX_STRING_BYTES),
          update: r.bytes(MAX_UPDATE_BYTES),
          clientSeq: r.u32(),
        };
        break;
      case FrameType.SYNC_UPDATE_BATCH:
        frame = {
          type: 'sync_update_batch',
          docId: r.uuid(),
          subdocGuid: r.string(MAX_STRING_BYTES),
          mergedUpdate: r.bytes(MAX_BATCH_BYTES),
        };
        break;
      case FrameType.ACK_SEQ:
        frame = {
          type: 'ack_seq',
          docId: r.uuid(),
          subdocGuid: r.string(MAX_STRING_BYTES),
          clientId: r.u64(),
          clientSeq: r.u32(),
          batchSeq: r.u64(),
        };
        break;
      case FrameType.AWARENESS:
        frame = {
          type: 'awareness',
          docId: r.uuid(),
          subdocGuid: r.string(MAX_STRING_BYTES),
          awarenessState: r.bytes(MAX_AWARENESS_BYTES),
        };
        break;
      case FrameType.SUBSCRIBE_AWARENESS:
        frame = {
          type: 'subscribe_awareness',
          docId: r.uuid(),
          subdocGuid: r.string(MAX_STRING_BYTES),
          maxOthers: r.u16(),
        };
        break;
      case FrameType.SUBSCRIBE_COMMENTS:
        frame = { type: 'subscribe_comments', docId: r.uuid() };
        break;
      case FrameType.COMMENT_EVENT:
        // Server-broadcast — viewer sees this when another user
        // creates/updates/deletes a comment on the open doc.
        frame = {
          type: 'comment_event',
          docId: r.uuid(),
          payload: r.bytes(MAX_AWARENESS_BYTES),
        };
        break;
      case FrameType.DOC_EVENT:
        frame = {
          type: 'doc_event',
          docId: r.uuid(),
          payload: r.bytes(MAX_AWARENESS_BYTES),
        };
        break;
      case FrameType.MEMBER_EVENT:
        frame = {
          type: 'member_event',
          workspaceId: r.uuid(),
          payload: r.bytes(MAX_AWARENESS_BYTES),
        };
        break;
      case FrameType.SESSION_STATUS:
        frame = {
          type: 'session_status',
          mode: r.string(MAX_STRING_BYTES),
          role: r.string(MAX_STRING_BYTES),
          reason: r.string(MAX_STRING_BYTES),
          participants: r.u16(),
          editors: r.u16(),
          // Protocol v2 ended after `editors`; tolerate that frame during a
          // rolling restart while protocol v3 appends the durable revision.
          documentRevision: r.eof() ? null : r.u64(),
        };
        break;
      case FrameType.PING:
        frame = { type: 'ping' };
        break;
      case FrameType.PONG:
        frame = { type: 'pong' };
        break;
      case FrameType.ERROR:
        frame = {
          type: 'error',
          code: r.u16(),
          msg: r.string(MAX_STRING_BYTES),
        };
        break;
      case FrameType.CLOSE:
        frame = { type: 'close', reason: r.string(MAX_STRING_BYTES) };
        break;
      case FrameType.MIGRATE:
        frame = {
          type: 'migrate',
          newUrl: r.string(MAX_STRING_BYTES),
          nodeId: r.string(MAX_STRING_BYTES),
          token: r.string(MAX_STRING_BYTES),
        };
        break;
      default:
        throw new Error(`codec: unknown frame type 0x${typ.toString(16)}`);
    }
    if (!r.eof()) {
      throw new Error('codec: trailing bytes after frame payload');
    }
    return frame;
  }

  // ── Convenience: keep the M8.1 AUTH-encoder API ───────────────────────

  function encodeAuthFrame(jwt) {
    return encodeFrame({ type: 'auth', jwt });
  }

  // ── Small helpers ─────────────────────────────────────────────────────

  function textToBytes(s) {
    if (s instanceof Uint8Array) return s;
    if (typeof s !== 'string' || s.length === 0) {
      throw new Error('codec: expected non-empty string');
    }
    return new TextEncoder().encode(s);
  }

  function bytesToText(b) {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  }

  function coerceBytes(v) {
    if (v instanceof Uint8Array) return v;
    if (v instanceof ArrayBuffer) return new Uint8Array(v);
    if (v == null) return new Uint8Array(0);
    throw new TypeError('codec: expected Uint8Array / ArrayBuffer / null');
  }

  function boundedBytes(value, limit, field) {
    const bytes = coerceBytes(value);
    if (bytes.length > limit) {
      throw new RangeError(
        `codec: ${field} exceeds ${limit} byte cap (got ${bytes.length})`,
      );
    }
    return bytes;
  }

  return {
    PROTOCOL_VERSION,
    FrameType,
    encodeFrame,
    decodeFrame,
    encodeAuthFrame,
    // Exposed for the realtime-client transport + tests.
    uuidParse,
    uuidFormat,
    MAX_STATE_VECTOR_BYTES,
    MAX_UPDATE_BYTES,
    MAX_STRING_BYTES,
    MAX_JWT_BYTES,
    MAX_AWARENESS_BYTES,
    MAX_BATCH_BYTES,
  };
});

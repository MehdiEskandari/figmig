// M8.2 — protocol orchestrator sitting above the M8.1 transport.
//
// `RealtimeClient` (M8.1) handles the WebSocket lifecycle and is
// frame-agnostic. `RealtimeSync` (this module) implements the
// protocol semantics: send OPEN_DOC + OPEN_SUBDOC once AUTH is
// in flight, decode incoming frames, dispatch
// SYNC_UPDATE_BATCH / ACK_SEQ / ERROR / MIGRATE, and encode
// outbound SYNC_UPDATE frames from local edits.
//
// Y.Doc binding is intentionally pluggable — this module exposes
// `applyUpdate(bytes)` / `getStateVector()` hooks rather than
// hard-wiring a particular CRDT library. M8.3 wires those hooks
// to a real Yjs document.

(function (root, factory) {
  const codec =
    typeof module === 'object' && module.exports
      ? require('./realtime-codec.js')
      : root.FigmaRealtimeCodec;
  const transport =
    typeof module === 'object' && module.exports
      ? require('./realtime-client.js')
      : root.FigmaRealtime;
  if (!codec || !transport) {
    throw new Error(
      'realtime-sync: realtime-codec and realtime-client must be loaded first',
    );
  }
  const exported = factory(codec, transport);
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  } else {
    root.FigmaRealtimeSync = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (codec, transport) {
  'use strict';

  const { encodeFrame, decodeFrame } = codec;
  const { RealtimeClient } = transport;

  // Per-document state machine. The transitions are deliberately
  // narrow — the protocol has well-defined linear states and
  // surprises (an unexpected frame, an out-of-order ACK) get
  // surfaced to the caller as errors rather than guessed at.
  const STATE = Object.freeze({
    IDLE: 'idle',                    // before start()
    CONNECTING: 'connecting',        // transport opening / AUTH inflight
    OPENING_DOC: 'opening_doc',      // sent OPEN_DOC, about to send OPEN_SUBDOC
    READY: 'ready',                  // SyncUpdateBatch catch-up received
    STATIC: 'static',                // 500-person cap: snapshot only, no live socket
    MIGRATING: 'migrating',          // got MIGRATE, reconnect in flight
    CLOSED: 'closed',                // stop() called or fatal error
  });

  /// Outbound `sendUpdate()` returns a promise that resolves when
  /// the corresponding ACK_SEQ arrives. The state lives here so
  /// retries / disconnects can reject in-flight promises.
  function makePending() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  class RealtimeSync {
    constructor(opts) {
      const {
        client,
        docId,
        page,
        applyUpdate,
        getStateVector,
        onReady,
        onError,
        onClose,
        // Awareness inbound — caller-supplied (defaults to noop so
        // a sync built without awareness wiring quietly drops the
        // server's broadcasts).
        onAwareness,
        // M14.x — comment-event inbound. Called with the raw JSON
        // bytes of an `events.comments.{docId}` payload whenever
        // the server fans one out. The viewer's comments panel
        // decodes + refreshes on it.
        onCommentEvent,
        // Document lifecycle/history events are auto-subscribed by OPEN_DOC.
        // A version restore or merge can carry a revision invalidation that
        // requires the host to discard its old in-memory CRDT.
        onDocEvent,
        onMemberEvent,
        // Optional host-owned migration callback. When present the host is
        // responsible for re-minting a session; this is required for live
        // authorization changes because reconnecting with the old JWT would
        // preserve stale capabilities. Without it, retain the legacy
        // transport-only reconnect behavior for standalone consumers.
        onMigrate,
        onSessionStatus,
        onFrame,
        // Figma displays at most 200 ordinary multiplayer cursors.
        // The server uses this recipient hint to bound awareness
        // fan-out work before the viewer applies its own visible cap.
        maxAwarenessOthers = 200,
        // For tests: override the source of monotonic client_seq
        // values. Default is a closure-local counter starting at 1.
        clientSeqSource,
      } = opts || {};
      if (!client || !(client instanceof RealtimeClient)) {
        throw new TypeError('RealtimeSync requires { client: RealtimeClient }');
      }
      if (typeof docId !== 'string' || !docId) {
        throw new TypeError('RealtimeSync requires a docId string');
      }
      if (typeof page !== 'string' || !page) {
        throw new TypeError('RealtimeSync requires a page (subdoc guid) string');
      }
      if (typeof applyUpdate !== 'function') {
        throw new TypeError('RealtimeSync requires an applyUpdate(bytes) callback');
      }
      this._client = client;
      this._docId = docId;
      this._page = page;
      this._applyUpdate = applyUpdate;
      this._getStateVector =
        typeof getStateVector === 'function' ? getStateVector : () => new Uint8Array(0);
      this._onReady = onReady || noop;
      this._onError = onError || noop;
      this._onClose = onClose || noop;
      this._onAwareness = onAwareness || noop;
      this._onCommentEvent = onCommentEvent || noop;
      this._onDocEvent = onDocEvent || noop;
      this._onMemberEvent = onMemberEvent || noop;
      this._onMigrate = typeof onMigrate === 'function' ? onMigrate : null;
      this._onSessionStatus = onSessionStatus || noop;
      this._onFrame = onFrame || noop;
      this._maxAwarenessOthers = Math.max(
        0,
        Math.min(0xffff, Number(maxAwarenessOthers) || 0),
      );
      let nextSeq = 1;
      this._clientSeqSource =
        clientSeqSource ||
        (() => {
          // u32 wraparound mirrors the Rust client_seq field.
          const seq = nextSeq >>> 0;
          nextSeq = (nextSeq + 1) >>> 0 || 1;
          return seq;
        });
      this._state = STATE.IDLE;
      this._canEdit = true;
      this._sessionStatus = null;
      // client_seq -> pending { resolve, reject }
      this._pending = new Map();
      // Bind once so we can remove listeners cleanly.
      this._onClientOpen = this._handleOpen.bind(this);
      this._onClientMessage = this._handleMessage.bind(this);
      this._onClientClose = this._handleClose.bind(this);
      this._onClientError = this._handleClientError.bind(this);
      this._wireClient();
    }

    get state() {
      return this._state;
    }

    get sessionStatus() {
      return this._sessionStatus;
    }

    /// Begin (or resume) the sync session. Idempotent: subsequent
    /// calls are no-ops while a session is in flight.
    start() {
      if (this._state !== STATE.IDLE && this._state !== STATE.CLOSED) return;
      this._state = STATE.CONNECTING;
      this._client.connect();
    }

    /// Stop the session and reject any in-flight `sendUpdate`
    /// promises. Idempotent.
    stop() {
      if (this._state === STATE.CLOSED) return;
      this._state = STATE.CLOSED;
      this._rejectAllPending(new Error('sync stopped'));
      this._client.disconnect();
    }

    /// Emit a local awareness update over the wire. Awareness
    /// frames are fire-and-forget — the server doesn't ACK them
    /// (M5's awareness coalescer broadcasts at 30Hz with
    /// latest-wins-per-origin semantics, so an `awarenessState`
    /// payload supersedes any earlier in-flight value from the
    /// same client). No Promise is returned for that reason.
    sendAwareness(awarenessBytes) {
      if (!(awarenessBytes instanceof Uint8Array)) {
        throw new TypeError('sendAwareness(): bytes must be a Uint8Array');
      }
      if (this._state !== STATE.READY) {
        throw new Error(`sendAwareness(): not ready (state=${this._state})`);
      }
      this._client.send(
        encodeFrame({
          type: 'awareness',
          docId: this._docId,
          subdocGuid: this._page,
          awarenessState: awarenessBytes,
        }),
      );
    }

    /// Emit a local Yjs/Yrs update over the wire. Returns a Promise
    /// that resolves with `{ clientSeq, batchSeq }` when the server
    /// ACKs the update.
    ///
    /// The bytes argument must be a v2 update — that's what the
    /// server expects (`Update::decode_v2`) and what
    /// `Y.Doc::transact().encode_state_as_update_v2(&sv)` produces.
    sendUpdate(updateBytes) {
      if (!(updateBytes instanceof Uint8Array)) {
        throw new TypeError('sendUpdate(): bytes must be a Uint8Array');
      }
      if (this._state !== STATE.READY) {
        throw new Error(`sendUpdate(): not ready (state=${this._state})`);
      }
      if (!this._canEdit) {
        throw new Error('sendUpdate(): session is read-only');
      }
      const clientSeq = this._clientSeqSource();
      const frame = {
        type: 'sync_update',
        docId: this._docId,
        subdocGuid: this._page,
        update: updateBytes,
        clientSeq,
      };
      const pending = makePending();
      this._pending.set(clientSeq, pending);
      try {
        this._client.send(encodeFrame(frame));
      } catch (err) {
        this._pending.delete(clientSeq);
        pending.reject(err);
      }
      return pending.promise;
    }

    // ── Internals ───────────────────────────────────────────────────────

    _wireClient() {
      // RealtimeClient was constructed by the caller — patch its
      // event callbacks (Phase: they may be set to no-ops, we chain
      // through to preserve any caller-installed observer).
      const prev = {
        onOpen: this._client._onOpen,
        onMessage: this._client._onMessage,
        onClose: this._client._onClose,
        onError: this._client._onError,
      };
      this._client._onOpen = () => {
        prev.onOpen && safe(() => prev.onOpen());
        this._onClientOpen();
      };
      this._client._onMessage = (buf) => {
        prev.onMessage && safe(() => prev.onMessage(buf));
        this._onClientMessage(buf);
      };
      this._client._onClose = (info) => {
        prev.onClose && safe(() => prev.onClose(info));
        this._onClientClose(info);
      };
      this._client._onError = (err) => {
        prev.onError && safe(() => prev.onError(err));
        this._onClientError(err);
      };
    }

    _handleOpen() {
      // Transport is in `open` state — AUTH has been sent. Walk the
      // protocol handshake from here: OPEN_DOC then OPEN_SUBDOC.
      this._state = STATE.OPENING_DOC;
      try {
        this._client.send(
          encodeFrame({ type: 'open_doc', docId: this._docId }),
        );
        // The server replies to OPEN_DOC with SESSION_STATUS on
        // success or MIGRATE on a foreign owner. We optimistically
        // follow with OPEN_SUBDOC; a static admission or migration
        // closes the socket before that queued frame is processed.
        this._client.send(
          encodeFrame({
            type: 'open_subdoc',
            docId: this._docId,
            subdocGuid: this._page,
            stateVector: this._getStateVector() || new Uint8Array(0),
          }),
        );
        if (this._onAwareness !== noop && this._maxAwarenessOthers > 0) {
          this._client.send(
            encodeFrame({
              type: 'subscribe_awareness',
              docId: this._docId,
              subdocGuid: this._page,
              maxOthers: this._maxAwarenessOthers,
            }),
          );
        }
        // M14.x — opt this connection into live comment events
        // for the open doc. Server fans `events.comments.{docId}`
        // NATS messages back as CommentEvent frames.
        if (this._onCommentEvent !== noop) {
          this._client.send(
            encodeFrame({ type: 'subscribe_comments', docId: this._docId }),
          );
        }
      } catch (err) {
        this._safeError(err);
      }
    }

    _handleMessage(buf) {
      let frame;
      try {
        frame = decodeFrame(new Uint8Array(buf));
      } catch (err) {
        this._safeError(err);
        return;
      }
      safe(() => this._onFrame(frame, buf));
      switch (frame.type) {
        case 'sync_update_batch':
          return this._handleSyncUpdateBatch(frame);
        case 'ack_seq':
          return this._handleAckSeq(frame);
        case 'error':
          return this._handleErrorFrame(frame);
        case 'migrate':
          return this._handleMigrate(frame);
        case 'awareness':
          return this._handleAwareness(frame);
        case 'comment_event':
          // M14.x — server-side fanout of a comment lifecycle
          // event. Hand the opaque JSON bytes to whatever the
          // host installed under `onCommentEvent`.
          if (frame.docId === this._docId && typeof this._onCommentEvent === 'function') {
            safe(() => this._onCommentEvent(frame.payload));
          }
          return;
        case 'doc_event':
          if (frame.docId === this._docId && typeof this._onDocEvent === 'function') {
            safe(() => this._onDocEvent(frame.payload));
          }
          return;
        case 'member_event':
          if (typeof this._onMemberEvent === 'function') {
            safe(() => this._onMemberEvent(frame.payload, frame.workspaceId));
          }
          return;
        case 'session_status':
          return this._handleSessionStatus(frame);
        case 'pong':
        case 'ping':
          // Application-level ping/pong is a liveness signal for
          // hosts that run a watchdog above the transport.
          return;
        default:
          this._safeError(
            new Error(`unexpected server frame: ${frame.type}`),
          );
      }
    }

    _handleSyncUpdateBatch(frame) {
      if (this._state === STATE.STATIC) {
        return;
      }
      if (frame.docId !== this._docId || frame.subdocGuid !== this._page) {
        // Multi-page docs: we only subscribe to one page in M8.2,
        // so anything else is a server bug — surface and continue.
        this._safeError(
          new Error(
            `SYNC_UPDATE_BATCH for unexpected doc/page: ${frame.docId}/${frame.subdocGuid}`,
          ),
        );
        return;
      }
      // Empty merged_update is the M6.5 fast-path: client SV
      // already matched. Apply only when there's something.
      if (frame.mergedUpdate && frame.mergedUpdate.length > 0) {
        try {
          this._applyUpdate(frame.mergedUpdate);
        } catch (err) {
          this._safeError(err);
          return;
        }
      }
      // The first batch after OPEN_SUBDOC is our "you're caught
      // up" signal — transition to READY exactly once.
      if (this._state !== STATE.READY) {
        this._state = STATE.READY;
        safe(() => this._onReady());
      }
    }

    _handleSessionStatus(frame) {
      const mode = String(frame.mode || '').toLowerCase();
      if (!['edit', 'view', 'static'].includes(mode)) {
        this._safeError(new Error(`invalid session status mode: ${frame.mode}`));
        return;
      }
      this._sessionStatus = {
        mode,
        role: String(frame.role || 'viewer').toLowerCase(),
        reason: String(frame.reason || ''),
        participants: Number(frame.participants) || 0,
        editors: Number(frame.editors) || 0,
        documentRevision: frame.documentRevision == null
          ? null
          : Number(frame.documentRevision),
      };
      this._canEdit = mode === 'edit';
      if (mode === 'static') {
        this._state = STATE.STATIC;
        this._rejectAllPending(new Error('session switched to static view'));
      }
      safe(() => this._onSessionStatus(this._sessionStatus));
    }

    _handleAwareness(frame) {
      // Drop frames addressed to a doc/page we're not subscribed to
      // — multi-page docs aren't M8 scope, so anything else is
      // either a stale broadcast or a server bug. Silent ignore
      // (no error surface) keeps the channel quiet.
      if (frame.docId !== this._docId || frame.subdocGuid !== this._page) {
        return;
      }
      // The bytes are opaque to the orchestrator — the adapter
      // (or whoever supplied `onAwareness`) decodes via
      // y-protocols/awareness or equivalent.
      safe(() => this._onAwareness(frame.awarenessState));
    }

    _handleAckSeq(frame) {
      const pending = this._pending.get(frame.clientSeq);
      if (!pending) return; // unknown ACK — ignore
      this._pending.delete(frame.clientSeq);
      pending.resolve({
        clientSeq: frame.clientSeq,
        batchSeq: frame.batchSeq,
      });
    }

    _handleErrorFrame(frame) {
      // Server-emitted ERROR is non-recoverable for the open
      // session: bubble up to the caller and let them decide
      // whether to retry. The transport will close shortly
      // after, which we handle in _handleClose.
      const err = new Error(`server error ${frame.code}: ${frame.msg}`);
      err.code = frame.code;
      this._safeError(err);
    }

    _handleMigrate(frame) {
      // Disconnect + reconnect. A host-installed onMigrate callback owns a
      // *fresh session mint*; blindly reconnecting with the current token is
      // unsafe after a membership/ACL transition because its role claim may
      // be stale. Standalone consumers that omit the callback retain the
      // older fetchAuth-driven reconnect behavior.
      this._state = STATE.MIGRATING;
      this._rejectAllPending(new Error('migrating to new realtime node'));
      const notice = new MigrateNotice(frame.newUrl, frame.nodeId, frame.token);
      this._client.disconnect();
      if (this._onMigrate) {
        // Some transports report their clean close synchronously from
        // disconnect(), which momentarily drives _handleClose to CLOSED.
        // Preserve MIGRATING until the host tears this instance down.
        this._state = STATE.MIGRATING;
        safe(() => this._onMigrate(notice));
        safe(() => this._onError(notice));
        return;
      }
      this._client.connect();
      // Once the new transport reaches `open`, _handleOpen() above
      // will re-run the OPEN_DOC + OPEN_SUBDOC handshake. The
      // server's first SyncUpdateBatch on the new pod will flip
      // state back to READY.
      this._state = STATE.CONNECTING;
      // Surface the migration as a structured event so callers
      // can log / observe routing churn.
      safe(() => this._onError(notice));
    }

    _handleClose(info) {
      if (this._state === STATE.CLOSED) return;
      this._rejectAllPending(new Error('connection closed'));
      if (info && info.stopped) {
        this._state = STATE.CLOSED;
      } else if (this._state !== STATE.MIGRATING && this._state !== STATE.STATIC) {
        this._state = STATE.CONNECTING;
      }
      safe(() => this._onClose(info));
    }

    _handleClientError(err) {
      this._safeError(err);
    }

    _safeError(err) {
      try {
        this._onError(err instanceof Error ? err : new Error(String(err)));
      } catch {
        // Don't propagate observer crashes.
      }
    }

    _rejectAllPending(err) {
      for (const pending of this._pending.values()) {
        try {
          pending.reject(err);
        } catch {
          // ignore
        }
      }
      this._pending.clear();
    }
  }

  /// Subclass of Error used to signal a MIGRATE to onError
  /// observers (callers can `instanceof MigrateNotice` to
  /// distinguish routine routing churn from real errors).
  class MigrateNotice extends Error {
    constructor(newUrl, nodeId, token) {
      super(`migrate to ${nodeId} @ ${newUrl}`);
      this.name = 'MigrateNotice';
      this.newUrl = newUrl;
      this.nodeId = nodeId;
      this.token = token;
    }
  }

  function noop() {}

  function safe(fn) {
    try {
      fn();
    } catch {
      // Observer crashes shouldn't destabilize the orchestrator.
    }
  }

  return { RealtimeSync, STATE, MigrateNotice };
});

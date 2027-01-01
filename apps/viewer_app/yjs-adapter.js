// M8.3 — bind a `Y.Doc` to a `RealtimeSync`.
//
// Layered on top of M8.2:
//
//   Y.Doc                  ←—— editor binds here
//     │
//   YjsAdapter             ←—— this module (origin guard + debounce)
//     │
//   RealtimeSync           ←—— protocol (M8.2)
//     │
//   RealtimeClient         ←—— transport (M8.1)
//     │
//   WebSocket
//
// Responsibilities:
//
//   1. Subscribe to the Y.Doc's `updateV2` event and forward local
//      edits to `RealtimeSync.sendUpdate(bytes)`. Remote-applied
//      updates are tagged with a sentinel origin and skipped so
//      they don't echo back out.
//   2. Implement the `applyUpdate` + `getStateVector` hooks
//      `RealtimeSync` expects. State vector is encoded with the
//      v2 encoder so the server's `decode_state_vector` (which
//      tries v2 first) takes the fast path.
//   3. Optionally coalesce rapid local edits via a short debounce
//      so a stream of one-key-per-transaction edits doesn't
//      produce one WebSocket frame per keystroke.
//   4. Provide `destroy()` to unsubscribe cleanly when the editor
//      is torn down.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const codec = require('./realtime-codec.js');
    const transport = require('./realtime-client.js');
    const syncMod = require('./realtime-sync.js');
    const Y = require('yjs');
    const awarenessMod = require('y-protocols/awareness');
    module.exports = factory({
      codec,
      transport,
      sync: syncMod,
      Y,
      awarenessMod,
    });
    return;
  }
  // Browser path: each script tag must have loaded first. yjs lives
  // under window.Y when included via the bundled distribution;
  // y-protocols ships its awareness helpers on window.yProtocolsAwareness.
  const exported = factory({
    codec: root.FigmaRealtimeCodec,
    transport: root.FigmaRealtime,
    sync: root.FigmaRealtimeSync,
    Y: root.Y,
    awarenessMod: root.yProtocolsAwareness,
  });
  root.FigmaRealtimeYjsAdapter = exported;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (deps) {
  'use strict';

  const { sync: syncMod, Y, awarenessMod } = deps;
  const { RealtimeSync } = syncMod;

  /// Sentinel used as the `origin` argument to `Y.applyUpdateV2`.
  /// The local-update listener filters on `origin === REMOTE_ORIGIN`
  /// to avoid echoing remote updates back to the server.
  const REMOTE_ORIGIN = Symbol('figma-realtime/remote');

  class YjsAdapter {
    constructor(opts) {
      const {
        ydoc,
        awareness,
        debounceMs = 16,
        onSendError,
        onAwarenessError,
      } = opts || {};
      if (!ydoc || typeof ydoc.on !== 'function') {
        throw new TypeError('YjsAdapter requires a Y.Doc instance');
      }
      this._ydoc = ydoc;
      this._debounceMs = Number.isFinite(debounceMs) && debounceMs >= 0 ? debounceMs : 16;
      this._onSendError = typeof onSendError === 'function' ? onSendError : noop;
      this._onAwarenessError =
        typeof onAwarenessError === 'function' ? onAwarenessError : noop;
      this._sync = null;
      this._pending = [];
      this._inflight = null;
      this._timer = null;
      this._destroyed = false;
      this._onUpdate = this._handleLocalUpdate.bind(this);
      ydoc.on('updateV2', this._onUpdate);

      // Awareness wiring is optional — callers without presence
      // requirements pass `awareness: null` (or omit it) and the
      // adapter behaves exactly like M8.3.
      this._awareness = awareness || null;
      this._onAwarenessUpdate = null;
      if (this._awareness) {
        if (!awarenessMod || typeof awarenessMod.encodeAwarenessUpdate !== 'function') {
          throw new Error(
            'YjsAdapter: y-protocols/awareness module must be available when awareness is provided',
          );
        }
        this._onAwarenessUpdate = this._handleLocalAwarenessUpdate.bind(this);
        this._awareness.on('update', this._onAwarenessUpdate);
      }
    }

    get ydoc() {
      return this._ydoc;
    }

    get awareness() {
      return this._awareness;
    }

    get pendingCount() {
      return this._pending.length + (this._inflight ? 1 : 0);
    }

    /// Wire the adapter to a `RealtimeSync` instance. Must be called
    /// before the first local edit reaches the wire — typically
    /// right before `sync.start()`. Pulled out as a setter (rather
    /// than baked into the constructor) so the caller can build the
    /// `RealtimeSync` with `applyUpdate`/`getStateVector` pointing
    /// back at this adapter without circular ordering issues.
    bindSync(sync) {
      if (!(sync instanceof RealtimeSync)) {
        throw new TypeError('bindSync requires a RealtimeSync instance');
      }
      this._sync = sync;
      // If we accumulated edits before bindSync was called, flush now.
      if (this._pending.length > 0) {
        this._scheduleFlush();
      }
    }

    /// Hook the orchestrator can call when it receives a
    /// `SYNC_UPDATE_BATCH`. Tagged with `REMOTE_ORIGIN` so the
    /// `updateV2` listener below skips re-broadcasting it.
    applyRemote(bytes) {
      if (this._destroyed) return;
      if (!bytes || bytes.length === 0) return;
      Y.applyUpdateV2(this._ydoc, bytes, REMOTE_ORIGIN);
    }

    /// Hook the orchestrator can call when it receives an
    /// `AWARENESS` frame. Applies via y-protocols' decoder, tagged
    /// with `REMOTE_ORIGIN` so our `awareness.on('update', …)`
    /// listener filters it out and doesn't re-broadcast.
    applyRemoteAwareness(bytes) {
      if (this._destroyed) return;
      if (!this._awareness) return; // awareness not wired
      if (!bytes || bytes.length === 0) return;
      try {
        awarenessMod.applyAwarenessUpdate(this._awareness, bytes, REMOTE_ORIGIN);
      } catch (err) {
        // Malformed awareness from the wire shouldn't tear down
        // the local Doc — surface to the caller and continue.
        this._onAwarenessError(err instanceof Error ? err : new Error(String(err)));
      }
    }

    /// Hook the orchestrator can call when it builds the
    /// `OPEN_SUBDOC` frame.
    ///
    /// yjs only ships a single state-vector encoder (`Y.encodeStateVector`)
    /// — there is no v2 SV format on the JS side. The server's
    /// M6.5 `decode_state_vector` tries v2 first then falls back to
    /// v1, so a v1 SV travels cleanly through the existing path.
    getStateVector() {
      return Y.encodeStateVector(this._ydoc);
    }

    /// Tear down listeners + pending timers. After this the
    /// adapter is inert; callers may still use the Y.Doc directly
    /// but local edits no longer flow to the wire.
    destroy() {
      if (this._destroyed) return;
      this._destroyed = true;
      this._ydoc.off('updateV2', this._onUpdate);
      if (this._awareness && this._onAwarenessUpdate) {
        this._awareness.off('update', this._onAwarenessUpdate);
      }
      if (this._timer !== null) {
        clearTimeout(this._timer);
        this._timer = null;
      }
      this._pending = [];
      this._inflight = null;
      this._sync = null;
    }

    // ── Internals ────────────────────────────────────────────────────────

    _handleLocalUpdate(update, origin) {
      if (this._destroyed) return;
      // Remote-applied updates re-fire the `updateV2` event with
      // origin = REMOTE_ORIGIN. Skip them — we already received
      // those bytes from the server.
      if (origin === REMOTE_ORIGIN) return;
      this._pending.push(update);
      this._scheduleFlush();
    }

    /// Wired to `Awareness.on('update', …)`. The event fires with
    /// `({added, updated, removed}, origin)`; we encode the changed
    /// client IDs into a compact awareness update and ship it
    /// over the wire — except when the change came from
    /// `REMOTE_ORIGIN`, which would loop the broadcast back to the
    /// server.
    _handleLocalAwarenessUpdate({ added, updated, removed }, origin) {
      if (this._destroyed) return;
      if (origin === REMOTE_ORIGIN) return;
      const changed = added.concat(updated, removed);
      if (changed.length === 0) return;
      // Don't queue/debounce — awareness is naturally latest-wins
      // per origin. The server's M5 coalescer (30Hz) drops the
      // floor on fan-out cost. We still gate on sync.state ===
      // 'ready' so a flurry of pre-handshake `setLocalState`
      // calls don't error.
      if (!this._sync || this._sync.state !== 'ready') {
        return;
      }
      let bytes;
      try {
        bytes = awarenessMod.encodeAwarenessUpdate(this._awareness, changed);
      } catch (err) {
        this._onAwarenessError(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      try {
        this._sync.sendAwareness(bytes);
      } catch (err) {
        // sendAwareness throws on disconnect / not-ready races;
        // bubble to the caller's onSendError so they can decide
        // whether to retry.
        this._onSendError(err);
      }
    }

    _scheduleFlush() {
      // Already scheduled — coalesce with the in-flight timer.
      if (this._timer !== null) return;
      if (this._debounceMs === 0) {
        this._flush();
        return;
      }
      this._timer = setTimeout(() => {
        this._timer = null;
        this._flush();
      }, this._debounceMs);
    }

    /// Called by `createYjsRealtimeBinding`'s wrapped `onReady` so
    /// pre-handshake edits land on the wire as soon as the
    /// orchestrator can accept them. Idempotent — safe to call
    /// when no edits are pending.
    flushNow() {
      if (this._timer !== null) {
        clearTimeout(this._timer);
        this._timer = null;
      }
      this._flush();
    }

    /// Called on the READY transition: push the current local
    /// awareness state if the client set one before the handshake
    /// completed. No-op when awareness isn't wired or local state
    /// is empty.
    flushAwarenessNow() {
      if (this._destroyed || !this._awareness) return;
      if (!this._sync || this._sync.state !== 'ready') return;
      const localState = this._awareness.getLocalState();
      if (localState === null || localState === undefined) return;
      const bytes = awarenessMod.encodeAwarenessUpdate(
        this._awareness,
        [this._awareness.clientID],
      );
      try {
        this._sync.sendAwareness(bytes);
      } catch (err) {
        this._onSendError(err);
      }
    }

    _flush() {
      if (this._destroyed || this._pending.length === 0) return;
      if (this._inflight) return;
      if (!this._sync || this._sync.state !== 'ready') {
        // Not yet ready — keep pending. The orchestrator's
        // `onReady` (wired in `createYjsRealtimeBinding`) will
        // call `flushNow()` once the handshake completes; any
        // edits made before then ride out as one merged
        // SYNC_UPDATE.
        return;
      }
      // Merge the queued v2 updates into one frame. `mergeUpdatesV2`
      // is the canonical way to coalesce — it dedupes ops and
      // produces a single minimal update bytes blob.
      const merged =
        this._pending.length === 1
          ? this._pending[0]
          : Y.mergeUpdatesV2(this._pending);
      this._pending = [];
      this._inflight = merged;
      this._sync.sendUpdate(merged).then(
        () => {
          this._inflight = null;
          if (this._pending.length > 0) this._scheduleFlush();
        },
        (err) => {
          // ACK loss and disconnect are at-least-once conditions.
          // Keep the exact merged update and resend it after the next
          // READY transition. Yjs updates are idempotent, so a server
          // that committed the first copy but lost the ACK converges
          // safely when it sees the retry.
          this._pending.unshift(merged);
          this._inflight = null;
          this._onSendError(err);
        },
      );
    }
  }

  /// Convenience constructor that builds the four-piece binding in
  /// one call:
  ///
  ///   const { ydoc, awareness, adapter, sync } =
  ///     createYjsRealtimeBinding({ client, docId, page });
  ///   awareness.setLocalState({ cursor: { x: 10, y: 20 } });
  ///   sync.start();
  ///   // editor binds to ydoc/awareness; remote edits + presence
  ///   // arrive there.
  ///
  /// `awareness` is `null` when `enableAwareness: false` is passed
  /// (or y-protocols isn't loaded). Otherwise it's a fresh
  /// `awarenessMod.Awareness` instance bound to `ydoc`.
  function createYjsRealtimeBinding(opts) {
    const {
      client,
      docId,
      page,
      ydoc: providedDoc,
      awareness: providedAwareness,
      enableAwareness = true,
      debounceMs,
      onReady,
      onError,
      onClose,
      onSendError,
      onAwarenessError,
    } = opts || {};
    const ydoc = providedDoc || new Y.Doc();
    let awareness = providedAwareness || null;
    if (!awareness && enableAwareness && awarenessMod) {
      awareness = new awarenessMod.Awareness(ydoc);
    }
    const adapter = new YjsAdapter({
      ydoc,
      awareness,
      debounceMs,
      onSendError,
      onAwarenessError,
    });
    // Wrap onReady so the adapter flushes any pre-handshake edits
    // (e.g. an editor that mutated the doc before we connected) as
    // soon as the orchestrator can accept them. Pre-READY local
    // edits are otherwise buffered by `_flush()`'s state check.
    const wrappedOnReady = () => {
      adapter.flushNow();
      // Also push the current awareness state — clients that
      // called `awareness.setLocalState(...)` before READY want
      // peers to see them as soon as the handshake completes.
      adapter.flushAwarenessNow();
      if (typeof onReady === 'function') {
        try {
          onReady();
        } catch {
          // Same swallow-rule the orchestrator uses for observer
          // callbacks: don't let a buggy listener destabilize sync.
        }
      }
    };
    const sync = new RealtimeSync({
      client,
      docId,
      page,
      applyUpdate: (bytes) => adapter.applyRemote(bytes),
      getStateVector: () => adapter.getStateVector(),
      onReady: wrappedOnReady,
      onError,
      onClose,
      onAwareness: (bytes) => adapter.applyRemoteAwareness(bytes),
    });
    adapter.bindSync(sync);
    return { ydoc, awareness, adapter, sync };
  }

  function noop() {}

  return {
    YjsAdapter,
    createYjsRealtimeBinding,
    REMOTE_ORIGIN,
  };
});

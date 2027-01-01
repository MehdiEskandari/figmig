// M8.1 — realtime transport for the viewer app.
//
// Talks to the Rust `figma-realtime` pod over WebSocket. The full
// binary frame codec is M8.2; this slice ships the minimum needed
// to authenticate and keep a connection alive: the AUTH frame
// encoder + a session-fetch hook + reconnect with exponential
// backoff.
//
// Usage:
//
//   const client = new RealtimeClient({
//     fetchAuth: async () => {
//       const r = await fetch(`/v1/documents/${docId}/session`, {
//         method: 'POST',
//         headers: { Authorization: `Bearer ${apiToken}` },
//       });
//       const { ws_url, token } = await r.json();
//       return { wsUrl: ws_url, token };
//     },
//     onOpen: () => console.log('connected'),
//     onMessage: (bytes) => /* M8.2: decode + dispatch */,
//     onClose: (info) => console.log('closed', info),
//   });
//   client.connect();
//   // …
//   client.disconnect();
//
// The module is loadable both as a browser script (exposes
// `window.FigmaRealtime`) and as a CommonJS module (so node:test
// can exercise it without a bundler).

(function (root, factory) {
  // Resolve the shared codec. In CommonJS (node:test) we `require`
  // it; in the browser the `<script>` tag for realtime-codec.js
  // assigns `window.FigmaRealtimeCodec` before this script loads.
  const codec =
    typeof module === 'object' && module.exports
      ? require('./realtime-codec.js')
      : root.FigmaRealtimeCodec;
  if (!codec) {
    throw new Error(
      'realtime-client: realtime-codec must be loaded before realtime-client',
    );
  }
  const exported = factory(codec);
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  } else {
    root.FigmaRealtime = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (codec) {
  'use strict';

  const { encodeAuthFrame, PROTOCOL_VERSION, FrameType } = codec;
  const FRAME_TYPE_AUTH = FrameType.AUTH;

  // ── Constants ──────────────────────────────────────────────────────────

  const DEFAULT_INITIAL_BACKOFF_MS = 250;
  const DEFAULT_MAX_BACKOFF_MS = 8_000;
  // Cap on retries before we surface a hard error to the caller.
  // 0 == retry forever.
  const DEFAULT_MAX_RETRIES = 0;

  // ── RealtimeClient ─────────────────────────────────────────────────────

  const STATE = Object.freeze({
    IDLE: 'idle',
    CONNECTING: 'connecting',
    OPEN: 'open',
    CLOSING: 'closing',
    CLOSED: 'closed',
  });

  class RealtimeClient {
    constructor(opts = {}) {
      const {
        fetchAuth,
        onOpen,
        onMessage,
        onClose,
        onError,
        initialBackoffMs = DEFAULT_INITIAL_BACKOFF_MS,
        maxBackoffMs = DEFAULT_MAX_BACKOFF_MS,
        maxRetries = DEFAULT_MAX_RETRIES,
        autoReconnect = true,
        // Injected for tests so we can drive the WS lifecycle
        // without standing up a real server. Defaults to the
        // global WebSocket; signature matches `new WebSocket(url)`.
        transportFactory,
        // Override the timer source — also for tests, so we can
        // simulate backoff windows without real wall-clock delays.
        scheduler,
      } = opts;

      if (typeof fetchAuth !== 'function') {
        throw new TypeError('RealtimeClient: fetchAuth callback is required');
      }
      this._fetchAuth = fetchAuth;
      this._onOpen = onOpen || noop;
      this._onMessage = onMessage || noop;
      this._onClose = onClose || noop;
      this._onError = onError || noop;
      this._initialBackoffMs = positive(initialBackoffMs, DEFAULT_INITIAL_BACKOFF_MS);
      this._maxBackoffMs = positive(maxBackoffMs, DEFAULT_MAX_BACKOFF_MS);
      this._maxRetries = Number.isFinite(maxRetries) && maxRetries >= 0 ? maxRetries : 0;
      this._autoReconnect = autoReconnect !== false;
      this._transportFactory =
        transportFactory ||
        ((url) => {
          if (typeof WebSocket === 'undefined') {
            throw new Error('No WebSocket implementation available');
          }
          return new WebSocket(url);
        });
      this._scheduler = scheduler || defaultScheduler();

      // Mutable state.
      this._state = STATE.IDLE;
      this._ws = null;
      this._retryAttempt = 0;
      this._pendingRetry = null; // handle returned by scheduler.setTimeout
      this._stopped = false;
    }

    get state() {
      return this._state;
    }

    /// True between `open` and the next close (graceful or otherwise).
    isConnected() {
      return this._state === STATE.OPEN;
    }

    /// Begin (or resume) the connection lifecycle. Safe to call after
    /// `disconnect()` — it resets the abort flag.
    connect() {
      if (this._state === STATE.CONNECTING || this._state === STATE.OPEN) return;
      this._stopped = false;
      this._retryAttempt = 0;
      this._connectOnce();
    }

    /// Stop the lifecycle. Closes any live socket, cancels any
    /// pending retry, and prevents future reconnects until
    /// `connect()` is called again.
    disconnect() {
      this._stopped = true;
      this._cancelPendingRetry();
      if (this._ws && this._state === STATE.OPEN) {
        this._state = STATE.CLOSING;
        try {
          this._ws.close(1000, 'client_disconnect');
        } catch {
          // The browser sometimes throws on close() if the socket
          // is already in CLOSED — safe to ignore.
        }
      }
      this._ws = null;
      this._state = STATE.CLOSED;
    }

    /// Send raw binary bytes over the underlying WebSocket. The
    /// full frame codec lives in M8.2; for now callers (or the
    /// internal AUTH path) construct the bytes themselves.
    send(bytes) {
      if (this._state !== STATE.OPEN) {
        throw new Error(`send() requires state=open (current: ${this._state})`);
      }
      if (!(bytes instanceof Uint8Array)) {
        throw new TypeError('send(): bytes must be a Uint8Array');
      }
      this._ws.send(bytes);
    }

    // ── Internals ────────────────────────────────────────────────────────

    async _connectOnce() {
      if (this._stopped) return;
      this._state = STATE.CONNECTING;
      let auth;
      try {
        auth = await this._fetchAuth();
      } catch (err) {
        return this._handleConnectFailure(err, { duringFetch: true });
      }
      if (this._stopped) return;
      if (!auth || typeof auth.wsUrl !== 'string' || typeof auth.token !== 'string') {
        return this._handleConnectFailure(
          new Error('fetchAuth must return { wsUrl, token }'),
          { duringFetch: true },
        );
      }

      let ws;
      try {
        ws = this._transportFactory(auth.wsUrl);
      } catch (err) {
        return this._handleConnectFailure(err, { duringFetch: false });
      }
      // Browsers default to "blob" for binary messages; ArrayBuffer
      // is what the M8.2 decoder will want.
      if ('binaryType' in ws) ws.binaryType = 'arraybuffer';
      this._ws = ws;

      ws.onopen = () => {
        if (this._stopped || this._ws !== ws) return;
        try {
          ws.send(encodeAuthFrame(auth.token));
        } catch (err) {
          this._safeError(err);
          this._handleSocketClosed({ code: 0, reason: 'send AUTH failed', wasClean: false });
          return;
        }
        this._state = STATE.OPEN;
        this._retryAttempt = 0;
        safeCall(this._onOpen);
      };
      ws.onmessage = (ev) => {
        if (this._ws !== ws) return;
        const data = ev && ev.data;
        if (data instanceof ArrayBuffer) {
          safeCall(this._onMessage, data);
        } else if (data && typeof data.arrayBuffer === 'function') {
          // Blob fallback — shouldn't fire since we set
          // binaryType='arraybuffer', but defensively forward.
          data.arrayBuffer().then(
            (buf) => safeCall(this._onMessage, buf),
            (err) => this._safeError(err),
          );
        } else if (data) {
          // Text frames are forbidden by the protocol. Surface as
          // an error so callers can react (most will disconnect).
          this._safeError(new Error('received non-binary WS message'));
        }
      };
      ws.onerror = (ev) => {
        // The browser WS error event carries almost no detail; the
        // useful signal is the subsequent close.
        if (this._ws !== ws) return;
        this._safeError(asError(ev));
      };
      ws.onclose = (ev) => {
        if (this._ws !== ws) return;
        this._handleSocketClosed({
          code: ev && ev.code,
          reason: ev && ev.reason,
          wasClean: !!(ev && ev.wasClean),
        });
      };
    }

    _handleSocketClosed(info) {
      const wasOpen = this._state === STATE.OPEN;
      this._ws = null;
      const finalInfo = Object.assign(
        { attempt: this._retryAttempt, wasOpen, stopped: this._stopped },
        info || {},
      );
      safeCall(this._onClose, finalInfo);
      if (this._stopped) {
        this._state = STATE.CLOSED;
        return;
      }
      if (!this._autoReconnect) {
        this._state = STATE.CLOSED;
        return;
      }
      this._scheduleReconnect();
    }

    _handleConnectFailure(err, ctx) {
      this._safeError(err);
      // Surface the failure as a close event so callers see
      // exactly one onClose per attempt regardless of when the
      // attempt died.
      safeCall(this._onClose, {
        attempt: this._retryAttempt,
        wasOpen: false,
        stopped: this._stopped,
        code: 0,
        reason: `connect failed${ctx && ctx.duringFetch ? ' (fetchAuth)' : ''}`,
        wasClean: false,
      });
      if (this._stopped) {
        this._state = STATE.CLOSED;
        return;
      }
      if (!this._autoReconnect) {
        this._state = STATE.CLOSED;
        return;
      }
      this._scheduleReconnect();
    }

    _scheduleReconnect() {
      this._retryAttempt += 1;
      if (this._maxRetries > 0 && this._retryAttempt > this._maxRetries) {
        this._state = STATE.CLOSED;
        return;
      }
      const delay = this._computeBackoffMs(this._retryAttempt);
      this._state = STATE.CONNECTING;
      this._pendingRetry = this._scheduler.setTimeout(() => {
        this._pendingRetry = null;
        this._connectOnce();
      }, delay);
    }

    _cancelPendingRetry() {
      if (this._pendingRetry !== null) {
        this._scheduler.clearTimeout(this._pendingRetry);
        this._pendingRetry = null;
      }
    }

    /// Exponential backoff: initial * 2^(attempt-1), capped at max,
    /// then jittered into [0.5x, 1x] so a thundering herd doesn't
    /// reconnect synchronously after a broker hiccup.
    _computeBackoffMs(attempt) {
      const exp = this._initialBackoffMs * 2 ** Math.max(0, attempt - 1);
      const capped = Math.min(this._maxBackoffMs, exp);
      const jitter = 0.5 + Math.random() * 0.5;
      return Math.max(0, Math.floor(capped * jitter));
    }

    _safeError(err) {
      try {
        this._onError(err instanceof Error ? err : new Error(String(err)));
      } catch {
        // Don't let listener exceptions destabilize the client.
      }
    }
  }

  // ── Utilities ─────────────────────────────────────────────────────────

  function noop() {}

  function safeCall(fn, ...args) {
    try {
      fn(...args);
    } catch {
      // Listener crashes shouldn't propagate into the client.
    }
  }

  function positive(n, fallback) {
    return Number.isFinite(n) && n > 0 ? n : fallback;
  }

  function asError(ev) {
    if (ev instanceof Error) return ev;
    if (ev && typeof ev.message === 'string') return new Error(ev.message);
    return new Error('WebSocket error');
  }

  function defaultScheduler() {
    return {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle),
    };
  }

  // Transport-only surface. Codec helpers (encodeFrame /
  // decodeFrame / encodeAuthFrame / etc) live in realtime-codec.js
  // and should be imported from there directly.
  return {
    RealtimeClient,
    STATE,
  };
});

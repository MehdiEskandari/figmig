(function initRealtimeEventDedupe(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.FigmaRealtimeEventDedupe = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function realtimeEventDedupeFactory() {
  'use strict';

  const DEFAULT_TTL_MS = 10 * 60 * 1000;
  const DEFAULT_CAPACITY = 4096;

  function normalizeEventId(payload) {
    const value = payload && typeof payload === 'object' ? payload.event_id : null;
    if (typeof value !== 'string') return '';
    return value.trim().toLowerCase();
  }

  /**
   * One browser-session idempotency window shared across comment, document,
   * and membership frames. Missing IDs are deliberately accepted for rolling
   * deploy compatibility; only a server-issued stable ID can prove a repeat.
   */
  class RealtimeEventDeduper {
    constructor(options = {}) {
      const ttlMs = Number(options.ttlMs);
      const capacity = Number(options.capacity);
      this._ttlMs = Number.isFinite(ttlMs) && ttlMs >= 0 ? ttlMs : DEFAULT_TTL_MS;
      this._capacity = Number.isFinite(capacity) && capacity >= 1
        ? Math.floor(capacity)
        : DEFAULT_CAPACITY;
      this._seen = new Map();
      this._order = [];
      this._head = 0;
    }

    shouldProcess(payload, now = Date.now()) {
      const eventId = normalizeEventId(payload);
      if (!eventId) return true;
      const timestamp = Number.isFinite(Number(now)) ? Number(now) : Date.now();
      this._prune(timestamp);
      if (this._seen.has(eventId)) return false;

      this._seen.set(eventId, timestamp);
      this._order.push({ eventId, seenAt: timestamp });
      this._trimCapacity();
      this._compactQueue();
      return true;
    }

    get size() {
      return this._seen.size;
    }

    _prune(now) {
      while (this._head < this._order.length) {
        const entry = this._order[this._head];
        if (Math.max(0, now - entry.seenAt) <= this._ttlMs) break;
        this._head += 1;
        if (this._seen.get(entry.eventId) === entry.seenAt) {
          this._seen.delete(entry.eventId);
        }
      }
    }

    _trimCapacity() {
      while (this._seen.size > this._capacity && this._head < this._order.length) {
        const entry = this._order[this._head];
        this._head += 1;
        if (this._seen.get(entry.eventId) === entry.seenAt) {
          this._seen.delete(entry.eventId);
        }
      }
    }

    _compactQueue() {
      if (this._head < 1024 || this._head * 2 < this._order.length) return;
      this._order = this._order.slice(this._head);
      this._head = 0;
    }
  }

  return {
    DEFAULT_TTL_MS,
    DEFAULT_CAPACITY,
    normalizeEventId,
    RealtimeEventDeduper,
  };
}));

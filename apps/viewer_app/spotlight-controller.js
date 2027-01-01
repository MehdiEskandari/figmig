(function initSpotlightController(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.FigmaSpotlight = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function spotlightControllerFactory() {
  'use strict';

  function normalizedPresenter(presenter) {
    const userId = String(presenter?.user_id || presenter?.userId || '').trim();
    if (!userId) return null;
    return {
      user_id: userId,
      display_name: String(
        presenter?.display_name || presenter?.name || presenter?.email || 'Guest',
      ).trim() || 'Guest',
      color: presenter?.color || null,
    };
  }

  class SpotlightInviteController {
    constructor(options = {}) {
      this.delayMs = Math.max(0, Number(options.delayMs) || 3000);
      this.now = typeof options.now === 'function' ? options.now : Date.now;
      this.setTimeout = options.setTimeoutFn || ((callback, delay) => setTimeout(callback, delay));
      this.clearTimeout = options.clearTimeoutFn || ((handle) => clearTimeout(handle));
      this.setInterval = options.setIntervalFn || ((callback, delay) => setInterval(callback, delay));
      this.clearInterval = options.clearIntervalFn || ((handle) => clearInterval(handle));
      this.onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
      this.onAccept = typeof options.onAccept === 'function' ? options.onAccept : () => {};
      this.onDecline = typeof options.onDecline === 'function' ? options.onDecline : () => {};
      this.invite = null;
      this.declined = new Set();
      this.acceptTimer = null;
      this.tickTimer = null;
    }

    snapshot(reason = '') {
      if (!this.invite) return null;
      return {
        ...this.invite,
        secondsRemaining: Math.max(
          0,
          Math.ceil((this.invite.deadline - this.now()) / 1000),
        ),
        reason,
      };
    }

    start(presenter) {
      const next = normalizedPresenter(presenter);
      if (!next || this.declined.has(next.user_id)) return null;
      if (this.invite?.user_id === next.user_id) {
        this.invite = { ...this.invite, ...next };
        this.emit('updated');
        return this.snapshot();
      }
      this.clear('replaced');
      this.invite = {
        ...next,
        startedAt: this.now(),
        deadline: this.now() + this.delayMs,
      };
      this.acceptTimer = this.setTimeout(() => {
        this.accept(next.user_id, 'automatic');
      }, this.delayMs);
      this.tickTimer = this.setInterval(() => this.emit('tick'), 250);
      this.emit('started');
      return this.snapshot();
    }

    accept(userId = this.invite?.user_id, reason = 'manual') {
      if (!this.invite || String(userId || '') !== this.invite.user_id) return null;
      const accepted = { ...this.invite };
      this.clearTimers();
      this.invite = null;
      this.onChange(null, reason);
      this.onAccept(accepted, reason);
      return accepted;
    }

    decline(userId = this.invite?.user_id) {
      if (!this.invite || String(userId || '') !== this.invite.user_id) return null;
      const declined = { ...this.invite };
      this.declined.add(declined.user_id);
      this.clearTimers();
      this.invite = null;
      this.onChange(null, 'declined');
      this.onDecline(declined);
      return declined;
    }

    presenterStopped(userId) {
      const target = String(userId || '').trim();
      if (!target) return;
      this.declined.delete(target);
      if (this.invite?.user_id === target) {
        this.clear('presenter-stopped');
      }
    }

    clear(reason = 'cleared') {
      if (!this.invite) {
        this.clearTimers();
        return;
      }
      this.clearTimers();
      this.invite = null;
      this.onChange(null, reason);
    }

    clearTimers() {
      if (this.acceptTimer != null) {
        this.clearTimeout(this.acceptTimer);
        this.acceptTimer = null;
      }
      if (this.tickTimer != null) {
        this.clearInterval(this.tickTimer);
        this.tickTimer = null;
      }
    }

    emit(reason) {
      this.onChange(this.snapshot(reason), reason);
    }

    destroy() {
      this.clear('destroyed');
      this.declined.clear();
    }
  }

  return {
    SpotlightInviteController,
    normalizedPresenter,
  };
}));

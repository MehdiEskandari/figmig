(function initCursorChatController(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.FigmaCursorChat = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function cursorChatControllerFactory() {
  'use strict';

  const CURSOR_CHAT_MAX_LENGTH = 50;
  const CURSOR_CHAT_MESSAGE_IDLE_MS = 5000;
  const CURSOR_CHAT_MODE_IDLE_MS = 8000;
  // Kept as a compatibility alias for callers that used the original
  // one-timer controller. The five-second value belongs to message paint,
  // not to the lifetime of cursor-chat mode itself.
  const CURSOR_CHAT_IDLE_MS = CURSOR_CHAT_MESSAGE_IDLE_MS;

  function truncateCursorChatText(value, maxLength = CURSOR_CHAT_MAX_LENGTH) {
    return String(value ?? '').slice(0, Math.max(0, Number(maxLength) || 0));
  }

  function normalizeCursorChat(value, maxLength = CURSOR_CHAT_MAX_LENGTH) {
    if (!value || typeof value !== 'object' || value.active === false) return null;
    return {
      active: true,
      text: truncateCursorChatText(value.text, maxLength),
      started_at: Number.isFinite(Number(value.started_at))
        ? Number(value.started_at)
        : null,
      updated_at: Number.isFinite(Number(value.updated_at))
        ? Number(value.updated_at)
        : null,
    };
  }

  class CursorChatController {
    constructor(options = {}) {
      this.maxLength = Math.max(
        1,
        Number(options.maxLength) || CURSOR_CHAT_MAX_LENGTH,
      );
      const requestedMessageIdleMs = options.messageIdleMs ?? options.idleMs;
      this.messageIdleMs = Number.isFinite(Number(requestedMessageIdleMs))
        ? Math.max(0, Number(requestedMessageIdleMs))
        : CURSOR_CHAT_MESSAGE_IDLE_MS;
      this.modeIdleMs = Number.isFinite(Number(options.modeIdleMs))
        ? Math.max(this.messageIdleMs, Number(options.modeIdleMs))
        : Math.max(this.messageIdleMs, CURSOR_CHAT_MODE_IDLE_MS);
      this.idleMs = this.messageIdleMs;
      this.now = typeof options.now === 'function' ? options.now : Date.now;
      this.setTimeout = options.setTimeoutFn
        || ((callback, delay) => setTimeout(callback, delay));
      this.clearTimeout = options.clearTimeoutFn
        || ((handle) => clearTimeout(handle));
      this.onChange = typeof options.onChange === 'function'
        ? options.onChange
        : () => {};
      this.state = null;
      this.messageTimer = null;
      this.modeTimer = null;
    }

    snapshot() {
      return this.state ? { ...this.state } : null;
    }

    isActive() {
      return this.state?.active === true;
    }

    open() {
      if (this.isActive()) {
        this.scheduleModeClose();
        this.emit('reopened');
        return this.snapshot();
      }
      const now = this.now();
      this.state = {
        active: true,
        text: '',
        started_at: now,
        updated_at: now,
      };
      this.scheduleModeClose();
      this.emit('opened');
      return this.snapshot();
    }

    input(value) {
      if (!this.isActive()) this.open();
      const nextText = truncateCursorChatText(value, this.maxLength);
      const changed = nextText !== this.state.text;
      this.state = {
        ...this.state,
        text: nextText,
        updated_at: this.now(),
      };
      this.scheduleModeClose();
      if (nextText) this.scheduleMessageClear();
      else this.clearMessageTimer();
      if (changed) this.emit('input');
      return this.snapshot();
    }

    clear() {
      if (!this.isActive()) return null;
      this.state = {
        ...this.state,
        text: '',
        updated_at: this.now(),
      };
      this.clearMessageTimer();
      this.scheduleModeClose();
      this.emit('cleared');
      return this.snapshot();
    }

    close(reason = 'closed') {
      if (!this.isActive()) {
        this.clearTimers();
        return false;
      }
      this.clearTimers();
      this.state = null;
      this.emit(reason);
      return true;
    }

    scheduleMessageClear() {
      this.clearMessageTimer();
      this.messageTimer = this.setTimeout(() => {
        this.messageTimer = null;
        if (!this.isActive() || !this.state.text) return;
        this.state = {
          ...this.state,
          text: '',
          updated_at: this.now(),
        };
        this.emit('message-idle');
      }, this.messageIdleMs);
    }

    scheduleModeClose() {
      this.clearModeTimer();
      this.modeTimer = this.setTimeout(() => {
        this.modeTimer = null;
        this.clearMessageTimer();
        this.state = null;
        this.emit('mode-idle');
      }, this.modeIdleMs);
    }

    clearMessageTimer() {
      if (this.messageTimer == null) return;
      this.clearTimeout(this.messageTimer);
      this.messageTimer = null;
    }

    clearModeTimer() {
      if (this.modeTimer == null) return;
      this.clearTimeout(this.modeTimer);
      this.modeTimer = null;
    }

    clearTimers() {
      this.clearMessageTimer();
      this.clearModeTimer();
    }

    emit(reason) {
      this.onChange(this.snapshot(), reason);
    }

    destroy() {
      this.clearTimers();
      this.state = null;
    }
  }

  function colorWithAlpha(value, alpha) {
    const color = String(value || '').trim();
    const shortHex = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
    const longHex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
    const parts = shortHex
      ? shortHex.slice(1).map((part) => Number.parseInt(`${part}${part}`, 16))
      : longHex
        ? longHex.slice(1).map((part) => Number.parseInt(part, 16))
        : null;
    return parts
      ? `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`
      : `rgba(0, 0, 0, ${alpha})`;
  }

  function ensureCursorChatStyles(doc) {
    if (!doc?.head || doc.getElementById('viewer-cursor-chat-styles')) return;
    const style = doc.createElement('style');
    style.id = 'viewer-cursor-chat-styles';
    style.textContent = `
      .viewer-cursor-chat-input::placeholder {
        color: rgba(255, 255, 255, 0.62);
        opacity: 1;
      }
      .viewer-cursor-chat-input:focus {
        outline: none;
      }
    `;
    doc.head.appendChild(style);
  }

  function createLocalCursorChatView(options = {}) {
    const doc = options.document || globalThis.document;
    const overlay = options.overlay;
    if (!doc || !overlay) return null;
    ensureCursorChatStyles(doc);

    const color = String(options.color || '#667799');
    const root = doc.createElement('div');
    root.dataset.localCursorChat = 'true';
    root.hidden = true;
    Object.assign(root.style, {
      position: 'absolute',
      left: '0px',
      top: '0px',
      zIndex: '3',
      pointerEvents: 'none',
    });

    const sizer = doc.createElement('label');
    sizer.className = 'viewer-cursor-chat-sizer';
    Object.assign(sizer.style, {
      position: 'relative',
      display: 'inline-grid',
      gridTemplateAreas: '"chat"',
      minWidth: '138px',
      maxWidth: '420px',
      minHeight: '39px',
      font: '400 14px/16px Inter, system-ui, sans-serif',
      verticalAlign: 'top',
    });

    const widthProbe = doc.createElement('span');
    widthProbe.setAttribute('aria-hidden', 'true');
    Object.assign(widthProbe.style, {
      gridArea: 'chat',
      visibility: 'hidden',
      whiteSpace: 'pre',
      minWidth: '138px',
      maxWidth: '420px',
      boxSizing: 'border-box',
      padding: '11px 14px 12px',
      overflow: 'hidden',
    });

    const mask = doc.createElement('div');
    mask.className = 'viewer-cursor-chat-mask';
    Object.assign(mask.style, {
      position: 'absolute',
      inset: '0',
      borderRadius: '2px 20px 20px',
      background: color,
      boxShadow: `${colorWithAlpha(color, 0.25)} 2px 4px 8px`,
      pointerEvents: 'none',
    });

    const input = doc.createElement('input');
    input.className = 'viewer-cursor-chat-input';
    input.dataset.localCursorChatInput = 'true';
    input.type = 'text';
    input.dir = 'auto';
    input.maxLength = CURSOR_CHAT_MAX_LENGTH;
    input.size = 13;
    input.placeholder = 'Say something';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Cursor chat');
    Object.assign(input.style, {
      position: 'relative',
      zIndex: '1',
      gridArea: 'chat',
      width: '100%',
      minWidth: '138px',
      maxWidth: '420px',
      height: '39px',
      boxSizing: 'border-box',
      padding: '9px 12px 10px',
      border: '2px solid rgba(0, 0, 0, 0.2)',
      borderRadius: '2px 20px 20px',
      backgroundColor: 'transparent',
      color: 'rgba(255, 255, 255, 0.9)',
      caretColor: '#fff',
      font: '400 14px/16px Inter, system-ui, sans-serif',
      pointerEvents: 'none',
    });

    sizer.append(widthProbe, mask, input);
    root.appendChild(sizer);
    overlay.appendChild(root);

    const render = (snapshot, optionsValue = {}) => {
      const normalized = normalizeCursorChat(snapshot);
      root.hidden = !normalized || optionsValue.visible === false;
      if (!normalized) {
        input.value = '';
        widthProbe.textContent = 'Say something';
        if (doc.activeElement === input) input.blur();
        return;
      }
      if (input.value !== normalized.text) input.value = normalized.text;
      widthProbe.textContent = normalized.text || 'Say something';
      if (optionsValue.focus === true) {
        const focusInput = () => {
          try {
            input.focus({ preventScroll: true });
            input.setSelectionRange(input.value.length, input.value.length);
          } catch (_error) { /* detached/unsupported — harmless */ }
        };
        if (typeof queueMicrotask === 'function') queueMicrotask(focusInput);
        else setTimeout(focusInput, 0);
      }
    };

    const setPosition = (clientX, clientY, overlayRect, visible = true) => {
      const left = Number(clientX) - Number(overlayRect?.left || 0) + 13;
      const top = Number(clientY) - Number(overlayRect?.top || 0) + 13;
      root.style.left = `${left}px`;
      root.style.top = `${top}px`;
      if (visible === false) root.hidden = true;
    };

    return {
      root,
      input,
      render,
      setPosition,
      destroy() {
        root.remove();
      },
    };
  }

  function createPeerCursorChatBubble(doc, color) {
    const bubble = doc.createElement('div');
    bubble.dataset.peerCursorChat = 'true';
    bubble.dir = 'auto';
    Object.assign(bubble.style, {
      position: 'absolute',
      left: '13px',
      top: '13px',
      minWidth: '138px',
      maxWidth: '420px',
      minHeight: '39px',
      boxSizing: 'border-box',
      padding: '9px 12px 10px',
      border: '2px solid rgba(0, 0, 0, 0.2)',
      borderRadius: '2px 20px 20px',
      background: color,
      color: 'rgba(255, 255, 255, 0.9)',
      font: '400 14px/16px Inter, system-ui, sans-serif',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      boxShadow: `${colorWithAlpha(color, 0.25)} 2px 4px 8px`,
      overflow: 'hidden',
      pointerEvents: 'none',
    });
    return bubble;
  }

  function syncPeerCursorChatBubble(entry, payload, doc = globalThis.document) {
    if (!entry?.el || !doc) return false;
    const chat = normalizeCursorChat(payload?.cursor_chat || payload?.cursorChat);
    // The empty input is a local mode affordance. Peers only receive visible
    // message paint after the collaborator has typed at least one character.
    if (!chat?.text) {
      entry.chatBubble?.remove?.();
      entry.chatBubble = null;
      if (entry.label) entry.label.hidden = false;
      return false;
    }
    const color = String(payload?.color || '#667799');
    if (!entry.chatBubble) {
      entry.chatBubble = createPeerCursorChatBubble(doc, color);
      entry.el.appendChild(entry.chatBubble);
    }
    entry.chatBubble.style.background = color;
    entry.chatBubble.style.boxShadow = `${colorWithAlpha(color, 0.25)} 2px 4px 8px`;
    entry.chatBubble.textContent = chat.text;
    entry.chatBubble.setAttribute(
      'aria-label',
      chat.text
        ? `${payload?.name || 'Collaborator'} says ${chat.text}`
        : `${payload?.name || 'Collaborator'} cursor chat`,
    );
    if (entry.label) entry.label.hidden = true;
    return true;
  }

  return {
    CURSOR_CHAT_MAX_LENGTH,
    CURSOR_CHAT_IDLE_MS,
    CURSOR_CHAT_MESSAGE_IDLE_MS,
    CURSOR_CHAT_MODE_IDLE_MS,
    CursorChatController,
    colorWithAlpha,
    createLocalCursorChatView,
    normalizeCursorChat,
    syncPeerCursorChatBubble,
    truncateCursorChatText,
  };
}));

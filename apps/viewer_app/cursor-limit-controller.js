(function initCursorLimitController(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.FigmaCursorLimit = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function cursorLimitControllerFactory() {
  'use strict';

  const MAX_VISIBLE_MULTIPLAYER_CURSORS = 200;
  const CURSOR_LIMIT_HELP_URL = '/design/assets/help.html#cursors';
  const CURSOR_LIMIT_TITLE = 'About cursor limit';
  const CURSOR_LIMIT_BANNER = 'Your cursor has been hidden from other users.';
  const CURSOR_LIMIT_BODY = 'This file has reached the maximum number of cursors. Your cursor has been hidden from other users. You’ll regain your cursor when someone observes you or when other users have left the file.';

  function cursorLimitState(access, maxVisible = MAX_VISIBLE_MULTIPLAYER_CURSORS) {
    const mode = String(access?.mode || '').toLowerCase();
    const reason = String(access?.reason || '').toLowerCase();
    const participants = Math.max(0, Number(access?.participants) || 0);
    const visibleLimit = Math.max(1, Number(maxVisible) || MAX_VISIBLE_MULTIPLAYER_CURSORS);
    const explicitVisible = typeof access?.cursorVisible === 'boolean'
      ? access.cursorVisible
      : typeof access?.cursor_visible === 'boolean'
        ? access.cursor_visible
        : null;
    const observed = access?.cursorObserved === true || access?.cursor_observed === true;
    const hidden = explicitVisible === false
      || (explicitVisible === null && mode === 'view' && (
        reason === 'editor_limit'
        || participants > visibleLimit
      ));
    return {
      hidden,
      visible: explicitVisible === null ? !hidden : explicitVisible,
      observed,
      mode,
      reason,
      participants,
      visibleLimit,
      title: CURSOR_LIMIT_TITLE,
      banner: CURSOR_LIMIT_BANNER,
      body: CURSOR_LIMIT_BODY,
      helpUrl: CURSOR_LIMIT_HELP_URL,
    };
  }

  function createCursorLimitController(options = {}) {
    const doc = options.document || globalThis.document;
    if (!doc?.body) return null;
    const storage = options.storage || globalThis.sessionStorage || null;
    const documentId = String(options.documentId || 'unknown');
    const storageKey = `figma.cursor-limit.dismissed.${documentId}`;
    const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
    let current = cursorLimitState(null);
    let banner = null;
    let backdrop = null;
    let dismissed = false;
    try { dismissed = storage?.getItem?.(storageKey) === '1'; } catch (_err) { /* optional */ }

    const publish = () => onChange({ ...current, dismissed });

    const removeDialog = () => {
      if (!backdrop) return false;
      backdrop.remove();
      backdrop = null;
      return true;
    };

    const dismiss = () => {
      dismissed = true;
      try { storage?.setItem?.(storageKey, '1'); } catch (_err) { /* optional */ }
      removeDialog();
      publish();
      return true;
    };

    const ensureBanner = () => {
      if (banner) return banner;
      banner = doc.createElement('div');
      banner.className = 'cursor-limit-banner';
      banner.dataset.cursorLimitBanner = 'true';
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');
      const text = doc.createElement('span');
      text.textContent = CURSOR_LIMIT_BANNER;
      const link = doc.createElement('a');
      link.href = CURSOR_LIMIT_HELP_URL;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Learn more';
      banner.append(text, link);
      doc.body.appendChild(banner);
      return banner;
    };

    const ensureDialog = () => {
      if (backdrop || dismissed) return backdrop;
      backdrop = doc.createElement('div');
      backdrop.className = 'cursor-limit-dialog-backdrop';
      backdrop.dataset.cursorLimitDialog = 'true';

      const dialog = doc.createElement('section');
      dialog.className = 'cursor-limit-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'cursor-limit-dialog-title');

      const title = doc.createElement('h2');
      title.id = 'cursor-limit-dialog-title';
      title.textContent = CURSOR_LIMIT_TITLE;
      const body = doc.createElement('p');
      body.textContent = CURSOR_LIMIT_BODY;
      const help = doc.createElement('a');
      help.href = CURSOR_LIMIT_HELP_URL;
      help.target = '_blank';
      help.rel = 'noopener noreferrer';
      help.textContent = 'Visit the Help Center';
      const actions = doc.createElement('div');
      actions.className = 'cursor-limit-dialog-actions';
      const done = doc.createElement('button');
      done.type = 'button';
      done.dataset.cursorLimitDone = 'true';
      done.textContent = 'Done';
      done.addEventListener('click', dismiss);
      actions.appendChild(done);
      dialog.append(title, body, help, actions);
      backdrop.appendChild(dialog);
      doc.body.appendChild(backdrop);
      globalThis.setTimeout?.(() => done.focus(), 0);
      return backdrop;
    };

    const apply = (access) => {
      current = cursorLimitState(access);
      if (!current.hidden) {
        banner?.remove();
        banner = null;
        removeDialog();
        dismissed = false;
        try { storage?.removeItem?.(storageKey); } catch (_err) { /* optional */ }
        publish();
        return { ...current, dismissed };
      }
      ensureBanner();
      ensureDialog();
      publish();
      return { ...current, dismissed };
    };

    const handleKeydown = (event) => {
      if (event.key === 'Escape' && backdrop) {
        event.preventDefault();
        dismiss();
      }
    };
    doc.addEventListener('keydown', handleKeydown, true);

    const destroy = () => {
      doc.removeEventListener('keydown', handleKeydown, true);
      banner?.remove();
      banner = null;
      removeDialog();
    };

    return {
      apply,
      dismiss,
      snapshot: () => ({ ...current, dismissed }),
      destroy,
    };
  }

  return {
    CURSOR_LIMIT_BANNER,
    CURSOR_LIMIT_BODY,
    CURSOR_LIMIT_HELP_URL,
    CURSOR_LIMIT_TITLE,
    MAX_VISIBLE_MULTIPLAYER_CURSORS,
    createCursorLimitController,
    cursorLimitState,
  };
}));

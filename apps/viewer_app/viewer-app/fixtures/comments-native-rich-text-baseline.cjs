(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  } else {
    root.FigmaCommentRichText = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeLink(rawUrl) {
    const value = String(rawUrl || '').trim();
    if (!/^(?:https?:\/\/|mailto:)/i.test(value)) return '';
    try {
      const url = new URL(value);
      return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? value : '';
    } catch (_error) {
      return '';
    }
  }

  function renderInline(rawText) {
    const links = [];
    let source = String(rawText || '').replace(
      /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/gi,
      (_match, label, url) => {
        const href = safeLink(url);
        if (!href) return _match;
        const token = `\uE000${links.length}\uE001`;
        links.push(
          `<a class="comment-rich-text__link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`,
        );
        return token;
      },
    );
    let html = escapeHtml(source);
    html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    html = html.replace(/~([^~\n]+)~/g, '<s>$1</s>');
    html = html.replace(
      /@([\w.+\-]+@[\w.\-]+\.[\w.\-]+)/g,
      '<span class="viewer-comment-mention">@$1</span>',
    );
    html = html.replace(/\uE000(\d+)\uE001/g, (_match, index) => links[Number(index)] || '');
    return html;
  }

  function renderCommentMarkdown(rawText) {
    const lines = String(rawText == null ? '' : rawText)
      .replace(/\r\n?/g, '\n')
      .split('\n');
    const blocks = [];
    let index = 0;
    while (index < lines.length) {
      const line = lines[index];
      const ordered = line.match(/^\s*\d+\.\s+(.*)$/);
      const bullet = line.match(/^\s*[-*]\s+(.*)$/);
      if (ordered || bullet) {
        const tag = ordered ? 'ol' : 'ul';
        const matcher = ordered ? /^\s*\d+\.\s+(.*)$/ : /^\s*[-*]\s+(.*)$/;
        const items = [];
        while (index < lines.length) {
          const match = lines[index].match(matcher);
          if (!match) break;
          items.push(`<li>${renderInline(match[1])}</li>`);
          index += 1;
        }
        blocks.push(`<${tag} class="comment-rich-text__list">${items.join('')}</${tag}>`);
        continue;
      }
      blocks.push(
        line.length
          ? `<div class="comment-rich-text__line">${renderInline(line)}</div>`
          : '<div class="comment-rich-text__line"><br></div>',
      );
      index += 1;
    }
    return `<div class="comment-rich-text">${blocks.join('')}</div>`;
  }

  function dispatchInput(textarea) {
    try {
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_error) {
      // Tests or older DOM shims may not expose Event; the value and
      // selection are still updated synchronously.
    }
  }

  function replaceSelection(textarea, replacement, selectionOffset, selectionLength) {
    const start = Number.isFinite(textarea.selectionStart)
      ? textarea.selectionStart
      : textarea.value.length;
    const end = Number.isFinite(textarea.selectionEnd)
      ? textarea.selectionEnd
      : start;
    textarea.setRangeText(replacement, start, end, 'end');
    const nextStart = start + selectionOffset;
    const nextEnd = nextStart + selectionLength;
    textarea.focus?.();
    textarea.setSelectionRange?.(nextStart, nextEnd);
    dispatchInput(textarea);
  }

  function wrapSelection(textarea, before, after, fallback) {
    const start = Number.isFinite(textarea.selectionStart) ? textarea.selectionStart : 0;
    const end = Number.isFinite(textarea.selectionEnd) ? textarea.selectionEnd : start;
    const selected = textarea.value.slice(start, end) || fallback;
    replaceSelection(
      textarea,
      `${before}${selected}${after}`,
      before.length,
      selected.length,
    );
    return true;
  }

  function formatSelectedLines(textarea, kind) {
    const value = textarea.value;
    const selectionStart = Number.isFinite(textarea.selectionStart) ? textarea.selectionStart : 0;
    const selectionEnd = Number.isFinite(textarea.selectionEnd) ? textarea.selectionEnd : selectionStart;
    const lineStart = value.lastIndexOf('\n', Math.max(0, selectionStart - 1)) + 1;
    const nextBreak = value.indexOf('\n', selectionEnd);
    const lineEnd = nextBreak === -1 ? value.length : nextBreak;
    const source = value.slice(lineStart, lineEnd);
    const lines = source.split('\n');
    const meaningful = lines.filter((line) => line.trim().length > 0);
    const matcher = kind === 'ordered' ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/;
    const remove = meaningful.length > 0 && meaningful.every((line) => matcher.test(line));
    let ordinal = 1;
    const replacement = lines.map((line) => {
      if (!line.trim()) return line;
      const stripped = line.replace(/^\s*(?:\d+\.|[-*])\s+/, '');
      if (remove) return stripped;
      if (kind === 'ordered') return `${ordinal++}. ${stripped}`;
      return `- ${stripped}`;
    }).join('\n');
    textarea.setRangeText(replacement, lineStart, lineEnd, 'select');
    textarea.focus?.();
    dispatchInput(textarea);
    return true;
  }

  function normalizeRequestedUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const candidate = /^(?:https?:\/\/|mailto:)/i.test(raw) ? raw : `https://${raw}`;
    return safeLink(candidate);
  }

  function applyCommentFormatting(textarea, command, options = {}) {
    if (!textarea || typeof textarea.setRangeText !== 'function') return false;
    switch (command) {
      case 'bold':
        return wrapSelection(textarea, '**', '**', 'bold');
      case 'italic':
        return wrapSelection(textarea, '*', '*', 'italicized');
      case 'strike':
        return wrapSelection(textarea, '~', '~', 'strikethrough');
      case 'bullet':
        return formatSelectedLines(textarea, 'bullet');
      case 'ordered':
        return formatSelectedLines(textarea, 'ordered');
      case 'link': {
        const start = Number.isFinite(textarea.selectionStart) ? textarea.selectionStart : 0;
        const end = Number.isFinite(textarea.selectionEnd) ? textarea.selectionEnd : start;
        const selected = textarea.value.slice(start, end) || 'link';
        const requestUrl = typeof options.requestUrl === 'function'
          ? options.requestUrl
          : (label) => (
              typeof globalThis.prompt === 'function'
                ? globalThis.prompt(`URL for “${label}”`, 'https://')
                : ''
            );
        const href = normalizeRequestedUrl(requestUrl(selected));
        if (!href) return false;
        replaceSelection(
          textarea,
          `[${selected}](${href})`,
          1,
          selected.length,
        );
        return true;
      }
      default:
        return false;
    }
  }

  function handleCommentFormattingShortcut(event, textarea, options = {}) {
    if (!event || !(event.metaKey || event.ctrlKey) || event.altKey) return false;
    const key = String(event.key || '').toLowerCase();
    let command = '';
    if (!event.shiftKey && key === 'b') command = 'bold';
    else if (!event.shiftKey && key === 'i') command = 'italic';
    else if (event.shiftKey && key === 'x') command = 'strike';
    else if (!event.shiftKey && key === 'k') command = 'link';
    else if (event.shiftKey && (event.code === 'Digit7' || key === '7' || key === '&')) {
      command = 'ordered';
    } else if (event.shiftKey && (event.code === 'Digit8' || key === '8')) {
      command = 'bullet';
    }
    if (!command) return false;
    event.preventDefault?.();
    event.stopPropagation?.();
    return applyCommentFormatting(textarea, command, options);
  }

  return {
    escapeHtml,
    renderCommentMarkdown,
    applyCommentFormatting,
    handleCommentFormattingShortcut,
  };
});

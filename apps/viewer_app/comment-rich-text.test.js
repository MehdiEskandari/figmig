const test = require('node:test');
const assert = require('node:assert/strict');

const {
  renderCommentMarkdown,
  applyCommentFormatting,
  handleCommentFormattingShortcut,
} = require('./viewer-app/fixtures/comments-native-rich-text-baseline.cjs');

function textarea(value, start = 0, end = start) {
  return {
    value,
    selectionStart: start,
    selectionEnd: end,
    focused: false,
    setRangeText(replacement, from, to, mode) {
      this.value = `${this.value.slice(0, from)}${replacement}${this.value.slice(to)}`;
      if (mode === 'select') {
        this.selectionStart = from;
        this.selectionEnd = from + replacement.length;
      } else {
        this.selectionStart = from + replacement.length;
        this.selectionEnd = this.selectionStart;
      }
    },
    setSelectionRange(from, to) {
      this.selectionStart = from;
      this.selectionEnd = to;
    },
    focus() {
      this.focused = true;
    },
    dispatchEvent() {},
  };
}

test('comment markdown renders supported styling, lists, mentions, and safe links', () => {
  const html = renderCommentMarkdown(
    '**Bold** and *italic* and ~old~\n- one\n- @peer@example.com\n[Docs](https://example.com)',
  );
  assert.match(html, /<strong>Bold<\/strong>/);
  assert.match(html, /<em>italic<\/em>/);
  assert.match(html, /<s>old<\/s>/);
  assert.match(html, /<ul class="comment-rich-text__list">/);
  assert.match(html, /viewer-comment-mention/);
  assert.match(html, /href="https:\/\/example\.com"/);
});

test('comment markdown escapes HTML and refuses unsafe link protocols', () => {
  const html = renderCommentMarkdown(
    '<img src=x onerror=alert(1)> [bad](javascript:alert(1))',
  );
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /href=/);
});

test('formatting commands wrap the selected text and preserve selection', () => {
  const input = textarea('make bold now', 5, 9);
  assert.equal(applyCommentFormatting(input, 'bold'), true);
  assert.equal(input.value, 'make **bold** now');
  assert.equal(input.value.slice(input.selectionStart, input.selectionEnd), 'bold');
});

test('numbered and bulleted list shortcuts format selected lines', () => {
  const ordered = textarea('one\ntwo', 0, 7);
  assert.equal(applyCommentFormatting(ordered, 'ordered'), true);
  assert.equal(ordered.value, '1. one\n2. two');

  const bullet = textarea('one\ntwo', 0, 7);
  const event = {
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: true,
    code: 'Digit8',
    key: '*',
    preventDefault() {},
    stopPropagation() {},
  };
  assert.equal(handleCommentFormattingShortcut(event, bullet), true);
  assert.equal(bullet.value, '- one\n- two');
});

test('link formatting normalizes a bare host to HTTPS', () => {
  const input = textarea('Docs', 0, 4);
  assert.equal(applyCommentFormatting(input, 'link', {
    requestUrl: () => 'example.com/guide',
  }), true);
  assert.equal(input.value, '[Docs](https://example.com/guide)');
});

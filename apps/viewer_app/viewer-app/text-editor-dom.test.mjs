import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { replaceStageWithTextEditor, richOffsetAtPoint, wordAtOffset } from './text-editor-dom.js';
import { textStyleAtIndex } from './text-style-run-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

test('double-click ranges use UTF-16 offsets and preserve Persian and emoji clusters', () => {
  const text = 'one two سلام 👩‍💻';
  for (const [offset, word] of [[4, 'two'], [7, 'two'], [10, 'سلام'], [15, '👩‍💻'], [text.length, '👩‍💻']]) {
    assert.equal(text.slice(...wordAtOffset(text, offset)), word);
  }
  assert.deepEqual(wordAtOffset('', 0), [0, 0]);
});

test('hit testing uses the visible run prefix and always retires its temporary pointer target', () => {
  const first = '👩‍💻 one ';
  const second = { data: 'two' };
  const rect = { left: 10, right: 410, top: 50, bottom: 140 };
  const preview = {
    textContent: first + second.data, classList: new Set(), getBoundingClientRect: () => rect,
    contains: node => node === second,
  };
  preview.classList.remove = preview.classList.delete;
  const doc = {
    caretPositionFromPoint(x, y) {
      assert.ok(x > 10 && x < 410 && y > 50 && y < 140);
      assert.ok(preview.classList.has('is-hit-testing'));
      return { offsetNode: second, offset: 2 };
    },
    createRange() {
      return {
        selectNodeContents: node => assert.equal(node, preview),
        setEnd(node, offset) { this.text = first + node.data.slice(0, offset); },
        toString() { return this.text; },
      };
    },
  };
  const input = {
    ownerDocument: doc, value: preview.textContent, classList: { contains: () => true },
    parentElement: { querySelector: () => preview },
  };
  assert.equal(richOffsetAtPoint(input, 999, 0), first.length + 2);
  assert.equal(preview.classList.size, 0);
  delete doc.caretPositionFromPoint;
  doc.caretRangeFromPoint = () => ({ startContainer: second, startOffset: 0 });
  assert.equal(richOffsetAtPoint(input, 125, 70), first.length);
  doc.caretRangeFromPoint = () => ({ startContainer: {} });
  assert.equal(richOffsetAtPoint(input, 125, 70), null);
  assert.equal(preview.classList.size, 0);
  doc.caretRangeFromPoint = () => { throw new Error('interrupted'); };
  assert.throws(() => richOffsetAtPoint(input, 125, 70), /interrupted/);
  assert.equal(preview.classList.size, 0);
  input.value = 'new draft';
  assert.equal(richOffsetAtPoint(input, 125, 70), null);
});

test('a viewport repaint preserves the focused input only for the same draft and owner', () => {
  const live = { dataset: { textOwner: 'node:1' }, value: 'سلام', selectionStart: 2, selectionEnd: 3 };
  const calls = [];
  const next = {
    dataset: { textOwner: 'node:1' }, value: live.value, attributes: [],
    parentElement: { moveBefore: (element, before) => {
      assert.equal(element, live);
      assert.equal(before, next);
      calls.push('move');
    } },
    remove: () => calls.push('placeholder'),
  };
  const stage = {
    querySelector: () => live, childNodes: [{ remove: () => calls.push('retire') }],
    appendChild: () => calls.push('append'), replaceChildren: () => calls.push('replace'),
    ownerDocument: { activeElement: live, createElement: () => ({ content: { querySelector: () => next } }) },
  };
  replaceStageWithTextEditor(stage, '<div></div>');
  assert.deepEqual(calls.splice(0), ['append', 'move', 'placeholder', 'retire']);
  assert.deepEqual([live.selectionStart, live.selectionEnd], [2, 3]);
  next.dataset.textOwner = 'node:2';
  replaceStageWithTextEditor(stage, '');
  next.dataset.textOwner = 'node:1';
  next.value = 'remote change';
  replaceStageWithTextEditor(stage, '');
  assert.deepEqual(calls, ['replace', 'replace']);
});

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
function installed(name, scope) {
  return Function(...Object.keys(scope), viewerFunctionSource(source, name) + '\nreturn ' + name)(...Object.values(scope));
}

test('caret toggles compose and cancel independently before typing, even at a custom weight', () => {
  class Textarea {}
  const input = new Textarea();
  const editor = { documentNodeId: 'n', text: 'one', selectionStart: 3, selectionEnd: 3, textStyleRuns: [] };
  const toggle = installed('toggleActiveTextStyleRange', {
    HTMLTextAreaElement: Textarea, state: { localTextEditor: editor },
    syncLocalTextEditorSelection() {}, nodeById: new Map([['n', { fontStyle: 'Regular' }]]),
    textStyleAtIndex, textFontWeight: () => 500,
  });
  assert.equal(toggle('fontWeight', input), true);
  toggle('fontStyle', input);
  assert.deepEqual(editor.pendingTypingStyle, { offset: 3, patch: { fontWeight: 700, fontStyle: 'Italic' } });
  toggle('fontWeight', input);
  assert.deepEqual(editor.pendingTypingStyle.patch, { fontStyle: 'Italic' });
  toggle('fontStyle', input);
  assert.equal(editor.pendingTypingStyle, null);
  assert.deepEqual(editor.textStyleRuns, []);
  editor.textStyleRuns = [{ start: 2, end: 3, fontWeight: 700 }];
  toggle('fontWeight', input);
  assert.equal(editor.pendingTypingStyle.patch.fontWeight, 400);
});

test('ink overhang and the hidden native font do not move a vertically aligned edit box', () => {
  class Textarea {
    dataset = { documentTextEditor: 'true', minWidth: '965', minHeight: '80' };
    style = { lineHeight: '80px' };
    scrollHeight = 82;
    classList = { contains: () => this.rich };
  }
  const autosize = installed('autosizeSceneTextarea', { HTMLTextAreaElement: Textarea });
  const input = new Textarea();
  autosize(input);
  assert.equal(input.style.height, '82px');
  assert.equal(input.style.marginBottom, '-2px');
  input.rich = true;
  input.scrollHeight = 160;
  autosize(input);
  assert.equal(input.style.height, '80px');
  assert.equal(input.style.marginBottom, '0px');
});

// A textarea owns native editing, composition and keyboard shortcuts. Keep that
// exact element connected across viewport/overlay redraws of the same draft.
export function replaceStageWithTextEditor(stage, html) {
  const selector = 'textarea[data-local-text-editor-input]';
  const live = stage.querySelector(selector);
  if (!live?.dataset.textOwner) {
    stage.innerHTML = html;
    return;
  }
  const document = stage.ownerDocument;
  const template = document.createElement('template');
  template.innerHTML = html;
  const next = template.content.querySelector(selector);
  if (!next || next.dataset.textOwner !== live.dataset.textOwner || next.value !== live.value) {
    stage.replaceChildren(template.content);
    return;
  }
  const old = Array.from(stage.childNodes);
  const focused = document.activeElement === live;
  stage.appendChild(template.content);
  for (const { name, value } of next.attributes) {
    if (live.getAttribute(name) !== value) live.setAttribute(name, value);
  }
  const target = next.parentElement;
  if (target.moveBefore) {
    target.moveBefore(live, next);
    next.remove();
  } else {
    next.replaceWith(live);
  }
  for (const child of old) child.remove();
  if (focused && document.activeElement !== live) live.focus({ preventScroll: true });
}

function previewFor(input) {
  if (!input?.classList.contains('local-text-editor--rich')) return null;
  const preview = input.parentElement?.querySelector('[data-local-text-editor-rich-preview]');
  if (!preview || preview.textContent !== input.value) return null;
  // A collapsed DOM Range after the last newline has no ink rect. Keep a
  // measurable line terminator out of both textContent and the input value.
  if (input.value.endsWith('\n') && !preview.querySelector('.rich-text-end')) {
    const marker = input.ownerDocument.createElement('span');
    marker.className = 'rich-text-end';
    (preview.lastElementChild || preview).appendChild(marker);
  }
  return preview;
}

// DOM Range offsets and textarea selection offsets both count UTF-16 units.
// The visual runs can have different typefaces, sizes, tracking and directions.
export function richOffsetAtPoint(input, x, y) {
  const preview = previewFor(input);
  if (!preview) return null;
  const document = input.ownerDocument;
  const rect = preview.getBoundingClientRect();
  const px = Math.max(rect.left + 0.1, Math.min(x, rect.right - 0.1));
  const py = Math.max(rect.top + 0.1, Math.min(y, rect.bottom - 0.1));
  preview.classList.add('is-hit-testing');
  try {
    const caret = document.caretPositionFromPoint?.(px, py);
    const range = caret ? null : document.caretRangeFromPoint?.(px, py);
    const node = caret?.offsetNode ?? range?.startContainer;
    if (!node || !preview.contains(node)) return null;
    const prefix = document.createRange();
    prefix.selectNodeContents(preview);
    prefix.setEnd(node, caret?.offset ?? range.startOffset);
    return prefix.toString().length;
  } finally {
    preview.classList.remove('is-hit-testing');
  }
}

function textBoundary(preview, offset) {
  const walker = preview.ownerDocument.createTreeWalker(preview, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (offset <= node.length) return [node, offset];
    offset -= node.length;
  }
  return [preview, preview.childNodes.length];
}

const projections = new WeakMap();

function projectSelection(input, force = false) {
  const preview = previewFor(input);
  const shell = input.parentElement;
  const document = input.ownerDocument;
  const old = shell?.querySelector('.rich-text-selection');
  if (!preview || !shell || document.activeElement !== input) {
    old?.remove();
    input.classList.remove('has-rich-selection');
    return;
  }
  // One drag or keypress can dispatch input, select and selectionchange.
  // Don't rebuild identical marks or restart the blink on each notification.
  const prior = projections.get(input);
  if (!force && old && prior && prior.first === preview.firstChild &&
      prior.start === input.selectionStart && prior.end === input.selectionEnd) return;
  const range = document.createRange();
  range.setStart(...textBoundary(preview, input.selectionStart));
  range.setEnd(...textBoundary(preview, input.selectionEnd));
  const bounds = shell.getBoundingClientRect();
  const scale = bounds.width / parseFloat(shell.style.width);
  const endMarker = range.collapsed && input.selectionStart === input.value.length &&
    preview.querySelector('.rich-text-end');
  const rects = Array.from((endMarker || range).getClientRects()).filter(rect => rect.height > 0);
  // A rotated shell cannot use axis-aligned client rectangles as local ink.
  // Leave native selection available whenever projection is not reliable.
  if (!rects.length || !Number.isFinite(scale) || scale <= 0 ||
      Math.abs(parseFloat(shell.style.height) * scale - bounds.height) > 1) {
    old?.remove();
    input.classList.remove('has-rich-selection');
    return;
  }
  const layer = old || document.createElement('div');
  layer.className = range.collapsed ? 'rich-text-selection' : 'rich-text-selection is-range';
  layer.setAttribute('aria-hidden', 'true');
  layer.replaceChildren();
  for (const rect of rects) {
    const mark = document.createElement('i');
    mark.style.left = (rect.left - bounds.left) / scale + 'px';
    mark.style.top = (rect.top - bounds.top) / scale + 'px';
    mark.style.width = (range.collapsed ? 1 : rect.width) / scale + 'px';
    mark.style.height = rect.height / scale + 'px';
    if (range.collapsed) mark.className = 'is-caret';
    layer.appendChild(mark);
    if (range.collapsed) break;
  }
  if (!old) shell.appendChild(layer);
  input.classList.add('has-rich-selection');
  projections.set(input, { first: preview.firstChild, start: input.selectionStart, end: input.selectionEnd });
}

export function wordAtOffset(text, offset) {
  if (!text.length) return [0, 0];
  let index = Math.max(0, Math.min(offset, text.length - 1));
  // A click in the trailing half of a glyph yields the following boundary.
  if (/\s/.test(text[index]) && index > 0 && !/\s/.test(text[index - 1])) index--;
  if (typeof Intl.Segmenter === 'function') {
    const match = new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text).containing(index);
    if (match) return [match.index, match.index + match.segment.length];
  }
  const start = text.slice(0, index).match(/\S*$/)[0].length;
  const end = text.slice(index).match(/^\S*/)[0].length;
  return [index - start, index + end];
}

function setRange(input, anchor, focus) {
  input.setSelectionRange(Math.min(anchor, focus), Math.max(anchor, focus), anchor > focus ? 'backward' : 'forward');
  projectSelection(input);
}

export function bindRichTextSelection(stage) {
  let drag = null;
  const update = event => {
    const input = event.target;
    if (input instanceof HTMLTextAreaElement && input.dataset.localTextEditorInput) projectSelection(input);
  };
  stage.addEventListener('focusin', update);
  stage.addEventListener('focusout', update);
  stage.addEventListener('input', update);
  stage.addEventListener('select', update);
  document.addEventListener('selectionchange', () => {
    const input = document.activeElement;
    if (input instanceof HTMLTextAreaElement && input.dataset.localTextEditorInput) projectSelection(input);
  });
  stage.addEventListener('pointerdown', event => {
    const input = event.target;
    if (event.button !== 0 || !event.isPrimary || !(input instanceof HTMLTextAreaElement)) return;
    const index = richOffsetAtPoint(input, event.clientX, event.clientY);
    if (index === null) return;
    event.preventDefault();
    input.focus({ preventScroll: true });
    const anchor = event.shiftKey
      ? (input.selectionDirection === 'backward' ? input.selectionEnd : input.selectionStart)
      : index;
    drag = { input, anchor, id: event.pointerId };
    input.setPointerCapture(event.pointerId);
    setRange(input, anchor, index);
  });
  stage.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const { input, anchor } = drag;
    const end = richOffsetAtPoint(input, event.clientX, event.clientY);
    if (end === null) return;
    if (input.selectionStart === Math.min(anchor, end) && input.selectionEnd === Math.max(anchor, end)) return;
    setRange(input, anchor, end);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stage.addEventListener(type, event => {
      if (drag?.id === event.pointerId) drag = null;
    });
  }
  stage.addEventListener('click', event => {
    const input = event.target;
    if (event.detail < 2 || !(input instanceof HTMLTextAreaElement) || !previewFor(input)) return;
    const index = richOffsetAtPoint(input, event.clientX, event.clientY);
    if (index === null) return;
    const text = input.value;
    if (event.detail === 2) {
      setRange(input, ...wordAtOffset(text, index));
    } else {
      const end = text.indexOf('\n', index);
      setRange(input, text.lastIndexOf('\n', index - 1) + 1, end === -1 ? text.length : end);
    }
  });
}

export function refreshRichTextSelection(input) {
  if (input?.classList?.contains('local-text-editor--rich') ||
      input?.classList?.contains('has-rich-selection')) projectSelection(input, true);
}

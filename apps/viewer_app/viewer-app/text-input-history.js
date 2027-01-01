import { applyTextStylePatch, remapTextStyleRuns, textStyleEditSpan } from './text-style-run-utils.js';

// Typing on either side of a format action must not reuse an earlier
// document step. Multi-edit drafts still need the text from when they opened.
export function textInputHistoryBoundary(editor) {
  if (editor.multiEditDocumentNodeIds?.length > 1 || (
    !editor.liveHistoryCaptured && !editor.documentTextHistoryInteractionId
    && !editor.pendingTypingStyle && editor.originalText === editor.text
  )) return {};
  return {
    originalText: editor.text,
    liveHistoryCaptured: false,
    documentTextHistoryInteractionId: '',
    pendingTypingStyle: null,
  };
}

// Keep undo scoped to this textarea. Browser undo does not know about the
// inline styles, and a document-wide undo can affect a different input.
export function createTextInputHistory() {
  const sessions = new WeakMap();

  function session(input) {
    if (!sessions.has(input)) sessions.set(input, { undo: [], redo: [] });
    return sessions.get(input);
  }

  function selection(input) {
    return {
      selectionStart: input.selectionStart,
      selectionEnd: input.selectionEnd,
      selectionDirection: input.selectionDirection,
    };
  }

  function snapshot(editor, range) {
    // Style arrays are replaced, never modified in place.
    return { text: editor.text, textStyleRuns: editor.textStyleRuns || [], ...selection(range) };
  }

  function remember(stack, value) {
    stack.push(value);
    if (stack.length > 80) stack.shift();
  }

  function beforeInput(input) {
    session(input).hint = { ...selection(input), text: input.value };
  }

  function startComposition(input, editor) {
    session(input).composition = { ...snapshot(editor, input), pendingTypingStyle: editor.pendingTypingStyle };
  }

  function endComposition(input) {
    const current = session(input);
    if (current.composition && input.value !== current.composition.text) {
      remember(current.undo, snapshot(current.composition, current.composition));
      current.redo.length = 0;
    }
    current.composition = current.hint = current.burst = null;
  }

  function record(current, before, hint, event) {
    const previous = current.burst;
    const type = event.inputType;
    const time = event.timeStamp ?? performance.now();
    const groupable = type === 'insertText' || type === 'deleteContentBackward' || type === 'deleteContentForward';
    // Store just one state per continuous typing/deletion burst. A move,
    // a different format, paste, newline or IME commit starts a new step.
    const join = groupable && previous?.type === type
      && previous.patch === before.pendingTypingStyle?.patch
      && previous.caret === hint.selectionStart && hint.selectionStart === hint.selectionEnd
      && time >= previous.time && time - previous.time < 1000;
    if (!join) remember(current.undo, snapshot(before, hint));
    current.redo.length = 0;
    current.burst = groupable
      ? { type, time, caret: hint.caretAfter, patch: before.pendingTypingStyle?.patch } : null;
  }

  function update(input, editor, event) {
    const current = session(input);
    const { inputType } = event;
    const text = input.value;
    // Candidates replace one another. Always derive their styles from the
    // original selection, even after an intermediate empty candidate.
    const before = current.composition || editor;
    const hint = {
      ...selection(current.composition || (current.hint?.text === before.text ? current.hint : {})),
      inputType, caretAfter: input.selectionStart,
    };
    current.hint = null;
    const undo = inputType === 'historyUndo';
    const redo = inputType === 'historyRedo';
    if (undo || redo) {
      current.burst = null;
      const from = undo ? current.undo : current.redo;
      const to = undo ? current.redo : current.undo;
      const index = from.findLastIndex(entry => entry.text === text);
      remember(to, snapshot(editor, hint));
      if (index >= 0) {
        const restored = from[index];
        from.length = index;
        return { textStyleRuns: restored.textStyleRuns, pendingTypingStyle: null };
      }
      // A native menu action can group steps differently. Do not reuse stale
      // styles when there is no corresponding snapshot.
      from.length = 0;
    } else if (!current.composition && before.text !== text) {
      record(current, before, hint, event);
    }
    const nextTextStyleRuns = remapTextStyleRuns(before.text, text, before.textStyleRuns, hint);
    const pending = before.pendingTypingStyle;
    if (pending && !undo && !redo) {
      if (text === before.text) return { textStyleRuns: nextTextStyleRuns, pendingTypingStyle: pending };
      const { start, removedEnd, insertedEnd } = textStyleEditSpan(before.text, text, hint);
      if (start === pending.offset && start === removedEnd && insertedEnd > start) {
        return {
          textStyleRuns: applyTextStylePatch(nextTextStyleRuns, start, insertedEnd, pending.patch, text.length),
          pendingTypingStyle: { offset: insertedEnd, patch: pending.patch },
        };
      }
    }
    return { textStyleRuns: nextTextStyleRuns, pendingTypingStyle: null };
  }

  function ownsShortcut(input, redo) {
    const current = sessions.get(input);
    return !!(redo ? current?.redo.length : current?.undo.length);
  }

  function restore(input, editor, redo) {
    const current = sessions.get(input);
    if (!current || current.composition || input.ownerDocument.activeElement !== input || input.value !== editor?.text) return false;
    const target = (redo ? current.redo : current.undo).at(-1);
    if (!target) return false;
    beforeInput(input);
    input.value = target.text;
    const start = target.selectionStart ?? target.text.length;
    input.setSelectionRange(start, target.selectionEnd ?? start, target.selectionDirection);
    // Reuse the normal input path so rendering, selection, geometry and the
    // shared document receive exactly the same update as native undo.
    input.dispatchEvent(new input.ownerDocument.defaultView.InputEvent('input', { bubbles: true, inputType: redo ? 'historyRedo' : 'historyUndo' }));
    return true;
  }

  function reset(input) {
    sessions.delete(input);
  }

  return { beforeInput, startComposition, endComposition, update, ownsShortcut, restore, reset };
}

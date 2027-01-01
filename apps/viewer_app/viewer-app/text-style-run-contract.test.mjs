import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { documentRecordsEquivalent } from '../core/document-records.js';
import { nativeTextEditorShortcutKey } from './native-text-tool-utils.js';
import { createTextInputHistory, textInputHistoryBoundary } from './text-input-history.js';
import { applyTextStylePatch, hasTextStylePatch, normalizeTextStyleRuns } from './text-style-run-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('character selections retain Typography and nested popover ownership', () => {
  assert.match(viewerSource, /function activeDocumentTextStyleRange\(/);
  assert.match(viewerSource, /function commitActiveTextStyleRangePatch\(/);
  assert.match(viewerSource, /\[data-design-section="typography"\]/);
  assert.match(viewerSource, /\[data-design-menu-popover\^="typography-"\]/);
  assert.match(viewerSource, /textStylePatchFromNodeDiff\(selected, directDraft\)/);
});

test('styled text replacement updates the model and visible preview atomically', () => {
  for (const name of ['syncDocumentTextEditorInput', 'syncLocalTextEditorInput']) {
    assert.match(viewerFunctionSource(viewerSource, name), /nativeEdit\?\.textStyleRuns \?\? remapTextStyleRuns\(/);
  }
  assert.match(viewerSource, /textStyleRuns: nextTextStyleRuns,/);
  assert.match(viewerSource, /let richPreview = shell\?\.querySelector\('\[data-local-text-editor-rich-preview="true"\]'\)/);
  assert.match(viewerSource, /richPreview\.innerHTML = sceneTextRichMarkup\(liveNode, text\)/);
  assert.match(viewerSource, /richPreview\.style\.textIndent = textarea\.style\.textIndent/);
  assert.match(viewerSource, /richPreview\.style\.textAlign = textarea\.style\.textAlign/);
});

test('authored text runs keep their spans in both scene and overlay markup', () => {
  assert.match(viewerSource, /function sceneTextHasAuthoredStyleRuns\(/);
  assert.match(viewerSource, /const decodedGlyphs = hasAuthoredStyleRuns \|\| decodedTruncationAdjusted\s*\? \[\]\s*: sceneTextDecodedGlyphEntries\(node\)/);
  assert.match(viewerSource, /const decodedDecorationRects = hasAuthoredStyleRuns \|\| decodedTruncationAdjusted\s*\? \[\]\s*: sceneTextDecodedDecorationEntries\(node\)/);
  assert.match(viewerSource, /const useForeignObjectText = \(\s*hasAuthoredStyleRuns \|\|/);
  assert.match(viewerFunctionSource(viewerSource, 'renderTextOverlayNode'), /sceneTextRichMarkup\(node, paintedRenderedText\)/);
});

function textScene() {
  const never = () => false;
  const env = {
    window: {}, SCENE_DOCUMENT_USE_DOM_TEXT_OVERLAY: true, SCENE_DOCUMENT_DOM_TEXT_OVERLAY_MIN_FONT_SIZE: 10,
    isTextOnPathNode: never, nodeEffectivelyVisible: () => true, nodeBelongsToRenderMaskSource: never,
    activeMaskNode: never, hasBooleanOperationAncestor: never, sceneDocumentNodeHasRotatedAncestor: never,
    sceneDocumentNodeHasFlippedAncestor: never, sceneDocumentNodeHasFlip: never,
    renderedTextContent: n => n.text, sceneTextHasAuthoredStyleRuns: n => !!n.textStyleRuns?.length,
    textTruncationEnabled: n => n.truncate, nodeHasVisibleStroke: n => !!n.stroke,
    sceneTextDecodedLineEntries: n => n.decoded || [], sceneTextDecodedGlyphEntries: n => n.glyphs || [],
    visibleRenderablePaints: fills => fills, visibleSolidPaint: fills => fills.find(f => f.type === 'SOLID'),
    sceneDocumentWrappedTextLines: n => n.text.split('\n'), documentDomTextOverlayUsesHostSfProText: never,
    sceneFontFamilyCssValue: () => 'Inter', sceneTextFontFamilyReady: () => true,
    documentSceneNodeWorldRect: n => n.worldBounds, documentTextOverlayInkWorldRect: n => n.worldBounds,
    sceneNodeSortOrder: (_, i) => i, documentRenderClass: n => n.type === 'TEXT' ? 'text' : 'paintedBox',
    queryRectsIntersect: (a, b) => a.x < b.x + b.width && b.x < a.x + a.width,
    documentDomTextOverlayOcclusionInSameCommandBranch: never,
  };
  const names = ['documentTextSupportsInlinePaint', 'documentDomTextOverlayEligible',
    'documentDomTextOverlayOcclusionRect', 'collectDocumentDomTextOverlaySceneNodes'];
  return Function(...Object.keys(env), names.map(n => viewerFunctionSource(viewerSource, n)).join('\n')
    + '\nreturn collectDocumentDomTextOverlaySceneNodes;')(...Object.values(env));
}

const label = {
  id: 'title', type: 'TEXT', fontSize: 70, text: 'Choose your finish.', textAutoResize: 'NONE',
  fills: [{type: 'SOLID'}], textStyleRuns: [{ start: 7, end: 11, fontStyle: 'Italic' }],
  worldBounds: {x: 0, width: 100},
};

test('fixed single-line labels share browser metrics but the live editor and composited text stay exclusive', () => {
  const collect = textScene();
  assert.deepEqual(collect([label]), [label]);
  assert.equal(collect([{...label, textStyleRuns: []}]).length, 1);
  assert.deepEqual(collect([label], null, label.id), []);
  for (const change of [{rotation: 90}, {stroke: true}, {effects: [{type: 'DROP_SHADOW'}]},
    {text: 'One\nTwo', paragraphSpacing: 4}, {glyphs: [{}]}, {decoded: [{}]}, {truncate: true}, {fills: [{type: 'IMAGE'}]}]) {
    assert.deepEqual(collect([{...label, ...change}]), [], JSON.stringify(change));
  }
});

test('newlines keep browser fonts on plain and rich text without overriding imported metrics', () => {
  const collect = textScene();
  for (const textAutoResize of ['NONE', 'HEIGHT', 'WIDTH_AND_HEIGHT']) {
    for (const textStyleRuns of [label.textStyleRuns, []]) {
      const item = { ...label, text: 'Choose your finish.\nسلام ۱۲۳!', textAutoResize, textStyleRuns };
      assert.deepEqual(collect([item]), [item]);
      assert.deepEqual(collect([item], null, item.id), []);
      assert.deepEqual(collect([{ ...item, decoded: [{}] }]), []);
      assert.deepEqual(collect([{ ...item, effects: [{type: 'DROP_SHADOW'}] }]), []);
    }
  }
});

test('overlapping labels preserve original paint order, including transitive raster occlusion and the DOM limit', () => {
  const collect = textScene();
  const higher = {...label, id: 'higher', worldBounds: {x: 90, width: 100}};
  const top = {id: 'rectangle', type: 'RECTANGLE', worldBounds: {x: 175, width: 20}};
  assert.deepEqual(collect([label, higher]), [label, higher]);
  assert.deepEqual(collect([label, higher, top]), []);
  assert.deepEqual(collect([label, top]), [label]);
  const labels = Array.from({length: 260}, (_, i) => ({...label, id: String(i)}));
  assert.deepEqual(collect(labels), labels.slice(-256));
});

function typing(text, textStyleRuns = []) {
  const history = createTextInputHistory();
  const input = { value: text };
  const editor = { text, textStyleRuns };
  function edit(start, end, value, caret, inputType = 'insertText') {
    Object.assign(input, { selectionStart: start, selectionEnd: end });
    history.beforeInput(input);
    Object.assign(input, { value, selectionStart: caret, selectionEnd: caret });
    const result = history.update(input, editor, { inputType });
    Object.assign(editor, result, { text: value });
    return editor.textStyleRuns;
  }
  return { history, input, editor, edit };
}

test('beforeinput locates a deletion among identical letters and native undo restores the deleted style', () => {
  const bold = [{ start: 1, end: 2, fontWeight: 700 }];
  const { edit, history, input } = typing('aaa', bold);
  assert.deepEqual(edit(1, 1, 'aa', 0, 'deleteContentBackward'), [{ start: 0, end: 1, fontWeight: 700 }]);
  assert.deepEqual(edit(0, 1, 'a', 0, 'deleteByCut'), []);
  assert.deepEqual(edit(0, 0, 'aa', 1, 'historyUndo'), [{ start: 0, end: 1, fontWeight: 700 }]);
  assert.deepEqual(edit(1, 1, 'aaa', 1, 'historyUndo'), bold);
  assert.equal(history.ownsShortcut(input, false), false);
  assert.equal(history.ownsShortcut(input, true), true);
  assert.equal(history.ownsShortcut({ value: 'aaa' }, true), false);
  assert.deepEqual(edit(1, 1, 'aa', 0, 'historyRedo'), [{ start: 0, end: 1, fontWeight: 700 }]);
  assert.deepEqual(edit(0, 0, 'a', 0, 'historyRedo'), []);
  assert.equal(history.ownsShortcut(input, true), false);
});

test('native undo can skip coalesced input and a new branch invalidates redo', () => {
  const prior = [{ start: 1, end: 2, fontStyle: 'Italic' }];
  const { edit, history, input } = typing('abc', prior);
  edit(1, 2, 'ac', 1, 'deleteContentBackward');
  edit(1, 1, 'a1c', 2);
  edit(2, 2, 'a12c', 3);
  assert.deepEqual(edit(3, 3, 'abc', 1, 'historyUndo'), prior);
  assert.deepEqual(edit(1, 1, 'a12c', 3, 'historyRedo'), []);
  assert.deepEqual(edit(3, 3, 'abc', 1, 'historyUndo'), prior);
  edit(2, 2, 'ab-c', 3);
  assert.equal(history.ownsShortcut(input, true), false);
  edit(3, 3, 'abc', 2, 'deleteContentBackward');
  assert.equal(history.ownsShortcut(input, false), true, 'typing the same text is not an undo');
});

test('a pending format follows the caret over UTF-16 insertions, then stops at a moved caret', () => {
  const { edit, editor } = typing('az');
  editor.pendingTypingStyle = { offset: 1, patch: { fontWeight: 700 } };
  assert.deepEqual(edit(1, 1, 'a🌱z', 3), [{ start: 1, end: 3, fontWeight: 700 }]);
  assert.equal(editor.pendingTypingStyle.offset, 3);
  assert.deepEqual(edit(3, 3, 'a🌱بz', 4), [{ start: 1, end: 4, fontWeight: 700 }]);
  assert.deepEqual(edit(0, 0, 'xa🌱بz', 1), [{ start: 2, end: 5, fontWeight: 700 }]);
  assert.equal(editor.pendingTypingStyle, null);
});

test('changing IME candidates retains the original selected style and creates just one undo', () => {
  const prior = [{ start: 1, end: 2, fontStyle: 'Italic' }];
  const { edit, editor, history, input } = typing('abc', prior);
  Object.assign(input, { selectionStart: 1, selectionEnd: 2 });
  history.startComposition(input, editor);
  edit(1, 2, 'ac', 1, 'insertCompositionText');
  edit(1, 1, 'aにc', 2, 'insertCompositionText');
  assert.deepEqual(edit(1, 2, 'a日本c', 3, 'insertCompositionText'),
    [{ start: 1, end: 3, fontStyle: 'Italic' }]);
  history.endComposition(input);
  assert.deepEqual(edit(3, 3, 'abc', 2, 'historyUndo'), prior);
  assert.equal(history.ownsShortcut(input, false), false);
  assert.deepEqual(edit(2, 2, 'a日本c', 3, 'historyRedo'), [{ start: 1, end: 3, fontStyle: 'Italic' }]);
});

test('cancelled IME input preserves the format at the caret and does not add an undo step', () => {
  const { edit, editor, history, input } = typing('abc');
  Object.assign(input, { selectionStart: 1, selectionEnd: 1 });
  editor.pendingTypingStyle = { offset: 1, patch: { textDecoration: 'UNDERLINE' } };
  history.startComposition(input, editor);
  assert.deepEqual(edit(1, 1, 'aにbc', 2, 'insertCompositionText'),
    [{ start: 1, end: 2, textDecoration: 'UNDERLINE' }]);
  assert.deepEqual(edit(1, 2, 'abc', 1, 'insertCompositionText'), []);
  history.endComposition(input);
  assert.equal(history.ownsShortcut(input, false), false);
  assert.equal(editor.pendingTypingStyle.offset, 1);
});

test('successful formatting owns the next undo ahead of browser typing, rejected formatting does not', () => {
  const { edit, editor, input, history } = typing('a');
  edit(1, 1, 'ab', 2);
  Object.assign(editor, {
    documentNodeId: 'n', originalText: 'a', liveHistoryCaptured: true,
    documentTextHistoryInteractionId: 'typing', authoredTextStyleRuns: [], selectionStart: 1, selectionEnd: 2,
  });
  const state = { localTextEditor: editor };
  let saved = null, accept = false;
  const env = {
    state, nodeById: new Map([['n', { id: 'n', type: 'TEXT', text: 'ab' }]]),
    el: { sceneStageContent: { querySelector: () => input } },
    HTMLTextAreaElement: class {}, nativeTextHistory: history, textInputHistoryBoundary,
    applyTextStylePatch, hasTextStylePatch, normalizeTextStyleRuns,
    captureLocalHistoryCursor: () => saved, restoreLocalHistoryCursor: prior => { saved = prior; },
    pushLocalHistorySnapshot: (_, options) => { saved = options.restoreTextEditor; },
    syncNodeBranchRecordsFast: () => accept, persistLocalScene() {},
  };
  const command = Function(...Object.keys(env), viewerFunctionSource(viewerSource, 'commitActiveTextStyleRangePatch')
    + '\nreturn commitActiveTextStyleRangePatch;')(...Object.values(env));
  assert.equal(command({ fontWeight: 700 }), false);
  assert.equal(history.ownsShortcut(input, false), true);
  assert.equal(saved, null);
  accept = true;
  assert.equal(command({ fontWeight: 700 }), true);
  assert.equal(history.ownsShortcut(input, false), false);
  assert.deepEqual(state.localTextEditor.textStyleRuns, [{ start: 1, end: 2, fontWeight: 700 }]);
  for (const boundary of [state.localTextEditor, saved]) {
    assert.equal(boundary.originalText, 'ab');
    assert.equal(boundary.liveHistoryCaptured, false);
    assert.equal(boundary.documentTextHistoryInteractionId, '');
  }
});

function keyboardTyping(...args) {
  const { input, history, editor, edit } = typing(...args);
  input.ownerDocument = {
    activeElement: input,
    defaultView: { InputEvent: class {
      constructor(type, options) { Object.assign(this, { type }, options); }
    } },
  };
  input.setSelectionRange = (selectionStart, selectionEnd, selectionDirection) => {
    Object.assign(input, { selectionStart, selectionEnd, selectionDirection });
  };
  input.dispatchEvent = event => {
    assert.equal(event.type, 'input');
    assert.equal(event.bubbles, true);
    Object.assign(editor, history.update(input, editor, event), { text: input.value });
  };
  return { input, editor, history, edit, restore: (redo = false) => history.restore(input, editor, redo) };
}

test('keyboard undo and redo replay a styled typing burst with its selection through the input path', () => {
  const { input, history, editor, edit, restore } = keyboardTyping('ab');
  editor.pendingTypingStyle = { offset: 1, patch: { fontWeight: 700 } };
  edit(1, 1, 'aبb', 2);
  edit(2, 2, 'aبتb', 3);
  assert.equal(restore(), true);
  assert.equal(input.value, 'ab');
  assert.equal(editor.text, 'ab');
  assert.deepEqual(editor.textStyleRuns, []);
  assert.equal(input.selectionStart, 1);
  assert.equal(history.ownsShortcut(input, false), false);
  assert.equal(restore(true), true);
  assert.equal(editor.text, 'aبتb');
  assert.deepEqual(editor.textStyleRuns, [{ start: 1, end: 3, fontWeight: 700 }]);
  assert.equal(input.selectionStart, 3);
  assert.equal(restore(true), false);
});

test('keyboard undo groups adjacent backspaces separately from a cut and restores selection direction', () => {
  const prior = [{ start: 1, end: 3, fontStyle: 'Italic' }];
  const { input, editor, edit, restore } = keyboardTyping('aaaa', prior);
  input.selectionDirection = 'backward';
  edit(2, 4, 'aa', 2, 'deleteByCut');
  edit(2, 2, 'a', 1, 'deleteContentBackward');
  edit(1, 1, '', 0, 'deleteContentBackward');
  assert.equal(restore(), true);
  assert.equal(input.value, 'aa');
  assert.deepEqual(editor.textStyleRuns, [{ start: 1, end: 2, fontStyle: 'Italic' }]);
  assert.equal(restore(), true);
  assert.deepEqual(editor.textStyleRuns, prior);
  assert.deepEqual([input.selectionStart, input.selectionEnd, input.selectionDirection], [2, 4, 'backward']);
  assert.equal(restore(true), true);
  assert.equal(input.value, 'aa');
  assert.equal(restore(true), true);
  assert.equal(input.value, '');
});

test('keyboard history cannot overwrite a different focused field, a stale draft or an IME candidate', () => {
  const { input, editor, edit, history, restore } = keyboardTyping('a');
  edit(1, 1, 'ab', 2);
  input.ownerDocument.activeElement = {};
  assert.equal(restore(), false);
  input.ownerDocument.activeElement = input;
  editor.text = 'remote';
  assert.equal(restore(), false);
  editor.text = 'ab';
  history.startComposition(input, editor);
  assert.equal(restore(), false);
  history.endComposition(input);
  assert.equal(input.value, 'ab');
  assert.equal(restore(), true);
  history.reset(input);
  assert.equal(restore(true), false);
});

test('undoing a complete typing session restores the imported record and leaves no empty document undo', () => {
  class Textarea {}
  const text = 'Hi';
  const original = {
    id: 'n', type: 'TEXT', name: text, text, width: 20, height: 12, x: 0,
    textAutoResize: 'WIDTH_AND_HEIGHT', textStyledLineSegments: [{ start: 0, end: 2 }],
  };
  const editor = { documentNodeId: 'n', text, originalText: text, textStyleRuns: [], selectionStart: 2, selectionEnd: 2 };
  const input = Object.assign(new Textarea(), { value: text, selectionStart: 2, selectionEnd: 2 });
  const state = { localTextEditor: editor }, nodeById = new Map([['n', original]]);
  const sentinel = { kind: 'prior edit' };
  const localHistory = { undo: [sentinel], redo: [] };
  const history = createTextInputHistory();
  const env = {
    state, nodeById, localHistory, HTMLTextAreaElement: Textarea, documentRecordsEquivalent,
    textContentForNode: n => n.text, isTextOnPathNode: () => false,
    normalizedTextMetricLetterSpacingAdjustmentPx: () => 0, normalizedTextMetricScaleX: () => 1,
    textNodeWithEditorMetricCalibration: n => n, roundMetric: n => n, captureLocalHistoryCursor: () => ({}),
    nativeDocumentTextResizeMetrics: (n, t, mode) => ({ mode, width: t.length * 10, height: 12, lineCount: 1 }),
    textEditorPresentationInteractionOptions: () => ({ interactionId: 'typing' }),
    syncNodeBranchRecordsFast: ([{ node }]) => nodeById.set(node.id, node),
    cloneNodeRecord: structuredClone, cloneHistoryValue: structuredClone,
    pushDocumentNodeChangesHistorySnapshot: (label, changes, options) => {
      localHistory.redo.length = 0;
      localHistory.undo.push({ kind: 'document-node-changes', label, changes, ...options });
      return localHistory.undo.at(-1);
    },
  };
  const functions = ['textHorizontalAlign', 'refreshDocumentTextEditorHistorySnapshot',
    'inverseDocumentNodeChangesHistorySnapshot', 'revertedTextHistoryEntry', 'syncDocumentTextEditorInput'];
  const sync = Function(...Object.keys(env), functions.map(name => viewerFunctionSource(viewerSource, name)).join('\n')
    + '\nreturn syncDocumentTextEditorInput;')(...Object.values(env));
  function enter(inputType, value) {
    history.beforeInput(input);
    Object.assign(input, { value, selectionStart: value.length, selectionEnd: value.length });
    const change = history.update(input, state.localTextEditor, { inputType });
    if (inputType === 'historyUndo' && !history.ownsShortcut(input, false)) change.undoAtStart = true;
    assert.ok(sync(input, change));
  }
  enter('insertText', 'Hi!');
  assert.equal(localHistory.undo.length, 2);
  enter('historyUndo', 'Hi');
  assert.deepEqual(nodeById.get('n'), original);
  assert.deepEqual(localHistory.undo, [sentinel]);
  assert.equal(localHistory.redo[0].applyRecords, 'after');
  assert.equal(state.localTextEditor.liveHistoryCaptured, false);
  enter('historyRedo', 'Hi!');
  assert.equal(localHistory.redo.length, 0);
  assert.equal(localHistory.undo.length, 2);
  assert.equal(nodeById.get('n').text, 'Hi!');
  nodeById.set('n', { ...nodeById.get('n'), opacity: 0.5 });
  enter('historyUndo', 'Hi');
  assert.equal(nodeById.get('n').opacity, 0.5, 'undo cannot overwrite a concurrent change');
});

test('inline formatting and history shortcuts follow Persian keyboard codes but preserve Latin remapping', () => {
  for (const [key, code] of [['ظ', 'KeyZ'], ['غ', 'KeyY'], ['ذ', 'KeyB'], ['ه', 'KeyI'], ['ع', 'KeyU']]) {
    assert.equal(nativeTextEditorShortcutKey({ key, code, ctrlKey: true }), code.at(-1).toLowerCase());
    assert.equal(nativeTextEditorShortcutKey({ key, code, metaKey: true }), code.at(-1).toLowerCase());
    assert.equal(nativeTextEditorShortcutKey({ key, code, ctrlKey: true, altKey: true }), key);
    assert.equal(nativeTextEditorShortcutKey({ key, code }), key);
  }
  assert.equal(nativeTextEditorShortcutKey({ key: 'Y', code: 'KeyZ', ctrlKey: true }), 'y');
  assert.equal(nativeTextEditorShortcutKey({ key: 'Z', code: 'KeyY', metaKey: true, shiftKey: true }), 'z');
});

test('undo and redo of a formatted word keep the matching active editor, range and styles in both directions', () => {
  const localHistory = { undo: [], redo: [] };
  const state = {};
  const env = {
    state, localHistory, data: {}, nodes: [], cloneHistoryValue: structuredClone,
    variableDefinitionStateForStorage: () => ({}), pageViewportCameraSnapshot: () => null,
    persistedDocumentChangedNodeIds: new Set(), cancelInspectorSessionsBeforeTransition: () => true,
    restoreLocalHistorySnapshot(snapshot) {
      state.localTextEditor = snapshot.restoreTextEditor;
      return true;
    },
  };
  const sources = ['createLocalHistorySnapshot', 'undoLocalHistory', 'redoLocalHistory']
    .map(name => viewerFunctionSource(viewerSource, name));
  const { snapshot, undo, redo } = Function(...Object.keys(env), sources.join('\n')
    + '\nreturn { snapshot: createLocalHistorySnapshot, undo: undoLocalHistory, redo: redoLocalHistory };')(...Object.values(env));
  for (const owner of [{ documentNodeId: 'n' }, { objectId: 'local' }]) {
    const before = {
      ...owner, text: 'Choose your finish.', selectionStart: 7, selectionEnd: 11,
      textStyleRuns: [], selectAllOnOpen: false, pendingTypingStyle: null,
    };
    const after = { ...before, textStyleRuns: [{ start: 7, end: 11, fontStyle: 'Italic' }] };
    localHistory.undo = [snapshot('format', { historyDomain: 'inspector-text', restoreTextEditor: before })];
    state.localTextEditor = after;
    for (let i = 0; i < 2; i++) {
      assert.equal(undo(), true);
      assert.deepEqual(state.localTextEditor, before);
      assert.equal(redo(), true);
      assert.deepEqual(state.localTextEditor, after);
    }
    state.localTextEditor = { ...after, documentNodeId: 'other', objectId: null };
    assert.equal(undo(), true);
    assert.equal(localHistory.redo.at(-1).restoreTextEditor, null, 'a different active editor is not captured');
    localHistory.redo.length = 0;
  }
});

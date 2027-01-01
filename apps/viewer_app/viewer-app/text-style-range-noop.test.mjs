import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { textInputHistoryBoundary } from './text-input-history.js';

import {
  applyTextStylePatch,
  hasTextStylePatch,
  normalizeTextStyleRuns,
  textStylePatchFromNodeDiff,
  textStyleSegments,
} from './text-style-run-utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `missing source bounds: ${startMarker}`);
  return source.slice(start, end);
}

function harness({
  rangeStart = 0,
  rangeEnd = 5,
  textStyleRuns = [{ start: 0, end: 5, fontWeight: 700 }],
  acceptRangeWrite = true,
} = {}) {
  const original = {
    id: 'paragraph', type: 'TEXT', text: 'Hello world',
    fontFamily: 'Inter', fontWeight: 400,
    textStyleRuns,
  };
  const nodeById = new Map([[original.id, original]]);
  const editor = {
    documentNodeId: original.id, text: original.text,
    selectionStart: rangeStart, selectionEnd: rangeEnd,
    textStyleRuns: original.textStyleRuns,
    authoredTextStyleRuns: original.textStyleRuns,
    decodedTextStyleRuns: [],
  };
  const state = { localTextEditor: editor };
  const calls = { wholeNode: 0, range: 0, history: 0, persisted: 0 };
  class FakeTextarea {}
  const dependencies = {
    state, nodeById, textInputHistoryBoundary,
    HTMLTextAreaElement: FakeTextarea,
    selectedNode: () => nodeById.get(original.id),
    viewerSessionAllowsMutation: () => true,
    prepareInspectorSessionMutation: () => true,
    selectedInspectorSelectionModel: () => ({ isMulti: false }),
    documentNodeSelectableForMove: () => true,
    textContentForNode: (node) => node.text,
    textStylePatchFromNodeDiff,
    textStyleSegments,
    hasTextStylePatch,
    normalizeTextStyleRuns,
    applyTextStylePatch,
    el: { sceneStageContent: { querySelector: () => null } },
    captureLocalHistoryCursor: () => calls.history,
    restoreLocalHistoryCursor: (cursor) => { calls.history = cursor; },
    pushLocalHistorySnapshot: () => { calls.history += 1; },
    syncNodeBranchRecordsFast: (entries) => {
      calls.range += 1;
      if (!acceptRangeWrite) return false;
      entries.forEach(({ nodeId, node }) => nodeById.set(nodeId, node));
      return true;
    },
    updateSelectedNodeInteractive: (mutator) => {
      calls.wholeNode += 1;
      const next = mutator(nodeById.get(original.id));
      nodeById.set(next.id, next);
      return next;
    },
    textNodeWithInspectorMutationAutoSize: (_node, draft) => draft,
    rememberTextToolTypography() {},
    persistLocalScene: () => { calls.persisted += 1; },
  };
  const functions = [
    sourceBetween('function activeDocumentTextStyleRange(', 'function activeTextRangeTypographySummary('),
    sourceBetween('function commitActiveTextStyleRangePatch(', 'function toggleActiveTextStyleRange('),
    sourceBetween('function commitSelectedNodeMutation(', 'function layoutGuideEntriesForNodeWithWorldRect('),
  ].join('\n');
  const commit = Function(...Object.keys(dependencies), `${functions}\nreturn commitSelectedNodeMutation;`)(
    ...Object.values(dependencies),
  );
  return {
    chooseWeight: (fontWeight) => commit((node) => ({ ...node, fontWeight }), null, { kind: 'text' }),
    node: () => nodeById.get(original.id),
    original, editor, state, calls,
  };
}

test('choosing the current range weight is a no-op and cannot format the whole paragraph', () => {
  const h = harness();
  h.chooseWeight(700);
  assert.equal(h.calls.wholeNode, 0);
  assert.equal(h.calls.range, 0);
  assert.equal(h.calls.history, 0);
  assert.equal(h.calls.persisted, 0);
  assert.strictEqual(h.node(), h.original);
  assert.strictEqual(h.state.localTextEditor, h.editor);
});

test('a changed range weight formats only the selected span and retains its selection', () => {
  const h = harness();
  h.chooseWeight(500);
  assert.equal(h.calls.wholeNode, 0);
  assert.equal(h.calls.range, 1);
  assert.equal(h.calls.history, 1);
  assert.equal(h.node().fontWeight, 400);
  assert.deepEqual(h.node().textStyleRuns, [{ start: 0, end: 5, fontWeight: 500 }]);
  assert.deepEqual([
    h.state.localTextEditor.selectionStart,
    h.state.localTextEditor.selectionEnd,
  ], [0, 5]);
});

test('choosing the paragraph base weight removes bold only from the selected word', () => {
  const h = harness();
  h.chooseWeight(400);
  assert.deepEqual(h.calls, { wholeNode: 0, range: 1, history: 1, persisted: 1 });
  assert.equal(h.node().fontWeight, 400);
  assert.deepEqual(h.node().textStyleRuns, [{ start: 0, end: 5, fontWeight: 400 }]);
  assert.deepEqual([
    h.state.localTextEditor.selectionStart,
    h.state.localTextEditor.selectionEnd,
  ], [0, 5]);
});

test('a range beginning Regular can apply Regular to its later Bold segment', () => {
  const h = harness({
    rangeEnd: 11,
    textStyleRuns: [{ start: 6, end: 11, fontWeight: 700 }],
  });
  h.chooseWeight(400);
  assert.deepEqual(h.calls, { wholeNode: 0, range: 1, history: 1, persisted: 1 });
  assert.equal(h.node().fontWeight, 400);
  assert.deepEqual(h.node().textStyleRuns, [{ start: 0, end: 11, fontWeight: 400 }]);
});

test('a partial range changes only the overlap and retains unselected Bold characters', () => {
  const h = harness({ rangeStart: 3, rangeEnd: 8 });
  h.chooseWeight(400);
  assert.deepEqual(h.calls, { wholeNode: 0, range: 1, history: 1, persisted: 1 });
  assert.deepEqual(h.node().textStyleRuns, [
    { start: 0, end: 3, fontWeight: 700 },
    { start: 3, end: 8, fontWeight: 400 },
  ]);
  assert.deepEqual([
    h.state.localTextEditor.selectionStart,
    h.state.localTextEditor.selectionEnd,
  ], [3, 8]);
});

for (const adjacent of [
  { label: 'ends at the selection start', rangeStart: 5, rangeEnd: 11,
    textStyleRuns: [{ start: 0, end: 5, fontWeight: 700 }] },
  { label: 'starts at the selection end', rangeStart: 0, rangeEnd: 6,
    textStyleRuns: [{ start: 6, end: 11, fontWeight: 700 }] },
]) {
  test(`a Bold segment that ${adjacent.label} cannot create a range patch`, () => {
    const h = harness(adjacent);
    h.chooseWeight(400);
    assert.equal(h.calls.range, 0);
    assert.equal(h.calls.history, 0);
    assert.equal(h.node().fontWeight, 400);
    assert.deepEqual(h.node().textStyleRuns, adjacent.textStyleRuns);
  });
}

test('a collapsed caret retains the existing whole-node typography command', () => {
  const h = harness({ rangeEnd: 0 });
  h.chooseWeight(700);
  assert.equal(h.calls.wholeNode, 1);
  assert.equal(h.calls.range, 0);
  assert.equal(h.node().fontWeight, 700);
});

for (const fontWeight of [500, 400]) {
  test(`a rejected ${fontWeight} range publication cannot fall through into a whole-paragraph edit`, () => {
    const h = harness({ acceptRangeWrite: false });
    h.chooseWeight(fontWeight);
    assert.equal(h.calls.range, 1);
    assert.equal(h.calls.wholeNode, 0);
    assert.equal(h.calls.history, 0);
    assert.equal(h.calls.persisted, 0);
    assert.strictEqual(h.node(), h.original);
    assert.strictEqual(h.state.localTextEditor, h.editor);
  });
}

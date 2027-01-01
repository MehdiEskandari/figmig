import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { textWithCase } from './typography-mutation-utils.js';
import {
  applyTextStylePatch,
  normalizeTextStyleRuns,
  remapTextStyleRuns,
  textStyleAtIndex,
  textStyleEditSpan,
  textStylePatchFromNodeDiff,
  textStyleRangeValue,
  textStyleRunsFromDecodedSegments,
  textStyleSegments,
} from './text-style-run-utils.js';

test('range patches split, merge, and remove sparse character styles', () => {
  const bold = applyTextStylePatch([], 0, 3, { fontWeight: 700 }, 10);
  assert.deepEqual(bold, [{ start: 0, end: 3, fontWeight: 700 }]);
  const extended = applyTextStylePatch(bold, 3, 6, { fontWeight: 700 }, 10);
  assert.deepEqual(extended, [{ start: 0, end: 6, fontWeight: 700 }]);
  const unboldMiddle = applyTextStylePatch(extended, 2, 4, { fontWeight: null }, 10);
  assert.deepEqual(unboldMiddle, [
    { start: 0, end: 2, fontWeight: 700 },
    { start: 4, end: 6, fontWeight: 700 },
  ]);
});

test('overlapping imported runs normalize with later overrides winning', () => {
  assert.deepEqual(normalizeTextStyleRuns([
    { start: 0, end: 5, fontWeight: 500 },
    { start: 2, end: 4, fontStyle: 'Italic', fontWeight: 700 },
  ], 5), [
    { start: 0, end: 2, fontWeight: 500 },
    { start: 2, end: 4, fontWeight: 700, fontStyle: 'Italic' },
    { start: 4, end: 5, fontWeight: 500 },
  ]);
});

test('editing remaps trailing runs and makes inserted text inherit the active run', () => {
  const runs = [{ start: 0, end: 3, fontWeight: 700 }, { start: 6, end: 9, fontStyle: 'Italic' }];
  assert.deepEqual(remapTextStyleRuns('abcdefghi', 'abcXYZdefghi', runs), [
    { start: 0, end: 6, fontWeight: 700 },
    { start: 9, end: 12, fontStyle: 'Italic' },
  ]);
  assert.deepEqual(remapTextStyleRuns('abcdefghi', 'abfghi', runs), [
    { start: 0, end: 2, fontWeight: 700 },
    { start: 3, end: 6, fontStyle: 'Italic' },
  ]);
});

test('native offsets distinguish equal adjacent characters for backward, forward and range deletes', () => {
  const runs = [{ start: 1, end: 2, fontWeight: 700 }];
  for (const hint of [
    { selectionStart: 1, selectionEnd: 1, inputType: 'deleteContentBackward' },
    { selectionStart: 0, selectionEnd: 0, inputType: 'deleteContentForward' },
    { selectionStart: 0, selectionEnd: 1, inputType: 'deleteByCut' },
    { caretAfter: 0 },
  ]) {
    assert.deepEqual(remapTextStyleRuns('aa', 'a', runs, hint), [{ start: 0, end: 1, fontWeight: 700 }]);
  }
  assert.deepEqual(remapTextStyleRuns('aa', 'a', runs, { caretAfter: 1 }), []);
});

test('insertion and replacement follow the selected UTF-16 offsets and keep unaffected neighboring runs', () => {
  const runs = [{ start: 2, end: 4, fontStyle: 'Italic' }];
  assert.deepEqual(remapTextStyleRuns('🙂🙂', '🙂🙂🙂', runs, { caretAfter: 4 }), [
    { start: 4, end: 6, fontStyle: 'Italic' },
  ]);
  const selection = { selectionStart: 1, selectionEnd: 3, caretAfter: 2 };
  assert.deepEqual(textStyleEditSpan('سسسس', 'سسس', selection), { start: 1, removedEnd: 3, insertedEnd: 2 });
  assert.deepEqual(remapTextStyleRuns('سسسس', 'سسس', runs, selection), [
    { start: 2, end: 3, fontStyle: 'Italic' },
  ]);
});

test('stale selection evidence falls back to the actual text difference', () => {
  const hint = { selectionStart: 0, selectionEnd: 1, caretAfter: 1 };
  assert.deepEqual(textStyleEditSpan('hello', 'hellXo', hint), { start: 4, removedEnd: 4, insertedEnd: 5 });
  assert.deepEqual(textStyleEditSpan('hello', 'hello', hint), { start: 5, removedEnd: 5, insertedEnd: 5 });
  assert.deepEqual(remapTextStyleRuns('abc', '', [{start: 0, end: 3, fontWeight: 700}], hint), []);
});

test('formatting hundreds of disjoint runs preserves sparse boundaries, nested paint and explicit clears', () => {
  const runs = Array.from({ length: 400 }, (_, i) => ({
    start: 2 * i, end: 2 * i + 1, fontWeight: 700, fills: [{ type: 'SOLID', color: '#fab' }],
  }));
  const patched = applyTextStylePatch(runs, 0, 800, {fontWeight: null, fontStyle: 'Italic'}, 800);
  assert.equal(patched.length, 800);
  assert.equal(patched.some(run => Object.hasOwn(run, 'fontWeight')), false);
  assert.equal(patched[798].fills[0].color, '#fab');
  patched[798].fills[0].color = '#000';
  assert.equal(runs[399].fills[0].color, '#fab');
  assert.deepEqual(applyTextStylePatch(patched, 0, 800, {fills: null}, 800), [
    {start: 0, end: 800, fontStyle: 'Italic'},
  ]);
});

test('editing imported labels materializes formatted runs once and never revives cleared offsets on reopen', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const nodes = ['a', 'b'].map(id => ({
    id, text: 'abcXY123', textStyledLineSegments: [{ startCharacter: 3, endCharacter: 5, fontWeight: 700 }],
  }));
  const env = {
    selectedInspectorSelectionModel: () => ({isMulti: true, entries: nodes.map(n => ({owner: 'document', sourceId: n.id}))}),
    nodeById: new Map(nodes.map(n => [n.id, n])), textNodeEditableForInlineEdit: () => true,
    textContentMutationPatch: (_node, text) => ({text}),
    commitSelectedNodeMutation(fn) { nodes.forEach(n => Object.assign(n, fn(n))); return true; },
    normalizeTextStyleRuns, textStyleRunsFromDecodedSegments, remapTextStyleRuns,
  };
  const body = ['textContentForNode', 'sceneTextAuthoredStyleRuns', 'sceneTextEditableStyleRuns', 'commitMixedTextDraft']
    .map(name => viewerFunctionSource(source, name)).join('\n');
  const {commitMixedTextDraft, sceneTextEditableStyleRuns} = Function(...Object.keys(env),
    body + '\nreturn {commitMixedTextDraft, sceneTextEditableStyleRuns};')(...Object.values(env));
  assert.ok(commitMixedTextDraft({originalText: nodes[0].text, multiEditDocumentNodeIds: ['a', 'b']}, '0abcXY123'));
  for (const node of nodes) {
    assert.deepEqual(sceneTextEditableStyleRuns(node), [{start: 4, end: 6, fontWeight: 700}]);
    node.textStyleRuns = applyTextStylePatch(node.textStyleRuns, 4, 6, {fontWeight: null}, node.text.length);
    assert.deepEqual(sceneTextEditableStyleRuns(node), []);
  }
});

test('active and committed rich spans retain source offsets across case expansion and per-run fills', () => {
  const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const node = {
    id: 'local', kind: 'text', fontSize: 16, fontWeight: 400, text: 'aßBc', textCase: 'UPPER',
    textFeatures: { liga: false, kern: false }, textNumberStyle: 'TABULAR_LINING',
    textStyleRuns: [
      { start: 2, end: 3, textCase: 'LOWER', fills: [{ type: 'SOLID', color: '#2372de', opacity: 0.5 }] },
      { start: 3, end: 4, textCase: 'ORIGINAL', fills: [] },
    ],
  };
  const env = {
    textStyleSegments, textStyleRunsFromDecodedSegments, normalizeTextStyleRuns, textWithCase,
    textFontWeight: n => n.fontWeight, escapeHtml: String, roundMetric: x => x, sceneFontFamilyCssValue: String,
    letterSpacingCss: () => '0px', lineHeightCss: () => '20px', visibleRenderablePaints: fills => fills,
    rgbaParts: () => ({r: 35, g: 114, b: 222, a: 1}), utils: {clampUnitOpacity: (x, fallback) => x ?? fallback, clamp: x => x},
    state: { localTextEditor: {objectId: node.id, text: node.text, textStyleRuns: node.textStyleRuns} },
    localObjectForId: () => node, localTextFillColor: () => '#232323',
    localTextDefaultFills: () => [], localTextLayout: () => ({
      width: 110, height: 20, fontSize: 16, lineHeight: 20, fontWeight: 400, fontFamily: 'Inter', letterSpacing: 1.5,
    }),
    textDirectionForNode: () => 'ltr', textUnicodeBidi: () => 'plaintext', normalizeTextAutoResizeMode: () => 'NONE',
    sceneOffsetX: x => x, sceneOffsetY: y => y, roundScaleMetric: x => x,
    normalizedTextMetricLetterSpacingAdjustmentPx: () => 0,
  };
  const body = ['sceneTextRichMarkup', 'sceneTextEditableStyleRuns', 'sceneTextBaseRunStyle', 'sceneTextAuthoredStyleRuns',
    'textContentForNode', 'renderedTextContent', 'applyTextCase', 'textCaseTransform', 'textFontStyle', 'textDecorationCss',
    'textDecorationAdvancedCss', 'sceneTextStyleSegmentLetterSpacingPx', 'visibleSolidPaint', 'paintCssColorWithOpacity',
    'paintDisplayColor', 'rgbaFromParts', 'textFontFeatureSettingsCss', 'textKerningCss', 'inlineTextFontCss',
    'textFeatureSettings', 'localTextEditorMarkup'].map(name => viewerFunctionSource(source, name)).join('\n');
  const {sceneTextRichMarkup, localTextEditorMarkup} = Function(...Object.keys(env),
    body + '\nreturn {sceneTextRichMarkup, localTextEditorMarkup};')(...Object.values(env));
  const active = sceneTextRichMarkup(node, node.text);
  assert.equal(sceneTextRichMarkup(node, 'ASSBC'), active);
  assert.equal(active.replace(/<[^>]*>/g, ''), node.text);
  assert.match(active, /data-text-style-run="0:2"[^>]+text-transform:uppercase;[^>]*>aß<\/span>/);
  assert.match(active, /data-text-style-run="2:3"[^>]+text-transform:lowercase;color:rgba\(35, 114, 222, 0\.5\);[^>]*>B<\/span>/);
  assert.match(active, /data-text-style-run="3:4"[^>]+text-transform:none;color:transparent;[^>]*>c<\/span>/);
  const editor = localTextEditorMarkup({});
  assert.ok(editor.includes(active));
  assert.equal(editor.match(/font-kerning:none;/g)?.length, 2);
  assert.equal(editor.match(/'liga' 0/g)?.length, 2);
  assert.equal(editor.match(/'tnum' 1/g)?.length, 2);
  assert.equal(editor.match(/letter-spacing:1\.5px;/g)?.length, 2);
  assert.match(editor, /\naßBc<\/textarea>/);
});

test('range summaries report uniform and mixed resolved values', () => {
  const runs = [
    { start: 0, end: 3, fontWeight: 700 },
    { start: 3, end: 6, fontWeight: 500 },
  ];
  assert.deepEqual(textStyleRangeValue(runs, 0, 3, 'fontWeight', 6, 400), {
    value: 700,
    mixed: false,
    empty: false,
  });
  assert.equal(textStyleRangeValue(runs, 0, 6, 'fontWeight', 6, 400).mixed, true);
});

test('decoded styles become editor runs without carrying placement geometry', () => {
  assert.deepEqual(textStyleRunsFromDecodedSegments([
    { startCharacter: 0, endCharacter: 2, baselineX: 10, fontFamily: 'Inter', fontWeight: 500 },
    { startCharacter: 2, endCharacter: 4, baselineX: 31, fontFamily: 'Inter', fontWeight: 700 },
  ], 4), [
    { start: 0, end: 2, fontFamily: 'Inter', fontWeight: 500 },
    { start: 2, end: 4, fontFamily: 'Inter', fontWeight: 700 },
  ]);
});

test('segments cover unstyled gaps and node diffs include only run-capable fields', () => {
  assert.deepEqual(textStyleSegments('abcd', [{ start: 1, end: 3, fontWeight: 700 }]), [
    { start: 0, end: 1, text: 'a', style: {} },
    { start: 1, end: 3, text: 'bc', style: { fontWeight: 700 } },
    { start: 3, end: 4, text: 'd', style: {} },
  ]);
  assert.deepEqual(textStylePatchFromNodeDiff(
    { fontWeight: 500, width: 100 },
    { fontWeight: 700, width: 120 },
  ), { fontWeight: 700 });
  assert.equal(textStyleAtIndex([{ start: 1, end: 3, fontStyle: 'Italic' }], 2, 4).fontStyle, 'Italic');
});

test('mid-paragraph edits keep sparse style intervals ordered and merge matching neighbors', () => {
  const runs = [
    { start: 0, end: 2, fontWeight: 700 },
    { start: 3, end: 5, fontWeight: 700 },
    { start: 5, end: 7, fontStyle: 'Italic' },
  ];
  assert.deepEqual(remapTextStyleRuns('ab cdef', 'ab🙂 cdef', runs), [
    { start: 0, end: 4, fontWeight: 700 },
    { start: 5, end: 7, fontWeight: 700 },
    { start: 7, end: 9, fontStyle: 'Italic' },
  ]);
  assert.deepEqual(remapTextStyleRuns('ab cdef', 'abcdef', runs), [
    { start: 0, end: 4, fontWeight: 700 },
    { start: 4, end: 6, fontStyle: 'Italic' },
  ]);
  assert.deepEqual(remapTextStyleRuns('ab cdef', 'Xef', runs), [
    { start: 0, end: 1, fontWeight: 700 },
    { start: 1, end: 3, fontStyle: 'Italic' },
  ]);
});

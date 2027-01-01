import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  normalizedTextMetricLetterSpacingAdjustmentPx,
  normalizedTextMetricScaleX,
} from './text-editor-metric-continuity.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixture = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));

function sourceBetween(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `missing source bounds: ${startMarker}`);
  return source.slice(start, end);
}

function runtime(code, name, dependencies) {
  return Function(...Object.keys(dependencies), `${code}\nreturn ${name};`)(
    ...Object.values(dependencies),
  );
}

function editorEntryHarness(nodes) {
  let opened = null;
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const dependencies = {
    nodeById,
    currentPage: () => ({ id: nodes[0].pageId }),
    textNodeEditableForInlineEdit: () => true,
    clipRectFromNode: (node) => ({ x: node.x, y: node.y, width: node.width, height: node.height }),
    displayRectForNode: () => null,
    primeRealtimeTextNode() {},
    focusDocumentSelection() {},
    documentTextEditorLineHeight: () => 22,
    documentTextEditorMetricCalibration: () => ({ scaleX: 1, letterSpacingAdjustmentPx: 0 }),
    documentTextEditorMetricBaseline: (node) => ({ sourceText: node.text, sourceWidth: node.width, sourceLineWidth: 0 }),
    openLocalTextEditor: (options) => { opened = options; return true; },
    textContentForNode: (node) => node.text,
    textFontWeight: (node) => node.fontWeight || 400,
    letterSpacingCss: () => '0px',
    clonePaintEntries: (entries) => structuredClone(entries),
    sceneTextEditableStyleRuns: () => [],
    textStyleRunsFromDecodedSegments: () => [],
    sceneTextAuthoredStyleRuns: () => [],
    documentTextEditorBaselineY: (node) => node.textLineBaselineY || 0,
    parityTraceTextNode() {},
    pageBounds: () => ({}),
    flashToolHint() {},
    renderInspector() {},
    updateLayerSelectionDom() {},
  };
  return {
    openSingle: runtime(sourceBetween(
      'function openDocumentTextEditor(nodeId, options = {})',
      'function openMixedDocumentTextEditor(',
    ), 'openDocumentTextEditor', dependencies),
    openMixed: runtime(sourceBetween(
      'function openMixedDocumentTextEditor(',
      'function restoreMixedDocumentTextEditorCanvasFocus(',
    ), 'openMixedDocumentTextEditor', dependencies),
    opened: () => opened,
  };
}

for (const mode of ['single', 'mixed']) {
  test(`${mode} imported text entry preserves a decoded width below its font size`, () => {
    const nodes = ['76:3868', '76:3877'].map((id) => fixture.nodes.find((node) => node.id === id));
    assert.ok(nodes.every((node) => node?.width === 12 && node.fontSize === 17 && node.height === 22));
    const harness = editorEntryHarness(nodes);
    const didOpen = mode === 'single'
      ? harness.openSingle(nodes[0].id, { flash: false })
      : harness.openMixed(nodes, { flash: false });
    assert.equal(didOpen, true);
    assert.equal(harness.opened().width, 12, 'entering text mode must preserve the imported box width');
    assert.equal(harness.opened().height, 22);
    assert.equal(harness.opened().fontSize, 17);
    assert.equal(harness.opened().text, nodes[0].text);
  });
}

class FakeElement {
  constructor() {
    this.style = {};
    this.dataset = {};
    this.classList = { add() {}, remove() {} };
  }
  setAttribute() {}
}

class FakeTextarea extends FakeElement {
  closest() { return this.shell; }
}

function editorPresentationHarness({ withRichPreview = true, editedText = 'ABC' } = {}) {
  const initialNode = {
    id: 'decoded-label', type: 'TEXT', pageId: 'page', text: 'ABC',
    width: 100, height: 24, fontSize: 16, lineHeightPx: 24,
    fontFamily: 'Inter', fontStyle: 'Regular',
    textAutoResize: 'HEIGHT', textAlignHorizontal: 'CENTER',
    textLineBaselineX: 8, textLineWidth: 50,
  };
  const record = { ...initialNode, text: editedText };
  const roundMetric = (value) => Math.round(value * 100) / 100;
  const sceneTextDecodedSingleLinePlacement = runtime(sourceBetween(
    'function sceneTextDecodedSingleLinePlacement(',
    'function parityTraceTextMetrics(',
  ), 'sceneTextDecodedSingleLinePlacement', {
    roundMetric,
    renderedTextContent: (node) => node.text,
    sceneTextUsesComplexShaping: () => false,
    sceneTextInitialNode: () => initialNode,
  });
  const shell = new FakeElement();
  let richPreview = withRichPreview ? new FakeElement() : null;
  if (richPreview) richPreview.style.textIndent = '6.4px';
  shell.querySelector = () => richPreview;
  shell.insertBefore = (element) => { richPreview = element; };
  const textarea = new FakeTextarea();
  textarea.shell = shell;
  textarea.value = editedText;
  textarea.selectionStart = 0;
  textarea.selectionEnd = 1;
  textarea.style.textIndent = '6.4px';
  textarea.style.textAlign = 'left';
  const editor = {
    documentNodeId: record.id, text: editedText,
    width: 100, height: 24, lineHeightPx: 24,
    textMetricScaleX: 1.25,
    textStyleRuns: [{ start: 0, end: 1, fontWeight: 700 }],
    selectionStart: 0, selectionEnd: 1,
  };
  const state = { localTextEditor: editor };
  const sync = runtime(sourceBetween(
    'function syncActiveTextEditorPresentationDom(record)',
    'function syncDocumentTextEditorInput(',
  ), 'syncActiveTextEditorPresentationDom', {
    refreshRichTextSelection: () => {},
    state,
    activeTextEditorOwnsPresentationRecord: (node) => node.id === editor.documentNodeId,
    el: { sceneStageContent: { querySelector: () => textarea } },
    HTMLTextAreaElement: FakeTextarea,
    HTMLElement: FakeElement,
    normalizedTextMetricLetterSpacingAdjustmentPx,
    normalizedTextMetricScaleX,
    roundMetric,
    roundScaleMetric: (value) => value,
    documentDomTextOverlayAutoBaselineShift: () => 0,
    letterSpacingCss: () => '0px',
    currentPage: () => null,
    isTextOnPathNode: () => false,
    documentDomTextOverlayVerticalAlign: () => 'flex-start',
    documentTextEditorColor: () => '#111',
    textCaseTransform: () => 'none',
    textFontFeatureSettingsCss: () => 'normal',
    textKerningCss: () => 'normal',
    sceneTextRichMarkup: (node) => `<b>${node.text[0]}</b>${node.text.slice(1)}`,
    sceneTextDecodedSingleLinePlacement,
    sceneDocumentNodeLocalWidth: (node) => node.width,
    sceneDocumentWrappedTextLines: (node) => node.text.split('\n'),
    textHorizontalAlign: (node) => node.textAlignHorizontal.toLowerCase(),
    textDirectionForNode: () => 'ltr',
    document: { createElement: () => new FakeElement() },
    window: { getComputedStyle: (element) => element.style },
  });
  return { sync, record, state, editor, textarea, richPreview: () => richPreview };
}

for (const withRichPreview of [true, false]) {
  test(`same-text range formatting preserves the decoded origin with ${withRichPreview ? 'existing' : 'new'} rich preview`, () => {
    const harness = editorPresentationHarness({ withRichPreview });
    assert.equal(harness.sync(harness.record), true);
    assert.equal(harness.richPreview().style.textIndent, '6.4px', 'visible text and the scaled caret must share the decoded origin');
    assert.equal(harness.textarea.style.textIndent, '6.4px');
    assert.equal(harness.richPreview().style.textAlign, 'left');
    assert.strictEqual(harness.state.localTextEditor, harness.editor);
    assert.equal(harness.textarea.value, 'ABC');
    assert.deepEqual([harness.textarea.selectionStart, harness.textarea.selectionEnd], [0, 1]);
  });
}

test('an actual content edit clears stale decoded indentation for both text and caret', () => {
  const harness = editorPresentationHarness({ editedText: 'AXBC' });
  assert.equal(harness.sync(harness.record), true);
  assert.equal(harness.textarea.style.textIndent, '0px');
  assert.equal(harness.richPreview().style.textIndent, '0px');
  assert.equal(harness.textarea.style.textAlign, 'center');
  assert.equal(harness.richPreview().style.textAlign, 'center');
  assert.equal(harness.textarea.value, 'AXBC');
  assert.deepEqual([harness.textarea.selectionStart, harness.textarea.selectionEnd], [0, 1]);
});

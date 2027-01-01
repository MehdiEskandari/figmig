import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { textInputHistoryBoundary } from './text-input-history.js';
import { RTL_TEXT_RE } from './scene-document-constants.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import {
  applyTextStylePatch, hasTextStylePatch, normalizeTextStyleRuns, remapTextStyleRuns, textStyleSegments,
} from './text-style-run-utils.js';
import {
  NATIVE_TEXT_TOOL_DEFAULTS,
  captureNativeTextToolTypography,
  nativeTextAutoSizeMetrics,
  nativeTextCalibratedAutoWidth,
  nativeTextCreationSpecFromGesture,
  nativeTextLineHeightPx,
  nativeTextResizeMetrics,
  nativeTextMetricMutationPlan,
  nativeTextInspectorMutationResult,
  nativeTextPointerTarget,
  nativeTextWrappedLines,
  normalizeTextAutoResizeMode,
  nativeTextToolTypographyPatch,
} from './native-text-tool-utils.js';

test('native Text defaults match the observed Figma click-insertion typography', () => {
  assert.equal(NATIVE_TEXT_TOOL_DEFAULTS.fontFamily, 'Inter');
  assert.equal(NATIVE_TEXT_TOOL_DEFAULTS.fontSize, 12);
  assert.equal(NATIVE_TEXT_TOOL_DEFAULTS.lineHeightUnit, 'AUTO');
  assert.equal(NATIVE_TEXT_TOOL_DEFAULTS.lineHeightPx, 15);
  assert.equal(NATIVE_TEXT_TOOL_DEFAULTS.textAlignHorizontal, 'CENTER');
  assert.equal(NATIVE_TEXT_TOOL_DEFAULTS.textDecorationSkipInk, true);
  assert.equal(NATIVE_TEXT_TOOL_DEFAULTS.letterSpacing, 0);
  assert.equal(NATIVE_TEXT_TOOL_DEFAULTS.letterSpacingUnit, 'PERCENT');
  assert.equal(nativeTextLineHeightPx(), 15);
  assert.equal(nativeTextToolTypographyPatch({}).lineHeightUnit, 'AUTO');
  assert.equal(nativeTextToolTypographyPatch({}).letterSpacingUnit, 'PERCENT');
  assert.equal(nativeTextToolTypographyPatch({}).textDecorationSkipInk, true);
});

test('auto-size follows measured text width and line-height without a fixed editor box', () => {
  const metrics = nativeTextAutoSizeMetrics({
    text: 'Parity text',
    fontSize: 32,
    lineHeightPx: 48,
    measureLine: (line) => (line === 'Parity text' ? 157 : 1),
  });
  assert.deepEqual(metrics, {
    width: 157,
    height: 48,
    lineHeightPx: 48,
    lineCount: 1,
  });

  const multiline = nativeTextAutoSizeMetrics({
    text: 'One\nTwo',
    fontSize: 32,
    lineHeightPx: 48,
    measureLine: (line) => line.length * 10,
  });
  assert.equal(multiline.width, 30);
  assert.equal(multiline.height, 96);
});

test('decoded text metrics calibrate edited auto width and restore the exact source width', () => {
  const baseline = {
    sourceText: 'Add',
    sourceWidth: 40,
    sourceLineWidth: 39.88,
    sourceMeasuredWidth: 39.69,
  };
  assert.equal(nativeTextCalibratedAutoWidth({
    ...baseline,
    text: 'Add test',
    measuredWidth: 81.99,
  }), 84);
  assert.equal(nativeTextCalibratedAutoWidth({
    ...baseline,
    text: 'Add',
    measuredWidth: 39.69,
  }), 40);
});

test('decoded String mode changes reuse Figma line-box rounding without an edit guard', () => {
  assert.equal(nativeTextCalibratedAutoWidth({
    text: 'Choose Your Bowl',
    measuredWidth: 248.17,
    sourceText: 'Escolha sua Tigela',
    sourceWidth: 255,
    sourceLineWidth: 254.82,
    sourceMeasuredWidth: 254.82,
    decodedModeChange: true,
  }), 249);
});

test('new auto-width Text rounds its native line box without an imported shaping guard', () => {
  assert.equal(nativeTextCalibratedAutoWidth({
    text: 'Tool text',
    measuredWidth: 48.73,
    nativeCreated: true,
  }), 49);
  assert.equal(nativeTextCalibratedAutoWidth({
    text: 'M',
    measuredWidth: 22.2,
    sourceText: 'Tool text',
    sourceWidth: 49,
    sourceMeasuredWidth: 48.73,
    nativeCreated: true,
  }), 22);
  assert.equal(nativeTextCalibratedAutoWidth({
    text: 'Tool text',
    measuredWidth: 48.73,
  }), 48.73);
});

test('inspector text mutation keeps its imported baseline until typography metrics change', () => {
  const source = {
    text: 'Add',
    width: 40,
    textLineWidth: 39.88,
    fontFamily: 'Inter',
    fontStyle: 'Bold',
    fontSize: 20,
    letterSpacing: 0,
    letterSpacingUnit: 'PERCENT',
    textAutoResize: 'WIDTH_AND_HEIGHT',
  };
  const firstPlan = nativeTextMetricMutationPlan(source, { ...source, text: 'Add test' });
  assert.deepEqual(firstPlan, {
    metricBaseline: {
      sourceText: 'Add',
      sourceWidth: 40,
      sourceLineWidth: 39.88,
    },
    resetBaseline: false,
  });
  const edited = {
    ...source,
    text: 'Add test',
    width: nativeTextCalibratedAutoWidth({
      ...firstPlan.metricBaseline,
      text: 'Add test',
      measuredWidth: 81.99,
      sourceMeasuredWidth: 39.69,
    }),
    textMetricBaseline: firstPlan.metricBaseline,
  };
  assert.equal(edited.width, 84);
  const restorePlan = nativeTextMetricMutationPlan(edited, { ...edited, text: 'Add' });
  assert.deepEqual(restorePlan, firstPlan);
  assert.equal(nativeTextCalibratedAutoWidth({
    ...restorePlan.metricBaseline,
    text: 'Add',
    measuredWidth: 39.69,
    sourceMeasuredWidth: 39.69,
  }), 40);
  assert.equal(nativeTextMetricMutationPlan(edited, {
    ...edited,
    fontSize: 24,
  }).resetBaseline, true);
});

test('inspector metric changes forward Figma shaping-guard ownership to auto-size', () => {
  const source = {
    type: 'TEXT',
    text: 'Add Calendar Event',
    width: 158,
    fontFamily: 'Inter',
    fontStyle: 'Semi Bold',
    fontSize: 12,
    letterSpacing: 10,
    letterSpacingUnit: 'PERCENT',
    textAutoResize: 'WIDTH_AND_HEIGHT',
  };
  let resizeOptions = null;
  nativeTextInspectorMutationResult(source, {
    ...source,
    letterSpacing: 11,
  }, {
    resizeNode: (node, options) => {
      resizeOptions = options;
      return node;
    },
  });

  assert.deepEqual(resizeOptions, {
    metricBaseline: null,
    applyFigmaGuardWithoutBaseline: true,
  });
});

test('text style link metadata does not invalidate imported text metrics', () => {
  const source = {
    text: 'Add Calendar Event',
    width: 158,
    textLineWidth: 157.7,
    fontFamily: 'Inter',
    fontStyle: 'Semi Bold',
    fontWeight: 600,
    fontSize: 12,
    letterSpacing: 10,
    letterSpacingUnit: 'PERCENT',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textStyleRef: { nodeId: '164:1397' },
    textStyleName: 'Label/Label 1/Caps',
    styleName: 'Label/Label 1/Caps',
  };
  const detached = { ...source };
  delete detached.textStyleRef;
  delete detached.textStyleName;
  delete detached.styleName;

  assert.deepEqual(nativeTextMetricMutationPlan(source, detached), {
    metricBaseline: {
      sourceText: 'Add Calendar Event',
      sourceWidth: 158,
      sourceLineWidth: 157.7,
    },
    resetBaseline: false,
  });
});

test('executable inspector owner preserves 40 -> 84 -> 40 when the live baseline is dropped between commits', () => {
  const measuredWidths = new Map([
    ['Add', 39.69],
    ['Add test', 81.99],
  ]);
  const resizeNode = (node, { metricBaseline }) => ({
    ...node,
    width: nativeTextCalibratedAutoWidth({
      text: node.text,
      measuredWidth: measuredWidths.get(node.text),
      sourceText: metricBaseline?.sourceText,
      sourceWidth: metricBaseline?.sourceWidth,
      sourceLineWidth: metricBaseline?.sourceLineWidth,
      sourceMeasuredWidth: measuredWidths.get(metricBaseline?.sourceText),
    }),
  });
  const source = {
    type: 'TEXT',
    text: 'Add',
    width: 40,
    textLineWidth: 39.88,
    fontFamily: 'Inter',
    fontStyle: 'Bold',
    fontSize: 20,
    textAutoResize: 'WIDTH_AND_HEIGHT',
  };
  const edited = nativeTextInspectorMutationResult(source, {
    ...source,
    text: 'Add test',
  }, { resizeNode });
  assert.equal(edited.width, 84);
  assert.deepEqual(edited.textMetricBaseline, {
    sourceText: 'Add',
    sourceWidth: 40,
    sourceLineWidth: 39.88,
  });
  const editedWithoutLiveBaseline = { ...edited };
  delete editedWithoutLiveBaseline.textMetricBaseline;
  const restored = nativeTextInspectorMutationResult(editedWithoutLiveBaseline, {
    ...editedWithoutLiveBaseline,
    text: 'Add',
  }, {
    resizeNode,
    fallbackSourceNode: source,
  });
  assert.equal(restored.width, 40);
  assert.deepEqual(restored.textMetricBaseline, edited.textMetricBaseline);
});

test('Text resize modes preserve Figma width and height ownership', () => {
  const options = {
    text: 'One two three four five six',
    width: 80,
    height: 60,
    fontSize: 16,
    lineHeightPx: 20,
    measureLine: (line) => line.length * 8,
  };
  const auto = nativeTextResizeMetrics({ ...options, mode: 'WIDTH_AND_HEIGHT' });
  assert.equal(auto.width, 216);
  assert.equal(auto.height, 20);

  const autoHeight = nativeTextResizeMetrics({ ...options, mode: 'HEIGHT' });
  assert.equal(autoHeight.width, 80);
  assert.equal(autoHeight.height, 60);
  assert.equal(autoHeight.lineCount, 3);

  const fixed = nativeTextResizeMetrics({ ...options, mode: 'NONE' });
  assert.equal(fixed.width, 80);
  assert.equal(fixed.height, 60);
  assert.equal(fixed.lineCount, 3);
  assert.equal(normalizeTextAutoResizeMode('height'), 'HEIGHT');
  assert.equal(normalizeTextAutoResizeMode('AUTO_HEIGHT'), 'HEIGHT');
  assert.equal(normalizeTextAutoResizeMode('invalid'), 'WIDTH_AND_HEIGHT');
});

test('Auto-height wraps a first unbroken token instead of overflowing its owner width', () => {
  const metrics = nativeTextResizeMetrics({
    text: 'ABCDEFGHIJKLMNO',
    mode: 'AUTO_HEIGHT',
    width: 80,
    height: 20,
    fontSize: 16,
    lineHeightPx: 20,
    measureLine: (line) => line.length * 8,
  });

  assert.equal(metrics.mode, 'HEIGHT');
  assert.equal(metrics.width, 80);
  assert.equal(metrics.lineCount, 2);
  assert.equal(metrics.height, 40);
});

test('Text gesture classifies click as Auto width and drag as Fixed size', () => {
  const click = nativeTextCreationSpecFromGesture({
    startX: 10,
    startY: 20,
    endX: 11,
    endY: 21,
    startClientX: 100,
    startClientY: 100,
    endClientX: 101,
    endClientY: 101,
    dragThreshold: 4,
  });
  assert.deepEqual(click, {
    dragCreated: false,
    worldX: 10,
    worldY: 20,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    initialText: '',
    selectAllOnOpen: false,
  });

  const drag = nativeTextCreationSpecFromGesture({
    startX: 310,
    startY: 180,
    endX: 10,
    endY: 100,
    startClientX: 700,
    startClientY: 520,
    endClientX: 1000,
    endClientY: 600,
    dragThreshold: 4,
  });
  assert.deepEqual(drag, {
    dragCreated: true,
    worldX: 10,
    worldY: 100,
    width: 300,
    height: 80,
    textAutoResize: 'NONE',
    initialText: '',
    selectAllOnOpen: false,
  });

  const horizontalOnly = nativeTextCreationSpecFromGesture({
    startX: 10,
    startY: 100,
    endX: 310,
    endY: 100,
    startClientX: 700,
    startClientY: 520,
    endClientX: 1000,
    endClientY: 520,
    dragThreshold: 4,
  });
  assert.deepEqual(horizontalOnly, {
    dragCreated: false,
    worldX: 10,
    worldY: 100,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    initialText: '',
    selectAllOnOpen: false,
  });
});

test('Text pointer ownership prefers local Text over imported Text under the same point', () => {
  const localText = { id: 'local:text', kind: 'text' };
  const documentText = { id: 'doc:text', type: 'TEXT' };

  assert.deepEqual(nativeTextPointerTarget({
    domLocalObject: localText,
    hitLocalObject: { id: 'local:shape', kind: 'rectangle' },
    documentTextNode: documentText,
  }), {
    kind: 'local',
    id: localText.id,
    object: localText,
  });
  assert.deepEqual(nativeTextPointerTarget({
    hitLocalObject: localText,
    documentTextNode: documentText,
  }), {
    kind: 'local',
    id: localText.id,
    object: localText,
  });
  assert.deepEqual(nativeTextPointerTarget({ documentTextNode: documentText }), {
    kind: 'document',
    id: documentText.id,
    node: documentText,
  });
  assert.deepEqual(nativeTextPointerTarget({
    domLocalObject: { id: 'local:shape', kind: 'rectangle' },
    hitLocalObject: localText,
    documentTextNode: documentText,
  }), { kind: 'create' });
});

test('text tool typography memory preserves linked styles without sharing mutable records', () => {
  const source = {
    fontFamily: 'Inter',
    fontSize: 32,
    fontWeight: 500,
    fontStyle: 'Medium',
    lineHeightUnit: 'PERCENT',
    lineHeightPercent: 150,
    textAlignVertical: 'CENTER',
    textDecoration: 'UNDERLINE',
    textDecorationStyle: 'WAVY',
    textDecorationThickness: 1.5,
    textDecorationOffset: 2,
    textDecorationSkipInk: false,
    textDecorationColor: '#ff0055',
    textStyleRef: { nodeId: '161:1389' },
    textStyleName: 'Headers/H2 - Medium',
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }],
  };
  const snapshot = captureNativeTextToolTypography(source);
  const patch = nativeTextToolTypographyPatch(snapshot, {
    resolveStyleRef: (ref) => ref?.nodeId === '161:1389',
  });

  assert.equal(patch.fontWeight, 500);
  assert.equal(patch.lineHeightPx, 48);
  assert.equal(patch.textAlignVertical, 'CENTER');
  assert.equal(patch.textDecorationStyle, 'WAVY');
  assert.equal(patch.textDecorationThickness, 1.5);
  assert.equal(patch.textDecorationOffset, 2);
  assert.equal(patch.textDecorationSkipInk, false);
  assert.equal(patch.textDecorationColor, '#ff0055');
  assert.deepEqual(patch.textStyleRef, { nodeId: '161:1389' });
  assert.equal(patch.textStyleName, 'Headers/H2 - Medium');
  patch.textStyleRef.nodeId = 'changed';
  patch.fills[0].color.r = 0;
  assert.equal(source.textStyleRef.nodeId, '161:1389');
  assert.equal(source.fills[0].color.r, 1);
});

test('text tool typography memory detaches unresolved style refs and keeps resolved appearance', () => {
  const patch = nativeTextToolTypographyPatch({
    fontFamily: 'Inter',
    fontSize: 24,
    fontWeight: 600,
    fontStyle: 'Semi Bold',
    lineHeightUnit: 'PIXELS',
    lineHeight: 30,
    textStyleRef: { nodeId: 'missing-style' },
    textStyleName: 'Missing style',
  }, {
    resolveStyleRef: () => null,
    fallbackFills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }],
  });

  assert.equal(patch.fontSize, 24);
  assert.equal(patch.fontWeight, 600);
  assert.equal(patch.lineHeightUnit, 'PIXELS');
  assert.equal(patch.lineHeight, 30);
  assert.equal(patch.textStyleRef, null);
  assert.equal(patch.textStyleName, '');
  assert.equal(patch.fills.length, 1);
});

test('remembered linked typography resolves the current style definition at creation time', () => {
  const snapshot = captureNativeTextToolTypography({
    fontFamily: 'Inter',
    fontSize: 16,
    fontWeight: 400,
    fontStyle: 'Regular',
    lineHeight: 24,
    lineHeightPx: 24,
    lineHeightUnit: 'PIXELS',
    textAutoResize: 'NONE',
    textDecoration: 'UNDERLINE',
    textStyleRef: { nodeId: 'style:1' },
    textStyleName: 'Old name',
    fills: [{ type: 'SOLID', color: '#111111' }],
  });
  const liveStyle = {
    id: 'style:1',
    name: 'Heading / Current',
    fontFamily: 'Roboto',
    fontSize: 28,
    fontWeight: 700,
    fontStyle: 'Bold',
    lineHeight: 35,
    lineHeightPx: 35,
    lineHeightUnit: 'PIXELS',
    letterSpacing: 2,
    letterSpacingUnit: 'PIXELS',
    fills: [{ type: 'SOLID', color: '#FF0000' }],
  };

  const patch = nativeTextToolTypographyPatch(snapshot, {
    resolveStyleRef: () => liveStyle,
  });

  assert.equal(patch.fontFamily, 'Roboto');
  assert.equal(patch.fontSize, 28);
  assert.equal(patch.fontWeight, 700);
  assert.equal(patch.lineHeightPx, 35);
  assert.equal(patch.textStyleName, 'Heading / Current');
  assert.deepEqual(patch.textStyleRef, { nodeId: 'style:1' });
  assert.equal(patch.fills[0].color, '#FF0000');
  assert.equal(patch.textAutoResize, 'NONE');
  assert.equal(patch.textDecoration, 'UNDERLINE');
  liveStyle.fills[0].color = '#00FF00';
  assert.equal(patch.fills[0].color, '#FF0000');
});

test('viewer routes Text gesture completion through native insertion, selection, and mode-aware live sync', async () => {
  const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const createBody = source.match(/function createDocumentTextNodeAt\(event\) \{[\s\S]*?\n    \}\n\n    function addTextAnnotationAt/)?.[0] || '';
  const liveBody = viewerFunctionSource(source, 'syncDocumentTextEditorInput');
  const pointerBody = source.match(/el\.sceneStage\.addEventListener\('pointerdown',[\s\S]*?if \(beginGradientHandleDrag/)?.[0] || '';

  assert.match(createBody, /insertNativeDocumentNode\(nextNode, \{ historyLabel: 'create text' \}\)/);
  assert.match(createBody, /focusDocumentSelection\(nextId,/);
  assert.match(createBody, /persistLocalScene\(\)/);
  assert.match(createBody, /renderSidebarPanel\(\)/);
  assert.match(createBody, /createdByTextTool: true/);
  assert.match(liveBody, /nativeDocumentTextResizeMetrics\(node, text, node\.textAutoResize, \{\s*metricBaseline: editor\.textMetricBaseline/);
  assert.doesNotMatch(liveBody, /pushLocalHistorySnapshot\('edit text'/);
  assert.match(liveBody, /pushDocumentNodeChangesHistorySnapshot\('edit text'/);
  assert.match(liveBody, /refreshDocumentTextEditorHistorySnapshot\(/);
  assert.match(liveBody, /history:\s*false/);
  assert.match(liveBody, /persist:\s*false/);
  assert.match(liveBody, /if \(!didSync\)[\s\S]*restoreLocalHistoryCursor\(historyCursor\)/);
  assert.match(liveBody, /syncNodeBranchRecordsFast\(\[\{/);
  assert.match(liveBody, /source:\s*'canvas-text-editor'/);
  assert.match(liveBody, /kind:\s*'text'/);
  assert.match(liveBody, /textEditorPresentationInteractionOptions\(\s*provisionalNextEditor/);
  assert.doesNotMatch(liveBody, /syncNodeRecord\(|clearDerivedNodeCaches\(|renderInspector\(\)/);
  assert.doesNotMatch(liveBody, /renderCanvas\(/);
  assert.match(pointerBody, /state\.activeTool === 'text'/);
  assert.match(pointerBody, /startDraft\(event\)/);
  assert.match(source, /function finishDocumentTextDraft[\s\S]*nativeTextCreationSpecFromGesture/);
});

test('inline sizes treat Unicode paragraph breaks, combining marks, emoji and trailing spaces like the visible line', () => {
  const size = text => nativeTextResizeMetrics({
    text, mode: 'HEIGHT', width: 20, fontSize: 12, lineHeightPx: 15,
    measureLine: line => line.length * 10,
  });
  assert.equal(size('a\u2028b\u2029c\rd\r\ne').height, 75);
  assert.equal(size('ab ').height, 15);
  assert.equal(size('ab cd').height, 30);
  assert.equal(size('👩‍💻x').height, 30, 'never wrap inside a joined emoji');
  assert.equal(nativeTextAutoSizeMetrics({
    text: 'ا\u0650ب', letterSpacingPx: 3, measureLine: () => 20,
  }).width, 23, 'a combining mark does not create an extra tracking gap');
});

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
function viewerFunctions(context, ...names) {
  const declarations = names.map(name => viewerFunctionSource(viewerSource, name)).join('\n');
  return Function(...Object.keys(context), declarations + '\nreturn {' + names.join(',') + '};')(...Object.values(context));
}

test('adding a hard break and a shorter line preserves an imported label’s exact width', () => {
  const sourceText = 'Choose your finish.';
  const baseline = { sourceText, sourceWidth: 109, sourceMeasuredWidth: 108.6, measuredWidth: 108.6 };
  for (const text of [sourceText + '\n', sourceText + '\nOK', 'OK\n' + sourceText]) {
    assert.equal(nativeTextCalibratedAutoWidth({ ...baseline, text }), 109);
  }
  assert.ok(nativeTextCalibratedAutoWidth({ ...baseline, text: sourceText + '\nA much longer line', measuredWidth: 130 }) > 109);
});

function styledAutoWidthTools() {
  const ctx = {
    font: '',
    measureText(text) {
      const [, weight, size] = this.font.match(/normal (\d+) ([\d.]+)px/);
      return { width: text.length * Number(size) * (Number(weight) === 700 ? 28 : 26) / 48 };
    },
  };
  return viewerFunctions({
    sceneDocumentTextMeasureContext: ctx, refreshSceneDocumentFonts() {}, sceneTextMetricCalibrationCurrent: () => false,
    sceneFontFamilyCssValue: String, textFontWeight: node => node.fontWeight ?? 400,
    sceneTextMetricScaleX: () => 1, sceneTextMetricLetterSpacingAdjustmentPx: () => 0,
    normalizedTextMetricScaleX: n => n || 1, normalizedTextMetricLetterSpacingAdjustmentPx: n => n || 0,
    letterSpacingCss: () => '0px', roundMetric: n => n, splitSceneTextGraphemes: Array.from,
    applyTextCase: (s, t) => t === 'UPPER' ? s.toUpperCase() : s,
    textStyleSegments, normalizeTextAutoResizeMode, nativeTextResizeMetrics, nativeTextCalibratedAutoWidth,
    nativeTextLineHeightPx, nativeTextAutoSizeMetrics, NATIVE_TEXT_TOOL_DEFAULTS,
  }, 'lineHeightCss', 'textFontStyle', 'sceneTextBaseRunStyle', 'sceneTextStyleSegmentFontDeclaration',
  'sceneTextFontDeclaration', 'sceneTextStyleSegmentLetterSpacingPx', 'textRunHasMetrics', 'styledTextAutoSize',
  'nativeDocumentTextResizeMetrics', 'textHorizontalAlign', 'textEditorInsertionAnchorX', 'autoWidthTextStyleBox');
}

const mixedTextLabel = {
  id: 'a', text: 'aaa', type: 'TEXT', fontFamily: 'Inter', fontStyle: 'Regular', fontWeight: 400, fontSize: 48,
  lineHeightUnit: 'AUTO', lineHeightPx: 60, textAutoResize: 'WIDTH_AND_HEIGHT', x: 10, width: 105, height: 60,
  textStyleRuns: [{ start: 1, end: 2, fontWeight: 700 }],
};

test('auto-width measures remapped runs after deleting the first or middle of three identical characters', () => {
  const { nativeDocumentTextResizeMetrics: measure } = styledAutoWidthTools();
  const node = mixedTextLabel;
  for (const [selectionStart, width] of [[0, 54], [1, 52]]) {
    const textStyleRuns = remapTextStyleRuns(node.text, 'aa', node.textStyleRuns, { selectionStart, selectionEnd: selectionStart + 1 });
    const metrics = measure(node, 'aa', node.textAutoResize, {
      textStyleRuns, metricBaseline: { sourceText: node.text, sourceWidth: node.width },
    });
    assert.equal(metrics.width, width);
  }
  const textStyleRuns = [{ start: 1, end: 2, fontSize: 96, fontWeight: 700, letterSpacing: 2, letterSpacingUnit: 'PIXELS' }];
  const metrics = measure(node, 'aaa\na', node.textAutoResize, { textStyleRuns });
  assert.equal(metrics.width, 110);
  assert.equal(metrics.height, 180);
  assert.equal(measure(node, 'aaa\na', 'NONE', { textStyleRuns }).width, node.width);
});

test('range formatting changes the auto-width box around the insertion anchor and keeps unrelated updates intact', () => {
  const tools = styledAutoWidthTools();
  for (const [textAlignHorizontal, x] of [['LEFT', 10], ['CENTER', 9], ['RIGHT', 8]]) {
    const node = { ...mixedTextLabel, textAlignHorizontal, width: 78, textStyleRuns: [], name: 'Updated name' };
    const state = { localTextEditor: {
      documentNodeId: node.id, originalText: 'aa', text: 'aaa', selectionStart: 1, selectionEnd: 2,
      authoredTextStyleRuns: [], textStyleRuns: [], insertionAnchorX: textAlignHorizontal === 'LEFT' ? 10 : null,
    } };
    let updated;
    const { commitActiveTextStyleRangePatch } = viewerFunctions({
      ...tools, state, nodeById: new Map([[node.id, node]]), HTMLTextAreaElement: class {}, el: {}, textInputHistoryBoundary,
      applyTextStylePatch, hasTextStylePatch, normalizeTextStyleRuns,
      captureLocalHistoryCursor() {}, pushLocalHistorySnapshot() {}, persistLocalScene() {},
      syncNodeBranchRecordsFast(changes) { updated = changes[0].node; return true; },
    }, 'commitActiveTextStyleRangePatch');
    assert.equal(commitActiveTextStyleRangePatch({ fontWeight: 700 }), true);
    assert.equal(updated.name, node.name);
    assert.equal(updated.text, 'aaa');
    assert.equal(updated.width, 80);
    assert.equal(updated.x, x);
    assert.equal(state.localTextEditor.width, 80);
  }
});

const directionTools = viewerFunctions({
  RTL_TEXT_RE, renderedTextContent: node => node.text,
}, 'textDirectionForContent', 'explicitTextDirection', 'textDirectionForNode', 'textUnicodeBidi');

test('new labels follow the first strong letter unless the text tool remembered an explicit direction', () => {
  const { textDirectionForNode, textUnicodeBidi } = directionTools;
  const fresh = nativeTextToolTypographyPatch();
  assert.equal(textDirectionForNode({ ...fresh, text: '۱۲۰ + سلام!' }), 'rtl');
  assert.equal(textDirectionForNode({ ...fresh, text: '۱۲۰ + Apple' }), 'ltr');
  assert.equal(textUnicodeBidi(fresh), 'plaintext');
  for (const [source, text, expected] of [
    [{ paragraphDirection: 'LTR' }, 'سلام', 'ltr'],
    [{ textDirection: 'RTL' }, 'Hello', 'rtl'],
  ]) {
    const remembered = nativeTextToolTypographyPatch(captureNativeTextToolTypography(source));
    assert.equal(textDirectionForNode({ ...remembered, text }), expected);
    assert.equal(textUnicodeBidi(remembered), 'isolate');
  }
});

test('text tool, inline editor and rendered labels agree on Auto and explicit line advances', () => {
  const { lineHeightCss, documentTextEditorLineHeight, nativeDocumentTextResizeMetrics } = viewerFunctions({
    sceneTextMetricCalibrationCurrent: () => false, documentTextEditorDecodedLines: () => [],
    decodedTextLineHeight: (_, fallback) => fallback, roundMetric: n => n,
    sceneFontFamilyCssValue: n => n, textFontWeight: () => 400, textFontStyle: () => 'normal',
    sceneTextMetricScaleX: () => 1, sceneTextMetricLetterSpacingAdjustmentPx: () => 0,
    letterSpacingCss: () => '0px', sceneDocumentTextMeasureContext: null, applyTextCase: text => text,
    nativeTextResizeMetrics, normalizeTextAutoResizeMode, nativeTextCalibratedAutoWidth,
    nativeTextLineHeightPx, NATIVE_TEXT_TOOL_DEFAULTS,
  }, 'lineHeightCss', 'documentTextEditorLineHeight', 'nativeDocumentTextResizeMetrics');
  for (const [style, expected] of [
    [{}, 15],
    [{ fontSize: 12, lineHeight: 10, lineHeightUnit: 'PIXELS' }, 10],
    [{ fontSize: 24, lineHeight: 120, lineHeightUnit: 'PIXELS' }, 120],
    [{ fontSize: 64, lineHeight: 48, lineHeightUnit: 'PIXELS' }, 48],
    [{ fontSize: 64, lineHeight: 75, lineHeightUnit: 'PERCENT' }, 48],
  ]) {
    const node = { ...nativeTextToolTypographyPatch(style), type: 'TEXT', width: 400 };
    assert.equal(lineHeightCss(node), expected + 'px');
    assert.equal(documentTextEditorLineHeight(node), expected);
    for (const mode of ['WIDTH_AND_HEIGHT', 'HEIGHT']) {
      const { lineHeightPx, height } = nativeDocumentTextResizeMetrics(node, 'Hi\nHi', mode);
      assert.equal(lineHeightPx, expected);
      assert.equal(height, 2 * expected);
    }
  }
  assert.equal(lineHeightCss({ fontSize: 12, lineHeightUnit: 'AUTO', lineHeightPx: 15, lineHeight: 150 }), '15px');
  assert.equal(lineHeightCss({ fontSize: 12, lineHeightUnit: 'PIXELS', lineHeightPx: 10 }), '10px');
  assert.equal(lineHeightCss({ fontSize: 12, lineHeightUnit: 'RAW', lineHeight: 1.5 }), '18px');
});

test('unbroken text and hyphenated words wrap identically in canvas and sizing without splitting graphemes', () => {
  const measureLine = line => line.length * 10;
  const { sceneDocumentWrappedTextLines } = viewerFunctions({
    renderedTextContent: node => node.text, sceneTextDecodedLineEntries: () => [],
    sceneDocumentTextMeasureContext: { measureText: line => ({ width: measureLine(line) }) },
    refreshSceneDocumentFonts: () => {}, sceneFontFamilyCssValue: () => 'Inter',
    sceneTextEffectiveLetterSpacingPx: () => 0, sceneTextMetricScaleX: () => 1,
    textFontWeight: () => 400, textFontStyle: () => 'normal', textTruncationEnabled: () => false,
    nativeTextWrappedLines,
  }, 'sceneDocumentWrappedTextLines', 'sceneTextLineWidth');
  for (const [text, width, expected] of [
    ['abcdefghij', 30, ['abc', 'def', 'ghi', 'j']],
    ['a b-c d', 40, ['a b-', 'c d']],
    ['a\n\n👩‍💻x\u2028', 20, ['a', '', '👩‍💻', 'x', '']],
    ['ا\u0650ب', 10, ['ا\u0650', 'ب']],
  ]) {
    const metrics = nativeTextResizeMetrics({ text, width, mode: 'HEIGHT', lineHeightPx: 15, measureLine });
    assert.deepEqual(sceneDocumentWrappedTextLines({ text, width, textAutoResize: 'HEIGHT' }), expected);
    assert.equal(metrics.height, 15 * expected.length);
  }
  assert.deepEqual(sceneDocumentWrappedTextLines({ text: 'abc', width: 10, textAutoResize: 'WIDTH_AND_HEIGHT' }), ['abc']);
});

test('a pasted unbroken label avoids quadratic prefix measurements', () => {
  const text = 'x'.repeat(10000);
  let measuredCharacters = 0;
  const lines = nativeTextWrappedLines(text, 5000, line => {
    measuredCharacters += line.length;
    return line.length;
  });
  assert.deepEqual(lines, [text.slice(0, 5000), text.slice(5000)]);
  assert.ok(measuredCharacters < 20 * text.length);
});

test('auto direction follows the first strong letter, authored text direction wins', () => {
  const { textDirectionForContent: direction, textDirectionForNode: nodeDirection, textUnicodeBidi } = directionTools;
  assert.equal(direction('Choose your finish. سلام'), 'ltr');
  assert.equal(direction('۱۲۳ — AirPods سلام'), 'ltr');
  assert.equal(direction('📷 ۱۲۳ سلام AirPods'), 'rtl');
  assert.equal(direction('\u200f42 ABC'), 'rtl');
  assert.equal(direction('123'), 'ltr');
  assert.equal(nodeDirection({ text: 'Apple', paragraphDirection: 'RTL' }), 'rtl');
  assert.equal(nodeDirection({ text: 'سلام', textDirection: 'left-to-right' }), 'ltr');
  assert.equal(nodeDirection({ text: 'سلام Apple' }), 'rtl');
  assert.equal(textUnicodeBidi({ paragraphDirection: 'RTL' }), 'isolate');
  assert.equal(textUnicodeBidi({ textDirection: 'AUTO' }), 'plaintext');
});

test('visible rich text and its textarea share direction, line height and wrapping while typing', () => {
  class Element { style = {}; dataset = {}; }
  class Textarea extends Element { closest() { return shell; } }
  const input = new Textarea(), preview = new Element(), shell = new Element();
  shell.querySelector = () => preview;
  const editor = { documentNodeId: 'label', width: 120, height: 100, lineHeightPx: 20,
    textStyleRuns: [{ start: 0, end: 1, fontWeight: 700 }] };
  const { syncActiveTextEditorPresentationDom: sync } = viewerFunctions({
    refreshRichTextSelection: () => {},
    state: { localTextEditor: editor }, HTMLElement: Element, HTMLTextAreaElement: Textarea,
    ...directionTools, currentPage: () => null, isTextOnPathNode: () => false,
    el: { sceneStageContent: { querySelector: () => input } },
    roundMetric: x => x, roundScaleMetric: x => x, letterSpacingCss: () => '0px',
    normalizedTextMetricLetterSpacingAdjustmentPx: () => 0, normalizedTextMetricScaleX: () => 1,
    documentDomTextOverlayAutoBaselineShift: () => 0, documentDomTextOverlayVerticalAlign: () => 'center',
    sceneDocumentWrappedTextLines: node => node.text.split('\n'), sceneTextDecodedSingleLinePlacement: () => null,
    textHorizontalAlign: () => 'center', sceneTextRichMarkup: node => node.text,
    documentTextEditorColor: node => node.color, localTextFillColor: node => node.color,
  }, 'activeTextEditorOwnsPresentationRecord', 'syncActiveTextEditorPresentationDom',
    'textCaseTransform', 'textFeatureSettings', 'textFontFeatureSettingsCss', 'textKerningCss');
  for (const [text, direction, rows] of [['سلام abc', 'rtl', 1], ['abc سلام', 'ltr', 1], ['a\nb', 'ltr', 2], ['wrapped', 'ltr', 3]]) {
    editor.text = text;
    editor.wrappedLineCount = rows;
    sync({id: 'label', text, textCase: 'UPPER', textFeatures: {kern: false, liga: false}, color: '#137bbc'});
    assert.equal(input.dir, direction);
    assert.equal(preview.dir, direction);
    assert.equal(input.style.height, rows * 20 + 'px');
    assert.equal(preview.style.height, input.style.height);
    assert.equal(preview.style.top, (100 - rows * 20) / 2 + 'px');
    assert.equal(shell.style.height, '100px');
    assert.equal(preview.innerHTML, text);
    for (const element of [input, preview]) {
      assert.equal(element.style.textTransform, 'uppercase');
      assert.equal(element.style.fontKerning, 'none');
      assert.match(element.style.fontFeatureSettings, /'liga' 0/);
      assert.equal(element.style.color, '#137bbc');
    }
  }
  editor.documentNodeId = null;
  editor.objectId = 'local';
  sync({id: 'local', kind: 'text', text: editor.text, textCase: 'LOWER', color: '#13375c'});
  assert.equal(preview.style.color, '#13375c');
  assert.equal(preview.style.textTransform, 'lowercase');
  assert.equal(preview.style.fontKerning, 'normal');
  assert.equal(preview.style.top, '0px');
});

test('a narrow centered document label retains its own line box and pending focus cannot steal selection', () => {
  class Textarea {
    dataset = { documentTextEditor: 'true', minWidth: '12', minHeight: '15' };
    style = {};
    scrollHeight = 15;
    isConnected = true;
    value = 'A';
    focus(options) { this.focusOptions = options; }
    select() { this.selected = true; }
  }
  const input = new Textarea();
  const state = { localTextEditor: { selectAllOnOpen: true } };
  let frame;
  const dependencies = {
    state, HTMLTextAreaElement: Textarea, document: { activeElement: null },
    el: { sceneStageContent: { querySelector: () => input } },
    window: { requestAnimationFrame: callback => { frame = callback; } },
  };
  const { syncSceneTransientEditors: sync } = viewerFunctions(dependencies, 'autosizeSceneTextarea', 'syncSceneTransientEditors');
  sync();
  assert.deepEqual(input.style, { width: '12px', height: '15px' });
  input.isConnected = false;
  frame();
  assert.equal(input.selected, undefined);
  assert.equal(state.localTextEditor.selectAllOnOpen, true);
  input.isConnected = true;
  sync();
  state.localTextEditor.suspendAutoFocus = true;
  frame();
  assert.equal(input.focusOptions, undefined);
  state.localTextEditor.suspendAutoFocus = false;
  sync();
  frame();
  assert.equal(input.selected, true);
  assert.equal(input.focusOptions.preventScroll, true);
});

test('commit preserves the live draft during stage replacement but accepts a real empty input', () => {
  let textarea = null;
  const { localTextEditorValue: value } = viewerFunctions({
    state: { localTextEditor: { text: 'Choose your finish. سلام' } },
    el: { sceneStageContent: { querySelector: () => textarea } },
  }, 'localTextEditorValue');
  assert.equal(value(), 'Choose your finish. سلام');
  textarea = { value: '' };
  assert.equal(value(), '');
});

test('reopening and replacing an auto-width label preserves the authored edge and tracked name', () => {
  class Textarea {}
  const state = {};
  const nodeById = new Map();
  const api = viewerFunctions({
    state, nodeById, normalizeTextAutoResizeMode, HTMLTextAreaElement: Textarea,
    textContentForNode: node => node.text, remapTextStyleRuns: () => [], isTextOnPathNode: () => false,
    normalizedTextMetricLetterSpacingAdjustmentPx: () => 0, normalizedTextMetricScaleX: () => 1,
    textNodeWithEditorMetricCalibration: node => node, roundMetric: x => x, captureLocalHistoryCursor: () => ({}),
    nativeDocumentTextResizeMetrics: (node, text, mode) => ({mode, width: text.length * 10, height: 12, lineCount: 1}),
    textEditorPresentationInteractionOptions: () => ({}),
    syncNodeBranchRecordsFast: ([{node}]) => nodeById.set(node.id, node),
  }, 'textHorizontalAlign', 'textEditorInsertionAnchorX', 'syncDocumentTextEditorInput');

  for (const [align, x] of [['CENTER',90],['RIGHT',80],['LEFT',100]]) {
    const node = {id:'a', type:'TEXT', textAutoResize:'WIDTH_AND_HEIGHT', textAlignHorizontal:align,
      x:100, width:20, name:'ab', text:'ab'};
    nodeById.set(node.id,node);
    state.localTextEditor = { documentNodeId:node.id, textStyleRuns:[], syncNameToText:true,
      originalText:node.text, insertionAnchorX:api.textEditorInsertionAnchorX(node) };
    for (const value of ['', 'abcd']) {
      assert.equal(api.syncDocumentTextEditorInput(Object.assign(new Textarea(), {value})),true);
    }
    assert.equal(nodeById.get(node.id).x, x);
    assert.equal(nodeById.get(node.id).name, 'abcd');
    assert.equal(state.localTextEditor.x, x);
    assert.equal(api.textEditorInsertionAnchorX({...node, textAutoResize:'NONE'}),null);
  }
});

test('mouse selection in the native editor cannot arm layer drag or consume the browser selection', () => {
  const { inlineTextOwnsPointer } = viewerFunctions({}, 'inlineTextOwnsPointer');
  const called = [];
  const event = {
    target: { closest: selector => selector === '[data-local-text-editor-shell="true"]' },
    stopPropagation() { called.push('stop'); },
    preventDefault() { assert.fail('keep native caret placement and word selection'); },
  };
  assert.equal(inlineTextOwnsPointer(event), true);
  event.target = { closest: () => null };
  assert.equal(inlineTextOwnsPointer(event), false);
  assert.deepEqual(called, ['stop']);
});

test('click entry preserves the browser UTF-16 offset and removes the hit-test mirror', () => {
  const state = { localTextEditor: {} };
  const mirror = { style: {}, firstChild: {}, setAttribute() {},
    getBoundingClientRect: () => ({ left: 698, right: 1152, top: 688, bottom: 726 }),
    remove() { this.removed = true; } };
  const input = {
    value: 'Choose your finish. سلام', style: { cssText: 'letter-spacing:-3.9px' }, dir: 'ltr',
    classList: { contains: () => false }, parentElement: { appendChild(child) { assert.equal(child, mirror); } },
    setSelectionRange(start, end) { this.range = [start, end]; },
  };
  const document = { createElement: () => mirror, caretPositionFromPoint(x, y) {
    assert.equal(x, 816);
    assert.equal(y, 703);
    return { offsetNode: mirror.firstChild, offset: 7 };
  } };
  const { placeTextCaretAtPointer } = viewerFunctions({
    state, document, el: { sceneStageContent: { querySelector: () => input } },
  }, 'placeTextCaretAtPointer');
  placeTextCaretAtPointer({ clientX: 816, clientY: 703 });
  assert.equal(mirror.removed, true);
  assert.deepEqual(input.range, [7, 7]);
  assert.deepEqual(state.localTextEditor, { selectionStart: 7, selectionEnd: 7 });
  delete document.caretPositionFromPoint;
  document.caretRangeFromPoint = () => ({ startContainer: mirror.firstChild, startOffset: 500 });
  placeTextCaretAtPointer({ clientX: 1300, clientY: 726 });
  assert.deepEqual(input.range, [input.value.length, input.value.length]);
  document.caretRangeFromPoint = () => ({ startContainer: {}, startOffset: 2 });
  placeTextCaretAtPointer({ clientX: 719, clientY: 711 });
  assert.deepEqual(input.range, [input.value.length, input.value.length]);
});

test('multi-edit writes once and refuses a changed or locked selection', () => {
  const nodes = [{ id: 'a', text: 'Turn up' }, { id: 'b', text: 'the color.' }];
  const selection = { isMulti: true, entries: nodes.map(node => ({ owner: 'document', sourceId: node.id })) };
  const changes = [];
  const { commitMixedTextDraft } = viewerFunctions({
    selectedInspectorSelectionModel: () => selection, nodeById: new Map(nodes.map(node => [node.id, node])),
    textNodeEditableForInlineEdit: node => !!node && !node.locked, textContentForNode: node => node.text,
    textContentMutationPatch: (_node, text) => ({ text }), remapTextStyleRuns: () => [], sceneTextEditableStyleRuns: () => [],
    commitSelectedNodeMutation(fn) { changes.push(nodes.map(fn)); return true; },
  }, 'commitMixedTextDraft');
  const draft = { originalText: 'Turn up', multiEditDocumentNodeIds: ['a', 'b'] };
  assert.equal(commitMixedTextDraft(draft, 'Turn up'), true);
  assert.equal(changes.length, 0);
  assert.equal(commitMixedTextDraft(draft, 'Sound'), true);
  assert.deepEqual(changes[0].map(node => node.text), ['Sound', 'Sound']);
  nodes[1].locked = true;
  assert.equal(commitMixedTextDraft(draft, 'Voice'), false);
  selection.entries[1].sourceId = 'c';
  assert.equal(commitMixedTextDraft(draft, 'Voice'), false);
  assert.equal(changes.length, 1);
});

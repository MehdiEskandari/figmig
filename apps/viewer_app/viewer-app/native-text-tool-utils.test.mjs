import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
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
  const liveBody = source.match(/function syncDocumentTextEditorInput\(textarea\) \{[\s\S]*?\n    \}\n\n    function syncLocalTextEditorInput/)?.[0] || '';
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

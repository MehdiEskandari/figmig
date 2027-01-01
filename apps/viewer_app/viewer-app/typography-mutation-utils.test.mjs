import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

import {
  applyTypographyDraftToLocalTextRecord,
  fontWeightForStyle,
  nodeWithDetachedTextStyle,
  nodeWithFontStyle,
  nodeWithTypographyMetricValue,
  nodeWithTypographyVariableValue,
  textWithCase,
  typographyMetricDisplayValue,
  typographyMutationKindForProperty,
} from './typography-mutation-utils.js';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

test('Typography metrics use the text live-mutation domain', () => {
  assert.equal(typographyMutationKindForProperty('fontSize'), 'text');
  assert.equal(typographyMutationKindForProperty('lineHeight'), 'text');
  assert.equal(typographyMutationKindForProperty('letterSpacing'), 'text');
  assert.equal(typographyMutationKindForProperty('width'), '');
  const nativeRoute = new Function('typographyMutationKindForProperty',
    `return (${viewerFunctionSource(viewerSource, 'designInlineFieldLiveCommitKind')});`)(typographyMutationKindForProperty);
  const nativeEscape = new Function('typographyMutationKindForProperty',
    `return (${viewerFunctionSource(viewerSource, 'designInlineFieldEscapeCommits')});`)(typographyMutationKindForProperty);
  for (const property of ['fontSize', 'lineHeight', 'letterSpacing']) {
    const field = { dataset: { designProperty: property } };
    assert.equal(nativeRoute(field), 'text');assert.equal(nativeEscape(field), true);
  }
  assert.equal(nativeRoute({ dataset: { designProperty: 'width' } }), '');
  assert.equal(nativeEscape({ dataset: { designProperty: 'width' } }), false);
  assert.match(viewerSource, /typographyRawValue: typographyMutationKindForProperty\(property\) === 'text' \? rawValue/);
  assert.match(viewerSource, /inlineFieldHasLiveCommittedTextValue/);
  assert.match(viewerSource, /options\.kind === 'text'[\s\S]*textNodeWithInspectorMutationAutoSize\(node, mutator\(node\)\)/);
  assert.match(viewerSource, /function textNodeWithTypographyAutoSize\(node, options = \{\}\)[\s\S]*nativeDocumentTextResizeMetrics\([\s\S]*metricBaseline: options\.metricBaseline,[\s\S]*applyFigmaGuardWithoutBaseline: options\.applyFigmaGuardWithoutBaseline === true/);
  assert.match(viewerSource, /const mutation = options\.kind === 'text'[\s\S]*textNodeWithInspectorMutationAutoSize\(node, mutator\(node\)\)/);
});

test('Typography metric parsing preserves percent, pixel, Auto, and scrub units', () => {
  const source = {
    type: 'TEXT',
    fontSize: 32,
    lineHeight: 150,
    lineHeightPercent: 150,
    lineHeightPx: 48,
    lineHeightUnit: 'PERCENT',
    letterSpacing: 0,
    letterSpacingUnit: 'PIXELS',
  };
  const percent = nodeWithTypographyMetricValue(source, 'lineHeight', '151%');
  assert.equal(percent.lineHeight, 151);
  assert.equal(percent.lineHeightPercent, 151);
  assert.equal(percent.lineHeightPx, 48.32);
  assert.equal(percent.lineHeightUnit, 'PERCENT');
  assert.equal(typographyMetricDisplayValue(percent, 'lineHeight'), '151%');

  const pixels = nodeWithTypographyMetricValue(percent, 'lineHeight', '42');
  assert.equal(pixels.lineHeight, 42);
  assert.equal(pixels.lineHeightPx, 42);
  assert.equal(pixels.lineHeightPercent, undefined);
  assert.equal(pixels.lineHeightUnit, 'PIXELS');
  assert.equal(typographyMetricDisplayValue(pixels, 'lineHeight'), '42');

  const scrubbed = nodeWithTypographyMetricValue(source, 'lineHeight', 152, { preserveUnit: true });
  assert.equal(scrubbed.lineHeightUnit, 'PERCENT');
  assert.equal(scrubbed.lineHeightPercent, 152);
  assert.equal(typographyMetricDisplayValue(scrubbed, 'lineHeight'), '152%');

  const automatic = nodeWithTypographyMetricValue(source, 'lineHeight', 'Auto');
  assert.equal(automatic.lineHeightUnit, 'AUTO');
  assert.equal(automatic.lineHeightPx, 42.667);
  assert.equal(typographyMetricDisplayValue(automatic, 'lineHeight'), 'Auto');

  const letterSpacing = nodeWithTypographyMetricValue(source, 'letterSpacing', '2.5%');
  assert.equal(letterSpacing.letterSpacing, 2.5);
  assert.equal(letterSpacing.letterSpacingUnit, 'PERCENT');
  assert.equal(typographyMetricDisplayValue(letterSpacing, 'letterSpacing'), '2.5%');
  assert.equal(typographyMetricDisplayValue({
    ...source,
    letterSpacing: 0.07,
    letterSpacingUnit: 'PIXELS',
  }, 'letterSpacing'), '0.07px');
  assert.equal(typographyMetricDisplayValue(source, 'letterSpacing'), '0%');
});

test('typography consumes the complete expression once while preserving metric units', () => {
  const source = { type: 'TEXT', fontSize: 20, lineHeight: 24, lineHeightUnit: 'PIXELS', letterSpacing: 1 };
  const percent = nodeWithTypographyMetricValue(source, 'lineHeight', '(100+20)%');
  assert.equal(percent.lineHeightPercent, 120);
  assert.equal(percent.lineHeightPx, 24);
  assert.equal(percent.lineHeightUnit, 'PERCENT');
  assert.equal(nodeWithTypographyMetricValue(source, 'letterSpacing', '1,5px').letterSpacing, 1.5);
  assert.equal(nodeWithTypographyMetricValue(source, 'lineHeight', '1e2/2').lineHeightPx, 50);
  for (const value of ['http://127.0.0.1/', '12/0', '2e+', '20px junk']) {
    assert.equal(nodeWithTypographyMetricValue(source, 'lineHeight', value), source);
    assert.equal(nodeWithTypographyMetricValue(source, 'letterSpacing', value), source);
  }
});

test('font-style mutation resolves the numeric weight in the same record', () => {
  assert.equal(fontWeightForStyle('Thin Italic'), 100);
  assert.equal(fontWeightForStyle('Extra Light'), 200);
  assert.equal(fontWeightForStyle('SemiBold Italic'), 600);
  assert.equal(fontWeightForStyle('Extra Bold'), 800);
  assert.equal(fontWeightForStyle('Black'), 900);
  const next = nodeWithFontStyle({ fontStyle: 'Regular', fontWeight: 400 }, 'Semi Bold Italic');
  assert.equal(next.fontStyle, 'Semi Bold Italic');
  assert.equal(next.fontWeight, 600);
  assert.match(viewerSource, /if \(action === 'set-font-style'\)/);
});

test('variable-backed typography values materialize into every renderer-owned field', () => {
  const node = { fontSize: 12, fontWeight: 400 };
  assert.equal(nodeWithTypographyVariableValue(node, 'fontFamily', 'Inter').fontFamily, 'Inter');
  assert.equal(nodeWithTypographyVariableValue(node, 'fontStyle', 'Semi Bold').fontWeight, 600);
  assert.equal(nodeWithTypographyVariableValue(node, 'fontWeight', 500).fontWeight, 500);
  assert.equal(nodeWithTypographyVariableValue(node, 'fontSize', 18).fontSize, 18);
  assert.equal(nodeWithTypographyVariableValue(node, 'lineHeight', 24).lineHeightUnit, 'PIXELS');
  assert.equal(nodeWithTypographyVariableValue(node, 'letterSpacing', -0.5).letterSpacing, -0.5);
  assert.equal(nodeWithTypographyVariableValue(node, 'paragraphSpacing', 8).paragraphSpacing, 8);
  assert.equal(nodeWithTypographyVariableValue(node, 'paragraphIndent', -4).paragraphIndent, -4);
});

test('local text Typography draft roundtrips fixed and percent line height', () => {
  const original = {
    id: 'local-text', pageId: 'page-a', kind: 'text', fontSize: 16,
    lineHeight: 24, lineHeightPx: 24, lineHeightUnit: 'PIXELS',
  };
  const fixed = applyTypographyDraftToLocalTextRecord(original, {
    fontFamily: 'Inter', fontStyle: 'Medium', fontWeight: 500, fontSize: 20,
    lineHeight: 18, lineHeightUnit: 'PIXELS', letterSpacing: -0.5,
    letterSpacingUnit: 'PIXELS', textCase: 'TITLE',
  });
  assert.equal(fixed.fontSize, 20);
  assert.equal(fixed.lineHeight, 18);
  assert.equal(fixed.lineHeightPx, 18);
  assert.equal(fixed.letterSpacing, -0.5);
  assert.equal(fixed.fontWeight, 500);
  assert.equal(fixed.textCase, 'TITLE');

  const percent = applyTypographyDraftToLocalTextRecord(fixed, {
    ...fixed, fontSize: 32, lineHeight: 150, lineHeightPercent: 150, lineHeightUnit: 'PERCENT',
  });
  assert.equal(percent.lineHeight, 150);
  assert.equal(percent.lineHeightPercent, 150);
  assert.equal(percent.lineHeightPx, 48);

  const hanging = applyTypographyDraftToLocalTextRecord(percent, {
    ...percent,
    hangingPunctuation: true,
    hangingList: true,
  });
  assert.equal(hanging.hangingPunctuation, true);
  assert.equal(hanging.hangingList, true);
});

test('style detach preserves resolved Typography while clearing only the link', () => {
  const linked = {
    id: 'local-text', pageId: 'page-a', kind: 'text', fontFamily: 'Inter', fontSize: 12,
    width: 158, height: 16, localWidth: 158, localHeight: 16,
    lineHeight: 131, lineHeightUnit: 'PERCENT', fontStyle: 'Semi Bold',
    letterSpacing: 20, letterSpacingUnit: 'PERCENT', fills: [{ color: '#463b40' }],
    textStyleRef: { id: 'style-a' }, textStyleName: 'Label/Label 1/Caps', styleName: 'Label/Label 1/Caps',
  };
  const detached = nodeWithDetachedTextStyle(linked, {
    id: 'style-a', fontFamily: 'Inter', fontSize: 12, fontStyle: 'Semi Bold',
    lineHeight: 131, lineHeightUnit: 'PERCENT', letterSpacing: 10,
    letterSpacingUnit: 'PERCENT', fills: [{ color: '#000000' }], textCase: 'UPPER',
  });
  assert.equal(detached.fontSize, 12);
  assert.equal(detached.fontWeight, 600);
  assert.equal(detached.letterSpacing, 10);
  assert.equal(detached.lineHeightPercent, 131);
  assert.equal(detached.lineHeightPx, 15.72);
  assert.equal(detached.textCase, 'UPPER');
  assert.deepEqual(detached.fills, linked.fills);
  assert.equal(detached.width, 158);
  assert.equal(detached.height, 16);
  assert.equal(detached.localWidth, 158);
  assert.equal(detached.localHeight, 16);
  assert.equal(detached.textStyleRef, undefined);
  assert.equal(detached.textStyleName, undefined);
  assert.equal(detached.styleName, undefined);
  assert.match(viewerSource, /action === 'detach-text-style'/);
  assert.match(viewerSource, /nodeWithDetachedTextStyle\(node, resolveStyleNode\(node\.textStyleRef\)\)/);
  assert.match(viewerSource, /preserveTextGeometry: action === 'detach-text-style'/);
  assert.match(viewerSource, /metadataOnly: action === 'detach-text-style'/);
  assert.match(viewerSource, /const typographyCommand = event\.target\.closest\([\s\S]*detach-text-style[\s\S]*setNodeChoice\(/);
});

test('style detach commits metadata without starting a canvas preview or refresh', () => {
  const start = viewerSource.indexOf('function commitSelectedNodeMetadataMutation');
  const end = viewerSource.indexOf('\n    function commitSelectedNodeMutation', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const owner = viewerSource.slice(start, end);

  assert.match(owner, /pushLocalHistorySnapshot\(/);
  assert.match(owner, /applyMixedAutoLayoutEntries\(\[\{[\s\S]*nodeId: selected\.id,[\s\S]*node: draft,[\s\S]*\}\]\)/);
  assert.match(owner, /rememberTextToolTypography\(nextNode\)/);
  assert.match(owner, /persistLocalScene\(\)/);
  assert.doesNotMatch(owner, /clearDerivedNodeCaches|syncSelectedNodeFast|beginInspectorMutationPreview|renderInteractiveInspectorPreviewLayer|scheduleInspectorMutationRefresh|refreshAfterNodeMutation|renderCanvas/);

  const dispatcherStart = viewerSource.indexOf('function commitSelectedNodeMutation');
  const dispatcherEnd = viewerSource.indexOf('\n    function layoutGuideEntriesForNodeWithWorldRect', dispatcherStart);
  const dispatcher = viewerSource.slice(dispatcherStart, dispatcherEnd);
  const metadataIndex = dispatcher.indexOf('if (options.metadataOnly === true)');
  const previewIndex = dispatcher.indexOf('const realtimePreview =');
  assert.ok(metadataIndex >= 0 && metadataIndex < previewIndex);
  assert.match(dispatcher, /return commitSelectedNodeMetadataMutation\(mutation, selected, options\)/);
});

test('TITLE case renders without changing the source text', () => {
  const source = 'hello WORLD\nsecond-line';
  assert.equal(textWithCase(source, 'TITLE'), 'Hello WORLD\nSecond-Line');
  assert.equal(textWithCase(source, 'UPPER'), 'HELLO WORLD\nSECOND-LINE');
  assert.equal(textWithCase(source, 'ORIGINAL'), source);
});

test('text decoration is consumed by DOM/SVG output and excluded from undecorated GPU glyph promotion', () => {
  assert.match(viewerSource, /function textDecorationCss\(node\)/);
  assert.match(viewerSource, /function textDecorationAdvancedCss\(node\)/);
  assert.match(viewerSource, /text-decoration:\$\{textDecorationCss\(node\)\}/);
  assert.match(viewerSource, /text-decoration-style:\$\{decorationStyle\}/);
  assert.match(viewerSource, /text-decoration-thickness:/);
  assert.match(viewerSource, /text-underline-offset:/);
  assert.match(viewerSource, /text-decoration-skip-ink:/);
  assert.match(viewerSource, /text-decoration="\$\{textDecorationCss\(node\)\}"/);
  assert.match(viewerSource, /textDecorationCss\(node\) !== 'none'/);
  assert.match(viewerSource, /function inspectorPreviewHasRenderableReplacement\(\)[\s\S]*text-overlay-content/);
  assert.match(viewerSource, /function updateInteractiveInspectorTextSource\(node\)[\s\S]*content\.style\.fontSize/);
  assert.match(viewerSource, /textSourcePatched === true/);
  assert.match(viewerSource, /querySelectorAll\('\.text-overlay-node--interactive-inspector'\)[\s\S]*element\.remove\(\)/);
  assert.match(viewerSource, /preview\.kind === 'text'[\s\S]*classList\.remove\('document-node-preview-source--interactive-inspector'\)/);
});

test('a full native local draft detaches linked style metadata while partial metric drafts preserve it', () => {
  const style = { id: 'style', fontFamily: 'Arial', fontSize: 20, fontStyle: 'Bold', fontWeight: 700, lineHeight: 30 };
  const local = { id: 'local', kind: 'text', textStyleRef: { id: 'style' }, textStyleName: 'Body', styleName: 'Body', fontSize: 16,
    privateField: { kept: true }, variableBindings: [{ field: 'FUTURE', value: { stringValue: 'kept' } }] };
  const detached = nodeWithDetachedTextStyle({ ...local, sourceLocalObjectId: 'local' }, style);
  const next = applyTypographyDraftToLocalTextRecord(local, detached);
  assert.equal(next.fontSize, 20); assert.equal(next.fontWeight, 700);
  for (const property of ['textStyleRef', 'textStyleName', 'styleName']) assert.equal(Object.hasOwn(next, property), false);
  assert.deepEqual(next.privateField, local.privateField); assert.deepEqual(next.variableBindings, local.variableBindings);
  assert.deepEqual(applyTypographyDraftToLocalTextRecord(local, { fontSize: 18 }).textStyleRef, local.textStyleRef);
});

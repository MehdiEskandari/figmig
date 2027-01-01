import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createTypographySectionRenderer } from '../inspector/typography-section.js';
import {
  linkedTextNodeWithTextStyleChanges,
  textStyleDefinitionRecordPlan,
} from './text-style-editor.js';
import {
  nodeWithDetachedTextStyle,
} from './typography-mutation-utils.js';

const manifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/ios16-nested-props-20260728/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

const styleId = '5:1835';
const styleNode = manifest.nodes.find((node) => node?.id === styleId);
const linkedConsumers = manifest.nodes.filter((node) => (
  node?.textStyleRef?.nodeId === styleId
  || node?.textStyleRef?.assetId === styleId
));
const primaryConsumer = linkedConsumers.find((node) => node?.id === '5:23');

const styleOwnedFields = [
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'fontSize',
  'lineHeight',
  'lineHeightUnit',
  'letterSpacing',
  'letterSpacingUnit',
];
const layerOwnedFields = [
  'text',
  'fills',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
];

function viewerFunctionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

function selectedFields(record, fields) {
  return Object.fromEntries(fields.map((field) => [field, structuredClone(record?.[field])]));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function typographyRenderer(node) {
  const nodeById = new Map([[node.id, node]]);
  return createTypographySectionRenderer({
    state: {
      designTextStyleSearch: '',
    },
    utils: {
      formatMetric: (value) => String(Number(value)),
    },
    escapeHtml,
    figmaIconMarkup: (name) => `<i data-icon="${escapeHtml(name)}"></i>`,
    designSectionMarkup: (_id, _title, _subtitle, body, actions = '') => (
      `<section>${body}${actions}</section>`
    ),
    designControlDataAttrs: ({ property }) => (
      `data-design-property="${escapeHtml(property || '')}"`
    ),
    designMenuIsOpen: () => false,
    designInspectorSidePopoverPosition: () => ({ left: 12, top: 24 }),
    isTextDesignSelection: (entry) => entry?.type === 'TEXT',
    primaryFontFamily: (value) => String(value || '').split(',')[0],
    fontFamilyCssValue: (value) => String(value || ''),
    fontAvailability: () => ({ installed: true }),
    lineHeightCss: (entry) => `${entry.lineHeight}px`,
    letterSpacingCss: (entry) => `${entry.letterSpacing}px`,
    textFontWeight: (entry) => entry?.fontWeight || 400,
    textRangeTypographySummary: () => '',
    styleNameForRef: (ref) => ref?.nodeId === styleId ? styleNode.name : '',
    styleRefLookupKey: (ref) => ref?.assetId || ref?.nodeId || '',
    resolveStyleNode: (ref) => (
      ref?.nodeId === styleId || ref?.assetId === styleId ? styleNode : null
    ),
    localStyleNodes: (kind) => kind === 'TEXT' ? [styleNode] : [],
    variables: [],
    variableById: new Map(),
    nodeById,
    variablePickerPopoverPosition: () => ({ left: 0, top: 0 }),
    variableResolvedType: () => '',
    designVariableDisplayName: () => '',
    designVariableLeafName: () => '',
    designVariableCollectionName: () => '',
    designVariableValueLabel: () => '',
    designDimensionVariableValueLabel: () => '',
    rgbaToHex: () => '',
    TEXT_STYLE_PRESETS: [],
  });
}

test('iOS nested Helper style has 514 exact consumers with layer-owned alignment and resize', () => {
  assert.equal(manifest.sourceFile, 'iOS 16 UI Kit for Figma (Community).fig');
  assert.ok(manifest.pages.find((page) => page.id === styleNode.pageId));
  assert.equal(
    manifest.pages.find((page) => page.id === styleNode.pageId)?.name,
    'Internal Only Canvas',
  );
  assert.deepEqual(
    {
      id: styleNode.id,
      name: styleNode.name,
      pageId: styleNode.pageId,
      parentId: styleNode.parentId,
      isPublishable: styleNode.isPublishable,
      version: styleNode.version,
      fontFamily: styleNode.fontFamily,
      fontStyle: styleNode.fontStyle,
      fontWeight: styleNode.fontWeight,
      fontSize: styleNode.fontSize,
      lineHeight: styleNode.lineHeight,
      lineHeightUnit: styleNode.lineHeightUnit,
      letterSpacing: styleNode.letterSpacing,
      letterSpacingUnit: styleNode.letterSpacingUnit,
    },
    {
      id: '5:1835',
      name: 'Helper/Label/Small',
      pageId: '0:2',
      parentId: '0:2',
      isPublishable: true,
      version: '5:5',
      fontFamily: 'SF Mono',
      fontStyle: 'Regular',
      fontWeight: 400,
      fontSize: 14,
      lineHeight: 24,
      lineHeightUnit: 'PIXELS',
      letterSpacing: 0.38,
      letterSpacingUnit: 'PIXELS',
    },
  );

  assert.equal(linkedConsumers.length, 514);
  assert.equal(new Set(linkedConsumers.map((node) => node.parentId)).size, 127);
  assert.deepEqual(
    Object.fromEntries(
      [...new Set(linkedConsumers.map((node) => node.pageId))]
        .map((pageId) => [
          pageId,
          linkedConsumers.filter((node) => node.pageId === pageId).length,
        ]),
    ),
    {
      '0:1': 1,
      '5:54': 389,
      '1002:6666': 116,
      '1002:6667': 2,
      '1321:17904': 6,
    },
  );
  linkedConsumers.forEach((consumer) => {
    assert.deepEqual(consumer.textStyleRef, { nodeId: styleId });
    assert.deepEqual(
      selectedFields(consumer, styleOwnedFields),
      selectedFields(styleNode, styleOwnedFields),
    );
    assert.equal(consumer.textAlignVertical, 'CENTER');
  });
  assert.equal(styleNode.textAlignVertical, 'TOP');
  assert.equal(linkedConsumers.filter((node) => node.textAutoResize === 'HEIGHT').length, 1);
  assert.equal(
    linkedConsumers.filter((node) => node.textAutoResize === 'WIDTH_AND_HEIGHT').length,
    513,
  );
});

test('exact Text style apply and detach update canvas metrics without changing layer-owned values', () => {
  const textStylePatchSource = viewerFunctionSource('textStylePatch', 'paintStylePatch');
  const textStylePatch = new Function(
    'textFontWeight',
    'mergedTextStyleVariableBindings',
    'styleRefForNode',
    `${textStylePatchSource}; return textStylePatch;`,
  )(
    (entry) => entry.fontWeight || 400,
    (target) => target.variableBindings || [],
    (style) => ({ nodeId: style.id, assetId: style.id }),
  );
  const unlinkedTarget = {
    ...structuredClone(primaryConsumer),
    fontFamily: 'Inter',
    fontStyle: 'Medium',
    fontWeight: 500,
    fontSize: 12,
    lineHeight: 18,
    letterSpacing: 0,
  };
  delete unlinkedTarget.textStyleRef;
  const layerValues = selectedFields(unlinkedTarget, layerOwnedFields);
  const applied = {
    ...unlinkedTarget,
    ...textStylePatch(styleNode, unlinkedTarget),
  };

  assert.deepEqual(selectedFields(applied, styleOwnedFields), selectedFields(styleNode, styleOwnedFields));
  assert.deepEqual(selectedFields(applied, layerOwnedFields), layerValues);
  assert.deepEqual(applied.textStyleRef, { nodeId: styleId, assetId: styleId });
  assert.equal(applied.textStyleName, 'Helper/Label/Small');
  assert.equal(applied.styleName, 'Helper/Label/Small');

  const lineHeightSource = viewerFunctionSource('lineHeightCss', 'letterSpacingCss');
  const letterSpacingSource = viewerFunctionSource('letterSpacingCss', 'cssGradientStops');
  const lineHeightCss = new Function(
    'sceneTextMetricCalibrationCurrent',
    `${lineHeightSource}; return lineHeightCss;`,
  )(() => false);
  const letterSpacingCss = new Function(`${letterSpacingSource}; return letterSpacingCss;`)();
  assert.equal(lineHeightCss(applied), '24px');
  assert.equal(letterSpacingCss(applied), '0.38px');

  const detached = nodeWithDetachedTextStyle(applied, styleNode);
  assert.equal(detached.textStyleRef, undefined);
  assert.equal(detached.textStyleName, undefined);
  assert.equal(detached.styleName, undefined);
  assert.deepEqual(selectedFields(detached, styleOwnedFields), selectedFields(applied, styleOwnedFields));
  assert.deepEqual(selectedFields(detached, layerOwnedFields), layerValues);
});

test('linked and detached Inspector states present the same exact typography', () => {
  const linkedMarkup = typographyRenderer(primaryConsumer)
    .designTypographySectionMarkup(primaryConsumer);
  assert.match(linkedMarkup, /design-typography-row--style-ref/);
  assert.match(linkedMarkup, /design-typography-style-ref-name">Helper\/Label\/Small</);
  assert.match(linkedMarkup, /design-typography-style-ref-metric">&middot; 14\/24</);
  assert.match(linkedMarkup, /aria-label="Detach style"[^>]*data-design-action="detach-text-style"/);

  const detached = nodeWithDetachedTextStyle(primaryConsumer, styleNode);
  const detachedMarkup = typographyRenderer(detached)
    .designTypographySectionMarkup(detached);
  assert.doesNotMatch(detachedMarkup, /design-typography-row--style-ref/);
  assert.match(detachedMarkup, /design-typography-font-text">SF Mono</);
  assert.match(detachedMarkup, /design-typography-style-text">Regular</);
  assert.match(detachedMarkup, /value="14" aria-label="Font size: 14 px"/);
  assert.match(detachedMarkup, /value="24" aria-label="Line height"/);
  assert.match(detachedMarkup, /value="0\.38px" aria-label="Letter spacing"/);
});

test('rename and metric edits propagate to all 514 consumers and retain durable restore owners', () => {
  const renamedStyle = {
    ...styleNode,
    name: 'Helper/Label/Tiny',
  };
  const renamedConsumers = linkedConsumers.map((consumer) => (
    linkedTextNodeWithTextStyleChanges(consumer, styleNode, renamedStyle)
  ));
  renamedConsumers.forEach((consumer, index) => {
    assert.deepEqual(consumer.textStyleRef, linkedConsumers[index].textStyleRef);
    assert.equal(consumer.textStyleName, renamedStyle.name);
    assert.equal(consumer.styleName, renamedStyle.name);
    assert.deepEqual(
      selectedFields(consumer, styleOwnedFields),
      selectedFields(linkedConsumers[index], styleOwnedFields),
    );
    assert.deepEqual(
      selectedFields(consumer, layerOwnedFields),
      selectedFields(linkedConsumers[index], layerOwnedFields),
    );
  });

  const editedStyle = {
    ...renamedStyle,
    fontSize: 16,
    lineHeight: 28,
    letterSpacing: 0.5,
  };
  const editedConsumers = renamedConsumers.map((consumer) => (
    linkedTextNodeWithTextStyleChanges(consumer, renamedStyle, editedStyle)
  ));
  editedConsumers.forEach((consumer, index) => {
    assert.equal(consumer.fontFamily, 'SF Mono');
    assert.equal(consumer.fontSize, 16);
    assert.equal(consumer.lineHeight, 28);
    assert.equal(consumer.letterSpacing, 0.5);
    assert.deepEqual(consumer.textStyleRef, linkedConsumers[index].textStyleRef);
    assert.deepEqual(
      selectedFields(consumer, layerOwnedFields),
      selectedFields(linkedConsumers[index], layerOwnedFields),
    );
  });

  const planOptions = {
    matches: (reference, style) => reference?.nodeId === style.id || reference?.assetId === style.id,
    equivalent: (left, right) => JSON.stringify(left) === JSON.stringify(right),
  };
  const renamePlan = textStyleDefinitionRecordPlan(styleNode, renamedStyle, {
    ...planOptions, documentNodes: [styleNode, ...linkedConsumers],
  });
  assert.equal(renamePlan.document.size, 515);
  assert.deepEqual(renamePlan.document.get(styleId), renamedStyle);
  linkedConsumers.forEach((consumer, index) => {
    assert.deepEqual(renamePlan.document.get(consumer.id), renamedConsumers[index]);
  });
  const metricPlan = textStyleDefinitionRecordPlan(renamedStyle, editedStyle, {
    ...planOptions, documentNodes: [renamedStyle, ...renamedConsumers],
  });
  assert.equal(metricPlan.document.size, 515);
  assert.equal(metricPlan.local.size, 0);
  assert.deepEqual(metricPlan.document.get(styleId), editedStyle);
  renamedConsumers.forEach((consumer, index) => {
    assert.deepEqual(metricPlan.document.get(consumer.id), editedConsumers[index]);
  });

  const renameSource = viewerFunctionSource('renameDocumentStyle', 'deleteDocumentStyle');
  assert.match(renameSource, /pushLocalHistorySnapshot\('rename style'\)/);
  assert.match(renameSource, /styleRefMatchesNode\(node\.textStyleRef, nextStyle\)/);
  assert.match(renameSource, /textStyleName: cleanName, styleName: cleanName/);
  assert.match(renameSource, /refreshAfterNodeMutation\(\{ rebuildComponents: true \}\)/);
  assert.match(renameSource, /persistLocalScene\(\)/);

  const restoreSource = viewerFunctionSource('restoreLocalHistorySnapshot', 'undoLocalHistory');
  assert.match(restoreSource, /rebuildNodeCollections\(\)/);
  assert.match(restoreSource, /persistLocalScene\(\)/);
  assert.match(restoreSource, /renderInspector\(\)/);
  assert.match(restoreSource, /renderCanvas\(false,/);

  const undoSnapshot = structuredClone(renamedConsumers);
  const redoSnapshot = structuredClone(editedConsumers);
  const reloadSnapshot = structuredClone(redoSnapshot);
  assert.equal(undoSnapshot.every((node) => node.fontSize === 14), true);
  for (const restored of [redoSnapshot, reloadSnapshot]) {
    assert.equal(restored.length, 514);
    assert.equal(restored.every((node) => (
      node.fontSize === 16
      && node.lineHeight === 28
      && node.letterSpacing === 0.5
      && node.textStyleRef?.nodeId === styleId
    )), true);
  }
});

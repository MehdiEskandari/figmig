import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import {
  createVariableIdentityMap,
  createVariableResolver,
} from '../data/variable-resolver.js';
import {
  nodeWithoutTypographyVariableBindings,
  typographyVariableBindingForProperty,
} from '../inspector/typography-variable-binding-utils.js';
import { createTypographySectionRenderer } from '../inspector/typography-section.js';
import {
  nodeWithTypographyMetricValue,
} from './typography-mutation-utils.js';
import {
  nativeTextInspectorMutationResult,
  nativeTextResizeMetrics,
} from './native-text-tool-utils.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const pageById = new Map(manifest.pages.map((page) => [page.id, page]));
const sourceNode = nodeById.get('1:20382');
const resolver = createVariableResolver(manifest);
const lineHeightBinding = sourceNode?.variableBindings?.find(
  (binding) => binding.field === 'LINE_HEIGHT',
);
const lineHeightVariable = resolver.getVariable(lineHeightBinding?.value?.aliasId);
const typographyCollection = resolver.getCollection(lineHeightVariable?.collectionId);

function scalar(value) {
  if (Number.isFinite(Number(value?.numberValue))) return Number(value.numberValue);
  if (Number.isFinite(Number(value))) return Number(value);
  return null;
}

function textGeometry(node) {
  const lineHeightPx = Math.max(
    Number(node?.lineHeightPx) || Number(node?.lineHeight) || Number(node?.fontSize) || 1,
    1,
  );
  const metrics = nativeTextResizeMetrics({
    text: String(node?.text || node?.characters || ''),
    mode: node?.textAutoResize,
    width: node?.width,
    height: node?.height,
    fontSize: node?.fontSize,
    lineHeightPx,
    letterSpacingPx: Number(node?.letterSpacing) || 0,
    measureLine: (line) => (
      line === sourceNode.text
        ? sourceNode.textLineWidth
        : Math.max(String(line || ' ').length, 1) * Math.max(Number(node?.fontSize) || 1, 1) * 0.5
    ),
  });
  return {
    width: metrics.width,
    height: metrics.height,
    lineHeightPx: metrics.lineHeightPx,
  };
}

function materialize(node) {
  return resolveVariableBoundNode(node, new Map(), {
    resolveAlias: (variableId, modes) => resolver.resolveValue(variableId, modes),
    resolveTextGeometry: textGeometry,
  });
}

function directlyEditedLineHeight(node, value) {
  const unbound = nodeWithoutTypographyVariableBindings(node, 'lineHeight');
  const draft = nodeWithTypographyMetricValue(unbound, 'lineHeight', value);
  return nativeTextInspectorMutationResult(node, draft, {
    resizeNode: (record) => {
      const geometry = textGeometry(record);
      return {
        ...record,
        ...geometry,
        localWidth: geometry.width,
        localHeight: geometry.height,
      };
    },
    textContent: (record) => String(record?.text || record?.characters || ''),
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function typographyRenderer() {
  const variables = resolver.getAllVariables();
  return createTypographySectionRenderer({
    state: {
      activeDesignMenu: null,
      designFontFamilySearch: '',
      designFontFamilySearchDirty: false,
      designFontSet: 'ALL',
      designTypeSettingsTab: 'basics',
      designTypeSettingsPath: 'root',
    },
    utils: {
      formatMetric: (value) => String(value),
      clamp: (value, min, max) => Math.min(Math.max(value, min), max),
    },
    escapeHtml,
    figmaIconMarkup: (name) => `<svg data-icon="${name}"></svg>`,
    designSectionMarkup: (id, title, _summary, body, actions) => (
      `<section data-design-section="${id}"><h2>${title}</h2>${actions || ''}${body}</section>`
    ),
    designControlDataAttrs: ({ action, property, min } = {}) => [
      action ? `data-design-action="${action}"` : '',
      property ? `data-design-property="${property}"` : '',
      Number.isFinite(min) ? `data-design-min="${min}"` : '',
    ].filter(Boolean).join(' '),
    designMenuIsOpen: () => false,
    designSelectMenuPopoverMarkup: () => '',
    designInspectorSidePopoverPosition: () => ({ left: 0, top: 0 }),
    isTextDesignSelection: (node) => node?.type === 'TEXT',
    primaryFontFamily: (value) => String(value || '').split(',')[0].trim(),
    fontFamilyCssValue: (value) => String(value || ''),
    fontAvailability: () => ({ installed: true }),
    lineHeightCss: (node) => `${Number(node?.lineHeight) || 0}px`,
    letterSpacingCss: (node) => `${Number(node?.letterSpacing) || 0}px`,
    textFontWeight: (node) => Number(node?.fontWeight) || 400,
    styleNameForRef: () => '',
    styleRefLookupKey: (value) => String(value || ''),
    resolveStyleNode: () => null,
    localStyleNodes: () => [],
    variables,
    variableById: createVariableIdentityMap(variables),
    nodeById,
    variablePickerPopoverPosition: () => ({ left: 0, top: 0 }),
    variableResolvedType: (variable) => variable?.resolvedType,
    designVariableDisplayName: (variable) => variable?.name || '',
    designVariableLeafName: (variable) => String(variable?.name || '').split('/').at(-1) || '',
    designVariableCollectionName: (variable) => resolver.getCollection(variable?.collectionId)?.name || '',
    designVariableValueLabel: (variable) => String(scalar(resolver.resolveValue(variable?.id)) ?? ''),
    designDimensionVariableValueLabel: (variable) => String(scalar(resolver.resolveValue(variable?.id)) ?? ''),
    rgbaToHex: (value) => String(value || ''),
    TEXT_STYLE_PRESETS: [],
    fontFamilyStacks: { Inter: ['Inter'] },
    installedFontFamilies: ['Inter'],
    embeddedFontFamilies: [],
  });
}

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('real iOS Page 1 consumer decodes a scoped 24px line-height variable', () => {
  assert.ok(sourceNode);
  assert.equal(manifest.sourceFile, 'canvas.fig');
  assert.equal(pageById.get(sourceNode.pageId)?.name, 'Page 1');
  assert.deepEqual(
    [sourceNode.id, sourceNode.parentId, sourceNode.type, sourceNode.visible, sourceNode.locked],
    ['1:20382', '1:20380', 'TEXT', true, false],
  );
  assert.deepEqual(
    [sourceNode.text, sourceNode.width, sourceNode.height, sourceNode.fontSize, sourceNode.lineHeight],
    ['Trends over the last 7 days', 346.67, 24, 14, 24],
  );
  assert.equal(sourceNode.textAutoResize, 'HEIGHT');
  assert.equal(lineHeightBinding.value.aliasId, 'c6e7643932ad71ef5b54f1095ee19e9dc87890dd');
  assert.equal(lineHeightVariable.id, '1:11');
  assert.equal(lineHeightVariable.name, 'Line height/text-md');
  assert.equal(lineHeightVariable.resolvedType, 'FLOAT');
  assert.deepEqual(lineHeightVariable.scopes, ['LINE_HEIGHT']);
  assert.equal(typographyCollection.id, '1:7');
  assert.equal(typographyCollection.name, '6. Typography');
  assert.deepEqual(
    typographyCollection.modes.map((mode) => [mode.id, mode.name]),
    [['7403:0', 'Value']],
  );
  assert.equal(scalar(resolver.resolveValue(lineHeightVariable.id)), 24);
});

test('Canvas materialization and Typography Inspector consume the same bound 24px value', () => {
  const materialized = materialize(sourceNode);
  assert.equal(materialized.lineHeight, 24);
  assert.equal(materialized.lineHeightUnit, 'PIXELS');
  assert.equal(materialized.lineHeightPx, 24);
  assert.equal(materialized.height, 24);
  assert.equal(materialized.localHeight, 24);
  assert.deepEqual(materialized.variableBindings, sourceNode.variableBindings);

  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  try {
    const markup = typographyRenderer().designTypographySectionMarkup(materialized);
    assert.match(markup, /data-design-property="lineHeight"[^>]*data-design-min="0"/);
    assert.match(markup, /value="24" aria-label="Line height"/);
    assert.match(
      markup,
      /design-typography-metric-variable-button is-bound[^>]*data-design-menu-trigger="typography-lineHeight-variable"/,
    );
  } finally {
    globalThis.window = previousWindow;
  }
});

test('stale reload and realtime-shaped records rematerialize line-height geometry, not only the Inspector scalar', () => {
  const stale = {
    ...structuredClone(sourceNode),
    height: 18,
    localHeight: 18,
    lineHeight: 18,
    lineHeightPx: 18,
  };
  const materialized = materialize(stale);
  assert.equal(materialized.lineHeight, 24);
  assert.equal(materialized.lineHeightPx, 24);
  assert.equal(materialized.height, 24);
  assert.equal(materialized.localHeight, 24);
  assert.equal(stale.lineHeight, 18);
  assert.equal(stale.height, 18);
  assert.deepEqual(materialized.variableBindings, sourceNode.variableBindings);
});

test('direct 30px edit detaches only LINE_HEIGHT and updates auto-height in the same mutation', () => {
  const edited = directlyEditedLineHeight(sourceNode, 30);
  const retainedFields = sourceNode.variableBindings
    .filter((binding) => binding.field !== 'LINE_HEIGHT')
    .map((binding) => binding.field);

  assert.equal(typographyVariableBindingForProperty(sourceNode, 'lineHeight')?.aliasId, lineHeightVariable.key);
  assert.equal(typographyVariableBindingForProperty(edited, 'lineHeight'), null);
  assert.deepEqual(edited.variableBindings.map((binding) => binding.field), retainedFields);
  assert.equal(edited.lineHeight, 30);
  assert.equal(edited.lineHeightPx, 30);
  assert.equal(edited.height, 30);
  assert.equal(edited.localHeight, 30);
  assert.equal(edited.width, sourceNode.width);
  assert.equal(edited.localWidth, sourceNode.localWidth);
  assert.deepEqual(edited.fillStyleRef, sourceNode.fillStyleRef);
});

test('detach, undo, redo, and JSON reload keep binding ownership and geometry deterministic', () => {
  const baseline = structuredClone(sourceNode);
  const detached = directlyEditedLineHeight(baseline, 30);
  const history = [baseline, detached].map((node) => structuredClone(node));

  const afterDetach = materialize(history[1]);
  assert.equal(afterDetach.lineHeight, 30);
  assert.equal(afterDetach.height, 30);
  assert.equal(typographyVariableBindingForProperty(afterDetach, 'lineHeight'), null);

  const undo = materialize(history[0]);
  assert.equal(undo.lineHeight, 24);
  assert.equal(undo.height, 24);
  assert.equal(typographyVariableBindingForProperty(undo, 'lineHeight')?.aliasId, lineHeightVariable.key);

  const redo = materialize(history[1]);
  assert.equal(redo.lineHeight, 30);
  assert.equal(redo.height, 30);
  assert.equal(typographyVariableBindingForProperty(redo, 'lineHeight'), null);

  const reloaded = materialize(JSON.parse(JSON.stringify(redo)));
  assert.equal(reloaded.lineHeight, 30);
  assert.equal(reloaded.height, 30);
  assert.equal(typographyVariableBindingForProperty(reloaded, 'lineHeight'), null);
  assert.deepEqual(
    reloaded.variableBindings.map((binding) => binding.field),
    ['PARAGRAPH_SPACING', 'FONT_FAMILY', 'FONT_STYLE'],
  );
});

test('shared text mutation lifecycle owns same-frame Canvas, history, realtime, persistence, and restore', () => {
  const resolveSource = sourceBetween(
    'function resolveNodeVariableBindings',
    'function resolveNodeVariablePaints',
  );
  assert.match(resolveSource, /resolveVariableBoundNode\(node, modeMap/);
  assert.match(resolveSource, /resolveTextGeometry: \(resolvedNode, context\)/);
  assert.match(resolveSource, /nativeDocumentTextResizeMetrics\(/);

  const commitSource = sourceBetween(
    'async function commitNumericScrubValue',
    'function designInlineFieldLiveCommitKind',
  );
  assert.match(
    commitSource,
    /property === 'lineHeight'[\s\S]*?nodeWithoutTypographyVariableBindings\(node, property\)[\s\S]*?nodeWithTypographyMetricValue/,
  );
  assert.match(commitSource, /typographyMutationKindForProperty\(property\)/);

  const selectedCommitSource = sourceBetween(
    'function commitSelectedNodeMutation',
    'function layoutGuideEntriesForNodeWithWorldRect',
  );
  assert.match(selectedCommitSource, /textNodeWithInspectorMutationAutoSize\(node, mutator\(node\)\)/);
  assert.match(selectedCommitSource, /updateSelectedNodeInteractive\(mutation/);
  assert.match(selectedCommitSource, /persistLocalScene\(\)/);

  const interactiveSource = viewerFunctionSource(viewerSource, 'updateSelectedNodeInteractive');
  assert.match(interactiveSource, /pushLocalHistorySnapshot\(/);
  assert.match(interactiveSource, /syncSelectedNodeFast\(/);
  assert.match(interactiveSource, /scheduleInspectorMutationRefresh\(/);

  assert.match(
    viewerSource,
    /function syncNodeRecord\([\s\S]*?mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/,
  );
  const restoreSource = sourceBetween(
    'function restoreLocalHistorySnapshot',
    'function undoLocalHistory',
  );
  assert.match(restoreSource, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(restoreSource, /persistLocalScene\(\)/);
  assert.match(restoreSource, /renderSidebarPanel\(\)/);
  assert.match(restoreSource, /renderInspector\(\)/);
  assert.match(restoreSource, /renderCanvas\(false,/);

  const realtimeSource = sourceBetween(
    'function applyRealtimeNodeSnapshot',
    'function applyRealtimeNodeEntry',
  );
  assert.match(realtimeSource, /clearDerivedNodeCaches\(\)/);
  assert.match(realtimeSource, /sceneGraphView = null/);
});

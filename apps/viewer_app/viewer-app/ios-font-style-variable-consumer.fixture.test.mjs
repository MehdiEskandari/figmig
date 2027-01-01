import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { variableBindingAliasIdForField } from '../data/variable-binding-records.js';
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
  nodeWithFontStyle,
} from './typography-mutation-utils.js';
import {
  nativeTextInspectorMutationResult,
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
const sourceNode = nodeById.get('1:20488');
const resolver = createVariableResolver(manifest);
const fontStyleBinding = sourceNode?.variableBindings?.find(
  (binding) => binding.field === 'FONT_STYLE',
);
const fontStyleAliasId = variableBindingAliasIdForField(sourceNode, 'FONT_STYLE');
const fontStyleVariable = resolver.getVariable(fontStyleAliasId);
const typographyCollection = resolver.getCollection(fontStyleVariable?.collectionId);

function resolvedString(value) {
  if (typeof value === 'string') return value;
  if (typeof value?.stringValue === 'string') return value.stringValue;
  return '';
}

function deterministicTextGeometry(node) {
  return {
    // The bound 600-weight branch is pinned to this real node's decoded box.
    // The alternate width only proves that the shared auto-width owner receives
    // the direct-edit metric change; it is not a browser-derived Figma metric.
    width: Number(node?.fontWeight) >= 600 ? sourceNode.width : 105,
    height: sourceNode.height,
    lineHeightPx: sourceNode.lineHeight,
  };
}

function materialize(node) {
  return resolveVariableBoundNode(node, new Map(), {
    resolveAlias: (variableId, modes) => resolver.resolveValue(variableId, modes),
    resolveTextGeometry: deterministicTextGeometry,
  });
}

function directlyEditedFontStyle(node, value) {
  const unbound = nodeWithoutTypographyVariableBindings(node, 'fontStyle');
  const draft = nodeWithFontStyle(unbound, value);
  return nativeTextInspectorMutationResult(node, draft, {
    resizeNode: (record) => {
      const geometry = deterministicTextGeometry(record);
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
    designVariableValueLabel: (variable) => resolvedString(resolver.resolveValue(variable?.id)),
    designDimensionVariableValueLabel: () => '',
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

test('real iOS auto-width consumer decodes a nested FONT_STYLE String alias', () => {
  const fontStyleConsumers = manifest.nodes.filter((node) => (
    node.variableBindings?.some((binding) => binding.field === 'FONT_STYLE')
  ));
  const visibleUnlockedConsumers = fontStyleConsumers.filter((node) => (
    node.visible !== false && node.locked !== true
  ));

  assert.equal(fontStyleConsumers.length, 46);
  assert.equal(visibleUnlockedConsumers.length, 30);
  assert.ok(sourceNode);
  assert.equal(pageById.get(sourceNode.pageId)?.name, 'Page 1');
  assert.deepEqual(
    [sourceNode.id, sourceNode.parentId, sourceNode.type, sourceNode.visible, sourceNode.locked],
    ['1:20488', '1:20487', 'TEXT', true, false],
  );
  assert.deepEqual(
    [
      sourceNode.text,
      sourceNode.width,
      sourceNode.height,
      sourceNode.textAutoResize,
      sourceNode.fontFamily,
      sourceNode.fontStyle,
      sourceNode.fontWeight,
    ],
    ['Alex Smith', 115, 20, 'WIDTH_AND_HEIGHT', 'Inter', 'Semi Bold', 600],
  );
  assert.equal(sourceNode.textLineWidth, 114.15);
  assert.equal(fontStyleBinding.value.type, 'FONT_STYLE');
  assert.equal(fontStyleBinding.value.fontStyle.type, 'ALIAS');
  assert.equal(fontStyleAliasId, 'afa403ad90838164ad2611237179da40df2ae0ca');
  assert.equal(fontStyleVariable.id, '1:40');
  assert.equal(fontStyleVariable.name, 'Font weight/semibold');
  assert.equal(fontStyleVariable.resolvedType, 'STRING');
  assert.deepEqual(fontStyleVariable.scopes, ['FONT_STYLE']);
  assert.equal(typographyCollection.id, '1:7');
  assert.equal(typographyCollection.name, '6. Typography');
  assert.deepEqual(
    typographyCollection.modes.map((mode) => [mode.id, mode.name]),
    [['7403:0', 'Value']],
  );
  assert.equal(resolvedString(resolver.resolveValue(fontStyleVariable.id)), 'Semibold');
});

test('Canvas materialization and Typography Inspector consume the same nested alias', () => {
  const stale = {
    ...structuredClone(sourceNode),
    fontStyle: 'Regular',
    fontWeight: 400,
    width: 105,
    localWidth: 105,
  };
  const materialized = materialize(stale);

  assert.equal(materialized.fontStyle, 'Semibold');
  assert.equal(materialized.fontWeight, 600);
  assert.equal(materialized.width, 115);
  assert.equal(materialized.localWidth, 115);
  assert.deepEqual(materialized.variableBindings, sourceNode.variableBindings);

  const binding = typographyVariableBindingForProperty(materialized, 'fontStyle');
  assert.equal(binding?.aliasId, fontStyleVariable.key);
  assert.equal(binding?.resolvedType, 'STRING');

  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  try {
    const markup = typographyRenderer().designTypographySectionMarkup(materialized);
    assert.match(markup, /class="design-typography-style-text">Font weight\/semibold<\/span>/);
    assert.match(
      markup,
      /data-design-menu-trigger="typography-font-style" data-design-menu-id="typography-font-style-variable" data-design-font-style-variable-trigger="true"/,
    );
    assert.doesNotMatch(markup, /class="design-typography-style-text">Regular<\/span>/);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('direct style edit detaches only FONT_STYLE and survives undo, redo, reload, and stale ingress', () => {
  const baseline = materialize(structuredClone(sourceNode));
  const detached = directlyEditedFontStyle(baseline, 'Regular');
  const retainedFields = sourceNode.variableBindings
    .filter((binding) => binding.field !== 'FONT_STYLE')
    .map((binding) => binding.field);

  assert.equal(typographyVariableBindingForProperty(baseline, 'fontStyle')?.aliasId, fontStyleVariable.key);
  assert.equal(typographyVariableBindingForProperty(detached, 'fontStyle'), null);
  assert.deepEqual(detached.variableBindings.map((binding) => binding.field), retainedFields);
  assert.equal(detached.fontStyle, 'Regular');
  assert.equal(detached.fontWeight, 400);
  assert.equal(detached.width, 105);
  assert.equal(detached.localWidth, 105);
  assert.equal(detached.height, 20);
  assert.equal(detached.localHeight, 20);
  assert.equal(detached.text, sourceNode.text);
  assert.deepEqual(detached.fillStyleRef, sourceNode.fillStyleRef);
  assert.deepEqual(detached.textStyleRef, sourceNode.textStyleRef);

  const undo = materialize(structuredClone(baseline));
  assert.equal(undo.fontStyle, 'Semibold');
  assert.equal(undo.fontWeight, 600);
  assert.equal(undo.width, 115);
  assert.equal(typographyVariableBindingForProperty(undo, 'fontStyle')?.aliasId, fontStyleVariable.key);

  const redo = materialize(structuredClone(detached));
  assert.equal(redo.fontStyle, 'Regular');
  assert.equal(redo.fontWeight, 400);
  assert.equal(redo.width, 105);
  assert.equal(typographyVariableBindingForProperty(redo, 'fontStyle'), null);

  const reloaded = materialize(JSON.parse(JSON.stringify(redo)));
  assert.equal(reloaded.fontStyle, 'Regular');
  assert.equal(reloaded.fontWeight, 400);
  assert.equal(reloaded.width, 105);
  assert.equal(typographyVariableBindingForProperty(reloaded, 'fontStyle'), null);
  assert.deepEqual(reloaded.variableBindings.map((binding) => binding.field), retainedFields);

  const staleInbound = materialize({
    ...structuredClone(sourceNode),
    fontStyle: 'Regular',
    fontWeight: 400,
    width: 105,
    localWidth: 105,
  });
  assert.equal(staleInbound.fontStyle, 'Semibold');
  assert.equal(staleInbound.fontWeight, 600);
  assert.equal(staleInbound.width, 115);
});

test('shared text owner connects resolver, Canvas weight, direct detach, history, realtime, and restore', () => {
  const resolveSource = sourceBetween(
    'function resolveNodeVariableBindings',
    'function resolveNodeVariablePaints',
  );
  assert.match(resolveSource, /resolveVariableBoundNode\(node, modeMap/);
  assert.match(resolveSource, /resolveTextGeometry: \(resolvedNode, context\)/);
  assert.match(resolveSource, /nativeDocumentTextResizeMetrics\(/);

  const fontWeightSource = sourceBetween(
    'function textFontWeight',
    'function textFontStyle',
  );
  assert.match(fontWeightSource, /const explicitWeight = Number\(node\?\.fontWeight\)/);
  assert.match(fontWeightSource, /return Math\.max\(explicitWeight, 100\)/);

  const choiceSource = sourceBetween(
    'function setNodeChoice',
    'function createDefaultLayoutGuide',
  );
  assert.match(
    choiceSource,
    /action === 'set-font-style'[\s\S]*?nodeWithFontStyle\(nodeWithoutFontStyleVariableBinding\(node\), value\)/,
  );
  assert.match(choiceSource, /action === 'set-font-style'[\s\S]*?\? 'text'/);

  const detachSource = sourceBetween(
    'function nodeWithoutFontStyleVariableBinding',
    'function textVariableBindingTargetNode',
  );
  assert.match(detachSource, /nodeWithoutVariableBindingFields\(node, \['FONT_STYLE'\]\)/);
  assert.match(detachSource, /delete nextNode\.fontStyleVariableId/);
  assert.match(detachSource, /delete nextNode\.boundFontStyleVariableId/);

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

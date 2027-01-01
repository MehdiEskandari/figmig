import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  nodeWithoutVariableBindingFields,
} from '../data/variable-binding-records.js';
import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import {
  resolveActiveVariableModes,
  resolveInheritedVariableModes,
} from '../data/variable-mode-resolution.js';
import {
  createVariableIdentityMap,
  createVariableResolver,
} from '../data/variable-resolver.js';
import {
  layoutVariableBindingForProperty,
  layoutVariableFieldsForProperty,
} from '../inspector/layout-variable-binding-utils.js';
import { createAppearanceTestPresentation, renderAppearanceSnapshot, renderAppearanceMenuSnapshot } from '../inspector/inspector-appearance-react-test-support.mjs';
import { createInspectorAppearanceNativeCommands } from './inspector-appearance-native-commands.js';
import { createLayoutTestPresentation, renderLayoutSnapshot } from '../inspector/inspector-layout-react-test-support.mjs';
import { createInspectorLayoutRecordCommand } from './inspector-layout-record-command.js';
import { nativeLayoutVariableMutators } from './inspector-layout-native-test-support.mjs';
import {
  variableModeEntriesWithOverride, variableModeOverrideRequiresAutoLayoutReflow,
} from './variable-mode-override.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/5e42cb9aee234f6b92844c7c31305ef3/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const sourceNodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const pageById = new Map(manifest.pages.map((page) => [page.id, page]));
const childrenById = new Map();
for (const node of manifest.nodes) {
  if (!node?.parentId) continue;
  childrenById.set(node.parentId, [
    ...(childrenById.get(node.parentId) || []),
    node.id,
  ]);
}

const sourceNode = sourceNodeById.get('5048:41750');
const webModeOwner = sourceNodeById.get('4969:7694');
const sourceMaster = sourceNodeById.get('3232:29657');
const sourceLogo = sourceNodeById.get('4983:35603');
const resolver = createVariableResolver(manifest);
const collection = resolver.getCollection('3201:19275');
const paddingVariable = resolver.getVariable('3229:29517');

globalThis.window = { innerWidth: 1600, innerHeight: 900 };

function nodeMapWith(...records) {
  const result = new Map(sourceNodeById);
  for (const record of records) {
    if (record?.id) result.set(record.id, record);
  }
  return result;
}

function activeModes(node, nodeById = sourceNodeById) {
  return resolveActiveVariableModes(node, { nodeById, pageById });
}

function materialize(node, nodeById = sourceNodeById) {
  const modes = activeModes(node, nodeById);
  return resolveVariableBoundNode(node, modes, {
    resolveAlias: (variableId, activeModeMap) => (
      resolver.resolveValue(variableId, activeModeMap)
    ),
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function scalar(value) {
  if (Number.isFinite(Number(value?.numberValue))) return Number(value.numberValue);
  if (Number.isFinite(Number(value))) return Number(value);
  return null;
}

function fixtureLayoutPresentation() {
  const variables = resolver.getAllVariables();
  return createLayoutTestPresentation({
    nodeById: sourceNodeById, childrenById: childrenById,
    variableById: createVariableIdentityMap(variables),
    getVariables: () => variables, getVariableLibraries: () => manifest.variableLibraries || [],
    variableResolvedType: variable => variable?.resolvedType,
    variableDisplayName: variable => variable?.name || '',
    variableLeafName: variable => variable?.name || '',
    variableCollectionName: variable => resolver.getCollection(variable?.collectionId)?.name || '',
    variableValueLabel: variable => String(scalar(resolver.resolveValue(variable?.id)) ?? ''),
    dimensionVariableValueLabel: (variable, node) => String(scalar(resolver.resolveValue(variable?.id, activeModes(node))) ?? ''),
  });
}

function fixtureAppearanceRenderer() {
  return createAppearanceTestPresentation({
    nodeById: sourceNodeById, childrenById,
    variableById: createVariableIdentityMap(resolver.getAllVariables()),
    variableCollectionById: new Map(resolver.getAllCollections().map(entry => [entry.id, entry])),
    activeVariableModesForNode: activeModes,
    inheritedVariableModesForNode: node => resolveInheritedVariableModes(node, { nodeById: sourceNodeById, pageById }),
  });
}

test('real instance inherits Web mode and resolves horizontal padding to 120', () => {
  assert.ok(sourceNode);
  assert.ok(webModeOwner);
  assert.equal(manifest.sourceFile, "Figma's Variables Design System_Preview (Community).fig");
  assert.equal(sourceNode.pageId, '3154:3508');
  assert.equal(pageById.get(sourceNode.pageId)?.name, ' 🔁 Boolean');
  assert.equal(sourceNode.name, 'Menu/ Nav Top');
  assert.equal(sourceNode.type, 'INSTANCE');
  assert.equal(sourceNode.parentId, webModeOwner.id);
  assert.deepEqual(sourceNode.variableModeBySet, undefined);
  assert.deepEqual(webModeOwner.variableModeBySet, [
    { setId: '3148:30', modeId: '3160:5' },
    { setId: '3150:860', modeId: '3150:1' },
    { setId: collection.id, modeId: '3229:10' },
  ]);

  const horizontal = layoutVariableBindingForProperty(sourceNode, 'horizontal');
  assert.equal(horizontal?.aliasId, paddingVariable.id);
  assert.deepEqual(horizontal?.fields, [
    'STACK_PADDING_LEFT',
    'STACK_PADDING_RIGHT',
  ]);
  assert.deepEqual(
    collection.modes.map((mode) => [mode.id, mode.name]),
    [
      ['3201:7', 'Mobile'],
      ['3201:8', 'iPad'],
      ['3229:10', 'Web'],
    ],
  );
  assert.equal(paddingVariable.name, 'Screen Size/Screen Padding/Padding');
  assert.deepEqual(paddingVariable.scopes, ['GAP']);
  assert.deepEqual(
    paddingVariable.values.map((entry) => [
      entry.modeId,
      entry.value.numberValue,
    ]),
    [
      ['3201:7', 20],
      ['3201:8', 50],
      ['3229:10', 120],
    ],
  );

  const modes = activeModes(sourceNode);
  assert.equal(modes.get(collection.id), '3229:10');
  assert.equal(
    resolveInheritedVariableModes(sourceNode, {
      nodeById: sourceNodeById,
      pageById,
    }).get(collection.id),
    '3229:10',
  );
  const resolved = materialize(sourceNode);
  assert.equal(resolved.paddingLeft, 120);
  assert.equal(resolved.paddingRight, 120);
  assert.deepEqual(resolved.variableBindings, sourceNode.variableBindings);
});

test('removing the ancestor override falls back to Mobile 20 without losing aliases', () => {
  const inheritedOwner = {
    ...webModeOwner,
    variableModeBySet: variableModeEntriesWithOverride(
      webModeOwner.variableModeBySet,
      collection.id,
      'INHERIT',
    ),
  };
  const inheritedNodeById = nodeMapWith(inheritedOwner);
  assert.equal(activeModes(sourceNode, inheritedNodeById).has(collection.id), false);
  assert.equal(resolver.getDefaultMode(collection.id)?.id, '3201:7');

  const mobile = materialize(sourceNode, inheritedNodeById);
  assert.equal(mobile.paddingLeft, 20);
  assert.equal(mobile.paddingRight, 20);
  assert.equal(mobile.width, 375);
  assert.deepEqual(mobile.variableBindings, sourceNode.variableBindings);

  const ipadOwner = {
    ...webModeOwner,
    variableModeBySet: variableModeEntriesWithOverride(
      webModeOwner.variableModeBySet,
      collection.id,
      '3201:8',
    ),
  };
  const ipad = materialize(sourceNode, nodeMapWith(ipadOwner));
  assert.equal(ipad.paddingLeft, 50);
  assert.equal(ipad.paddingRight, 50);
  assert.equal(ipad.width, 744);
});

test('Layout Inspector exposes the inherited resolved padding and pair detach', () => {
  const resolved = materialize(sourceNode);
  const snapshot = fixtureLayoutPresentation().read({ node: resolved });
  const field = snapshot.fields.find(field => field.id === 'horizontal');
  assert.deepEqual(field.binding, { id: '3229:29517', name: 'Screen Size/Screen Padding/Padding', value: '120', detachable: true });
  assert.equal(field.variable, 'horizontal');
  const markup = renderLayoutSnapshot(snapshot);
  assert.match(markup, /aria-label="Horizontal padding: 120\. Bound to Screen Size\/Screen Padding\/Padding"/);
  assert.match(markup, /aria-label="Detach variable"/);
});

test('Appearance reports Auto Web on the consumer and explicit Web on its owner', () => {
  const appearance = fixtureAppearanceRenderer();
  const consumerMarkup = renderAppearanceSnapshot(appearance.read({ active: true, editable: true, node: materialize(sourceNode) }));
  const ownerMarkup = renderAppearanceSnapshot(appearance.read({ active: true, editable: true, node: webModeOwner }));

  assert.match(consumerMarkup, />Theme \[ Screen Sizes \]</);
  assert.match(consumerMarkup, /aria-label="Auto \(Web\)"/);
  assert.match(ownerMarkup, />Theme \[ Screen Sizes \]</);
  assert.match(ownerMarkup, /aria-label="Web"/);
  assert.match(
    ownerMarkup,
    /class="design-appearance-variable-mode-remove"[^>]*aria-label="Remove"/,
  );
});

test('horizontal detach materializes 120, preserves unrelated bindings, and reloads', () => {
  const resolved = materialize(sourceNode);
  const detached = {
    ...nodeWithoutVariableBindingFields(sourceNode, [
      'STACK_PADDING_LEFT',
      'STACK_PADDING_RIGHT',
    ]),
    paddingLeft: resolved.paddingLeft,
    paddingRight: resolved.paddingRight,
  };

  assert.equal(detached.paddingLeft, 120);
  assert.equal(detached.paddingRight, 120);
  assert.equal(layoutVariableBindingForProperty(detached, 'horizontal'), null);
  assert.equal(
    layoutVariableBindingForProperty(detached, 'width')?.aliasId,
    '3201:19276',
  );
  assert.equal(
    layoutVariableBindingForProperty(detached, 'height')?.aliasId,
    '3207:26666',
  );

  const reloadedOwner = JSON.parse(JSON.stringify(webModeOwner));
  const reloadedSource = JSON.parse(JSON.stringify(sourceNode));
  const reloadedDetached = JSON.parse(JSON.stringify(detached));
  assert.equal(
    materialize(reloadedSource, nodeMapWith(reloadedOwner, reloadedSource)).paddingLeft,
    120,
  );
  assert.equal(reloadedDetached.paddingLeft, 120);
  assert.equal(layoutVariableBindingForProperty(reloadedDetached, 'horizontal'), null);
});

test('render ingress resolves inherited modes before transient instance reflow and visibility filtering', () => {
  const collectStart = viewerSource.indexOf('function collectRenderableDocumentNodes(page, documentNodes = [])');
  const collectEnd = viewerSource.indexOf('function collectPageRenderableNodes(page)', collectStart);
  const materializeStart = viewerSource.indexOf('function materializeSymbolTree(');
  const materializeEnd = viewerSource.indexOf(
    'const prototypePlaybackScrollOffsets',
    materializeStart,
  );
  assert.ok(collectStart >= 0 && collectEnd > collectStart);
  assert.ok(materializeStart >= 0 && materializeEnd > materializeStart);

  const collectSource = viewerSource.slice(collectStart, collectEnd);
  const materializeSource = viewerSource.slice(materializeStart, materializeEnd);
  assert.match(collectSource, /materializeSymbolTree\(\s*node,\s*node\.symbolId/);
  assert.match(collectSource, /resolveNodeVariablePaints\(candidate\)/);
  assert.match(collectSource, /nodeEffectivelyVisible\(resolvedCandidate\)/);
  assert.match(materializeSource, /clone = resolveNodeVariablePaints\(clone\)/);
  assert.match(materializeSource, /materializedVariableLayoutImpact\(/);
  assert.match(
    materializeSource,
    /const effectivelyVisible = \([\s\S]*nodeEffectivelyVisible\(clone\)[\s\S]*if \(!effectivelyVisible\)/,
  );
  assert.match(materializeSource, /reflowMaterializedVariableLayouts\(/);
  const variableResolutionIndex = materializeSource.indexOf(
    'clone = resolveNodeVariablePaints(clone)',
  );
  const layoutImpactIndex = materializeSource.indexOf(
    'materializedVariableLayoutImpact(',
  );
  const visibilityIndex = materializeSource.indexOf('const effectivelyVisible = (');
  const reflowIndex = materializeSource.indexOf(
    'reflowMaterializedVariableLayouts(',
  );
  assert.ok(
    variableResolutionIndex < layoutImpactIndex,
  );
  assert.ok(
    layoutImpactIndex < visibilityIndex,
  );
  assert.ok(
    visibilityIndex < reflowIndex,
  );

  // This fixture was decoded in Web mode: its first master child starts at
  // the same 120px inset as the resolved Web padding. Mobile resolves 20px,
  // so the transient instance branch must reflow rather than retain this
  // decoded offset.
  assert.equal(sourceLogo.x - sourceMaster.x, 120);
  const inheritedOwner = {
    ...webModeOwner,
    variableModeBySet: variableModeEntriesWithOverride(
      webModeOwner.variableModeBySet,
      collection.id,
      'INHERIT',
    ),
  };
  assert.equal(materialize(sourceNode, nodeMapWith(inheritedOwner)).paddingLeft, 20);
});

test('mode and detach commits use normal history, realtime, and persistence owners', () => {
  const mode = createInspectorAppearanceNativeCommands({ blendModes: [],
    modeEntriesWithOverride: variableModeEntriesWithOverride, modeRequiresReflow: variableModeOverrideRequiresAutoLayoutReflow,
    resolveActiveModes: activeModes, resolveNodeBindings: materialize,
  }).record({ kind: 'variable-mode', collectionId: collection.id, modeId: '3201:1' }, { nodes: [sourceNode] });
  assert.equal(mode.options.kind, 'variable-mode');
  assert.equal(mode.options.historyDomain, 'inspector-appearance');
  assert.equal(mode.options.reflowAutoLayout, true);
  assert.equal(mode.options.directAutoLayoutReflow, true);
  assert.equal(mode.options.reflowAutoLayoutAncestors, false);
  assert.deepEqual(mode.stage(sourceNode).variableModeBySet,
    variableModeEntriesWithOverride(sourceNode.variableModeBySet, collection.id, '3201:1'));
  assert.match(viewerSource, /function applyInspectorAppearanceValue[\s\S]*?syncInspectorSelectionRecordsFast\(plan\.documentRecords, plan\.localRecords, metadata\)/);
  assert.match(viewerSource, /function finishInspectorAppearance[\s\S]*?persistLocalScene/);
  const interactiveStart = viewerSource.indexOf(
    'function updateSelectedNodeInteractive(',
  );
  const interactiveEnd = viewerSource.indexOf('\n    function ', interactiveStart + 10);
  const previewStart = viewerSource.indexOf(
    'function renderInteractiveInspectorPreviewNode(',
  );
  const previewEnd = viewerSource.indexOf(
    'function renderInteractiveInspectorPreviewLayer(',
    previewStart,
  );
  const restoreStart = viewerSource.indexOf(
    'function restoreLocalHistorySnapshot(',
  );
  const restoreEnd = viewerSource.indexOf(
    'function undoLocalHistory()',
    restoreStart,
  );
  const realtimeStart = viewerSource.indexOf(
    'function applyRealtimeNodeSnapshot(',
  );
  const realtimeEnd = viewerSource.indexOf(
    'function handleRealtimeMutationsAcknowledged(',
    realtimeStart,
  );
  assert.ok(interactiveStart >= 0 && interactiveEnd > interactiveStart);
  assert.ok(previewStart >= 0 && previewEnd > previewStart);
  assert.ok(restoreStart >= 0 && restoreEnd > restoreStart);
  assert.ok(realtimeStart >= 0 && realtimeEnd > realtimeStart);
  const interactiveSource = viewerSource.slice(interactiveStart, interactiveEnd);
  const previewSource = viewerSource.slice(previewStart, previewEnd);
  const restoreSource = viewerSource.slice(restoreStart, restoreEnd);
  const realtimeSource = viewerSource.slice(realtimeStart, realtimeEnd);
  const native = nativeLayoutVariableMutators();
  const command = createInspectorLayoutRecordCommand({
    ...native, variableFields: layoutVariableFieldsForProperty,
    variableBinding: layoutVariableBindingForProperty,
    readVariable: id => resolver.getVariable(id), variableType: variable => variable.resolvedType,
    resolveVariable: (binding, modes) => scalar(resolver.resolveValue(binding?.value?.aliasId, modes)),
    variableModes: activeModes,
  })({ kind: 'variable', property: 'horizontal', id: null });
  const resolved = materialize(sourceNode), detached = command.mutate(resolved);
  assert.equal(detached.paddingLeft, 120); assert.equal(detached.paddingRight, 120);
  assert.equal(layoutVariableBindingForProperty(detached, 'horizontal'), null);
  assert.deepEqual(detached.variableBindings, resolved.variableBindings.filter(binding => !['STACK_PADDING_LEFT', 'STACK_PADDING_RIGHT'].includes(binding.field)));
  assert.equal(command.options.reflowAutoLayout, true);
  assert.equal(command.options.directAutoLayoutReflow, true);
  assert.equal(command.options.reflowAutoLayoutAncestors, false);


  assert.match(
    viewerSource,
    /function updateSelectedNodeInteractive\([\s\S]*?pushLocalHistorySnapshot\([\s\S]*?syncSelectedNodeFast/,
  );
  assert.match(
    viewerSource,
    /function syncNodeRecord\([\s\S]*?mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/,
  );
  assert.match(
    viewerSource,
    /function applyRealtimeNodeEntry\([\s\S]*?syncNodeRecord\(nextNode\.id, nextNode\)/,
  );
  assert.match(
    viewerSource,
    /function commitSelectedNodeMutation\([\s\S]*?if \(nextInteractiveNode && options\.interactive !== true[\s\S]*?persistLocalScene\(\)/,
  );
  assert.match(interactiveSource, /syncSelectedNodeFast\(\(\) => draft/);
  assert.match(interactiveSource, /renderInteractiveInspectorPreviewLayer\(\)/);
  assert.match(interactiveSource, /scheduleInspectorMutationRefresh\(/);
  assert.match(previewSource, /kind === 'variable-mode'/);
  assert.match(previewSource, /buildPageRenderableDocumentSceneNodes\(page\)/);
  assert.match(previewSource, /sceneNodeBelongsToPreviewBranch\(/);
  assert.match(restoreSource, /clearDerivedNodeCaches\(\)/);
  assert.match(restoreSource, /renderSidebarPanel\(\)/);
  assert.match(restoreSource, /renderCanvas\(false/);
  assert.match(realtimeSource, /applyRealtimeNodeEntry\(key, value\)/);
  assert.match(realtimeSource, /clearDerivedNodeCaches\(\)/);
});

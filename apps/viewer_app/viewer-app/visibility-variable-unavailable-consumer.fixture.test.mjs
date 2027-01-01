import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { resolveVariableBoundNode, variableBindingScalar } from '../data/variable-consumption.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import {
  createVariableCollectionIdentityMap,
  createVariableIdentityMap,
  createVariableResolver,
} from '../data/variable-resolver.js';
import { createAppearanceTestPresentation, renderAppearanceSnapshot, renderAppearanceMenuSnapshot } from '../inspector/inspector-appearance-react-test-support.mjs';
import { createInspectorAppearanceNativeCommands } from './inspector-appearance-native-commands.js';
import { nodeWithoutAppearanceVariableBindings } from '../inspector/appearance-variable-binding-utils.js';
import { createInspectorAppearanceVisibilityCatalog } from './inspector-appearance-visibility-catalog.js';
import { variableModeEntriesWithOverride } from './variable-mode-override.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/5e42cb9aee234f6b92844c7c31305ef3/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const pageById = new Map(manifest.pages.map((page) => [page.id, page]));
const resolver = createVariableResolver(manifest);
const variables = resolver.getAllVariables();
const collections = resolver.getAllCollections();
const variableById = createVariableIdentityMap(variables);
const variableCollectionById = createVariableCollectionIdentityMap(collections);
const sourceNode = nodeById.get('1311:4336');
const visibilityVariable = variableById.get('3169:5268');

function activeModes(node) {
  return resolveActiveVariableModes(node, { nodeById, pageById });
}

function materialize(node) {
  const modes = activeModes(node);
  return resolveVariableBoundNode(node, modes, {
    resolveAlias: (variableId, activeModeMap) => resolver.resolveValue(variableId, activeModeMap),
  });
}

function appearanceRenderer() {
  return createAppearanceTestPresentation({ nodeById, variableById, variableCollectionById,
    activeVariableModesForNode: activeModes, inheritedVariableModesForNode: () => new Map() });
}
function appearanceMarkup(node) {
  return renderAppearanceSnapshot(appearanceRenderer().read({ active: true, node, editable: true }));
}
function nativeCommands() {
  return createInspectorAppearanceNativeCommands({ blendModes: [], activeVariableModes: activeModes,
    resolveBindingScalar: (binding, modes) => variableBindingScalar(binding, modes,
      (id, active) => resolver.resolveValue(id, active)),
  });
}

function visibilityPicker(node) {
  return createInspectorAppearanceVisibilityCatalog({ getVariables: () => variables,
    getCollections: () => collections, variableById }).read({ active: true, editable: true,
      visibilityVariableAvailable: true, node });
}

test('real Overview Toggle retains its unavailable Boolean binding identity', () => {
  assert.equal(manifest.sourceFile, "Figma's Variables Design System_Preview (Community).fig");
  assert.ok(sourceNode);
  assert.equal(pageById.get(sourceNode.pageId)?.name, '🔍 Styles, Variables & Components Overview');
  assert.equal(sourceNode.name, 'Toggle');
  assert.deepEqual(sourceNode.variableBindings, [{
    field: 'VISIBLE',
    value: {
      type: 'ALIAS',
      resolvedType: 'BOOLEAN',
      aliasId: '3169:5268',
    },
  }]);
  assert.equal(visibilityVariable.name, 'Controls/ToggleButton');
  assert.equal(visibilityVariable.resolvedType, 'BOOLEAN');
  assert.equal(visibilityVariable.isSoftDeleted, true);
});

test('Light and Dark modes atomically resolve visible and hidden Appearance states', () => {
  const light = materialize(sourceNode);
  assert.equal(light.visible, true);
  assert.match(appearanceMarkup(light), /Hide · Bound to Controls\/ToggleButton/);

  const darkSource = {
    ...sourceNode,
    variableModeBySet: variableModeEntriesWithOverride(
      sourceNode.variableModeBySet,
      '3150:860',
      '3170:2',
    ),
  };
  const dark = materialize(darkSource);
  assert.equal(dark.visible, false);
  assert.match(appearanceMarkup(dark), /Show · Bound to Controls\/ToggleButton/);

  const reloaded = materialize(JSON.parse(JSON.stringify(darkSource)));
  assert.equal(reloaded.visible, false);
  assert.deepEqual(reloaded.variableBindings, sourceNode.variableBindings);
});

test('bound unavailable visibility identity remains inspectable but cannot be reapplied', () => {
  const bound = visibilityPicker(sourceNode);
  const row = bound.rows.find(row => row.id === visibilityVariable.id);
  assert.equal(row?.selected, true);
  assert.equal(row?.disabled, true);
  assert.equal(row?.leaf, 'ToggleButton');
  assert.equal(bound.detachable, true);
  const unbound = visibilityPicker(nodeWithoutAppearanceVariableBindings(sourceNode, 'visibility'));
  assert.equal(unbound.rows.some(row => row.id === visibilityVariable.id), false);

});

test('explicit visibility detach materializes the current mode and survives reload, undo, and redo', () => {
  const baseline = materialize(sourceNode);
  const plan = nativeCommands().record({ kind: 'detach-variable', target: 'visibility' });
  const detached = plan.mutate(sourceNode);
  assert.equal(plan.options.historyLabel, 'detach visibility variable');
  assert.equal(plan.options.historyDomain, 'inspector-appearance');
  assert.deepEqual(plan.ownedFields, ['visible', 'variableBindings']);

  assert.equal(baseline.visible, true);
  assert.deepEqual(baseline.variableBindings, sourceNode.variableBindings);
  assert.equal(Object.hasOwn(detached, 'variableBindings'), false);

  const reloaded = materialize(JSON.parse(JSON.stringify(detached)));
  assert.equal(reloaded.visible, true);
  assert.equal(Object.hasOwn(reloaded, 'variableBindings'), false);

  const undo = materialize(JSON.parse(JSON.stringify(baseline)));
  assert.equal(undo.visible, true);
  assert.deepEqual(undo.variableBindings, sourceNode.variableBindings);

  const redo = materialize(JSON.parse(JSON.stringify(detached)));
  assert.equal(redo.visible, true);
  assert.equal(Object.hasOwn(redo, 'variableBindings'), false);

  assert.match(viewerSource, /function applyInspectorAppearanceValue[\s\S]*?syncInspectorSelectionRecordsFast\(plan\.documentRecords, plan\.localRecords, metadata\)/);
  assert.match(viewerSource, /function finishInspectorAppearance[\s\S]*?persistLocalScene/);

});

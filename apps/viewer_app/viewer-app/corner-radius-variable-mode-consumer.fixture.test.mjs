import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import {
  createVariableIdentityMap,
  createVariableResolver,
} from '../data/variable-resolver.js';
import { createAppearanceTestPresentation, renderAppearanceSnapshot, renderAppearanceMenuSnapshot } from '../inspector/inspector-appearance-react-test-support.mjs';
import { createInspectorAppearanceNativeCommands } from './inspector-appearance-native-commands.js';
import {
  decodedCornerRadiiValues,
  smoothedRectPathData,
} from './corner-smoothing-geometry.js';
import {
  variableModeEntriesWithOverride,
  variableModeOverrideRequiresAutoLayoutReflow,
} from './variable-mode-override.js';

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
const sourceNode = nodeById.get('4927:20539');
const resolver = createVariableResolver(manifest);
const collection = resolver.getCollection('3150:860');
const variable = resolver.getVariable('3189:6596');

globalThis.window = { innerWidth: 1600, innerHeight: 900 };

function activeModes(node) {
  return resolveActiveVariableModes(node, { nodeById, pageById });
}

function materialize(node) {
  return resolveVariableBoundNode(node, activeModes(node), {
    resolveAlias: (variableId, modes) => resolver.resolveValue(variableId, modes),
  });
}

function fixtureAppearanceRenderer() {
  return createAppearanceTestPresentation({
    nodeById, childrenById: new Map(), variableById: createVariableIdentityMap(resolver.getAllVariables()),
    variableCollectionById: new Map(resolver.getAllCollections().map(entry => [entry.id, entry])),
    activeVariableModesForNode: activeModes, inheritedVariableModesForNode: () => new Map(),
  });
}
function nativeCommands() {
  return createInspectorAppearanceNativeCommands({ blendModes: [], readRadii: decodedCornerRadiiValues,
    activeVariableModes: activeModes, resolveNodeBindings: materialize,
    modeEntriesWithOverride: variableModeEntriesWithOverride,
    modeRequiresReflow: variableModeOverrideRequiresAutoLayoutReflow, resolveActiveModes: activeModes });
}

test('real corner-only consumer preserves all four decoded bindings and the two-hop mode aliases', () => {
  assert.ok(sourceNode);
  assert.equal(manifest.sourceFile, "Figma's Variables Design System_Preview (Community).fig");
  assert.equal(sourceNode.pageId, '3153:1226');
  assert.equal(pageById.get(sourceNode.pageId)?.name, ' 🔢 Numbers');
  assert.equal(sourceNode.parentId, '4927:20538');
  assert.equal(sourceNode.name, 'Spacing Rectangle');
  assert.deepEqual(
    sourceNode.variableBindings.map((binding) => binding.field),
    [
      'RECTANGLE_TOP_LEFT_CORNER_RADIUS',
      'RECTANGLE_TOP_RIGHT_CORNER_RADIUS',
      'RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS',
      'RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS',
    ],
  );
  assert.ok(sourceNode.variableBindings.every(
    (binding) => binding.value?.aliasId === '3189:6596',
  ));
  assert.equal(variable.name, 'Corner Radius/CornerRadius-XXXS');
  assert.equal(variable.resolvedType, 'FLOAT');
  assert.deepEqual(variable.scopes, ['CORNER_RADIUS']);
  assert.deepEqual(
    variable.values.map((entry) => [entry.modeId, entry.value.aliasId]),
    [
      ['3150:1', '3189:6595'],
      ['3170:2', '3150:878'],
    ],
  );
  assert.deepEqual(
    collection.modes.map((mode) => [mode.id, mode.name]),
    [
      ['3150:1', 'Light Mode'],
      ['3170:2', 'Dark Mode'],
    ],
  );
  assert.equal(variableModeOverrideRequiresAutoLayoutReflow(sourceNode), false);
});

test('Light and Dark modes resolve square and 2px rounded paint without changing geometry', () => {
  const light = materialize(sourceNode);
  assert.deepEqual(decodedCornerRadiiValues(light), {
    topLeft: 0,
    topRight: 0,
    bottomRight: 0,
    bottomLeft: 0,
  });
  assert.deepEqual([light.width, light.height], [43, 43]);

  const darkSource = {
    ...sourceNode,
    variableModeBySet: variableModeEntriesWithOverride(
      sourceNode.variableModeBySet,
      collection.id,
      '3170:2',
    ),
  };
  const dark = materialize(darkSource);
  assert.deepEqual(activeModes(darkSource), new Map([[collection.id, '3170:2']]));
  assert.deepEqual(decodedCornerRadiiValues(dark), {
    topLeft: 2,
    topRight: 2,
    bottomRight: 2,
    bottomLeft: 2,
  });
  assert.deepEqual([dark.x, dark.y, dark.width, dark.height], [970, 1093.5, 43, 43]);
  assert.deepEqual(dark.variableBindings, sourceNode.variableBindings);

  const lightPath = smoothedRectPathData({
    width: light.width,
    height: light.height,
    cornerRadii: decodedCornerRadiiValues(light),
  });
  const darkPath = smoothedRectPathData({
    width: dark.width,
    height: dark.height,
    cornerRadii: decodedCornerRadiiValues(dark),
  });
  assert.match(lightPath, /^M 0 0 L 43 0 L 43 43 L 0 43 Z$/);
  assert.match(darkPath, /^M 0 2 C /);
  assert.notEqual(darkPath, lightPath);
});

test('mode override and corner bindings survive reload, then inherit returns to Light', () => {
  const darkSource = {
    ...sourceNode,
    variableModeBySet: variableModeEntriesWithOverride(
      sourceNode.variableModeBySet,
      collection.id,
      '3170:2',
    ),
  };
  const reloaded = JSON.parse(JSON.stringify(darkSource));
  const darkAfterReload = materialize(reloaded);
  assert.deepEqual(reloaded.variableModeBySet, [{
    setId: collection.id,
    modeId: '3170:2',
  }]);
  assert.equal(darkAfterReload.cornerRadius, 2);
  assert.deepEqual(darkAfterReload.variableBindings, sourceNode.variableBindings);

  const inherited = {
    ...reloaded,
    variableModeBySet: variableModeEntriesWithOverride(
      reloaded.variableModeBySet,
      collection.id,
      'INHERIT',
    ),
  };
  assert.deepEqual(inherited.variableModeBySet, []);
  assert.equal(materialize(inherited).cornerRadius, 0);
});

test('Appearance exposes the bound uniform radius, mode menu, and detach control', () => {
  const appearance = fixtureAppearanceRenderer();
  const light = appearance.read({ active: true, node: materialize(sourceNode), editable: true });
  const radius = light.fields.find(field => field.target === 'cornerRadius');
  assert.equal(radius.binding.id, '3189:6596');
  assert.deepEqual(radius.binding.fields, ['RECTANGLE_TOP_LEFT_CORNER_RADIUS', 'RECTANGLE_TOP_RIGHT_CORNER_RADIUS',
    'RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS', 'RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS']);
  assert.equal(radius.binding.detachable, true);
  const lightMarkup = renderAppearanceSnapshot(light);
  assert.match(lightMarkup, /aria-label="Corner radius: Corner Radius\/CornerRadius-XXXS"/);
  assert.match(lightMarkup, /aria-label="Detach variable"/);
  assert.match(lightMarkup, /aria-label="Apply variable mode"/);
  const darkSource = { ...sourceNode, variableModeBySet: [{ setId: collection.id, modeId: '3170:2' }] };
  const input = { active: true, node: materialize(darkSource), editable: true };
  const darkMarkup = renderAppearanceSnapshot(appearance.read(input));
  assert.match(darkMarkup, />Tokens \[ Level 3 \]</);
  assert.match(darkMarkup, /aria-label="Dark Mode"/);
  const menu = appearance.menu(input, { kind: 'variable-mode', collectionId: collection.id, source: 'row' });
  assert.deepEqual(menu.modes.find(row => row.value === '3170:2'), {
    value: '3170:2', label: 'Dark Mode', selected: true, disabled: false });
  assert.match(renderAppearanceMenuSnapshot(menu), /role="option"[^>]*aria-selected="true"[^>]*>.*?Dark Mode/s);
});

test('corner mode and detach use the normal render, history, realtime, and persistence owners', () => {
  const commands = nativeCommands();
  const darkSource = { ...sourceNode, variableModeBySet: [{ setId: collection.id, modeId: '3170:2' }] };
  const detach = commands.record({ kind: 'detach-variable', target: 'cornerRadius' });
  const detached = detach.mutate(darkSource);
  assert.deepEqual(decodedCornerRadiiValues(detached), { topLeft: 2, topRight: 2, bottomRight: 2, bottomLeft: 2 });
  assert.equal(detached.variableBindings, undefined);
  assert.deepEqual([detached.x, detached.y, detached.width, detached.height], [970, 1093.5, 43, 43]);
  assert.equal(detach.options.kind, 'appearance');
  assert.equal(detach.options.historyLabel, 'detach cornerRadius variable');
  assert.equal(detach.options.historyDomain, 'inspector-appearance');
  const mode = commands.record({ kind: 'variable-mode', collectionId: collection.id, modeId: '3170:2' }, { nodes: [sourceNode] });
  assert.deepEqual(mode.mutate(sourceNode), darkSource);
  assert.equal(mode.options.kind, 'variable-mode');
  assert.equal(mode.options.reflowAutoLayout, false);
  assert.match(viewerSource, /function applyInspectorAppearanceValue[\s\S]*?syncInspectorSelectionRecordsFast\(plan\.documentRecords, plan\.localRecords, metadata\)/);
  assert.match(viewerSource, /function finishInspectorAppearance[\s\S]*?persistLocalScene/);

  assert.match(
    viewerSource,
    /function collectPageRenderableNodes\([\s\S]*?resolveNodeVariablePaints\(candidate\)/,
  );
  assert.match(
    viewerSource,
    /function resolveNodeVariablePaints\([\s\S]*?resolveNodeVariableBindings\(node, modeMap\)/,
  );
  assert.match(
    viewerSource,
    /function renderPaintedBoxNode\([\s\S]*?border-radius:\$\{radiusCss\(node\)\}/,
  );
  assert.match(
    viewerSource,
    /function gpuUniformCornerRadius\([\s\S]*?figmaCornerRadiiValues\(node\)/,
  );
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
    /function commitSelectedNodeMutation\([\s\S]*?if \(nextInteractiveNode && options\.interactive !== true[\s\S]*?persistLocalScene\(\)/,
  );
});

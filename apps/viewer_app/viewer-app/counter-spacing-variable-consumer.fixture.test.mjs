import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import {
  createVariableIdentityMap,
  createVariableResolver,
} from '../data/variable-resolver.js';
import { createLayoutTestPresentation, renderLayoutSnapshot } from '../inspector/inspector-layout-react-test-support.mjs';
import { previewNativeLayoutScalar } from './inspector-layout-native-test-support.mjs';
import {
  computeAutoLayoutReflow,
  resolveAutoLayoutSpec,
} from './auto-layout-reflow-utils.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const sourceNode = nodeById.get('1:20499');
const childIds = ['1:20500', '1:20501'];
const resolver = createVariableResolver(manifest);

function scalar(value) {
  if (Number.isFinite(Number(value?.numberValue))) return Number(value.numberValue);
  if (Number.isFinite(Number(value))) return Number(value);
  return null;
}

function materialize(node) {
  return resolveVariableBoundNode(node, new Map(), {
    resolveAlias: (variableId, modes) => resolver.resolveValue(variableId, modes),
  });
}

function reflow(rootDraft) {
  return computeAutoLayoutReflow({
    rootKey: sourceNode.id,
    rootDraft,
    getRecord: (nodeId) => nodeById.get(nodeId),
    getChildKeys: (nodeId) => nodeId === sourceNode.id ? childIds : [],
    resolveLayout: resolveAutoLayoutSpec,
    includeAncestors: false,
    reflowDescendants: false,
  });
}

function fixtureLayoutPresentation() {
  const variables = resolver.getAllVariables();
  return createLayoutTestPresentation({
    nodeById: nodeById, childrenById: new Map([[sourceNode.id, childIds]]),
    variableById: createVariableIdentityMap(variables),
    getVariables: () => variables, getVariableLibraries: () => manifest.variableLibraries || [],
    variableResolvedType: variable => variable?.resolvedType,
    variableDisplayName: variable => variable?.name || '',
    variableLeafName: variable => variable?.name || '',
    variableCollectionName: variable => resolver.getCollection(variable?.collectionId)?.name || '',
    variableValueLabel: variable => String(scalar(resolver.resolveValue(variable?.id)) ?? ''),
    dimensionVariableValueLabel: (variable, node) => String(scalar(resolver.resolveValue(variable?.id)) ?? ''),
  });
}

test('real wrapped Auto Layout row-gap binding resolves its two-hop GAP alias to 12', () => {
  assert.ok(sourceNode);
  assert.equal(sourceNode.pageId, '0:1');
  assert.equal(sourceNode.name, 'Number and badge');
  assert.equal(sourceNode.type, 'FRAME');
  assert.equal(sourceNode.layoutMode, 'HORIZONTAL');
  assert.equal(sourceNode.layoutWrap, 'WRAP');
  assert.equal(sourceNode.counterAxisSizingMode, 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE');
  assert.deepEqual(sourceNode.variableBindings, [{
    field: 'STACK_COUNTER_SPACING',
    value: {
      type: 'ALIAS',
      resolvedType: 'FLOAT',
      aliasId: '347972c404661a9b550dbd27e09a9ff8dbdb2921',
    },
  }]);

  const sourceVariable = resolver.getVariable(sourceNode.variableBindings[0].value.aliasId);
  assert.equal(sourceVariable.id, '1:143');
  assert.equal(sourceVariable.name, 'spacing-lg');
  assert.equal(sourceVariable.resolvedType, 'FLOAT');
  assert.deepEqual(sourceVariable.scopes, ['GAP']);
  assert.equal(
    sourceVariable.values[0].value.aliasId,
    'ec2010d845a1991e76620c00ddc612b317207dd0',
  );
  const terminalVariable = resolver.getVariable(sourceVariable.values[0].value.aliasId);
  assert.equal(terminalVariable.id, '1:142');
  assert.equal(terminalVariable.name, 'Spacing/3 (12px)');
  assert.equal(scalar(resolver.resolveValue(sourceVariable.id)), 12);
});

test('binding materialization and direct detach produce the exact wrapped Hug geometry', () => {
  const materialized = materialize(sourceNode);
  assert.equal(materialized.counterAxisSpacing, 12);
  assert.equal(materialized.stackCounterSpacing, 12);
  assert.equal(materialized.gridRowGap, 12);
  assert.deepEqual(materialized.variableBindings, sourceNode.variableBindings);

  const baseline = reflow(materialized).drafts;
  assert.deepEqual(
    [baseline.get(sourceNode.id).width, baseline.get(sourceNode.id).height],
    [318, 70],
  );
  assert.equal(baseline.get(childIds[0]).y, 1798);
  assert.equal(baseline.get(childIds[1]).y, 1848);

  const detached = {
    ...materialized,
    counterAxisSpacing: 20,
    counterAxisAlignContent: 'AUTO',
    alignContent: 'AUTO',
    variableBindings: materialized.variableBindings.filter(
      (binding) => binding.field !== 'STACK_COUNTER_SPACING',
    ),
  };
  const changed = reflow(detached).drafts;
  assert.deepEqual(
    [changed.get(sourceNode.id).width, changed.get(sourceNode.id).height],
    [318, 78],
  );
  assert.equal(changed.get(childIds[0]).y, 1798);
  assert.equal(changed.get(childIds[1]).y, 1856);
  assert.deepEqual(detached.variableBindings, []);
  assert.deepEqual(sourceNode.variableBindings, [{
    field: 'STACK_COUNTER_SPACING',
    value: {
      type: 'ALIAS',
      resolvedType: 'FLOAT',
      aliasId: '347972c404661a9b550dbd27e09a9ff8dbdb2921',
    },
  }]);

  const reloaded = JSON.parse(JSON.stringify(detached));
  const afterReload = reflow(reloaded).drafts;
  assert.equal(reloaded.counterAxisSpacing, 20);
  assert.deepEqual(reloaded.variableBindings, []);
  assert.equal(afterReload.get(sourceNode.id).height, 78);
  assert.equal(afterReload.get(childIds[1]).y, 1856);
});

test('real row-gap consumer reaches the bound Atomic Auto Layout inspector field', () => {
  const snapshot = fixtureLayoutPresentation().read({ node: materialize(sourceNode) });
  const field = snapshot.fields.find(field => field.id === 'counterAxisSpacing');
  assert.deepEqual(field.binding, { id: '347972c404661a9b550dbd27e09a9ff8dbdb2921', name: 'spacing-lg', value: '12', detachable: true });
  assert.equal(field.variable, 'counterAxisSpacing');
  const markup = renderLayoutSnapshot(snapshot);
  assert.match(markup, /data-inspector-layout-field="counterAxisSpacing"/);
  assert.match(markup, /aria-label="Vertical gap between rows: 12\. Bound to spacing-lg"/);
});

test('row-gap direct edit uses the normal detach, history, realtime, and persistence owners', () => {
  const detachStart = viewerSource.indexOf('function nodeWithoutLayoutVariableBindings');
  const detachEnd = viewerSource.indexOf('function displayRectForNode', detachStart);
  assert.ok(detachStart >= 0 && detachEnd > detachStart);
  const detachSource = viewerSource.slice(detachStart, detachEnd);
  assert.match(
    detachSource,
    /layoutVariableFieldsForProperty\(property\)[\s\S]*?variableBindings\.filter/,
  );
  assert.match(
    detachSource,
    /if \(property === 'counterAxisSpacing'\)[\s\S]*?\.\.\.unboundNode,[\s\S]*?counterAxisSpacing: value/,
  );

  const materialized = materialize(sourceNode);
  const output = previewNativeLayoutScalar(materialized, 'counterAxisSpacing', 20);
  assert.equal(output.record.counterAxisSpacing, 20);
  assert.equal(output.record.variableBindings, undefined);
  assert.equal(output.record.counterAxisAlignContent, 'AUTO');
  assert.equal(output.options.reflowAutoLayout, true);
  assert.equal(output.options.directAutoLayoutReflow, true);
  assert.equal(output.options.kind, 'layout');
  assert.equal(output.options.history, false);
  assert.equal(output.options.persist, false);
  const changed = reflow(output.record).drafts;
  assert.equal(changed.get(sourceNode.id).height, 78);
  assert.equal(changed.get(childIds[1]).y, 1856);

  assert.match(
    viewerSource,
    /function updateSelectedNodeInteractive\([\s\S]*?pushLocalHistorySnapshot\([\s\S]*?syncSelectedNodeFast/,
  );
  assert.match(
    viewerSource,
    /function applyMixedAutoLayoutEntries\([\s\S]*?mirrorNodeMutationBatchToRealtime\(documentEntries, previousNodesById\)/,
  );
  assert.match(
    viewerSource,
    /function commitSelectedNodeMutation\([\s\S]*?if \(nextInteractiveNode && options\.interactive !== true[\s\S]*?persistLocalScene\(\)/,
  );
});

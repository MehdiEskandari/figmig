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

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const sourceNode = nodeById.get('1:20698');
const resolver = createVariableResolver(manifest);

function scalar(value) {
  if (Number.isFinite(Number(value?.numberValue))) return Number(value.numberValue);
  if (Number.isFinite(Number(value))) return Number(value);
  return null;
}

function fixtureLayoutPresentation() {
  const variables = resolver.getAllVariables();
  return createLayoutTestPresentation({
    nodeById: nodeById, childrenById: new Map(),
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

test('real Container MAX_WIDTH binding resolves its remote two-hop alias to 1280', () => {
  assert.ok(sourceNode);
  assert.equal(sourceNode.pageId, '0:1');
  assert.equal(sourceNode.name, 'Container');
  assert.equal(sourceNode.type, 'FRAME');
  assert.equal(sourceNode.width, 1012);
  assert.equal(sourceNode.maxWidth, 1280);
  assert.deepEqual(sourceNode.variableBindings, [{
    field: 'MAX_WIDTH',
    value: {
      type: 'ALIAS',
      resolvedType: 'FLOAT',
      aliasId: '71db15f4f1371a5bb6553bccb2f198207a74fa07',
    },
  }]);

  const sourceVariable = resolver.getVariable(
    sourceNode.variableBindings[0].value.aliasId,
  );
  assert.equal(sourceVariable.id, '1:19422');
  assert.equal(sourceVariable.name, 'container-max-width-desktop');
  assert.equal(sourceVariable.resolvedType, 'FLOAT');
  assert.deepEqual(sourceVariable.scopes, ['WIDTH_HEIGHT']);
  assert.equal(
    sourceVariable.values[0].value.aliasId,
    '27338b0e4fbc6c251f99709e535788ad26ef43d3',
  );
  assert.equal(scalar(resolver.resolveValue(sourceVariable.id)), 1280);
});

test('MAX_WIDTH materialization preserves current geometry, binding identity, and JSON reload', () => {
  const materialized = resolveVariableBoundNode(sourceNode, new Map(), {
    resolveAlias: (variableId, modes) => resolver.resolveValue(variableId, modes),
  });
  assert.equal(materialized.width, 1012);
  assert.equal(materialized.height, 530);
  assert.equal(materialized.maxWidth, 1280);
  assert.deepEqual(materialized.variableBindings, sourceNode.variableBindings);

  const reloaded = JSON.parse(JSON.stringify(materialized));
  const resolvedAfterReload = resolveVariableBoundNode(reloaded, new Map(), {
    resolveAlias: (variableId, modes) => resolver.resolveValue(variableId, modes),
  });
  assert.equal(resolvedAfterReload.width, 1012);
  assert.equal(resolvedAfterReload.maxWidth, 1280);
  assert.deepEqual(resolvedAfterReload.variableBindings, sourceNode.variableBindings);
});

test('real MAX_WIDTH consumer reaches the bound constraint inspector and normal edit lifecycle', () => {
  const materialized = resolveVariableBoundNode(sourceNode, new Map(), {
    resolveAlias: (variableId, modes) => resolver.resolveValue(variableId, modes),
  });
  const snapshot = fixtureLayoutPresentation().read({ node: materialized });
  const field = snapshot.fields.find(field => field.id === 'maxWidth');
  assert.deepEqual(field.binding, { id: '71db15f4f1371a5bb6553bccb2f198207a74fa07', name: 'container-max-width-desktop', value: '1280', detachable: true });
  assert.equal(field.editorValue, '', 'Bound constraint retains an explicit numeric-detach input');
  assert.equal(field.editable, true);
  const markup = renderLayoutSnapshot(snapshot);
  assert.match(markup, /aria-label="Max width: 1280\. Bound to container-max-width-desktop"/);
  assert.match(markup, /data-inspector-layout-focus="field:maxWidth"/);
  const output = previewNativeLayoutScalar(materialized, 'maxWidth', 1280);
  assert.equal(output.record.maxWidth, 1280);
  assert.equal(output.record.variableBindings, undefined, 'Typing even the resolved value detaches the bound constraint');
  assert.deepEqual(materialized.variableBindings, sourceNode.variableBindings, 'Native draft must not mutate the original');
  assert.equal(output.options.directAutoLayoutReflow, true);
  assert.equal(output.options.history, false, 'Captured transaction, not the scalar sink, owns history');
  assert.equal(output.options.persist, false, 'Persistence follows acknowledged terminal commit');

  assert.match(
    viewerSource,
    /function syncNodeRecord\([\s\S]*?mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/,
  );
  assert.match(
    viewerSource,
    /function commitSelectedNodeMutation\([\s\S]*?if \(nextInteractiveNode && options\.interactive !== true[\s\S]*?persistLocalScene\(\)/,
  );
});

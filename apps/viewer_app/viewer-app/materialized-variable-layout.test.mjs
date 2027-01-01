import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createNodeOrderUtils } from '../core/node-order.js';
import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import {
  materializedVariableLayoutImpact,
  reflowMaterializedVariableLayouts,
} from './materialized-variable-layout.js';
import { variableModeEntriesWithOverride } from './variable-mode-override.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/5e42cb9aee234f6b92844c7c31305ef3/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const pageById = new Map(manifest.pages.map((page) => [page.id, page]));
const resolver = createVariableResolver(manifest);
const { compareNodeTreeOrder, orderPathForNode } = createNodeOrderUtils({
  getNodeById: (nodeId) => nodeById.get(nodeId),
});

const instance = nodeById.get('5048:41750');
const modeOwner = nodeById.get('4969:7694');
const master = nodeById.get(instance.symbolId);
const logo = nodeById.get('4983:35603');

function inheritedNodeMap(modeId) {
  const owner = {
    ...modeOwner,
    variableModeBySet: variableModeEntriesWithOverride(
      modeOwner.variableModeBySet,
      '3201:19275',
      modeId,
    ),
  };
  return new Map([...nodeById, [owner.id, owner]]);
}

function resolvedInstance(modeId) {
  const activeNodeById = inheritedNodeMap(modeId);
  const activeModes = resolveActiveVariableModes(instance, {
    nodeById: activeNodeById,
    pageById,
  });
  return resolveVariableBoundNode(instance, activeModes, {
    resolveAlias: (variableId, modeMap) => resolver.resolveValue(variableId, modeMap),
  });
}

function directMaterializedChildren(root) {
  return manifest.nodes
    .filter((node) => node.parentId === master.id)
    .sort(compareNodeTreeOrder)
    .filter((node) => node.id !== '3229:29647')
    .map((node) => ({
      ...node,
      id: `virtual:${instance.id}:${node.id}`,
      parentId: root.id,
      originInstanceId: instance.id,
      sourceNodeId: node.id,
      virtualOrderPath: orderPathForNode(node),
      x: instance.x + (node.x - master.x),
      y: instance.y + (node.y - master.y),
    }));
}

function reflowedLogoInset(modeId) {
  const resolved = resolvedInstance(modeId);
  const root = {
    ...resolved,
    id: `virtual:${instance.id}:${master.id}`,
  };
  const records = [root, ...directMaterializedChildren(root)];
  const impact = materializedVariableLayoutImpact(instance, resolved)
    .map((rootId) => rootId === instance.id ? root.id : rootId);
  const reflowed = reflowMaterializedVariableLayouts(
    records,
    new Set(impact),
    { clone: structuredClone },
  );
  return {
    records: reflowed,
    root: reflowed.find((record) => record.id === root.id),
    logo: reflowed.find((record) => record.sourceNodeId === logo.id),
  };
}

test('unchanged Web materialization preserves the decoded 120px inset', () => {
  const web = resolvedInstance('3229:10');
  const root = {
    ...web,
    id: `virtual:${instance.id}:${master.id}`,
  };
  const records = [root, ...directMaterializedChildren(root)];
  const impact = materializedVariableLayoutImpact(instance, web);

  assert.equal(web.paddingLeft, 120);
  assert.deepEqual(impact, []);
  assert.equal(records.find((record) => record.sourceNodeId === logo.id).x - root.x, 120);
  assert.equal(reflowMaterializedVariableLayouts(records, new Set(impact)), records);
});

test('Mobile fallback reflows the transient instance branch to its resolved 20px padding', () => {
  const mobile = resolvedInstance('INHERIT');
  const root = {
    ...mobile,
    id: `virtual:${instance.id}:${master.id}`,
  };
  const records = [root, ...directMaterializedChildren(root)];
  const impact = materializedVariableLayoutImpact(instance, mobile)
    .map((rootId) => rootId === instance.id ? root.id : rootId);
  const reflowed = reflowMaterializedVariableLayouts(
    records,
    new Set(impact),
    { clone: structuredClone },
  );
  const reflowedRoot = reflowed.find((record) => record.id === root.id);
  const reflowedLogo = reflowed.find((record) => record.sourceNodeId === logo.id);

  assert.equal(mobile.width, 375);
  assert.equal(mobile.paddingLeft, 20);
  assert.deepEqual(impact, [root.id]);
  assert.equal(reflowedLogo.x - reflowedRoot.x, 20);
  assert.equal(records.find((record) => record.sourceNodeId === logo.id).x - root.x, 120);
});

test('mode history, redo, and JSON reload deterministically rematerialize the inherited branch', () => {
  const baselineOwner = structuredClone(modeOwner);
  const inheritedOwner = {
    ...baselineOwner,
    variableModeBySet: variableModeEntriesWithOverride(
      baselineOwner.variableModeBySet,
      '3201:19275',
      'INHERIT',
    ),
  };
  const history = [structuredClone(baselineOwner)];

  history.push(structuredClone(inheritedOwner));
  const after = reflowedLogoInset('INHERIT');
  assert.equal(after.logo.x - after.root.x, 20);

  const undoOwner = history[0];
  assert.equal(
    undoOwner.variableModeBySet.find((entry) => entry.setId === '3201:19275')?.modeId,
    '3229:10',
  );
  const undo = reflowedLogoInset('3229:10');
  assert.equal(undo.logo.x - undo.root.x, 120);

  const redoOwner = history[1];
  assert.equal(
    redoOwner.variableModeBySet.some((entry) => entry.setId === '3201:19275'),
    false,
  );
  const redo = reflowedLogoInset('INHERIT');
  assert.equal(redo.logo.x - redo.root.x, 20);

  const reloadedOwner = JSON.parse(JSON.stringify(redoOwner));
  assert.equal(
    reloadedOwner.variableModeBySet.some((entry) => entry.setId === '3201:19275'),
    false,
  );
  const reloaded = reflowedLogoInset('INHERIT');
  assert.equal(reloaded.logo.x - reloaded.root.x, 20);
});

test('moving a materialized Auto Layout child translates its complete descendant branch', () => {
  const root = {
    id: 'root',
    type: 'FRAME',
    layoutMode: 'HORIZONTAL',
    width: 200,
    height: 40,
    paddingLeft: 20,
    paddingRight: 20,
    x: 100,
    y: 100,
  };
  const child = {
    id: 'child',
    parentId: root.id,
    type: 'FRAME',
    width: 40,
    height: 20,
    x: 160,
    y: 110,
    absoluteTransform: { m00: 1, m01: 0, m02: 160, m10: 0, m11: 1, m12: 110 },
  };
  const grandchild = {
    id: 'grandchild',
    parentId: child.id,
    type: 'RECTANGLE',
    width: 10,
    height: 10,
    x: 170,
    y: 115,
    absoluteTransform: { m00: 1, m01: 0, m02: 170, m10: 0, m11: 1, m12: 115 },
  };
  const reflowed = reflowMaterializedVariableLayouts(
    [root, child, grandchild],
    new Set([root.id]),
    { clone: structuredClone },
  );
  const nextChild = reflowed.find((record) => record.id === child.id);
  const nextGrandchild = reflowed.find((record) => record.id === grandchild.id);

  assert.equal(nextChild.x, 120);
  assert.equal(nextGrandchild.x, 130);
  assert.equal(nextChild.absoluteTransform.m02, 120);
  assert.equal(nextGrandchild.absoluteTransform.m02, 130);
});

test('a mode-resolved participant visibility change invalidates only its transient parent layout', () => {
  const parent = { id: 'parent', layoutMode: 'HORIZONTAL' };
  assert.deepEqual(
    materializedVariableLayoutImpact(
      { id: 'child', visible: true },
      { id: 'child', visible: false },
      parent,
    ),
    [parent.id],
  );
  assert.deepEqual(
    materializedVariableLayoutImpact(
      { id: 'paint', fills: [{ color: 'red' }] },
      { id: 'paint', fills: [{ color: 'blue' }] },
      parent,
    ),
    [],
  );
});

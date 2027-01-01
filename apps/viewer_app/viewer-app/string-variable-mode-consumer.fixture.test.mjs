import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import { variableModeEntriesWithOverride } from './variable-mode-override.js';

const fixture = JSON.parse(await readFile(
  new URL('./string-variable-mode-consumer.fixture.json', import.meta.url),
  'utf8',
));
const modeAction = await readFile(new URL('./inspector-appearance-native-commands.js', import.meta.url), 'utf8');
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

function resolveFixtureConsumer(owner, consumer, geometryByText = new Map()) {
  const nodeById = new Map(fixture.nodes.map((node) => [node.id, node]));
  nodeById.set(owner.id, owner);
  nodeById.set(consumer.id, consumer);
  const pageById = new Map(fixture.pages.map((page) => [page.id, page]));
  const resolver = createVariableResolver(fixture);
  const activeModes = resolveActiveVariableModes(consumer, { nodeById, pageById });
  return {
    activeModes,
    node: resolveVariableBoundNode(consumer, activeModes, {
      resolveAlias: (variableId, modeMap) => resolver.resolveValue(variableId, modeMap),
      resolveTextGeometry: (_node, context) => geometryByText.get(context.text) || null,
    }),
  };
}

test('real nested String consumer preserves the decoded Portuguese baseline', () => {
  const [owner, consumer] = fixture.nodes;
  const resolved = resolveFixtureConsumer(owner, consumer);

  assert.equal(fixture.provenance.modeOwnerNodeId, '4965:60680');
  assert.equal(fixture.provenance.consumerNodeId, '4969:7514');
  assert.equal(resolved.activeModes.get('3171:5544'), '3171:4');
  assert.equal(resolved.node.text, 'Escolha sua Tigela');
  assert.equal(resolved.node.width, 255);
  assert.deepEqual(resolved.node.textStyleRef, { nodeId: '49:1334' });
});

test('English mode materializes the exact sibling-backed auto-width without mutating source', () => {
  const [owner, consumer, englishOracle] = fixture.nodes;
  const englishOwner = {
    ...owner,
    variableModeBySet: variableModeEntriesWithOverride(
      owner.variableModeBySet,
      '3171:5544',
      '3171:3',
    ),
  };
  const preFix = resolveFixtureConsumer(englishOwner, consumer).node;
  assert.equal(preFix.text, englishOracle.text);
  assert.equal(preFix.width, 255, 'pre-fix scalar ingress leaves Portuguese geometry stale');

  const resolved = resolveFixtureConsumer(
    englishOwner,
    consumer,
    new Map([[englishOracle.text, {
      width: englishOracle.width,
      height: englishOracle.height,
      lineHeightPx: englishOracle.height,
    }]]),
  ).node;
  assert.equal(resolved.text, 'Choose Your Bowl');
  assert.equal(resolved.width, 249);
  assert.equal(resolved.localWidth, 249);
  assert.equal(resolved.height, 36);
  assert.deepEqual(resolved.textStyleRef, consumer.textStyleRef);
  assert.deepEqual(resolved.variableBindings, consumer.variableBindings);
  assert.equal(consumer.text, 'Escolha sua Tigela');
  assert.equal(consumer.width, 255);
});

test('nested String mode survives undo, redo, JSON reload, and alias re-resolution', () => {
  const [owner, consumer, englishOracle] = fixture.nodes;
  const englishOwner = {
    ...owner,
    variableModeBySet: variableModeEntriesWithOverride(
      owner.variableModeBySet,
      '3171:5544',
      '3171:3',
    ),
  };
  const geometry = new Map([[englishOracle.text, {
    width: englishOracle.width,
    height: englishOracle.height,
  }]]);

  const undo = resolveFixtureConsumer(owner, consumer, geometry);
  const redo = resolveFixtureConsumer(englishOwner, consumer, geometry);
  const reload = resolveFixtureConsumer(
    JSON.parse(JSON.stringify(englishOwner)),
    JSON.parse(JSON.stringify(consumer)),
    geometry,
  );

  assert.equal(undo.activeModes.get('3171:5544'), '3171:4');
  assert.deepEqual([undo.node.text, undo.node.width], ['Escolha sua Tigela', 255]);
  assert.equal(redo.activeModes.get('3171:5544'), '3171:3');
  assert.deepEqual([redo.node.text, redo.node.width], ['Choose Your Bowl', 249]);
  assert.equal(reload.activeModes.get('3171:5544'), '3171:3');
  assert.deepEqual([reload.node.text, reload.node.width], ['Choose Your Bowl', 249]);
  assert.equal(
    reload.node.variableBindings[0].value.aliasId,
    '4939:24504',
    'reload must preserve the binding carrier for later mode changes',
  );
});

test('viewer runtime routes String geometry through the normal mode, history, persistence, and realtime owners', () => {
  const resolution = sourceBetween(
    'function resolveNodeVariableBindings(node, modeMap)',
    'function resolveNodeVariablePaints(node)',
  );
  const commit = sourceBetween(
    'function commitSelectedNodeMutation(',
    'function layoutGuideEntriesForNodeWithWorldRect(',
  );
  const sync = sourceBetween(
    'function syncNodeRecord(nodeId, nextNode)',
    'function applyMixedAutoLayoutEntries(',
  );

  assert.match(resolution, /resolveTextGeometry:[\s\S]*nativeDocumentTextResizeMetrics\(/);
  assert.match(resolution, /decodedModeChange: true[\s\S]*metricBaseline:[\s\S]*sourceText:[\s\S]*sourceWidth:[\s\S]*sourceLineWidth:/);
  assert.match(modeAction, /kind: 'variable-mode'/);
  assert.match(modeAction, /historyDomain: 'inspector-appearance'/);
  assert.match(commit, /options\.interactive !== true[\s\S]*persistLocalScene\(\)/);
  assert.match(sync, /mirrorNodeMutationToRealtime\(nodeId, nextNode, previousNode\)/);
});

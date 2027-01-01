import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';
import {
  prototypeConditionalBranchActions,
  prototypeVariableScalar,
  prototypeVariableValueRecord,
} from './prototype-variable-actions.js';

const manifest = JSON.parse(await readFile(new URL(
  '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
  import.meta.url,
), 'utf8'));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [String(node.id), node]));
const variableById = new Map(manifest.variables.map((variable) => [String(variable.id), variable]));
const variableResolver = createVariableResolver(manifest);
const activeModes = new Map();

function sourceFunctionBody(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}(`);
  const end = viewerSource.indexOf(`\n    function ${nextName}(`, start);
  assert.ok(start >= 0, `${name} must remain discoverable`);
  assert.ok(end > start, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

function fixtureRuntime(initialValues = []) {
  const values = new Map(initialValues);
  const resolveVariable = (variableId) => (
    values.get(String(variableId))
    || variableResolver.resolveValue(String(variableId), activeModes)
  );
  const resolveExpression = (value) => {
    const resolved = prototypeVariableScalar(value, { resolveVariable });
    return resolved === null ? undefined : resolved;
  };
  return {
    values,
    resolveVariable,
    materialize(nodeId) {
      return resolveVariableBoundNode(nodeById.get(String(nodeId)), activeModes, {
        resolveAlias: resolveVariable,
        resolveExpression,
      });
    },
    write(action) {
      const variable = variableById.get(String(action?.variableId || ''));
      assert.ok(variable, `fixture variable ${action?.variableId || '<missing>'} must exist`);
      const record = prototypeVariableValueRecord(action.variableValue, { resolveVariable });
      assert.equal(record.resolvedType, variable.resolvedType);
      values.set(String(variable.id), record);
      return record;
    },
  };
}

test('decoded conditional actions update their real Boolean and Number consumers without mutating source nodes', () => {
  const runtime = fixtureRuntime();
  const sourceRecords = new Map(
    ['94:1946', '94:1948', '85:1516'].map((nodeId) => [
      nodeId,
      JSON.stringify(nodeById.get(nodeId)),
    ]),
  );

  assert.equal(runtime.materialize('94:1946').visible, false);
  assert.equal(runtime.materialize('94:1948').text, '1');
  assert.equal(runtime.materialize('85:1516').text, '10');

  const cartButtonActions = nodeById.get('94:1945').prototypeInteractions[0].actions;
  const addToCartBranch = prototypeConditionalBranchActions(
    cartButtonActions[0],
    { resolveVariable: runtime.resolveVariable },
  );
  assert.equal(addToCartBranch.length, 1);
  assert.equal(addToCartBranch[0].variableId, '85:1483');
  runtime.write(addToCartBranch[0]);
  runtime.write(cartButtonActions[1]);

  const incrementAction = nodeById.get('102:2801').prototypeInteractions[0].actions[0];
  const incrementBranch = prototypeConditionalBranchActions(
    incrementAction,
    { resolveVariable: runtime.resolveVariable },
  );
  assert.equal(incrementBranch.length, 1);
  assert.equal(incrementBranch[0].variableId, '85:1509');
  runtime.write(incrementBranch[0]);

  assert.equal(runtime.materialize('94:1946').visible, true);
  assert.equal(runtime.materialize('94:1948').text, '2');
  assert.equal(runtime.materialize('94:1948').characters, '2');
  assert.equal(runtime.materialize('85:1516').text, '9');
  assert.deepEqual(
    [...runtime.values.keys()].sort(),
    ['85:1483', '85:1509', '85:1517'],
  );
  for (const [nodeId, sourceRecord] of sourceRecords) {
    assert.equal(JSON.stringify(nodeById.get(nodeId)), sourceRecord);
  }
});

test('real prototype variable values survive reload and return to decoded defaults on restart', () => {
  const runtime = fixtureRuntime();
  runtime.write(
    prototypeConditionalBranchActions(
      nodeById.get('94:1945').prototypeInteractions[0].actions[0],
      { resolveVariable: runtime.resolveVariable },
    )[0],
  );
  runtime.write(
    prototypeConditionalBranchActions(
      nodeById.get('102:2801').prototypeInteractions[0].actions[0],
      { resolveVariable: runtime.resolveVariable },
    )[0],
  );

  const state = {
    prototypeViewMode: 'present',
    prototypePlaybackActive: true,
    prototypePlaybackStartFrameId: '94:1918',
    prototypePlaybackFrameId: '94:1918',
    prototypePlaybackHistory: ['94:1918'],
    prototypePlaybackSwaps: new Map(),
    prototypePlaybackOverlays: [],
    prototypePlaybackVariableValues: runtime.values,
    prototypePlaybackVariableModes: new Map(),
  };
  const serialized = JSON.stringify(createPrototypePlaybackReloadSnapshot({
    state,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }));
  const parsed = parsePrototypePlaybackReloadSnapshot(serialized, {
    hasFrame: (nodeId) => nodeById.get(String(nodeId))?.type === 'FRAME',
    hasNode: (nodeId) => nodeById.has(String(nodeId)),
    hasPage: (pageId) => manifest.pages.some((page) => String(page.id) === String(pageId)),
    hasVariable: (variableId) => variableById.has(String(variableId)),
    hasVariableCollection: (collectionId) => (
      manifest.variableCollections.some(
        (collection) => String(collection.id) === String(collectionId),
      )
    ),
  });
  const restoredState = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);

  const restoredRuntime = fixtureRuntime(restoredState.prototypePlaybackVariableValues);
  assert.equal(restoredRuntime.materialize('94:1946').visible, true);
  assert.equal(restoredRuntime.materialize('94:1948').text, '2');

  restoredRuntime.values.clear();
  assert.equal(restoredRuntime.materialize('94:1946').visible, false);
  assert.equal(restoredRuntime.materialize('94:1948').text, '1');
});

test('viewer keeps prototype variables in the presentation owner and refreshes canvas in the same turn', () => {
  const setter = sourceFunctionBody(
    'setPrototypePlaybackVariable',
    'setPrototypePlaybackVariableMode',
  );
  assert.match(setter, /state\.prototypePlaybackVariableValues\.set\(/);
  assert.match(setter, /refreshPrototypePlaybackVariableRendering\(\)/);
  assert.doesNotMatch(
    setter,
    /pushLocalHistorySnapshot|syncNodeRecord|persistLocalScene|mirrorNodeMutation|realtime/i,
  );

  const refresh = sourceFunctionBody(
    'refreshPrototypePlaybackVariableRendering',
    'prototypePlaybackVariableResolveOptions',
  );
  assert.match(refresh, /clearRenderDeriveCaches\(\)/);
  assert.match(refresh, /documentContentRevision \+= 1/);
  assert.match(refresh, /renderCanvas\(false, \{ skipInspector: true \}\)/);

  const designCollection = sourceFunctionBody(
    'collectRenderableDocumentNodes',
    'collectPageRenderableNodes',
  );
  const prototypeCollection = sourceFunctionBody(
    'collectOverlayRenderableNodes',
    'collectVectorOverlayNodes',
  );
  assert.match(designCollection, /resolveNodeVariablePaints\(candidate\)/);
  assert.match(prototypeCollection, /resolveNodeVariablePaints\(candidate\)/);

  const restart = sourceFunctionBody('restartPrototypePlayback', 'backPrototypePlayback');
  assert.match(restart, /state\.prototypePlaybackVariableValues = new Map\(\)/);
  assert.match(restart, /state\.prototypePlaybackVariableModes = new Map\(\)/);
  assert.match(viewerSource, /window\.addEventListener\('pagehide', persistPrototypePlaybackReloadSession\)/);
});

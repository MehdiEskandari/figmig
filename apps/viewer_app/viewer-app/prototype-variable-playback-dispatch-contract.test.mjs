import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createVariableResolver } from '../data/variable-resolver.js';
import {
  prototypeActionOwnsConditionalBlocks,
  prototypeConditionalBranchActions,
  prototypeConditionalPlaybackAction,
  prototypeVariableValueRecord,
} from './prototype-variable-actions.js';
import {
  prototypeInteractionDestinationLabel,
} from './prototype-interaction-labels.js';
import {
  applyPrototypePlaybackReloadSnapshot,
  createPrototypePlaybackReloadSnapshot,
  parsePrototypePlaybackReloadSnapshot,
} from './prototype-playback-reload-state.js';

const viewerSource = await readFile(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const fixtureManifest = JSON.parse(await readFile(new URL(
  './prototype-variable-actions-community.fixture.json',
  import.meta.url,
), 'utf8'));
const fixtureNodeById = new Map(
  fixtureManifest.nodes.map((node) => [String(node.id), node]),
);
const fixtureVariableResolver = createVariableResolver(fixtureManifest);

function functionBody(name, nextName) {
  const match = viewerSource.match(new RegExp(
    `function ${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n    \\}\\n\\n    function ${nextName}\\(`,
  ));
  assert.ok(match, `${name} source body must remain discoverable`);
  return match[1];
}

function createFixtureRuntime({
  values = new Map(),
  swaps = new Map(),
  order = [],
} = {}) {
  const runtime = {
    values,
    swaps,
    order,
    resolveVariable(variableId) {
      return (
        runtime.values.get(variableId)
        || fixtureVariableResolver.resolveValue(variableId, new Map())
      );
    },
  };
  return runtime;
}

function applyFixtureAction(action, runtime, instanceId) {
  const branchActions = prototypeConditionalBranchActions(action, {
    resolveVariable: (variableId) => runtime.resolveVariable(variableId),
  });
  if (branchActions) {
    branchActions.forEach((branchAction) => (
      applyFixtureAction(branchAction, runtime, instanceId)
    ));
    return;
  }
  if (String(action.connectionType || '').toUpperCase() === 'SET_VARIABLE') {
    if (action.variableId && action.variableValue) {
      const value = prototypeVariableValueRecord(action.variableValue, {
        resolveVariable: (variableId) => runtime.resolveVariable(variableId),
      });
      runtime.values.set(action.variableId, value);
      runtime.order.push(`variable:${action.variableId}`);
    }
  }
  if (String(action.navigationType || '').toUpperCase() === 'SWAP_STATE') {
    runtime.swaps.set(instanceId, action.destinationId);
    runtime.order.push(`swap:${action.destinationId}`);
  }
}

test('decoded conditions gate every parent action shape before side effects', () => {
  const body = functionBody(
    'applyPrototypePlaybackAction',
    'runPrototypePlaybackInteraction',
  );
  const conditionalIndex = body.indexOf('prototypeConditionalBranchActions(');
  const variableIndex = body.indexOf("connectionType === 'SET_VARIABLE'");
  const navigationIndex = body.indexOf("navigationType === 'SWAP_STATE'");

  assert.ok(conditionalIndex >= 0);
  assert.ok(variableIndex > conditionalIndex);
  assert.ok(navigationIndex > conditionalIndex);
});

test('extracted Community fixture pins the raw archive action inventory', () => {
  assert.equal(
    fixtureManifest.sourceSha256,
    'e019c848ea1409b5ece9cc5fc5b1f44477feacc385213d858d06124fbd4ae75e',
  );
  assert.deepEqual(fixtureManifest.sourceActionInventory, {
    setVariable: 20,
    conditional: 4,
    setVariableMode: 0,
    notExpression: 0,
  });
});

test('Community fixture selects its guarded Set-variable plus Change-to branch', () => {
  const action = fixtureNodeById.get('94:2034').prototypeInteractions[0].actions[0];
  const resolveVariable = (variableId) => (
    fixtureVariableResolver.resolveValue(variableId, new Map())
  );

  assert.equal(action.connectionType, 'INTERNAL_NODE');
  assert.equal(action.navigationType, 'SWAP_STATE');
  assert.deepEqual(
    prototypeConditionalBranchActions(action, { resolveVariable }),
    [{
      destinationId: '94:2037',
      navigationType: 'SWAP_STATE',
      connectionType: 'SET_VARIABLE',
      variableId: '85:1483',
      variableValue: {
        type: 'BOOLEAN',
        resolvedType: 'BOOLEAN',
        boolValue: true,
      },
    }],
  );
  const [nestedAction] = prototypeConditionalBranchActions(action, { resolveVariable });
  assert.deepEqual(prototypeConditionalPlaybackAction(action, nestedAction), {
    ...nestedAction,
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.3,
    easingType: 'INOUT_CUBIC',
    easingFunction: [0.42, 0, 0.58, 1],
  });
});

test('Community fixture gates Set-variable parents and fails a false branch closed', () => {
  const action = fixtureNodeById.get('102:2801').prototypeInteractions[0].actions[0];
  const defaults = new Map([
    ['85:1517', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 10 }],
  ]);
  const unavailable = new Map([
    ['85:1517', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 0 }],
  ]);

  assert.equal(action.connectionType, 'SET_VARIABLE');
  assert.equal(
    prototypeConditionalBranchActions(action, {
      resolveVariable: (variableId) => defaults.get(variableId) || null,
    }).length,
    1,
  );
  assert.deepEqual(
    prototypeConditionalBranchActions(action, {
      resolveVariable: (variableId) => unavailable.get(variableId) || null,
    }),
    [],
  );
});

test('one decoded branch action can both set a variable and change component state', () => {
  const body = functionBody(
    'applyPrototypePlaybackAction',
    'runPrototypePlaybackInteraction',
  );

  assert.match(
    body,
    /handledVariableAction = setPrototypePlaybackVariable\(action, sourceNode\)/,
  );
  assert.doesNotMatch(
    body,
    /return setPrototypePlaybackVariable\(action, sourceNode\)/,
  );
  assert.match(body, /return handledVariableAction;/);
});

test('decoded conditional wrappers own inspector classification before parent action types', () => {
  const body = functionBody(
    'prototypeInteractionActionType',
    'prototypeInteractionActionLabel',
  );
  const conditionalIndex = body.indexOf('prototypeActionOwnsConditionalBlocks(action)');
  const mediaIndex = body.indexOf('const mediaAction');
  const connectionIndex = body.indexOf('const connectionType');
  const guardedSwap = fixtureNodeById.get('94:2034').prototypeInteractions[0].actions[0];
  const guardedIncrement = fixtureNodeById.get('102:2801').prototypeInteractions[0].actions[0];

  assert.ok(conditionalIndex >= 0);
  assert.ok(mediaIndex > conditionalIndex);
  assert.ok(connectionIndex > conditionalIndex);
  assert.equal(prototypeActionOwnsConditionalBlocks(guardedSwap), true);
  assert.equal(guardedSwap.navigationType, 'SWAP_STATE');
  assert.equal(prototypeActionOwnsConditionalBlocks(guardedIncrement), true);
  assert.equal(guardedIncrement.connectionType, 'SET_VARIABLE');
  assert.match(
    viewerSource,
    /conditionalBlocks: prototypeActionOwnsConditionalBlocks\(existing\)\s*\? cloneLocalObject\(existing\.conditionalBlocks\)/,
  );
  assert.match(
    viewerSource,
    /function mutatePrototypeConditional\([\s\S]*?String\(rootAction\?\.connectionType \|\| ''\)\.toUpperCase\(\) !== 'CONDITIONAL'\s*&& !prototypeActionOwnsConditionalBlocks\(rootAction\)[\s\S]*?function setPrototypeConditionalVariable\(/,
  );
});

test('Community cart click preserves ordered component state and variable state through reload and Restart', () => {
  const route = fixtureManifest.sourceRuntimeRoute;
  const baseline = fixtureNodeById.get(route.baselineVariantId);
  const destination = fixtureNodeById.get(route.destinationVariantId);
  const interaction = baseline.prototypeInteractions[0];
  const runtime = createFixtureRuntime();
  interaction.actions.forEach((action) => applyFixtureAction(action, runtime, route.instanceId));

  assert.equal(route.frameId, '94:1918');
  assert.equal(route.instanceId, '94:1945');
  assert.equal(prototypeInteractionDestinationLabel(destination, 'SWAP_STATE'), 'true');
  assert.deepEqual(runtime.order, [
    'variable:85:1483',
    'swap:94:2037',
    'variable:85:1517',
  ]);
  assert.deepEqual(runtime.values.get('85:1483'), {
    type: 'BOOLEAN',
    resolvedType: 'BOOLEAN',
    boolValue: true,
  });
  assert.deepEqual(runtime.values.get('85:1517'), {
    type: 'FLOAT',
    resolvedType: 'FLOAT',
    numberValue: 9,
  });
  assert.equal(runtime.swaps.get(route.instanceId), route.destinationVariantId);

  const snapshot = createPrototypePlaybackReloadSnapshot({
    state: {
      prototypeViewMode: 'present',
      prototypePlaybackActive: true,
      prototypePlaybackStartFrameId: route.frameId,
      prototypePlaybackFrameId: route.frameId,
      prototypePlaybackHistory: [route.frameId],
      prototypePlaybackSwaps: runtime.swaps,
      prototypePlaybackOverlays: [],
      prototypePlaybackVariableValues: runtime.values,
      prototypePlaybackVariableModes: new Map(),
    },
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  });
  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(snapshot),
    {
      hasFrame: (nodeId) => nodeId === route.frameId,
      hasNode: (nodeId) => [route.instanceId, route.destinationVariantId].includes(nodeId),
      hasVariable: (variableId) => ['85:1483', '85:1517'].includes(variableId),
    },
  );
  const restoredState = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);
  assert.equal(
    restoredState.prototypePlaybackSwaps.get(route.instanceId),
    route.destinationVariantId,
  );
  assert.equal(
    restoredState.prototypePlaybackVariableValues.get('85:1483').boolValue,
    true,
  );
  assert.equal(
    restoredState.prototypePlaybackVariableValues.get('85:1517').numberValue,
    9,
  );

  const restartBody = functionBody(
    'restartPrototypePlayback',
    'backPrototypePlayback',
  );
  const swapResetIndex = restartBody.indexOf('state.prototypePlaybackSwaps = new Map();');
  const valueResetIndex = restartBody.indexOf('state.prototypePlaybackVariableValues = new Map();');
  const navigateIndex = restartBody.indexOf('navigatePrototypePlaybackToFrame(');
  assert.ok(swapResetIndex >= 0);
  assert.ok(valueResetIndex > swapResetIndex);
  assert.ok(navigateIndex > valueResetIndex);
});

test('Community swapped cart descendant evaluates its condition after handoff and resumes after reload', () => {
  const route = fixtureManifest.sourceRuntimeRoute;
  const baseline = fixtureNodeById.get(route.baselineVariantId);
  const conditionalNode = fixtureNodeById.get(route.conditionalNodeId);
  const runtime = createFixtureRuntime();

  baseline.prototypeInteractions[0].actions.forEach((action) => (
    applyFixtureAction(action, runtime, route.instanceId)
  ));
  conditionalNode.prototypeInteractions[0].actions.forEach((action) => (
    applyFixtureAction(action, runtime, route.instanceId)
  ));

  assert.equal(runtime.values.get('85:1517').numberValue, 9);
  assert.equal(runtime.values.get('85:1509').numberValue, 2);
  assert.deepEqual(runtime.order.slice(-1), ['variable:85:1509']);

  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(createPrototypePlaybackReloadSnapshot({
      state: {
        prototypeViewMode: 'present',
        prototypePlaybackActive: true,
        prototypePlaybackStartFrameId: route.frameId,
        prototypePlaybackFrameId: route.frameId,
        prototypePlaybackHistory: [route.frameId],
        prototypePlaybackSwaps: runtime.swaps,
        prototypePlaybackOverlays: [],
        prototypePlaybackVariableValues: runtime.values,
        prototypePlaybackVariableModes: new Map(),
      },
      scrollOffsets: new Map(),
      sharedScrollOffsets: new Map(),
      mediaRuntimeState: new Map(),
    })),
    {
      hasFrame: (nodeId) => nodeId === route.frameId,
      hasNode: (nodeId) => [route.instanceId, route.destinationVariantId].includes(nodeId),
      hasVariable: (variableId) => ['85:1483', '85:1509', '85:1517'].includes(variableId),
    },
  );
  const restoredState = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);

  const resumed = createFixtureRuntime({
    values: restoredState.prototypePlaybackVariableValues,
    swaps: restoredState.prototypePlaybackSwaps,
  });
  conditionalNode.prototypeInteractions[0].actions.forEach((action) => (
    applyFixtureAction(action, resumed, route.instanceId)
  ));
  assert.equal(resumed.values.get('85:1509').numberValue, 3);

  resumed.values.set('85:1517', {
    type: 'FLOAT',
    resolvedType: 'FLOAT',
    numberValue: 0,
  });
  const orderBeforeFalseBranch = resumed.order.length;
  conditionalNode.prototypeInteractions[0].actions.forEach((action) => (
    applyFixtureAction(action, resumed, route.instanceId)
  ));
  assert.equal(resumed.values.get('85:1509').numberValue, 3);
  assert.equal(resumed.order.length, orderBeforeFalseBranch);
});

test('Community minus preserves true-branch precedence and every ordered else action through reload', () => {
  const route = fixtureManifest.sourceRuntimeRoute;
  const decrementNode = fixtureNodeById.get(route.decrementNodeId);
  const action = decrementNode.prototypeInteractions[0].actions[0];
  const aboveFloor = createFixtureRuntime({
    values: new Map([
      ['85:1483', { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: true }],
      ['85:1509', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 2 }],
      ['85:1517', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 9 }],
    ]),
  });
  applyFixtureAction(action, aboveFloor, route.instanceId);
  assert.equal(aboveFloor.values.get('85:1509').numberValue, 1);
  assert.equal(aboveFloor.values.get('85:1483').boolValue, true);
  assert.deepEqual(aboveFloor.order, ['variable:85:1509']);

  const atFloor = createFixtureRuntime({
    values: new Map([
      ['85:1483', { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: true }],
      ['85:1509', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 1 }],
      ['85:1517', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 9 }],
    ]),
  });
  applyFixtureAction(action, atFloor, route.instanceId);
  assert.equal(atFloor.values.get('85:1509').numberValue, 1);
  assert.equal(atFloor.values.get('85:1483').boolValue, false);
  assert.deepEqual(atFloor.order, ['variable:85:1483']);

  const parsed = parsePrototypePlaybackReloadSnapshot(
    JSON.stringify(createPrototypePlaybackReloadSnapshot({
      state: {
        prototypeViewMode: 'present',
        prototypePlaybackActive: true,
        prototypePlaybackStartFrameId: route.frameId,
        prototypePlaybackFrameId: route.frameId,
        prototypePlaybackHistory: [route.frameId],
        prototypePlaybackSwaps: new Map([[route.instanceId, route.destinationVariantId]]),
        prototypePlaybackOverlays: [],
        prototypePlaybackVariableValues: atFloor.values,
        prototypePlaybackVariableModes: new Map(),
      },
      scrollOffsets: new Map(),
      sharedScrollOffsets: new Map(),
      mediaRuntimeState: new Map(),
    })),
    {
      hasFrame: (nodeId) => nodeId === route.frameId,
      hasNode: (nodeId) => [route.instanceId, route.destinationVariantId].includes(nodeId),
      hasVariable: (variableId) => ['85:1483', '85:1509', '85:1517'].includes(variableId),
    },
  );
  const restoredState = {};
  assert.equal(applyPrototypePlaybackReloadSnapshot(parsed, {
    state: restoredState,
    scrollOffsets: new Map(),
    sharedScrollOffsets: new Map(),
    mediaRuntimeState: new Map(),
  }), true);
  assert.equal(
    restoredState.prototypePlaybackVariableValues.get('85:1483').boolValue,
    false,
  );
  assert.equal(
    restoredState.prototypePlaybackVariableValues.get('85:1509').numberValue,
    1,
  );
});

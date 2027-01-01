import assert from 'node:assert/strict';
import test from 'node:test';

import {
  prototypeActionOwnsConditionalBlocks,
  prototypeConditionIsTruthy,
  prototypeConditionalBranchActions,
  prototypeConditionalActions,
  prototypeConditionalPlaybackAction,
  prototypeVariableColor,
  prototypeVariableDataForLiteral,
  prototypeVariableExpressionLabel,
  prototypeVariableScalar,
  prototypeVariableValueRecord,
} from './prototype-variable-actions.js';

test('prototype variable literals normalize Figma boolean, number, string, and color records', () => {
  assert.deepEqual(prototypeVariableDataForLiteral('BOOLEAN', true), {
    type: 'BOOLEAN',
    resolvedType: 'BOOLEAN',
    boolValue: true,
  });
  assert.deepEqual(prototypeVariableDataForLiteral('NUMBER', '12.5'), {
    type: 'FLOAT',
    resolvedType: 'FLOAT',
    numberValue: 12.5,
  });
  assert.deepEqual(prototypeVariableDataForLiteral('STRING', 'Ready'), {
    type: 'STRING',
    resolvedType: 'STRING',
    stringValue: 'Ready',
  });
  assert.equal(
    prototypeVariableColor(prototypeVariableDataForLiteral('COLOR', { r: 1, g: 0.5, b: 0, a: 0.4 })),
    'rgba(255, 128, 0, 0.4)',
  );
});

test('prototype expressions resolve aliases and arithmetic at trigger time', () => {
  const runtime = new Map([
    ['count', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 4 }],
    ['suffix', { type: 'STRING', resolvedType: 'STRING', stringValue: ' items' }],
  ]);
  const resolveVariable = (id) => runtime.get(id) || null;
  const add = {
    type: 'EXPRESSION',
    resolvedType: 'FLOAT',
    expression: {
      function: 'ADDITION',
      arguments: [
        { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'count' },
        { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 2 },
      ],
    },
  };
  assert.equal(prototypeVariableScalar(add, { resolveVariable }), 6);
  assert.deepEqual(prototypeVariableValueRecord(add, { resolveVariable }), {
    type: 'FLOAT',
    resolvedType: 'FLOAT',
    numberValue: 6,
  });
  assert.equal(prototypeVariableScalar({
    type: 'EXPRESSION',
    resolvedType: 'STRING',
    expression: {
      function: 'ADDITION',
      arguments: [
        add,
        { type: 'ALIAS', resolvedType: 'STRING', aliasId: 'suffix' },
      ],
    },
  }, { resolveVariable }), '6 items');
});

test('prototype expression labels preserve variable names and arithmetic for authoring', () => {
  assert.equal(prototypeVariableExpressionLabel({
    type: 'EXPRESSION',
    expression: {
      function: 'SUBTRACTION',
      arguments: [
        { type: 'ALIAS', aliasId: 'count' },
        { type: 'FLOAT', numberValue: 1 },
      ],
    },
  }, {
    resolveVariableName: (id) => ({ count: 'cartIteamAvailable' })[id],
  }), 'cartIteamAvailable - 1');
});

test('matching conditional Change-to branches inherit only missing parent transition metadata', () => {
  const parent = {
    navigationType: 'SWAP_STATE',
    destinationId: 'variant-on',
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.3,
    easingType: 'INOUT_CUBIC',
    easingFunction: [0.42, 0, 0.58, 1],
  };
  const nested = {
    navigationType: 'SWAP_STATE',
    destinationId: 'variant-on',
    connectionType: 'SET_VARIABLE',
  };
  assert.deepEqual(prototypeConditionalPlaybackAction(parent, nested), {
    ...nested,
    transitionType: 'SMART_ANIMATE',
    transitionDuration: 0.3,
    easingType: 'INOUT_CUBIC',
    easingFunction: [0.42, 0, 0.58, 1],
  });
  assert.equal(prototypeConditionalPlaybackAction(
    parent,
    { ...nested, destinationId: 'variant-other' },
  ).transitionType, undefined);
});

test('prototype conditional selects the first true block and otherwise the else block', () => {
  const runtime = new Map([
    ['count', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 5 }],
  ]);
  const resolveVariable = (id) => runtime.get(id) || null;
  const condition = {
    type: 'EXPRESSION',
    resolvedType: 'BOOLEAN',
    expression: {
      function: 'GREATER_THAN_OR_EQUAL',
      arguments: [
        { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'count' },
        { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 5 },
      ],
    },
  };
  const action = {
    conditionalBlocks: [
      { condition, actions: [{ connectionType: 'SET_VARIABLE', variableId: 'complete' }] },
      { actions: [{ connectionType: 'BACK' }] },
    ],
  };
  assert.equal(prototypeConditionIsTruthy(condition, { resolveVariable }), true);
  assert.deepEqual(prototypeConditionalActions(action, { resolveVariable }), [
    { connectionType: 'SET_VARIABLE', variableId: 'complete' },
  ]);
  runtime.set('count', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 4 });
  assert.deepEqual(prototypeConditionalActions(action, { resolveVariable }), [
    { connectionType: 'BACK' },
  ]);
});

test('prototype conditional preserves every ordered action across decoded else blocks', () => {
  const action = {
    conditionalBlocks: [
      {
        condition: {
          type: 'BOOLEAN',
          resolvedType: 'BOOLEAN',
          boolValue: false,
        },
        actions: [{ connectionType: 'BACK' }],
      },
      {
        actions: [{
          connectionType: 'SET_VARIABLE',
          variableId: 'added',
          variableValue: {
            type: 'BOOLEAN',
            resolvedType: 'BOOLEAN',
            boolValue: false,
          },
        }],
      },
      {
        actions: [{ connectionType: 'SET_VARIABLE' }],
      },
    ],
  };

  assert.deepEqual(prototypeConditionalActions(action), [
    {
      connectionType: 'SET_VARIABLE',
      variableId: 'added',
      variableValue: {
        type: 'BOOLEAN',
        resolvedType: 'BOOLEAN',
        boolValue: false,
      },
    },
    { connectionType: 'SET_VARIABLE' },
  ]);
});

test('decoded conditional branches gate non-CONDITIONAL parent action records', () => {
  const resolveVariable = (id) => (
    id === 'available'
      ? { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 1 }
      : id === 'added'
        ? { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: false }
        : null
  );
  const guardedIncrement = {
    connectionType: 'SET_VARIABLE',
    variableId: 'count',
    conditionalBlocks: [{
      condition: {
        type: 'EXPRESSION',
        resolvedType: 'BOOLEAN',
        expression: {
          function: 'GREATER_THAN',
          arguments: [
            { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'available' },
            { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 0 },
          ],
        },
      },
      actions: [{
        connectionType: 'SET_VARIABLE',
        variableId: 'count',
        variableValue: { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 2 },
      }],
    }],
  };
  const guardedComponentChange = {
    connectionType: 'INTERNAL_NODE',
    navigationType: 'SWAP_STATE',
    destinationId: 'added=true',
    conditionalBlocks: [{
      condition: {
        type: 'EXPRESSION',
        resolvedType: 'BOOLEAN',
        expression: {
          function: 'EQUALS',
          arguments: [
            { type: 'ALIAS', resolvedType: 'BOOLEAN', aliasId: 'added' },
            { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: false },
          ],
        },
      },
      actions: [{
        connectionType: 'SET_VARIABLE',
        navigationType: 'SWAP_STATE',
        destinationId: 'added=true',
        variableId: 'added',
        variableValue: { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: true },
      }],
    }],
  };

  assert.deepEqual(
    prototypeConditionalBranchActions(guardedIncrement, { resolveVariable }),
    guardedIncrement.conditionalBlocks[0].actions,
  );
  assert.deepEqual(
    prototypeConditionalBranchActions(guardedComponentChange, { resolveVariable }),
    guardedComponentChange.conditionalBlocks[0].actions,
  );
  assert.equal(prototypeActionOwnsConditionalBlocks(guardedIncrement), true);
  assert.equal(prototypeActionOwnsConditionalBlocks(guardedComponentChange), true);
  assert.equal(prototypeActionOwnsConditionalBlocks({ connectionType: 'CONDITIONAL' }), false);
  assert.equal(
    prototypeConditionalBranchActions({ connectionType: 'SET_VARIABLE' }, { resolveVariable }),
    null,
  );
});

test('prototype variable alias cycles fail closed', () => {
  const aliases = new Map([
    ['left', { type: 'ALIAS', aliasId: 'right' }],
    ['right', { type: 'ALIAS', aliasId: 'left' }],
  ]);
  const resolveVariable = (id) => aliases.get(id) || null;
  assert.equal(prototypeVariableScalar({ type: 'ALIAS', aliasId: 'left' }, { resolveVariable }), null);
});

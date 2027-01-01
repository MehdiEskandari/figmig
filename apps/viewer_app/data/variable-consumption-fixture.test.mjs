import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { resolveVariableBoundNode } from './variable-consumption.js';
import { prototypeVariableScalar } from '../viewer-app/prototype-variable-actions.js';

const manifestUrl = new URL(
  '../../converter_app/jobs/0d3b1a4e4e5140318c71113cd6171a61/manifest.json',
  import.meta.url,
);
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));

function fixtureExpressionResolver(runtime) {
  return (value) => {
    const resolved = prototypeVariableScalar(value, {
      resolveVariable: (aliasId) => runtime.get(aliasId) || null,
    });
    return resolved === null ? undefined : resolved;
  };
}

test('Community fixture preserves expression-backed Boolean and String node bindings', () => {
  const visibilityNode = nodeById.get('69:1553');
  const textNode = nodeById.get('69:1564');

  assert.deepEqual(visibilityNode.variableBindings, [{
    field: 'VISIBLE',
    value: {
      type: 'EXPRESSION',
      resolvedType: 'BOOLEAN',
      expression: {
        function: 'IS_TRUTHY',
        arguments: [{ type: 'ALIAS', resolvedType: 'BOOLEAN', aliasId: '85:1483' }],
      },
    },
  }]);
  assert.deepEqual(textNode.variableBindings, [{
    field: 'TEXT_DATA',
    value: {
      type: 'EXPRESSION',
      resolvedType: 'STRING',
      expression: {
        function: 'STRINGIFY',
        arguments: [{ type: 'ALIAS', resolvedType: 'FLOAT', aliasId: '85:1509' }],
      },
    },
  }]);
});

test('Community fixture consumers re-resolve runtime Boolean and Number values through their expressions', () => {
  const runtime = new Map([
    ['85:1483', { type: 'BOOLEAN', resolvedType: 'BOOLEAN', boolValue: true }],
    ['85:1509', { type: 'FLOAT', resolvedType: 'FLOAT', numberValue: 7 }],
  ]);
  const options = {
    resolveExpression: fixtureExpressionResolver(runtime),
  };

  const unresolvedVisible = resolveVariableBoundNode(nodeById.get('69:1553'));
  const unresolvedText = resolveVariableBoundNode(nodeById.get('69:1564'));
  const visible = resolveVariableBoundNode(nodeById.get('69:1553'), null, options);
  const text = resolveVariableBoundNode(nodeById.get('69:1564'), null, options);

  assert.equal(unresolvedVisible.visible, false, 'pre-fix ingress retained the stored Boolean');
  assert.equal(unresolvedText.text, '1', 'pre-fix ingress retained the stored string');
  assert.equal(visible.visible, true);
  assert.equal(text.text, '7');
  assert.equal(text.characters, '7');
});

test('viewer runtime injects the bounded expression evaluator into scalar and node binding owners', () => {
  assert.match(viewerSource, /prototypeVariableScalar,/);
  assert.match(
    viewerSource,
    /function resolvedVariableBindingExpression\([\s\S]*expressionFunction !== 'IS_TRUTHY'[\s\S]*expressionFunction !== 'STRINGIFY'[\s\S]*prototypeVariableScalar\(/,
  );
  assert.match(
    viewerSource,
    /function resolvedVariableBindingScalar\([\s\S]*resolvedVariableBindingExpression/,
  );
  assert.match(
    viewerSource,
    /function resolveNodeVariableBindings\([\s\S]*resolveExpression: resolvedVariableBindingExpression/,
  );
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  paintColorVariableId,
  paintWithoutColorVariableBinding,
} from './paint-variable-bindings.js';

test('reads canonical and compatible Figma paint color binding carriers', () => {
  assert.equal(paintColorVariableId({ colorVariableId: 'canonical' }), 'canonical');
  assert.equal(paintColorVariableId({ colorVar: { value: { aliasId: 'decoder' } } }), 'decoder');
  assert.equal(paintColorVariableId({ boundVariables: { color: { type: 'VARIABLE_ALIAS', id: 'plugin' } } }), 'plugin');
  assert.equal(paintColorVariableId({ variableBindings: { color: { aliasId: 'object' } } }), 'object');
  assert.equal(paintColorVariableId({ variableBindings: [{ field: 'COLOR', value: { aliasId: 'array' } }] }), 'array');
});

test('detaches the color carrier and materializes the active-mode value', () => {
  assert.deepEqual(
    paintWithoutColorVariableBinding(
      { type: 'SOLID', color: '#ffffff', colorVariableId: 'theme-color', opacity: 0.75 },
      'rgba(12, 34, 56, 1)',
    ),
    { type: 'SOLID', color: 'rgba(12, 34, 56, 1)', opacity: 0.75 },
  );
});

test('preserves unrelated plugin binding carriers while removing color', () => {
  const detached = paintWithoutColorVariableBinding({
    boundVariables: {
      color: { id: 'brand' },
      opacity: { id: 'opacity' },
    },
    variableBindings: [
      { field: 'COLOR', value: { aliasId: 'brand' } },
      { field: 'OPACITY', value: { aliasId: 'opacity' } },
    ],
  });
  assert.deepEqual(detached.boundVariables, { opacity: { id: 'opacity' } });
  assert.deepEqual(detached.variableBindings, [
    { field: 'OPACITY', value: { aliasId: 'opacity' } },
  ]);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mergedTextStyleVariableBindings,
  textStyleVariableBindings,
} from './variable-style-bindings.js';

test('extracts only text-style-owned variable bindings', () => {
  const node = {
    variableBindings: [
      { field: 'FONT_SIZE', value: { aliasId: 'font-size' } },
      { field: 'LINE_HEIGHT', value: { aliasId: 'line-height' } },
      { field: 'TEXT_DATA', value: { aliasId: 'copy' } },
      { field: 'WIDTH', value: { aliasId: 'width' } },
    ],
  };
  assert.deepEqual(textStyleVariableBindings(node), node.variableBindings.slice(0, 2));
  assert.notEqual(textStyleVariableBindings(node)[0], node.variableBindings[0]);
});

test('applying a variable-backed text style replaces typography bindings but preserves content and layout bindings', () => {
  const target = {
    variableBindings: [
      { field: 'FONT_SIZE', value: { aliasId: 'old-size' } },
      { field: 'TEXT_DATA', value: { aliasId: 'copy' } },
      { field: 'WIDTH', value: { aliasId: 'width' } },
    ],
  };
  const style = {
    variableBindings: [
      { field: 'FONT_SIZE', value: { aliasId: 'new-size' } },
      { field: 'FONT_WEIGHT', value: { aliasId: 'weight' } },
    ],
  };
  assert.deepEqual(mergedTextStyleVariableBindings(target, style), [
    target.variableBindings[1],
    target.variableBindings[2],
    style.variableBindings[0],
    style.variableBindings[1],
  ]);
});

test('applying an unbound text style detaches only typography variables', () => {
  const target = {
    variableBindings: [
      { field: 'FONT_STYLE', value: { aliasId: 'style' } },
      { field: 'TEXT_DATA', value: { aliasId: 'copy' } },
    ],
  };
  assert.deepEqual(mergedTextStyleVariableBindings(target, {}), [target.variableBindings[1]]);
  assert.equal(mergedTextStyleVariableBindings({ variableBindings: target.variableBindings.slice(0, 1) }, {}), undefined);
});

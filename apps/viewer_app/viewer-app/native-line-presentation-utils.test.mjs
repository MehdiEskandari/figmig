import test from 'node:test';
import assert from 'node:assert/strict';

import {
  nativeLineHeightIsEditable,
  nativeLineInspectorTitle,
  nativeLinePresentationKind,
} from './native-line-presentation-utils.js';

test('pure Line retains its title and fixed zero Height', () => {
  const node = { type: 'LINE', nativeToolKind: 'line', strokeStartCap: 'NONE', strokeEndCap: 'NONE' };
  assert.equal(nativeLinePresentationKind(node), 'line');
  assert.equal(nativeLineInspectorTitle(node), 'Line');
  assert.equal(nativeLineHeightIsEditable(node), false);
});

test('round and square endpoints present as editable Figma Vector paths', () => {
  for (const cap of ['ROUND', 'SQUARE']) {
    const node = { type: 'LINE', nativeToolKind: 'line', strokeStartCap: 'NONE', strokeEndCap: cap };
    assert.equal(nativeLinePresentationKind(node), 'vector-path');
    assert.equal(nativeLineInspectorTitle(node), 'Vector path');
    assert.equal(nativeLineHeightIsEditable(node), true);
  }
});

test('arrowhead caps convert either Line or Arrow tool output to Arrow presentation', () => {
  for (const cap of ['ARROW_LINES', 'ARROW_EQUILATERAL', 'TRIANGLE_FILLED', 'DIAMOND_FILLED', 'CIRCLE_FILLED']) {
    const node = { type: 'LINE', nativeToolKind: 'line', strokeStartCap: 'NONE', strokeEndCap: cap };
    assert.equal(nativeLinePresentationKind(node), 'arrow');
    assert.equal(nativeLineInspectorTitle(node), 'Arrow');
    assert.equal(nativeLineHeightIsEditable(node), true);
  }
});

test('removing both arrow-tool endpoints returns to Line presentation', () => {
  const node = { type: 'LINE', nativeToolKind: 'arrow', strokeStartCap: 'NONE', strokeEndCap: 'NONE' };
  assert.equal(nativeLinePresentationKind(node), 'line');
  assert.equal(nativeLineInspectorTitle(node), 'Line');
  assert.equal(nativeLineHeightIsEditable(node), false);
});

test('a Line whose endpoint was customized remains an editable Vector path after both caps are removed', () => {
  const node = {
    type: 'LINE',
    nativeToolKind: 'line',
    strokeStartCap: 'NONE',
    strokeEndCap: 'NONE',
    strokeEndpointCustomized: true,
  };
  assert.equal(nativeLinePresentationKind(node), 'vector-path');
  assert.equal(nativeLineInspectorTitle(node), 'Vector path');
  assert.equal(nativeLineHeightIsEditable(node), true);
});

test('legacy conversion metadata does not change native Line presentation', () => {
  const node = {
    type: 'LINE',
    nativeToolKind: 'line',
    nativeLineConvertedToVector: true,
    strokeStartCap: 'NONE',
    strokeEndCap: 'NONE',
  };
  assert.equal(nativeLinePresentationKind(node), 'line');
  assert.equal(nativeLineInspectorTitle(node), 'Line');
  assert.equal(nativeLineHeightIsEditable(node), false);
});

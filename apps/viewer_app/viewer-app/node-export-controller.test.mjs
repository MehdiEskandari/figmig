import assert from 'node:assert/strict';
import test from 'node:test';

import { createNodeExportController } from './node-export-controller.js';

test('copyNodeBranchToClipboard serializes missing branch and fails with hint', async () => {
  let hint = '';
  const controller = createNodeExportController({
    nodeById: new Map(),
    childrenById: new Map(),
    copyTextToClipboard: async () => true,
    flashToolHint: (message) => {
      hint = message;
    },
  });
  const result = await controller.copyNodeBranchToClipboard('missing');
  assert.equal(result, false);
  assert.equal(hint, 'Nothing is available to copy for that layer.');
});

test('copyNodeBranchToClipboard copies nested branch and includes children', async () => {
  let copiedText = '';
  const nodeById = new Map([
    ['p1', { id: 'p1', type: 'PAGE' }],
    ['a', { id: 'a', type: 'FRAME', children: ['b', 'c'] }],
    ['b', { id: 'b', type: 'RECTANGLE', x: 1 }],
    ['c', { id: 'c', type: 'ELLIPSE', x: 2 }],
  ]);
  const controller = createNodeExportController({
    nodeById,
    childrenById: new Map([['a', ['b', 'c']]]),
    copyTextToClipboard: async (text) => {
      copiedText = text;
      return true;
    },
    flashToolHint: () => {},
  });
  const result = await controller.copyNodeBranchToClipboard('a');
  const parsed = JSON.parse(copiedText);
  assert.equal(result, true);
  assert.equal(parsed.id, 'a');
  assert.equal(parsed.type, 'FRAME');
  assert.equal(Array.isArray(parsed.children), true);
  assert.equal(parsed.children.length, 2);
  assert.equal(parsed.children[0].id, 'b');
});

test('copyNodeBranchToClipboard surfaces copy failure hint', async () => {
  let hint = '';
  const nodeById = new Map([
    ['a', { id: 'a', type: 'FRAME', x: 1 }],
  ]);
  const controller = createNodeExportController({
    nodeById,
    childrenById: new Map(),
    copyTextToClipboard: async () => false,
    flashToolHint: (message) => {
      hint = message;
    },
  });
  const result = await controller.copyNodeBranchToClipboard('a');
  assert.equal(result, false);
  assert.equal(hint, 'Copy failed in this browser context.');
});

import assert from 'node:assert/strict';
import test from 'node:test';

import { createNodeOrderUtils } from '../core/node-order.js';
import { layerTreeDisplayOrderForParent } from './layer-tree-order-utils.js';

const APPLE_PAY_ROOT = {
  id: '74:2920',
  name: 'Apple Pay',
  type: 'FRAME',
  pageId: '1002:6666',
  parentId: '1002:6666',
  layoutMode: 'VERTICAL',
};

const APPLE_PAY_CHILDREN_IN_DECODER_RECORD_ORDER = [
  {
    id: '74:2922',
    name: '_Component Type',
    parentId: APPLE_PAY_ROOT.id,
    pageId: APPLE_PAY_ROOT.pageId,
    parentPosition: '!OOQQ7',
    y: 1612,
  },
  {
    id: '74:2923',
    name: 'ApplePay',
    parentId: APPLE_PAY_ROOT.id,
    pageId: APPLE_PAY_ROOT.pageId,
    parentPosition: '!OOQR"',
    y: 1764,
  },
  {
    id: '126:5826',
    name: '_Component Type',
    parentId: APPLE_PAY_ROOT.id,
    pageId: APPLE_PAY_ROOT.pageId,
    parentPosition: '!OOQQ%',
    y: 276,
  },
  {
    id: '126:6635',
    name: 'Helper(s)',
    parentId: APPLE_PAY_ROOT.id,
    pageId: APPLE_PAY_ROOT.pageId,
    parentPosition: '!OOQQ.',
    y: 428,
  },
  {
    id: '140:5524',
    name: 'Header + Icon',
    parentId: APPLE_PAY_ROOT.id,
    pageId: APPLE_PAY_ROOT.pageId,
    parentPosition: '!OOQP',
    y: 64,
  },
];

test('iOS Apple Pay keeps decoded Figma sibling order through Auto Layout Layers display', () => {
  const nodeById = new Map([
    [APPLE_PAY_ROOT.id, APPLE_PAY_ROOT],
    ...APPLE_PAY_CHILDREN_IN_DECODER_RECORD_ORDER.map((node) => [node.id, node]),
  ]);
  const { compareNodeTreeOrder } = createNodeOrderUtils({
    getNodeById: (nodeId) => nodeById.get(nodeId),
  });
  const sceneOrder = APPLE_PAY_CHILDREN_IN_DECODER_RECORD_ORDER
    .slice()
    .sort(compareNodeTreeOrder)
    .map((node) => node.id);

  assert.deepEqual(sceneOrder, [
    '140:5524',
    '126:5826',
    '126:6635',
    '74:2922',
    '74:2923',
  ]);
  assert.deepEqual(
    layerTreeDisplayOrderForParent(sceneOrder, APPLE_PAY_ROOT),
    sceneOrder,
  );
  assert.deepEqual(
    APPLE_PAY_CHILDREN_IN_DECODER_RECORD_ORDER.map((node) => node.id),
    ['74:2922', '74:2923', '126:5826', '126:6635', '140:5524'],
  );
});

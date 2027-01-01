import assert from 'node:assert/strict';
import test from 'node:test';

import { createNodeTypeUtils } from './node-type-utils.js';

function createFixture(overrides = {}) {
  const nodeById = new Map([
    ['page', { id: 'page', type: 'PAGE', visible: true }],
    ['frame', { id: 'frame', type: 'FRAME', componentPropDefs: [{ id: 'p' }], parentId: 'page' }],
    ['symbol-a', { id: 'symbol-a', type: 'SYMBOL', kind: 'variant', parentId: 'frame' }],
    ['symbol-b', { id: 'symbol-b', type: 'SYMBOL', parentId: 'page' }],
    ['variant-child', { id: 'variant-child', type: 'RECTANGLE', parentId: 'symbol-a' }],
    ['line-node', { id: 'line-node', type: 'LINE', parentId: 'page' }],
    ['text-node', { id: 'text-node', type: 'TEXT', parentId: 'page' }],
  ]);
  const childrenById = new Map([
    ['frame', ['symbol-a']],
    ['symbol-a', ['variant-child']],
  ]);
  const state = {
    activeTool: 'move',
    activeShape: 'rectangle',
    ...overrides.state,
  };
  const config = {
    nodeById,
    childrenById,
    state,
    hasVectorData: (node) => node?.type === 'VECTOR',
    BOOLEAN_OPERATION_VALUES: new Set(['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE']),
    SHAPE_TOOL_CONFIG: {
      rectangle: { drawable: true, label: 'Rectangle', matches: new Set(['RECTANGLE']) },
      line: { drawable: true, label: 'Line', matches: new Set(['LINE']) },
      arrow: { drawable: false, label: 'Arrow', matches: new Set(['ARROW']) },
    },
    localObjectKindLabel: () => 'Layer',
    currentShapeTool: () => ({ label: 'Rectangle', drawable: true, matches: new Set(['RECTANGLE']) }),
    ...overrides.config,
  };
  return { ...config, ...createNodeTypeUtils(config) };
}

test('fmt and shortType normalize values', () => {
  const { fmt, shortType } = createFixture();
  assert.equal(fmt(1234), '1,234');
  assert.equal(fmt('bad'), '-');
  assert.equal(shortType('AUTO_LAYOUT'), 'AUTO LAYOUT');
  assert.equal(shortType(''), 'UNKNOWN');
});

test('symbol and variant detection uses symbol-child metadata', () => {
  const {
    isComponentSetNode,
    isVariantNode,
    isPersistentComponentLabelNode,
    restingSelectionMetadataVisible,
    layerIconKey,
    symbolChildIds,
  } = createFixture();
  assert.equal(isComponentSetNode({ type: 'FRAME', componentPropDefs: [{ id: 'x' }], id: 'frame' }), true);
  assert.equal(isVariantNode({ type: 'SYMBOL', parentId: 'frame', kind: 'variant' }), true);
  assert.equal(isPersistentComponentLabelNode({ id: 'frame', type: 'FRAME', kind: 'COMPONENT_SET' }), true);
  assert.equal(isPersistentComponentLabelNode({ id: 'symbol-a', type: 'SYMBOL', parentId: 'frame' }), false);
  assert.equal(isPersistentComponentLabelNode({ id: 'symbol-b', type: 'SYMBOL', parentId: 'page' }), true);
  assert.equal(isPersistentComponentLabelNode({ id: 'instance', type: 'INSTANCE', parentId: 'page' }), false);
  assert.equal(restingSelectionMetadataVisible({ id: 'instance', type: 'INSTANCE' }), false);
  assert.equal(restingSelectionMetadataVisible({ id: 'frame', type: 'FRAME' }), true);
  assert.equal(restingSelectionMetadataVisible({ id: 'component', type: 'COMPONENT' }), true);
  assert.equal(layerIconKey({ type: 'SYMBOL', parentId: 'frame', kind: 'variant' }), 'variant');
  assert.equal(symbolChildIds('frame').includes('symbol-a'), true);
  assert.equal(symbolChildIds('frame').length, 1);
});

test('boolean helpers normalize known operations', () => {
  const { normalizeBooleanOperation, booleanOperationLabel, booleanOperationNodeName } = createFixture();
  assert.equal(normalizeBooleanOperation(' subtract '), 'SUBTRACT');
  assert.equal(normalizeBooleanOperation('xor'), 'EXCLUDE');
  assert.equal(normalizeBooleanOperation('missing'), 'UNION');
  assert.equal(booleanOperationLabel('INTERSECT'), 'Intersect');
  assert.equal(booleanOperationLabel('XOR'), 'Exclude');
  assert.equal(booleanOperationNodeName('EXCLUDE'), 'Exclude');
});

test('shape and tool predicates route ancestors and selection', () => {
  const { isShapeNode, isPenToolTarget, isShapeToolTarget, isFrameToolTarget, findMatchingAncestor } = createFixture();
  assert.equal(isShapeNode({ type: 'LINE' }), true);
  assert.equal(isPenToolTarget({ type: 'VECTOR' }), true);
  assert.equal(isFrameToolTarget({ type: 'FRAME' }), true);
  assert.equal(findMatchingAncestor('variant-child', (node) => node.id === 'frame'), 'frame');
  assert.equal(isShapeToolTarget({ type: 'RECTANGLE' }, 'rectangle'), true);
  assert.equal(isShapeToolTarget({ type: 'LINE' }, 'line'), true);
});

test('resolveSelectionForActiveTool delegates by active tool state', () => {
  const { resolveSelectionForActiveTool, findMatchingAncestor } = createFixture({
    state: {
      activeTool: 'text',
      activeShape: 'rectangle',
    },
  });
  assert.equal(resolveSelectionForActiveTool('text-node'), 'text-node');
  assert.equal(resolveSelectionForActiveTool('variant-child'), null);
});

test('toolMissMessage and layer naming helpers are stable', () => {
  const { toolMissMessage, nodeKind, layerGlyph, textAutoResizeLabel, layerIconKey } = createFixture({
    config: {
      localObjectKindLabel: () => 'Object',
      currentShapeTool: () => ({ label: 'Shape', drawable: true }),
    },
    state: {
      activeTool: 'shape',
      activeShape: 'arrow',
    },
  });
  const message = toolMissMessage();
  assert.ok(typeof message === 'string' && message.includes('layer under the cursor'));
  assert.equal(nodeKind({ type: 'TEXT' }), 'TEXT');
  assert.equal(layerGlyph({ type: 'IMAGE' }), 'IM');
  assert.equal(textAutoResizeLabel('HEIGHT'), 'Auto height');
  assert.equal(layerIconKey({ type: 'FRAME' }), 'frame');
  assert.equal(layerIconKey({ type: 'FRAME', fills: [{ type: 'IMAGE' }] }), 'frame');
  assert.equal(layerIconKey({ type: 'SECTION' }), 'section');
  assert.equal(layerIconKey({ type: 'SLICE' }), 'slice');
  assert.equal(
    layerIconKey({ type: 'FRAME', layoutMode: 'HORIZONTAL', counterAxisAlignItems: 'CENTER' }),
    'auto-layout-horizontal-center',
  );
  assert.equal(
    layerIconKey({ type: 'FRAME', layoutMode: 'HORIZONTAL' }),
    'auto-layout-horizontal',
  );
  assert.equal(layerIconKey({ type: 'ROUNDED_RECTANGLE', fills: [{ type: 'IMAGE' }] }), 'image');
  assert.equal(layerIconKey({ type: 'ROUNDED_RECTANGLE', fills: [{ type: 'VIDEO' }] }), 'video');
  assert.equal(layerIconKey({ type: 'ROUNDED_RECTANGLE', fills: [{ type: 'VIDEO', visible: false }] }), 'video');
  assert.equal(layerIconKey({ type: 'RECTANGLE', fills: [{ type: 'IMAGE', visible: false }] }), 'rectangle');
  assert.equal(layerIconKey({ type: 'ELLIPSE', mask: true }), 'mask');
  assert.equal(layerIconKey({ type: 'RECTANGLE', isMask: true }), 'mask');
});

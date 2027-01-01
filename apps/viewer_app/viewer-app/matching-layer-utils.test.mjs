import assert from 'node:assert/strict';
import test from 'node:test';

import {
  matchingDocumentLayerIds,
  matchingPrototypeInteractionTargets,
  prototypeInteractionActionDestinationSignature,
} from './matching-layer-utils.js';

function harness(nodes) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map();
  nodes.forEach((node) => {
    if (!children.has(node.parentId || '')) children.set(node.parentId || '', []);
    children.get(node.parentId || '').push(node.id);
  });
  return (id) => matchingDocumentLayerIds(id, {
    getNode: (nodeId) => byId.get(nodeId) || null,
    getChildren: (nodeId) => children.get(nodeId) || [],
  });
}

test('matches the same named hierarchy slot across same named top-level frames', () => {
  const match = harness([
    { id: 'page', type: 'CANVAS' },
    { id: 'frame-a', parentId: 'page', type: 'FRAME', name: 'Card' },
    { id: 'frame-b', parentId: 'page', type: 'FRAME', name: 'Card' },
    { id: 'label-a', parentId: 'frame-a', type: 'TEXT', name: 'Label' },
    { id: 'label-b', parentId: 'frame-b', type: 'TEXT', name: 'Label' },
  ]);

  assert.deepEqual(match('label-a'), ['label-a', 'label-b']);
});

test('top-level frame names are ignored while matching descendant hierarchy', () => {
  const match = harness([
    { id: 'page', type: 'CANVAS' },
    { id: 'frame-a', parentId: 'page', type: 'FRAME', name: 'Auto play' },
    { id: 'frame-b', parentId: 'page', type: 'FRAME', name: 'Pause' },
    { id: 'video-a', parentId: 'frame-a', type: 'ROUNDED_RECTANGLE', name: 'video' },
    { id: 'video-b', parentId: 'frame-b', type: 'ROUNDED_RECTANGLE', name: 'video' },
  ]);

  assert.deepEqual(match('video-a'), ['video-a', 'video-b']);
});

test('matches across manifest page buckets when the page is not a document node', () => {
  const match = harness([
    { id: 'frame-a', parentId: 'page', pageId: 'page', type: 'FRAME', name: 'Card' },
    { id: 'frame-b', parentId: 'page', pageId: 'page', type: 'FRAME', name: 'Card' },
    { id: 'label-a', parentId: 'frame-a', pageId: 'page', type: 'TEXT', name: 'Label' },
    { id: 'label-b', parentId: 'frame-b', pageId: 'page', type: 'TEXT', name: 'Label' },
  ]);

  assert.deepEqual(match('label-a'), ['label-a', 'label-b']);
});

test('rejects a different nested parent name or hierarchy slot', () => {
  const match = harness([
    { id: 'page', type: 'CANVAS' },
    { id: 'frame-a', parentId: 'page', type: 'FRAME', name: 'Auto play' },
    { id: 'frame-b', parentId: 'page', type: 'FRAME', name: 'Pause' },
    { id: 'panel-a', parentId: 'frame-a', type: 'FRAME', name: 'Controls' },
    { id: 'panel-b', parentId: 'frame-b', type: 'FRAME', name: 'Footer' },
    { id: 'label-a', parentId: 'panel-a', type: 'TEXT', name: 'Label' },
    { id: 'label-b', parentId: 'panel-b', type: 'TEXT', name: 'Label' },
  ]);

  assert.deepEqual(match('label-a'), ['label-a']);
});

test('component variants ignore variant root names but preserve nested hierarchy', () => {
  const match = harness([
    { id: 'page', type: 'CANVAS' },
    { id: 'set', parentId: 'page', type: 'FRAME', kind: 'COMPONENT_SET', name: 'Button' },
    { id: 'variant-a', parentId: 'set', type: 'SYMBOL', kind: 'VARIANT', name: 'State=Default' },
    { id: 'variant-b', parentId: 'set', type: 'SYMBOL', kind: 'VARIANT', name: 'State=Hover' },
    { id: 'label-a', parentId: 'variant-a', type: 'TEXT', name: 'Label' },
    { id: 'label-b', parentId: 'variant-b', type: 'TEXT', name: 'Label' },
  ]);

  assert.deepEqual(match('variant-a'), ['variant-a', 'variant-b']);
  assert.deepEqual(match('label-a'), ['label-a', 'label-b']);
});

test('component variants recover one unambiguous semantic sibling after optional layers shift its index', () => {
  const match = harness([
    { id: 'page', type: 'CANVAS' },
    { id: 'set', parentId: 'page', type: 'FRAME', kind: 'COMPONENT_SET', name: 'Button' },
    { id: 'variant-icon', parentId: 'set', type: 'SYMBOL', kind: 'VARIANT', name: 'Icon=Right' },
    { id: 'variant-none', parentId: 'set', type: 'SYMBOL', kind: 'VARIANT', name: 'Icon=None' },
    { id: 'icon', parentId: 'variant-icon', type: 'INSTANCE', name: 'Icon' },
    { id: 'label-icon', parentId: 'variant-icon', type: 'TEXT', name: 'Button' },
    { id: 'label-none', parentId: 'variant-none', type: 'TEXT', name: 'Button' },
  ]);

  assert.deepEqual(match('label-icon'), ['label-icon', 'label-none']);
});

test('semantic sibling fallback fails closed when the shifted layer is ambiguous', () => {
  const match = harness([
    { id: 'page', type: 'CANVAS' },
    { id: 'set', parentId: 'page', type: 'FRAME', kind: 'COMPONENT_SET', name: 'Button' },
    { id: 'variant-a', parentId: 'set', type: 'SYMBOL', kind: 'VARIANT', name: 'State=A' },
    { id: 'variant-b', parentId: 'set', type: 'SYMBOL', kind: 'VARIANT', name: 'State=B' },
    { id: 'spacer-a-1', parentId: 'variant-a', type: 'RECTANGLE', name: 'Spacer 1' },
    { id: 'spacer-a-2', parentId: 'variant-a', type: 'RECTANGLE', name: 'Spacer 2' },
    { id: 'icon-a', parentId: 'variant-a', type: 'INSTANCE', name: 'Icon' },
    { id: 'icon-b-1', parentId: 'variant-b', type: 'INSTANCE', name: 'Icon' },
    { id: 'icon-b-2', parentId: 'variant-b', type: 'INSTANCE', name: 'Icon' },
  ]);

  assert.deepEqual(match('icon-a'), ['icon-a']);
});

test('section ownership prevents matching across sections', () => {
  const match = harness([
    { id: 'page', type: 'CANVAS' },
    { id: 'section-a', parentId: 'page', type: 'SECTION', name: 'A' },
    { id: 'section-b', parentId: 'page', type: 'SECTION', name: 'B' },
    { id: 'frame-a', parentId: 'section-a', type: 'FRAME', name: 'Card' },
    { id: 'frame-b', parentId: 'section-b', type: 'FRAME', name: 'Card' },
    { id: 'label-a', parentId: 'frame-a', type: 'TEXT', name: 'Label' },
    { id: 'label-b', parentId: 'frame-b', type: 'TEXT', name: 'Label' },
  ]);

  assert.deepEqual(match('label-a'), ['label-a']);
});

test('unrenamed text can match by text style while content differs', () => {
  const match = harness([
    { id: 'page', type: 'CANVAS' },
    { id: 'frame-a', parentId: 'page', type: 'FRAME', name: 'Card' },
    { id: 'frame-b', parentId: 'page', type: 'FRAME', name: 'Card' },
    { id: 'label-a', parentId: 'frame-a', type: 'TEXT', name: 'Hello', text: 'Hello', textStyleId: 'body' },
    { id: 'label-b', parentId: 'frame-b', type: 'TEXT', name: 'World', text: 'World', textStyleId: 'body' },
  ]);

  assert.deepEqual(match('label-a'), ['label-a', 'label-b']);
});

test('top-level frames themselves do not become matching selections', () => {
  const match = harness([
    { id: 'page', type: 'CANVAS' },
    { id: 'frame-a', parentId: 'page', type: 'FRAME', name: 'Card' },
    { id: 'frame-b', parentId: 'page', type: 'FRAME', name: 'Card' },
  ]);

  assert.deepEqual(match('frame-a'), ['frame-a']);
});

test('matching interactions require the same action and destination on matching objects', () => {
  const nodes = [
    { id: 'page', type: 'CANVAS' },
    { id: 'frame-a', parentId: 'page', type: 'FRAME', name: 'One' },
    { id: 'frame-b', parentId: 'page', type: 'FRAME', name: 'Two' },
    {
      id: 'card-a', parentId: 'frame-a', type: 'INSTANCE', name: 'Card',
      prototypeInteractions: [{
        id: 'press-a',
        event: { interactionType: 'ON_PRESS' },
        actions: [{ navigationType: 'SWAP_STATE', destinationId: 'pressed' }],
      }],
    },
    {
      id: 'card-b', parentId: 'frame-b', type: 'INSTANCE', name: 'Card',
      prototypeInteractions: [{
        id: 'press-b',
        event: { interactionType: 'ON_HOVER' },
        actions: [{ navigationType: 'SWAP_STATE', destinationId: 'pressed' }],
      }],
    },
  ];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map();
  nodes.forEach((node) => {
    const parentId = node.parentId || '';
    if (!children.has(parentId)) children.set(parentId, []);
    children.get(parentId).push(node.id);
  });

  assert.deepEqual(matchingPrototypeInteractionTargets('card-a', 'press-a', {
    getNode: (id) => byId.get(id) || null,
    getChildren: (id) => children.get(id) || [],
  }), [
    { nodeId: 'card-a', interactionId: 'press-a' },
    { nodeId: 'card-b', interactionId: 'press-b' },
  ]);
});

test('matching interactions reject a different action or destination', () => {
  const nodes = [
    { id: 'page', type: 'CANVAS' },
    { id: 'frame-a', parentId: 'page', type: 'FRAME', name: 'One' },
    { id: 'frame-b', parentId: 'page', type: 'FRAME', name: 'Two' },
    { id: 'frame-c', parentId: 'page', type: 'FRAME', name: 'Three' },
    {
      id: 'card-a', parentId: 'frame-a', type: 'INSTANCE', name: 'Card',
      prototypeInteractions: [{ id: 'a', actions: [{ navigationType: 'NAVIGATE', destinationId: 'checkout' }] }],
    },
    {
      id: 'card-b', parentId: 'frame-b', type: 'INSTANCE', name: 'Card',
      prototypeInteractions: [{ id: 'b', actions: [{ navigationType: 'NAVIGATE', destinationId: 'cart' }] }],
    },
    {
      id: 'card-c', parentId: 'frame-c', type: 'INSTANCE', name: 'Card',
      prototypeInteractions: [{ id: 'c', actions: [{ navigationType: 'OVERLAY', destinationId: 'checkout' }] }],
    },
  ];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map();
  nodes.forEach((node) => {
    const parentId = node.parentId || '';
    if (!children.has(parentId)) children.set(parentId, []);
    children.get(parentId).push(node.id);
  });

  assert.deepEqual(matchingPrototypeInteractionTargets('card-a', 'a', {
    getNode: (id) => byId.get(id) || null,
    getChildren: (id) => children.get(id) || [],
  }), [{ nodeId: 'card-a', interactionId: 'a' }]);
  assert.notEqual(
    prototypeInteractionActionDestinationSignature(nodes[4].prototypeInteractions[0]),
    prototypeInteractionActionDestinationSignature(nodes[5].prototypeInteractions[0]),
  );
});

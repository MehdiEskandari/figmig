import test from 'node:test';
import assert from 'node:assert/strict';

import {
  componentSetAddVariantAnchorNode,
  prototypeCanvasCreateHandleShouldRender,
} from './prototype-canvas-chrome.js';

test('an ordinary unconnected selected frame keeps its prototype create handle', () => {
  assert.equal(prototypeCanvasCreateHandleShouldRender({
    canCreate: true,
    sourceCanvasConnectionCount: 0,
  }), true);
});

test('selected video 1045:2262 keeps its create handle beside its authored wire', () => {
  assert.equal(prototypeCanvasCreateHandleShouldRender({
    canCreate: true,
    sourceCanvasConnectionCount: 1,
  }), true);
});

test('a selected variant with an existing canvas connection keeps its create handle', () => {
  assert.equal(prototypeCanvasCreateHandleShouldRender({
    canCreate: true,
    sourceCanvasConnectionCount: 1,
  }), true);
});

test('an unconnected selected node remains eligible to author its first connection', () => {
  assert.equal(prototypeCanvasCreateHandleShouldRender({
    canCreate: true,
    sourceCanvasConnectionCount: 0,
  }), true);
});

test('an inspector-only interaction preserves its existing no-canvas-handle contract', () => {
  assert.equal(prototypeCanvasCreateHandleShouldRender({
    canCreate: true,
    sourceCanvasConnectionCount: 0,
    ownsOnlyInspectorConnections: true,
  }), false);
});

test('Add variant anchors below the selected child variant while retaining the set as mutation owner', () => {
  const componentSet = { id: 'set', type: 'COMPONENT_SET' };
  const paused = { id: 'paused', parentId: 'set', type: 'SYMBOL' };
  assert.equal(componentSetAddVariantAnchorNode(paused, componentSet, {
    selectedIsVariant: true,
  }), paused);
});

test('Add variant stays centered below the component set when the set itself is selected', () => {
  const componentSet = { id: 'set', type: 'COMPONENT_SET' };
  assert.equal(componentSetAddVariantAnchorNode(componentSet, componentSet, {
    selectedIsVariant: false,
  }), componentSet);
});

test('a non-selected component set cannot replace an unrelated variant as the anchor', () => {
  const componentSet = { id: 'set', type: 'COMPONENT_SET' };
  const unrelated = { id: 'other', parentId: 'other-set', type: 'SYMBOL' };
  assert.equal(componentSetAddVariantAnchorNode(unrelated, componentSet, {
    selectedIsVariant: true,
  }), componentSet);
});

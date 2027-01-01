import assert from 'node:assert/strict';
import test from 'node:test';

import { selectionUsesPeerChrome } from './selection-peer-chrome-utils.js';

function fixture() {
  const componentSetA = { id: 'set-a', type: 'COMPONENT_SET' };
  const componentSetB = { id: 'set-b', type: 'COMPONENT_SET' };
  const nodeById = new Map([
    [componentSetA.id, componentSetA],
    [componentSetB.id, componentSetB],
  ]);
  const variant = (id, parentId = 'set-a') => ({
    id,
    parentId,
    type: 'VARIANT',
  });
  const base = {
    nodeById,
    isVariantNode: (node) => node?.type === 'VARIANT',
    isComponentSetNode: (node) => node?.type === 'COMPONENT_SET',
  };
  return {
    base,
    variant,
  };
}

test('Layers multi-selection keeps the union handles for ordinary native and imported nodes', () => {
  const { base } = fixture();
  assert.equal(selectionUsesPeerChrome({
    ...base,
    entries: [
      { node: { id: 'a', type: 'RECTANGLE', nativeToolKind: 'rectangle', rotation: 337.08 } },
      { node: { id: 'b', type: 'RECTANGLE', rotation: 350.3 } },
    ],
    layerKeyboardNavigationActive: true,
  }), false);
});

test('canvas sibling variants in one component set use independent peer chrome', () => {
  const { base, variant } = fixture();
  assert.equal(selectionUsesPeerChrome({
    ...base,
    entries: [{ node: variant('a') }, { node: variant('b') }],
  }), true);
});

test('Layers sibling variants retain peers while mixed variant and ordinary selections keep union handles', () => {
  const { base, variant } = fixture();
  for (const layerKeyboardNavigationActive of [false, true]) {
    assert.equal(selectionUsesPeerChrome({
      ...base,
      entries: [{ node: variant('a') }, { node: variant('b') }],
      layerKeyboardNavigationActive,
    }), true);
    assert.equal(selectionUsesPeerChrome({
      ...base,
      entries: [{ node: variant('a') }, { node: { id: 'b', parentId: 'set-a', type: 'RECTANGLE' } }],
      layerKeyboardNavigationActive,
    }), false);
  }
});

test('ordinary canvas multi-selection keeps the union transform carrier', () => {
  const { base } = fixture();
  assert.equal(selectionUsesPeerChrome({
    ...base,
    entries: [
      { node: { id: 'a', parentId: 'frame', type: 'RECTANGLE' } },
      { node: { id: 'b', parentId: 'frame', type: 'RECTANGLE' } },
    ],
  }), false);
});

test('canvas variants from different component sets do not collapse into peer chrome', () => {
  const { base, variant } = fixture();
  assert.equal(selectionUsesPeerChrome({
    ...base,
    entries: [
      { node: variant('a', 'set-a') },
      { node: variant('b', 'set-b') },
    ],
  }), false);
});

test('one selected variant keeps the normal single-selection transform carrier', () => {
  const { base, variant } = fixture();
  assert.equal(selectionUsesPeerChrome({
    ...base,
    entries: [{ node: variant('a') }],
  }), false);
});

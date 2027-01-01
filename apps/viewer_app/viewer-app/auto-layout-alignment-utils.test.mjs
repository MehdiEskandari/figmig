import assert from 'node:assert/strict';
import test from 'node:test';

import {
  inferLegacyAutoLayoutAlignment,
  materializeResolvedAutoLayoutAlignment,
} from './auto-layout-alignment-utils.js';

test('legacy horizontal Auto Layout infers packed-left and centered counter alignment', () => {
  const node = { x: -2458, y: -2770.31, width: 482, height: 141.62, layoutMode: 'HORIZONTAL' };
  const children = [
    { x: -2430, y: -2754.31, width: 95, height: 109.62 },
    { x: -2323, y: -2740, width: 200, height: 81 },
  ];
  assert.deepEqual(inferLegacyAutoLayoutAlignment(node, children, {
    layoutMode: 'HORIZONTAL',
    itemSpacing: 12,
    padding: { top: 16, right: 28, bottom: 16, left: 28 },
  }), {
    primaryAxisAlign: 'MIN',
    counterAxisAlign: 'CENTER',
  });
});

test('legacy vertical Auto Layout infers bottom-right alignment', () => {
  const node = { x: 100, y: 200, width: 200, height: 300, layoutMode: 'VERTICAL' };
  const children = [
    { x: 230, y: 390, width: 50, height: 40 },
    { x: 210, y: 440, width: 70, height: 40 },
  ];
  assert.deepEqual(inferLegacyAutoLayoutAlignment(node, children, {
    layoutMode: 'VERTICAL',
    itemSpacing: 10,
    padding: { top: 20, right: 20, bottom: 20, left: 20 },
  }), {
    primaryAxisAlign: 'MAX',
    counterAxisAlign: 'MAX',
  });
});

test('legacy inference ignores absolute and counter-axis-filling children', () => {
  const node = { x: 0, y: 0, width: 200, height: 100, layoutMode: 'HORIZONTAL' };
  const children = [
    { x: 10, y: 10, width: 40, height: 80 },
    { x: 90, y: 70, width: 20, height: 20, layoutPositioning: 'ABSOLUTE' },
  ];
  assert.deepEqual(inferLegacyAutoLayoutAlignment(node, children, {
    layoutMode: 'HORIZONTAL',
    itemSpacing: 0,
    padding: { top: 10, right: 10, bottom: 10, left: 10 },
  }), {
    primaryAxisAlign: 'MIN',
    counterAxisAlign: null,
  });
});

test('legacy inference does not invent alignment when geometry is ambiguous', () => {
  assert.deepEqual(inferLegacyAutoLayoutAlignment(
    { x: 0, y: 0, width: 100, height: 100, layoutMode: 'HORIZONTAL' },
    [{ x: 0, y: 0, width: 100, height: 100 }],
    { layoutMode: 'HORIZONTAL', padding: {} },
  ), {
    primaryAxisAlign: null,
    counterAxisAlign: null,
  });
});

test('legacy inference ignores impossible decoded padding before resolving centered children', () => {
  assert.deepEqual(inferLegacyAutoLayoutAlignment(
    { id: '3201:18697', x: 772, y: -598, width: 170, height: 56, layoutMode: 'HORIZONTAL' },
    [
      { id: '3201:18695', x: 788, y: -581, width: 40, height: 22 },
      { id: '3201:18696', x: 871, y: -582, width: 55, height: 24 },
    ],
    {
      layoutMode: 'HORIZONTAL',
      itemSpacing: 10,
      padding: { top: 56, right: 16, bottom: 56, left: 16 },
    },
  ), {
    primaryAxisAlign: null,
    counterAxisAlign: 'CENTER',
  });
});

test('resolved legacy alignment is materialized before geometry-changing reflow', () => {
  const draft = materializeResolvedAutoLayoutAlignment({
    id: '4957:45892',
    layoutMode: 'HORIZONTAL',
    paddingTop: 20,
  }, {
    primaryAxisAlign: 'MIN',
    counterAxisAlign: 'CENTER',
  });
  assert.equal(draft.primaryAxisAlignItems, 'MIN');
  assert.equal(draft.primaryAxisAlignment, 'MIN');
  assert.equal(draft.counterAxisAlignItems, 'CENTER');
  assert.equal(draft.counterAxisAlignment, 'CENTER');
});

test('materialization preserves explicit mutation alignment', () => {
  const draft = {
    layoutMode: 'HORIZONTAL',
    primaryAxisAlignItems: 'MAX',
    counterAxisAlignment: 'MIN',
  };
  const result = materializeResolvedAutoLayoutAlignment(draft, {
    primaryAxisAlign: 'CENTER',
    counterAxisAlign: 'CENTER',
  });
  assert.equal(result.primaryAxisAlignItems, 'MAX');
  assert.equal(result.primaryAxisAlignment, 'MAX');
  assert.equal(result.counterAxisAlignItems, 'MIN');
  assert.equal(result.counterAxisAlignment, 'MIN');
});

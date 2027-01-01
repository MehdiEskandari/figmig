const assert = require('node:assert/strict');
const test = require('node:test');

const { summarizeLayoutFields } = require('../parse_canvas.cjs');

test('fig-kiwi stackReverseZIndex survives decoding as Figma canvas stacking', () => {
  const decoded = summarizeLayoutFields({
    stackMode: 'VERTICAL',
    stackSpacing: -30,
    stackReverseZIndex: true,
  });
  assert.equal(decoded.layoutMode, 'VERTICAL');
  assert.equal(decoded.stackSpacing, -30);
  assert.equal(decoded.itemReverseZIndex, true);
  assert.equal(decoded.layoutCanvasStacking, 'FIRST_ON_TOP');
  assert.equal(decoded.canvasStacking, 'FIRST_ON_TOP');
});

test('last-on-top and normalized stacking aliases remain explicit', () => {
  const decoded = summarizeLayoutFields({ stackReverseZIndex: false });
  assert.equal(decoded.itemReverseZIndex, false);
  assert.equal(decoded.layoutCanvasStacking, 'LAST_ON_TOP');
  assert.equal(decoded.canvasStacking, 'LAST_ON_TOP');

  const normalized = summarizeLayoutFields({
    itemReverseZIndex: false,
    layoutCanvasStacking: 'FIRST_ON_TOP',
  });
  assert.equal(normalized.itemReverseZIndex, false);
  assert.equal(normalized.layoutCanvasStacking, 'FIRST_ON_TOP');
  assert.equal(normalized.canvasStacking, 'FIRST_ON_TOP');
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  autoLayoutCanvasStacking,
  autoLayoutPaintChildKeys,
  autoLayoutParentConsumesChildMutation,
  autoLayoutStrokeOutsets,
  autoLayoutStrokesIncluded,
  autoLayoutTextBaselineEnabled,
  autoLayoutUsesFirstOnTop,
} from './auto-layout-advanced-utils.js';

test('canvas stacking accepts decoded aliases and reverses only active Auto Layout children', () => {
  const children = ['first', 'middle', 'last'];

  assert.equal(autoLayoutCanvasStacking({ itemReverseZIndex: true }), 'FIRST_ON_TOP');
  assert.equal(autoLayoutCanvasStacking({ layoutCanvasStacking: 'last' }), 'LAST_ON_TOP');
  assert.equal(autoLayoutUsesFirstOnTop({ layoutMode: 'VERTICAL', canvasStacking: 'FIRST_ON_TOP' }), true);
  assert.deepEqual(
    autoLayoutPaintChildKeys({ layoutMode: 'HORIZONTAL', itemReverseZIndex: true }, children),
    ['last', 'middle', 'first'],
  );
  assert.deepEqual(autoLayoutPaintChildKeys({ itemReverseZIndex: true }, children), children);
  assert.equal(autoLayoutPaintChildKeys({ layoutMode: 'VERTICAL' }, children), children);
});

test('ancestor reflow policy is scoped to settings that consume the changed child metric', () => {
  assert.equal(autoLayoutParentConsumesChildMutation({
    layoutMode: 'VERTICAL', layoutStrokesIncluded: true,
  }, 'stroke'), true);
  assert.equal(autoLayoutParentConsumesChildMutation({
    layoutMode: 'VERTICAL', layoutStrokesIncluded: false,
  }, 'stroke'), false);
  assert.equal(autoLayoutParentConsumesChildMutation({
    layoutMode: 'HORIZONTAL', alignTextBaseline: true,
  }, 'typography'), true);
  assert.equal(autoLayoutParentConsumesChildMutation({
    layoutMode: 'VERTICAL', alignTextBaseline: true,
  }, 'typography'), false);
});

test('baseline alignment accepts every persisted settings alias', () => {
  assert.equal(autoLayoutTextBaselineEnabled({ layoutAlignTextBaseline: true }), true);
  assert.equal(autoLayoutTextBaselineEnabled({ alignTextBaseline: true }), true);
  assert.equal(autoLayoutTextBaselineEnabled({ textBaselineAlignment: 'enabled' }), true);
  assert.equal(autoLayoutTextBaselineEnabled({ textBaselineAlignment: 'disabled' }), false);
});

test('included stroke aliases and occupied outsets follow Figma stroke alignment', () => {
  assert.equal(autoLayoutStrokesIncluded({ strokesIncludedInLayout: true }), true);
  assert.deepEqual(autoLayoutStrokeOutsets({
    strokes: [{ type: 'SOLID' }], strokeWeight: 4, strokeAlign: 'CENTER',
  }), { top: 2, right: 2, bottom: 2, left: 2 });
  assert.deepEqual(autoLayoutStrokeOutsets({
    strokes: [{ type: 'SOLID' }], strokeWeight: 4, strokeAlign: 'INSIDE',
  }), { top: 0, right: 0, bottom: 0, left: 0 });
  assert.deepEqual(autoLayoutStrokeOutsets({
    strokes: [{ type: 'SOLID' }], strokeWeight: 1, strokeAlign: 'OUTSIDE',
    strokeTopWeight: 2, strokeRightWeight: 3, strokeBottomWeight: 4, strokeLeftWeight: 5,
  }), { top: 2, right: 3, bottom: 4, left: 5 });
  assert.deepEqual(autoLayoutStrokeOutsets({
    strokes: [{ type: 'SOLID', visible: false }], strokeWeight: 8,
  }), { top: 0, right: 0, bottom: 0, left: 0 });
  assert.deepEqual(autoLayoutStrokeOutsets({
    type: 'LINE', width: 100, height: 0,
    strokes: [{ type: 'SOLID' }], strokeWeight: 2, strokeAlign: 'CENTER', strokeCap: 'NONE',
  }), { top: 1, right: 0, bottom: 1, left: 0 });
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  autoLayoutParentOrientation,
  effectiveAutoLayoutChildSizingMode,
  explicitAutoLayoutMode,
  materializeCanvasResizeFixedSizing,
  normalizeAutoLayoutChildPositioning,
  normalizeAutoLayoutChildSizingMode,
  resolveAutoLayoutChildContext,
  setAutoLayoutChildPositioning,
  setAutoLayoutChildSizingMode,
} from './auto-layout-child-utils.js';

test('requires an explicit source layout mode', () => {
  assert.equal(explicitAutoLayoutMode({ layoutMode: 'HORIZONTAL' }), 'HORIZONTAL');
  assert.equal(explicitAutoLayoutMode({ stackMode: 'column' }), 'VERTICAL');
  assert.equal(explicitAutoLayoutMode({ layoutMode: 'NONE', itemSpacing: 10 }), '');
  assert.equal(explicitAutoLayoutMode({
    itemSpacing: 10,
    primaryAxisSpacing: 10,
    paddingTop: 66,
    paddingRight: 374,
    paddingBottom: 66,
    paddingLeft: 374,
    primaryAxisAlignItems: 'CENTER',
    primaryAxisSizingMode: 'FIXED',
  }), '');
});

test('resolves horizontal, vertical, wrapped, and grid parent axes', () => {
  assert.equal(autoLayoutParentOrientation({ layoutMode: 'HORIZONTAL' }), 'HORIZONTAL');
  assert.equal(autoLayoutParentOrientation({ stackMode: 'VERTICAL' }), 'VERTICAL');
  assert.equal(autoLayoutParentOrientation({ layoutMode: 'WRAP' }), 'HORIZONTAL');
  assert.equal(autoLayoutParentOrientation({ layoutMode: 'GRID' }), 'HORIZONTAL');
  assert.equal(autoLayoutParentOrientation({ layoutMode: 'NONE' }), '');

  assert.deepEqual(resolveAutoLayoutChildContext(
    { layoutPositioning: 'ABSOLUTE' },
    { layoutMode: 'VERTICAL' },
  ), {
    isAutoLayoutChild: true,
    isAbsolute: true,
    parentOrientation: 'VERTICAL',
    primaryAxis: 'height',
    counterAxis: 'width',
  });
});

test('normalizes imported child sizing tokens', () => {
  assert.equal(normalizeAutoLayoutChildSizingMode('RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'), 'HUG');
  assert.equal(normalizeAutoLayoutChildSizingMode('stretch'), 'FILL');
  assert.equal(normalizeAutoLayoutChildSizingMode('fixed'), 'FIXED');
});

test('derives horizontal and vertical Fill from grow and stretch semantics', () => {
  const child = { layoutGrow: 1, layoutAlign: 'STRETCH' };
  const horizontal = { layoutMode: 'HORIZONTAL' };
  const vertical = { stackMode: 'VERTICAL' };

  assert.equal(effectiveAutoLayoutChildSizingMode(child, horizontal, 'width'), 'FILL');
  assert.equal(effectiveAutoLayoutChildSizingMode(child, horizontal, 'height'), 'FILL');
  assert.equal(effectiveAutoLayoutChildSizingMode(child, vertical, 'width'), 'FILL');
  assert.equal(effectiveAutoLayoutChildSizingMode(child, vertical, 'height'), 'FILL');
});

test('keeps intrinsic and explicit sizing when no child Fill semantic applies', () => {
  const nestedFrame = {
    layoutMode: 'VERTICAL',
    primaryAxisSizingMode: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
    counterAxisSizingMode: 'FIXED',
    layoutAlign: 'CENTER',
  };
  const parent = { layoutMode: 'HORIZONTAL' };

  assert.equal(effectiveAutoLayoutChildSizingMode(nestedFrame, parent, 'width'), 'FIXED');
  assert.equal(effectiveAutoLayoutChildSizingMode(nestedFrame, parent, 'height'), 'HUG');
  assert.equal(effectiveAutoLayoutChildSizingMode(
    { ...nestedFrame, layoutSizingHorizontal: 'HUG' },
    parent,
    'width',
  ), 'HUG');
});

test('horizontal primary Fill and Hug mutations preserve counter-axis semantics', () => {
  const parent = { layoutMode: 'HORIZONTAL' };
  const child = {
    id: 'child',
    layoutAlign: 'CENTER',
    layoutSizingVertical: 'HUG',
    custom: 'stable',
  };
  const fill = setAutoLayoutChildSizingMode(child, parent, 'width', 'FILL');

  assert.equal(fill.layoutGrow, 1);
  assert.equal(fill.layoutSizingHorizontal, undefined);
  assert.equal(fill.layoutAlign, 'CENTER');
  assert.equal(fill.layoutSizingVertical, 'HUG');
  assert.equal(fill.custom, 'stable');

  const hug = setAutoLayoutChildSizingMode(fill, parent, 'width', 'HUG');
  assert.equal(hug.layoutGrow, undefined);
  assert.equal(hug.layoutSizingHorizontal, 'HUG');
  assert.equal(hug.layoutAlign, 'CENTER');
  assert.equal(hug.layoutSizingVertical, 'HUG');
});

test('horizontal counter Fill and Fixed mutations preserve weighted primary Fill', () => {
  const parent = { layoutMode: 'HORIZONTAL' };
  const child = {
    layoutGrow: 2,
    layoutAlign: 'CENTER',
    layoutSizingHorizontal: 'FILL',
  };
  const fill = setAutoLayoutChildSizingMode(child, parent, 'height', 'FILL');

  assert.equal(fill.layoutAlign, 'STRETCH');
  assert.equal(fill.layoutGrow, 2);
  assert.equal(fill.layoutSizingHorizontal, 'FILL');

  const fixed = setAutoLayoutChildSizingMode(fill, parent, 'height', 'FIXED');
  assert.equal(fixed.layoutAlign, undefined);
  assert.equal(fixed.layoutSizingVertical, 'FIXED');
  assert.equal(fixed.layoutGrow, 2);
  assert.equal(fixed.layoutSizingHorizontal, 'FILL');
});

test('vertical parent maps height to grow and width to stretch', () => {
  const parent = { layoutMode: 'VERTICAL' };
  const heightFill = setAutoLayoutChildSizingMode({}, parent, 'height', 'FILL');
  const widthFill = setAutoLayoutChildSizingMode(heightFill, parent, 'width', 'FILL');

  assert.equal(widthFill.layoutGrow, 1);
  assert.equal(widthFill.layoutAlign, 'STRETCH');

  const fixedWidth = setAutoLayoutChildSizingMode(widthFill, parent, 'width', 'FIXED');
  assert.equal(fixedWidth.layoutGrow, 1);
  assert.equal(fixedWidth.layoutAlign, undefined);
  assert.equal(fixedWidth.layoutSizingHorizontal, 'FIXED');
});

test('nested containers retain independent intrinsic sizing while filling a parent', () => {
  const parent = { layoutMode: 'HORIZONTAL' };
  const nested = {
    layoutMode: 'VERTICAL',
    primaryAxisSizingMode: 'HUG',
    counterAxisSizingMode: 'FIXED',
  };
  const fill = setAutoLayoutChildSizingMode(nested, parent, 'width', 'FILL');

  assert.equal(fill.layoutGrow, 1);
  assert.equal(fill.primaryAxisSizingMode, 'HUG');
  assert.equal(fill.counterAxisSizingMode, 'FIXED');

  const hug = setAutoLayoutChildSizingMode(fill, parent, 'width', 'HUG');
  assert.equal(hug.layoutGrow, undefined);
  assert.equal(hug.layoutSizingHorizontal, 'HUG');
  assert.equal(hug.primaryAxisSizingMode, 'HUG');
  assert.equal(hug.counterAxisSizingMode, 'HUG');
});

test('canvas resize fixes only changed Auto Layout axes', () => {
  const parent = { layoutMode: 'VERTICAL' };
  const source = {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizingMode: 'FIXED',
    counterAxisSizingMode: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
    layoutSizingHorizontal: 'FILL',
    width: 1107,
    height: 856,
  };
  const heightResize = materializeCanvasResizeFixedSizing(
    source,
    { ...source, height: 900 },
    parent,
  );

  assert.equal(heightResize.height, 900);
  assert.equal(heightResize.counterAxisSizingMode, 'FIXED');
  assert.equal(heightResize.layoutSizingVertical, 'FIXED');
  assert.equal(heightResize.primaryAxisSizingMode, 'FIXED');
  assert.equal(heightResize.layoutSizingHorizontal, 'FILL');

  const unchanged = materializeCanvasResizeFixedSizing(source, { ...source }, parent);
  assert.deepEqual(unchanged, source);
});

test('absolute children use intrinsic sizing instead of flow Fill semantics', () => {
  const child = {
    layoutGrow: 1,
    layoutAlign: 'STRETCH',
    layoutPositioning: 'ABSOLUTE',
    layoutSizingHorizontal: 'HUG',
    layoutSizingVertical: 'FIXED',
  };
  const parent = { layoutMode: 'HORIZONTAL' };

  assert.equal(effectiveAutoLayoutChildSizingMode(child, parent, 'width'), 'HUG');
  assert.equal(effectiveAutoLayoutChildSizingMode(child, parent, 'height'), 'FIXED');
});

test('switches between canonical ABSOLUTE and inherited FLOW positioning', () => {
  const source = { id: 'child', x: 12, y: 18, positioning: 'FLOW', custom: true };
  const absolute = setAutoLayoutChildPositioning(source, 'IGNORE_AUTO_LAYOUT');

  assert.equal(normalizeAutoLayoutChildPositioning('absolute'), 'ABSOLUTE');
  assert.equal(normalizeAutoLayoutChildPositioning('relative'), 'FLOW');
  assert.equal(absolute.layoutPositioning, 'ABSOLUTE');
  assert.equal(absolute.positioning, undefined);
  assert.equal(absolute.x, 12);
  assert.equal(absolute.y, 18);
  assert.equal(absolute.custom, true);

  const flow = setAutoLayoutChildPositioning({ ...absolute, positioning: 'ABSOLUTE' }, 'FLOW');
  assert.equal(flow.layoutPositioning, undefined);
  assert.equal(flow.positioning, undefined);
  assert.equal(flow.x, 12);
  assert.equal(flow.y, 18);
  assert.equal(flow.custom, true);
});

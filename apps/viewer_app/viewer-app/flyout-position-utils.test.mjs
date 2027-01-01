import test from 'node:test';
import assert from 'node:assert/strict';

import {
  activeOptionMenuVerticalPlacement,
  syncActiveOptionMenuInitialScroll,
} from './flyout-position-utils.js';

const ENDPOINT_MENU = {
  placementHeight: 223,
  contentHeight: 223,
  clipEdgeInset: 12,
  clipToViewportHeight: true,
  flipAboveOnViewportOverflow: true,
  flipGap: 4,
};

test('near-bottom endpoint menus flip above without clipping', () => {
  assert.deepEqual(activeOptionMenuVerticalPlacement({
    ...ENDPOINT_MENU,
    anchorTop: 583,
    activeRowOffset: 8,
    viewportHeight: 718,
  }), {
    top: 356,
    inlineMaxHeight: null,
    initialScrollTop: null,
    placement: 'above',
  });
});

test('endpoint menus retain active-option alignment when the full menu fits', () => {
  assert.deepEqual(activeOptionMenuVerticalPlacement({
    ...ENDPOINT_MENU,
    anchorTop: 300,
    activeRowOffset: 104,
    viewportHeight: 718,
  }), {
    top: 196,
    inlineMaxHeight: 223,
    initialScrollTop: 0,
    placement: 'active-option-clipped',
  });
});

test('short viewports fall back to a clipped menu when neither side fits', () => {
  assert.deepEqual(activeOptionMenuVerticalPlacement({
    ...ENDPOINT_MENU,
    anchorTop: 100,
    activeRowOffset: 8,
    viewportHeight: 200,
  }), {
    top: 92,
    inlineMaxHeight: 96,
    initialScrollTop: 0,
    placement: 'active-option-clipped',
  });
});

test('short viewports scroll a late active endpoint row into the clipped window', () => {
  assert.deepEqual(activeOptionMenuVerticalPlacement({
    ...ENDPOINT_MENU,
    anchorTop: 100,
    activeRowOffset: 191,
    viewportHeight: 200,
  }), {
    top: 12,
    inlineMaxHeight: 176,
    initialScrollTop: 47,
    placement: 'active-option-clipped',
  });
});

test('tiny viewports cap the menu height to the actual available space', () => {
  assert.deepEqual(activeOptionMenuVerticalPlacement({
    ...ENDPOINT_MENU,
    anchorTop: 50,
    activeRowOffset: 8,
    viewportHeight: 64,
  }), {
    top: 12,
    inlineMaxHeight: 40,
    initialScrollTop: 0,
    placement: 'active-option-clipped',
  });
});

test('callers that do not opt into flipping preserve the clipped placement', () => {
  assert.deepEqual(activeOptionMenuVerticalPlacement({
    ...ENDPOINT_MENU,
    flipAboveOnViewportOverflow: false,
    anchorTop: 583,
    activeRowOffset: 8,
    viewportHeight: 718,
  }), {
    top: 575,
    inlineMaxHeight: 131,
    initialScrollTop: 0,
    placement: 'active-option-clipped',
  });
});

test('non-clipping active-option menus preserve the previous viewport clamp', () => {
  assert.deepEqual(activeOptionMenuVerticalPlacement({
    anchorTop: 180,
    activeRowOffset: 8,
    placementHeight: 80,
    viewportHeight: 200,
  }), {
    top: 108,
    inlineMaxHeight: null,
    initialScrollTop: null,
    placement: 'active-option',
  });
});

test('initial endpoint scroll sync runs once per active value and preserves manual rerender scroll', () => {
  const syncState = new WeakMap();
  const menu = {
    clientHeight: 176,
    scrollHeight: 223,
    scrollTop: 0,
    dataset: {
      designActiveValue: 'DIAMOND_FILLED',
      designInitialScrollTop: '47',
    },
  };

  assert.equal(syncActiveOptionMenuInitialScroll(menu, syncState), true);
  assert.equal(menu.scrollTop, 47);

  menu.scrollTop = 13;
  assert.equal(syncActiveOptionMenuInitialScroll(menu, syncState), false);
  assert.equal(menu.scrollTop, 13);

  menu.dataset.designActiveValue = 'CIRCLE_FILLED';
  menu.dataset.designInitialScrollTop = '31';
  assert.equal(syncActiveOptionMenuInitialScroll(menu, syncState), true);
  assert.equal(menu.scrollTop, 31);
});

test('an unclipped menu clears scroll sync so a later clipped layout can initialize again', () => {
  const syncState = new WeakMap();
  const menu = {
    clientHeight: 176,
    scrollHeight: 223,
    scrollTop: 0,
    dataset: {
      designActiveValue: 'DIAMOND_FILLED',
      designInitialScrollTop: '47',
    },
  };

  assert.equal(syncActiveOptionMenuInitialScroll(menu, syncState), true);
  menu.clientHeight = 223;
  assert.equal(syncActiveOptionMenuInitialScroll(menu, syncState), false);

  menu.clientHeight = 176;
  menu.scrollTop = 0;
  assert.equal(syncActiveOptionMenuInitialScroll(menu, syncState), true);
  assert.equal(menu.scrollTop, 47);
});

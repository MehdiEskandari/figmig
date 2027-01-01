import assert from 'node:assert/strict';
import test from 'node:test';

import { createAsideLayoutUtils } from './aside-layout-utils.js';
import * as actualConstants from './constants.js';

const CONST = {
  SIDEBAR_PAGES_MIN_HEIGHT: 0,
  SIDEBAR_PAGES_DEFAULT_HEIGHT: 180,
  SIDEBAR_LAYERS_MIN_HEIGHT: 40,
  SIDEBAR_MIN_WIDTH: 298,
  SIDEBAR_MAX_WIDTH: 501,
  SIDEBAR_CHROME_WIDTH: 58,
  INSPECTOR_MIN_WIDTH: 241,
  INSPECTOR_DEFAULT_WIDTH: 241,
  SIDEBAR_DEFAULT_WIDTH: 298,
  ASIDE_MAX_WIDTH: 500,
  WORKSPACE_MIN_WIDTH: 240,
};

function makeStyleRecorder() {
  const calls = [];
  return {
    calls,
    setProperty: (name, value) => {
      calls.push([name, value]);
    },
    removeProperty: (name) => {
      calls.push([`remove:${name}`]);
    },
  };
}

function makeAttributeRecorder() {
  const calls = [];
  return {
    calls,
    setAttribute: (name, value) => {
      calls.push([name, value]);
    },
  };
}

test('normalize, clamp, and apply aside layout functions', () => {
  const style = makeStyleRecorder();
  const sidebarWidthResizer = makeAttributeRecorder();
  const inspectorWidthResizer = makeAttributeRecorder();
  const sidebarPagesLayersResizer = makeAttributeRecorder();
  const pageTabsStyle = {};

  const el = {
    appRoot: {
      getBoundingClientRect: () => ({ width: 1200 }),
      style,
    },
    sidebarWidthResizer,
    inspectorWidthResizer,
    sidebarPagesLayersResizer,
    sidebar: {
      getBoundingClientRect: () => ({ width: 280, height: 500, bottom: 620 }),
    },
    inspector: {
      getBoundingClientRect: () => ({ width: 240 }),
    },
    pageTabs: {
      getBoundingClientRect: () => ({ top: 120, bottom: 620, height: 180 }),
      style: pageTabsStyle,
      hidden: false,
    },
    sidebarPanelHeader: {
      getBoundingClientRect: () => ({ height: 42 }),
    },
    sceneStage: {
      getBoundingClientRect: () => ({ left: 10, right: 900 }),
    },
  };

  const state = {
    inspectorWidth: 241,
    sidebarWidth: 298,
    sidebarPagesHeight: 160,
    uiMinimized: false,
    asideResize: null,
    sidebarPagesResize: null,
  };

  const previousWindow = global.window;
  global.window = {
    ...(global.window || {}),
    requestAnimationFrame: (fn) => {
      fn();
      return 1;
    },
  };

  try {
    const utils = {
      clamp: (value, min, max) => Math.min(Math.max(value, min), max),
    };
    const asideUtils = createAsideLayoutUtils({
      state,
      el,
      CONST,
      utils,
      canvasChromeInsets: () => ({ left: 10, top: 10, right: 0, bottom: 0 }),
      setPointerCaptureSafe: () => {},
      releasePointerCaptureSafe: () => {},
      preserveViewportScreenPosition: () => {},
      persistSidebarUiPrefs: () => {},
      persistLocalScene: () => {},
      renderCanvas: () => {},
    });

    const layoutBounds = asideUtils.sidebarPagesHeightBounds();
    assert.equal(layoutBounds.min, 0);
    assert.equal(layoutBounds.max, 458); // 620 - 120 - 42

    const sidebarBounds = asideUtils.sidebarWidthBounds();
    assert.equal(sidebarBounds.min, 298);
    assert.equal(sidebarBounds.max, 501);

    const inspectorBounds = asideUtils.inspectorWidthBounds();
    assert.equal(inspectorBounds.min, 241);
    assert.equal(inspectorBounds.max, 500);

    assert.equal(asideUtils.normalizedSidebarWidth(50), 298);
    assert.equal(asideUtils.normalizedSidebarWidth(1000), 501);
    assert.equal(asideUtils.normalizedInspectorWidth(10), 241);
    assert.equal(asideUtils.normalizedSidebarPagesHeight(1000), 458);

    asideUtils.applyAsideLayout();
    asideUtils.applySidebarPagesHeight();
    assert.deepEqual(style.calls, [
      ['--sidebar-width', '298px'],
      ['--inspector-width', '241px'],
    ]);
    assert.deepEqual(sidebarWidthResizer.calls, [], 'React owns sidebar ARIA');
    assert.deepEqual(inspectorWidthResizer.calls, [], 'React owns Inspector ARIA');
    assert.deepEqual(pageTabsStyle, {}, 'React owns page-list presentation');
    assert.deepEqual(sidebarPagesLayersResizer.calls, [], 'React owns split ARIA');
  } finally {
    global.window = previousWindow;
  }
});

test('minimized and transitional sidebar chrome cannot shrink the saved Pages height', () => {
  let minimizedClass = false, measured = 0, published = 0;
  const state = { sidebarPagesHeight: 480, uiMinimized: false };
  const el = {
    appRoot: { classList: { contains: name => name === 'ui-minimized' && minimizedClass } },
    sidebar: { getBoundingClientRect() { measured++; return minimizedClass ? { height: 48, bottom: 56 } : { height: 1000, bottom: 1000 }; } },
    pageTabs: { hidden: false, style: {}, getBoundingClientRect: () => minimizedClass ? { top: 0, height: 0 } : { top: 104, height: 480 } },
    sidebarPanelHeader: { getBoundingClientRect: () => ({ height: 40 }) },
  };
  const layout = createAsideLayoutUtils({ state, el, CONST, utils: { clamp: (value, min, max) => Math.min(Math.max(value, min), max) }, onSidebarLayout() { published++; } });
  state.uiMinimized = true; // First half: logical state leads DOM publication.
  layout.syncSidebarPagesLayout();
  assert.equal(layout.normalizedSidebarPagesHeight(state.sidebarPagesHeight), 480, 'preference serialization preserves the saved height');
  minimizedClass = true; state.uiMinimized = false; // Unminimize before CSS retires.
  layout.syncSidebarPagesLayout();
  assert.equal(layout.normalizedSidebarPagesHeight(state.sidebarPagesHeight), 480);
  assert.equal(state.sidebarPagesHeight, 480); assert.equal(measured, 0); assert.equal(published, 0);
  minimizedClass = false; layout.syncSidebarPagesLayout();
  assert.equal(state.sidebarPagesHeight, 480); assert.equal(published, 1); assert.equal(layout.sidebarPagesHeightBounds().max, 856);
  state.sidebarPagesHeight = 900; layout.syncSidebarPagesLayout();
  assert.equal(state.sidebarPagesHeight, 856, 'real visible geometry still clamps oversized panels');
});

test('Inspector numeric port preserves camera and publishes after compensation while retaining Sidebar numeric behavior', () => {
  const previousWindow = global.window, callbacks = new Map(), events = []; let sequence = 0, current = true;
  global.window = { innerWidth: 1200, requestAnimationFrame(callback) { callbacks.set(++sequence, callback); return sequence; }, cancelAnimationFrame(id) { callbacks.delete(id); } };
  const state = { inspectorWidth: 241, sidebarWidth: 298, sidebarPagesHeight: 120, uiMinimized: false, viewport: { panX: 50, panY: 20 } };
  const css = { inspector: 241, sidebar: 298 }, frameRect = () => ({ left: 10 + (css.inspector - 241) / 2, top: 20 + (css.sidebar - 298) / 3 });
  const anchor = () => ({ x: frameRect().left + state.viewport.panX, y: frameRect().top + state.viewport.panY });
  const el = { appRoot: { getBoundingClientRect: () => ({ width: 1200 }), style: { setProperty(name, value) { css[name === '--inspector-width' ? 'inspector' : 'sidebar'] = parseFloat(value); } } },
    sceneStage: { getBoundingClientRect: frameRect }, inspectorWidthResizer: { setAttribute() { throw Error('Legacy Inspector ARIA write'); } },
    pageTabs: { hidden: false, style: {}, getBoundingClientRect: () => ({ top: 300, height: 120 }) }, sidebar: { getBoundingClientRect: () => ({ bottom: 900, height: 900 }) }, sidebarPanelHeader: { getBoundingClientRect: () => ({ height: 40 }) } };
  const context = { isCurrent: () => current }, layout = createAsideLayoutUtils({ state, el, CONST, utils: { clamp: (value, min, max) => Math.min(Math.max(value, min), max) },
    canvasChromeInsets: () => ({ left: 0, top: 0 }), preserveViewportScreenPosition(before, after) { events.push(['preserve']); state.viewport.panX += before.left - after.left; state.viewport.panY += before.top - after.top; },
    persistSidebarUiPrefs() { events.push(['prefs', state.inspectorWidth]); }, persistLocalScene() { events.push(['local']); }, renderCanvas(value) { events.push(['render', value]); },
    invalidateViewportGeometry() { events.push(['geometry']); }, onSidebarLayout() { events.push(['sidebar']); }, onInspectorLayout() { events.push(['inspector', anchor()]); },
  });
  const count = name => events.filter(event => event[0] === name).length;
  const flush = () => { const work = [...callbacks.values()]; callbacks.clear(); work.forEach(callback => callback()); };
  try {
    for (const name of ['beginInspectorResize', 'updateInspectorResize', 'finishInspectorResize', 'updateAsideWidthResizerAria']) assert.equal(layout[name], undefined);
    const before = anchor(); assert.equal(layout.resizeInspectorLayout(361, 'preview', context), true); assert.equal(state.inspectorWidth, 361); assert.deepEqual(anchor(), before);
    assert.equal(count('inspector'), 1); assert.ok(events.findIndex(event => event[0] === 'inspector') > events.findIndex(event => event[0] === 'preserve')); assert.equal(count('prefs'), 0); assert.equal(count('render'), 0);
    assert.equal(layout.resizeInspectorLayout(361, 'commit', context), true); assert.equal(count('prefs'), 1); assert.equal(count('render'), 1); assert.equal(callbacks.size, 0); assert.deepEqual(anchor(), before);
    layout.resizeInspectorLayout(400, 'preview', context); state.uiMinimized = true; assert.equal(layout.resizeInspectorLayout(241, 'cancel', context), true); assert.equal(state.inspectorWidth, 241); assert.deepEqual(anchor(), before); state.uiMinimized = false;
    assert.equal(count('prefs'), 2); assert.equal(count('local'), 0); assert.equal(Object.hasOwn(state, 'asideResize'), false);
    const inspectorBeforeSidebar = count('inspector'); layout.resizeSidebarLayout('width', 410, 'preview'); assert.equal(state.sidebarWidth, 410); assert.deepEqual(anchor(), before); assert.equal(count('prefs'), 2); assert.equal(count('inspector'), inspectorBeforeSidebar + 1);
    layout.resizeSidebarLayout('width', 298, 'cancel'); assert.equal(state.sidebarWidth, 298); assert.equal(count('prefs'), 3); assert.deepEqual(anchor(), before);
    const rendersBeforeSplit = count('render'); layout.resizeSidebarLayout('pages', 180, 'preview'); assert.equal(state.sidebarPagesHeight, 180); assert.equal(count('local'), 0);
    layout.resizeSidebarLayout('pages', 180, 'commit'); assert.equal(count('prefs'), 4); assert.equal(count('local'), 1); assert.equal(count('render'), rendersBeforeSplit, 'Sidebar split retains its no-canvas behavior');
    flush(); const frameCount = count('inspector'); layout.applyAsideLayout(); assert.equal(count('inspector'), frameCount + 1, 'External bounds application publishes once');
    layout.applyAsideLayout({ publishInspector: false }); assert.equal(count('inspector'), frameCount + 1, 'Explicit inner numeric suppression remains cheap');
    layout.resizeInspectorLayout(320, 'preview', context); current = false; flush(); assert.equal(layout.resizeInspectorLayout(241, 'commit', context), false);
    current = true; layout.resizeInspectorLayout(330, 'preview', context); layout.disposeInspectorLayout(); assert.equal(callbacks.size, 0); assert.equal(layout.resizeInspectorLayout(241, 'cancel', context), false);
  } finally { global.window = previousWindow; }
});

test('the production split shows a full page and leaves room for Layers at the opposite limit', () => {
  const state = { sidebarPagesHeight: 0 };
  const sidebar = { height: 898, bottom: 898 };
  const tabs = { top: 104 };
  const el = {
    sidebar: { getBoundingClientRect: () => sidebar },
    pageTabs: { style: {}, getBoundingClientRect: () => tabs },
    sidebarPanelHeader: { getBoundingClientRect: () => ({ height: 40 }) },
  };
  const layout = createAsideLayoutUtils({
    state, el, CONST: actualConstants,
    utils: { clamp: (value, min, max) => Math.min(Math.max(value, min), max) },
  });
  layout.syncSidebarPagesLayout();
  assert.ok(state.sidebarPagesHeight >= 33, 'a page button and its border are visible');
  assert.equal(layout.normalizedSidebarPagesHeight(-1000), 33);
  assert.equal(layout.normalizedSidebarPagesHeight(undefined), 180);
  const max = layout.normalizedSidebarPagesHeight(10000);
  assert.ok(sidebar.bottom - tabs.top - max >= 40 + 1 + 4 + 32, 'divider, Layers heading, inset and first row');
  state.sidebarPagesHeight = 440;
  el.pageTabs.style.display = 'none';
  sidebar.bottom = 100;
  layout.syncSidebarPagesLayout();
  assert.equal(layout.normalizedSidebarPagesHeight(state.sidebarPagesHeight), 440);
  el.pageTabs.style.display = '';
  layout.syncSidebarPagesLayout();
  assert.equal(state.sidebarPagesHeight, 440, 'a transitional rect above the list cannot overwrite the split');
  sidebar.bottom = 202;
  layout.syncSidebarPagesLayout();
  assert.equal(state.sidebarPagesHeight, 33, 'an actually short window still keeps a full row');
});

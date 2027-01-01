import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';

export const CONTEXT_MENU_FIXTURE_NAME = 'Context menu migration fixture';
export const CONTEXT_MENU_FIXTURE_MARKER = 'editor-context-menu-v1';
export const CONTEXT_MENU_FIXTURE_SESSION = 'figmig:editor-context-menu-fixture:v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const solid = color => [{ type: 'SOLID', color, opacity: 1, visible: true }];

// Private portable manifest. Local and virtual rows are produced by supported
// native import/instance expansion, never by test engine or DOM injection.
export function createContextMenuFixture() {
  const nodes = [];
  const add = (id, parentId, name, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId), ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    const node = { id, parentId, pageId: parent?.pageId || parentId, name, type, kind: type,
      x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: transform(x, y), absoluteTransform: transform(ax, ay),
      visible: true, opacity: 1, fills: solid('#5683CE'),
      sort_index: nodes.filter(node => node.parentId === parentId).length, ...extra };
    nodes.push(node); return node;
  };
  add('frame-a', 'page-1', 'Context hierarchy', 'FRAME', 40, 60, 320, 270, { fills: solid('#303747') });
  add('context-text', 'frame-a', 'Label <safe> & فارسی', 'TEXT', 20, 20, 250, 28, {
    text: 'Context fixture', fontFamily: 'Arial', fontStyle: 'Regular', fontSize: 18, lineHeight: 28,
    textAutoResize: 'HEIGHT', textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP', fills: solid('#FFFFFF'),
  });
  add('context-shape-a', 'frame-a', 'Rectangle A', 'RECTANGLE', 20, 75, 110, 75);
  add('context-shape-b', 'frame-a', 'Rectangle B', 'RECTANGLE', 80, 105, 110, 75, { fills: solid('#CD8349') });
  add('context-vector', 'frame-a', 'Triangle', 'VECTOR', 200, 75, 70, 75, {
    vectorPaths: [{ svgPath: 'M5 5 L65 35 L5 70 Z', windingRule: 'NONZERO' }],
  });
  add('frame-b', 'page-1', 'Ready frame', 'FRAME', 430, 60, 250, 200, { devModeReady: true });
  add('context-ready-child', 'frame-b', 'Ready content', 'RECTANGLE', 20, 25, 80, 50);
  add('context-set', 'page-1', 'Button variants', 'FRAME', 410, 325, 270, 115, { kind: 'COMPONENT_SET', fills: [],
    componentPropDefs: [{ id: 'context:state', name: 'State', type: 'VARIANT', defaultValue: { type: 'TEXT', text: 'Default' } }] });
  add('context-variant-a', 'context-set', 'State=Default', 'SYMBOL', 15, 25, 95, 50, { kind: 'VARIANT', variantProps: [{ defId: 'context:state', value: 'Default' }] });
  add('context-variant-b', 'context-set', 'State=Pressed', 'SYMBOL', 145, 25, 95, 50, { kind: 'VARIANT', variantProps: [{ defId: 'context:state', value: 'Pressed' }] });
  add('context-master', 'context-library', 'Label source', 'SYMBOL', 35, 45, 180, 100, {
    componentPropDefs: [{ id: 'context:label', name: 'Label', type: 'TEXT', defaultValue: { type: 'TEXT', text: 'Default' } }] });
  add('context-master-child', 'context-master', 'Source child', 'RECTANGLE', 15, 15, 140, 55);
  add('context-instance', 'page-1', 'Overridden instance', 'INSTANCE', 45, 390, 180, 100, {
    symbolId: 'context-master', componentPropAssignments: [{ defId: 'context:label', value: { type: 'TEXT', text: 'Override' } }],
    instanceOverrides: [{ path: ['context-master-child'], pathKey: 'context-master-child', name: 'Virtual child' }],
  });
  add('context-clean-instance', 'page-1', 'Pristine instance', 'INSTANCE', 45, 530, 180, 100, { symbolId: 'context-master' });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  const pages = [['page-1', 'Context'], ['context-library', 'Sources'], ['context-destination', 'Destination']].map(([id, name], sort_index) => ({
    id, name, sort_index, nodeCount: nodes.filter(node => node.pageId === id).length,
    topLevelIds: nodes.filter(node => node.parentId === id).map(node => node.id), bounds: { x: 0, y: 0, w: 850, h: 700 },
  }));
  return { schemaVersion: 1, sourceFile: CONTEXT_MENU_FIXTURE_NAME,
    meta: { file_name: CONTEXT_MENU_FIXTURE_NAME, migration_fixture: CONTEXT_MENU_FIXTURE_MARKER }, pages, nodes,
    tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [],
    figmigEditorState: { version: 4, updatedAt: 1, fileName: CONTEXT_MENU_FIXTURE_NAME, comments: [], rulerGuides: [],
      localObjects: [
        { id: 'context-local-shape', pageId: 'page-1', kind: 'rectangle', label: 'Local rectangle', x: 430, y: 520, width: 95, height: 60, visible: true, opacity: 1, fill: '#E5A544', fills: solid('#E5A544') },
        { id: 'context-local-frame', pageId: 'page-1', kind: 'frame', label: 'Local frame', x: 550, y: 520, width: 120, height: 90, visible: true, opacity: 1, fill: '#375B48', fills: solid('#375B48') },
      ], documentState: null, pageState: null, pendingRealtimeMutations: [], pendingRealtimeNodeIds: [] },
  };
}

export async function assertContextMenuFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE === '1' || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'context-menu',
    'Set FIGMIG_EDITOR_CONTEXT_MENU_CAPTURE=1 or FIGMIG_EDITOR_FOCUS_CHECK=context-menu explicitly');
  const url = new URL(page.url());
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Context checks require a private loopback runner');
  assert.equal(url.protocol, 'http:'); assert.equal(url.pathname, '/design/'); assert.equal(url.searchParams.get('audit'), '1');
  const manifestPath = url.searchParams.get('manifest');
  assert.ok(['/fixture.json', '/context-menu-fixture.json'].includes(manifestPath));
  for (const key of ['doc', 'branch-id', 'version-id']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key} context`);
  const response = await page.request.get(new URL(manifestPath, url).href); assert.ok(response.ok());
  const fixture = await response.json();
  assert.equal(fixture.sourceFile, CONTEXT_MENU_FIXTURE_NAME); assert.equal(fixture.meta?.migration_fixture, CONTEXT_MENU_FIXTURE_MARKER);
  return { url, fixture };
}

export function materializeContextMenuNodes(fixture, scene) {
  const nodes = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
  for (const record of scene?.documentState?.updatedNodes || []) { assert.ok(nodes.has(record.id), 'Updated context node must exist in the fixture'); nodes.set(record.id, expandPersistedNodeRecord(record, nodes.get(record.id))); }
  for (const record of scene?.documentState?.addedNodes || []) { assert.ok(!nodes.has(record.id), 'Added context node must be new'); nodes.set(record.id, structuredClone(record)); }
  for (const id of scene?.documentState?.removedNodeIds || []) nodes.delete(id);
  return nodes;
}

// This isolated service boundary is installed before application scripts only
// in the opted-in fixture session. Native UI commands generate the copied text;
// no operating-system clipboard access or browser permission is requested.
export function installContextMenuFixtureClipboard({ marker, sessionKey }) {
  const url = new URL(location.href);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.pathname !== '/design/' || url.searchParams.get('audit') !== '1'
      || !['/fixture.json', '/context-menu-fixture.json'].includes(url.searchParams.get('manifest'))
      || ['doc', 'branch-id', 'version-id'].some(key => url.searchParams.has(key))
      || sessionStorage.getItem(sessionKey) !== marker) return;
  const writes = [];
  const fixture = window.__editorContextMenuFixture = {
    clipboard: [], holdWrites: false, fallbackCopies: [],
    releaseWrites() { fixture.holdWrites = false; for (const write of writes.splice(0)) write.resolve(); },
    rejectWrites() { fixture.holdWrites = false; for (const write of writes.splice(0)) write.reject(new Error('Private fixture clipboard rejection')); },
  };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: Object.freeze({
    writeText: async value => { fixture.clipboard.push(String(value)); if (fixture.holdWrites) await new Promise((resolve, reject) => writes.push({ resolve, reject })); },
    readText: async () => fixture.clipboard.at(-1) || '',
  }) });
  const originalExecCommand = typeof document.execCommand === 'function' ? document.execCommand.bind(document) : null;
  document.execCommand = (command, ...args) => {
    if (String(command).toLowerCase() === 'copy') {
      fixture.fallbackCopies.push(String(document.activeElement?.value || ''));
      return true;
    }
    return originalExecCommand?.(command, ...args) || false;
  };
}

export function contextMenuCaptureError(error, phase) {
  const stack = String(error?.stack || error).slice(0, 5000);
  return `[${String(phase).slice(0, 120)}] ${stack}`;
}

async function readScene(page) {
  return page.evaluate(fileName => [localStorage, sessionStorage].flatMap(store => Object.keys(store)
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => { try { return JSON.parse(store.getItem(key)); } catch { return null; } }))
    .filter(record => record?.fileName === fileName).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, CONTEXT_MENU_FIXTURE_NAME);
}
const ids = ['context-menu', 'context-submenu', 'context-nested-submenu'];
export const CONTEXT_MENU_SUBMENU_ACTIONS = Object.freeze({
  'copy-paste-as': ['copy-layer-link', 'copy-as-code', 'copy-layer-as-svg', 'copy-layer-as-png', '|', 'copy-layer-properties', 'paste-layer-properties', 'paste-layer-animation'],
  'copy-as-code': ['copy-as-code-css', 'copy-as-code-css-all', 'copy-as-code-ios', 'copy-as-code-android', '|', 'open-code-dev-mode'],
  'add-motion': ['add-motion-position', 'add-motion-scale', 'add-motion-rotation', 'add-motion-opacity', 'motion-more', '|', 'motion-animation-styles'],
  'motion-more': ['add-motion-corner-radius', 'add-motion-fill', 'add-motion-stroke-paint', 'add-motion-stroke-weight', 'add-motion-drop-shadow'],
  'motion-animation-styles': Array(8).fill('apply-motion-animation-style'),
  'more-layout-options': ['suggest-auto-layout', 'remove-all-auto-layout', '|', 'resize-layer-to-fit'],
  'boolean-group': ['boolean-union', 'boolean-subtract', 'boolean-intersect', 'boolean-exclude', '|', 'release-boolean-group', 'flatten-selection'],
  'plugins-menu': ['submenu-hint', '|', 'submenu-hint'],
  'widgets-menu': ['submenu-hint', 'submenu-hint'],
  'main-component-menu': ['publish-selected-components', 'add-component-variant'],
  'reset-instance-menu': ['reset-component-instance-property', '|', 'reset-component-instance'],
});

export async function captureContextMenu({ page, checks, shot, expectReact = false }) {
  const { url, fixture } = await assertContextMenuFixture(page), originalUrl = url.href;
  const storage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const menus = ids.map(id => page.locator(`#${id}`)), [root, sub, nested] = menus;
  const action = (name, level = 0) => menus[level].locator(`[data-context-action="${name}"]`);
  const panel = page.locator('#sidebar-panel'), row = id => panel.locator(`.layer-row[data-node-id="${id}"]`);
  let phase = 'initialization', failure;
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    await page.waitForFunction(() => { const viewport = document.getElementById('viewport'); return viewport && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling'); }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => { phase = name; await settle(); await shot(name); };
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const canvasFocus = () => page.locator('.viewer-canvas-focus-target[role="application"]').focus();
  const focusAction = () => page.evaluate(() => document.activeElement?.getAttribute('data-context-action') || '');
  // React applies scoped focus in its next frame; observe the settled user state.
  const menuKey = async key => { await page.keyboard.press(key); await settle(); };
  const inventory = level => menus[level].locator('.context-menu-scroll > *').evaluateAll(items => items.map(item => item.getAttribute('role') === 'separator' ? '|' : item.dataset.contextAction));
  const close = async () => {
    // Cleanup has an explicit focus precondition: native Tab can leave the menu
    // open with focus elsewhere. The separate Tab assertion records that defect
    // before cleanup refocuses the actual menu owner and sends a real Escape.
    if (await root.isVisible()) { await root.focus(); await page.keyboard.press('Escape'); }
    for (const menu of menus) await menu.waitFor({ state: 'hidden' });
    await settle();
  };
  const surface = async level => {
    await menus[level].waitFor({ state: 'visible' });
    assert.equal(await menus[level].getAttribute('role'), 'menu');
    assert.equal(await menus[level].locator(':scope > .context-menu-scroll').count(), 1, 'Menu owns its native scroll carrier');
    const box = await menus[level].boundingBox(), viewport = page.viewportSize();
    assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1, 'Visible menu must stay within the viewport');
  };
  const openRow = async id => { await close(); await row(id).locator('.layer-name').click({ button: 'right' }); await surface(0); };
  const select = async (id, modifiers = []) => { await row(id).locator('.layer-name').click({ modifiers }); await settle(); };
  const expand = async id => { if (await row(id).getAttribute('aria-expanded') !== 'true') await row(id).locator('[data-toggle-id], [data-component-toggle-id]').click(); await settle(); };
  const child = async (name, level = 0) => {
    const trigger = action(name, level); assert.equal(await trigger.getAttribute('aria-disabled'), 'false');
    await trigger.hover(); await surface(level + 1); assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    if (CONTEXT_MENU_SUBMENU_ACTIONS[name]) assert.deepEqual(await inventory(level + 1), CONTEXT_MENU_SUBMENU_ACTIONS[name], name);
  };
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 20000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value)}`);
  };
  const documentNodes = async () => materializeContextMenuNodes(fixture, await readScene(page));
  const history = async redo => { await close(); await canvasFocus(); await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle(); };
  const documentRoundTrip = async (id, invoke, changed, name) => {
    phase = name;
    const before = (await documentNodes()).get(id); await invoke(); await settle();
    const after = await eventually(async () => ({ scene: await readScene(page), node: (await documentNodes()).get(id) }), value => value.scene?.version === 4 && changed(value.node), `${name} must reach native persisted node`);
    await capture(name); await history(false);
    await eventually(async () => (await documentNodes()).get(id), value => isDeepStrictEqual(value, before), `${name}: one Undo must restore the complete node`);
    await history(true);
    await eventually(async () => (await documentNodes()).get(id), value => isDeepStrictEqual(value, after.node), `${name}: one Redo must restore the complete result`);
    await history(false);
    await eventually(async () => (await documentNodes()).get(id), value => isDeepStrictEqual(value, before), `${name}: cleanup Undo`);
  };
  const switchPage = async id => {
    await close(); await page.locator('[data-sidebar-mode="file"]:visible').first().click();
    const toggle = page.locator('#pages-section-toggle'); if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    await page.locator(`#page-tabs [data-page-id="${id}"]`).click();
    await page.waitForFunction(id => window.FigmaViewerRuntime.getStateSnapshot().pageId === id, id); await settle();
  };
  const point = (x, y) => page.evaluate(({ x, y }) => {
    const value = window.FigmaViewerRuntime.clientPointFromWorld(x, y), rect = window.FigmaViewerRuntime.getCanvasClientRect();
    const clientX = value.clientX ?? value.x, clientY = value.clientY ?? value.y;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY) || clientX <= rect.left || clientX >= rect.right || clientY <= rect.top || clientY >= rect.bottom) throw Error('Fixture point is outside canvas');
    return { x: clientX, y: clientY };
  }, { x, y });
  try {
    phase = 'install private clipboard boundary';
    await page.addInitScript(installContextMenuFixtureClipboard, { marker: CONTEXT_MENU_FIXTURE_MARKER, sessionKey: CONTEXT_MENU_FIXTURE_SESSION });
    // Flush old editor pagehide writes before changing this private fixture.
    phase = 'prepare inert manifest storage';
    await page.goto(new URL(url.searchParams.get('manifest'), url).href);
    await page.evaluate(({ sessionKey, marker }) => {
      for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (key.startsWith('figma-viewer:local-scene:')) store.removeItem(key);
      sessionStorage.setItem(sessionKey, marker);
    }, { marker: CONTEXT_MENU_FIXTURE_MARKER, sessionKey: CONTEXT_MENU_FIXTURE_SESSION });
    const fixtureUrl = new URL(url); fixtureUrl.searchParams.delete('restore-local-scene'); fixtureUrl.hash = 'page=page-1';
    phase = 'reload private fixture'; await page.goto(fixtureUrl.href); await settle();
    assert.equal(await page.evaluate(() => Array.isArray(window.__editorContextMenuFixture?.clipboard)), true, 'Only the private clipboard service may receive fixture copy commands');
    phase = 'open document Layers'; await page.locator('[data-sidebar-mode="file"]:visible').first().click(); await expand('frame-a');
    assert.equal((await state()).pageId, 'page-1');
    if (expectReact) assert.equal(await page.locator('[data-editor-context-menu="react"]').count(), 1);

    await openRow('context-shape-a');
    for (const name of ['copy-layer', 'paste-to-replace', 'copy-paste-as', 'add-motion', 'move-to-page', 'rename-layer', 'more-layout-options', 'plugins-menu', 'widgets-menu', 'toggle-layer-visibility', 'flip-layer-vertical']) assert.equal(await action(name).count(), 1);
    assert.ok((await inventory(0)).filter(value => value === '|').length >= 4);
    assert.equal(await action('copy-layer').getAttribute('role'), 'menuitemcheckbox');
    assert.equal(await action('copy-layer').getAttribute('aria-checked'), null, 'Native has no authoritative check state for Copy');
    assert.equal(await action('outline-stroke').getAttribute('aria-keyshortcuts'), 'Alt+Meta+O');
    assert.equal(await action('copy-layer').locator('.context-menu-shortcut-key').innerText(), '⌘C');
    await capture('context-document-root');
    checks.push('Document root preserves native action families, separators, literal shortcuts, roles and disabled metadata inside a bounded scroll surface');

    for (const name of ['copy-paste-as', 'add-motion', 'more-layout-options', 'plugins-menu', 'widgets-menu']) {
      await child(name); await capture(`context-submenu-${name}`);
      if (name === 'copy-paste-as') { await child('copy-as-code', 1); await capture('context-third-copy-as-code'); }
      if (name === 'add-motion') {
        await child('motion-more', 1); await capture('context-third-motion-more');
        await child('motion-animation-styles', 1);
        assert.deepEqual(await action('apply-motion-animation-style', 2).evaluateAll(items => items.map(item => item.dataset.contextHint)), ['fade-in', 'fade-out', 'move-in', 'move-out', 'scale-in', 'scale-out', 'rotate', 'resize']);
        await capture('context-third-motion-styles');
      }
    }
    await child('more-layout-options');
    for (const name of ['suggest-auto-layout', 'remove-all-auto-layout', 'resize-layer-to-fit']) assert.equal(await action(name, 1).getAttribute('aria-disabled'), 'true');
    await child('move-to-page');
    assert.deepEqual(await action('move-node-to-page', 1).evaluateAll(items => items.map(item => item.dataset.contextTargetPage)), ['context-library', 'context-destination']);
    await capture('context-submenu-move-page');
    await action('rename-layer').hover(); await sub.waitFor({ state: 'hidden' }); await nested.waitFor({ state: 'hidden' });
    checks.push('Immediate hover opens five native submenu families and every third-level family; page targets, eight motion hints, empty-layout disabled states and sibling retirement remain exact');

    await close(); await select('context-shape-a'); await select('context-shape-b', [modifier]); await openRow('context-shape-a');
    await child('boolean-group'); assert.equal(await action('release-boolean-group', 1).getAttribute('aria-disabled'), 'true');
    for (const name of ['boolean-union', 'boolean-subtract', 'boolean-intersect', 'boolean-exclude']) assert.equal(await action(name, 1).getAttribute('aria-disabled'), 'false');
    await capture('context-submenu-boolean'); await close();
    await openRow('context-instance'); await child('main-component-menu'); await capture('context-submenu-main-component');
    await child('reset-instance-menu'); assert.equal(await action('reset-component-instance-property', 1).getAttribute('data-context-hint'), 'context:label');
    await capture('context-submenu-reset-instance'); await openRow('context-clean-instance');
    assert.equal(await action('reset-instance-menu').getAttribute('aria-disabled'), 'true');
    checks.push('Boolean submenu uses real sibling multiselection; component and reset families retain native property hints and disable reset for an untouched instance');

    await openRow('context-shape-a'); await root.focus(); await menuKey('Home'); assert.equal(await focusAction(), 'copy-layer');
    await menuKey('End'); assert.equal(await focusAction(), 'flip-layer-vertical');
    await menuKey('ArrowDown'); assert.equal(await focusAction(), 'copy-layer');
    await menuKey('ArrowUp'); assert.equal(await focusAction(), 'flip-layer-vertical');
    await action('copy-paste-as').focus(); await menuKey('ArrowRight');
    assert.equal(await focusAction(), 'copy-layer-link'); await action('copy-as-code', 1).focus(); await surface(2);
    await action('copy-as-code-css', 2).focus(); await menuKey('End');
    if (expectReact) assert.equal(await focusAction(), 'open-code-dev-mode');
    else { assert.equal(await focusAction(), 'copy-as-code-css'); checks.push('NATIVE-UNAVAILABLE: third-level End has no roving owner; React must navigate to its last enabled action'); }
    await menuKey('Escape'); await nested.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'context-submenu');
    await menuKey('ArrowLeft');
    assert.equal(await focusAction(), 'copy-paste-as');
    if (expectReact) await sub.waitFor({ state: 'hidden' });
    else { assert.equal(await sub.isVisible(), true); checks.push('NATIVE-UNAVAILABLE: ArrowLeft refocus reopens the parent trigger branch; React must keep that branch closed'); }
    await close(); await openRow('context-shape-a'); await root.focus(); await page.keyboard.press('Tab');
    if (expectReact) await root.waitFor({ state: 'hidden' });
    else { assert.equal(await root.isVisible(), true); checks.push('NATIVE-UNAVAILABLE: Tab leaves the global context menu open; React must dismiss without blocking browser traversal'); }
    await close();
    checks.push('Root keyboard Home/End/wrap and first-level entry preserve real focus; nested Escape closes only its level, with explicit native keyboard gaps retained for strict React acceptance');

    // Legacy keyboard traversal can scroll the canvas carrier. Compare the
    // following captures after the same explicit, user-facing fit command.
    await canvasFocus(); await page.keyboard.press('Shift+1'); await settle();
    await openRow('layer-local:context-local-shape');
    assert.deepEqual(await inventory(0), ['reveal-layer', 'bring-to-front', 'send-to-back', '|', 'ungroup-selection', 'rename-layer', 'toggle-layer-visibility', 'toggle-layer-lock', '|', 'delete-layer']);
    assert.equal(await action('ungroup-selection').getAttribute('aria-disabled'), 'true');
    assert.ok((await action('delete-layer').getAttribute('class')).includes('is-danger')); await capture('context-local-root');
    await openRow('layer-local:context-local-frame'); assert.equal(await action('ungroup-selection').getAttribute('aria-disabled'), 'false'); await close();
    await expand('context-instance');
    const virtual = panel.locator('.layer-row[data-node-id^="layer-virtual:context-instance:"]').filter({ hasText: 'Virtual child' });
    assert.equal(await virtual.count(), 1); await virtual.locator('.layer-name').click({ button: 'right' }); await surface(0);
    for (const name of ['copy-layer', 'copy-paste-as', 'move-to-page', 'group-selection', 'toggle-layer-lock', 'flip-layer-horizontal']) assert.equal(await action(name).getAttribute('aria-disabled'), 'true');
    await root.focus(); await menuKey('Home'); assert.equal(await focusAction(), 'rename-layer');
    await menuKey('ArrowDown'); assert.equal(await focusAction(), 'toggle-layer-visibility');
    await menuKey('ArrowDown'); assert.equal(await focusAction(), 'rename-layer');
    await capture('context-virtual-root'); await close();
    checks.push('Native portable local rectangle/container menus preserve danger and ungroup capability; virtual children disable structural actions and keyboard skips every disabled entry');

    await select('context-shape-a');
    if (expectReact) {
      await documentRoundTrip('context-shape-a', async () => {
        await openRow('context-shape-a'); await action('flatten-selection').click();
        await page.waitForFunction(() => document.getElementById('quick-tool-hint')?.textContent === 'Selection flattened into a vector.', null, { timeout: 5000 });
      }, node => node?.type === 'VECTOR' && node?.vectorPaths?.length > 0, 'context-flatten-history');
      checks.push('Actual Flatten commits native vector geometry and success feedback; one Undo/Redo restores the complete original rectangle and flattened result');
    }
    await documentRoundTrip('context-shape-a', async () => { await openRow('context-shape-a'); await action('toggle-layer-visibility').click(); }, node => node?.visible === false, 'context-document-hide-history');
    checks.push('Actual document visibility menu command reaches v4 persistence and one native Undo/Redo restores the complete before/after node');
    await documentRoundTrip('context-instance', async () => { await openRow('context-instance'); await child('reset-instance-menu'); await action('reset-component-instance', 1).click(); }, node => !(node?.instanceOverrides || []).length && !(node?.componentPropAssignments || []).length, 'context-instance-reset-history');
    checks.push('Actual Reset all changes clears instance overrides through the native command; one Undo/Redo preserves the entire instance record and source link');

    await openRow('layer-local:context-local-shape');
    const localBefore = (await readScene(page)).localObjects.find(item => item.id === 'context-local-shape');
    await action('delete-layer').click(); await settle();
    await eventually(() => readScene(page), value => value?.version === 4 && !value.localObjects.some(item => item.id === localBefore.id), 'Local Delete persistence');
    await capture('context-local-delete-history'); await history(false);
    await eventually(() => readScene(page), value => isDeepStrictEqual(value?.localObjects.find(item => item.id === localBefore.id), localBefore), 'One Undo restores deleted local object');
    await history(true); await eventually(() => readScene(page), value => !value?.localObjects.some(item => item.id === localBefore.id), 'One Redo deletes local object');
    await history(false); await eventually(() => readScene(page), value => isDeepStrictEqual(value?.localObjects.find(item => item.id === localBefore.id), localBefore), 'Local cleanup Undo');
    checks.push('Actual local Delete writes native localObjects; one Undo/Redo restores/removes its full record independently of document nodes');

    const cssWritesBefore = await page.evaluate(() => window.__editorContextMenuFixture.clipboard.length);
    await openRow('context-shape-a'); await child('copy-paste-as'); await child('copy-as-code', 1); await action('copy-as-code-css', 2).click();
    const cssWrite = await eventually(() => page.evaluate(() => ({ count: window.__editorContextMenuFixture.clipboard.length, text: window.__editorContextMenuFixture.clipboard.at(-1) || '' })), value => value.count === cssWritesBefore + 1 && /width:\s*110px/.test(value.text) && /height:\s*75px/.test(value.text), 'Third-level Copy CSS must write actual selected geometry to the fixture clipboard');
    const css = cssWrite.text;
    assert.ok(css.length < 10000); await root.waitFor({ state: 'hidden' });
    if (expectReact) {
      for (const completion of ['releaseWrites', 'rejectWrites']) {
        phase = `held clipboard ${completion} with newer menu`;
        await page.evaluate(() => { window.__editorContextMenuFixture.holdWrites = true; });
        const beforeHeld = await page.evaluate(() => ({ count: window.__editorContextMenuFixture.clipboard.length, fallbacks: window.__editorContextMenuFixture.fallbackCopies.length }));
        await openRow('context-shape-a'); await child('copy-paste-as'); await child('copy-as-code', 1);
        await action('copy-as-code-css', 2).click(); await root.waitFor({ state: 'hidden' });
        await eventually(() => page.evaluate(() => window.__editorContextMenuFixture.clipboard.length), count => count === beforeHeld.count + 1, 'Held CSS write is actually dispatched once');
        await openRow('context-shape-b'); await settle();
        assert.equal(await action('copy-layer').getAttribute('data-context-id'), 'context-shape-b');
        assert.equal(await root.evaluate(element => element === document.activeElement), true);
        await page.evaluate(completion => window.__editorContextMenuFixture[completion](), completion); await settle();
        await surface(0); assert.equal(await action('copy-layer').getAttribute('data-context-id'), 'context-shape-b');
        assert.equal(await root.evaluate(element => element === document.activeElement), true, 'Late prior copy must not steal the newer menu focus');
        assert.deepEqual(await page.evaluate(() => ({ count: window.__editorContextMenuFixture.clipboard.length, fallbacks: window.__editorContextMenuFixture.fallbackCopies.length })), { count: beforeHeld.count + 1, fallbacks: beforeHeld.fallbacks }, 'Late rejection must not start a stale textarea fallback');
        await close();
      }
      checks.push('Held native Copy CSS success and rejection cannot close or steal focus from a newer selected-node menu, dispatch twice or start a stale textarea fallback');
    }
    await page.locator('[data-sidebar-mode="assets"]:visible').first().click(); await page.locator('[data-assets-settings-toggle]').click(); await page.locator('[data-assets-setting-action="local-components"]').click(); await settle();
    await expand('context-set'); await row('context-variant-a').hover(); await row('context-variant-a').locator('[data-component-menu-id]').click(); await surface(0);
    assert.deepEqual(await inventory(0), ['insert-component-instance', 'reveal-layer', 'expand-component-set', '|', 'copy-node-id']); await capture('context-components-root');
    const idWritesBefore = await page.evaluate(() => window.__editorContextMenuFixture.clipboard.length);
    await action('copy-node-id').click(); await eventually(() => page.evaluate(() => ({ count: window.__editorContextMenuFixture.clipboard.length, text: window.__editorContextMenuFixture.clipboard.at(-1) })), value => value.count === idWritesBefore + 1 && value.text === 'context-variant-a', 'Copy component ID to fixture clipboard');
    if (expectReact) {
      for (const key of ['Enter', 'Space']) {
        await row('context-variant-a').hover(); await row('context-variant-a').locator('[data-component-menu-id]').click(); await surface(0);
        const count = await page.evaluate(() => window.__editorContextMenuFixture.clipboard.length);
        await action('copy-node-id').focus(); await page.keyboard.press(key); await root.waitFor({ state: 'hidden' }); await settle();
        assert.deepEqual(await page.evaluate(() => ({ count: window.__editorContextMenuFixture.clipboard.length, text: window.__editorContextMenuFixture.clipboard.at(-1) })), { count: count + 1, text: 'context-variant-a' }, `${key} dispatches the native terminal action exactly once`);
      }
      checks.push('Enter and Space on the real Components Copy ID menu action each dispatch exactly one native clipboard command and consume the menu');
    }
    checks.push('Real third-level Copy CSS writes selected dimensions and Components Copy ID writes the exact source ID through native UI commands into the private fixture clipboard service; system clipboard behavior is not qualified');

    await switchPage('page-1'); await expand('frame-a'); await select('context-text');
    const inspectorTrigger = page.locator('[data-design-action="open-selection-actions"]:visible');
    await inspectorTrigger.click(); await surface(0); assert.ok((await root.getAttribute('class')).includes('context-menu--inspector-text-actions'));
    assert.deepEqual(await inventory(0), ['create-component', '|', 'mask-selection', '|', 'boolean-union', 'boolean-subtract', 'boolean-intersect', 'boolean-exclude', 'flatten-selection', '|', 'edit-inspector-object']);
    assert.equal(await root.locator('.context-menu-item-icon svg').count(), 8); await capture('context-inspector-text');
    if (expectReact) assert.equal(await inspectorTrigger.getAttribute('aria-expanded'), 'true');
    await close(); assert.equal(await page.locator('.viewer-canvas-focus-target').evaluate(element => element === document.activeElement), true);
    if (expectReact) assert.equal(await inspectorTrigger.getAttribute('aria-expanded'), 'false', 'Compact text trigger resets expanded state independently of canvas focus');
    await expand('context-set'); await select('context-variant-a'); await inspectorTrigger.click(); await surface(0);
    assert.ok((await root.getAttribute('class')).includes('context-menu--inspector-selection-actions')); assert.deepEqual(await inventory(0), ['flatten-selection']); await capture('context-inspector-variant');
    if (expectReact) assert.equal(await inspectorTrigger.getAttribute('aria-expanded'), 'true');
    await close();
    if (expectReact) assert.equal(await inspectorTrigger.getAttribute('aria-expanded'), 'false', 'Compact variant trigger resets expanded state independently of canvas focus');
    // Rectangles expose inline actions, so the generic Inspector overflow route
    // is exercised by a real imported top-level frame that owns a More button.
    await select('frame-a'); await inspectorTrigger.click(); await surface(0);
    assert.equal(await inspectorTrigger.getAttribute('aria-expanded'), 'true');
    assert.equal(await action('copy-layer').getAttribute('data-context-id'), 'frame-a');
    assert.equal((await root.getAttribute('class')).includes('context-menu--inspector-'), false);
    await capture('context-inspector-general-frame'); await close();
    assert.equal(await inspectorTrigger.getAttribute('aria-expanded'), 'false'); assert.equal(await inspectorTrigger.evaluate(element => element === document.activeElement), true);
    checks.push('Inspector text, variant and general roots preserve compact inventories, all icon slots, trigger expanded state and canvas versus trigger Escape focus restoration');

    await select('frame-b'); await canvasFocus(); await page.keyboard.press('Shift+2'); await settle();
    // Badge is native canvas chrome, not a DOM button. Derive its real hit point
    // from the public read-only world projection and the audited native metrics.
    const badge = await page.evaluate(() => {
      const runtime = window.FigmaViewerRuntime, rect = runtime.getCanvasClientRect(), topRight = runtime.clientPointFromWorld(680, 60);
      const x = (topRight.clientX ?? topRight.x) - rect.left, y = (topRight.clientY ?? topRight.y) - rect.top;
      const clamp = (v, hi) => Math.max(4, Math.min(v, Math.max(hi, 4)));
      return { x: rect.left + Math.round(clamp(x + .5 - 16, rect.width - 20)) + .5 + 8, y: rect.top + Math.round(clamp(y - 22.5, rect.height - 20)) + .5 + 8 };
    });
    await page.mouse.click(badge.x, badge.y); await surface(0);
    assert.ok((await root.getAttribute('class')).includes('context-menu--ready-dev-mode'));
    assert.deepEqual(await inventory(0), ['open-ready-dev-mode', 'copy-ready-dev-mode-link', '|', 'remove-ready-dev-mode-status']); await capture('context-dev-ready-root'); await close();
    checks.push('Real canvas Dev Ready badge opens its native three-action global menu from projected geometry without debug commands');

    await canvasFocus(); await page.keyboard.press('Shift+1'); await settle(); await page.keyboard.press('Escape');
    const overlap = await point(145, 185); await page.mouse.click(overlap.x, overlap.y, { button: 'right' }); await surface(0);
    assert.ok((await root.getAttribute('class')).includes('context-menu--canvas-collaboration')); await child('select-layer-menu');
    const candidates = await action('select-context-layer', 1).evaluateAll(items => items.map(item => item.dataset.contextId));
    assert.ok(candidates.includes('document:context-shape-a') && candidates.includes('document:context-shape-b')); await capture('context-canvas-select-layer');
    await action('select-context-layer', 1).filter({ hasText: 'Rectangle B' }).click(); await settle(); assert.equal((await state()).selectedId, 'context-shape-b');
    await page.mouse.click(overlap.x, overlap.y, { button: 'right' }); await surface(0); assert.equal(await action('copy-layer').count(), 1); await capture('context-canvas-selected-root'); await close();
    checks.push('Real overlapping canvas hit opens Select layer with both native candidates; choosing one selects its real document node and subsequent right-click uses the document root');

    await openRow('context-shape-a'); await child('copy-paste-as'); await child('copy-as-code', 1);
    await page.locator('#pages-section-toggle').click(); for (const menu of menus) await menu.waitFor({ state: 'hidden' });
    await switchPage('context-destination'); await canvasFocus(); const empty = await page.locator('#scene-stage').boundingBox(); await page.mouse.click(empty.x + empty.width / 2, empty.y + empty.height / 2, { button: 'right' }); await surface(0);
    assert.deepEqual(await inventory(0), ['view.toggle-ui', 'view.toggle-comments', '|', 'collaboration.cursor-chat', 'toolbar.actions']); await capture('context-canvas-empty-root'); await close();
    checks.push('Outside interaction retires all three surfaces; a real page switch opens a fresh empty-canvas collaboration root without old source actions');

    if (expectReact) {
      // Run resize last so baseline captures retain the same native camera.
      await switchPage('page-1'); await expand('frame-a');
      phase = 'small viewport keyboard and parent scrolling';
      const originalViewport = page.viewportSize();
      try {
        await page.setViewportSize({ width: 1024, height: 520 }); await settle();
        await openRow('context-shape-a'); await root.focus(); await page.keyboard.press('End'); await settle();
        assert.equal(await focusAction(), 'flip-layer-vertical');
        const visibleFocusedItem = () => root.evaluate(element => {
          const scroll = element.querySelector('.context-menu-scroll'), active = document.activeElement;
          if (!scroll || !scroll.contains(active)) return false;
          const item = active.getBoundingClientRect(), carrier = scroll.getBoundingClientRect();
          return item.top >= carrier.top - 1 && item.bottom <= carrier.bottom + 1;
        });
        assert.equal(await visibleFocusedItem(), true, 'End must reveal its keyboard target inside the scroll viewport');
        await page.keyboard.press('Home'); await settle();
        assert.equal(await focusAction(), 'copy-layer'); assert.equal(await visibleFocusedItem(), true);
        await child('copy-paste-as');
        await page.setViewportSize({ width: 920, height: 460 }); await settle(); await surface(0); await surface(1);
        const opener = await action('copy-paste-as').boundingBox();
        await page.mouse.move(opener.x + 10, opener.y + opener.height / 2); await page.mouse.wheel(0, 650);
        await eventually(() => root.locator('.context-menu-scroll').evaluate(element => element.scrollTop), top => top > 0, 'Real wheel scroll moves the parent carrier');
        await sub.waitFor({ state: 'hidden' }); await nested.waitFor({ state: 'hidden' });
        await surface(0); await capture('context-small-viewport-scroll'); await close();
      } finally {
        await page.setViewportSize(originalViewport); await settle();
      }
      checks.push('In a small resized viewport, Home/End reveal their focused items, menus stay bounded and a real wheel scroll retires a submenu whose parent has scrolled away');

      phase = 'Flatten bootstrap restore';
      await openRow('context-shape-a'); await action('flatten-selection').click(); await settle();
      const saved = await eventually(() => documentNodes(), nodes => nodes.get('context-shape-a')?.type === 'VECTOR', 'Final Flatten saves its native record');
      assert.ok(saved.get('context-shape-a').vectorPaths?.length > 0);
      const geometryBeforeReload = await page.evaluate(() => window.FigmaViewerRuntime.getCollaborationNodeRect('context-shape-a'));
      assert.ok(geometryBeforeReload?.width > 0 && geometryBeforeReload?.height > 0);
      await capture('context-flatten-before-reload');
      await page.reload(); await settle();
      await page.locator('[data-sidebar-mode="file"]:visible').first().click(); await expand('frame-a'); await select('context-shape-a');
      assert.equal((await state()).selectedType, 'VECTOR', 'The actual bootstrap must restore the vector, not merely leave a stored delta');
      assert.deepEqual(await page.evaluate(() => window.FigmaViewerRuntime.getCollaborationNodeRect('context-shape-a')), geometryBeforeReload);
      assert.deepEqual((await documentNodes()).get('context-shape-a'), saved.get('context-shape-a'));
      await capture('context-flatten-after-reload');
      checks.push('A real reload restores the persisted Flatten result as a native selected VECTOR with identical geometry and complete stored paths; fixture cleanup restores its private storage');
    }

  } catch (error) {
    console.error('Context menu capture failure', contextMenuCaptureError(error, phase));
    failure = new Error(contextMenuCaptureError(error, phase), { cause: error });
    try {
      const runtime = await state();
      const persistence = await page.evaluate(() => ({
        audit: document.documentElement.dataset.localScenePersistenceDebug || null,
        records: [localStorage, sessionStorage].flatMap(store => Object.keys(store)
          .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => {
            try { const record = JSON.parse(store.getItem(key)); return { key, fileName: record?.fileName, version: record?.version }; }
            catch { return { key, invalid: true }; }
          })),
      }));
      console.error('Context menu fixture evidence', JSON.stringify({ phase, persistence,
        runtime: { pageId: runtime.pageId, selectedId: runtime.selectedId, selectedType: runtime.selectedType, activeLocalObjectId: runtime.activeLocalObjectId },
        menus: await Promise.all(menus.map(async (menu, index) => ({ id: ids[index], visible: await menu.isVisible(), actions: await inventory(index) }))),
      }));
    } catch { /* Preserve primary failure. */ }
    try { await shot('context-menu-failure'); } catch { /* Preserve primary failure. */ }
  } finally {
    const cleanupErrors = [];
    const cleanup = async (name, run) => { try { await run(); } catch (error) {
      const detail = contextMenuCaptureError(error, name); console.error('Context menu cleanup failure', detail); cleanupErrors.push(new Error(detail, { cause: error }));
    } };
    await cleanup('cleanup inert manifest', () => page.goto(new URL(url.searchParams.get('manifest'), url).href));
    // Continue restoration even if one operation fails. The init script becomes
    // inactive when the session marker is removed with the original storage.
    await cleanup('cleanup restore private storage', () => page.evaluate(({ local, session }) => {
      localStorage.clear(); sessionStorage.clear();
      for (const [key, value] of local) localStorage.setItem(key, value);
      for (const [key, value] of session) sessionStorage.setItem(key, value);
    }, storage));
    await cleanup('cleanup original URL', async () => { await page.goto(originalUrl); await settle(); });
    if (cleanupErrors.length) {
      const errors = [failure, ...cleanupErrors].filter(Boolean);
      failure = new AggregateError(errors, `Context menu capture/cleanup failed:\n${errors.map(error => contextMenuCaptureError(error, 'cause')).join('\n')}`);
    }
  }
  if (failure) throw failure;
  checks.push('Private context-menu capture restores its URL, both storage areas after real native commands; private clipboard interception retires with its session marker');
}

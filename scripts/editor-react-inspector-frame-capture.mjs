import assert from 'node:assert/strict';
import { prototypePresentFrameHref } from '../apps/viewer_app/viewer-app/prototype-flow-preview.js';

export const INSPECTOR_FRAME_FIXTURE_NAME = 'Inspector frame migration fixture';
export const INSPECTOR_FRAME_FIXTURE_MARKER = 'editor-inspector-frame-v1';
export const INSPECTOR_FRAME_FIXTURE_SESSION = 'figmig:editor-inspector-frame-fixture:v1';
export const INSPECTOR_FRAME_STABLE_HOSTS = Object.freeze(['editor-profile-menu-root', 'editor-prototype-launch-root', 'editor-view-options-root', 'editor-version-history-root', 'inspector-toolbar-zoom-slot', 'inspector-zoom-tabs-slot', 'viewer-comments-shell', 'inspector-body']);
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const solid = color => [{ type: 'SOLID', color, opacity: 1, visible: true }];

export function createInspectorFrameFixture() {
  const nodes = [], add = (id, parentId, name, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId), ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({ id, parentId, pageId: parent?.pageId || parentId, name, type, kind: type, visible: true, opacity: 1,
      x: ax, y: ay, width, height, localWidth: width, localHeight: height, localTransform: transform(x, y), absoluteTransform: transform(ax, ay),
      sort_index: nodes.filter(node => node.parentId === parentId).length, fills: solid('#426EB0'), ...extra });
  };
  add('frame-a', 'page-1', 'Inspector <safe> & فارسی', 'FRAME', 40, 40, 300, 260, { fills: solid('#303745'), prototypeStartingPoint: { name: 'Inspector flow' } });
  add('inspector-rectangle', 'frame-a', 'Stable geometry', 'RECTANGLE', 32, 35, 135, 90, { strokes: solid('#D89B51'), strokeWeight: 3, strokeAlign: 'INSIDE', cornerRadius: 8 });
  add('inspector-sibling', 'frame-a', 'Second selection', 'ELLIPSE', 195, 145, 60, 60);
  add('frame-b', 'page-1', 'Second frame', 'FRAME', 410, 40, 240, 220, { fills: solid('#575068') });
  add('inspector-other-frame', 'inspector-other-page', 'Other page', 'FRAME', 35, 35, 240, 200);
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  return { schemaVersion: 1, sourceFile: INSPECTOR_FRAME_FIXTURE_NAME,
    meta: { file_name: INSPECTOR_FRAME_FIXTURE_NAME, migration_fixture: INSPECTOR_FRAME_FIXTURE_MARKER },
    pages: [['page-1', 'Inspector'], ['inspector-other-page', 'Other page']].map(([id, name], sort_index) => ({ id, name, sort_index,
      nodeCount: nodes.filter(node => node.pageId === id).length, topLevelIds: nodes.filter(node => node.parentId === id).map(node => node.id), bounds: { x: 0, y: 0, w: 760, h: 580 } })),
    nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [] };
}

export function inspectorFrameFixtureUrl(href, { player = false } = {}) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:'); assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Inspector fixture must be loopback');
  assert.equal(url.pathname, player ? '/proto/' : '/design/'); assert.equal(url.searchParams.get('audit'), '1');
  assert.ok(['/fixture.json', '/inspector-frame-fixture.json'].includes(url.searchParams.get('manifest')), 'Inspector requires its private manifest path');
  for (const key of ['doc', 'branch-id', 'version-id', 'share']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  if (player) { assert.equal(url.searchParams.get('prototype-flow-session'), 'frame-a'); assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'present'); }
  else for (const key of ['prototype-flow-session', 'prototype-flow-session-mode']) assert.equal(url.searchParams.has(key), false);
  return url;
}

export async function assertInspectorFrameFixture(page, options) {
  assert.ok(process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE === '1' || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-frame', 'Set FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE=1 or FIGMIG_EDITOR_FOCUS_CHECK=inspector-frame explicitly');
  const url = inspectorFrameFixtureUrl(page.url(), options), response = await page.request.get(new URL(url.searchParams.get('manifest'), url).href);
  assert.ok(response.ok()); const fixture = await response.json();
  assert.equal(fixture.sourceFile, INSPECTOR_FRAME_FIXTURE_NAME); assert.equal(fixture.meta?.migration_fixture, INSPECTOR_FRAME_FIXTURE_MARKER);
  assert.equal(fixture.nodes?.find(node => node.id === 'frame-a')?.prototypeStartingPoint?.name, 'Inspector flow');
  return { url, fixture };
}

export function inspectorFramePresentHref(href, fixture) {
  inspectorFrameFixtureUrl(href); assert.equal(fixture.meta?.migration_fixture, INSPECTOR_FRAME_FIXTURE_MARKER);
  const frame = fixture.nodes.find(node => node.id === 'frame-a'), target = prototypePresentFrameHref(href, frame);
  inspectorFrameFixtureUrl(target, { player: true }); return target;
}

export function assertInspectorResizeEvidence(before, after, expectedWidth, { camera = true } = {}) {
  assert.ok(before.nodeRect && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(before.nodeRect[key])), 'Resize proof requires a real native document rectangle');
  assert.equal(after.width, expectedWidth, 'Native width equals the actual handle value');
  assert.equal(after.cssWidth, expectedWidth, 'Native CSS layout equals handle value');
  assert.equal(after.selectedId, before.selectedId, 'Width changes preserve selection');
  assert.deepEqual(after.nodeRect, before.nodeRect, 'Width changes cannot mutate document geometry');
  if (camera) {
    assert.equal(after.viewport.scale, before.viewport.scale, 'Width changes preserve canvas scale');
    for (const key of ['x', 'y']) assert.ok(Number.isFinite(after.point[key]) && Math.abs(after.point[key] - before.point[key]) < 0.05, `Camera compensation preserves the world anchor on screen (${key})`);
  }
}

export function inspectorFrameCaptureError(error, phase) { return `[${String(phase).slice(0, 140)}] ${String(error?.stack || error).slice(0, 5000)}`; }

export async function captureInspectorFrame({ page, checks, shot, expectReact = false }) {
  const { url, fixture } = await assertInspectorFrameFixture(page), originalUrl = url.href, manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const storage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) })), originalViewport = page.viewportSize();
  let phase = 'fixture setup', failure;
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    await page.waitForFunction(() => { const viewport = document.getElementById('viewport'); return !!window.FigmaViewerRuntime && viewport && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling'); }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => { phase = name; await settle(); await shot(name); };
  const canvasFocus = () => page.locator('.viewer-canvas-focus-target[role="application"]').focus();
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const tab = value => page.locator(`[data-inspector-tab="${value}"]`);
  const selectedTab = () => page.locator('[data-inspector-tab][aria-selected="true"]:visible').getAttribute('data-inspector-tab');
  const mode = async value => { await page.locator(`#quick-toolbar [data-toolbar-mode-option="${value}"]`).click(); await settle(); assert.equal((await state()).activeToolbarMode, value); };
  const row = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const select = async id => { await row(id).locator('.layer-name').click(); await settle(); assert.equal((await state()).selectedId, id); };
  const eventually = async (read, accept, label) => { const end = Date.now() + 10000; let value; do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < end); assert.fail(`${label}: ${JSON.stringify(value)}`); };
  const rememberHosts = () => page.evaluate(({ ids, session, marker }) => {
    if (sessionStorage.getItem(session) !== marker) throw Error('Missing private Inspector session');
    const entries = ids.map(id => [id, document.getElementById(id)]); if (entries.some(([, node]) => !node)) throw Error('Missing permanent Inspector host');
    window.__editorInspectorFrameFixture = { hosts: entries };
  }, { ids: INSPECTOR_FRAME_STABLE_HOSTS, session: INSPECTOR_FRAME_FIXTURE_SESSION, marker: INSPECTOR_FRAME_FIXTURE_MARKER });
  const stableHosts = async () => assert.deepEqual(await page.evaluate(() => window.__editorInspectorFrameFixture.hosts.filter(([id, node]) => !node.isConnected || document.getElementById(id) !== node).map(([id]) => id)), [], 'Route/layout updates preserve every existing child host');
  const geometry = () => page.evaluate(() => {
    const handle = document.getElementById('inspector-width-resizer'), runtime = window.FigmaViewerRuntime, snapshot = runtime.getStateSnapshot(), point = runtime.clientPointFromWorld(139.5, 120);
    return { width: Number(handle.getAttribute('aria-valuenow')), cssWidth: parseFloat(getComputedStyle(document.querySelector('.app')).getPropertyValue('--inspector-width')),
      point: { x: point.clientX ?? point.x, y: point.clientY ?? point.y }, viewport: snapshot.viewport, selectedId: snapshot.selectedId, nodeRect: runtime.getCollaborationNodeRect('inspector-rectangle') };
  });
  const preference = () => page.evaluate(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }, `figma-viewer:ui-prefs:v1:${manifestUrl}`);
  const dragWidth = async (target, { escape = false, name } = {}) => {
    const handle = page.locator('#inspector-width-resizer'), before = await geometry(), box = await handle.boundingBox(); assert.ok(box);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    try {
      await page.mouse.move(x + before.width - target, y, { steps: 8 });
      await eventually(() => geometry(), value => value.width === target, 'Real pointer resize reaches its target'); await settle();
      assertInspectorResizeEvidence(before, await geometry(), target);
      if (name) await capture(name);
      if (escape) {
        await page.keyboard.press('Escape'); await settle();
        if (expectReact) { assertInspectorResizeEvidence(before, await geometry(), before.width); assert.equal(await page.locator('body').evaluate(node => node.classList.contains('is-aside-resizing')), false); }
        else { assert.equal((await geometry()).width, target); checks.push('NATIVE-UNAVAILABLE: Escape during Inspector resize leaves the preview width active; native pointerup commits it. React requires rollback before pointerup'); }
      }
    } finally { await page.mouse.up(); }
    await settle(); return before;
  };
  const openHistory = async () => { await page.locator('#sidebar-title-menu-trigger').click(); await page.locator('[data-sidebar-project-menu-action="show-version-history"]').click(); await page.locator('#version-history-view').waitFor(); await settle(); };
  try {
    await page.goto(manifestUrl);
    await page.evaluate(({ session, marker }) => { localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem(session, marker); }, { session: INSPECTOR_FRAME_FIXTURE_SESSION, marker: INSPECTOR_FRAME_FIXTURE_MARKER });
    const next = new URL(url); next.hash = 'page=page-1'; next.searchParams.set('restore-local-scene', '0'); await page.goto(next.href); await settle();
    if (expectReact) assert.equal(await page.locator('[data-editor-inspector-frame="react"]').count(), 1);
    await rememberHosts(); await select('frame-a');
    if (await row('frame-a').getAttribute('aria-expanded') !== 'true') await row('frame-a').locator('[data-toggle-id]').click();
    await select('inspector-rectangle'); await tab('design').click(); await settle();
    assert.equal(await selectedTab(), 'design'); assert.equal(await tab('motion').isHidden(), true); assert.equal(await tab('motion').isDisabled(), true);
    assert.equal(await page.locator('#inspector-body').isVisible(), true); await stableHosts(); await capture('inspector-design');
    checks.push('Design retains literal native selection, disabled hidden Motion, isolated native section slot and stable existing header/history/comment hosts');

    phase = 'Prototype same-tab lifecycle'; await tab('prototype').click(); await settle(); assert.equal(await selectedTab(), 'prototype');
    await page.locator('[data-prototype-show-settings]').click(); await page.locator('[data-prototype-control="device"]').waitFor();
    const selectionBefore = (await state()).selectedId; await tab('prototype').click(); await settle();
    assert.equal(await page.locator('[data-prototype-control="device"]').isVisible(), true, 'Clicking the active Prototype tab retains its settings surface');
    assert.equal((await state()).selectedId, selectionBefore); await capture('inspector-prototype-same-tab-settings');
    await tab('design').click(); await tab('prototype').click(); await settle();
    assert.equal(await page.locator('[data-prototype-show-settings]').isVisible(), true, 'Leaving Prototype closes its settings state'); await stableHosts();
    checks.push('Actual Prototype settings survive same-tab activation; leaving and returning closes settings without changing selection or child hosts');

    phase = 'tabs keyboard'; await tab('design').focus();
    for (const [key, expected] of [['ArrowRight', 'prototype'], ['Home', 'design'], ['End', 'prototype'], ['ArrowRight', 'design']]) {
      await page.keyboard.press(key); await settle(); assert.equal(await selectedTab(), expected); assert.equal(await tab(expected).evaluate(node => node === document.activeElement), true);
    }
    for (const key of ['Enter', ' ']) { const before = await state(); await page.keyboard.press(key); await settle(); const after = await state(); assert.equal(after.selectedId, before.selectedId); assert.equal(after.activeTool, before.activeTool); assert.equal(await selectedTab(), 'design'); }
    await stableHosts(); checks.push('Arrow/Home/End wrap and focus activate only enabled Inspector tabs; Enter/Space retain native selection and tool');

    await tab('prototype').click(); await mode('handoff'); assert.equal(await selectedTab(), 'dev-inspect');
    await tab('dev-plugins').click(); await settle(); assert.equal(await selectedTab(), 'dev-plugins'); await capture('inspector-dev-plugins');
    await mode('design'); assert.equal(await selectedTab(), 'prototype'); await mode('handoff'); assert.equal(await selectedTab(), 'dev-plugins');
    await tab('dev-inspect').click(); await settle(); await capture('inspector-dev-inspect'); await mode('design'); await tab('design').click(); await stableHosts();
    checks.push('Dev Inspect/Plugins use separate remembered UI state while native mode changes restore the preceding Prototype route');

    phase = 'editor Comments route'; await page.locator('#quick-toolbar [data-quick-tool="comment"]').click(); await page.locator('#viewer-comments-shell [role="dialog"]').waitFor(); await settle();
    assert.equal(await page.locator('#inspector-body').isHidden(), true); assert.equal(await page.locator('.inspector-tabs').isHidden(), true);
    assert.equal(await page.locator('#inspector-comments-title').isVisible(), true); await capture('inspector-comments'); await stableHosts();
    await page.locator('#quick-toolbar [data-quick-tool="move"]').click(); await settle(); assert.equal(await selectedTab(), 'design'); assert.equal(await page.locator('#viewer-comments-shell').isHidden(), true);
    checks.push('Actual Comment/Move tools open and close the Inspector Comments route while preserving the permanent shell and Editor child roots');

    phase = 'native width persistence'; const before = await geometry(), max = Number(await page.locator('#inspector-width-resizer').getAttribute('aria-valuemax')), target = Math.min(before.width + 84, max);
    assert.ok(target > before.width + 20, 'Fixture viewport must have usable resize headroom');
    await dragWidth(target, { name: 'inspector-width-preview' }); assertInspectorResizeEvidence(before, await geometry(), target); await stableHosts();
    await eventually(preference, value => value?.inspectorWidth === target, 'Native width preference persists on commit');
    await page.reload(); await settle(); assert.equal((await geometry()).width, target, 'Actual reload restores the native Inspector width'); await rememberHosts();
    await capture('inspector-width-reloaded'); checks.push('Real width drag preserves document geometry, selection, scale and screen anchor; its exact numeric preference survives reload');

    phase = 'width cancellation'; await select('frame-a'); if (await row('frame-a').getAttribute('aria-expanded') !== 'true') await row('frame-a').locator('[data-toggle-id]').click(); await select('inspector-rectangle');
    const cancelBefore = await geometry(), cancelTarget = Math.max(Number(await page.locator('#inspector-width-resizer').getAttribute('aria-valuemin')), cancelBefore.width - 40);
    await dragWidth(cancelTarget, { escape: true, name: 'inspector-width-before-escape' });
    if (expectReact) { assertInspectorResizeEvidence(cancelBefore, await geometry(), cancelBefore.width); assert.equal((await preference()).inspectorWidth, cancelBefore.width, 'Canceled preview cannot persist as committed width'); }
    else await dragWidth(cancelBefore.width);
    await capture('inspector-width-cancelled'); await stableHosts();

    phase = 'width keyboard'; const handle = page.locator('#inspector-width-resizer'); await handle.focus(); const keyboardBefore = await geometry();
    await page.keyboard.press('ArrowLeft'); await settle();
    if (expectReact) {
      assertInspectorResizeEvidence(keyboardBefore, await geometry(), Math.min(keyboardBefore.width + 10, Number(await handle.getAttribute('aria-valuemax'))));
      await page.keyboard.press('ArrowRight'); await settle(); assertInspectorResizeEvidence(keyboardBefore, await geometry(), keyboardBefore.width);
      await page.keyboard.press('Home'); await settle(); assert.equal((await geometry()).width, Number(await handle.getAttribute('aria-valuemin')));
      await page.keyboard.press('End'); await settle(); assert.equal((await geometry()).width, Number(await handle.getAttribute('aria-valuemax'))); await dragWidth(keyboardBefore.width);
      checks.push('React width slider handles Arrow/Home/End via native scalar resize ports and Escape restores the before width without a stale pointerup commit');
    } else {
      assert.equal((await geometry()).width, keyboardBefore.width); assert.deepEqual((await geometry()).nodeRect, keyboardBefore.nodeRect, 'Focused native resize slider must not send its arrow to document geometry'); checks.push('NATIVE-UNAVAILABLE: Inspector advertises slider ARIA but ArrowLeft does not resize it; React requires Arrow/Home/End keyboard resizing');
    }

    phase = 'Inspector native section scrolling'; const compactSize = { width: originalViewport?.width || 1440, height: 560 }; await page.setViewportSize(compactSize); await settle();
    const scroll = page.locator('.inspector-scroll'), bounds = await scroll.boundingBox(); assert.ok(bounds);
    assert.ok(await scroll.evaluate(node => node.scrollHeight > node.clientHeight), 'Actual Design sections must exceed the compact viewport');
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2); await page.mouse.wheel(0, 580);
    await eventually(() => scroll.evaluate(node => node.scrollTop), value => value > 0, 'Real wheel scrolls the Inspector carrier');
    await stableHosts(); await capture('inspector-scrolled-sections'); if (originalViewport) await page.setViewportSize(originalViewport); await settle();
    checks.push('Real wheel scroll is owned by the permanent Inspector carrier while native section and shared root identities remain stable');

    phase = 'history route suppression'; await tab('prototype').click(); await openHistory();
    assert.equal(await page.locator('.inspector-tabs-row').isHidden(), true); assert.equal(await page.locator('.inspector-scroll').isHidden(), true); await stableHosts(); await capture('inspector-history-suppression');
    await page.locator('#version-history-close').click(); await settle(); assert.equal(await selectedTab(), 'prototype'); assert.equal(await page.locator('.inspector-scroll').isVisible(), true); await stableHosts();
    checks.push('Actual Version history suppresses normal tabs/scroll and restores the remembered Prototype route without replacing existing child roots');

    phase = 'shared header overlays'; await page.locator('#inspector-share-trigger').click(); await page.locator('#share-modal-root').waitFor(); await capture('inspector-shared-share-dialog');
    await page.keyboard.press('Escape'); await page.locator('#share-modal-root').waitFor({ state: 'hidden' }); await stableHosts();
    // Sharing restores its captured trigger in RAF after hiding the dialog.
    await page.waitForFunction(() => document.activeElement?.id === 'inspector-share-trigger', null, { timeout: 5000 });
    assert.equal(await page.locator('#inspector-share-trigger').evaluate(node => node === document.activeElement), true);
    await page.locator('#inspector-present-trigger').click(); await page.locator('#inspector-prototype-menu').waitFor(); await page.keyboard.press('Escape'); await stableHosts();
    checks.push('Existing Share and Present controls retain their actual dialogs/menu and focus restoration inside stable frame hosts');

    phase = 'minimized header identity'; await canvasFocus(); await page.keyboard.press(`${modifier}+Backslash`);
    await page.waitForFunction(() => document.body.classList.contains('ui-minimized')); await settle(); await stableHosts(); await capture('inspector-minimized');
    await canvasFocus(); await page.keyboard.press(`${modifier}+Backslash`); await page.waitForFunction(() => !document.body.classList.contains('ui-minimized')); await settle(); await stableHosts();
    checks.push('Actual minimize/restore preserves the same Zoom and header hosts instead of mounting new roots');

    if (expectReact) {
      phase = 'page change during Inspector resize'; await canvasFocus();
      const beforePageDrag = await geometry(), handleBounds = await handle.boundingBox(); assert.ok(handleBounds);
      const x = handleBounds.x + handleBounds.width / 2, y = handleBounds.y + handleBounds.height / 2;
      const preview = Math.min(beforePageDrag.width + 32, Number(await handle.getAttribute('aria-valuemax')));
      assert.ok(preview > beforePageDrag.width);
      await page.mouse.move(x, y); await page.mouse.down();
      try {
        await page.mouse.move(x + beforePageDrag.width - preview, y, { steps: 5 });
        await eventually(() => geometry(), value => value.width === preview, 'Held Inspector gesture has a real uncommitted width');
        await page.keyboard.press('PageDown'); await settle();
        assert.equal((await state()).pageId, 'inspector-other-page');
        assert.equal((await geometry()).width, beforePageDrag.width, 'Page navigation rolls back width before retiring its gesture');
        assert.equal((await preference()).inspectorWidth, beforePageDrag.width, 'Page navigation cannot persist the uncommitted preview');
      } finally { await page.mouse.up(); }
      await settle(); assert.equal((await geometry()).width, beforePageDrag.width, 'Stale pointerup cannot commit on the new page');
      await page.locator('[data-page-id="page-1"]').click(); await settle(); await stableHosts();
      checks.push('Actual PageDown during a held resize rolls back before page persistence, retires the gesture and ignores stale pointerup on the next page');
    }

    phase = 'page route publication'; await page.locator('[data-page-id="inspector-other-page"]').click(); await settle(); assert.equal((await state()).pageId, 'inspector-other-page'); await stableHosts();
    await page.locator('[data-page-id="page-1"]').click(); await settle(); assert.equal((await state()).pageId, 'page-1'); await stableHosts(); await capture('inspector-page-return');
    checks.push('Real page navigation retires old frame scope while preserving shared root identity and publishing the returned page');

    phase = 'headless player Comments route'; await page.goto(inspectorFramePresentHref(next.href, fixture)); await settle();
    await assertInspectorFrameFixture(page, { player: true });
    await page.waitForFunction(() => document.querySelector('.app')?.classList.contains('prototype-player-surface') && document.querySelector('.app')?.classList.contains('prototype-playback-active'), null, { timeout: 45000 });
    assert.equal(await page.locator('[data-editor-inspector-frame="react"], [data-editor-view-options="react"], [data-editor-prototype-launch="react"], [data-editor-version-history="react"]').count(), 0, 'Player has no detached Editor frame or shared Editor roots');
    const reveal = async () => { const box = await page.locator('#viewport').boundingBox(); assert.ok(box); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.move(box.x + box.width / 2, box.y + 24); await page.waitForFunction(() => { const header = document.querySelector('#prototype-playback-chrome .prototype-playback-header'); return header && getComputedStyle(header).pointerEvents === 'auto' && Number(getComputedStyle(header).opacity) > .99; }); };
    await reveal(); await page.locator('#prototype-playback-comment').click(); await page.locator('#viewer-comments-shell [role="dialog"]').waitFor(); await settle();
    assert.equal(await page.locator('.app').evaluate(node => node.classList.contains('prototype-playback-comments-open')), true);
    if (expectReact) assert.equal(await page.evaluate(() => window.FigmigEditorUI.readInspectorUi().tab), 'comments', 'Headless canonical UI remains readable with no Editor frame');
    await capture('inspector-player-comments');
    await page.locator('#viewer-comments-shell [data-vc-close]').click(); await settle();
    assert.equal(await page.locator('.app').evaluate(node => node.classList.contains('prototype-playback-comments-open')), false);
    if (expectReact) assert.equal(await page.evaluate(() => window.FigmigEditorUI.readInspectorUi().tab), 'design');
    await reveal(); await page.locator('#prototype-playback-comment').click(); await page.locator('#viewer-comments-shell [role="dialog"]').waitFor(); await settle();
    assert.equal(await page.locator('.app').evaluate(node => node.classList.contains('prototype-playback-active')), true); await capture('inspector-player-comments-reopened');
    await page.locator('#viewer-comments-shell [data-vc-close]').click();
    checks.push('Real player Comment/Close/Reopen commands retain playback and headless Comments/Design routing without creating Editor frame, toolbar or history roots');
  } catch (error) {
    failure = new Error(inspectorFrameCaptureError(error, phase), { cause: error }); console.error('Inspector frame capture failure', failure.message);
    try { console.error('Inspector bounded evidence', JSON.stringify({ phase, url: page.url(), runtime: await state(), tabs: await page.locator('[data-inspector-tab]').evaluateAll(items => items.map(node => ({ tab: node.dataset.inspectorTab, hidden: node.hidden, selected: node.getAttribute('aria-selected') }))), width: await page.locator('#inspector-width-resizer').getAttribute('aria-valuenow') }).slice(0, 8000)); } catch { /* Preserve original failure. */ }
    try { await shot('inspector-frame-failure'); } catch { /* Preserve original failure. */ }
  } finally {
    const failures = [], clean = async (name, run) => { try { await run(); } catch (error) { const detail = inspectorFrameCaptureError(error, name); console.error(detail); failures.push(new Error(detail, { cause: error })); } };
    await clean('cleanup pointer', () => page.mouse.up());
    await clean('cleanup inert manifest', () => page.goto(manifestUrl));
    await clean('cleanup original viewport', async () => { if (originalViewport) await page.setViewportSize(originalViewport); });
    await clean('cleanup original storage', () => page.evaluate(({ local, session }) => { localStorage.clear(); sessionStorage.clear(); for (const [key, value] of local) localStorage.setItem(key, value); for (const [key, value] of session) sessionStorage.setItem(key, value); }, storage));
    await clean('cleanup original URL', async () => { await page.goto(originalUrl); await settle(); });
    if (failures.length) failure = new AggregateError([failure, ...failures].filter(Boolean), [failure, ...failures].filter(Boolean).map(error => error.message).join('\n'));
  }
  if (failure) throw failure;
  checks.push('Private Inspector fixture restores URL, viewport and both storage areas after native pagehide persistence; no system clipboard, live API or document command injection is used');
}

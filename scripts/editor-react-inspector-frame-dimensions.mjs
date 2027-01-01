import assert from 'node:assert/strict';
import { createInspectorFrameFixture } from './editor-react-inspector-frame-capture.mjs';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';
import { FRAME_LAYOUT_OPTIONS, FRAME_PRESET_GROUPS } from '../apps/viewer_app/viewer-app/inspector-options-data.js';

const NAME = 'Inspector Frame dimensions migration fixture', MARKER = 'editor-inspector-frame-dimensions-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
export function createInspectorFrameDimensionsFixture() {
  const fixture = createInspectorFrameFixture();
  fixture.sourceFile = NAME; fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  for (const node of fixture.nodes) {
    node.index = node.sort_index; node.parentPosition = `idx:${String(node.sort_index).padStart(8, '0')}`;
  }
  const local = { id: 'dimensions-local-frame', pageId: 'page-1', parentId: null, kind: 'frame', type: 'FRAME', label: 'Local Frame',
    x: 60, y: 380, width: 160, height: 90, rotation: 0, visible: true, locked: false, opacity: 1,
    fills: [{ type: 'SOLID', color: '#85C899', opacity: 1, visible: true }],
    privateDimensionsMetadata: { retained: ['paint', 'geometry', 'history', 'reload'] } };
  const native = createLocalObjectRecordUtils({ state: { localObjects: [local] }, pageById: new Map(fixture.pages.map(page => [page.id, page])),
    currentPage: () => fixture.pages[0], sanitizeLocalObjectParentId: () => null, worldRectForItem: value => value,
    currentPageBackgroundColor: () => '#303745', rgbaParts: () => ({ r: 48, g: 55, b: 69, a: 1 }) });
  fixture.figmigEditorState = { version: 4, updatedAt: 1, fileName: NAME, comments: [], rulerGuides: [], documentState: null, pageState: null,
    pendingRealtimeMutations: [], pendingRealtimeNodeIds: [], localObjects: native.normalizeLocalObjectsCollection([local]) };
  return fixture;
}

/** Private loopback acceptance. Document changes use mounted controls; evaluate
 * reads public snapshots/storage/readiness and never injects record mutations. */
export async function checkInspectorFrameDimensions({ page, checks, shot, emitArtifact }) {
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:'); assert.equal(url.hostname, '127.0.0.1'); assert.equal(url.pathname, '/design/');
  assert.equal(url.searchParams.get('manifest'), '/fixture.json'); assert.equal(url.searchParams.get('audit'), '1');
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.equal(fixture.meta.file_name, NAME); assert.equal(fixture.meta.migration_fixture, MARKER);
  const native = process.env.FIGMIG_EDITOR_FRAME_DIMENSIONS_NATIVE === '1', evidence = [];
  const menu = page.locator('.design-frame-menu-popover');
  const trigger = () => page.locator('#inspector-body [data-design-menu-trigger="frame-presets"]').first();
  const choice = key => menu.locator(`[data-design-frame-choice="preset"][data-design-frame-value="${key}"]`);
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  let phase = 'bootstrap', failure;
  const settle = async () => {
    await page.waitForFunction(() => document.body.classList.contains('viewer-ready')
      && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(async () => { await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(record => record?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const records = async () => {
    const saved = await scene(), map = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
    for (const id of saved?.documentState?.removedNodeIds || []) map.delete(id);
    for (const node of saved?.documentState?.addedNodes || []) map.set(node.id, node);
    for (const delta of saved?.documentState?.updatedNodes || []) { assert.ok(map.has(delta.id)); map.set(delta.id, expandPersistedNodeRecord(delta, map.get(delta.id))); }
    for (const local of saved?.localObjects || fixture.figmigEditorState.localObjects) map.set(`layer-local:${local.id}`, structuredClone(local));
    return [...map];
  };
  const count = async () => (await scene())?.historyState?.undo?.length || 0;
  const eventually = async (read, accept, label) => {
    const end = Date.now() + 10000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < end);
    assert.fail(`${label}: ${JSON.stringify(value).slice(0, 500)}`);
  };
  const capture = async name => {
    phase = name; await settle(); const saved = await scene();
    const ready = await page.evaluate(async () => {
      const revealed = await window.FigmaViewerApp.waitForDocumentRevealReady(15000, { requireIdle: true });
      const value = await window.FigmaViewerApp.waitForInitialRenderSettled({ timeoutMs: 15000, progressiveAssets: false });
      return { revealed, ready: value.ready, rasterReady: value.rasterReady, fontReady: value.fontReady, timedOut: value.timedOut === true,
        engines: ['scene-gpu-layer', 'scene-gpu-overlay-layer'].map(id => document.getElementById(id)?.getAttribute('data-engine-runtime')) };
    });
    assert.equal(ready.revealed, true); assert.equal(ready.ready, true); assert.equal(ready.rasterReady, true);
    assert.equal(ready.fontReady, true); assert.equal(ready.timedOut, false); assert.deepEqual(ready.engines, ['wasm', 'wasm']);
    evidence.push({ name, records: await records(), pages: saved?.pageState?.pages || fixture.pages,
      history: saved?.historyState || null, runtime: await state(), ready });
    await shot(name);
  };
  const select = async id => { await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click(); await settle(); };
  const open = async () => { await trigger().click(); await menu.waitFor(); await settle();
    if (!native) assert.equal(await menu.getAttribute('data-inspector-frame-dimensions-menu'), 'true'); };
  const history = async direction => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${direction === 'redo' ? 'Shift+' : ''}z`); await settle(); };
  try {
    url.searchParams.delete('restore-local-scene'); url.hash = 'page=page-1'; await page.goto(url.href); await settle();
    await select('frame-a'); const initial = await records(), initialHistory = await count();
    await open(); await capture('dimensions-document-menu');
    assert.deepEqual(await menu.locator('[role="menuitemradio"]').evaluateAll(nodes => nodes.map(node => ({
      label: node.textContent.trim(), checked: node.getAttribute('aria-checked'), disabled: node.disabled }))),
    FRAME_LAYOUT_OPTIONS.map(option => ({ label: option.label, checked: String(option.value === 'FRAME'), disabled: option.value !== 'FRAME' })));
    assert.deepEqual(await menu.locator('[data-design-frame-choice="preset"]').evaluateAll(nodes => nodes.map(node => ({
      key: node.dataset.designFrameValue, label: node.querySelector('.design-frame-menu-label').textContent,
      dimensions: node.querySelector('.design-frame-menu-meta').textContent.replace(/\s/g, '') }))),
    FRAME_PRESET_GROUPS.flatMap(group => group.items.map(item => ({ key: item.key, label: item.label, dimensions: `${item.width}×${item.height}` }))));
    await menu.locator('[data-design-frame-choice="layout"]').click(); assert.equal(await menu.isVisible(), true);
    assert.deepEqual(await records(), initial); assert.equal(await count(), initialHistory);
    checks.push('All three native layout choices and 69 presets retain labels, dimensions and disabled/current type semantics without record writes');

    const scroller = menu.locator('[data-design-frame-menu-scroll]'); await scroller.hover(); await page.mouse.wheel(0, 3000);
    await eventually(() => scroller.evaluate(node => node.scrollTop > 0), Boolean, 'Real wheel scroll moves the preset list');
    await capture('dimensions-menu-scrolled');
    assert.equal(await menu.locator('[data-design-frame-scroll="up"]').getAttribute('data-scroll-visible'), 'true');
    await menu.locator('[data-design-frame-scroll="up"]').click(); await page.waitForTimeout(400);
    assert.deepEqual(await records(), initial); assert.equal(await count(), initialHistory);
    await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' });
    await open(); await page.locator('#inspector-body .design-section-title').first().click(); await menu.waitFor({ state: 'hidden' });
    checks.push('Real list scrolling, sticky arrow, Escape and outside dismissal preserve document records and history');

    const preset = FRAME_PRESET_GROUPS[0].items[0]; await open(); await choice(preset.key).click(); await menu.waitFor({ state: 'hidden' }); await settle();
    await eventually(records, list => new Map(list).get('frame-a').width === preset.width, 'Document preset width persists');
    const resized = await records(); assert.equal(new Map(resized).get('frame-a').height, preset.height);
    for (const id of ['frame-b', 'inspector-other-frame', 'layer-local:dimensions-local-frame']) assert.deepEqual(new Map(resized).get(id), new Map(initial).get(id));
    assert.equal(await count(), initialHistory + 1); await capture('dimensions-document-applied');
    await history('undo'); assert.deepEqual(await records(), initial); await capture('dimensions-document-undo');
    await history('redo'); assert.deepEqual(await records(), resized); await capture('dimensions-document-redo');
    assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('selection'), 'frame-a');
    await page.reload(); await settle(); assert.deepEqual(await records(), resized);assert.equal((await state()).selectedId, 'frame-a');
    await capture('dimensions-document-reloaded');
    checks.push('One preset commits native width/height with one history entry; full-record Undo/Redo and cold reload preserve unrelated branches');

    await open(); const beforeDeparture = await records(); await select('frame-b'); await menu.waitFor({ state: 'hidden' });
    assert.deepEqual(await records(), beforeDeparture); await open(); await capture('dimensions-selection-departure');
    await page.keyboard.press('Escape');
    checks.push('Selection replacement retires the former popup without crossing a preset into the new selection');
    await select('layer-local:dimensions-local-frame'); const beforeLocal = await records(), localHistory = await count();
    await open(); await capture('dimensions-local-menu'); await choice(preset.key).click(); await settle();
    if (native) {
      assert.deepEqual(await records(), beforeLocal); assert.equal(await count(), localHistory); assert.equal(await menu.isVisible(), true);
      await capture('dimensions-local-native-unavailable'); await page.keyboard.press('Escape');
      checks.push('Native defect reproduced: local Frame exposes presets but clicking one leaves complete records/history unchanged and popup open');
    } else {
      await menu.waitFor({ state: 'hidden' });
      await eventually(records, list => new Map(list).get('layer-local:dimensions-local-frame').width === preset.width, 'Local Frame preset persists');
      const localResized = await records(), record = new Map(localResized).get('layer-local:dimensions-local-frame');
      assert.equal(record.height, preset.height); assert.deepEqual(record.privateDimensionsMetadata, new Map(beforeLocal).get('layer-local:dimensions-local-frame').privateDimensionsMetadata);
      for (const [id, value] of beforeLocal) if (id !== 'layer-local:dimensions-local-frame') assert.deepEqual(new Map(localResized).get(id), value);
      assert.equal(await count(), localHistory + 1); await capture('dimensions-local-applied');
      await history('undo'); assert.deepEqual(await records(), beforeLocal); await capture('dimensions-local-undo');
      await history('redo'); assert.deepEqual(await records(), localResized); await capture('dimensions-local-redo');
      await page.reload(); await settle(); assert.deepEqual(await records(), localResized); await select('layer-local:dimensions-local-frame'); await capture('dimensions-local-reloaded');
      checks.push('Local Frame repair uses native record mutation, retains opaque metadata and document branches, and supports one-step Undo/Redo/reload');
      phase = 'keyboard, repeated preset and route retirement';
      await select('frame-a');const beforeControls = await records(), beforeControlsHistory = await count();
      await trigger().focus();await trigger().press('Enter');await menu.waitFor();await trigger().press('ArrowDown');
      assert.equal(await menu.locator('[data-design-frame-choice="layout"]').evaluate(node => document.activeElement === node), true);
      await page.keyboard.press('ArrowDown');assert.equal(await choice(preset.key).evaluate(node => document.activeElement === node), true);
      await page.keyboard.press('End');assert.equal(await menu.locator('[data-design-frame-choice="preset"]').last().evaluate(node => document.activeElement === node), true);
      await page.keyboard.press('Home');await page.keyboard.press('Escape');await menu.waitFor({ state: 'hidden' });
      assert.equal(await trigger().evaluate(node => document.activeElement === node), true);
      await open();await choice(preset.key).click();await menu.waitFor({ state: 'hidden' });await settle();
      assert.deepEqual(await records(), beforeControls);assert.equal(await count(), beforeControlsHistory);
      await open();assert.equal(await choice(preset.key).getAttribute('aria-checked'), 'true');await capture('dimensions-current-preset');
      const viewport = page.viewportSize();await page.setViewportSize({ width: 960, height: 780 });await menu.waitFor({ state: 'hidden' });await settle();
      assert.equal(await trigger().isVisible(), false); // The native responsive shell hides Inspector at this width.
      await page.setViewportSize({ width: 1160, height: 780 });await settle();await open();
      const box = await menu.boundingBox();assert.ok(box.x >= 12 && box.x + box.width <= 1148 && box.y >= 12 && box.y + box.height <= 768);
      await capture('dimensions-narrow-menu');await page.keyboard.press('Escape');await page.setViewportSize(viewport);await settle();
      await open();await page.locator('[data-inspector-tab="prototype"]').click();await menu.waitFor({ state: 'hidden' });await settle();
      await page.locator('[data-inspector-tab="design"]').click();await settle();
      await open();await page.locator('#editor-sidebar-pages-root button[data-page-id="inspector-other-page"]').click();await menu.waitFor({ state: 'hidden' });await settle();
      assert.equal((await state()).pageId, 'inspector-other-page');await select('inspector-other-frame');await open();await capture('dimensions-other-page-menu');
      await page.keyboard.press('Escape');assert.deepEqual(await records(), beforeControls);assert.equal(await count(), beforeControlsHistory);
      checks.push('Keyboard navigation/Escape focus, repeated-preset no-op, checked choice, narrow placement and tab/Page retirement preserve complete records/history');
    }
  } catch (error) { failure = { phase, message: String(error?.stack || error).slice(0, 4500) }; await shot('dimensions-failure').catch(() => {}); throw error; }
  finally { await emitArtifact('frame-dimensions-evidence.json', JSON.stringify({ native, evidence, failure: failure || null }, null, 2) + '\n'); }
}

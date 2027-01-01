import assert from 'node:assert/strict';
import { createInspectorFrameFixture } from './editor-react-inspector-frame-capture.mjs';
import { FRAME_PRESET_GROUPS } from '../apps/viewer_app/viewer-app/inspector-options-data.js';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';

const NAME = 'Inspector Frame presets migration fixture', MARKER = 'editor-frame-presets-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
export function createInspectorFramePresetsFixture() {
  const fixture = createInspectorFrameFixture();
  fixture.sourceFile = NAME; fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  fixture.figmigEditorState = { ...(fixture.figmigEditorState || {}), fileName: NAME };
  // Include the decoder's native order metadata, so first structural use is
  // compared against a complete baseline rather than an intentionally sparse fixture.
  for (const node of fixture.nodes) { node.index = node.sort_index;
    node.parentPosition = `idx:${String(node.sort_index).padStart(8, '0')}`; }
  return fixture;
}

/** Real mounted controls on a private origin. Complete saved records are read
 * for evidence only; no document or UI mutations are injected by the fixture. */
export async function checkInspectorFramePresets({ page, checks, shot, emitArtifact }) {
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:'); assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/design/'); assert.equal(url.searchParams.get('manifest'), '/fixture.json');
  assert.equal(url.searchParams.get('audit'), '1');
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.equal(fixture.meta.file_name, NAME); assert.equal(fixture.meta.migration_fixture, MARKER);
  const react = process.env.FIGMIG_EDITOR_FRAME_PRESETS_NATIVE !== '1', evidence = [], generatedFrames = [];
  const pointer = process.env.FIGMIG_EDITOR_FRAME_PRESETS_ACTIVATION === 'pointer';
  const panel = page.locator('#inspector-body .frame-preset-browser');
  let phase = 'bootstrap', failure;
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const focusCanvas = () => page.locator('.viewer-canvas-focus-target[role="application"]').focus();
  const settle = async () => {
    await page.waitForFunction(() => document.body.classList.contains('viewer-ready')
      && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(async () => { await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const scene = () => page.evaluate(name => Object.keys(localStorage)
    .filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(record => record?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const records = async () => {
    const saved = await scene(), map = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
    for (const id of saved?.documentState?.removedNodeIds || []) map.delete(id);
    for (const node of saved?.documentState?.addedNodes || []) map.set(node.id, node);
    for (const delta of saved?.documentState?.updatedNodes || []) {
      assert.ok(map.has(delta.id)); map.set(delta.id, expandPersistedNodeRecord(delta, map.get(delta.id)));
    }
    return [...map];
  };
  const capture = async name => {
    phase = name; await settle(); const saved = await scene();
    const ready = await page.evaluate(async () => {
      const revealed = await window.FigmaViewerApp.waitForDocumentRevealReady(15000, { requireIdle: true });
      const result = await window.FigmaViewerApp.waitForInitialRenderSettled({ timeoutMs: 15000, progressiveAssets: false });
      return { revealed, ready: result.ready, rasterReady: result.rasterReady, fontReady: result.fontReady,
        timedOut: result.timedOut === true,
        engines: ['scene-gpu-layer', 'scene-gpu-overlay-layer'].map(id => document.getElementById(id)?.getAttribute('data-engine-runtime')) };
    });
    assert.equal(ready.revealed, true); assert.equal(ready.ready, true);
    assert.equal(ready.timedOut, false); assert.equal(ready.rasterReady, true); assert.equal(ready.fontReady, true);
    assert.deepEqual(ready.engines, ['wasm', 'wasm']);
    evidence.push({ name, records: await records(), pages: saved?.pageState?.pages || fixture.pages,
      history: saved?.historyState || null, runtime: await state(), ready }); await shot(name);
  };
  const enter = async () => { await focusCanvas(); await page.keyboard.press('f'); await panel.waitFor({ state: 'visible' }); await settle(); };
  const group = id => panel.locator(`[data-frame-preset-toggle="${id}"]`);
  const expand = async id => { if (await group(id).getAttribute('aria-expanded') !== 'true') await group(id).click(); await settle(); };
  const history = async direction => { await focusCanvas(); await page.keyboard.press(`${modifier}+${direction === 'redo' ? 'Shift+' : ''}z`); await settle(); };
  try {
    url.searchParams.delete('restore-local-scene'); url.hash = 'page=page-1'; await page.goto(url.href); await settle();
    await enter(); await capture('frame-presets-phone');
    assert.equal(await group('phone').getAttribute('aria-expanded'), 'true');
    if (react) assert.equal(await panel.getAttribute('data-inspector-frame-presets-root'), 'true');
    const initial = await records();
    for (const entry of FRAME_PRESET_GROUPS) {
      await expand(entry.id);
      assert.equal(await panel.locator('[data-frame-preset-toggle][aria-expanded="true"]').count(), 1);
      for (const item of entry.items) {
        const row = panel.locator(`[data-frame-preset-create="${item.key}"]`);
        assert.equal(await row.locator('.frame-preset-row-name').innerText(), item.label);
        assert.equal((await row.locator('.frame-preset-row-size').innerText()).replace(/\s/g, ''), `${item.width}×${item.height}`);
      }
      assert.equal(await panel.locator('[data-frame-preset-create]').count(), entry.items.length);
      assert.deepEqual(await records(), initial);
      await capture(`frame-presets-group-${entry.id}`);
      checks.push(`Frame ${entry.id} catalog exposes all ${entry.items.length} exact labels/dimensions without document writes`);
    }
    await expand('desktop'); const beforeCompanion = await records();
    await panel.locator('[data-frame-preset-banner-cta="desktop"]').click();
    assert.deepEqual(await records(), beforeCompanion);
    await panel.locator('[data-frame-preset-banner-dismiss="desktop"]').click();
    await expand('presentation'); assert.equal(await panel.locator('.frame-preset-banner').count(), 0);
    await capture('frame-presets-banners-dismissed'); checks.push('Companion feedback keeps records intact and dismissal applies to the complete panel session');
    await group('presentation').focus(); await page.keyboard.press('Enter'); await settle();
    assert.equal(await panel.locator('[data-frame-preset-create]').count(), 0);
    assert.deepEqual(await records(), initial); await capture('frame-presets-collapsed');
    await expand('phone');
    const item = FRAME_PRESET_GROUPS[0].items[0], row = panel.locator(`[data-frame-preset-create="${item.key}"]`);
    await row.focus();
    if (pointer) await row.click(); else await page.keyboard.press('Enter');
    await settle(); await panel.waitFor({ state: 'hidden' }); await capture('frame-presets-activation');
    const inserted = await records(), added = inserted.filter(([id]) => !initial.some(([old]) => old === id));
    assert.equal(added.length, 1); const [id, node] = added[0];
    assert.equal(node.type, 'FRAME'); assert.equal(node.width, item.width); assert.equal(node.height, item.height);
    const after = await state(); assert.equal(after.selectedId, id); assert.equal(after.activeTool, 'move');
    for (const [key, record] of initial) assert.deepEqual(new Map(inserted).get(key), record);
    generatedFrames.push({ id, name: node.name, key: item.key, pageId: node.pageId });
    await capture('frame-presets-created');
    await history('undo'); assert.deepEqual(await records(), initial); await capture('frame-presets-undo');
    await history('redo'); assert.deepEqual(await records(), inserted); await capture('frame-presets-redo');
    checks.push(`${pointer ? 'Pointer' : 'Keyboard'} preset activation creates one exact native Frame, selects Move, preserves every earlier record and supports complete-record Undo/Redo`);
    await page.reload(); await settle(); assert.deepEqual(await records(), inserted);
    await capture('frame-presets-reloaded'); checks.push('Cold reload restores the exact created Frame and all previous document records');
    await enter(); assert.equal(await group('phone').getAttribute('aria-expanded'), 'true');
    await expand('desktop');
    assert.equal(await panel.locator('.frame-preset-banner').count(), 1, 'A cold boot starts a new dismissal session');
    await page.locator('#page-tabs [data-page-id="inspector-other-page"]').click(); await settle();
    await panel.waitFor({ state: 'visible' }); assert.equal((await state()).pageId, 'inspector-other-page');
    await expand('watch'); await panel.locator(`[data-frame-preset-create="${FRAME_PRESET_GROUPS.find(group => group.id === 'watch').items[0].key}"]`).click();
    await settle(); await panel.waitFor({ state: 'hidden' });
    const second = (await records()).filter(([key]) => !inserted.some(([id]) => id === key));
    assert.equal(second.length, 1); assert.equal(second[0][1].pageId, 'inspector-other-page');
    generatedFrames.push({ id: second[0][0], name: second[0][1].name,
      key: FRAME_PRESET_GROUPS.find(group => group.id === 'watch').items[0].key, pageId: second[0][1].pageId });
    await capture('frame-presets-second-page'); checks.push('Page handoff routes the actual preset creation to the current native Page');
  } catch (error) {
    failure = { phase, message: String(error?.message || error), runtime: await state(), saved: await scene() };
    throw error;
  } finally { await emitArtifact('frame-presets.json', JSON.stringify({ fixture: MARKER, react, pointer, failure: failure || null, generatedFrames, evidence }, null, 2)); }
}

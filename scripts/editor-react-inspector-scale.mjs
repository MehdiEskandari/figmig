import assert from 'node:assert/strict';
import { createInspectorFrameFixture } from './editor-react-inspector-frame-capture.mjs';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';

const NAME = 'Inspector Scale migration fixture', MARKER = 'editor-inspector-scale-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
export function createInspectorScaleFixture() {
  const fixture = createInspectorFrameFixture();
  fixture.sourceFile = NAME; fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  for (const node of fixture.nodes) {
    node.index = node.sort_index; node.parentPosition = `idx:${String(node.sort_index).padStart(8, '0')}`;
  }
  const local = { id: 'scale-local', pageId: 'page-1', parentId: null, kind: 'rectangle', type: 'RECTANGLE', label: 'Local Scale',
    x: 60, y: 380, width: 160, height: 90, rotation: 0, visible: true, locked: false, opacity: 1,
    fills: [{ type: 'SOLID', color: '#85C899', opacity: 1, visible: true }],
    strokes: [{ type: 'SOLID', color: '#DD7744', opacity: 1, visible: true }], strokeWeight: 4, strokeAlign: 'INSIDE', cornerRadius: 12,
    privateScaleMetadata: { retained: ['paint', 'geometry', 'history', 'reload'] } };
  const native = createLocalObjectRecordUtils({ state: { localObjects: [local] }, pageById: new Map(fixture.pages.map(page => [page.id, page])),
    currentPage: () => fixture.pages[0], sanitizeLocalObjectParentId: () => null, worldRectForItem: value => value,
    currentPageBackgroundColor: () => '#303745', rgbaParts: () => ({ r: 48, g: 55, b: 69, a: 1 }) });
  fixture.figmigEditorState = { version: 4, updatedAt: 1, fileName: NAME, comments: [], rulerGuides: [], documentState: null, pageState: null,
    pendingRealtimeMutations: [], pendingRealtimeNodeIds: [], localObjects: native.normalizeLocalObjectsCollection([local]) };
  return fixture;
}

/** Mounted controls and native history on a private origin. evaluate reads only
 * public state/storage/readiness; every document change uses actual user input. */
export async function checkInspectorScale({ page, checks, shot, emitArtifact }) {
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:'); assert.equal(url.hostname, '127.0.0.1'); assert.equal(url.pathname, '/design/');
  assert.equal(url.searchParams.get('manifest'), '/fixture.json'); assert.equal(url.searchParams.get('audit'), '1');
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.equal(fixture.meta.file_name, NAME); assert.equal(fixture.meta.migration_fixture, MARKER);
  const react = process.env.FIGMIG_EDITOR_SCALE_NATIVE !== '1', evidence = [];
  const panel = page.locator('#inspector-body [data-design-scale-panel="true"]');
  const field = name => panel.locator(`[data-scale-tool-input="${name}"]`);
  const menu = page.locator('.design-scale-factor-options');
  const trigger = () => panel.locator('[data-design-menu-trigger="scale-tool-factor"]');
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
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(record => record?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const records = async () => {
    const saved = await scene(), map = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
    for (const id of saved?.documentState?.removedNodeIds || []) map.delete(id);
    for (const node of saved?.documentState?.addedNodes || []) map.set(node.id, node);
    for (const delta of saved?.documentState?.updatedNodes || []) { assert.ok(map.has(delta.id)); map.set(delta.id, expandPersistedNodeRecord(delta, map.get(delta.id))); }
    for (const local of saved?.localObjects || fixture.figmigEditorState.localObjects) map.set(`layer-local:${local.id}`, structuredClone(local));
    return [...map];
  };
  const eventually = async (read, accept, label) => {
    const end = Date.now() + 10000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < end);
    assert.fail(`${label}: ${JSON.stringify(value).slice(0, 500)}`);
  };
  const count = async () => (await scene())?.historyState?.undo?.length || 0;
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
      history: saved?.historyState || null, runtime: await state(), ready,
      fields: await panel.count() && await panel.isVisible() ? await panel.locator('[data-scale-tool-input]').evaluateAll(inputs => inputs.map(input => ({ field: input.dataset.scaleToolInput, value: input.value }))) : [] });
    await shot(name);
  };
  const select = async (id, modifiers = []) => {
    await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click({ modifiers }); await settle();
  };
  const enter = async () => { await focusCanvas(); await page.keyboard.press('k'); await panel.waitFor({ state: 'visible' }); await settle();
    assert.equal((await state()).activeMoveTool, 'scale');
    if (react) assert.equal(await panel.getAttribute('data-inspector-scale-root'), 'true'); };
  const history = async direction => { await focusCanvas(); await page.keyboard.press(`${modifier}+${direction === 'redo' ? 'Shift+' : ''}z`); await settle(); };
  const edit = async (name, value) => { await field(name).fill(String(value)); await field(name).press('Enter'); await settle(); };
  try {
    url.searchParams.delete('restore-local-scene'); url.hash = 'page=page-1'; await page.goto(url.href); await settle();
    if (process.env.FIGMIG_EDITOR_SCALE_TRACE === '1') await page.evaluate(() => {
      const entries = []; window.__privateScaleEvents = entries;
      const describe = value => value instanceof Element ? `${value.tagName}#${value.id}.${value.className}`.slice(0, 160) : String(value);
      const add = entry => { entries.push({ time: performance.now(), ...entry }); if (entries.length > 200) entries.shift(); };
      for (const type of ['scroll', 'resize', 'keydown', 'keyup', 'focusin', 'focusout']) window.addEventListener(type, event => {
        add({ type, key: event.key, target: describe(event.target), focus: describe(document.activeElement), menu: !!document.querySelector('.design-scale-factor-options') });
      }, true);
      new MutationObserver(changes => {
        for (const change of changes) for (const node of [...change.addedNodes, ...change.removedNodes]) {
          if (node instanceof Element && (node.matches('.design-scale-factor-options') || node.querySelector('.design-scale-factor-options')))
            add({ type: change.addedNodes.length ? 'menu-added' : 'menu-removed', node: describe(node), focus: describe(document.activeElement) });
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await select('frame-a'); await enter(); await capture('scale-document');
    const initial = await records(), initialHistory = await count();
    assert.equal(await field('width').inputValue(), '300'); assert.equal(await field('height').inputValue(), '260');
    assert.equal(await field('factor').inputValue(), '1x'); assert.equal(await panel.locator('[data-scale-tool-anchor]').count(), 9);
    for (let i = 0; i < 9; i++) {
      await panel.locator(`[data-scale-tool-anchor="${i}"]`).check();
      assert.equal(await panel.locator(`[data-scale-tool-anchor="${i}"]`).isChecked(), true);
      assert.deepEqual(await records(), initial); assert.equal(await count(), initialHistory);
    }
    await panel.locator('[data-scale-tool-anchor="4"]').check();
    await panel.locator('.design-scale-anchor').nth(0).hover(); await page.locator('.design-scale-anchor-tooltip-portal').waitFor();
    await capture('scale-anchor-tooltip'); await page.mouse.move(400, 500);
    await page.locator('.design-scale-anchor-tooltip-portal').waitFor({ state: 'hidden' });
    checks.push('All nine native anchors and their hover tooltip preserve complete document records and history');

    phase = 'factor menu keyboard'; await field('factor').focus(); await field('factor').press('Meta+ArrowDown'); await menu.waitFor();
    assert.deepEqual(await menu.locator('[data-scale-tool-factor-option]').evaluateAll(nodes => nodes.map(node => Number(node.dataset.scaleToolFactorOption))), [.25, .5, .75, 1, 2, 3, 4, 5, 10]);
    await capture('scale-factor-menu'); await page.keyboard.press('ArrowDown');
    assert.equal(await menu.locator('[data-scale-tool-factor-option="2"]').evaluate(node => node === document.activeElement), true);
    await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' });
    assert.equal(await trigger().evaluate(node => node === document.activeElement), true);
    assert.deepEqual(await records(), initial); assert.equal(await count(), initialHistory);
    await trigger().click(); await menu.waitFor(); await panel.locator('.design-scale-title-row h2').click(); await menu.waitFor({ state: 'hidden' });
    checks.push('Factor options preserve the native catalog, Command+Down, arrow focus, Escape return and outside dismissal without writes');

    phase = 'native document scaling'; await edit('width', 600);
    await eventually(records, list => new Map(list).get('frame-a').width === 600, 'Scaled root persists');
    await eventually(count, value => value === initialHistory + 1, 'One Scale command creates one native history entry');
    const doubled = await records(), branch = new Map(doubled);
    assert.equal(branch.get('frame-a').height, 520); assert.equal(branch.get('inspector-rectangle').width, 270);
    assert.equal(branch.get('inspector-rectangle').height, 180); assert.equal(branch.get('inspector-rectangle').strokeWeight, 6);
    assert.equal(branch.get('inspector-rectangle').cornerRadius, 16);
    for (const id of ['frame-b', 'inspector-other-frame', 'layer-local:scale-local']) assert.deepEqual(branch.get(id), new Map(initial).get(id));
    await capture('scale-width-doubled'); await field('width').blur(); await settle();
    assert.equal(await count(), initialHistory + 1); assert.deepEqual(await records(), doubled);
    await edit('width', 600); assert.equal(await count(), initialHistory + 1); assert.deepEqual(await records(), doubled);
    await history('undo'); assert.deepEqual(await records(), initial); await capture('scale-document-undo');
    await history('redo'); assert.deepEqual(await records(), doubled); await capture('scale-document-redo');
    checks.push('Width scales the complete native branch, stroke and corners, preserves unrelated records, commits once and supports full-record Undo/Redo');
    await page.reload(); await settle(); assert.deepEqual(await records(), doubled); await select('frame-a'); await enter(); await capture('scale-document-reloaded');
    phase = 'native height scaling'; await edit('height', 260);
    await eventually(records, list => new Map(list).get('frame-a').height === 260, 'Height uses the native baseline');
    await capture('scale-height-halved'); await trigger().click(); await menu.waitFor();
    await menu.locator('[data-scale-tool-factor-option="2"]').click(); await settle();
    await eventually(records, list => new Map(list).get('frame-a').width === 1200, 'Factor selection uses the current native session baseline');
    await capture('scale-factor-doubled');
    checks.push('Cold reload preserves full records; Height and factor menu use the current native baseline rather than React document copies');
    await panel.locator('[data-scale-tool-close]').click(); await panel.waitFor({ state: 'hidden' }); assert.equal((await state()).activeMoveTool, 'move');

    phase = 'native local scale'; await select('layer-local:scale-local'); await enter(); const beforeLocal = await records(), beforeLocalHistory = await count();
    await capture('scale-local'); await edit('factor', '2x');
    await eventually(records, list => new Map(list).get('layer-local:scale-local').width === 320, 'Local Scale persists');
    const localDoubled = await records(), local = new Map(localDoubled).get('layer-local:scale-local');
    assert.equal(local.height, 180); assert.equal(local.strokeWeight, 8); assert.equal(local.cornerRadius, 24);
    assert.deepEqual(local.privateScaleMetadata, new Map(beforeLocal).get('layer-local:scale-local').privateScaleMetadata);
    for (const [id, record] of beforeLocal) if (id !== 'layer-local:scale-local') assert.deepEqual(new Map(localDoubled).get(id), record);
    assert.equal(await count(), beforeLocalHistory + 1); await capture('scale-local-doubled');
    await history('undo'); assert.deepEqual(await records(), beforeLocal); await capture('scale-local-undo');
    await history('redo'); assert.deepEqual(await records(), localDoubled); await capture('scale-local-redo');
    await page.reload(); await settle(); assert.deepEqual(await records(), localDoubled); await select('layer-local:scale-local'); await enter(); await capture('scale-local-reloaded');
    checks.push('Local Scale retains opaque metadata and unrelated document branches through actual native Undo/Redo and reload');

    phase = 'selection and draft departure'; await field('width').fill('999'); const beforeDeparture = await records();
    await select('frame-b'); await settle(); await panel.waitFor({ state: 'visible' });
    assert.equal((await state()).selectedId, 'frame-b'); assert.equal(await field('width').inputValue(), '240');
    // Pointer blur may commit to the old target before the selection transition;
    // its value must never cross into the newly selected branch.
    assert.deepEqual(new Map(await records()).get('frame-b'), new Map(beforeDeparture).get('frame-b'));
    await capture('scale-selection-departure');
    await panel.locator('[data-scale-tool-close]').click(); await select('frame-a'); await select('frame-b', [modifier]); await enter();
    await capture('scale-multiselection'); await edit('factor', '.5x'); await settle();
    assert.equal((await state()).activeMoveTool, 'move'); await panel.waitFor({ state: 'hidden' }); await capture('scale-multiselection-applied');
    checks.push('Multi-root factor commits through the native union baseline and returns to Move');
    if (react) {
      await select('frame-b'); await enter();
      phase = 'complete numeric grammar'; const beforeInvalid = await records(), beforeInvalidHistory = await count();
      for (const draft of ['12junk', '1e', '2+', '2 / 0']) {
        await edit('width', draft); assert.equal(await field('width').getAttribute('aria-invalid'), 'true');
        assert.deepEqual(await records(), beforeInvalid); assert.equal(await count(), beforeInvalidHistory);
        await field('width').press('Escape'); assert.equal(await field('width').inputValue(), '120');
      }
      await field('width').fill('40 + 20px'); await field('width').press('Enter'); await settle();
      await eventually(records, list => new Map(list).get('frame-b').width === 60, 'Complete dimension expression reaches native Scale');
      assert.equal(await field('width').inputValue(), '40 + 20px'); await field('width').blur(); assert.equal(await field('width').inputValue(), '60');
      await capture('scale-complete-expression'); checks.push('React accepts complete dimension expressions, retains the focused draft and rejects malformed/partial/nonfinite input without writes');
    }
  } catch (error) {
    failure = { phase, message: String(error?.message || error), runtime: await state(), saved: await scene(),
      events: await page.evaluate(() => window.__privateScaleEvents || []) };
    throw error;
  } finally { await emitArtifact('scale.json', JSON.stringify({ fixture: MARKER, react, failure: failure || null, evidence }, null, 2)); }
}

import assert from 'node:assert/strict';
import { createInspectorFrameFixture } from './editor-react-inspector-frame-capture.mjs';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';

const NAME = 'Inspector Page React fixture', MARKER = 'editor-inspector-page-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
export function createInspectorPageFixture() {
  const fixture = createInspectorFrameFixture();
  fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  fixture.figmigEditorState = { ...(fixture.figmigEditorState || {}), fileName: NAME };
  fixture.pages[0].backgroundColor = 'rgba(225,230,235,0.8)';fixture.pages[0].backgroundVisible = true;
  fixture.pages[0].variableModeBySet = [];
  fixture.pages[1].backgroundColor = 'rgba(210,215,220,1)';fixture.pages[1].backgroundVisible = false;
  fixture.pages[1].variableModeBySet = [{ setId: 'page-colors', modeId: 'dark' }];
  fixture.variableCollections = [{ id: 'page-colors', name: 'Page Colors', isPublishable: true, defaultModeId: 'light',
    modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] },
  { id: 'page-sizing', name: 'Component size', isPublishable: true, defaultModeId: 'small',
    modes: [{ id: 'small', name: 'Small' }, { id: 'large', name: 'Large' }] }];
  fixture.variables = [{ id: 'page-color-value', collectionId: 'page-colors', name: 'Page Color', resolvedType: 'COLOR',
    values: [{ modeId: 'light', value: { colorValue: { r: 1, g: 0, b: 0, a: 1 } } },
      { modeId: 'dark', value: { colorValue: { r: 0, g: .6, b: .4, a: 1 } } }] },
  { id: 'page-color-alias', collectionId: 'page-colors', name: 'Page Alias', resolvedType: 'COLOR',
    values: ['light', 'dark'].map(modeId => ({ modeId, value: { type: 'ALIAS', resolvedType: 'COLOR', aliasId: 'page-color-value' } })) },
  { id: 'page-size-value', collectionId: 'page-sizing', name: 'Page Size', resolvedType: 'FLOAT',
    values: [{ modeId: 'small', value: { numberValue: 2 } }, { modeId: 'large', value: { numberValue: 8 } }] }];
  fixture.nodes.find(node => node.id === 'inspector-rectangle').fills[0].colorVariableId = 'page-color-alias';
  if (process.env.FIGMIG_EDITOR_PAGE_CATALOG_ACCEPTANCE === '1') {
    const resource = (id, styleType, name, properties = {}) => ({ id, key: id, version: 'local:1',
      type: styleType === 'TEXT' ? 'TEXT' : 'ROUNDED_RECTANGLE', styleType, name, parentId: null, pageId: null,
      visible: true, locked: false, opacity: 1, fills: [], strokes: [], effects: [], ...properties });
    fixture.nodes.push(
      resource('page-style-text-a', 'TEXT', 'Type/Body', { fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400, fontSize: 14, lineHeight: 20, lineHeightUnit: 'PIXELS', letterSpacing: 0 }),
      resource('page-style-text-b', 'TEXT', 'Type/Body', { fontFamily: 'Arial', fontStyle: 'Bold', fontWeight: 700, fontSize: 16, lineHeightUnit: 'AUTO', letterSpacing: 0 }),
      resource('page-style-color', 'FILL', 'Brand/Primary', { fills: [{ type: 'SOLID', color: '#226688', opacity: .8, visible: true }] }),
      resource('page-style-effect', 'EFFECT', 'Card Shadow/Base', { effects: [{ type: 'DROP_SHADOW', visible: true, radius: 4, offset: { x: 0, y: 2 }, color: '#000000', opacity: .2 }] }),
      resource('page-style-grid', 'GRID', 'Layout/Grid', { layoutGrids: [{ type: 'GRID', visible: true, sectionSize: 8, color: '#FF0000', opacity: .1 }] }),
    );
  }
  return fixture;
}

/** Dedicated loopback fixture. Every write uses the actual mounted controls,
 * native history and reload. Reading persisted records never supplies mutations. */
export async function checkInspectorPage({ page, checks, shot, emitArtifact }) {
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.deepEqual(url.searchParams.getAll('manifest'), ['/fixture.json']);
  assert.equal(url.searchParams.get('audit'), '1');
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', 'restore-local-scene'].includes(key));
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.equal(fixture.meta.file_name, NAME);assert.equal(fixture.meta.migration_fixture, MARKER);
  const react = process.env.FIGMIG_EDITOR_PAGE_NATIVE !== '1', evidence = [], warnings = [];
  const nativeCaptureOnly = process.env.FIGMIG_EDITOR_PAGE_NATIVE_CAPTURE_ONLY === '1';
  if (nativeCaptureOnly) assert.equal(react, false, 'Native capture-only requires the explicit native reference');
  const onConsole = message => { if (message.type() === 'warning' && /Page interaction failed|Page paint operation failed|Paint (?:interaction|editor operation)/.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);let phase = 'bootstrap', failure;
  const settle = async () => {
    await page.waitForFunction(() => document.body.classList.contains('viewer-ready')
      && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const panel = page.locator('#inspector-body [data-design-page-section="page"]');
  const trigger = () => panel.getByRole('button', { name: 'Apply variable mode', exact: true });
  const main = () => page.locator('.design-page-variable-mode-menu');
  const modes = () => page.locator('.design-page-variable-mode-select-menu');
  const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const records = async () => (await scene())?.pageState?.pages || null;
  const documents = async () => {
    const saved = await scene(), result = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
    assert.equal(saved?.documentState?.addedNodes?.length || 0, 0);assert.equal(saved?.documentState?.removedNodeIds?.length || 0, 0);
    for (const delta of saved?.documentState?.updatedNodes || []) {
      assert.ok(result.has(delta.id), 'The Page fixture cannot modify a foreign document record');
      result.set(delta.id, expandPersistedNodeRecord(delta, result.get(delta.id)));
    }
    return result;
  };
  const capture = async name => {
    phase = name;await settle();const saved = await scene();
    evidence.push({ name, records: await records(), documentState: saved?.documentState || null, history: saved?.historyState || null });await shot(name);
  };
  const history = async direction => {
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${direction === 'redo' ? 'Shift+' : ''}z`);await settle();
  };
  const switchPage = async id => { await page.locator(`#page-tabs [data-page-id="${id}"]`).click();await settle();await panel.waitFor({ state: 'visible' }); };
  const open = async () => { await trigger().click();await main().waitFor({ state: 'visible' }); };
  const collection = async id => { await main().locator(`[data-design-page-variable-collection="${id}"]`).click();await modes().waitFor({ state: 'visible' }); };
  const row = id => panel.locator(`[data-design-variable-set-id="${id}"]`);
  const pixels = async (name, rgb) => {
    const png = await page.screenshot({ animations: 'disabled' });
    const node = fixture.nodes.find(node => node.id === 'inspector-rectangle');
    const sample = await page.evaluate(async ({ encoded, x, y }) => {
      const decoded = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(decoded.width, decoded.height), ctx = canvas.getContext('2d');ctx.drawImage(decoded, 0, 0);decoded.close();
      const point = window.FigmaViewerRuntime.clientPointFromWorld(x, y), px = Math.floor(point.clientX ?? point.x), py = Math.floor(point.clientY ?? point.y);
      return { x: px, y: py, rgba: [...ctx.getImageData(px, py, 1, 1).data] };
    }, { encoded: png.toString('base64'), x: node.x + node.width / 2, y: node.y + node.height / 2 });
    await emitArtifact(`${name}-pixels.json`, JSON.stringify(sample, null, 2) + '\n');assert.deepEqual(sample.rgba, [...rgb, 255]);
  };
  try {
    url.searchParams.delete('restore-local-scene');url.hash = 'page=page-1';await page.goto(url.href);
    await settle();await panel.waitFor({ state: 'visible' });
    if (react) assert.equal(await panel.getAttribute('data-inspector-page'), 'react');
    assert.equal(await panel.count(), 1);assert.equal(await panel.locator('.design-fill-value-hex').innerText(), 'E1E6EB');
    assert.equal(await panel.locator('.design-fill-value-opacity').innerText(), '80');await capture('page-initial');
    checks.push('One Page owner presents the actual authored background and opacity');
    phase = 'visibility';await panel.getByRole('button', { name: 'Hide page background' }).click();await settle();
    assert.equal((await records()).find(record => record.id === 'page-1').backgroundVisible, false);await capture('page-hidden');
    await history('undo');assert.equal((await records()).find(record => record.id === 'page-1').backgroundVisible, true);
    await history('redo');assert.equal((await records()).find(record => record.id === 'page-1').backgroundVisible, false);
    await panel.getByRole('button', { name: 'Show page background' }).click();await settle();
    checks.push('Background visibility is canonical and native Undo/Redo restores its complete Page state');
    phase = 'keyboard';await open();
    assert.equal(await main().locator('[data-design-page-variable-collection]').first().getAttribute('data-design-page-variable-collection'), 'page-sizing');
    await capture('page-mode-catalog');await page.keyboard.press('End');await page.keyboard.press('ArrowRight');
    await modes().waitFor({ state: 'visible' });assert.equal(await modes().getAttribute('aria-label'), 'Page Colors modes');
    await capture('page-mode-submenu');await page.keyboard.press('Escape');await modes().waitFor({ state: 'hidden' });await settle();
    assert.equal(await main().locator('[data-design-page-variable-collection="page-colors"]').evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('Escape');await main().waitFor({ state: 'hidden' });await settle();
    assert.equal(await trigger().evaluate(element => element === document.activeElement), true);
    checks.push('Mode catalog priority, Arrow/Home/End traversal, nested Escape and trigger focus use real mounted controls');
    if (nativeCaptureOnly) { assert.deepEqual(warnings, []);return; }
    phase = 'mode';await open();await collection('page-colors');await modes().getByRole('menuitemcheckbox', { name: 'Dark', exact: true }).click();await settle();
    assert.equal(await row('page-colors').innerText(), 'Dark');
    const dark = await records();assert.deepEqual(dark.find(record => record.id === 'page-1').variableModeBySet, [{ setId: 'page-colors', modeId: 'dark' }]);
    await capture('page-dark-mode');await pixels('page-dark-mode', [0, 153, 102]);
    await history('undo');assert.equal(await row('page-colors').count(), 0);
    await history('redo');assert.equal(await row('page-colors').innerText(), 'Dark');
    checks.push('Page variable mode writes one native history step; Undo/Redo includes bindings');
    phase = 'row-auto';await row('page-colors').click();await modes().waitFor({ state: 'visible' });
    await capture('page-row-mode');await modes().getByRole('option', { name: 'Auto (Light)', exact: true }).click();await settle();
    assert.equal(await row('page-colors').innerText(), 'Auto (Light)');
    assert.deepEqual((await records()).find(record => record.id === 'page-1').variableModeBySet, [{ setId: 'page-colors', modeId: 'DEFAULT' }]);
    await capture('page-auto-mode');await pixels('page-auto-mode', [255, 0, 0]);
    checks.push('Row Auto remains an explicit DEFAULT binding');
    phase = 'reload';await page.reload();await settle();await panel.waitFor({ state: 'visible' });
    assert.equal(await row('page-colors').innerText(), 'Auto (Light)');await capture('page-reloaded-mode');
    checks.push('Cold reload restores the actual Page mode rather than reverting to manifest modes');
    await pixels('page-reloaded-mode', [255, 0, 0]);
    checks.push('Inherited Page aliases reach actual canvas pixels in Dark, Auto and cold-reloaded Auto modes');
    phase = 'header-inherit';await open();await collection('page-colors');
    await modes().getByRole('menuitemcheckbox', { name: 'Auto (Light)', exact: true }).click();await settle();
    assert.equal(await row('page-colors').count(), 0);
    assert.deepEqual((await records()).find(record => record.id === 'page-1').variableModeBySet, []);
    await capture('page-inherit-mode');await history('undo');assert.equal(await row('page-colors').innerText(), 'Auto (Light)');
    checks.push('Header Auto removes the Page binding and one native Undo restores the complete explicit DEFAULT record');
    phase = 'page-switch';await row('page-colors').click();await modes().waitFor({ state: 'visible' });
    await switchPage('inspector-other-page');assert.equal(await modes().count(), 0);assert.equal(await row('page-colors').innerText(), 'Dark');
    await panel.getByRole('button', { name: 'Show page background' }).click();await settle();
    assert.equal((await records()).find(record => record.id === 'inspector-other-page').backgroundVisible, true);
    await page.reload();await settle();assert.equal(await panel.getByRole('button', { name: 'Hide page background' }).count(), 1);
    await capture('page-other-visible-reloaded');await switchPage('page-1');assert.equal(await row('page-colors').innerText(), 'Auto (Light)');
    checks.push('Page switch retires portals, preserves per-Page modes and reload respects an explicit visible background');
    phase = 'remove';await panel.locator('[data-design-page-variable-remove="page-colors"]').click();await settle();
    assert.equal(await row('page-colors').count(), 0);assert.deepEqual((await records()).find(record => record.id === 'page-1').variableModeBySet, []);
    await capture('page-mode-removed');await history('undo');await capture('page-mode-remove-undo');assert.equal(await row('page-colors').innerText(), 'Auto (Light)');
    checks.push('Removing a Page binding preserves other Pages and remains undoable');
    phase = 'picker';await panel.locator('[title="Edit page background"]').click();
    const picker = page.locator(react ? '[data-paint-editor-root="true"]' : '[data-color-picker-popover="pageBackground-0"]');
    await picker.waitFor({ state: 'visible' });await capture('page-background-picker');
    const beforeBackground = (await records()).find(record => record.id === 'page-1');
    const hex = picker.locator(react ? '[data-paint-editor-field="hex"]' : '[data-color-picker-field="hex"][data-design-collection="pageBackground"]');
    await hex.fill('3366AA');await hex.press('Enter');await settle();
    assert.equal(await panel.locator('.design-fill-value-hex').innerText(), '3366AA');
    assert.equal(await panel.locator('.design-fill-value-opacity').innerText(), '80');assert.equal(await picker.isVisible(), true);
    assert.equal(await panel.locator('.design-fill-swatch').evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(51, 102, 170, 0.8)');
    const afterBackground = (await records()).find(record => record.id === 'page-1');
    assert.deepEqual(afterBackground.variableModeBySet, beforeBackground.variableModeBySet);
    assert.equal(afterBackground.backgroundVisible, beforeBackground.backgroundVisible);await capture('page-background-edited');
    await page.keyboard.press('Escape');await settle();
    await history('undo');assert.deepEqual((await records()).find(record => record.id === 'page-1'), beforeBackground);
    await history('redo');assert.deepEqual((await records()).find(record => record.id === 'page-1'), afterBackground);
    await page.reload();await settle();await panel.waitFor({ state: 'visible' });
    assert.equal(await panel.locator('.design-fill-value-hex').innerText(), '3366AA');
    assert.equal(await panel.locator('.design-fill-value-opacity').innerText(), '80');await capture('page-background-reloaded');
    checks.push('The background trigger reaches its actual picker; a real color edit, one native Undo/Redo and cold reload preserve the complete Page record');
    if (react) {
      const background = () => panel.locator('[title="Edit page background"]');
      const savedPage = async () => (await records()).find(record => record.id === 'page-1');
      const historyState = async () => (await scene()).historyState;
      phase = 'picker-input-escape';await background().click();await picker.waitFor({ state: 'visible' });
      assert.equal(await picker.count(), 1);assert.equal(await page.locator('[data-color-picker-popover="pageBackground-0"]').count(), 0);
      assert.equal(await picker.getByRole('tab', { name: 'Libraries', exact: true }).count(), 0);
      assert.equal(await picker.getByRole('combobox', { name: 'Paint type', exact: true }).count(), 0);
      const beforeField = await savedPage(), beforeFieldHistory = await historyState();
      await hex.fill('224466');await settle();const acceptedField = await savedPage();
      assert.notEqual(acceptedField.backgroundColor, beforeField.backgroundColor);
      await hex.press('Escape');await settle();assert.equal(await picker.isVisible(), true);
      assert.deepEqual(await savedPage(), acceptedField);
      assert.equal((await historyState()).undo.length, beforeFieldHistory.undo.length + 1);
      await capture('page-picker-input-escape');await page.keyboard.press('Escape');await picker.waitFor({ state: 'hidden' });await settle();
      assert.equal(await background().evaluate(element => element === document.activeElement), true);
      await history('undo');assert.deepEqual(await savedPage(), beforeField);
      checks.push('The sole shared React Page picker keeps accepted input previews on Escape, records one history step and restores its connected trigger focus');

      phase = 'picker-pointer-cancel';await background().click();await picker.waitFor({ state: 'visible' });
      const beforePointer = await savedPage(), beforePointerHistory = await historyState();
      const alpha = picker.locator('[data-paint-editor-control="alpha"]'), bounds = await alpha.boundingBox();
      const sliderX = fraction => bounds.x + 12 + (bounds.width - 24) * fraction, sliderY = bounds.y + bounds.height / 2;
      await page.mouse.move(sliderX(.2), sliderY);await page.mouse.down();await page.mouse.move(sliderX(.45), sliderY, { steps: 4 });await settle();
      assert.equal(await picker.isVisible(), true);assert.notEqual((await savedPage()).backgroundColor, beforePointer.backgroundColor);
      assert.equal((await historyState()).undo.length, beforePointerHistory.undo.length + 1);
      await capture('page-picker-held-alpha');await page.keyboard.press('Escape');await page.mouse.up();await settle();
      assert.deepEqual(await savedPage(), beforePointer);assert.deepEqual(await historyState(), beforePointerHistory);
      assert.equal(await picker.isVisible(), true);await capture('page-picker-cancelled-alpha');
      checks.push('Held Page alpha previews update canonical data without retiring the picker; Escape restores the complete background and the original Undo/Redo arrays');

      phase = 'picker-pointer-commit';await page.mouse.move(sliderX(.3), sliderY);await page.mouse.down();
      await page.mouse.move(sliderX(.55), sliderY, { steps: 4 });await page.mouse.up();await settle();
      const afterPointer = await savedPage();assert.equal(await panel.locator('.design-fill-value-opacity').innerText(), '55');
      assert.equal((await historyState()).undo.length, beforePointerHistory.undo.length + 1);await capture('page-picker-committed-alpha');
      await page.keyboard.press('Escape');await picker.waitFor({ state: 'hidden' });await history('undo');assert.deepEqual(await savedPage(), beforePointer);
      await history('redo');assert.deepEqual(await savedPage(), afterPointer);
      await page.reload();await settle();assert.deepEqual(await savedPage(), afterPointer);
      assert.equal(await panel.locator('.design-fill-value-opacity').innerText(), '55');await capture('page-picker-alpha-reloaded');
      checks.push('A complete Page alpha drag creates one background-only native Undo/Redo step and survives actual cold reload');

      phase = 'picker-model';await background().click();await picker.waitFor({ state: 'visible' });
      const format = picker.getByRole('combobox', { name: 'Color format', exact: true });
      const beforeModel = await savedPage(), beforeModelHistory = await historyState();
      await format.click();await picker.getByRole('option', { name: 'RGB', exact: true }).click();
      const red = picker.locator('[data-paint-editor-field="r"]');await red.fill('77');await red.press('Enter');await settle();
      assert.equal(await panel.locator('.design-fill-value-hex').innerText(), '4D66AA');
      assert.equal(await panel.locator('.design-fill-value-opacity').innerText(), '55');
      const afterModel = await savedPage();assert.equal((await historyState()).undo.length, beforeModelHistory.undo.length + 1);
      await red.press('Enter');await settle();assert.equal((await historyState()).undo.length, beforeModelHistory.undo.length + 1);
      await capture('page-picker-rgb-edited');
      for (const model of ['HSL', 'HSB', 'CSS', 'Hex']) {
        await format.click();await picker.getByRole('option', { name: model, exact: true }).click();await settle();
        assert.equal(await format.evaluate(element => element === document.activeElement), true);
        assert.deepEqual(await savedPage(), afterModel);assert.equal((await historyState()).undo.length, beforeModelHistory.undo.length + 1);
      }
      await capture('page-picker-models-returned');await page.keyboard.press('Escape');await picker.waitFor({ state: 'hidden' });
      await history('undo');assert.deepEqual(await savedPage(), beforeModel);await history('redo');assert.deepEqual(await savedPage(), afterModel);
      checks.push('Page RGB edits preserve alpha and repeat Enter is unchanged; HSL/HSB/CSS/Hex presentation changes allocate no extra native history');

      phase = 'picker-hue-spectrum';await background().click();await picker.waitFor({ state: 'visible' });
      const beforeHue = await savedPage(), beforeHueHistory = await historyState();
      const hue = picker.getByRole('slider', { name: 'Hue', exact: true });await hue.focus();await hue.press('Home');await settle();
      const afterHue = await savedPage();assert.notEqual(afterHue.backgroundColor, beforeHue.backgroundColor);
      assert.equal(await panel.locator('.design-fill-value-opacity').innerText(), '55');
      assert.equal((await historyState()).undo.length, beforeHueHistory.undo.length + 1);await capture('page-picker-hue-keyboard');
      await page.keyboard.press('Escape');await picker.waitFor({ state: 'hidden' });await history('undo');assert.deepEqual(await savedPage(), beforeHue);
      await history('redo');assert.deepEqual(await savedPage(), afterHue);
      await background().click();await picker.waitFor({ state: 'visible' });
      const beforeSpectrumHistory = await historyState(), spectrum = await picker.locator('[data-paint-editor-control="spectrum"]').boundingBox();
      await page.mouse.move(spectrum.x + spectrum.width * .4, spectrum.y + spectrum.height * .3);await page.mouse.down();
      await page.mouse.move(spectrum.x + spectrum.width * .7, spectrum.y + spectrum.height * .6, { steps: 4 });await page.mouse.up();await settle();
      const afterSpectrum = await savedPage();assert.notEqual(afterSpectrum.backgroundColor, afterHue.backgroundColor);
      assert.equal(await panel.locator('.design-fill-value-opacity').innerText(), '55');
      assert.equal((await historyState()).undo.length, beforeSpectrumHistory.undo.length + 1);await capture('page-picker-spectrum');
      await page.keyboard.press('Escape');await picker.waitFor({ state: 'hidden' });await history('undo');assert.deepEqual(await savedPage(), afterHue);
      await history('redo');assert.deepEqual(await savedPage(), afterSpectrum);
      checks.push('Actual Page hue keyboard and spectrum pointer controls preserve alpha and each own one complete native Undo/Redo step');

      phase = 'picker-swatch';await background().click();await picker.waitFor({ state: 'visible' });
      const beforeSwatch = await savedPage(), beforeSwatchHistory = await historyState(), otherBeforeSwatch = (await records()).find(record => record.id === 'inspector-other-page');
      const swatch = picker.locator('.design-color-picker-swatch-grid button:not([disabled])').first(), swatchHex = await swatch.getAttribute('title');
      await swatch.click();await settle();const afterSwatch = await savedPage();
      assert.equal(await panel.locator('.design-fill-value-hex').innerText(), swatchHex);
      assert.deepEqual(afterSwatch.variableModeBySet, beforeSwatch.variableModeBySet);assert.equal(afterSwatch.backgroundVisible, beforeSwatch.backgroundVisible);
      assert.deepEqual((await records()).find(record => record.id === 'inspector-other-page'), otherBeforeSwatch);
      assert.equal((await historyState()).undo.length, beforeSwatchHistory.undo.length + 1);await capture('page-picker-swatch');
      await page.keyboard.press('Escape');await picker.waitFor({ state: 'hidden' });await history('undo');assert.deepEqual(await savedPage(), beforeSwatch);
      await history('redo');assert.deepEqual(await savedPage(), afterSwatch);
      checks.push('An actual captured Page swatch creates one discrete background history step, preserves modes and the other Page, and survives native Undo/Redo');
    }
    phase = 'selection-retirement';
    const retainedRoot = react ? await page.locator('#editor-inspector-page-root').elementHandle() : null;
    await row('page-colors').click();await modes().waitFor({ state: 'visible' });
    const frame = page.locator('#sidebar-panel .layer-row[data-node-id="frame-a"]');
    if (await frame.getAttribute('aria-expanded') !== 'true') await frame.locator('[data-toggle-id]').click();
    await page.locator('#sidebar-panel .layer-row[data-node-id="inspector-rectangle"] .layer-name').click();await settle();
    assert.equal((await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot())).selectedId, 'inspector-rectangle');
    assert.equal(await panel.count(), 0);assert.equal(await modes().count(), 0);
    if (retainedRoot) assert.equal(await retainedRoot.evaluate(element => element.isConnected && document.getElementById('editor-inspector-page-root') === element), true);
    await capture('page-selected-layer');
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press('Escape');await settle();
    await panel.waitFor({ state: 'visible' });assert.equal(await panel.count(), 1);assert.equal(await row('page-colors').innerText(), 'Auto (Light)');
    if (retainedRoot) {
      assert.equal(await retainedRoot.evaluate(element => element.isConnected && document.getElementById('editor-inspector-page-root') === element), true);
      await retainedRoot.dispose();
    }
    await capture('page-returned-from-selection');
    checks.push('Layer selection retires Page portals and Escape restores one Page owner through the same retained React root');
    if (process.env.FIGMIG_EDITOR_PAGE_CATALOG_ACCEPTANCE === '1') {
      phase = 'catalog';
      const styles = page.locator('#inspector-body [data-design-page-section="styles"]');
      const styleRow = id => styles.locator(`[data-design-page-style-row="${id}"]`);
      const folder = key => styles.locator(`[data-design-page-style-toggle="${key}"]`);
      const beforeCatalog = await scene();
      const beforeStyles = await documents();
      assert.equal(await styles.locator('[data-design-page-style-create]').count(), 4);
      assert.equal(await styleRow('page-style-text-a').count(), 0);
      await capture('page-catalog-collapsed');
      await folder('text:type').click();await settle();
      assert.equal(await styleRow('page-style-text-a').getAttribute('aria-label'), 'Type/Body, style 1 of 2');
      assert.equal(await styleRow('page-style-text-b').getAttribute('aria-label'), 'Type/Body, style 2 of 2');
      assert.match(await styleRow('page-style-text-a').innerText(), /14\/20/);
      assert.match(await styleRow('page-style-text-b').innerText(), /16\/Auto/);
      await folder('color:brand').click();await folder('effect:card shadow').click();await folder('grid:layout').click();
      await capture('page-catalog-expanded');
      await styleRow('page-style-text-a').focus();await styleRow('page-style-text-a').press('Enter');await settle();
      assert.equal(await styleRow('page-style-text-a').getAttribute('aria-selected'), 'true');
      assert.equal(await styleRow('page-style-text-a').locator('[data-design-page-text-style-edit]').count(), 1);
      assert.deepEqual((await scene()).historyState, beforeCatalog.historyState);
      assert.deepEqual(await records(), beforeCatalog.pageState.pages);
      await capture('page-catalog-text-selected');
      checks.push('The actual Page style catalog preserves all four families, folders, duplicate identity, swatches and text metrics; disclosure and selection allocate no document history');
      phase = 'catalog-editor';
      await styleRow('page-style-text-a').locator('[data-design-page-text-style-edit]').click();
      const editor = page.locator('[data-design-text-style-editor][role="dialog"]');
      await editor.waitFor({ state: 'visible' });
      assert.equal(await editor.locator('[data-text-style-definition-field="name"]').inputValue(), 'Body');
      assert.equal(await editor.locator('[data-text-style-editor-field], [data-text-style-editor-action]').count(), 0);
      await capture('page-catalog-atomic-style-editor');
      const heldStyleField = await editor.locator('[data-inspector-typography-field="fontSize"]').elementHandle();
      await editor.locator('[data-inspector-typography-field="fontSize"]').fill('18');
      await editor.locator('[data-inspector-typography-field="fontSize"]').press('Enter');await settle();
      if (process.env.FIGMIG_EDITOR_PAGE_CATALOG_NATIVE !== '1') {
        assert.equal(await heldStyleField.evaluate(element => element.isConnected && document.activeElement === element), true,
          'The actual Atomic Style field retains its input and focus through the accepted mutation');
        await editor.locator('[data-inspector-typography-field="fontSize"]').press('Enter');await settle();
      }
      await heldStyleField.dispose();
      assert.match(await styleRow('page-style-text-a').innerText(), /18\/20/);
      assert.equal((await scene()).historyState.undo.length, beforeCatalog.historyState.undo.length + 1);
      const acceptedStyles = await documents();
      for (const [id, original] of beforeStyles) assert.deepEqual(acceptedStyles.get(id),
        id === 'page-style-text-a' ? { ...original, fontSize: 18 } : original, 'Style Edit must preserve every unrelated native record field');
      assert.deepEqual(await records(), beforeCatalog.pageState.pages);
      await page.keyboard.press('Escape');await editor.waitFor({ state: 'hidden' });await settle();
      await history('undo');assert.match(await styleRow('page-style-text-a').innerText(), /14\/20/);
      assert.deepEqual(await documents(), beforeStyles);
      await history('redo');assert.match(await styleRow('page-style-text-a').innerText(), /18\/20/);
      assert.deepEqual(await documents(), acceptedStyles);
      await capture('page-catalog-style-redo');
      await page.reload();await settle();await folder('text:type').click();
      assert.match(await styleRow('page-style-text-a').innerText(), /18\/20/);
      assert.deepEqual(await documents(), acceptedStyles);
      await capture('page-catalog-style-reloaded');
      checks.push('Page text style Edit opens the real native destination; an actual style mutation has one Undo/Redo step and survives cold reload, without changing Page metadata');
      phase = 'catalog-create';
      const beforeCreate = await scene();
      await styles.locator('[data-design-page-style-create="color"]').click();await settle();
      assert.deepEqual((await scene()).historyState, beforeCreate.historyState);
      assert.equal(await page.locator('[data-paint-nested-definition]').count(), 0);
      checks.push('Page style Create preserves the real no-selection command behavior and does not fabricate a resource or history step');
      phase = 'agents-callout';
      const callout = page.locator('#inspector-body .design-page-agents-callout');
      const setup = page.locator('#agent-setup-modal-root [role="dialog"]');
      await callout.locator('[data-design-page-agents-action="setup"]').click();await setup.waitFor({ state: 'visible' });
      await capture('page-agents-setup');
      await setup.locator('[data-agent-setup-action="close"]').click();await setup.waitFor({ state: 'hidden' });
      await callout.locator('[data-design-page-agents-action="dismiss"]').click();await settle();
      assert.equal(await callout.count(), 0);
      assert.deepEqual((await scene()).historyState, beforeCreate.historyState);
      await switchPage('inspector-other-page');assert.equal(await callout.count(), 0);
      await switchPage('page-1');assert.equal(await callout.count(), 0);
      await capture('page-agents-dismissed');
      assert.equal((await scene()).historyState.undo.length, beforeCreate.historyState.undo.length);
      assert.equal((await scene()).historyState.redo.length, beforeCreate.historyState.redo.length);
      checks.push('The Page Agents callout opens the existing React Setup destination and its session dismissal survives Page navigation without document history');
    }
    assert.deepEqual(warnings, []);
  } catch (error) {
    failure = { phase, message: error.stack || String(error) };
    const storage = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => {
      const record = JSON.parse(localStorage.getItem(key));return { key, fileName: record.fileName, pageState: record.pageState, historyState: record.historyState };
    })).catch(() => []);
    await emitArtifact('page-failed-storage.json', JSON.stringify(storage, null, 2) + '\n');
    await shot('page-failed').catch(() => {});throw error;
  }
  finally { page.off('console', onConsole);await emitArtifact('inspector-page.json', JSON.stringify({ fixture: MARKER, react, nativeCaptureOnly, evidence, warnings, failure: failure || null }, null, 2) + '\n'); }
}

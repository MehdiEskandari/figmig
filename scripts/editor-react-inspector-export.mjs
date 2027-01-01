import assert from 'node:assert/strict';
import { createInspectorExportOperationFixture } from './editor-react-inspector-export-operation.mjs';
import { createInspectorFillFixture, materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';

const NAME = 'Inspector Export React fixture', MARKER = 'editor-inspector-export-react-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
export function createInspectorExportFixture() {
  const fixture = createInspectorExportOperationFixture();
  fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  const stored = createInspectorFillFixture().figmigEditorState;
  const local = { ...stored.localObjects[0], id: 'export-local', parentId: 'frame-a', label: 'Local Export', x: 205, y: 70, width: 60, height: 40,
    exportSettings: structuredClone(fixture.nodes.find(node => node.id === 'inspector-rectangle').exportSettings), privateExportLocal: { kept: true } };
  fixture.figmigEditorState = { ...stored, fileName: NAME, localObjects: [local] };
  // Author native Page visibility/device defaults; persistence is a partial Page
  // overlay and deliberately leaves manifest topology to its existing owner.
  fixture.pages.forEach(page => { page.backgroundVisible = true;page.prototypeDeviceValue = 'No device'; });
  return fixture;
}

/** No provider overrides or direct state writes: actual mounted fields, native
 * history, canonical persisted records and cold reload provide the evidence. */
export async function checkInspectorExport({ page, checks, shot, emitArtifact }) {
  assert.equal(process.env.FIGMIG_EDITOR_FOCUS_CHECK, 'inspector-export');
  const url = new URL(page.url());assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.deepEqual(url.searchParams.getAll('manifest'), ['/fixture.json']);assert.equal(url.searchParams.get('audit'), '1');
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', 'restore-local-scene'].includes(key));
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.equal(fixture.meta.file_name, NAME);assert.equal(fixture.meta.migration_fixture, MARKER);
  const evidence = [], warnings = [];let phase = 'bootstrap', failure = null;
  const onConsole = message => { if (message.type() === 'warning' && /Export interaction failed/.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);
  const settle = async () => { await page.waitForFunction(() => document.body.classList.contains('viewer-ready')
    && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); };
  const section = () => page.locator('#inspector-body [data-inspector-export="react"]');
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`);
  const select = async (id, additive = false) => { await layer(id).click({ modifiers: additive ? [modifier] : [] });await settle();await section().waitFor(); };
  const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const records = async () => {
    const saved = await scene(), result = materializeInspectorFillRecords(fixture, saved);
    const pageState = saved?.pageState, removed = new Set(pageState?.removedPageIds || []);
    const savedPages = new Map((pageState?.pages || []).map(record => [record.id, record]));
    for (const id of savedPages.keys()) assert.ok(fixture.pages.some(page => page.id === id), 'Page record left private fixture');
    return { documents: [...result.documents.values()], locals: result.locals,
      pages: fixture.pages.filter(page => !removed.has(page.id)).map(page => ({ ...page, ...(savedPages.get(page.id) || {}) })) };
  };
  const document = async id => (await records()).documents.find(node => node.id === id);
  const history = async redo => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle(); };
  const capture = async name => { phase = name;await settle();const saved = await scene();
    evidence.push({ name, records: await records(), undo: saved?.historyState?.undo?.length || 0, redo: saved?.historyState?.redo?.length || 0 });await shot(name); };
  const roundTrip = async (name, invoke, verify) => {
    phase = name;const before = await records();await invoke();await settle();const after = await records();
    await emitArtifact(`${name}-dispatch.json`, JSON.stringify({ before, after, scene: await scene(),
      ui: await section().innerHTML(), state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()) }, null, 2) + '\n');
    verify(after);await capture(name);
    await history(false);assert.deepEqual(await records(), before, `${name}: complete native Undo`);
    await history(true);assert.deepEqual(await records(), after, `${name}: complete native Redo`);
  };
  const row = (index = 0) => section().locator('.design-export-row').nth(index);
  const open = async (kind, index = 0) => { await row(index).locator(`[data-design-menu-trigger="export-${kind}-${index}"]`).click();await settle(); };
  const choiceMenu = kind => page.locator(`[data-inspector-export-menus="react"] .design-export-${kind}-menu`);
  const advanced = () => page.locator('[data-inspector-export-menus="react"] .design-export-advanced-popover');
  const choose = async (kind, value) => { await choiceMenu(kind).locator(`[data-design-menu-option="${value}"]`).click();await settle(); };
  const number = (index = 0) => row(index).locator('input[role="spinbutton"]');
  const editNumber = async (value, terminal = 'Enter') => { await row().locator('.design-input').dblclick();await number().fill(value);await number().press(terminal);await settle(); };
  try {
    url.searchParams.delete('restore-local-scene');url.hash = 'page=page-1';await page.goto(url.href);await settle();
    if (!await layer('inspector-rectangle').count()) { await page.locator('#sidebar-panel [data-toggle-id="frame-a"]').click();await settle(); }
    await select('inspector-rectangle');assert.equal(await section().count(), 1);assert.equal(await row().locator('.design-input strong').innerText(), '2x');
    await capture('export-react-initial');checks.push('One retained React Export owner displays the actual authored preset');
    await roundTrip('export-add-preset', () => section().getByRole('button', { name: 'Add export settings', exact: true }).click(), value => {
      const node = value.documents.find(node => node.id === 'inspector-rectangle');assert.equal(node.exportSettings.length, 2);
      assert.equal(node.exportSettings[0].constraintValue, 1);assert.deepEqual(node.exportSettings[1], fixture.nodes.find(node => node.id === 'inspector-rectangle').exportSettings[0]);
    });checks.push('Add prepends a free scale, retains the full authored row and has one complete native Undo/Redo');
    await roundTrip('export-remove-preset', () => row().getByRole('button', { name: 'Remove', exact: true }).click(), value => {
      assert.equal(value.documents.find(node => node.id === 'inspector-rectangle').exportSettings.length, 1);
    });
    await roundTrip('export-constraint-width', async () => { await open('constraint');await choose('constraint', '512w'); }, value => {
      const setting = value.documents.find(node => node.id === 'inspector-rectangle').exportSettings[0];assert.equal(setting.constraintMode, 'width');assert.equal(setting.constraintValue, 512);
    });checks.push('Constraint presets change canonical dimensions and preserve complete native history');
    await roundTrip('export-numeric-expression', async () => {
      await editNumber('256 + 128');const count = (await scene()).historyState.undo.length;
      await number().press('Enter');await settle();assert.equal((await scene()).historyState.undo.length, count);
    }, value => {
      assert.equal(value.documents.find(node => node.id === 'inspector-rectangle').exportSettings[0].constraintValue, 384);
    });
    const beforeRepeat = (await scene()).historyState.undo.length;checks.push('Strict expression typing and repeated Enter preserve one native commit');
    phase = 'invalid-number';await row().locator('.design-input').dblclick();await number().fill('384oops');await number().press('Enter');
    assert.equal(await number().getAttribute('aria-invalid'), 'true');assert.equal((await document('inspector-rectangle')).exportSettings[0].constraintValue, 384);
    await number().press('Escape');await settle();assert.equal((await scene()).historyState.undo.length, beforeRepeat);
    await capture('export-invalid-cancel');checks.push('Invalid Enter retains a local draft and Escape discards it without changing canonical settings');
    await number().press(`${modifier}+ArrowDown`);await choiceMenu('constraint').waitFor();await page.keyboard.press('Escape');await settle();
    checks.push('Command/Control + Down opens options after a completed retained-input gesture');
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    phase = 'constraint-keyboard';await open('constraint');await page.keyboard.press('Home');await page.keyboard.press('End');
    assert.equal(await choiceMenu('constraint').locator('[data-design-menu-option="512h"]').evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Escape');await settle();assert.equal(await row().locator('[data-design-menu-trigger="export-constraint-0"]').evaluate(element => document.activeElement === element), true);
    await capture('export-constraint-keyboard-return');checks.push('Bounded menu keyboard traversal and Escape return focus to the exact trigger');
    phase = 'scrub-cancel';const beforeScrub = await records(), beforeScrubHistory = (await scene()).historyState.undo.length;
    const fieldBox = await row().locator('.design-input').boundingBox();assert.ok(fieldBox);
    await page.mouse.move(fieldBox.x + 15, fieldBox.y + 12);await page.mouse.down();
    try {
      await page.mouse.move(fieldBox.x + 35, fieldBox.y + 12, { steps: 4 });await settle();
      assert.equal(await row().locator('.design-input strong').innerText(), '386w');await capture('export-live-scrub');
      await page.keyboard.press('Escape');await settle();assert.deepEqual(await records(), beforeScrub);
      assert.equal((await scene()).historyState.undo.length, beforeScrubHistory);
    } finally { await page.mouse.up(); }
    await capture('export-scrub-cancelled');checks.push('A held real pointer scrub updates settings live; Escape restores complete metadata with no history entry');
    await roundTrip('export-format-svg', async () => { await open('format');await choose('format', 'SVG'); }, value => {
      const setting = value.documents.find(node => node.id === 'inspector-rectangle').exportSettings[0];assert.equal(setting.format, 'SVG');assert.equal(setting.constraintValue, 1);assert.equal(setting.constraintMode, 'scale');
    });assert.equal(await number().isDisabled(), true);assert.equal(await row().locator('[data-design-menu-trigger="export-constraint-0"]').isDisabled(), true);
    checks.push('Vector formats reset their native constraint and disable numeric/constraint editing');
    await open('format');await choose('format', 'PNG');await open('advanced');await advanced().waitFor();await capture('export-advanced');
    await roundTrip('export-suffix', async () => { const input = advanced().getByRole('textbox', { name: 'Suffix', exact: true });await input.fill('-native');await input.press('Enter'); }, value => {
      assert.equal(value.documents.find(node => node.id === 'inspector-rectangle').exportSettings[0].suffix, '-native');
    });
    await open('advanced');await advanced().getByRole('combobox', { name: 'Color profile', exact: true }).click();await choiceMenu('color-profile').waitFor();await capture('export-profile-menu');
    await choose('color-profile', 'Display P3');assert.equal(await advanced().isVisible(), true);
    assert.equal(await advanced().getByRole('combobox', { name: 'Color profile', exact: true }).evaluate(element => document.activeElement === element), true);
    await advanced().getByRole('combobox', { name: 'Image resampling', exact: true }).click();await choose('resampling', 'Basic');
    assert.equal(await advanced().isVisible(), true);assert.equal((await document('inspector-rectangle')).exportSettings[0].imageResampling, 'Basic');
    const overlap = advanced().locator('[data-design-export-setting-checkbox="ignoreOverlappingLayers"]');
    assert.equal(await overlap.isChecked(), true);await overlap.locator('..').click();await settle();assert.equal(await overlap.isChecked(), false);
    assert.equal((await document('inspector-rectangle')).exportSettings[0].ignoreOverlappingLayers, false);
    assert.equal((await document('inspector-rectangle')).exportSettings[0].privateFixtureMetadata.retained, true);
    await capture('export-advanced-complete');await advanced().getByRole('button', { name: 'Close', exact: true }).click();await settle();
    checks.push('Suffix, nested color/profile/resampling and overlap controls preserve metadata and return focus within the retained dialog');
    await section().locator('[data-design-export-preview-toggle]').click();await section().locator('.design-export-preview-inline-svg > svg').waitFor();
    await capture('export-preview-main-document');checks.push('React preview chrome mounts only the native engine SVG in the main document');
    phase = 'reload';const beforeReload = await records();await page.reload();await settle();await select('inspector-rectangle');
    assert.deepEqual(await records(), beforeReload);assert.equal(await row().locator('.design-export-format-button-label').innerText(), 'PNG');
    await capture('export-reloaded');checks.push('Cold reload restores complete authored presets and native history records');
    phase = 'mixed';await select('inspector-sibling', true);assert.equal(await section().locator('.design-export-mixed').count(), 1);
    assert.equal(await section().locator('[data-design-export-preview-toggle]').count(), 0);await capture('export-mixed');
    await roundTrip('export-mixed-replaced', () => section().getByRole('button', { name: 'Add export settings', exact: true }).click(), value => {
      for (const id of ['inspector-rectangle', 'inspector-sibling']) assert.equal(value.documents.find(node => node.id === id).exportSettings[0].constraintValue, 1);
    });checks.push('Mixed selection replaces authored lists as one native transaction and has no single-layer preview');
    await select('layer-local:export-local');await roundTrip('export-local-suffix', async () => { await open('advanced');const input = advanced().getByRole('textbox', { name: 'Suffix', exact: true });await input.fill('-local');await input.press('Enter'); }, value => {
      const local = value.locals.find(record => record.id === 'export-local');assert.equal(local.exportSettings[0].suffix, '-local');assert.deepEqual(local.privateExportLocal, { kept: true });
    });checks.push('Local objects use the same interface and native metadata/history/persistence owner');
    await page.locator('#page-tabs [data-page-id="inspector-other-page"]').click();await settle();assert.equal(await section().getAttribute('data-design-page-section'), 'export');
    assert.equal(await section().locator('.design-export-row').count(), 0);
    await roundTrip('export-page-added', () => section().getByRole('button', { name: 'Add export settings', exact: true }).click(), value => {
      assert.equal(value.pages.find(record => record.id === 'inspector-other-page').exportSettings[0].format, 'PNG');
    });checks.push('Empty Page Export is a retained Atomic owner with complete native Page Undo/Redo');
    assert.deepEqual(warnings, []);
  } catch (error) { failure = { phase, message: error.message };throw error; }
  finally { page.off('console', onConsole);await emitArtifact('export-react-evidence.json', JSON.stringify({ failure, warnings, evidence }, null, 2) + '\n'); }
}

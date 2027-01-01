import assert from 'node:assert/strict';
import { createInspectorStrokeFixture } from './editor-react-inspector-stroke-checks.mjs';
import { materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';
import { materializeFillDefinitionState } from './editor-react-inspector-fill-definition-capture.mjs';
import { paintColorVariableId } from '../apps/viewer_app/data/paint-variable-bindings.js';

const NAME = 'Inspector Design Pencil React fixture';
const MARKER = 'editor-inspector-design-pencil-v1';
const SESSION = 'figmig:editor-inspector-design-pencil-fixture:v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

export function createInspectorPencilFixture() {
  const fixture = createInspectorStrokeFixture();
  fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  fixture.figmigEditorState.fileName = NAME;
  if (process.env.FIGMIG_EDITOR_PENCIL_SHARED_ACCEPTANCE === '1') {
    const solid = (color, opacity = 1) => ({ type: 'SOLID', color, opacity, visible: true, blendMode: 'NORMAL' });
    const style = id => ({ id, key: id, version: 'local:1', type: 'ROUNDED_RECTANGLE', styleType: 'FILL',
      pageId: null, parentId: null, visible: true, locked: false, opacity: 1, strokes: [], effects: [] });
    fixture.nodes.push({ ...style('local-style-fill-pencil-s1'), name: 'Pencil Stack',
      fills: [solid('#4455AA', .65), structuredClone(fixture.nodes.find(node => node.id === 'fill-gradient').fills[0])] },
    { ...style('local-style-fill-pencil-s2'), name: 'Pencil Short', fills: [solid('#226688', .8)] });
    fixture.variableCollections.push({ id: 'pencil-colors', name: 'Pencil Colors', defaultModeId: 'light',
      modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] });
    fixture.variables.push({ id: 'pencil-color-value', collectionId: 'pencil-colors', name: 'Pencil Color', resolvedType: 'COLOR',
      values: [{ modeId: 'light', value: { colorValue: { r: 1, g: 0, b: 0, a: .5 } } },
        { modeId: 'dark', value: { colorValue: { r: .2, g: .4, b: .6, a: .5 } } }] },
    { id: 'pencil-color-alias', collectionId: 'pencil-colors', name: 'Pencil Alias', resolvedType: 'COLOR',
      values: ['light', 'dark'].map(modeId => ({ modeId, value: { type: 'ALIAS', resolvedType: 'COLOR', aliasId: 'pencil-color-value' } })) });
    fixture.pages[0].variableModeBySet = [{ setId: 'pencil-colors', modeId: 'dark' }];
    fixture.nodes.find(node => node.id === 'fill-frame').variableModeBySet.push({ setId: 'pencil-colors', modeId: 'light' });
    fixture.pages[0].nodeCount = fixture.nodes.length;
  }
  return fixture;
}

/** Private native-before / mounted React fixture. All writes use real toolbar,
 * Inspector, keyboard and canvas input; persisted complete native records are
 * read separately. No mutation/debug state API is exposed to the helper. */
export async function checkInspectorPencil({ page, checks, shot, emitArtifact }) {
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.deepEqual(url.searchParams.getAll('manifest'), ['/fixture.json']);
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', 'restore-local-scene'].includes(key));
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.equal(fixture.meta.file_name, NAME);assert.equal(fixture.meta.migration_fixture, MARKER);
  const react = process.env.FIGMIG_EDITOR_PENCIL_NATIVE !== '1', evidence = [], warnings = [];
  let phase = 'bootstrap', failure;
  const onConsole = message => { if (message.type() === 'warning' && /Pencil interaction|Pencil paint operation failed|Paint interaction/.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);
  const settle = async () => {
    await page.waitForFunction(() => document.body.classList.contains('viewer-ready') && window.FigmaViewerRuntime
      && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const panel = page.locator('#inspector-body .design-pencil-tool-panel'), toolbar = page.locator('#quick-toolbar');
  const settings = page.getByRole('dialog', { name: 'Stroke settings', exact: true });
  const recordState = async () => materializeInspectorFillRecords(fixture, await page.evaluate(name =>
    Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
      .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
      .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME));
  const group = async (value, key = 'pen', menu = 'creation-tools') => {
    await toolbar.locator(`[data-toolbar-menu-name="${menu}"]`).click();
    await toolbar.locator(`[data-toolbar-menu="${menu}"] [data-toolbar-item-value="${value}"]`).click();
    await settle();
    if (key === 'pen' && value === 'pencil') await panel.waitFor({ state: 'visible' });
  };
  const field = async (input, value) => { await input.fill(value);await input.press('Enter');await settle(); };
  const mode = async name => { await settings.getByRole('radio', { name, exact: true }).click();await settle(); };
  const choice = async (name, value) => {
    await settings.getByRole('combobox', { name, exact: true }).click();
    if (name === 'Brush') {
      const brushes = page.getByRole('dialog', { name: 'Brushes', exact: true });
      await brushes.getByRole('button', { name: value, exact: true }).click();await settle();
      assert.equal(await brushes.count(), 0, 'Selecting a Pencil Brush closes its native submenu');
      assert.equal(await settings.getByRole('combobox', { name: 'Brush', exact: true }).evaluate(element => element === document.activeElement), true);
    } else await page.getByRole('menuitemradio', { name: value, exact: true }).click();
    await settle();
  };
  const capture = async name => {
    await settle();
    await page.waitForFunction(() => [...document.querySelectorAll('.design-stroke-brush-dialog img, .design-stroke-settings-popover img')]
      .every(image => image.complete && image.naturalWidth > 0));
    await shot(name);
  };
  try {
    await page.goto(new URL('/fixture.json', url).href);
    await page.evaluate(({ session, marker }) => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('figma-viewer:local-scene:')) localStorage.removeItem(key);
      sessionStorage.setItem(session, marker);
    }, { session: SESSION, marker: MARKER });
    // The runner's pristine-bootstrap flag also disables native persistence.
    // This private fixture was cleared above; enable its real save/reload path.
    url.searchParams.delete('restore-local-scene');
    await page.goto(url.href);await settle();await group('pencil');
    if (react) assert.equal(await panel.locator('[data-editor-inspector-pencil="react"]').count(), 1);
    assert.equal(await panel.getByRole('textbox', { name: 'Stroke weight', exact: true }).inputValue(), '2');
    assert.equal(await panel.getByRole('radio', { name: 'End cap round', exact: true }).getAttribute('aria-checked'), 'true');
    assert.equal(await panel.getByText('Hold Shift to draw straight lines', { exact: true }).count(), 1);
    await capture('pencil-default');checks.push('Design Pencil mounts one scoped panel with the native default weight/cap and Shift tip');

    phase = 'inline live preferences';
    await field(panel.getByRole('combobox', { name: 'Color', exact: true }), '119955');
    await field(panel.getByRole('textbox', { name: 'Opacity', exact: true }), '33.3');
    await field(panel.getByRole('textbox', { name: 'Stroke weight', exact: true }), '7.5');
    await panel.getByRole('radio', { name: 'End cap square', exact: true }).click();await settle();
    assert.equal(await panel.getByRole('combobox', { name: 'Color', exact: true }).inputValue(), '119955');
    assert.equal(await panel.getByRole('textbox', { name: 'Opacity', exact: true }).inputValue(), '33');
    assert.equal(await panel.getByRole('textbox', { name: 'Stroke weight', exact: true }).inputValue(), '8');
    assert.equal(await panel.getByRole('radio', { name: 'End cap square', exact: true }).getAttribute('aria-checked'), 'true');
    await capture('pencil-inline-preferences');checks.push('Real hex, live fractional opacity, integer-normalized weight and cap controls retain native display normalization');

    phase = 'paint stack';
    await panel.getByRole('button', { name: 'Add', exact: true }).click();await settle();
    const rows = panel.locator('[data-design-pencil-paint-row]');assert.equal(await rows.count(), 2);
    assert.equal(await rows.nth(0).getByRole('combobox', { name: 'Color', exact: true }).inputValue(), '000000');
    assert.equal(await rows.nth(0).getByRole('textbox', { name: 'Opacity', exact: true }).inputValue(), '20');
    await rows.nth(0).getByRole('checkbox', { name: 'Toggle visibility', exact: true }).click();await settle();
    assert.equal(await rows.nth(0).getByRole('checkbox', { name: 'Show stroke', exact: true }).getAttribute('aria-checked'), 'false');
    await capture('pencil-two-paints-hidden');
    await rows.nth(0).getByRole('button', { name: 'Remove', exact: true }).click();await settle();assert.equal(await rows.count(), 1);
    checks.push('Add prepends native 20% black, visibility and Remove update the tool stack, and the last paint remains');

    phase = 'Basic settings';
    await panel.getByRole('button', { name: 'Advanced stroke settings', exact: true }).click();await settings.waitFor({ state: 'visible' });
    if (react) assert.equal(await page.locator('[data-editor-inspector-pencil-settings="react"]').count(), 1);
    await capture('pencil-basic-settings');
    if (!react) {
      phase = 'native advanced baseline';
      const start = await settings.boundingBox();assert.ok(start);
      await page.mouse.move(start.x + 75, start.y + 20);await page.mouse.down();
      await page.mouse.move(start.x + 115, start.y + 65, { steps: 6 });await page.mouse.up();await settle();
      await capture('pencil-basic-settings-dragged');
      const nativeChoice = async (name, value) => {
        await settings.getByRole('combobox', { name, exact: true }).click();
        await page.getByRole('option', { name: value, exact: true }).click();await settle();
      };
      await nativeChoice('Style', 'Dashed');
      await field(settings.getByRole('textbox', { name: 'Dash', exact: true }), '6');
      await field(settings.getByRole('textbox', { name: 'Gap', exact: true }), '2.5');
      await capture('pencil-dashed');
      await nativeChoice('Style', 'Custom');
      await field(settings.getByRole('spinbutton', { name: 'Dashes', exact: true }), '6, -1, nope, 2.5');
      await mode('Dynamic');
      await field(settings.getByRole('textbox', { name: 'Frequency', exact: true }), '0');
      await field(settings.getByRole('textbox', { name: 'Wiggle', exact: true }), '-3');
      await field(settings.getByRole('textbox', { name: 'Smoothen', exact: true }), '120');
      await capture('pencil-dynamic');
      await mode('Brush');await settings.getByRole('combobox', { name: 'Brush', exact: true }).click();
      const brushes = page.getByRole('dialog', { name: 'Brushes', exact: true });await brushes.waitFor();
      await brushes.getByRole('button', { name: 'selected Heist', exact: true }).focus();
      await capture('pencil-brushes-dialog');
      await brushes.getByRole('button', { name: 'Close', exact: true }).click();
      await settings.getByRole('radio', { name: 'Backward', exact: true }).click();
      await settings.getByRole('radio', { name: 'Forward', exact: true }).focus();await page.keyboard.press('Space');
      await capture('pencil-stretch-brush');
      await settings.getByRole('combobox', { name: 'Brush', exact: true }).click();
      await brushes.getByRole('button', { name: 'Bubblegum', exact: true }).click();await settle();
      assert.equal(await brushes.count(), 0);
      await field(settings.getByRole('textbox', { name: 'Gap', exact: true }), '2');
      await field(settings.getByRole('textbox', { name: 'Size jitter', exact: true }), '500');
      await field(settings.getByRole('textbox', { name: 'Angular jitter', exact: true }), '-180');
      await capture('pencil-scatter-brush');
      checks.push('Native-before Pencil captures matched core and advanced settings with real native controls');return;
    }
    phase = 'settings header drag';
    const start = await settings.boundingBox();assert.ok(start);
    await page.mouse.move(start.x + 75, start.y + 20);await page.mouse.down();
    await page.mouse.move(start.x + 115, start.y + 65, { steps: 6 });await page.mouse.up();await settle();
    const moved = await settings.boundingBox();assert.ok(moved);
    assert.equal(moved.x, start.x + 40);assert.equal(moved.y, start.y + 45);
    await capture('pencil-basic-settings-dragged');
    await settings.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(await panel.getByRole('button', { name: 'Advanced stroke settings', exact: true }).evaluate(element => element === document.activeElement), true);
    await panel.getByRole('button', { name: 'Advanced stroke settings', exact: true }).click();await settle();
    const reopened = await settings.boundingBox();assert.ok(reopened);assert.deepEqual(reopened, moved);
    checks.push('Real settings-header drag retains its bounded app-session position on reopen and Close returns focus to the trigger');
    phase = 'Basic settings';
    await choice('Style', 'Dashed');
    assert.equal(await settings.getByRole('textbox', { name: 'Dash', exact: true }).inputValue(), '4');
    assert.equal(await settings.getByRole('textbox', { name: 'Gap', exact: true }).getAttribute('placeholder'), '4');
    await field(settings.getByRole('textbox', { name: 'Dash', exact: true }), '6');
    await field(settings.getByRole('textbox', { name: 'Gap', exact: true }), '2.5');
    await capture('pencil-dashed');
    await choice('Style', 'Custom');await field(settings.getByRole('spinbutton', { name: 'Dashes', exact: true }), '6, -1, nope, 2.5');
    assert.equal(await settings.getByRole('spinbutton', { name: 'Dashes', exact: true }).inputValue(), '6, 2.5');
    assert.equal(await settings.getByRole('combobox', { name: 'Width profile', exact: true }).isDisabled(), true);
    checks.push('Basic Dashed/Custom use native pattern resets, filtering and disabled Pencil width-profile capability');

    phase = 'Dynamic settings';
    await mode('Dynamic');await field(settings.getByRole('textbox', { name: 'Frequency', exact: true }), '0');
    await field(settings.getByRole('textbox', { name: 'Wiggle', exact: true }), '-3');
    await field(settings.getByRole('textbox', { name: 'Smoothen', exact: true }), '120');
    assert.equal(await settings.getByRole('textbox', { name: 'Frequency', exact: true }).inputValue(), '1%');
    assert.equal(await settings.getByRole('textbox', { name: 'Wiggle', exact: true }).inputValue(), '0%');
    assert.equal(await settings.getByRole('textbox', { name: 'Smoothen', exact: true }).inputValue(), '100%');
    await capture('pencil-dynamic');checks.push('Dynamic fields preserve native minimum/clamp rules and display units');

    phase = 'Dynamic endpoint controls';
    const endpoint = async (name, value) => {
      await settings.getByRole('combobox', { name, exact: true }).click();
      await settings.getByRole('listbox', { name, exact: true }).getByRole('option', { name: value, exact: true }).click();await settle();
      assert.equal(await settings.getByRole('listbox', { name, exact: true }).count(), 0);
      assert.equal(await settings.getByRole('combobox', { name, exact: true }).evaluate(element => element === document.activeElement), true);
    };
    await endpoint('Start point', 'Round');await endpoint('End point', 'Line arrow');
    assert.equal(await settings.getByRole('combobox', { name: 'Start point', exact: true }).locator('span[role="img"][aria-label="Round"] > svg').count(), 1);
    assert.equal(await settings.getByRole('combobox', { name: 'End point', exact: true }).locator('span[role="img"][aria-label="Line arrow"] > svg').count(), 1);
    await capture('pencil-dynamic-endpoints');
    await endpoint('Start point', 'None');await endpoint('End point', 'None');
    checks.push('Dynamic Start/End point controls retain native SVG carriers and captured choices with popup dismissal and return focus');

    phase = 'Brush settings';
    await mode('Brush');
    phase = 'categorized Brush picker and Direction';
    const brushTrigger = settings.getByRole('combobox', { name: 'Brush', exact: true });
    await brushTrigger.press('ArrowDown');
    const brushes = page.getByRole('dialog', { name: 'Brushes', exact: true });await brushes.waitFor();
    assert.equal(await brushes.getByRole('grid').count(), 1);
    assert.equal(await brushes.locator('h3').count(), 2);
    await brushes.getByRole('button', { name: 'selected Heist', exact: true }).waitFor();
    await capture('pencil-brushes-dialog');
    await page.keyboard.press('End');
    assert.equal(await brushes.getByRole('button', { name: 'Oi!', exact: true }).evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('Escape');
    assert.equal(await brushes.count(), 0);assert.equal(await brushTrigger.evaluate(element => element === document.activeElement), true);
    await settings.getByRole('radio', { name: 'Backward', exact: true }).click();
    assert.equal(await settings.getByRole('radio', { name: 'Backward', exact: true }).getAttribute('aria-checked'), 'true');
    await page.keyboard.press('End');
    assert.equal(await settings.getByRole('radio', { name: 'Forward', exact: true }).getAttribute('aria-checked'), 'true');
    await capture('pencil-stretch-brush');
    checks.push('Categorized native Brush previews, popup keyboard/return focus and Direction radios use the scoped React owner');
    await choice('Brush', 'Bubblegum');
    assert.equal(await settings.getByRole('textbox', { name: 'Rotation', exact: true }).getAttribute('readonly'), '');
    assert.equal(await settings.getByRole('textbox', { name: 'Rotation', exact: true }).inputValue(), '45°');
    await field(settings.getByRole('textbox', { name: 'Gap', exact: true }), '2');
    await field(settings.getByRole('textbox', { name: 'Size jitter', exact: true }), '500');
    await field(settings.getByRole('textbox', { name: 'Angular jitter', exact: true }), '-180');
    assert.equal(await settings.getByRole('textbox', { name: 'Gap', exact: true }).inputValue(), '25%');
    assert.equal(await settings.getByRole('textbox', { name: 'Size jitter', exact: true }).inputValue(), '300%');
    assert.equal(await settings.getByRole('textbox', { name: 'Angular jitter', exact: true }).inputValue(), '180°');
    await capture('pencil-scatter-brush');checks.push('Brush presets load their own resources; scatter clamps and readonly preset Rotation preserve native policy');

    phase = 'keyboard and retirement';
    await settings.getByRole('radio', { name: 'Brush', exact: true }).focus();await page.keyboard.press('Home');await settle();
    assert.equal(await settings.getByRole('radio', { name: 'Basic', exact: true }).getAttribute('aria-checked'), 'true');
    await settings.getByRole('button', { name: 'Close', exact: true }).click();await settle();
    await panel.locator('.design-pencil-tool-tip').getByRole('button', { name: 'Close', exact: true }).click();
    await group('move', 'move', 'move-tools');assert.equal(await settings.count(), 0);
    await group('pencil');assert.equal(await panel.locator('.design-pencil-tool-tip').count(), 0);
    await capture('pencil-return-tip-dismissed');checks.push('Stroke Type keyboard tabs and tool retirement close the settings owner; app-session tip dismissal survives return');

    phase = 'captured shared picker interoperation';
    const nativePicker = page.locator(react
      ? '[data-editor-paint-host="react"] [data-paint-host-surface="main"] [data-paint-editor-root]'
      : '#design-flyout-root [role="dialog"][aria-label="Color picker"]');
    const pickerHex = nativePicker.locator(react ? '[data-paint-editor-field="hex"]'
      : '[data-color-picker-field="hex"][data-design-collection="designPencilStrokes"]');
    await panel.locator('[data-design-pencil-color-open]').click();await nativePicker.waitFor();
    if (react) {
      assert.ok((await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot())).activeColorEditor == null);
      assert.equal(await page.locator('#design-flyout-root [data-color-picker-popover]').count(), 0);
      assert.equal(await panel.locator('[data-design-pencil-paint-row].is-active').count(), 1);
    } else assert.equal((await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot())).activeColorEditor.collection, 'designPencilStrokes');
    await field(pickerHex, '3366AA');
    evidence.push({ name: 'captured-picker-native-color', state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()),
      panel: await panel.getByRole('combobox', { name: 'Color', exact: true }).inputValue(),
      picker: await pickerHex.inputValue() });
    assert.equal(await panel.getByRole('combobox', { name: 'Color', exact: true }).inputValue(), '3366AA');
    await capture('pencil-retained-native-custom');
    await nativePicker.getByRole('button', { name: 'Close', exact: true }).click();await settle();
    assert.equal(await nativePicker.count(), 0);assert.equal(await panel.locator('[data-design-pencil-paint-row].is-active').count(), 0);
    assert.equal(await panel.locator('[data-design-pencil-color-open]').getAttribute('aria-expanded'), 'false');
    const libraries = panel.getByRole('button', { name: 'Stroke, Apply styles and variables', exact: true });
    await libraries.click();await nativePicker.waitFor();
    assert.equal(await nativePicker.getByRole('tab', { name: 'Libraries', exact: true }).getAttribute('aria-selected'), 'true');
    await capture('pencil-retained-native-libraries');
    await nativePicker.getByRole('button', { name: 'Close', exact: true }).click();await settle();
    assert.equal(await libraries.getAttribute('aria-expanded'), 'false');
    await field(panel.getByRole('combobox', { name: 'Color', exact: true }), '119955');
    await field(panel.getByRole('textbox', { name: 'Opacity', exact: true }), '33.3');
    checks.push('Captured Pencil row/header ports open the shared React Custom/Libraries picker, accept a real native tool color and retire active row/header presentation on Close');

    if (react && process.env.FIGMIG_EDITOR_PENCIL_SHARED_ACCEPTANCE === '1') {
      phase = 'captured Pencil Libraries acceptance';
      assert.ok(fixture.nodes.some(node => node.id === 'local-style-fill-pencil-s1'));
      const toolPaints = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot().designPencilStrokePaints);
      const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
        .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
        .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
      const complete = async () => ({ ...materializeFillDefinitionState(fixture, await scene(), await recordState()), pencilPaints: await toolPaints() });
      const apply = async name => { await nativePicker.getByRole('button', { name, exact: true }).click();await settle();await nativePicker.waitFor({ state: 'hidden' }); };
      const before = await complete();
      await libraries.click();await nativePicker.waitFor();await apply('Pencil Stack');
      const stack = (await complete()).documents.get('local-style-fill-pencil-s1').fills;
      assert.deepEqual(await toolPaints(), stack);assert.equal(await panel.locator('[data-design-pencil-paint-row]').count(), 2);
      assert.equal(await libraries.getAttribute('aria-expanded'), 'false');
      await capture('pencil-shared-library-stack');
      await panel.locator('[data-design-pencil-paint-row="1"] [data-design-pencil-color-open]').click();await nativePicker.waitFor();
      await nativePicker.getByRole('tab', { name: 'Libraries', exact: true }).click();await apply('Pencil Short');
      assert.deepEqual(await toolPaints(), (await complete()).documents.get('local-style-fill-pencil-s2').fills);
      assert.equal(await panel.locator('[data-design-pencil-paint-row]').count(), 1);
      assert.equal(await libraries.evaluate(element => element === document.activeElement), true, 'A shorter Style restores the captured header after removing the opening row');
      await capture('pencil-shared-short-style-focus');
      assert.deepEqual((await complete()).documents, before.documents);assert.deepEqual((await complete()).locals, before.locals);
      checks.push('Pencil Libraries copies a complete Style stack and accepts a shorter Style from a removed opening row with guarded header focus');

      await libraries.click();await nativePicker.waitFor();await apply('Pencil Stack');
      const original = await toolPaints();
      await panel.locator('[data-design-pencil-paint-row="0"] [data-design-pencil-color-open]').click();await nativePicker.waitFor();
      await nativePicker.getByRole('tab', { name: 'Libraries', exact: true }).click();await apply('Pencil Alias');
      const bound = await toolPaints();assert.deepEqual(bound[1], original[1]);assert.equal(bound[0].opacity, original[0].opacity);
      assert.equal(paintColorVariableId(bound[0]), 'pencil-color-alias');
      assert.ok(await panel.locator('[data-design-pencil-bound-variable-open="0"]').getAttribute('aria-label').then(label => label.includes('#369')));
      await panel.locator('[data-design-pencil-bound-variable-open="0"]').click();await nativePicker.waitFor();
      assert.equal(await nativePicker.getByRole('tab', { name: 'Libraries', exact: true }).getAttribute('aria-selected'), 'true');
      await nativePicker.getByRole('button', { name: 'Close', exact: true }).click();await settle();
      await panel.locator('[data-design-pencil-paint-row="0"] .design-pencil-color-grid-row').hover();
      await panel.locator('[data-design-pencil-paint-row="0"]').getByRole('button', { name: 'Detach variable', exact: true }).click();
      await nativePicker.waitFor();assert.equal(await nativePicker.getByRole('tab', { name: 'Custom', exact: true }).getAttribute('aria-selected'), 'true');
      assert.equal(paintColorVariableId((await toolPaints())[0]), '');assert.equal(await pickerHex.inputValue(), '336699');
      assert.deepEqual((await toolPaints())[1], original[1]);
      await capture('pencil-shared-row-variable-detached');
      await nativePicker.getByRole('button', { name: 'Close', exact: true }).click();await settle();
      await libraries.click();await nativePicker.waitFor();await apply('Pencil Alias');
      const header = await toolPaints();assert.equal(header.length, 1);assert.equal(header[0].type, 'SOLID');assert.equal(header[0].opacity, 1);
      assert.equal(paintColorVariableId(header[0]), 'pencil-color-alias');
      await capture('pencil-shared-header-variable');
      checks.push('Pencil row Variable preserves sibling/type/opacity and resolves captured page alias modes; chip/detach use the shared owner and header apply replaces the full stack');

      for (const kind of ['style', 'variable']) {
        phase = `captured Pencil ${kind} creation`;
        await libraries.click();await nativePicker.waitFor();await apply('Pencil Short');
        const original = await complete();
        await panel.locator('[data-design-pencil-color-open]').click();await nativePicker.waitFor();
        await nativePicker.getByRole('button', { name: 'New style or variable', exact: true }).click();
        const form = page.locator('[data-paint-nested-definition="true"]');await form.waitFor();
        await form.getByRole('tab', { name: kind === 'style' ? 'Style' : 'Variable', exact: true }).click();
        await form.locator(kind === 'style' ? '.design-style-variable-create-paint-swatch' : '.design-style-variable-create-direct > button').first().click();
        const custom = page.locator('[data-paint-definition-custom-host="true"] > [data-paint-host-surface="main"] > [data-paint-editor-root="true"]');
        await custom.waitFor();await field(custom.locator('[data-paint-editor-field="hex"]'), kind === 'style' ? '778899' : '339966');
        assert.deepEqual(await complete(), original, 'Pencil definition Custom edits remain private before Create');
        await custom.getByRole('button', { name: 'Close', exact: true }).click();await custom.waitFor({ state: 'hidden' });
        const name = kind === 'style' ? 'Pencil Created Style' : 'Pencil Created Variable';
        await form.getByRole('textbox', { name: 'Name', exact: true }).fill(name);await page.keyboard.press('Enter');
        evidence.push({ name: `pencil-${kind}-submit-observation`, form: await form.count() ? await form.innerHTML() : null,
          warnings: [...warnings], complete: await complete() });
        await form.waitFor({ state: 'hidden' });await settle();
        const accepted = await complete();
        assert.deepEqual(accepted.locals, original.locals, 'Pencil definitions leave all local document strokes intact');
        for (const [id, record] of original.documents) assert.deepEqual(accepted.documents.get(id), record);
        if (kind === 'style') {
          const added = [...accepted.documents.values()].filter(record => !original.documents.has(record.id));
          assert.equal(added.length, 1);assert.equal(added[0].styleType, 'FILL');assert.equal(added[0].name, name);
          assert.deepEqual(accepted.pencilPaints, added[0].fills);assert.deepEqual(accepted.definitions, original.definitions);
        } else {
          assert.deepEqual(accepted.documents, original.documents);
          const added = accepted.definitions.variables.filter(variable => !original.definitions.variables.some(record => record.id === variable.id));
          assert.equal(added.length, 1);assert.equal(added[0].resolvedType, 'COLOR');assert.equal(added[0].name, name);
          assert.equal(paintColorVariableId(accepted.pencilPaints[0]), added[0].id);
          for (const record of original.definitions.variables) assert.deepEqual(accepted.definitions.variables.find(variable => variable.id === record.id), record);
        }
        if (await nativePicker.isVisible()) await nativePicker.getByRole('button', { name: 'Close', exact: true }).click();
        await capture(`pencil-shared-${kind}-created`);
        await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${modifier}+z`);await settle();
        assert.deepEqual(await complete(), original, `Pencil ${kind} has one complete native Undo`);
        await page.keyboard.press(`${modifier}+Shift+z`);await settle();assert.deepEqual(await complete(), accepted, `Pencil ${kind} has one complete native Redo`);
        checks.push(`Pencil ${kind} creation keeps Custom drafts private and installs definition plus the exact Tool stack with complete native Undo/Redo`);
      }
      await libraries.click();await nativePicker.waitFor();await apply('Pencil Short');
      phase = 'captured Pencil definition navigation and keyboard retirement';
      const navigationBefore = await complete();
      await libraries.click();await nativePicker.waitFor();
      const shortStyle = nativePicker.locator('.design-color-picker-library-style-row').filter({ has: page.getByRole('button', { name: 'Pencil Short', exact: true }) });
      await shortStyle.getByRole('button', { name: 'Edit style', exact: true }).click();
      const styleEditor = page.locator('[data-paint-nested-local-style="local-style-fill-pencil-s2"][role="dialog"][aria-label="Edit color style"]');
      await styleEditor.waitFor();await nativePicker.waitFor({ state: 'hidden' });
      assert.equal(await page.getByRole('dialog', { name: 'Edit color style', exact: true }).count(), 1);
      assert.equal(await styleEditor.getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Pencil Short');
      assert.equal(await page.locator('[data-design-color-style-editor]').count(), 0, 'The current React destination has no duplicate legacy owner');
      assert.deepEqual(await complete(), navigationBefore, 'Style navigation cannot rewrite Pencil or document paints');
      await capture('pencil-shared-react-style-navigation');
      await styleEditor.getByRole('button', { name: 'Close', exact: true }).click();await styleEditor.waitFor({ state: 'hidden' });
      await panel.locator('[data-design-pencil-color-open]').click();await nativePicker.waitFor();
      await pickerHex.fill('4466AA');await pickerHex.press('Enter');await pickerHex.press('Enter');await settle();
      assert.equal(await nativePicker.isVisible(), true);assert.equal(await panel.getByRole('combobox', { name: 'Color', exact: true }).inputValue(), '4466AA');
      await nativePicker.press('Escape');await settle();await nativePicker.waitFor({ state: 'hidden' });
      assert.equal(await panel.locator('[data-design-pencil-color-open]').evaluate(element => element === document.activeElement), true);
      await panel.locator('[data-design-pencil-color-open]').click();await nativePicker.waitFor();
      await group('move', 'move', 'move-tools');await nativePicker.waitFor({ state: 'hidden' });await group('pencil');
      assert.equal(await panel.locator('[data-design-pencil-paint-row].is-active').count(), 0);
      checks.push('Pencil local Style navigation opens the current scoped React destination; repeated Enter, Escape focus and tool replacement keep one shared picker owner');
      await field(panel.getByRole('combobox', { name: 'Color', exact: true }), '119955');
      await field(panel.getByRole('textbox', { name: 'Opacity', exact: true }), '33.3');
    }

    phase = 'actual native drawing';
    const before = await recordState();
    const viewport = await page.locator('#viewport').boundingBox();assert.ok(viewport);
    const x = viewport.x + viewport.width * .6, y = viewport.y + viewport.height * .6;
    evidence.push({ name: 'drawing-target', viewport, point: { x, y }, element: await page.evaluate(({ x, y }) =>
      document.elementFromPoint(x, y)?.outerHTML.slice(0, 800), { x, y }) });
    const drawingStage = async name => evidence.push({ name, observation: await page.evaluate(() => {
      let audit;try { audit = JSON.parse(document.getElementById('viewer-performance-audit-snapshot')?.textContent || '{}'); } catch {}
      return { draft: audit?.draftPipeline, pen: audit?.penDraft,
        path: document.querySelector('[data-local-draft-slot="true"]')?.innerHTML.slice(0, 1500),
        state: window.FigmaViewerRuntime.getStateSnapshot() };
    }) });
    await drawingStage('drawing-before');
    await page.mouse.move(x, y);await page.mouse.down();await drawingStage('drawing-down');
    await page.mouse.move(x + 45, y + 10, { steps: 7 });await page.mouse.move(x + 90, y - 10, { steps: 7 });await drawingStage('drawing-move');
    await page.mouse.up();await settle();await drawingStage('drawing-up');
    const after = await recordState(), oldIds = new Set(before.locals.map(node => node.id));
    evidence.push({ name: 'drawing-records', before: { documents: [...before.documents.values()], locals: before.locals },
      after: { documents: [...after.documents.values()], locals: after.locals },
      state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()) });
    const added = after.locals.filter(node => !oldIds.has(node.id));assert.equal(added.length, 1);
    const drawn = added[0];assert.equal(drawn.strokeWeight, 8);assert.equal(drawn.strokeCap, 'SQUARE');
    assert.equal(drawn.strokeType, 'BASIC');assert.deepEqual(drawn.dashPattern, [6, 2.5]);
    assert.ok(Math.abs(drawn.strokes[0].opacity - .333) < 1e-12);assert.equal(drawn.strokes[0].color, '#119955');
    assert.deepEqual([...after.documents.entries()], [...before.documents.entries()], 'Tool preferences leave decoded document records unchanged');
    evidence.push({ drawn });await capture('pencil-actual-native-stroke');
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${modifier}+z`);await settle();
    assert.deepEqual((await recordState()).locals, before.locals, 'One Undo removes the created stroke, not a tool-preference transaction');
    await page.keyboard.press(`${modifier}+Shift+z`);await settle();assert.deepEqual((await recordState()).locals, after.locals);
    await page.reload();await settle();assert.deepEqual((await recordState()).locals, after.locals);
    checks.push('Real native Pencil creation consumes the tool paint/geometry metadata, adds exactly one Undo/Redo action and survives cold reload');
  } catch (error) {
    failure = { phase, message: String(error?.stack || error).slice(0, 6000) };await shot('pencil-failure');throw error;
  } finally {
    page.off('console', onConsole);
    await emitArtifact('inspector-pencil-evidence.json', JSON.stringify({ react, checks, warnings, evidence, failure: failure || null }, null, 2) + '\n');
  }
  assert.deepEqual(warnings, []);
}

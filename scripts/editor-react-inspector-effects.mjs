import assert from 'node:assert/strict';
import { createInspectorExportFixture } from './editor-react-inspector-export.mjs';
import { materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';
import { DESIGN_SHADER_FILL_PRESETS } from '../apps/viewer_app/viewer-app/shader-presets.js';

const NAME = 'Inspector Effects React fixture', MARKER = 'editor-inspector-effects-react-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
export function createInspectorEffectsFixture() {
  const fixture = createInspectorExportFixture();fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  const effect = { type: 'DROP_SHADOW', visible: true, blendMode: 'NORMAL', radius: 6.25, spread: -1.5, offset: { x: 2.125, y: 7.25 },
    color: 'rgba(16, 32, 64, 0.4)', showShadowBehindNode: false, privateEffectMetadata: { retained: true } };
  fixture.nodes.find(node => node.id === 'inspector-rectangle').effects = [effect, { ...effect, type: 'INNER_SHADOW', radius: 10.5, privateEffectMetadata: { second: true } }];
  fixture.nodes.find(node => node.id === 'inspector-sibling').effects = structuredClone(fixture.nodes.find(node => node.id === 'inspector-rectangle').effects);
  fixture.figmigEditorState.fileName = NAME;
  fixture.figmigEditorState.localObjects = fixture.figmigEditorState.localObjects.map(record => ({ ...record, id: 'effects-local', label: 'Local Effects', width: 21.95,
    height: 21, privateEffectsLocal: { retained: true }, variableModeBySet: [{ setId: 'effects-colors', modeId: 'light' }],
    effects: structuredClone(fixture.nodes.find(node => node.id === 'inspector-rectangle').effects) }));
  const style = (id, name, fills) => ({ id, key: id, version: 'local:1', type: 'ROUNDED_RECTANGLE', styleType: 'FILL',
    pageId: null, parentId: null, visible: true, locked: false, opacity: 1, strokes: [], effects: [], name, fills });
  fixture.nodes.push(style('local-style-fill-effects-s1', 'Effects Solid', [{ type: 'SOLID', color: '#4455AA', opacity: .65, visible: true, blendMode: 'NORMAL' }]),
    style('local-style-fill-effects-s2', 'Effects Gradient', [{ type: 'GRADIENT_LINEAR', opacity: 1, visible: true, blendMode: 'NORMAL',
      gradientStops: [{ position: 0, color: '#112233' }, { position: 1, color: '#556677' }] }]));
  fixture.variableCollections = [{ id: 'effects-colors', name: 'Effects Colors', defaultModeId: 'light',
    modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] }];
  fixture.variables = [{ id: 'effects-color-value', collectionId: 'effects-colors', name: 'Effects Color', resolvedType: 'COLOR',
    values: [{ modeId: 'light', value: { colorValue: { r: 1, g: 0, b: 0, a: 1 } } },
      { modeId: 'dark', value: { colorValue: { r: .2, g: .4, b: .6, a: 1 } } }] },
  { id: 'effects-color-alias', collectionId: 'effects-colors', name: 'Effects Alias', resolvedType: 'COLOR',
    values: ['light', 'dark'].map(modeId => ({ modeId, value: { type: 'ALIAS', resolvedType: 'COLOR', aliasId: 'effects-color-value' } })) }];
  fixture.pages[0].variableModeBySet = [{ setId: 'effects-colors', modeId: 'dark' }];
  return fixture;
}

/** Loopback fixture and genuine mounted actions only. No command, record,
 * history, renderer, network or state-provider override is installed. */
export async function checkInspectorEffects({ page, checks, shot, emitArtifact }) {
  assert.equal(process.env.FIGMIG_EDITOR_FOCUS_CHECK, 'inspector-effects');
  const url = new URL(page.url());assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.deepEqual(url.searchParams.getAll('manifest'), ['/fixture.json']);assert.equal(url.searchParams.get('audit'), '1');
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', 'restore-local-scene'].includes(key));
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();assert.equal(fixture.meta.file_name, NAME);assert.equal(fixture.meta.migration_fixture, MARKER);
  const evidence = [], warnings = [];let phase = 'bootstrap', failure = null;
  const onConsole = message => { if (message.type() === 'warning' && /Effects (interaction failed|color)/.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);
  const settle = async () => { await page.waitForFunction(() => document.body.classList.contains('viewer-ready') && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); };
  const section = () => page.locator('#inspector-body [data-inspector-effects="react"]');
  const settings = () => page.locator('[data-inspector-effects-menus="react"] [data-design-effect-settings-picker]');
  const color = () => page.locator('[data-editor-paint-host="react"][data-paint-host-collection="effects"] [data-paint-editor-root="true"]');
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`);
  const select = async (id, additive = false) => { await layer(id).click({ modifiers: additive ? [modifier] : [] });await settle();await section().waitFor(); };
  const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const records = async () => { const saved = await scene(), result = materializeInspectorFillRecords(fixture, saved);return { documents: [...result.documents.values()], locals: result.locals }; };
  const document = async id => (await records()).documents.find(record => record.id === id);
  const history = async redo => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle(); };
  const capture = async name => { phase = name;await settle();evidence.push({ name, records: await records(), history: (await scene())?.historyState || null });await shot(name); };
  const roundTrip = async (name, action, verify) => {
    phase = name;const before = await records(), count = (await scene())?.historyState?.undo?.length || 0;
    await action();await settle();const after = await records();verify(after);assert.equal((await scene()).historyState.undo.length, count + 1);
    await capture(name);await history(false);assert.deepEqual(await records(), before);await history(true);assert.deepEqual(await records(), after);
  };
  const open = async (index = 0) => { if (!await settings().count()) await section().locator(`[data-design-menu-trigger="effect-settings-${index}"]`).click();await settings().waitFor();await settle(); };
  const close = async () => { if (await settings().count()) { await settings().getByRole('button', { name: 'Close', exact: true }).click();await settle(); } };
  const type = async value => { await open();await settings().locator('[data-design-effect-settings-submenu="type"]').click();await settings().locator(`[role="menuitemradio"][data-design-value="${value}"]`).click();await settle(); };
  const input = field => settings().locator(`[data-design-effect-field="${field}"]`);
  const edit = async (field, value, terminal = 'Enter') => { await open();await input(field).fill(value);await input(field).press(terminal);await settle(); };
  try {
    url.searchParams.delete('restore-local-scene');url.hash = 'page=page-1';await page.goto(url.href);await settle();
    if (!await layer('inspector-rectangle').count()) { await page.locator('#sidebar-panel [data-toggle-id="frame-a"]').click();await settle(); }
    await select('inspector-rectangle');assert.equal(await section().count(), 1);assert.equal(await section().locator('.design-effect-row').count(), 2);
    assert.equal(await section().locator('.design-effect-button-label').first().innerText(), 'Inner shadow');await capture('effects-react-initial');
    checks.push('The mounted Atomic Effects section retains one owner and the authored reverse stack');
    await roundTrip('effects-added-default', () => section().getByRole('button', { name: 'Add effect', exact: true }).click(), value => {
      const record = value.documents.find(node => node.id === 'inspector-rectangle');assert.equal(record.effects.length, 3);
      const effect = record.effects[2];assert.equal(effect.radius, 4);assert.equal(effect.spread, 0);assert.deepEqual(effect.offset, { x: 0, y: 4 });assert.equal(effect.color, 'rgba(0,0,0,0.25)');
      assert.deepEqual(record.effects.slice(0, 2), fixture.nodes.find(node => node.id === record.id).effects);
    });
    await roundTrip('effects-remove-row', () => section().locator('[data-design-effect-remove="2"]').click(), value => assert.equal(value.documents.find(node => node.id === 'inspector-rectangle').effects.length, 2));
    checks.push('Add and Remove preserve full authored rows with one actual native Undo/Redo each');
    await roundTrip('effects-live-typed-expression', async () => {
      await open();const field = input('offset.x');await field.fill('1');await field.fill('10');await field.fill('100');assert.equal(await field.inputValue(), '100');
      assert.equal(await field.evaluate(element => document.activeElement === element), true);
      await field.fill('100 + 2');await field.press('Enter');await settle();const count = (await scene()).historyState.undo.length;
      await field.press('Enter');await settle();assert.equal((await scene()).historyState.undo.length, count);
    }, value => assert.equal(value.documents.find(node => node.id === 'inspector-rectangle').effects[0].offset.x, 102));
    checks.push('Live valid input retains focus and the complete draft; strict expressions and repeated Enter own one history gesture');
    await open();const beforeCancel = await records(), cancelHistory = (await scene()).historyState.undo.length;
    await input('radius').fill('49');await input('radius').fill('-');await input('radius').press('Enter');assert.equal(await input('radius').getAttribute('aria-invalid'), 'true');
    await capture('effects-invalid-draft');await input('radius').press('Escape');await settle();assert.deepEqual(await records(), beforeCancel);assert.equal((await scene()).historyState.undo.length, cancelHistory);
    await capture('effects-live-cancelled');checks.push('Invalid Enter retains the draft; Escape restores complete effect metadata without a history entry');
    await roundTrip('effects-inner-shadow-type', () => type('INNER_SHADOW'), value => assert.equal(value.documents.find(node => node.id === 'inspector-rectangle').effects[0].type, 'INNER_SHADOW'));
    await open();await settings().locator('[data-design-effect-settings-submenu="blend"]').click();await capture('effects-blend-menu');
    await roundTrip('effects-shadow-blend', () => settings().locator('[role="menuitemcheckbox"][data-design-value="MULTIPLY"]').click(), value => assert.equal(value.documents.find(node => node.id === 'inspector-rectangle').effects[0].blendMode, 'MULTIPLY'));
    await open();await settings().locator('[data-design-effect-settings-submenu="type"]').click();await page.keyboard.press('End');await page.keyboard.press('Home');await page.keyboard.press('Escape');await settle();
    assert.equal(await settings().count(), 1);assert.equal(await settings().locator('[data-design-effect-settings-submenu="type"]').evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Escape');await settle();assert.equal(await settings().count(), 0);
    assert.equal(await section().locator('[data-design-menu-trigger="effect-settings-0"]').evaluate(element => document.activeElement === element), true);
    checks.push('Native Type/Blend commands, nested menu keyboard navigation and Escape return focus without changing canvas selection');
    if (process.env.FIGMIG_EDITOR_EFFECTS_SHADER === '1') {
      const shader = () => page.locator('[data-inspector-effects-shader="react"] .design-shader-effect-picker');
      const upgrade = () => page.locator('[data-inspector-effects-shader="react"] .design-shader-upgrade-overlay');
      const shaderBefore = await records(), shaderHistory = (await scene()).historyState.undo.length;
      await type('SHADER');await shader().waitFor();
      assert.equal(await settings().count(), 1);assert.equal(await page.locator('#design-flyout-root .design-shader-effect-picker').count(), 0);
      assert.equal(await shader().getByRole('searchbox').evaluate(element => element === document.activeElement), true);
      assert.deepEqual(await records(), shaderBefore);assert.equal((await scene()).historyState.undo.length, shaderHistory);
      await capture('effects-react-shader-gallery');
      const search = shader().getByRole('searchbox');await search.evaluate(element => { element.dataset.retainedEffectShaderSearch = 'true'; });
      await search.fill('NEb');assert.equal(await search.evaluate(element => element.dataset.retainedEffectShaderSearch), 'true');
      assert.equal(await search.evaluate(element => element === document.activeElement), true);assert.equal(await shader().locator('.design-shader-fill-tile').count(), 1);
      await capture('effects-react-shader-search');await search.fill('no shader match');assert.equal(await shader().locator('.design-shader-fill-tile').count(), 0);
      assert.equal(await shader().locator('.design-shader-fill-empty').innerText(), 'No matching shader fills.');await capture('effects-react-shader-empty');
      await search.fill('');await search.press('Escape');await settle();assert.equal(await shader().count(), 0);
      assert.equal(await settings().locator('[data-design-effect-settings-submenu="type"]').evaluate(element => element === document.activeElement), true);
      checks.push('React Effect Shader retains its native parent, exact search input/focus and empty result; opening/search/Escape author no records and return parent focus');
      for (const preset of DESIGN_SHADER_FILL_PRESETS) {
        await roundTrip(`effects-react-shader-${preset.id}`, async () => {
          await type('SHADER');await shader().getByRole('button', { name: preset.name, exact: true }).click();
        }, value => {
          const before = structuredClone(shaderBefore), record = before.documents.find(node => node.id === 'inspector-rectangle');
          record.effects[0] = { ...record.effects[0], type: 'SHADER', shaderPreset: preset.id, shaderName: preset.name, shaderPreview: preset.preview };
          delete record.effects[0].showShadowBehindNode;assert.deepEqual(value, before);
        });
        assert.equal(await shader().count(), 0);
      }
      checks.push('All nine actual Effect Shader presets change complete canonical records once, preserve sibling/geometry/private metadata and pass native Undo/Redo');
      const unchanged = await records(), unchangedHistory = (await scene()).historyState.undo.length;
      await type('SHADER');await shader().getByRole('button', { name: 'Pattern grid', exact: true }).click();await settle();
      assert.deepEqual(await records(), unchanged);assert.equal((await scene()).historyState.undo.length, unchangedHistory);
      await page.reload();await settle();await section().waitFor();assert.deepEqual(await records(), unchanged);await capture('effects-react-shader-cold-reload');
      checks.push('An unchanged Shader preset creates no history receipt and the complete final Shader records survive a cold reload');
      await type('SHADER');await shader().getByRole('button', { name: 'Create with agents', exact: true }).click();await settle();
      assert.deepEqual(await records(), unchanged);assert.equal((await scene()).historyState.undo.length, unchangedHistory);
      await shader().getByRole('button', { name: /Create new/ }).click();await upgrade().waitFor();await settle();
      await upgrade().locator('img').evaluate(image => image.complete ? undefined : new Promise(resolve => { image.addEventListener('load', resolve, { once: true });image.addEventListener('error', resolve, { once: true }); }));
      assert.equal(await upgrade().locator('img').evaluate(image => image.complete && image.naturalWidth > 0), true, 'The local Figmig logo must load');
      assert.equal(await shader().count(), 0);assert.equal(await settings().count(), 1);
      assert.equal(await upgrade().getByRole('link', { name: 'Learn more', exact: true }).getAttribute('href'), '/design/assets/help.html#agents');
      await upgrade().getByRole('button', { name: 'How to apply a preset', exact: true }).click();await settle();
      assert.deepEqual(await records(), unchanged);assert.equal((await scene()).historyState.undo.length, unchangedHistory);
      await upgrade().getByRole('link', { name: 'Learn more', exact: true }).focus();await page.keyboard.press('Tab');
      assert.equal(await upgrade().getByRole('button', { name: 'Close', exact: true }).evaluate(element => element === document.activeElement), true);
      await capture('effects-react-shader-upgrade');await page.keyboard.press('Escape');await settle();assert.equal(await upgrade().count(), 0);
      assert.equal(await settings().locator('[data-design-effect-settings-submenu="type"]').evaluate(element => element === document.activeElement), true);
      checks.push('The shader help dialog keeps keyboard focus and preserves history');
      await close();for (let i = 0; i < DESIGN_SHADER_FILL_PRESETS.length; i++) await history(false);
      assert.deepEqual(await records(), shaderBefore);
    }
    for (const value of ['LAYER_BLUR', 'BACKGROUND_BLUR', 'NOISE', 'GRAIN', 'GLASS', 'DROP_SHADOW']) {
      await type(value);assert.equal((await document('inspector-rectangle')).effects[0].type, value);await capture(`effects-settings-${value.toLowerCase()}`);
      if (value === 'LAYER_BLUR') { await settings().locator('[data-design-effect-choice-value="PROGRESSIVE"]').click();await edit('progressiveStart', '2.5');assert.equal((await document('inspector-rectangle')).effects[0].progressiveStart, 2.5); }
      if (value === 'NOISE') { await settings().locator('[data-design-effect-choice-value="DUOTONE"]').click();await edit('noiseSize.x', '1.25');assert.equal((await document('inspector-rectangle')).effects[0].noiseSize.x, 1.25); }
      if (value === 'GRAIN') { await edit('textureSize.y', '0.75');await settings().locator('[data-design-effect-checkbox="clipToShape"]').check();assert.equal((await document('inspector-rectangle')).effects[0].clipToShape, true); }
      if (value === 'GLASS') { await edit('lightAngle', '-25');await edit('refraction', '63');assert.equal((await document('inspector-rectangle')).effects[0].lightAngle, -25);assert.equal((await document('inspector-rectangle')).effects[0].refraction, 63); }
      await close();
    }
    checks.push('All seven current effect settings families mount real authored controls; Progressive, Noise, Texture and Glass commands persist');
    await open();await settings().locator('[data-design-effect-color-field="hex"]').fill('446688');await settings().locator('[data-design-effect-color-field="hex"]').press('Enter');
    await settings().locator('[data-design-effect-color-field="opacity"]').fill('25');await settings().locator('[data-design-effect-color-field="opacity"]').press('Enter');await settle();
    assert.equal((await document('inspector-rectangle')).effects[0].color, 'rgba(68, 102, 136, 0.25)');await capture('effects-color-alpha');await close();
    checks.push('The typed Hex/Opacity controls change native alpha while preserving private effect metadata');
    const openColor = async () => { await open();assert.equal(await page.evaluate(() => window.FigmigEditorUI.isPaintEditorReady('effects')), true);
      await settings().locator('[data-design-effect-color-open="0"]').click();
      await emitArtifact('color-open-diagnostic.json', JSON.stringify(await page.evaluate(() => ({
        ready: window.FigmigEditorUI.isPaintEditorReady('effects'), open: window.FigmigEditorUI.isPaintEditorOpen('effects'),
        entrance: window.FigmigEditorUI.readPaintEditorEntrance(), ui: window.FigmigEditorUI.readPaintEditorUi(),
      })), null, 2) + '\n');
      await color().waitFor();await settle(); };
    phase = 'react-color-handoff';await openColor();assert.equal(await settings().count(), 1);
    assert.equal(await page.locator('#design-flyout-root [data-color-picker-popover],#design-flyout-root [data-design-effect-settings-picker]').count(), 0);
    assert.equal(await section().locator('[data-design-menu-trigger="effect-settings-0"]').getAttribute('aria-expanded'), 'true');
    await capture('effects-react-color-handoff');
    const beforeColor = await records();
    await roundTrip('effects-react-color-hex', async () => {
      const field = color().locator('[data-paint-editor-field="hex"]');await field.evaluate(element => { element.dataset.effectsRetainedInput = 'true'; });
      await field.fill('112233');assert.equal(await field.evaluate(element => element.dataset.effectsRetainedInput), 'true');
      assert.equal(await field.evaluate(element => document.activeElement === element), true);assert.equal(await settings().count(), 1);
      await field.press('Enter');await settle();const count = (await scene()).historyState.undo.length;
      await page.keyboard.press('Enter');await settle();assert.equal((await scene()).historyState.undo.length, count);
      assert.equal(await color().count(), 1);assert.equal(await settings().count(), 1);
    }, value => {
      const expected = structuredClone(beforeColor);expected.documents.find(node => node.id === 'inspector-rectangle').effects[0].color = 'rgba(17, 34, 51, 0.25)';
      assert.deepEqual(value, expected);
    });
    checks.push('Shared React Effect Color retains its parent and input focus, changes only authored color and owns one native Undo/Redo gesture');
    await openColor();
    await roundTrip('effects-react-color-opacity-arrows', async () => {
      const opacity = color().locator('[data-paint-editor-field="opacity"]');await opacity.focus();
      await opacity.press('ArrowUp');await opacity.press('Shift+ArrowUp');await opacity.press('Alt+ArrowUp');await opacity.press('Enter');
    }, value => assert.equal(value.documents.find(node => node.id === 'inspector-rectangle').effects[0].color, 'rgba(17, 34, 51, 0.37)'));
    checks.push('Shared Effects opacity text fields retain 1, Shift 10 and Alt 1 native steps as one complete Undo/Redo gesture');
    await openColor();const beforeModels = await records();
    for (const model of ['RGB', 'HSL', 'HSB', 'CSS', 'Hex']) {
      await color().getByRole('combobox', { name: 'Color format', exact: true }).click();
      await color().getByRole('option', { name: model, exact: true }).click();await settle();assert.equal(await settings().count(), 1);
      assert.equal(await color().getByRole('combobox', { name: 'Color format', exact: true }).innerText(), model);assert.deepEqual(await records(), beforeModels);
    }
    await capture('effects-react-color-models');
    await color().getByRole('button', { name: 'Close', exact: true }).click();await settle();assert.equal(await settings().count(), 1);
    assert.equal(await settings().locator('[data-design-effect-color-open="0"]').evaluate(element => document.activeElement === element), true);
    await openColor();await settings().getByRole('button', { name: 'Close', exact: true }).click();await settle();assert.equal(await color().count(), 0);assert.equal(await settings().count(), 0);
    checks.push('Color model menus stay inside the captured Effect owner; child close returns focus and parent close retires both portals');
    await openColor();await color().getByRole('tab', { name: 'Libraries', exact: true }).click();await settle();
    assert.equal(await color().getByRole('button', { name: 'Effects Gradient', exact: true }).isDisabled(), true);
    const beforeStyle = await records();
    await roundTrip('effects-react-color-solid-library', async () => color().getByRole('button', { name: 'Effects Solid', exact: true }).click(), value => {
      const expected = structuredClone(beforeStyle);expected.documents.find(node => node.id === 'inspector-rectangle').effects[0].color = 'rgba(68, 85, 170, 0.65)';assert.deepEqual(value, expected);
    });
    await openColor();await color().getByRole('tab', { name: 'Libraries', exact: true }).click();const beforeVariable = await records();
    await roundTrip('effects-react-color-variable-library', async () => color().getByRole('button', { name: 'Effects Alias', exact: true }).click(), value => {
      const expected = structuredClone(beforeVariable), effect = expected.documents.find(node => node.id === 'inspector-rectangle').effects[0];
      effect.color = 'rgba(51, 102, 153, 0.65)';effect.colorVariableId = 'effects-color-alias';assert.deepEqual(value, expected);
    });
    checks.push('Real Solid style and COLOR alias Libraries edit Effects only, preserve complete Fill/Stroke stacks and geometry, and use captured page modes');
    await openColor();await color().getByRole('tab', { name: 'Custom', exact: true }).click();const beforeDetach = await records();
    await roundTrip('effects-react-color-variable-detached', async () => {
      const field = color().locator('[data-paint-editor-field="hex"]');await field.fill('112233');await field.press('Enter');
    }, value => {
      const expected = structuredClone(beforeDetach), effect = expected.documents.find(node => node.id === 'inspector-rectangle').effects[0];
      effect.color = 'rgba(17, 34, 51, 0.65)';delete effect.colorVariableId;assert.deepEqual(value, expected);
    });
    checks.push('Explicit Custom color detaches only the captured COLOR binding and preserves authored alpha and complete history');
    phase = 'react-style-handoff';await section().getByRole('button', { name: 'Effects, Apply styles', exact: true }).click();await settle();
    const nativeStyles = page.locator('[data-effect-styles-host="react"] .design-effect-styles-popover');await nativeStyles.waitFor();assert.equal(await nativeStyles.count(), 1);
    assert.equal(await page.locator('#design-flyout-root .design-effect-styles-popover').count(), 0);
    assert.equal(await section().getByRole('button', { name: 'Effects, Apply styles', exact: true }).getAttribute('aria-expanded'), 'true');
    await capture('effects-react-style-handoff');await nativeStyles.getByRole('button', { name: 'Close', exact: true }).click();await settle();
    checks.push('The captured React Style destination opens through the retained React header without a duplicate native owner');
    await select('layer-local:effects-local');await roundTrip('effects-local-numeric', () => edit('radius', '15.25'), value => {
      const record = value.locals.find(node => node.id === 'effects-local');assert.equal(record.effects[0].radius, 15.25);assert.equal(record.width, 21.95);assert.equal(record.height, 21);assert.deepEqual(record.privateEffectsLocal, { retained: true });
    });await close();checks.push('Local Effects use the same native writer while preserving fractional geometry and exact native Undo/Redo');
    await openColor();await color().getByRole('tab', { name: 'Libraries', exact: true }).click();const beforeLocalColor = await records();
    await roundTrip('effects-react-local-color-variable', async () => color().getByRole('button', { name: 'Effects Alias', exact: true }).click(), value => {
      const expected = structuredClone(beforeLocalColor), effect = expected.locals.find(node => node.id === 'effects-local').effects[0];
      effect.color = 'rgba(255, 0, 0, 0.4)';effect.colorVariableId = 'effects-color-alias';assert.deepEqual(value, expected);
    });await close();checks.push('Local Effect COLOR alias resolution consumes its own Light mode and preserves exact fractional geometry and metadata');
    await select('inspector-rectangle');await select('layer-local:effects-local', true);assert.equal(await section().locator('[data-design-effect-remove]').count(), 0);
    await roundTrip('effects-mixed-numeric', () => edit('radius', '27.25'), value => {
      assert.equal(value.documents.find(node => node.id === 'inspector-rectangle').effects[0].radius, 27.25);assert.equal(value.locals.find(node => node.id === 'effects-local').effects[0].radius, 27.25);
    });await close();checks.push('A captured document/local selection edits compatible effects as one complete native history batch');
    await openColor();await color().getByRole('tab', { name: 'Libraries', exact: true }).click();const beforeMixedColor = await records();
    await roundTrip('effects-react-mixed-color-variable', async () => color().getByRole('button', { name: 'Effects Alias', exact: true }).click(), value => {
      const expected = structuredClone(beforeMixedColor);
      const documentEffect = expected.documents.find(node => node.id === 'inspector-rectangle').effects[0], localEffect = expected.locals.find(node => node.id === 'effects-local').effects[0];
      documentEffect.color = 'rgba(51, 102, 153, 0.65)';documentEffect.colorVariableId = 'effects-color-alias';
      localEffect.color = 'rgba(255, 0, 0, 0.4)';localEffect.colorVariableId = 'effects-color-alias';assert.deepEqual(value, expected);
    });await close();checks.push('Mixed Effect Color resolves each captured lineage independently inside one complete native Undo/Redo batch');
    await select('inspector-rectangle');const beforeReload = await records();await page.reload();await settle();await select('inspector-rectangle');assert.deepEqual(await records(), beforeReload);
    await capture('effects-cold-reload');checks.push('Cold reload restores complete native document/local effects and history');
    if (process.env.FIGMIG_EDITOR_EFFECTS_SHADER === '1') {
      await type('SHADER');await page.locator('[data-inspector-effects-shader="react"] .design-shader-effect-picker').waitFor();
      await capture('effects-react-shader-before-page-retirement');assert.deepEqual(await records(), beforeReload);
    }
    await page.locator('#page-tabs [data-page-id="inspector-other-page"]').click();await settle();assert.equal(await section().count(), 0);
    if (process.env.FIGMIG_EDITOR_EFFECTS_SHADER === '1') {
      assert.equal(await page.locator('[data-inspector-effects-shader="react"], [data-inspector-effects-menus="react"]').count(), 0);
      assert.deepEqual(await records(), beforeReload);checks.push('A real Page switch retires the mounted Shader gallery and its parent without authoring or reviving the old entrance');
    }
    assert.deepEqual(await page.locator('#scene-gpu-layer,#scene-gpu-overlay-layer').evaluateAll(elements => elements.map(element => element.dataset.engineRuntime)), ['wasm', 'wasm']);
    checks.push('No-selection Page routing retires the Effects section and both visible engines remain on WASM');
    assert.deepEqual(warnings, []);
  } catch (error) { failure = { phase, message: error.message };throw error; }
  finally { page.off('console', onConsole);await emitArtifact('effects-react-evidence.json', JSON.stringify({ failure, warnings, evidence }, null, 2) + '\n'); }
}

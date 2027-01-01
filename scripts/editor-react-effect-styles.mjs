import assert from 'node:assert/strict';
import { DESIGN_SHADER_FILL_PRESETS } from '../apps/viewer_app/viewer-app/shader-presets.js';
import { createInspectorEffectsFixture } from './editor-react-inspector-effects.mjs';
import { materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';
const NAME = 'Inspector Effect Styles React fixture', MARKER = 'editor-effect-styles-react-v1';
const SEED = 'local-style-effect-effects-s1', modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
export function createEffectStylesFixture() {
  const fixture = createInspectorEffectsFixture();fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };fixture.figmigEditorState.fileName = NAME;
  const node = fixture.nodes.find(node => node.id === 'inspector-rectangle');
  const style = { id: SEED, key: SEED, version: 'local:1', type: 'ROUNDED_RECTANGLE', styleType: 'EFFECT', pageId: null, parentId: null,
    name: 'Shadows/Soft', styleDescription: 'Shared soft shadow', visible: true, locked: false, opacity: 1, fills: [], strokes: [],
    effects: [{ ...structuredClone(node.effects[0]), radius: 18.25, privateEffectMetadata: { shared: true } }], privateStyleMetadata: { kept: true }, sortPosition: 'a' };
  fixture.nodes.push(style, { ...structuredClone(style), id: 'local-style-effect-effects-s2', key: 'local-style-effect-effects-s2', name: 'Blur/Background', sortPosition: 'b',
    effects: [{ type: 'BACKGROUND_BLUR', visible: true, radius: 12, blendMode: 'NORMAL' }] });
  return fixture;
}

/** Real loader, authored records and user actions. No writer/history/rendering
 * or session provider override is installed in this private loopback fixture. */
export async function checkEffectStyles({ page, checks, shot, emitArtifact }) {
  assert.equal(process.env.FIGMIG_EDITOR_FOCUS_CHECK, 'effect-styles');
  const url = new URL(page.url());assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));assert.equal(url.pathname, '/design/');
  assert.deepEqual(url.searchParams.getAll('manifest'), ['/fixture.json']);assert.equal(url.searchParams.get('audit'), '1');
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();assert.deepEqual(fixture, createEffectStylesFixture());
  const evidence = [], warnings = [];let phase = 'bootstrap', failure = null;
  const onConsole = message => { if (message.type() === 'warning' && /Effect styles operation|Effects (interaction failed|color)/.test(message.text())) warnings.push(message.text()); };page.on('console', onConsole);
  const settle = async () => { await page.waitForFunction(() => document.body.classList.contains('viewer-ready') && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); };
  const section = () => page.locator('#inspector-body [data-inspector-effects="react"]'), host = () => page.locator('[data-effect-styles-host="react"]');
  const picker = () => host().getByRole('dialog', { name: 'Effect styles', exact: true });
  const create = () => host().getByRole('dialog', { name: 'Create new effect style', exact: true }), editor = () => host().getByRole('dialog', { name: 'Edit effect style', exact: true });
  const settings = () => page.locator('[data-inspector-effects-menus="react"] [data-design-effect-settings-picker]');
  const color = () => page.locator('[data-editor-paint-host="react"][data-paint-host-collection="effects"][data-paint-host-index="0"] .design-color-picker-popover');
  const select = async (id, additive = false) => { await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click({ modifiers: additive ? [modifier] : [] });await settle();await section().waitFor(); };
  const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const records = async () => { const value = materializeInspectorFillRecords(fixture, await scene(), { allowEffectStyles: true });return { documents: [...value.documents.values()], locals: value.locals }; };
  const history = async redo => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle(); };
  const capture = async name => { phase = name;await settle();evidence.push({ name, records: await records(), history: (await scene())?.historyState || null });await shot(name); };
  const open = async () => { if (!await picker().count()) await section().locator('[data-design-menu-trigger="effects-apply-styles"]').click();await picker().waitFor();await settle(); };
  const roundTrip = async (name, action, verify) => {
    phase = name;const before = await records(), count = (await scene())?.historyState?.undo?.length || 0;await action();await settle();const after = await records();verify(after, before);
    assert.equal((await scene()).historyState.undo.length, count + 1);await capture(name);await history(false);assert.deepEqual(await records(), before);await history(true);assert.deepEqual(await records(), after);
  };
  const withoutEffects = record => { const result = structuredClone(record);for (const key of ['effects', 'effectStyleRef', 'effectStyleName']) delete result[key];return result; };
  const verifyOtherFields = (after, before) => {
    for (const record of before.documents.filter(node => !node.styleType)) assert.deepEqual(withoutEffects(after.documents.find(node => node.id === record.id)), withoutEffects(record));
    for (const record of before.locals) assert.deepEqual(withoutEffects(after.locals.find(node => node.id === record.id)), withoutEffects(record));
  };
  try {
    url.searchParams.delete('restore-local-scene');url.hash = 'page=page-1';await page.goto(url.href);await settle();
    if (!await page.locator('#sidebar-panel .layer-row[data-node-id="inspector-rectangle"]').count()) { await page.locator('#sidebar-panel [data-toggle-id="frame-a"]').click();await settle(); }
    await select('inspector-rectangle');await open();assert.equal(await page.locator('#design-flyout-root .design-effect-styles-popover').count(), 0);
    assert.equal(await picker().locator('[data-design-effect-style-id]').count(), 2);await capture('effect-styles-catalog');
    const beforeQuery = await records(), initialRect = await picker().boundingBox();const search = picker().getByRole('searchbox', { name: 'Search', exact: true });
    await search.evaluate(element => { element.dataset.retainedStylesSearch = 'true'; });await search.fill('unmatched');await settle();
    assert.equal(await search.evaluate(element => element.dataset.retainedStylesSearch), 'true');assert.deepEqual(await picker().boundingBox(), initialRect);assert.deepEqual(await records(), beforeQuery);
    assert.equal(await picker().getByText('No styles match this search.', { exact: true }).count(), 1);await capture('effect-styles-search-empty');
    await picker().getByRole('button', { name: 'Clear search', exact: true }).click();await settle();assert.equal(await search.inputValue(), '');assert.equal(await search.evaluate(element => element === document.activeElement), true);
    const seedRow = picker().locator(`[data-design-effect-style-id="${SEED}"]`);await seedRow.hover();await settle();assert.equal(await seedRow.locator('[role="tooltip"]').evaluate(element => element.classList.contains('is-visible')), true);await capture('effect-styles-description-tooltip');
    checks.push('Real Effect Style catalog, folders, description tooltip and retained search preserve records and placement');
    await roundTrip('effect-styles-single-applied', async () => picker().locator(`[data-design-value="${SEED}"]`).click(), (after, before) => {
      verifyOtherFields(after, before);const record = after.documents.find(node => node.id === 'inspector-rectangle');assert.equal(record.effectStyleName, 'Shadows/Soft');assert.equal(record.effects[0].radius, 18.25);assert.deepEqual(record.effects[0].privateEffectMetadata, { shared: true });
    });checks.push('Applying a real Effect Style changes only authored Effects/style identity and owns complete native Undo/Redo');

    await open();await picker().getByRole('button', { name: 'Create style', exact: true }).click();await create().waitFor();
    await create().getByRole('textbox', { name: 'Name', exact: true }).fill('Linked draft');
    await create().getByRole('button', { name: 'Show more options', exact: true }).click();await settle();
    await create().locator('[data-design-menu-trigger="effect-settings-0"]').click();await settings().waitFor();
    const beforeLinked = await records(), linkedCount = (await scene()).historyState.undo.length;
    const linkedSvg = await create().locator('.design-effect-style-create-preview').innerHTML();
    const linkedRadius = settings().locator('[data-design-effect-field="radius"]');await linkedRadius.fill('20.5');await settle();
    assert.equal(await linkedRadius.inputValue(), '20.5');assert.equal(await section().locator('.design-effect-consumed-style-title').count(), 0);
    assert.notEqual(await create().locator('.design-effect-style-create-preview').innerHTML(), linkedSvg);
    assert.deepEqual(await records(), beforeLinked);assert.equal((await scene()).historyState.undo.length, linkedCount, 'Live preview does not persist before its terminal');
    assert.equal(await create().getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Linked draft');
    await capture('effect-styles-linked-create-live-preview');await linkedRadius.press('Escape');await settle();
    assert.deepEqual(await records(), beforeLinked);assert.equal((await scene()).historyState.undo.length, linkedCount);
    assert.equal(await section().locator('.design-effect-consumed-style-title').getAttribute('aria-label'), 'Shadows/Soft');
    assert.equal(await create().locator('.design-effect-style-create-preview').innerHTML(), linkedSvg);
    assert.equal(await create().getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Linked draft');assert.equal(await settings().count(), 1);
    await capture('effect-styles-linked-create-cancelled');checks.push('Create from a consumed Effect Style detaches only the edited Properties preview; Escape restores complete records and the original style identity without history');
    await settings().locator('[data-design-effect-color-open="0"]').click();await color().waitFor();
    await roundTrip('effect-styles-linked-create-shared-color', async () => {
      const linkedHex = color().locator('[data-paint-editor-field="hex"]');await linkedHex.evaluate(element => { element.dataset.retainedLinkedColor = 'true'; });await linkedHex.fill('445566');await linkedHex.press('Enter');await settle();
      assert.equal(await linkedHex.evaluate(element => element.dataset.retainedLinkedColor), 'true');assert.equal(await settings().count(), 1);
      assert.equal(await create().getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Linked draft');
    }, (after, before) => {
      const expected = structuredClone(before), record = expected.documents.find(node => node.id === 'inspector-rectangle');
      record.effects[0].color = 'rgba(68, 85, 102, 0.4)';record.effectStyleRef = null;record.effectStyleName = '';assert.deepEqual(after, expected);
    });checks.push('Direct shared Color in a linked Create child detaches only that consumed style, preserves its definition and metadata, and owns complete native Undo/Redo');
    await history(false);assert.deepEqual(await records(), beforeLinked);
    await open();await picker().getByRole('button', { name: 'Create style', exact: true }).click();await create().waitFor();
    await create().getByRole('textbox', { name: 'Name', exact: true }).fill('Linked Shader draft');
    await create().getByRole('button', { name: 'Show more options', exact: true }).click();await settle();
    await create().locator('[data-design-menu-trigger="effect-settings-0"]').click();await settings().waitFor();
    await roundTrip('effect-styles-linked-create-react-shader', async () => {
      await settings().locator('[data-design-effect-settings-submenu="type"]').click();await settings().getByRole('menuitemradio', { name: 'Shader', exact: true }).click();
      const shader = page.locator('[data-inspector-effects-shader="react"] .design-shader-effect-picker');await shader.waitFor();
      await shader.getByRole('button', { name: 'Nebula', exact: true }).click();await settle();assert.equal(await shader.count(), 0);
      assert.equal(await create().getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Linked Shader draft');assert.equal(await settings().count(), 1);
    }, (after, before) => {
      const expected = structuredClone(before), record = expected.documents.find(node => node.id === 'inspector-rectangle');
      const preset = DESIGN_SHADER_FILL_PRESETS.find(item => item.id === 'nebula');
      record.effects[0] = { ...record.effects[0], type: 'SHADER', shaderPreset: preset.id, shaderName: preset.name, shaderPreview: preset.preview };
      delete record.effects[0].showShadowBehindNode;record.effectStyleRef = null;record.effectStyleName = '';assert.deepEqual(after, expected);
    });
    checks.push('An explicitly armed linked Create Shader child uses React controls, retains its form and metadata, detaches only Effect identity and passes complete native Undo/Redo');
    await history(false);assert.deepEqual(await records(), beforeLinked);await history(false);

    await open();await picker().getByRole('button', { name: 'Create style', exact: true }).click();await create().waitFor();
    const beforeDraft = await records(), draftCount = (await scene()).historyState.undo.length;
    await create().getByRole('textbox', { name: 'Name', exact: true }).fill('Draft kept');await create().getByRole('textbox', { name: 'Description', exact: true }).fill('Discardable metadata');
    assert.deepEqual(await records(), beforeDraft);assert.equal((await scene()).historyState.undo.length, draftCount);await capture('effect-styles-create-metadata-draft');
    await create().getByRole('button', { name: 'Show more options', exact: true }).click();await settle();
    await create().locator('[data-effect-style-create-action="remove"][data-effect-style-create-index="1"]').click();await settle();
    await create().locator('[data-effect-style-create-action="remove"][data-effect-style-create-index="0"]').click();await settle();
    assert.equal(await create().count(), 1);assert.equal(await create().getByRole('button', { name: 'Create style', exact: true }).isDisabled(), true);
    assert.equal(await create().getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Draft kept');await capture('effect-styles-create-empty');
    await create().getByRole('button', { name: 'Add effect', exact: true }).click();await create().getByRole('menuitem', { name: 'Drop shadow', exact: true }).click();await settle();
    assert.equal(await create().getByRole('button', { name: 'Create style', exact: true }).isEnabled(), true);
    await settings().waitFor();assert.equal(await create().locator('[data-design-menu-trigger="effect-settings-0"]').getAttribute('aria-haspopup'), 'dialog');
    assert.equal((await settings().boundingBox()).x + (await settings().boundingBox()).width, (await create().boundingBox()).x);
    const radius = settings().locator('[data-design-effect-field="radius"]');await radius.fill('12.5');await radius.press('Enter');await settle();
    assert.equal(await create().getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Draft kept');assert.equal(await create().getByRole('textbox', { name: 'Description', exact: true }).inputValue(), 'Discardable metadata');
    const beforeColor = await records(), colorCount = (await scene()).historyState.undo.length;
    await settings().locator('[data-design-effect-color-open="0"]').click();await color().waitFor();
    const hex = color().locator('[data-paint-editor-field="hex"]');await hex.evaluate(element => { element.dataset.retainedStyleColor = 'true'; });await hex.fill('112233');await hex.press('Enter');await settle();
    assert.equal(await hex.evaluate(element => element.dataset.retainedStyleColor), 'true');assert.equal(await settings().count(), 1);
    assert.equal(await create().getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Draft kept');assert.equal((await scene()).historyState.undo.length, colorCount + 1);
    const expectedColor = structuredClone(beforeColor);expectedColor.documents.find(node => node.id === 'inspector-rectangle').effects[0].color = 'rgba(17, 34, 51, 0.25)';assert.deepEqual(await records(), expectedColor);
    await capture('effect-styles-create-shared-color');await color().getByRole('button', { name: 'Close', exact: true }).click();await settle();
    assert.equal(await settings().locator('[data-design-effect-color-open="0"]').evaluate(element => element === document.activeElement), true);
    checks.push('The captured Create child uses shared React Color, retains both parents and metadata, changes only complete Effect RGBA and returns swatch focus');
    await capture('effect-styles-create-live-properties');await settings().getByRole('button', { name: 'Close', exact: true }).click();await settle();
    assert.equal(await create().locator('[data-design-menu-trigger="effect-settings-0"]').evaluate(element => element === document.activeElement), true);
    const beforeShader = await records(), shaderCount = (await scene()).historyState.undo.length;
    await create().getByRole('button', { name: 'Add effect', exact: true }).click();await create().getByRole('menuitem', { name: 'Shader', exact: true }).click();await settle();
    const shader = page.locator('[data-inspector-effects-shader="react"] .design-shader-effect-picker');await shader.waitFor();
    const nativeParentRect = await settings().boundingBox();assert.equal(nativeParentRect.x + nativeParentRect.width, (await create().boundingBox()).x);
    assert.equal(await create().getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Draft kept');assert.deepEqual(await records(), beforeShader);assert.equal((await scene()).historyState.undo.length, shaderCount);
    await capture('effect-styles-create-react-shader-handoff');await shader.getByRole('button', { name: 'Close', exact: true }).click();await settle();
    await settings().waitFor();assert.equal(await page.locator('#design-flyout-root .design-effect-settings-popover').count(), 0);
    await settings().getByRole('button', { name: 'Close', exact: true }).click();await settle();
    assert.equal(await create().locator('[data-design-menu-trigger="effect-settings-0"]').evaluate(element => element === document.activeElement), true);
    checks.push('Adding an ordinary Effect opens its captured form Settings; Shader shares React presentation with captured Effect commands without inventing an effect or losing metadata');
    const beforeDiscard = await records();await create().getByRole('button', { name: 'Close', exact: true }).click();await settle();assert.deepEqual(await records(), beforeDiscard);
    assert.equal(await picker().getByRole('button', { name: 'Create style', exact: true }).evaluate(element => element === document.activeElement), true);
    checks.push('Create metadata is discardable while Properties edit live; the empty form stays open, shared defaults return, child close restores the form row and metadata close keeps authored edits');
    await picker().getByRole('button', { name: 'Close', exact: true }).click();for (let i = 0; i < 5; i++) await history(false);assert.deepEqual(await records(), beforeDraft);

    await select('layer-local:effects-local', true);await open();assert.equal(await picker().getByRole('button', { name: 'Create style', exact: true }).isEnabled(), true);
    await picker().getByRole('button', { name: 'Create style', exact: true }).click();await create().getByRole('textbox', { name: 'Name', exact: true }).fill('Created/Shared');await create().getByRole('textbox', { name: 'Description', exact: true }).fill('Created across both owners');
    let createdId;
    await roundTrip('effect-styles-created-mixed', async () => create().getByRole('button', { name: 'Create style', exact: true }).click(), (after, before) => {
      verifyOtherFields(after, before);const style = after.documents.find(node => node.styleType === 'EFFECT' && node.name === 'Created/Shared');assert.ok(style);createdId = style.id;
      assert.equal(style.styleDescription, 'Created across both owners');assert.equal(style.effects.length, 2);
      assert.equal(after.documents.find(node => node.id === 'inspector-rectangle').effectStyleName, 'Created/Shared');assert.equal(after.locals.find(node => node.id === 'effects-local').effectStyleName, 'Created/Shared');
    });checks.push('Create reads the latest common stack and links complete document/local owners in one native history transaction');

    await open();await picker().locator(`[data-design-style-picker-action="edit-effect-style"][data-design-style-id="${createdId}"]`).click();await editor().waitFor();
    await roundTrip('effect-styles-mixed-linked-rename', async () => {
      const input = editor().getByRole('textbox', { name: 'Name', exact: true });await input.evaluate(element => { element.dataset.retainedStyleName = 'true'; });await input.fill('Created/Renamed');await input.press('Enter');await settle();
      assert.equal(await input.evaluate(element => element.dataset.retainedStyleName), 'true');const count = (await scene()).historyState.undo.length;await input.press('Enter');await settle();assert.equal((await scene()).historyState.undo.length, count);
    }, (after, before) => { verifyOtherFields(after, before);assert.equal(after.documents.find(node => node.id === createdId).name, 'Created/Renamed');
      assert.equal(after.documents.find(node => node.id === 'inspector-rectangle').effectStyleName, 'Created/Renamed');assert.equal(after.locals.find(node => node.id === 'effects-local').effectStyleName, 'Created/Renamed'); });
    await open();await picker().locator(`[data-design-style-picker-action="edit-effect-style"][data-design-style-id="${createdId}"]`).click();await editor().waitFor();
    await roundTrip('effect-styles-mixed-linked-visibility', async () => editor().locator('[data-effect-style-editor-action="toggle"][data-effect-style-editor-index="0"]').uncheck(), (after, before) => {
      verifyOtherFields(after, before);for (const node of [after.documents.find(node => node.id === createdId), after.documents.find(node => node.id === 'inspector-rectangle'), after.locals.find(node => node.id === 'effects-local')]) assert.equal(node.effects[0].visible, false);
    });checks.push('Edit metadata and stack controls preserve retained fields, propagate to document/local consumers and own complete native Undo/Redo');
    await open();await picker().locator(`[data-design-style-picker-action="edit-effect-style"][data-design-style-id="${createdId}"]`).click();await editor().waitFor();
    await roundTrip('effect-styles-mixed-deleted', async () => editor().getByRole('button', { name: 'Delete style', exact: true }).click(), (after, before) => {
      verifyOtherFields(after, before);assert.equal(after.documents.some(node => node.id === createdId), false);
      for (const node of [after.documents.find(node => node.id === 'inspector-rectangle'), after.locals.find(node => node.id === 'effects-local')]) { assert.equal(node.effectStyleRef, null);assert.equal(node.effectStyleName, ''); }
    });checks.push('Deleting a linked Effect Style preserves painted effects and clears both owner references in complete native Undo/Redo');
    const beforeReload = await records();await page.reload();await settle();await select('inspector-rectangle');assert.deepEqual(await records(), beforeReload);await capture('effect-styles-cold-reload');checks.push('Cold reload restores complete Style records, document/local consumers and history');
    await open();await picker().getByRole('button', { name: 'Create style', exact: true }).click();await create().getByRole('textbox', { name: 'Name', exact: true }).fill('Retired draft');
    const beforeNavigation = await records();await page.locator('#page-tabs [data-page-id="inspector-other-page"]').click();await settle();assert.equal(await host().count(), 0);assert.deepEqual(await records(), beforeNavigation);
    await capture('effect-styles-page-retired');assert.equal(await page.locator('#scene-gpu-layer').getAttribute('data-engine-runtime'), 'wasm');assert.equal(await page.locator('#scene-gpu-overlay-layer').getAttribute('data-engine-runtime'), 'wasm');
    checks.push('Page transition retires the captured Style draft and both visible render hosts stay on WASM');assert.deepEqual(warnings, []);
  } catch (error) {
    failure = { phase, message: error.message };
    try { failure.records = await records();failure.history = (await scene())?.historyState || null; } catch (diagnostic) { failure.diagnostic = diagnostic.message; }
    try { await shot('effect-styles-failure'); } catch {}throw error;
  }
  finally { page.off('console', onConsole);await emitArtifact('effect-styles-react-evidence.json', `${JSON.stringify({ phase, failure, warnings, evidence }, null, 2)}\n`); }
}

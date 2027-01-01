import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { PROTOTYPE_QA_NAME, PROTOTYPE_QA_MARKER, PROTOTYPE_QA_SESSION, PROTOTYPE_QA_MANIFEST,
  PROTOTYPE_QA_VIEW_DOCUMENT, prototypeReactQaUrl, materializePrototypeReactQaRecords,
  installPrototypeReactQaReadonlyServices } from './editor-prototype-react-qa-fixture.mjs';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const node = (records, id) => records.documents.find(record => record.id === id);
const pageRecord = (records, id = 'qa-page') => records.pages.find(record => record.id === id);
const clone = value => structuredClone(value);
const edited = (records, update) => { const next = clone(records); update(next); return next; };
const cursor = scene => ({ undo: scene?.historyState?.undo || [], redo: scene?.historyState?.redo || [] });

/** All mutation paths below are mounted controls or keyboard shortcuts. Record
 * readers and DOM lease receipts are observational; no debug mutation commands. */
export async function checkPrototypeReactQa({ page, fixture, checks, shot, emitArtifact, expectReact = true }) {
  const original = prototypeReactQaUrl(page.url()), outcomes = [], warnings = [];
  assert.equal(fixture.meta.migration_fixture, PROTOTYPE_QA_MARKER);
  assert.deepEqual(await (await page.request.get(new URL(PROTOTYPE_QA_MANIFEST, original).href)).json(), fixture);
  const onConsole = message => { if (message.type() === 'warning' && /Prototype.*failed|prototype operation|prototype command/i.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);
  let phase = 'bootstrap', failure;
  const panel = page.locator('#inspector-body .design-panel.prototype-panel');
  const section = value => panel.locator(`[data-prototype-section="${value}"]`);
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const menu = kind => page.locator(kind === 'device' ? '.prototype-device-menu-popover' : kind === 'model' ? '.prototype-device-model-menu-popover' : kind === 'flow-destination' ? '.prototype-flow-destination-menu' : `.prototype-scroll-option-menu--${kind}`);
  const flyout = page.locator('[data-prototype-interaction-editor]');
  const description = page.locator('[data-prototype-flow-description-editor]');
  const content = description.locator('[data-prototype-flow-description-content]');
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) throw Error(document.getElementById('viewer-loading-error')?.textContent);
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && window.FigmaViewerRuntime
        && viewport?.getAttribute('aria-busy') !== 'true' && !viewport?.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const savedScene = async () => {
    const location = prototypeReactQaUrl(page.url(), { viewer: new URL(page.url()).searchParams.has('doc') });
    const identity = location.searchParams.has('doc') ? `document:${location.searchParams.get('doc')}` : new URL(PROTOTYPE_QA_MANIFEST, location).href;
    return page.evaluate(({ key, name }) => [localStorage, sessionStorage].map(storage => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    }).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null,
    { key: `figma-viewer:local-scene:${identity}`, name: PROTOTYPE_QA_NAME });
  };
  const records = async () => materializePrototypeReactQaRecords(fixture, await savedScene());
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value).slice(0, 16000)}`);
  };
  const equal = (expected, label) => eventually(records, value => isDeepStrictEqual(value, expected), label);
  const sameCursor = async (before, label) => assert.deepEqual(cursor(await savedScene()), before, label);
  const owner = async ({ settings = false, id = null } = {}) => {
    assert.equal(await panel.count(), 1, 'One native Prototype shell');
    if (expectReact) {
      assert.equal(await page.locator('#editor-inspector-prototype-root').count(), 1, 'One permanent React island in the document');
      assert.equal(await panel.locator('#editor-inspector-prototype-root').count(), 1, 'The island belongs to the current native shell');
      assert.equal(await panel.locator('#editor-inspector-prototype-root').evaluate(element => element.closest('.design-panel.prototype-panel') === element.closest('#inspector-body')?.querySelector('.design-panel.prototype-panel')), true, 'Exact nearest Prototype shell owns the island');
      assert.equal(await panel.locator('[data-inspector-prototype="react"]').count(), 1, 'One inner React main panel');
    }
    assert.equal(await panel.evaluate(element => element.classList.contains('prototype-settings-panel')), settings);
    assert.equal(await panel.evaluate(element => element.classList.contains('prototype-node-panel')), !settings);
    assert.equal(await panel.getAttribute('data-prototype-node-id'), settings ? null : id);
    assert.equal(await section('settings').count(), Number(settings));
  };
  const capture = async name => {
    phase = name; await settle();
    outcomes.push({ name, state: await state(), records: await records(), rawScene: await savedScene(),
      mainHtml: await panel.evaluate(element => element.outerHTML),
      portalHtml: await page.locator('.prototype-device-menu-popover, .prototype-device-model-menu-popover, [data-prototype-flow-description-editor], [data-prototype-interaction-editor]').evaluateAll(elements => elements.map(element => element.outerHTML)) });
    await shot(name);
  };
  const expand = async id => { const row = layer(id); if (await row.getAttribute('aria-expanded') !== 'true' && await row.locator('[data-toggle-id]').count()) await row.locator('[data-toggle-id]').click(); };
  const select = async id => {
    const ancestors = []; let current = fixture.nodes.find(item => item.id === id);
    while (current?.parentId && fixture.nodes.some(item => item.id === current.parentId)) { ancestors.unshift(current.parentId); current = fixture.nodes.find(item => item.id === current.parentId); }
    for (const ancestor of ancestors) await expand(ancestor);
    await layer(id).locator('.layer-name').click(); await settle(); assert.equal((await state()).selectedId, id);
    await owner({ id });
  };
  const emptySelection = async () => {
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    for (let index = 0; index < 3 && (await state()).selectedId !== (await state()).pageId; index++) { await page.keyboard.press('Escape'); await settle(); }
    const current = await state(); assert.equal(current.selectedId, current.pageId); assert.equal(current.activeLocalObjectId, null);
    // Native Escape deselects and returns to Design; inspect Prototype again
    // through its real tab rather than asserting a different native shortcut.
    if (!(await panel.count())) { await page.locator('[data-inspector-tab="prototype"]').click(); await settle(); }
    await owner({ settings: true });
  };
  const history = async redo => {
    if (await flyout.count()) { await flyout.locator('[data-prototype-interaction-editor-close]').click(); await settle(); }
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle();
  };
  const roundTrip = async (name, invoke, expected, { steps = 1, finish = async () => {} } = {}) => {
    phase = name; const before = await records(), beforeCursor = cursor(await savedScene());
    await invoke(); await settle(); const target = typeof expected === 'function' ? await expected(before) : expected;
    const after = await equal(target, `${name}: complete authored result`);
    assert.notDeepEqual(after, before, `${name} must make a meaningful change`);
    assert.equal(cursor(await savedScene()).undo.length, beforeCursor.undo.length + steps, `${name}: exact native history count`);
    assert.equal(cursor(await savedScene()).redo.length, 0, `${name}: valid native command retires redo`);
    await capture(name); await finish();
    for (let index = 0; index < steps; index++) await history(false);
    await equal(before, `${name}: complete Undo`); assert.equal(cursor(await savedScene()).undo.length, beforeCursor.undo.length);
    await capture(`${name}-undo`);
    for (let index = 0; index < steps; index++) await history(true);
    await equal(after, `${name}: complete Redo`); assert.equal(cursor(await savedScene()).undo.length, beforeCursor.undo.length + steps);
    await capture(`${name}-redo`);
    for (let index = 0; index < steps; index++) await history(false);
    await equal(before, `${name}: cleanup Undo`);
  };
  const chooseDevice = async value => {
    await panel.locator('[data-prototype-control="device"]').click(); await menu('device').waitFor({ state: 'visible' });
    await menu('device').locator(`[data-prototype-device-value="${value}"]`).click(); await menu('device').waitFor({ state: 'hidden' }); await settle();
  };
  const pageDevice = (before, value, device = null) => edited(before, next => {
    const target = pageRecord(next); target.prototypeDeviceValue = value;
    for (const key of ['prototypeDeviceOrientation', 'prototypeDeviceWidth', 'prototypeDeviceHeight', 'prototypeDevice']) delete target[key];
    if (device) target.prototypeDevice = clone(device);
    if (value === 'Custom size') Object.assign(target, { prototypeDeviceOrientation: 'LANDSCAPE', prototypeDeviceWidth: 500, prototypeDeviceHeight: 500 });
  });
  const preset = (model = 'GREY', rotation = 'NONE') => ({ type: 'PRESET', size: { x: 360, y: 800 }, presetIdentifier: `GOOGLE_ANDROID_L_${model}`, rotation });
  const fillField = async (selector, value, terminal = 'Enter') => { const field = panel.locator(selector); await field.fill(value); await field.press(terminal); await settle(); };
  const checkVideo = async (field, checked) => {
    const input = panel.locator(`[data-prototype-video-${field}]`);
    // Loop/Sound inputs are intentionally pointer-transparent; the painted
    // native/React label owns the user click and forwards the change.
    if (await input.isChecked() !== checked) await input.locator('..').click();
    await settle(); assert.equal(await input.isChecked(), checked);
  };
  const chooseScroll = async (kind, value) => { await panel.locator(`[data-prototype-scroll-menu="${kind}"]`).click(); await menu(kind).locator(`[data-prototype-scroll-value="${value}"]`).click(); await settle(); };
  const typeDescription = async html => {
    await content.evaluate((element, value) => { element.innerHTML = value; element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' })); }, html);
  };
  const plainDescriptionDraft = async text => {
    await content.fill(text);
    assert.equal(await content.innerText(), text, 'Actual editable draft contains the requested text');
    const html = await content.innerHTML();
    assert.ok([text, `<p>${text}</p>`, `<div>${text}</div>`].includes(html), 'Browser text insertion has one allowed plain authored representation');
    return html;
  };
  const openDescription = async () => { await panel.locator('[data-prototype-flow-description-open]').click(); await description.waitFor({ state: 'visible' }); assert.equal(await content.evaluate(element => element === document.activeElement), true); };
  const startTitle = async () => { await panel.locator('[data-prototype-flow-title-edit]').click(); const input = panel.locator('[data-prototype-flow-title-input]'); await input.waitFor({ state: 'visible' }); return input; };
  const closeFlyout = async () => { if (await flyout.count()) await flyout.locator('[data-prototype-interaction-editor-close]').click(); await settle(); };
  const anchorEvidence = async id => {
    const row = panel.locator(`[data-prototype-interaction-row="${id}"]`), rowBox = await row.boundingBox(), box = await flyout.boundingBox();
    assert.ok(rowBox && box, 'React row and native editor are visibly mounted');
    const viewport = page.viewportSize(); assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1, 'Retained flyout is clamped on screen');
    assert.ok(box.x < rowBox.x, 'Native interaction editor anchors to the committed right-side React row');
    return { row: rowBox, flyout: box, interactionId: id };
  };

  try {
    await settle(); await page.locator('[data-inspector-tab="prototype"]').click(); await settle();
    await emptySelection(); const baseline = await records();
    await capture('prototype-page-none');
    assert.equal(await panel.locator('[data-prototype-control="device"]').innerText(), 'No device');
    assert.equal(await section('flows').locator('[data-prototype-flow-select]').count(), 2, 'Only current Page starting points');
    assert.equal(await section('flows').locator('[data-prototype-flow-select="qa-other-frame"]').count(), 0);
    checks.push('Empty selection has one settings shell and current-Page flows; React owns every inner main-panel section');

    const flowUiCursor = cursor(await savedScene());
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: original.origin });
    await section('flows').locator('[data-prototype-flow-node-id="qa-frame-a"]').hover();
    await section('flows').locator('[data-prototype-flow-copy="qa-frame-a"]').click();
    const copied = new URL(await eventually(() => page.evaluate(() => navigator.clipboard.readText()), value => {
      try { return new URL(value).searchParams.get('prototype-flow-session') === 'qa-frame-a'; } catch { return false; }
    }, 'Native Flow copy writes actual deep link'));
    assert.equal(copied.origin, original.origin); assert.equal(copied.pathname, '/proto/'); assert.equal(copied.searchParams.get('prototype-flow-session-mode'), 'present');
    assert.equal(copied.searchParams.get('manifest'), PROTOTYPE_QA_MANIFEST);
    await section('flows').locator('[data-prototype-flow-node-id="qa-frame-a"]').hover();
    await section('flows').locator('[data-prototype-flow-preview="qa-frame-a"]').click();
    await page.locator('#prototype-inline-preview').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.getElementById('prototype-inline-preview-frame')?.contentDocument?.querySelector('.app')?.classList.contains('prototype-playback-active'), null, { timeout: 45000 });
    // Playback activation precedes the child's loading-cover handoff. Capture
    // the actual ready player, not a successful but still-loading iframe.
    await page.waitForFunction(() => {
      const host = document.getElementById('prototype-inline-preview');
      const child = document.getElementById('prototype-inline-preview-frame')?.contentDocument;
      return host?.dataset.prototypePreviewLoadState === 'ready'
        && child?.body.classList.contains('viewer-ready')
        && child.getElementById('viewer-loading-skeleton')?.hidden === true;
    }, null, { timeout: 45000 });
    await page.evaluate(() => new Promise(resolve => {
      const child = document.getElementById('prototype-inline-preview-frame').contentWindow;
      child.requestAnimationFrame(() => child.requestAnimationFrame(resolve));
    }));
    await emitArtifact('prototype-inline-preview-readiness.json', JSON.stringify(await page.evaluate(() => {
      const host = document.getElementById('prototype-inline-preview');
      const child = document.getElementById('prototype-inline-preview-frame').contentDocument;
      return { loadState: host.dataset.prototypePreviewLoadState, bodyClass: child.body.className,
        loadingHidden: child.getElementById('viewer-loading-skeleton').hidden,
        playbackActive: child.querySelector('.app').classList.contains('prototype-playback-active') };
    }), null, 2) + '\n');
    const previewHref = new URL(await page.locator('#prototype-inline-preview-frame').getAttribute('src'), original);
    assert.equal(previewHref.origin, original.origin); assert.equal(previewHref.searchParams.get('prototype-flow-session'), 'qa-frame-a'); assert.equal(previewHref.searchParams.get('prototype-flow-session-mode'), 'preview');
    assert.equal(await page.evaluate(() => document.querySelector('.app')?.classList.contains('prototype-playback-active')), false, 'React inspector parent stays in editor mode');
    await capture('prototype-flow-inline-preview'); await page.locator('#prototype-inline-preview-close').click(); await page.locator('#prototype-inline-preview').waitFor({ state: 'hidden' });
    await section('flows').locator('[data-prototype-flow-select="qa-frame-a"]').click(); await settle(); assert.equal((await state()).selectedId, 'qa-frame-a'); await owner({ id: 'qa-frame-a' });
    await emptySelection(); await equal(baseline, 'Flow copy/preview/select preserve complete records'); await sameCursor(flowUiCursor, 'Flow copy/preview/select no native history');
    checks.push('React Flow Copy produces the real present link; Preview runs the native child player; Select navigates the real frame without record/history changes');

    phase = 'device keyboard lifecycle'; const beforeMenus = await records(), menuCursor = cursor(await savedScene());
    const device = panel.locator('[data-prototype-control="device"]'); await device.focus(); await device.press('ArrowDown');
    await menu('device').waitFor(); await page.keyboard.press('Home');
    assert.equal(await menu('device').locator('[data-prototype-device-value="No device"]').evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('End'); assert.equal(await menu('device').locator('[role="option"]').last().evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('ArrowDown'); assert.equal(await menu('device').locator('[role="option"]').first().evaluate(element => element === document.activeElement), true);
    await capture('prototype-device-keyboard'); await page.keyboard.press('Escape'); await menu('device').waitFor({ state: 'hidden' });
    await settle();
    assert.equal(await device.evaluate(element => element === document.activeElement), true);
    await device.press('ArrowUp'); await menu('device').waitFor(); await page.keyboard.press('Tab'); await menu('device').waitFor({ state: 'hidden' });
    await device.click(); await menu('device').waitFor(); await panel.locator('.prototype-section-title').first().click(); await menu('device').waitFor({ state: 'hidden' });
    await equal(beforeMenus, 'Menus never mutate Page records'); await sameCursor(menuCursor, 'Menu open/keyboard/cancel never pushes history');
    checks.push('Device portal Home/End/wrap/Escape/Tab/outside dismissal and trigger refocus preserve native records/history');

    await roundTrip('prototype-device-custom', () => chooseDevice('Custom size'), before => pageDevice(before, 'Custom size'));
    await roundTrip('prototype-device-presentation', () => chooseDevice('Presentation'), before => pageDevice(before, 'Presentation', { type: 'PRESENTATION', size: { x: 0, y: 0 }, rotation: 'NONE' }));
    await roundTrip('prototype-device-preset', () => chooseDevice('Android Large'), before => pageDevice(before, 'Android Large', preset()));
    await chooseDevice('Android Large'); const grey = await records();
    await roundTrip('prototype-device-model-silver', async () => {
      const model = panel.locator('[data-prototype-control="device-model"]'); await model.focus(); await model.press('ArrowDown'); await menu('model').waitFor();
      await page.keyboard.press('Home'); assert.equal(await menu('model').locator('[data-prototype-device-model="Silver"]').evaluate(element => element === document.activeElement), true);
      await page.keyboard.press('Enter'); await menu('model').waitFor({ state: 'hidden' }); await settle(); assert.equal(await model.evaluate(element => element === document.activeElement), true);
    }, before => edited(before, next => { pageRecord(next).prototypeDevice = preset('SILVER'); }));
    await roundTrip('prototype-device-rotation', () => panel.locator('label.prototype-device-rotation-option[title="Landscape"]').click(), before => edited(before, next => { pageRecord(next).prototypeDevice.rotation = 'CCW_90'; }));
    await panel.locator('[data-prototype-control="device-model"]').click(); await menu('model').waitFor(); await page.keyboard.press('End'); await page.keyboard.press('Escape'); await menu('model').waitFor({ state: 'hidden' });
    await equal(grey, 'Model Escape leaves canonical preset unchanged'); await history(false); await equal(baseline, 'Preset setup cleanup');
    checks.push('CUSTOM/PRESENTATION/preset modes, Model keyboard commit and preset landscape rotation write exact canonical Page fields with one complete Undo/Redo');

    await chooseDevice('Custom size'); const custom = await records();
    for (const [field, value] of [['width', '743'], ['height', '921']]) await roundTrip(`prototype-custom-${field}`, () => fillField(`[data-prototype-custom-device-dimension="${field}"]`, value), before => edited(before, next => { pageRecord(next)[field === 'width' ? 'prototypeDeviceWidth' : 'prototypeDeviceHeight'] = Number(value); }));
    await roundTrip('prototype-custom-orientation', () => panel.locator('[data-prototype-custom-device-orientation]').selectOption('PORTRAIT'), before => edited(before, next => { pageRecord(next).prototypeDeviceOrientation = 'PORTRAIT'; }));
    const customCursor = cursor(await savedScene());
    for (const value of ['', '0', '1.5', '100001']) {
      await fillField('[data-prototype-custom-device-dimension="width"]', value);
      assert.equal(await panel.locator('[data-prototype-custom-device-dimension="width"]').inputValue(), '500');
      await equal(custom, `Invalid custom width ${value} restores authored value`); await sameCursor(customCursor, 'Invalid custom width cannot push history');
    }
    await fillField('[data-prototype-custom-device-dimension="width"]', '881', 'Escape');
    await equal(custom, 'Custom Escape restores without write'); await sameCursor(customCursor, 'Custom Escape has no native history');
    await roundTrip('prototype-custom-ime', async () => {
      const field = panel.locator('[data-prototype-custom-device-dimension="width"]'); await field.focus();
      await field.dispatchEvent('compositionstart', { data: '' }); await field.fill('812');
      await field.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true, keyCode: 229 });
      await equal(custom, 'IME Enter must not commit native fields'); await sameCursor(customCursor, 'IME Enter cannot push history');
      await field.dispatchEvent('compositionend', { data: '812' }); await field.press('Enter');
      await panel.locator('[data-prototype-background-input]').focus(); await settle();
    }, before => edited(before, next => { pageRecord(next).prototypeDeviceWidth = 812; }));
    await roundTrip('prototype-custom-ime-deferred-blur', async () => {
      const field = panel.locator('[data-prototype-custom-device-dimension="height"]'); await field.focus(); await field.dispatchEvent('compositionstart', { data: '' }); await field.fill('934');
      await panel.locator('[data-prototype-background-input]').focus(); await equal(custom, 'Composing blur defers native command');
      await field.dispatchEvent('compositionend', { data: '934' }); await settle();
    }, before => edited(before, next => { pageRecord(next).prototypeDeviceHeight = 934; }));
    await roundTrip('prototype-custom-to-none', () => chooseDevice('No device'), before => pageDevice(before, 'No device'));
    await history(false); await equal(baseline, 'Custom setup cleanup');
    checks.push('Custom dimensions/orientation, invalid bounds, Escape, IME Enter and deferred composing blur preserve one terminal commit and complete history');

    await roundTrip('prototype-background-valid', () => fillField('[data-prototype-background-input]', 'a1b2c3'), before => edited(before, next => { pageRecord(next).prototypeBackgroundColor = '#A1B2C3'; }));
    const bgCursor = cursor(await savedScene()); await fillField('[data-prototype-background-input]', 'F0');
    assert.equal(await panel.locator('[data-prototype-background-input]').inputValue(), '172A3C');
    await fillField('[data-prototype-background-input]', 'ABCDEF', 'Escape'); await equal(baseline, 'Invalid/Escape background restore'); await sameCursor(bgCursor, 'Invalid/Escape background no history');
    checks.push('Background normalization writes the authored hex once; partial input and Escape restore without history');

    await select('qa-frame-b'); await roundTrip('prototype-flow-add', () => panel.locator('[data-prototype-flow-starting-point-add]').click(), before => edited(before, next => { node(next, 'qa-frame-b').prototypeStartingPoint = { name: 'Flow 3' }; }));
    await select('qa-frame-a');
    await roundTrip('prototype-flow-title', async () => { const input = await startTitle(); await input.fill('Renamed فارسی'); await input.press('Enter'); }, before => edited(before, next => { node(next, 'qa-frame-a').prototypeStartingPoint.name = 'Renamed فارسی'; }));
    let input = await startTitle(); await input.fill('Discard this'); await input.press('Escape'); await equal(baseline, 'Title Escape restores');
    input = await startTitle(); const titleCursor = cursor(await savedScene()); await input.fill('   '); await input.press('Enter'); await equal(baseline, 'Blank title rejected'); await sameCursor(titleCursor, 'Blank/Escape title has no history');
    await roundTrip('prototype-flow-title-ime', async () => {
      const field = await startTitle(); await field.dispatchEvent('compositionstart', { data: '' }); await field.fill('جریان جدید');
      await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 }); await equal(baseline, 'Composing title never writes');
      await field.dispatchEvent('compositionend', { data: 'جریان جدید' }); await field.press('Enter');
    }, before => edited(before, next => { node(next, 'qa-frame-a').prototypeStartingPoint.name = 'جریان جدید'; }));
    checks.push('Starting-point Add/title preserve native naming, private flow metadata, blank/Escape cancellation and IME, with one exact Undo/Redo');

    const rich = '<p class="discard">Safe <strong data-extra="discard">Bold</strong> <a href="javascript:alert(1)">Bad</a> <a href="https://example.test" target="_blank">Link</a></p>';
    const sanitized = '<p>Safe <strong>Bold</strong> <a>Bad</a> <a href="https://example.test">Link</a></p>';
    await roundTrip('prototype-flow-description-rich', async () => { await openDescription(); await typeDescription(rich); await content.press(`${modifier}+Enter`); await description.waitFor({ state: 'hidden' }); }, before => edited(before, next => {
      Object.assign(node(next, 'qa-frame-a').prototypeStartingPoint, { description: 'Safe Bold Bad Link', descriptionHtml: sanitized });
    }));
    let boldDraft;
    await roundTrip('prototype-flow-description-toolbar-bold', async () => {
      await openDescription(); await content.fill('Toolbar bold'); await content.press(`${modifier}+a`);
      await description.locator('[data-prototype-flow-description-format="bold"]').click();
      boldDraft = await content.innerHTML();
      assert.ok(['<b>Toolbar bold</b>', '<strong>Toolbar bold</strong>', '<p><b>Toolbar bold</b></p>', '<p><strong>Toolbar bold</strong></p>',
        '<div><b>Toolbar bold</b></div>', '<div><strong>Toolbar bold</strong></div>'].includes(boldDraft), 'Actual browser formatting produces allowed authored bold markup');
      await description.locator('[data-prototype-flow-description-close]').click(); await description.waitFor({ state: 'hidden' });
    }, before => edited(before, next => { Object.assign(node(next, 'qa-frame-a').prototypeStartingPoint, { description: 'Toolbar bold', descriptionHtml: boldDraft }); }));
    const descCursor = cursor(await savedScene()); await openDescription(); await content.fill('Cancel description'); await content.press('Enter');
    assert.equal(await description.count(), 1, 'Ordinary Enter remains multiline'); await equal(baseline, 'Description draft never previews native');
    await content.press('Escape'); await description.waitFor({ state: 'hidden' }); await sameCursor(descCursor, 'Description Escape no history');
    await settle();
    assert.equal(await panel.locator('[data-prototype-flow-description-open]').evaluate(element => element === document.activeElement), true);
    let imeDescriptionHtml, outsideDescriptionHtml;
    await roundTrip('prototype-flow-description-ime', async () => {
      await openDescription(); await content.dispatchEvent('compositionstart', { data: '' }); imeDescriptionHtml = await plainDescriptionDraft('شرح زنده');
      await content.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, metaKey: modifier === 'Meta', isComposing: true, keyCode: 229 });
      await equal(baseline, 'Description IME Enter cannot commit'); assert.equal(await description.count(), 1);
      await content.dispatchEvent('compositionend', { data: 'شرح زنده' }); await content.press(`${modifier}+Enter`);
    }, before => edited(before, next => { Object.assign(node(next, 'qa-frame-a').prototypeStartingPoint, { description: 'شرح زنده', descriptionHtml: imeDescriptionHtml }); }));
    await roundTrip('prototype-flow-description-outside', async () => { await openDescription(); outsideDescriptionHtml = await plainDescriptionDraft('Outside terminal'); await panel.locator('.prototype-section-title').first().click(); await description.waitFor({ state: 'hidden' }); }, before => edited(before, next => { Object.assign(node(next, 'qa-frame-a').prototypeStartingPoint, { description: 'Outside terminal', descriptionHtml: outsideDescriptionHtml }); }));
    checks.push('Rich Description sanitizer, multiline Enter, Ctrl/Cmd Enter, Escape, IME and outside terminal preserve flow metadata and single native history');

    await select('qa-frame-a'); await roundTrip('prototype-flow-destination-move', async () => {
      const control = panel.locator('[data-prototype-flow-destination-toggle]'); await control.focus(); await control.press('ArrowDown'); await menu('flow-destination').waitFor();
      await menu('flow-destination').locator('[data-prototype-flow-destination="qa-frame-b"]').click(); await settle();
      assert.equal((await state()).selectedId, 'qa-frame-b'); await owner({ id: 'qa-frame-b' });
    }, before => edited(before, next => { node(next, 'qa-frame-b').prototypeStartingPoint = clone(node(next, 'qa-frame-a').prototypeStartingPoint); delete node(next, 'qa-frame-a').prototypeStartingPoint; }));
    await select('qa-frame-a'); await roundTrip('prototype-flow-remove', () => panel.locator('[data-prototype-flow-starting-point-remove]').click(), before => edited(before, next => { delete node(next, 'qa-frame-a').prototypeStartingPoint; }));
    checks.push('Destination move transfers the complete flow between exactly two records in one Undo/Redo; Remove preserves all unrelated fields');

    // Detached controls are retained only as test receipts. Dispatching their old
    // DOM events cannot invoke commands for a newly selected lease.
    await select('qa-frame-a'); input = await startTitle(); await input.fill('Stale title'); const staleTitle = await input.elementHandle();
    await select('qa-frame-b'); const staleCursor = cursor(await savedScene());
    await staleTitle.evaluate(element => { element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); element.dispatchEvent(new FocusEvent('blur', { bubbles: true })); });
    await equal(baseline, 'Detached title cannot write foreign selection'); await sameCursor(staleCursor, 'Stale title cannot push history');
    await select('qa-frame-a'); await openDescription(); await content.fill('Stale rich draft'); const staleDescription = await content.elementHandle();
    await select('qa-frame-b'); await description.waitFor({ state: 'hidden' });
    await staleDescription.evaluate(element => { element.dispatchEvent(new InputEvent('input', { bubbles: true })); element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, metaKey: true, bubbles: true })); });
    await equal(baseline, 'Detached Description cannot mutate records'); await sameCursor(staleCursor, 'Stale Description cannot push history');
    checks.push('Selection retirement cancels title/Description and rejects detached-control terminal events without foreign writes');

    if (expectReact) {
      const openInteraction = async () => {
        await select('qa-frame-a');
        await panel.locator('[data-prototype-interaction-edit="qa-interaction-a"]').click();
        await flyout.waitFor(); await settle();
      };
      await openInteraction();
      const followupBefore = await records(), followupCursor = cursor(await savedScene());
      const destination = panel.locator('[data-prototype-flow-destination-toggle]');
      await destination.focus(); await destination.press('ArrowDown');
      await menu('flow-destination').waitFor({ state: 'visible' });
      await flyout.waitFor({ state: 'hidden' });
      assert.equal(await menu('flow-destination').evaluate(element => element.contains(document.activeElement)), true,
        'The initiating keyboard action focuses its exact successor menu');
      await capture('prototype-followup-flow-menu');
      await page.keyboard.press('Escape'); await menu('flow-destination').waitFor({ state: 'hidden' });
      await equal(followupBefore, 'Closing Interaction into the Flow menu cannot author records');
      await sameCursor(followupCursor, 'Flow-menu successor has no history');
      checks.push('Interaction Close transfers the initiating keyboard action to its exact Flow-menu successor');

      await roundTrip('prototype-followup-title', async () => {
        await openInteraction(); const field = await startTitle();
        await flyout.waitFor({ state: 'hidden' });
        assert.equal(await field.evaluate(element => element === document.activeElement), true,
          'One click closes Interaction and focuses its exact Title successor');
        await field.fill('Follow-up title'); await field.press('Enter');
      }, before => edited(before, next => { node(next, 'qa-frame-a').prototypeStartingPoint.name = 'Follow-up title'; }));
      checks.push('Interaction Close enters Title on the first click and preserves complete one-step native history');

      let followupDescriptionHtml;
      await roundTrip('prototype-followup-description', async () => {
        await openInteraction(); await openDescription(); await flyout.waitFor({ state: 'hidden' });
        followupDescriptionHtml = await plainDescriptionDraft('Follow-up description');
        await content.press(`${modifier}+Enter`); await description.waitFor({ state: 'hidden' });
      }, before => edited(before, next => { Object.assign(node(next, 'qa-frame-a').prototypeStartingPoint,
        { description: 'Follow-up description', descriptionHtml: followupDescriptionHtml }); }));
      checks.push('Interaction Close enters the exact Description successor and commits once through native history');

      await openInteraction(); const deviceFollowupBefore = await records(), deviceFollowupCursor = cursor(await savedScene());
      await panel.locator('[data-prototype-show-settings]').click(); await settle();
      await panel.locator('[data-prototype-control="device"]').click();
      await menu('device').waitFor({ state: 'visible' }); await flyout.waitFor({ state: 'hidden' });
      assert.equal(await menu('device').evaluate(element => element.contains(document.activeElement)), true,
        'The first Device click transfers focus through its exact native Close successor');
      await capture('prototype-followup-device');
      await page.keyboard.press('Escape'); await menu('device').waitFor({ state: 'hidden' });
      await equal(deviceFollowupBefore, 'Device follow-up only changes private interface state');
      await sameCursor(deviceFollowupCursor, 'Device follow-up adds no history');
      await select('qa-frame-b'); await select('qa-frame-a');
      checks.push('Settings/Device opens after Interaction Close on the first click without a record/history write');
    }

    await select('qa-frame-a'); await panel.locator('[data-prototype-interaction-edit="qa-interaction-a"]').click(); await flyout.waitFor();
    await emitArtifact('prototype-native-flyout-anchor.json', JSON.stringify(await anchorEvidence('qa-interaction-a'), null, 2)); await capture('prototype-interaction-native-open');
    await roundTrip('prototype-interaction-edit-trigger', async () => {
      await flyout.locator('[data-prototype-interaction-menu="trigger"]').click();
      await flyout.locator('[data-prototype-interaction-option="trigger"][data-prototype-interaction-value="ON_HOVER"]').click();
      await anchorEvidence('qa-interaction-a');
    }, before => edited(before, next => { node(next, 'qa-frame-a').prototypeInteractions[0].event = { interactionType: 'ON_HOVER' }; }), { finish: closeFlyout });
    await select('qa-frame-a'); await roundTrip('prototype-interaction-remove', () => panel.locator('[data-prototype-interaction-remove="qa-interaction-a"]').click(), before => edited(before, next => { node(next, 'qa-frame-a').prototypeInteractions = []; }));
    await select('qa-frame-b'); const provisionalBefore = await records(), provisionalCursor = cursor(await savedScene());
    await panel.locator('[data-prototype-interaction-add]').click(); await flyout.waitFor(); await settle();
    let newId = await panel.locator('[data-prototype-interaction-row]').getAttribute('data-prototype-interaction-row'); assert.match(newId, /^local-interaction-[a-z0-9]+-[a-z0-9]+$/);
    await equal(edited(provisionalBefore, next => { node(next, 'qa-frame-b').prototypeInteractions = [{ id: newId, stateManagementVersion: 1, event: { interactionType: 'ON_CLICK' }, actions: [] }]; }), 'Provisional Add writes actual native empty interaction');
    assert.equal(cursor(await savedScene()).undo.length, provisionalCursor.undo.length + 1); await anchorEvidence(newId); await capture('prototype-interaction-provisional');
    await closeFlyout(); await equal(provisionalBefore, 'Provisional Close removes empty interaction'); await sameCursor(provisionalCursor, 'Provisional Close restores exact native history stacks'); await capture('prototype-interaction-provisional-cancel');
    await roundTrip('prototype-interaction-add-authored', async () => {
      await panel.locator('[data-prototype-interaction-add]').click(); await flyout.waitFor(); await settle();
      newId = await panel.locator('[data-prototype-interaction-row]').getAttribute('data-prototype-interaction-row'); assert.match(newId, /^local-interaction-[a-z0-9]+-[a-z0-9]+$/);
      await flyout.locator('[data-prototype-interaction-menu="action"]').click(); await flyout.locator('[data-prototype-interaction-option="action"][data-prototype-interaction-value="BACK"]').click();
      await anchorEvidence(newId); await closeFlyout();
    }, before => edited(before, next => { node(next, 'qa-frame-b').prototypeInteractions = [{ id: newId, stateManagementVersion: 1, event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: 'BACK' }] }]; }), { steps: 2 });
    await select('qa-frame-a'); await panel.locator('[data-prototype-interaction-edit="qa-interaction-a"]').click(); await flyout.waitFor();
    await select('qa-frame-b'); await flyout.waitFor({ state: 'hidden' }); await equal(baseline, 'Selection retires retained native Interaction editor');
    checks.push('React interaction list Add/Edit/Remove drives actual retained native flyout; provisional cancel restores records/history; authored Add uses its two native steps and row anchors follow React commit');
    if (expectReact) {
      await select('qa-frame-a'); const keyboardCursor = cursor(await savedScene());
      await panel.locator('[data-prototype-interaction-edit="qa-interaction-a"]').click(); await flyout.waitFor();
      await layer('qa-frame-a').focus(); await page.keyboard.press('ArrowUp'); await settle();
      assert.equal((await state()).selectedId, 'qa-frame-b', 'Actual Layers keyboard selection changes the owner without an outside click');
      await owner({ id: 'qa-frame-b' }); await flyout.waitFor({ state: 'hidden' });
      await equal(baseline, 'Keyboard selection closes the foreign editor without changing complete records');
      await sameCursor(keyboardCursor, 'Keyboard selection retains exact history'); await capture('prototype-interaction-keyboard-retirement');
      const keyboardProvisionalCursor = cursor(await savedScene());
      await panel.locator('[data-prototype-interaction-add]').click(); await flyout.waitFor(); await settle();
      await layer('qa-frame-b').focus(); await page.keyboard.press('ArrowDown'); await settle();
      assert.equal((await state()).selectedId, 'qa-frame-a'); await owner({ id: 'qa-frame-a' }); await flyout.waitFor({ state: 'hidden' });
      await equal(baseline, 'Keyboard retirement removes only its empty provisional interaction');
      await sameCursor(keyboardProvisionalCursor, 'Keyboard provisional retirement preserves full native stacks'); await capture('prototype-interaction-keyboard-provisional-cancel');
      checks.push('Layers keyboard navigation retires foreign/provisional Interaction editors before selection commit and keeps the new React panel mounted with exact records/history');
    }


    await select('qa-frame-b'); await roundTrip('prototype-scroll-overflow', () => chooseScroll('overflow', 'BOTH'), before => edited(before, next => { node(next, 'qa-frame-b').scrollDirection = 'BOTH'; }));
    await select('qa-nested'); await roundTrip('prototype-scroll-nested-overflow', () => chooseScroll('overflow', 'HORIZONTAL'), before => edited(before, next => { node(next, 'qa-nested').scrollDirection = 'HORIZONTAL'; }));
    await select('qa-direct'); await roundTrip('prototype-scroll-fixed', () => chooseScroll('position', 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME'), before => edited(before, next => { node(next, 'qa-direct').scrollBehavior = 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME'; }));
    await roundTrip('prototype-scroll-sticky', () => chooseScroll('position', 'STICKY_SCROLLS'), before => edited(before, next => { node(next, 'qa-direct').scrollBehavior = 'STICKY_SCROLLS'; }));
    await select('qa-deep'); const scrollCursor = cursor(await savedScene()); await panel.locator('[data-prototype-scroll-menu="position"]').click();
    const disabledFixed = menu('position').locator('[data-prototype-scroll-value="FIXED_WHEN_CHILD_OF_SCROLLING_FRAME"]'); assert.equal(await disabledFixed.isDisabled(), true);
    await page.keyboard.press('Home'); await page.keyboard.press('ArrowDown'); assert.equal(await menu('position').locator('[data-prototype-scroll-value="STICKY_SCROLLS"]').evaluate(element => element === document.activeElement), true, 'Roving skips disabled Fixed');
    await page.keyboard.press('Escape'); await menu('position').waitFor({ state: 'hidden' });
    for (const id of ['qa-empty', 'qa-empty-nested']) { await select(id); assert.equal(await panel.getByRole('combobox', { name: 'Overflow', exact: true }).isDisabled(), true); await capture(`prototype-scroll-disabled-${id}`); }
    await equal(baseline, 'Disabled scroll menus preserve records'); await sameCursor(scrollCursor, 'Disabled/roving scroll has no history');
    checks.push('Top/nested overflow, direct Fixed, Sticky and disabled deep Fixed/empty overflow use native exact-field edits and one complete Undo/Redo');

    await select('qa-video');
    for (const [field, authored, value] of [['autoplay', 'autoplay', false], ['loop', 'loop', false], ['sound', 'muted', true]]) {
      await roundTrip(`prototype-video-${field}`, () => checkVideo(field, false), before => edited(before, next => { node(next, 'qa-video').videoPlayback[authored] = value; }));
    }
    await checkVideo('sound', false);
    await roundTrip('prototype-video-sound-on', () => checkVideo('sound', true), before => edited(before, next => { node(next, 'qa-video').videoPlayback.muted = false; }));
    await history(false); await equal(baseline, 'Video muted setup cleanup');
    checks.push('Video Autoplay/Loop/Sound drive actual playback records; both Sound directions invert muted and retain every other field with exact history');

    await select('qa-frame-a'); const uiBefore = await records(), uiCursor = cursor(await savedScene());
    await panel.locator('[data-prototype-show-settings]').click(); await owner({ settings: true }); assert.equal(await section('flows').count(), 0); await capture('prototype-show-settings');
    const hints = await panel.locator('[data-prototype-help-dismiss]').evaluateAll(elements => elements.map(element => element.getAttribute('data-prototype-help-dismiss')));
    assert.ok(hints.length > 0, 'Native help branches present');
    await panel.locator(`[data-prototype-help-dismiss="${hints[0]}"]`).click(); assert.equal(await section(hints[0]).count(), 0);
    await equal(uiBefore, 'Settings/help are presentation only'); await sameCursor(uiCursor, 'Settings/help have no native history');
    await select('qa-frame-b'); assert.equal(await panel.locator('[data-prototype-help-dismiss]').count() > 0, true, 'New selection resets scoped dismissal');
    await panel.locator('[data-prototype-make-action]').click(); await page.locator('#make-workspace-root [data-editor-make="react"]').waitFor({ state: 'visible' }); await capture('prototype-make-open');
    await page.locator('[data-make-close]').click(); await settle(); await equal(uiBefore, 'Make route does not mutate document records'); await sameCursor(uiCursor, 'Make route no document history');
    await select('qa-components'); assert.equal(await panel.locator('[data-prototype-make-action]').count(), 0); assert.equal(await section('interactions').count(), 0);
    // This decoded component set is a top-level FRAME with a kind marker.
    // The retained native flow capability permits that exact record type.
    assert.equal(await section('flow-starting-point').count(), 1);
    await capture('prototype-component-set-branch'); checks.push('Show Settings shell, scoped help, Make and component-set conditional branches preserve native records/history');

    await select('qa-locked'); const lockedBefore = await records(), lockedCursor = cursor(await savedScene());
    for (const selector of ['[data-prototype-flow-title-edit]', '[data-prototype-flow-destination-toggle]', '[data-prototype-flow-description-open]', '[data-prototype-flow-starting-point-remove]', '[data-prototype-interaction-add]', '[data-prototype-interaction-remove]']) assert.equal(await panel.locator(selector).isDisabled(), true, `Locked ${selector}`);
    await panel.locator('[data-prototype-interaction-edit="qa-locked-interaction"]').click(); await flyout.waitFor(); await capture('prototype-locked-inspection');
    const lockedTrigger = flyout.locator('[data-prototype-interaction-menu="trigger"]');
    assert.equal(await lockedTrigger.isDisabled(), true, 'Mounted Interaction does not advertise a locked trigger mutation');
    await lockedTrigger.evaluate(element => element.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    assert.equal(await flyout.locator('[data-prototype-interaction-option="trigger"]').count(), 0,
      'A synthetic click cannot open a forbidden locked mutation catalog');
    await equal(lockedBefore, 'Locked Interaction inspection preserves native records'); await sameCursor(lockedCursor, 'Locked trigger inspection does not push history'); await closeFlyout();
    await select('qa-locked-child'); assert.equal(await panel.locator('[data-prototype-interaction-add]').isDisabled(), true); assert.equal(await panel.locator('[data-prototype-scroll-menu="position"]').isDisabled(), true);
    await equal(lockedBefore, 'Locked/effectively locked inspection preserves complete records'); await sameCursor(lockedCursor, 'Locked inspection has no history');
    checks.push('Locked and effectively locked records keep inspection but reject advertised mutation controls without native history');

    // Cold-reload uses the exact private persistence key and real bootstrap.
    await select('qa-frame-a'); input = await startTitle(); await input.fill('Persisted prototype flow'); await input.press('Enter'); await settle();
    const reloadTarget = edited(baseline, next => { node(next, 'qa-frame-a').prototypeStartingPoint.name = 'Persisted prototype flow'; }); await equal(reloadTarget, 'Title persisted before reload');
    await page.reload(); await settle(); await page.locator('[data-inspector-tab="prototype"]').click(); await select('qa-frame-a');
    await equal(reloadTarget, 'Cold reload restores complete native record'); assert.equal(await panel.locator('[data-prototype-flow-title-edit]').innerText(), 'Persisted prototype flow');
    await capture('prototype-cold-reload'); await history(false); await equal(baseline, 'Cold reload Undo restores complete original flow');
    checks.push('Cold reload restores persisted Prototype flow and native history remains usable');

    phase = 'viewer-role native loader'; await page.addInitScript(installPrototypeReactQaReadonlyServices);
    const viewer = new URL(original); viewer.searchParams.set('doc', PROTOTYPE_QA_VIEW_DOCUMENT); prototypeReactQaUrl(viewer.href, { viewer: true });
    await page.goto(viewer.href); await settle(); assert.equal(await page.evaluate(() => window.FigmaViewerSessionAccess?.canEdit), false); assert.equal(await page.evaluate(() => window.FigmaViewerSessionAccess?.role), 'viewer');
    await page.locator('[data-inspector-tab="prototype"]').click(); await emptySelection();
    const readonlyBefore = await records(), readonlyCursor = cursor(await savedScene());
    assert.equal(await panel.locator('[data-prototype-control="device"]').isDisabled(), true); assert.equal(await panel.locator('[data-prototype-background-input]').isEditable(), false);
    await capture('prototype-viewer-page');
    await section('flows').locator('[data-prototype-flow-node-id="qa-frame-a"]').hover();
    await section('flows').locator('[data-prototype-flow-copy="qa-frame-a"]').click();
    await eventually(() => page.evaluate(() => navigator.clipboard.readText()), value => {
      try { return new URL(value).searchParams.get('prototype-flow-session') === 'qa-frame-a'; } catch { return false; }
    }, 'Viewer Flow copy writes the native link');
    await section('flows').locator('[data-prototype-flow-select="qa-frame-a"]').click(); await settle();
    assert.equal((await state()).selectedId, 'qa-frame-a'); await owner({ id: 'qa-frame-a' });
    for (const selector of ['[data-prototype-flow-title-edit]', '[data-prototype-flow-destination-toggle]', '[data-prototype-flow-description-open]', '[data-prototype-flow-starting-point-remove]', '[data-prototype-interaction-add]', '[data-prototype-interaction-remove]', '[data-prototype-scroll-menu="overflow"]']) assert.equal(await panel.locator(selector).isDisabled(), true, `Viewer ${selector}`);
    await panel.locator('[data-prototype-interaction-edit="qa-interaction-a"]').click(); await flyout.waitFor(); await capture('prototype-viewer-inspection');
    const viewerTrigger = flyout.locator('[data-prototype-interaction-menu="trigger"]');
    assert.equal(await viewerTrigger.isDisabled(), true, 'Viewer Interaction inspection keeps trigger mutation disabled');
    await viewerTrigger.evaluate(element => element.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    assert.equal(await flyout.locator('[data-prototype-interaction-option="trigger"]').count(), 0,
      'A synthetic click cannot open a forbidden viewer mutation catalog');
    await equal(readonlyBefore, 'Viewer Interaction inspection preserves native records'); await sameCursor(readonlyCursor, 'Viewer trigger inspection does not push history'); await closeFlyout();
    await panel.locator('[data-prototype-flow-starting-point-copy]').click();
    const viewerHint = await panel.locator('[data-prototype-help-dismiss]').first().getAttribute('data-prototype-help-dismiss');
    assert.ok(viewerHint); await panel.locator(`[data-prototype-help-dismiss="${viewerHint}"]`).click(); assert.equal(await section(viewerHint).count(), 0);
    await panel.locator('[data-prototype-show-settings]').click(); assert.equal(await section('settings').count(), 1);
    assert.equal(await panel.locator('[data-prototype-control="device"]').isDisabled(), true);
    await capture('prototype-viewer-presentation');
    await select('qa-video'); for (const field of ['autoplay', 'loop', 'sound']) assert.equal(await panel.locator(`[data-prototype-video-${field}]`).isDisabled(), true);
    await equal(readonlyBefore, 'Viewer role preserves every complete record'); await sameCursor(readonlyCursor, 'Viewer role inspection has no history');
    const transport = await page.evaluate(() => window.__prototypeAtomicQaReadonlyTransport); assert.ok(transport?.calls.some(call => call.path === `/v1/documents/${PROTOTYPE_QA_VIEW_DOCUMENT}`)); assert.deepEqual(transport.unexpected, []);
    await emitArtifact('prototype-viewer-transport.json', JSON.stringify(transport, null, 2));
    checks.push('Real native document loader consumes synthetic viewer role; Page, Flow, interaction mutations, Scroll and Video are read-only while interaction inspection, Flow copy/select and scoped presentation remain usable without record/history writes');
    assert.deepEqual(warnings, []);
  } catch (error) { failure = `[${phase}] ${String(error?.stack || error)}`; try { await shot('prototype-failure'); } catch {} }
  finally {
    page.off('console', onConsole);
    await emitArtifact('prototype-react-outcomes.json', JSON.stringify({ success: !failure, phase, expectReact, checks, warnings, outcomes, failure,
      limits: ['Private synthetic manifest; this does not prove all imported files or external Figma parity.',
        'Native interaction flyout remains the existing owner; this check proves React-list command and anchor integration, not its full advanced action catalog.',
        'Complete Page comparisons cover the native persisted Page schema; arbitrary decoder Page metadata is not persisted by that owner.',
        'Viewer provider is synthetic and tests native frontend loader permission consumption; no server authorization or realtime collaboration proof.',
        'Screenshots are settled terminal observations, not action-to-paint latency measurements.'] }, null, 2) + '\n');
  }
  if (failure) throw Error(failure);
}

import assert from 'node:assert/strict';

// Real UI commands on the runner's private manifest. This accepts the standard
// page-1/frame-a/frame-b fixture as well as createSidebarFixture(); it never
// requires the optional fourteen-page capture fixture or a live document API.
export async function checkSidebarShell({ page, checks, shot }) {
  const url = new URL(page.url());
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.searchParams.get('manifest'), '/fixture.json');
  for (const key of ['doc', 'branch-id', 'version-id']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key} context`);
  const manifest = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.ok(manifest.nodes.some(node => node.id === 'frame-a' && node.pageId === 'page-1'));
  assert.ok(manifest.nodes.some(node => node.id === 'frame-b' && node.pageId === 'page-1'));

  const root = page.locator('[data-editor-sidebar-pages="react"]');
  const tabs = page.locator('#page-tabs'), toggle = page.locator('#pages-section-toggle');
  const menu = page.locator('#sidebar-page-context-menu');
  const row = id => tabs.locator(`[data-page-id="${id}"]`);
  const renameInput = id => tabs.locator(`[data-page-rename-input="${id}"]`);
  const frameRow = id => page.locator(`.layer-row[data-node-id="${id}"]`);
  const mode = name => page.locator(`[data-sidebar-mode="${name}"]:visible`).first();
  const focused = locator => locator.evaluate(element => document.activeElement === element);
  const settle = async (expectedPageId = '') => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // Page selection publishes before the native Layers tree. Its viewport
    // busy state stays active through first-visit painting and the loading
    // cover's minimum duration; two animation frames alone are not settlement.
    await page.waitForFunction(expectedPageId => {
      const viewport = document.getElementById('viewport');
      return viewport && viewport.getAttribute('aria-busy') !== 'true'
        && !viewport.classList.contains('is-page-switch-settling')
        && (!expectedPageId || document.querySelector('#page-tabs [aria-current="page"]')?.getAttribute('data-page-id') === expectedPageId);
    }, expectedPageId, { timeout: 45000 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const rows = () => tabs.locator('[data-page-id]').evaluateAll(elements => elements.map(element => ({
    id: element.dataset.pageId,
    name: element.querySelector('strong')?.textContent || (element.getAttribute('aria-label') === 'Page divider' ? '---' : element.textContent.trim()),
  })));
  const ids = async () => (await rows()).map(item => item.id);
  const activePage = () => tabs.locator('[aria-current="page"]').getAttribute('data-page-id');
  const switchPage = async id => {
    await row(id).click();
    await page.waitForFunction(id => document.querySelector(`#page-tabs [data-page-id="${id}"]`)?.getAttribute('aria-current') === 'page', id);
    await settle(id);
  };
  const openMenu = async id => {
    await row(id).click({ button: 'right' }); await menu.waitFor({ state: 'visible' });
  };
  const command = async (id, action) => {
    await openMenu(id); await menu.locator(`[data-context-action="${action}"]`).click();
    await menu.waitFor({ state: 'hidden' }); await settle();
  };
  const beginRename = async (id, context = false) => {
    if (context) await command(id, 'rename-page'); else await row(id).dblclick();
    const input = renameInput(id); await input.waitFor();
    await page.waitForFunction(id => document.activeElement?.getAttribute('data-page-rename-input') === id, id);
    return input;
  };
  const resize = async (selector, target, axis) => {
    const handle = page.locator(selector), current = Number(await handle.getAttribute('aria-valuenow'));
    if (current === target) return;
    const bounds = await handle.boundingBox(); assert.ok(bounds, `${selector} is visible`);
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    try {
      await page.mouse.move(x + (axis === 'x' ? target - current : 0), y + (axis === 'y' ? target - current : 0), { steps: 10 });
      await page.waitForFunction(({ selector, target }) => Number(document.querySelector(selector)?.getAttribute('aria-valuenow')) === target, { selector, target });
    } finally { await page.mouse.up(); }
    await settle();
  };
  const geometry = () => page.locator('#document-selection-frame').boundingBox();
  const assertGeometry = (before, after, label) => {
    assert.ok(before && after, `${label}: selection has a screen-space carrier`);
    for (const field of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(before[field] - after[field]) < 1.1, `${label}: ${field} changed from ${before[field]} to ${after[field]}`);
  };
  const positions = () => Promise.all(['X', 'Y'].map(axis => page.locator(`input[aria-label="${axis}-position"]`).inputValue()));
  const prefPrefix = 'figma-viewer:ui-prefs:v1:';
  const preferences = () => page.evaluate(prefix => Object.fromEntries(Object.keys(localStorage).filter(key => key.startsWith(prefix)).map(key => [key, localStorage.getItem(key)])), prefPrefix);
  await settle(); assert.equal(await root.count(), 1);
  const original = await page.evaluate(() => ({
    mode: document.querySelector('[data-sidebar-mode][aria-selected="true"]')?.dataset.sidebarMode || 'file',
    pageId: document.querySelector('#page-tabs [aria-current="page"]')?.dataset.pageId || 'page-1',
    expanded: document.querySelector('#pages-section-toggle')?.getAttribute('aria-expanded') === 'true',
    width: Number(document.querySelector('#sidebar-width-resizer')?.getAttribute('aria-valuenow')),
    height: Number(document.querySelector('#sidebar-pages-layers-resizer')?.getAttribute('aria-valuenow')),
    scrollTop: document.querySelector('#page-tabs')?.scrollTop || 0,
    selected: [...document.querySelectorAll('#sidebar-panel .layer-row[aria-selected="true"]')].map(row => row.dataset.nodeId),
  }));
  const originalPrefs = await preferences();
  const created = new Set();
  let originalRows = await rows(), clipboardBefore, failure;
  const cleanupErrors = [];
  const rememberNewRows = async () => {
    const previous = new Set(originalRows.map(item => item.id));
    for (const id of await ids()) if (!previous.has(id)) created.add(id);
  };
  const removeTemporaryPages = async () => {
    await rememberNewRows();
    for (const id of [...created]) {
      if (await row(id).count()) { await command(id, 'delete-page'); await row(id).waitFor({ state: 'hidden' }); }
      created.delete(id);
    }
  };
  try {
    await page.keyboard.press('Escape'); await mode('file').click();
    await page.locator('#sidebar-left-rail-main-menu-trigger').click();
    await page.locator('#sidebar-main-menu').waitFor({ state: 'visible' });
    // The Main menu overlays both File buttons. Find remains exposed at the
    // right edge of the Pages header and exercises a real outside click.
    await page.locator('#pages-find-button').click();
    await page.locator('#sidebar-main-menu').waitFor({ state: 'hidden' });
    await page.locator('#sidebar-search-panel').waitFor({ state: 'visible' });
    await page.locator('[data-action="close-sidebar-find"]').click();
    await page.locator('#sidebar-search-panel').waitFor({ state: 'hidden' });
    checks.push('Sidebar Find clicks retain shared-menu outside dismissal and return to the Pages controls');
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    originalRows = await rows(); assert.ok(originalRows.some(item => item.id === 'page-1'));
    await switchPage('page-1'); await frameRow('frame-a').click();
    const mainName = originalRows.find(item => item.id === 'page-1').name;
    const heightBeforeMinimize = Number(await page.locator('#sidebar-pages-layers-resizer').getAttribute('aria-valuenow'));
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Backslash`);
    await page.waitForFunction(() => document.querySelector('.app')?.classList.contains('ui-minimized'));
    await page.locator('#sidebar-minimized-expand-button').click();
    await page.waitForFunction(() => !document.querySelector('.app')?.classList.contains('ui-minimized'));
    await settle();
    assert.equal(Number(await page.locator('#sidebar-pages-layers-resizer').getAttribute('aria-valuenow')), heightBeforeMinimize, 'minimized chrome must not replace the saved Pages height with its toolbar bounds');
    checks.push('Minimize and real Expand preserve the Pages split height across the CSS/state transition');
    await shot('sidebar-shell-react');

    await toggle.focus(); await page.keyboard.press('Enter'); await tabs.waitFor({ state: 'hidden' });
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#pages-section-title').innerText(), mainName);
    assert.equal(await page.locator('#sidebar-panel').isVisible(), true);
    await page.keyboard.press('Enter'); await tabs.waitFor({ state: 'visible' });
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    for (const name of ['assets', 'agents', 'file']) {
      await mode(name).click(); assert.equal(await mode(name).getAttribute('aria-selected'), 'true');
      if (name === 'assets') assert.equal(await page.locator('#sidebar-panel.is-assets-browser').isVisible(), true);
      if (name === 'agents') assert.equal(await page.locator('#agents-sidebar').isVisible(), true);
      if (name !== 'file') assert.equal(await tabs.isHidden(), true);
    }
    checks.push('React Sidebar routes File, Assets and Agents through their visible controls; keyboard collapse keeps Layers available and uses the current page title');

    await page.locator('#add-page-button').click();
    const addedInput = tabs.locator('[data-page-rename-input]'); await addedInput.waitFor();
    const addedId = await addedInput.getAttribute('data-page-rename-input'); assert.ok(addedId); created.add(addedId);
    assert.equal(await focused(addedInput), true);
    const createdName = await addedInput.inputValue();
    assert.equal(await addedInput.evaluate(element => element.selectionEnd - element.selectionStart), createdName.length);
    const literalName = 'Sidebar <img src=x> & checks';
    await addedInput.fill(`  ${literalName}  `); await addedInput.press('Enter'); await addedInput.waitFor({ state: 'hidden' });
    assert.equal(await row(addedId).locator('strong').innerText(), literalName);
    assert.equal(await focused(row(addedId)), true);
    assert.equal(await row(addedId).locator('img').count(), 0);
    let input = await beginRename(addedId, true); await input.fill('Cancelled page draft'); await shot('sidebar-rename-react');
    await input.press('Escape'); await input.waitFor({ state: 'hidden' });
    assert.equal(await row(addedId).locator('strong').innerText(), literalName); assert.equal(await focused(row(addedId)), true);
    // The native baseline could show the old label while a removed input's
    // focusout had committed the canceled draft. Read it after another render.
    await switchPage('page-1'); await switchPage(addedId);
    assert.equal(await row(addedId).locator('strong').innerText(), literalName, 'Escape must preserve the engine page name after navigating away and back');
    input = await beginRename(addedId); await input.fill('   '); await input.press('Enter'); await input.waitFor({ state: 'hidden' });
    assert.equal(await row(addedId).locator('strong').innerText(), literalName);
    input = await beginRename(addedId); await input.fill('Sidebar blur committed'); await toggle.focus(); await input.waitFor({ state: 'hidden' });
    assert.equal(await row(addedId).locator('strong').innerText(), 'Sidebar blur committed');
    input = await beginRename(addedId); await input.fill(mainName); await input.press('Enter'); await input.waitFor({ state: 'hidden' });
    assert.equal(await row(addedId).locator('strong').innerText(), mainName, 'duplicate page names remain valid');
    checks.push('Add creates an engine-owned page and focuses its selected name; Enter trims/escapes names, Escape survives page-away/back and blank preserves the name, blur commits, and duplicate names are accepted');

    await switchPage('page-1');
    const beforeDuplicate = await ids();
    const sourceLayers = await page.locator('#sidebar-panel .layer-row .layer-name').allTextContents();
    const sourceLayerIds = await page.locator('#sidebar-panel .layer-row[data-node-id]').evaluateAll(elements => elements.map(element => element.dataset.nodeId));
    await command('page-1', 'duplicate-page');
    await page.waitForFunction(count => document.querySelectorAll('#page-tabs [data-page-id]').length === count + 1, beforeDuplicate.length);
    await rememberNewRows();
    const duplicateId = (await ids()).find(id => !beforeDuplicate.includes(id)); assert.ok(duplicateId);
    await settle(duplicateId);
    await page.waitForFunction(({ sourceLayerIds, layerCount }) => {
      const layerIds = [...document.querySelectorAll('#sidebar-panel .layer-row[data-node-id]')].map(element => element.getAttribute('data-node-id'));
      return layerIds.length === layerCount && layerIds.every(id => id && !sourceLayerIds.includes(id));
    }, { sourceLayerIds, layerCount: sourceLayers.length }, { timeout: 45000 });
    assert.equal(await activePage(), duplicateId);
    assert.deepEqual((await page.locator('#sidebar-panel .layer-row .layer-name').allTextContents()).sort(), [...sourceLayers].sort());
    assert.equal(await frameRow('frame-a').count(), 0, 'duplicated layers receive new engine IDs');
    assert.ok((await page.locator('#sidebar-panel .layer-row[data-node-id]').evaluateAll(elements => elements.map(element => element.dataset.nodeId))).every(id => !sourceLayerIds.includes(id)), 'every duplicated layer has a new engine ID');
    await switchPage('page-1'); await frameRow('frame-a').click();
    assert.equal(await frameRow('frame-b').count(), 1);
    const untouchedPosition = await positions();
    await page.evaluate(() => {
      const leaked = [], pointer = { id: null };
      const onKey = event => { if (event.target.closest?.('#sidebar-page-context-menu')) leaked.push(event.key); };
      const onPointer = event => { if (event.target.closest?.('#page-tabs [data-page-id]')) pointer.id = event.pointerId; };
      document.addEventListener('keydown', onKey); document.addEventListener('pointerdown', onPointer, true);
      window.__sidebarShellChecks = { leaked, pointer, onKey, onPointer };
    });
    await openMenu('page-1'); await shot('sidebar-context-react');
    for (const key of ['Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) await page.keyboard.press(key);
    assert.deepEqual(await positions(), untouchedPosition); assert.equal(await activePage(), 'page-1');
    assert.equal(await frameRow('frame-a').count(), 1); assert.equal(await frameRow('frame-b').count(), 1);
    assert.deepEqual(await page.evaluate(() => window.__sidebarShellChecks.leaked), []);
    await page.keyboard.press('Home'); assert.equal(await focused(menu.locator('[data-context-action="copy-page-link"]')), true);
    await page.keyboard.press('End'); assert.equal(await focused(menu.locator('[data-context-action="delete-page"]')), true);
    await page.keyboard.press('ArrowDown'); assert.equal(await focused(menu.locator('[data-context-action="copy-page-link"]')), true);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.origin });
    clipboardBefore = await page.evaluate(() => navigator.clipboard.readText());
    await page.keyboard.press('Enter'); await menu.waitFor({ state: 'hidden' });
    await page.waitForFunction(async () => (await navigator.clipboard.readText()).endsWith('#page=page-1'));
    const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
    assert.equal(copied.origin, url.origin); assert.equal(copied.searchParams.get('manifest'), '/fixture.json'); assert.equal(copied.hash, '#page=page-1');
    assert.equal(await focused(row('page-1')), true);
    await openMenu('page-1'); await page.keyboard.press('Escape'); await menu.waitFor({ state: 'hidden' }); assert.equal(await focused(row('page-1')), true);
    // A consumed page-focus request must not replay when the panel is shown
    // again: keyboard expansion and route activation keep their own focus.
    await toggle.focus(); await page.keyboard.press('Enter'); await tabs.waitFor({ state: 'hidden' });
    await page.keyboard.press('Enter'); await tabs.waitFor({ state: 'visible' });
    assert.equal(await focused(toggle), true, 'expansion must not replay the previous page-focus request');
    await mode('assets').click(); await mode('file').click();
    assert.equal(await focused(mode('file')), true, 'returning to File must preserve the route button focus');
    checks.push('Duplicate clones real page layers with new IDs; context keyboard navigation isolates canvas Delete/arrows, real Copy link writes the current page route, and Escape/action restores page focus');

    const drag = async (cancel, name) => {
      await switchPage('page-1'); await frameRow('frame-a').click();
      // A valid incoming preference can make the page list shorter than two
      // rows. Expose the real source and target with its real split control;
      // cleanup below restores the exact original preference.
      const split = page.locator('#sidebar-pages-layers-resizer');
      const neededHeight = await tabs.locator('.page-button-row').evaluateAll(elements => elements.reduce((height, element) => height + element.getBoundingClientRect().height, 0) + 4);
      const availableHeight = Number(await split.getAttribute('aria-valuemax'));
      if (Number(await split.getAttribute('aria-valuenow')) < neededHeight) await resize('#sidebar-pages-layers-resizer', Math.min(neededHeight, availableHeight), 'y');
      await tabs.evaluate(element => { element.scrollTop = 0; });
      await row(addedId).focus();
      const source = await row(addedId).boundingBox(), target = await row('page-1').boundingBox(); assert.ok(source && target);
      const listBounds = await tabs.boundingBox(); assert.ok(listBounds);
      assert.ok(source.y + source.height / 2 > listBounds.y && source.y + source.height / 2 < listBounds.y + listBounds.height, 'drag source midpoint is visibly inside Pages');
      assert.ok(target.y + 2 >= listBounds.y && target.y + 2 < listBounds.y + listBounds.height, 'drop target is visibly inside Pages');
      await page.mouse.move(source.x + 40, source.y + source.height / 2); await page.mouse.down();
      try {
        await page.mouse.move(target.x + 40, target.y + 2, { steps: 8 });
        await page.waitForFunction(() => document.body.classList.contains('is-page-reordering') && !!document.querySelector('.is-page-reorder-before, .is-page-reorder-after'));
        if (name) await shot(name);
        if (cancel === 'escape') await page.keyboard.press('Escape');
        if (cancel === 'pointer') {
          // Start with a real pointer gesture, then exercise the browser's
          // cancellation event explicitly (Playwright has no mouse.cancel()).
          const pointerId = await page.evaluate(() => window.__sidebarShellChecks.pointer.id); assert.ok(pointerId !== null);
          await row(addedId).dispatchEvent('pointercancel', { pointerId, pointerType: 'mouse', isPrimary: true, bubbles: true });
        }
      } finally { await page.mouse.up(); }
      await settle();
      assert.equal(await tabs.locator('.is-page-reorder-source, .is-page-reorder-before, .is-page-reorder-after').count(), 0);
    };
    const originalDragOrder = await ids();
    await drag('escape', 'sidebar-reorder-cancel-react'); assert.deepEqual(await ids(), originalDragOrder);
    await drag('pointer'); assert.deepEqual(await ids(), originalDragOrder);
    await drag(null, 'sidebar-reorder-react');
    const reordered = await ids(); assert.ok(reordered.indexOf(addedId) < reordered.indexOf('page-1'));
    assert.equal(await activePage(), 'page-1'); assert.equal(await frameRow('frame-a').getAttribute('aria-selected'), 'true');
    assert.deepEqual(await positions(), untouchedPosition);
    const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
    const expectHistoryOrder = async expected => {
      await page.waitForFunction(expected => JSON.stringify([...document.querySelectorAll('#page-tabs [data-page-id]')].map(element => element.dataset.pageId)) === JSON.stringify(expected), expected);
      await settle(); assert.deepEqual(await ids(), expected);
      assert.equal(await activePage(), 'page-1'); assert.equal(await frameRow('frame-a').getAttribute('aria-selected'), 'true');
      assert.deepEqual(await positions(), untouchedPosition);
    };
    await row('page-1').focus(); await page.keyboard.press(`${primary}+z`);
    await expectHistoryOrder(originalDragOrder);
    await row('page-1').focus(); await page.keyboard.press(`${primary}+Shift+z`);
    await expectHistoryOrder(reordered);
    checks.push('Page reorder uses a real pointer preview; Escape/pointercancel preserve order, drop changes it, and native Undo/Redo from a focused page row restore both orders while preserving the active page and selected-frame geometry');

    await removeTemporaryPages(); assert.deepEqual(await rows(), originalRows);
    await switchPage('page-1'); await frameRow('frame-a').click(); await settle();
    const widthHandle = page.locator('#sidebar-width-resizer'), splitHandle = page.locator('#sidebar-pages-layers-resizer');
    const newValue = async (handle, delta) => {
      const value = Number(await handle.getAttribute('aria-valuenow')), min = Number(await handle.getAttribute('aria-valuemin')), max = Number(await handle.getAttribute('aria-valuemax'));
      const next = value + delta <= max ? value + delta : Math.max(min, value - delta); assert.notEqual(next, value); return next;
    };
    const nextWidth = await newValue(widthHandle, 50), nextHeight = await newValue(splitHandle, 48);
    const beforeResize = await geometry();
    await resize('#sidebar-width-resizer', nextWidth, 'x'); assertGeometry(beforeResize, await geometry(), 'sidebar width compensation');
    await resize('#sidebar-pages-layers-resizer', nextHeight, 'y'); assertGeometry(beforeResize, await geometry(), 'Pages/Layers split');
    assert.ok(Math.abs((await tabs.boundingBox()).height - nextHeight) < 1);
    await shot('sidebar-resized-react');
    const actualWidth = Math.round((await page.locator('aside.sidebar').boundingBox()).width);
    const savedPrefs = Object.values(await preferences()).map(value => JSON.parse(value));
    assert.ok(savedPrefs.some(value => value.sidebarWidth === actualWidth && value.sidebarPagesHeight === nextHeight), 'native preference owner stores both resized values');
    await page.reload(); await settle();
    assert.equal(Number(await widthHandle.getAttribute('aria-valuenow')), nextWidth);
    assert.equal(Number(await splitHandle.getAttribute('aria-valuenow')), nextHeight);
    assert.deepEqual(await rows(), originalRows);
    await shot('sidebar-prefs-reloaded-react');
    checks.push('Temporary page deletion preserves every original ID/name/order; sidebar/split gestures preserve canvas screen geometry, write native UI preferences, and survive a real reload');
  } catch (error) { failure = error; }
  finally {
    const cleanup = async action => { try { await action(); } catch (error) { cleanupErrors.push(error); } };
    await cleanup(async () => {
      const input = tabs.locator('[data-page-rename-input]'); if (await input.count()) await input.first().press('Escape');
      if (await menu.isVisible()) await menu.press('Escape');
      if (await page.locator('.app.ui-minimized').count()) await page.locator('#sidebar-minimized-expand-button').click();
      await page.mouse.up(); await mode('file').click();
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
      if (originalRows) { await removeTemporaryPages(); assert.deepEqual(await rows(), originalRows); }
    });
    await cleanup(() => resize('#sidebar-width-resizer', original.width, 'x'));
    await cleanup(() => resize('#sidebar-pages-layers-resizer', original.height, 'y'));
    await cleanup(async () => {
      await switchPage(original.pageId);
      if (original.selected.length) {
        for (const [index, id] of original.selected.entries()) await frameRow(id).click(index ? { modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] } : {});
      } else { await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press('Escape'); }
      await tabs.evaluate((element, scrollTop) => { element.scrollTop = scrollTop; }, original.scrollTop);
      if (!original.expanded) await toggle.click();
      if (original.mode !== 'file') await mode(original.mode).click();
    });
    await cleanup(async () => {
      if (clipboardBefore !== undefined) await page.evaluate(value => navigator.clipboard.writeText(value), clipboardBefore);
      await page.evaluate(({ prefix, prefs }) => {
        const fixture = window.__sidebarShellChecks;
        if (fixture) { document.removeEventListener('keydown', fixture.onKey); document.removeEventListener('pointerdown', fixture.onPointer, true); delete window.__sidebarShellChecks; }
        for (const key of Object.keys(localStorage)) if (key.startsWith(prefix) && !(key in prefs)) localStorage.removeItem(key);
        for (const [key, value] of Object.entries(prefs)) localStorage.setItem(key, value);
      }, { prefix: prefPrefix, prefs: originalPrefs });
    });
  }
  if (failure) { if (cleanupErrors.length) failure.cause = new AggregateError(cleanupErrors, 'Sidebar cleanup also failed'); throw failure; }
  if (cleanupErrors.length) throw new AggregateError(cleanupErrors, 'Sidebar check fixture could not be restored');
  checks.push('Sidebar checks restore the original pages, active page/selection, route, collapse/scroll, panel dimensions, saved preferences and clipboard text');
}

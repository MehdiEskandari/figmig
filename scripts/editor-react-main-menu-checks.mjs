import assert from 'node:assert/strict';

export async function checkMainMenuShell({ page, checks, shot }) {
  const trigger = () => page.locator('#sidebar-menu-trigger:visible, #sidebar-left-rail-main-menu-trigger:visible').first();
  const main = page.locator('#sidebar-main-menu'), submenu = page.locator('#sidebar-main-submenu'), nested = page.locator('#sidebar-main-nested-submenu');
  const rootItem = action => page.locator(`[data-sidebar-main-menu-action="${action}"]`);
  const leaf = action => page.locator(`[data-sidebar-main-item-action="${action}"]`);
  const child = name => page.locator(`[data-sidebar-main-child-menu="${name}"]`);
  const focused = locator => locator.evaluate(element => element === document.activeElement);
  const open = async () => { if (await main.isHidden()) await trigger().click(); await main.waitFor({ state: 'visible' }); };
  const openBranch = async name => { await open(); await rootItem(name).hover(); await submenu.waitFor({ state: 'visible' }); assert.equal(await submenu.getAttribute('data-sidebar-main-submenu-name'), name); };
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-editor-main-menu="react"]').count(), 1);
  assert.equal(await trigger().isEnabled(), true);
  await open(); await shot('main-menu-react');
  assert.equal(await focused(rootItem('back-to-files')), true);
  assert.equal(await trigger().getAttribute('aria-expanded'), 'true');
  assert.equal(await rootItem('back-to-files').getAttribute('tabindex'), '0');
  await page.keyboard.press('End'); assert.equal(await focused(rootItem('help-account')), true);
  await page.keyboard.press('ArrowDown'); assert.equal(await focused(rootItem('back-to-files')), true);
  await page.keyboard.press('ArrowUp'); assert.equal(await focused(rootItem('help-account')), true);
  await page.keyboard.press('Home'); assert.equal(await focused(rootItem('back-to-files')), true);
  checks.push('React application menu owns both triggers and its panel; root keyboard focus wraps and supports Home/End');

  await rootItem('view').hover(); await submenu.waitFor({ state: 'visible' });
  await rootItem('view').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await focused(leaf('view.toggle-pixel-grid')), true);
  await child('view.outline').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await focused(leaf('view.outline-show')), true);
  assert.equal(await child('view.outline').getAttribute('aria-expanded'), 'true');
  await shot('main-menu-outline-react');
  await page.keyboard.press('ArrowLeft'); assert.equal(await nested.isHidden(), true); assert.equal(await focused(child('view.outline')), true);
  await page.keyboard.press('ArrowLeft'); assert.equal(await submenu.isHidden(), true); assert.equal(await focused(rootItem('view')), true);
  await page.keyboard.press('Escape'); assert.equal(await main.isHidden(), true); assert.equal(await focused(trigger()), true);
  checks.push('nested application-menu keyboard entry and left navigation restore parent focus without reopening; Escape restores active trigger');

  await openBranch('plugins'); await rootItem('plugins').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await focused(child('plugins.saved-plugins')), true, 'disabled Run last plugin and separator are skipped');
  await page.keyboard.press('End'); assert.equal(await focused(page.locator('#sidebar-main-submenu [data-sidebar-main-submenu-label="Manage plugins…"]')), true);
  await page.keyboard.press('ArrowDown'); assert.equal(await focused(child('plugins.saved-plugins')), true);
  await page.keyboard.press('Tab'); assert.equal(await main.isHidden(), true);
  checks.push('submenu roving focus skips disabled items and separators and Tab retires all panels');

  await open(); await rootItem('quick-actions').click();
  assert.equal(await main.isHidden(), true);
  const search = page.locator('[data-quick-actions-search]');
  await search.waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-quick-actions-search'));
  await page.keyboard.press('Escape');
  await search.waitFor({ state: 'hidden' });
  await openBranch('file'); await page.locator('#sidebar-main-submenu [data-sidebar-main-submenu-label="New Design"]').click();
  await page.waitForFunction(() => document.getElementById('quick-tool-hint')?.textContent.includes('New Design is mirrored for parity only right now.'));
  assert.equal(await main.isHidden(), true);
  checks.push('Actions focuses the real search dialog and unavailable submenu items explain their state');

  await openBranch('view'); const originalPixel = await leaf('view.toggle-pixel-grid').getAttribute('aria-checked');
  await leaf('view.toggle-pixel-grid').click(); assert.equal(await main.isHidden(), true);
  await page.locator('#inspector-zoom-trigger').click();
  assert.equal(await page.locator('[data-zoom-menu-toggle="pixel-grid"]').getAttribute('aria-checked'), originalPixel === 'true' ? 'false' : 'true');
  await page.locator('[data-zoom-menu-toggle="pixel-grid"]').click();
  await openBranch('view'); assert.equal(await page.locator('#inspector-zoom-menu').isHidden(), true);
  assert.equal(await leaf('view.toggle-pixel-grid').getAttribute('aria-checked'), originalPixel);
  await leaf('view.zoom-100').click(); await page.waitForFunction(() => document.getElementById('zoom-value')?.textContent === '100%');
  checks.push('application-menu commands and React view controls share authoritative pixel-grid and camera state');

  await openBranch('view'); await child('view.outline').hover(); await nested.waitFor({ state: 'visible' });
  const originalOutline = await leaf('view.outline-show').getAttribute('aria-checked');
  await leaf('view.outline-show').focus(); await page.keyboard.press(' '); assert.equal(await main.isHidden(), true);
  await openBranch('view'); await child('view.outline').hover();
  assert.equal(await leaf('view.outline-show').getAttribute('aria-checked'), originalOutline === 'true' ? 'false' : 'true');
  await leaf('view.outline-show').click();
  await openBranch('preferences'); const originalSnap = await leaf('preferences.toggle-snap-geometry').getAttribute('aria-checked');
  await leaf('preferences.toggle-snap-geometry').click(); await openBranch('preferences');
  assert.equal(await leaf('preferences.toggle-snap-geometry').getAttribute('aria-checked'), originalSnap === 'true' ? 'false' : 'true');
  await leaf('preferences.toggle-snap-geometry').click();
  checks.push('nested Space activation and persisted canvas preference commands execute once and reopen with fresh checked state');

  await page.locator('#viewport').click({ position: { x: 10, y: 100 } }); await page.keyboard.press('Escape');
  await openBranch('view');
  assert.equal(await leaf('view.zoom-selection').getAttribute('aria-disabled'), 'true');
  assert.equal(await leaf('view.previous-page').getAttribute('aria-disabled'), 'true');
  assert.equal(await leaf('view.next-page').getAttribute('aria-disabled'), 'true');
  await page.keyboard.press('Escape');
  await page.locator('.layer-row[data-node-id="frame-a"]').click();
  await openBranch('view'); assert.notEqual(await leaf('view.zoom-selection').getAttribute('aria-disabled'), 'true');
  await leaf('view.zoom-selection').click(); assert.equal(await main.isHidden(), true);
  assert.ok(Number.parseFloat(await page.locator('#inspector-zoom-trigger').innerText()) > 100, 'selection fit uses the selected 300px frame');
  await openBranch('vector');
  const disabledVector = leaf('vector.join-selection'); assert.equal(await disabledVector.getAttribute('aria-disabled'), 'true');
  await disabledVector.dispatchEvent('click'); assert.equal(await main.isVisible(), true);
  checks.push('current selection and page availability drive live command eligibility; disabled vector actions cannot dispatch');


  const positionInputs = () => Promise.all(['X-position', 'Y-position'].map(label => page.locator(`input[aria-label="${label}"]`).inputValue()));
  const originalPosition = await positionInputs();
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const samePosition = async () => {
    await settle(); assert.equal(await page.locator('.layer-row[data-node-id="frame-a"]').count(), 1, 'focused menu commands cannot delete the document selection');
    assert.deepEqual(await positionInputs(), originalPosition, 'focused menus cannot nudge the document selection');
  };
  await rootItem('back-to-files').focus();
  for (const key of ['ArrowRight', 'ArrowLeft', 'Delete']) { await page.keyboard.press(key); await samePosition(); assert.equal(await main.isVisible(), true); }
  await rootItem('view').focus(); await page.keyboard.press('ArrowRight');
  await leaf('view.toggle-pixel-grid').focus(); await page.keyboard.press('ArrowRight'); await samePosition();
  await page.keyboard.press('Escape');
  for (const key of ['Enter', ' ', 'ArrowDown', 'ArrowUp']) {
    await trigger().focus(); await page.keyboard.press(key); await main.waitFor({ state: 'visible' }); await samePosition();
    assert.equal(await focused(rootItem(key === 'ArrowUp' ? 'help-account' : 'back-to-files')), true);
    await page.keyboard.press('Escape');
  }
  await trigger().focus(); await page.keyboard.press('Delete'); await samePosition(); assert.equal(await main.isHidden(), true);
  // Keyboard ownership is local to menu controls, not a document-wide blocker.
  await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press('ArrowRight');
  await page.waitForFunction(before => document.querySelector('input[aria-label="X-position"]')?.value !== before, originalPosition[0]);
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(before => document.querySelector('input[aria-label="X-position"]')?.value === before, originalPosition[0]);
  assert.deepEqual(await positionInputs(), originalPosition);
  checks.push('menu and trigger keyboard ownership blocks canvas nudges/deletion, keeps native Enter/Space activation, and releases canvas keys after close');

  await page.locator('#inspector-present-trigger').click(); assert.equal(await main.isHidden(), true); assert.equal(await page.locator('#inspector-prototype-menu').isVisible(), true);
  await open(); assert.equal(await page.locator('#inspector-prototype-menu').isHidden(), true);
  await page.locator('#inspector-profile-trigger').click(); assert.equal(await main.isHidden(), true); assert.equal(await page.locator('#inspector-profile-menu').isVisible(), true);
  await open(); assert.equal(await page.locator('#inspector-profile-menu').isHidden(), true);
  await page.locator('#help-widget-button').click(); assert.equal(await main.isHidden(), true); assert.equal(await page.locator('#help-widget-menu').isVisible(), true);
  await open(); assert.equal(await page.locator('#help-widget-menu').isHidden(), true);
  await page.locator('#viewport').click({ position: { x: 10, y: 100 } }); assert.equal(await main.isHidden(), true);
  checks.push('application, View, Prototype, multiplayer and Help menus remain mutually exclusive and outside dismissal retires the tree');

  const previousViewport = page.viewportSize();
  await page.setViewportSize({ width: 800, height: 520 });
  await openBranch('view'); await child('view.outline').hover(); await nested.waitFor({ state: 'visible' });
  for (const panel of [main, submenu, nested]) {
    const bounds = await panel.boundingBox();
    assert.ok(bounds && bounds.x >= 7 && bounds.y >= 7 && bounds.x + bounds.width <= 793 && bounds.y + bounds.height <= 513, `menu remains reachable: ${JSON.stringify(bounds)}`);
  }
  await shot('main-menu-narrow-react'); await page.keyboard.press('Escape');
  await page.setViewportSize(previousViewport);
  checks.push('root and both submenu levels clamp within a short narrow viewport');
}

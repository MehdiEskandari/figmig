import assert from 'node:assert/strict';
export async function checkPrototypeLaunch({ page, context, origin, shot, checks, enableFlow }) {
  const trigger = page.locator('#inspector-present-trigger'), menu = page.locator('#inspector-prototype-menu');
  const present = page.locator('[data-prototype-view-mode="present"]'), preview = page.locator('[data-prototype-view-mode="preview"]');
  await trigger.click(); await menu.waitFor(); await shot('prototype-menu');
  assert.equal(await page.locator('[data-editor-prototype-launch="react"]').count(), 1);
  assert.equal(await present.evaluate(el => el === document.activeElement), true);
  assert.equal(await present.getAttribute('tabindex'), '0'); assert.equal(await preview.getAttribute('tabindex'), '-1');
  await page.keyboard.press('ArrowUp'); assert.equal(await preview.evaluate(el => el === document.activeElement), true);
  assert.equal(await preview.getAttribute('aria-checked'), 'false');
  await page.keyboard.press('ArrowDown'); assert.equal(await present.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('End'); assert.equal(await preview.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Home'); assert.equal(await present.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Escape'); assert.equal(await menu.isHidden(), true); assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
  checks.push('Prototype radios retain roving focus, checked-mode independence, wrap/Home/End and Escape return focus');
  await trigger.click(); await preview.click();
  assert.equal(await menu.isHidden(), true); assert.equal(await page.locator('#prototype-inline-preview').isHidden(), true);
  assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
  await trigger.click(); assert.equal(await preview.getAttribute('aria-checked'), 'true');
  assert.equal(await preview.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Tab'); assert.equal(await menu.isHidden(), true);
  assert.equal(await page.locator('#inspector-share-trigger').evaluate(el => el === document.activeElement), true, 'Tab leaves the menu for the next toolbar control');
  await trigger.click(); await page.keyboard.press('Shift+Tab'); assert.equal(await menu.isHidden(), true);
  assert.equal(await trigger.evaluate(el => el === document.activeElement), true, 'Shift+Tab leaves the menu for its trigger');
  checks.push('Preview without a flow uses the engine hint and restores control focus without creating a session');

  enableFlow(); await page.reload(); await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
  await trigger.click(); await page.keyboard.press('End');
  const existingPages = context.pages().length;
  await page.keyboard.press('Enter');
  const dialog = page.locator('#prototype-inline-preview'); await dialog.waitFor();
  const frame = page.locator('#prototype-inline-preview-frame');
  await page.waitForFunction(() => document.getElementById('prototype-inline-preview-frame')?.contentDocument?.querySelector('.app')?.classList.contains('prototype-playback-active'));
  assert.equal(context.pages().length, existingPages, 'Preview must not open another tab');
  assert.equal(await page.evaluate(() => document.querySelector('.app')?.classList.contains('prototype-playback-active')), false, 'the parent stays in edit mode');
  const previewUrl = new URL(await frame.getAttribute('src'), origin);
  assert.equal(previewUrl.pathname, '/design/'); assert.equal(previewUrl.searchParams.get('prototype-flow-session-mode'), 'preview');
  assert.equal(previewUrl.searchParams.get('prototype-flow-session'), 'frame-a');
  await page.locator('#prototype-inline-preview-close').click(); await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.id === 'inspector-present-trigger');
  checks.push('Enter opens one real inline Preview child, leaves the parent editable and restores the React trigger on close');

  await trigger.click(); await page.keyboard.press(' '); await dialog.waitFor();
  await page.locator('#prototype-inline-preview-close').click(); await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.id === 'inspector-present-trigger');
  checks.push('Space activates the selected Preview once and does not reach the canvas pan shortcut');

  const popupPromise = context.waitForEvent('page');
  await page.locator('#inspector-present-primary').click();
  const popup = await popupPromise; await popup.waitForLoadState('domcontentloaded');
  await popup.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
  // The skeleton starts hidden before the deferred production engine bootstraps.
  // Wait for the actual player owner before qualifying its React-free surface.
  await popup.waitForFunction(() => document.querySelector('.app')?.classList.contains('prototype-player-surface')
    && document.querySelector('.app')?.classList.contains('prototype-playback-active'), null, { timeout: 45000 });
  const url = new URL(popup.url()); assert.equal(url.pathname, '/proto/'); assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'present');
  assert.equal(context.pages().length, existingPages + 1);
  assert.equal(await popup.locator('[data-editor-view-options="react"], [data-editor-prototype-launch="react"], [data-editor-main-menu="react"], [data-editor-profile-menu="react"], [data-editor-help-menu="react"], [data-editor-project-menu="react"], [data-editor-keyboard-shortcuts="react"], [data-editor-url-import="react"], [data-editor-file-header="react"], [data-editor-version-history="react"], [data-editor-version-history-dialog="react"], [data-editor-settings-dialog]').count(), 0);
  assert.equal(await popup.evaluate(() => document.querySelector('.app')?.classList.contains('prototype-player-surface')), true);
  assert.equal(await popup.evaluate(() => window.opener === null), true);
  await popup.close(); await page.bringToFront(); await trigger.click(); assert.equal(await present.getAttribute('aria-checked'), 'true');
  await page.keyboard.press('Escape');
  checks.push('primary Present overrides Preview and opens one isolated player tab with no detached editor React roots');
}

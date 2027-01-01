import assert from 'node:assert/strict';
import path from 'node:path';
export async function captureSettingsPanel(page, artifactDir) {
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => { applyThemeMode(theme); openProfileModal(null, { tab: 'account' }); }, theme);
    for (const tab of ['account', 'community', 'notifications', 'security']) {
      await page.locator(`[data-settings-tab="${tab}"]`).click();
      if (tab === 'community') await page.evaluate(() => loadCommunityProfile());
      if (tab === 'notifications') await page.waitForFunction(() => !notificationPrefsState.loading);
      if (tab === 'security') await page.waitForFunction(() => !securityState.sessionsLoading && !securityState.tokensLoading && !securityState.connectedAppsLoading);
      await page.waitForLoadState('networkidle');
      await page.locator('.files-settings-modal-scroll').evaluate(node => { node.scrollTop = 0; document.activeElement?.blur(); });
      await page.screenshot({ clip: await page.locator('.files-settings-modal-shell').boundingBox(), path: path.join(artifactDir, `settings-panel-${tab}-${theme}.png`), animations: 'disabled' });
    }
    await page.locator('button[data-close-profile-modal]').click();
  }
  await page.evaluate(() => applyThemeMode('dark'));
}

export async function checkSettingsPanel({ page, fixture, mutations, artifactDir, record }) {
  const root = page.locator('#files-settings-root');
  const opener = page.locator('.profile-button');
  await opener.click(); await page.locator('[data-utility-action="settings"]').click();
  assert.equal(await root.locator('[role="dialog"]').count(), 1);
  assert.equal(await page.locator('#files-profile-modal-layer [role="dialog"]').count(), 0);
  assert.equal(await page.locator('[data-settings-tab="account"]').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('[data-settings-tab="community"]').getAttribute('aria-selected'), 'true');
  assert.ok((await page.locator('#files-settings-panel-community').textContent()).includes('@my_handle'));
  await page.keyboard.press('End');
  assert.equal(await page.locator('[data-settings-tab="security"]').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Home');
  assert.equal(await page.locator('[data-settings-tab="account"]').getAttribute('tabindex'), '0');
  record('React owns all four settings tabs, their keyboard navigation and the sole parent dialog');

  const theme = page.locator('[data-settings-action="theme-picker"]'); await theme.click();
  await page.locator('[data-settings-theme-mode="light"]').click();
  assert.equal(await page.locator('html').getAttribute('data-resolved-theme'), 'light');
  assert.equal(await theme.evaluate(node => node === document.activeElement), true);
  await theme.click(); await page.keyboard.press('Escape');
  assert.equal(await theme.getAttribute('aria-expanded'), 'false'); assert.equal(await root.locator('[role="dialog"]').count(), 1);
  await theme.click(); await page.locator('[data-settings-theme-mode="dark"]').click();
  const contrast = page.locator('[data-settings-toggle="enhanceContrast"]'); await contrast.click();
  assert.equal(await contrast.getAttribute('aria-checked'), 'true'); assert.equal(await page.locator('html').getAttribute('data-enhance-contrast'), 'true');
  await contrast.click(); assert.equal(await page.locator('html').getAttribute('data-enhance-contrast'), 'false');
  record('The React theme menu updates the real theme, closes independently with Escape, and contrast applies immediately');

  fixture.state.prefs = { 'email.master': true, 'email.comments.global.nothing': true };
  await page.evaluate(() => window.FigmigFilesReact.loadSettingsPreferences(true));
  await page.locator('[data-settings-tab="notifications"]').click();
  await page.waitForFunction(() => notificationPrefsState.loaded && !notificationPrefsState.loading);
  const none = page.locator('[data-settings-choice="fileComments"][data-settings-value="none"]');
  assert.equal(await none.getAttribute('aria-checked'), 'true');
  await none.focus(); await page.keyboard.press('Home');
  const all = page.locator('[data-settings-choice="fileComments"][data-settings-value="all"]');
  assert.equal(await all.getAttribute('aria-checked'), 'true'); assert.equal(await all.evaluate(node => node === document.activeElement), true);
  await page.waitForFunction(() => notificationPrefsState.prefs['email.comments.global.everything'] === true);
  await page.evaluate(() => window.FigmigFilesReact.flushSettingsPreferences());
  const changes = fixture.requests.filter(request => request.key === 'PATCH /v1/me/notification-prefs');
  assert.deepEqual(changes.at(-1).body, { prefs: { 'email.comments.global.everything': true, 'email.comments.global.mentions': false, 'email.comments.global.nothing': false } });
  const email = page.locator('[data-settings-toggle="emailNotifications"]'); fixture.state.preferenceFailure = true;
  await email.click(); await page.evaluate(() => window.FigmigFilesReact.flushSettingsPreferences());
  await root.locator('[role="alert"]').waitFor();
  assert.equal(await email.getAttribute('aria-checked'), 'false');
  assert.equal(await email.evaluate(node => node === document.activeElement), true);
  await root.locator('[role="alert"] button').click();
  await page.evaluate(() => window.FigmigFilesReact.flushSettingsPreferences());
  await root.locator('[role="alert"]').waitFor({ state: 'hidden' });
  assert.equal(fixture.state.prefs['email.master'], false);
  await page.waitForFunction(() => document.querySelector('.files-settings-pref-stack')?.classList.contains('is-muted'));
  await email.click();
  await page.evaluate(() => window.FigmigFilesReact.flushSettingsPreferences());
  record('Notification radios hydrate and use keyboard selection; failed saves retain the edit with a visible retry that converges with backend preferences');

  const date = new Date(Date.now() - 86400000).toISOString();
  fixture.state.sessions = [{ id: 'current', is_current: true, user_agent: 'Chrome/1 Mac OS X', created_at: date }, { id: 'other', user_agent: 'Firefox/1 Linux', created_at: date, last_seen_ip: '127.0.0.2' }];
  fixture.state.tokens = [{ id: 'panel-token', name: '<unsafe token>', token_prefix: 'test', created_at: date, expires_at: null, last_used_at: null }];
  fixture.state.apps = [{ authorization_id: 'panel-app', app_name: '<unsafe app>', app_homepage_url: 'javascript:alert(1)', scopes: ['file_content:read'] }];
  await page.locator('[data-settings-tab="security"]').click();
  await page.locator('[data-session-id="other"]').first().waitFor(); await page.locator('[data-token-id="panel-token"]').first().waitFor();
  await page.locator('[data-authz-id="panel-app"]').first().waitFor();
  assert.equal(await page.locator('[data-session-id="current"] [data-settings-action]').count(), 0);
  assert.equal(await page.locator('[data-authz-id="panel-app"] a').count(), 0);
  assert.equal(await page.locator('[data-token-id="panel-token"] unsafe').count(), 0);
  fixture.state.revokeFailure = true;
  const failedRevoke = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().endsWith('/v1/auth/sessions/other') && response.status() === 503);
  await page.locator('[data-settings-action="sign-out-session"][data-session-id="other"]').click(); await failedRevoke;
  await page.locator('[data-settings-action="sign-out-session"][data-session-id="other"]').waitFor();
  await page.locator('[data-settings-action="sign-out-session"][data-session-id="other"]').click();
  await page.locator('[data-session-id="other"]').first().waitFor({ state: 'hidden' });
  await page.locator('[data-settings-action="revoke-token"][data-token-id="panel-token"]').click(); await page.locator('[data-token-id="panel-token"]').first().waitFor({ state: 'hidden' });
  await page.locator('[data-settings-action="revoke-app"][data-authz-id="panel-app"]').click();
  await page.locator('.files-app-dialog-button--secondary').click();
  assert.equal(await page.locator('[data-authz-id="panel-app"]').first().isVisible(), true);
  assert.equal(mutations.filter(item => item.key === 'DELETE /v1/me/connected-apps/panel-app').length, 0);
  await page.locator('[data-settings-action="revoke-app"][data-authz-id="panel-app"]').click();
  await page.locator('[data-app-dialog-confirm]').click();
  await page.locator('[data-authz-id="panel-app"]').first().waitFor({ state: 'detached' });
  assert.ok((await page.locator('#files-settings-panel-security').textContent()).includes("You don't have any connected apps."));
  record('React security rows protect the current session, render safe text/links, retain failed revokes and remove confirmed revokes');

  await page.locator('[data-settings-tab="account"]').click();
  const edit = page.locator('[data-settings-action="edit-avatar"]');
  fixture.state.avatar = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512; const ctx = canvas.getContext('2d'); ctx.fillStyle = '#8844dd'; ctx.fillRect(0, 0, 512, 512); return canvas.toDataURL('image/png'); });
  const picker = page.waitForEvent('filechooser'); await edit.click();
  await (await picker).setFiles({ name: 'fixture-avatar.png', mimeType: 'image/png', buffer: Buffer.from(fixture.state.avatar.split(',')[1], 'base64') });
  await page.locator('.files-avatar-editor-modal').waitFor();
  assert.equal(await root.locator('.files-profile-modal-layer').isHidden(), true);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), true);
  await page.locator('.files-avatar-editor-save').click(); await page.locator('.files-avatar-editor-modal').waitFor({ state: 'hidden' });
  await page.locator('.files-settings-avatar-frame img').waitFor();
  assert.equal(await edit.evaluate(node => node === document.activeElement), true);
  assert.equal(mutations.filter(item => item.key === 'POST /v1/me/avatar').at(-1).body.multipart, true);
  record('Avatar selection, crop, multipart upload and parent focus still work while React owns the settings dialog');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.files-settings-modal-shell').screenshot({ path: path.join(artifactDir, 'settings-panel-mobile.png'), animations: 'disabled' });
  const bounds = await page.locator('.files-settings-modal-shell').boundingBox(); assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
  await page.keyboard.press('Escape'); assert.equal(await opener.evaluate(node => node === document.activeElement), true);
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), false);
  assert.equal(await page.evaluate(() => securityState.lastMintedSecret), '');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => { window.FigmigFilesReact.acceptSettingsAccountProfile({ avatar_url: '' }); syncProfileChrome(); showToast('', { durationMs: 1 }); });
  record('React settings fit the mobile viewport, return focus on close and retire one-time security secrets');
}

import assert from 'node:assert/strict';
import path from 'node:path';

export function createSettingsFixture() {
  const requests = [];
  let release, delay = null;
  const state = { fail: '', enabled: false, profile: null, tokens: [], sessions: [], apps: [], prefs: {}, preferenceFailure: false, revokeFailure: false, avatar: '' };
  return { requests, state,
    hold() { delay = new Promise(resolve => { release = resolve; }); },
    release() { release?.(); release = null; delay = null; },
    async response(url, method, body) {
      const key = `${method} ${url.pathname}`;
      if (url.pathname === '/v1/me/notification-prefs') {
        requests.push({ key, body });
        if (method === 'PATCH') {
          if (state.preferenceFailure) { state.preferenceFailure = false; return { status: 503, data: { message: 'Could not save preference' } }; }
          Object.assign(state.prefs, body.prefs);
        }
        return method === 'PATCH' ? { status: 204, data: null } : { data: { prefs: state.prefs } };
      }
      if (url.pathname === '/v1/me/avatar' && method === 'POST') {
        requests.push({ key, body });
        if (delay) await delay;
        if (state.fail) { const failure = state.fail; state.fail = ''; return { status: 503, data: { message: failure } }; }
        return { data: { id: 'react-user', email: 'react@example.test', display_name: 'React migration', avatar_url: state.avatar } };
      }
      if (method === 'DELETE' && /^\/v1\/(auth\/(sessions|tokens)|me\/connected-apps)\//.test(url.pathname)) {
        requests.push({ key, body });
        if (state.revokeFailure) { state.revokeFailure = false; return { status: 503, data: { message: 'Fixture denial' } }; }
        const id = decodeURIComponent(url.pathname.split('/').at(-1));
        if (url.pathname.includes('/sessions/')) state.sessions = state.sessions.filter(row => row.id !== id);
        if (url.pathname.includes('/tokens/')) state.tokens = state.tokens.filter(row => row.id !== id);
        if (url.pathname.includes('/connected-apps/')) state.apps = state.apps.filter(row => row.authorization_id !== id);
        return { data: {} };
      }
      if (!['/v1/me/community-profile', '/v1/me/email-change', '/v1/me/email-change/confirm', '/v1/me/password', '/v1/auth/2fa/setup', '/v1/auth/2fa/confirm', '/v1/auth/2fa', '/v1/auth/tokens', '/v1/auth/sessions', '/v1/me/connected-apps'].includes(url.pathname)) return null;
      requests.push({ key, body });
      if (method !== 'GET') {
        if (delay) await delay;
        if (state.fail) { const failure = state.fail; state.fail = ''; return typeof failure === 'string' ? { status: 400, data: { message: failure } } : failure; }
      }
      if (url.pathname === '/v1/me/community-profile') {
        if (method === 'POST') state.profile = { handle: body.handle.toLowerCase(), display_name: 'React migration', avatar_url: null };
        return { data: state.profile };
      }
      if (url.pathname === '/v1/auth/2fa/setup') return { data: { secret: 'FIXTURESETUP', uri: 'otpauth://totp/fixture' } };
      if (url.pathname === '/v1/auth/2fa/confirm') state.enabled = true;
      if (url.pathname === '/v1/auth/2fa' && method === 'DELETE') state.enabled = false;
      if (url.pathname === '/v1/auth/2fa') return { data: { enabled: state.enabled } };
      if (url.pathname === '/v1/auth/tokens') {
        if (method === 'GET') return { data: { tokens: state.tokens } };
        const token = { id: `settings-token-${state.tokens.length}`, name: body.name, token_prefix: 'fixture', created_at: new Date().toISOString(), expires_at: body.expires_at, last_used_at: null };
        state.tokens.push(token); return { data: { ...token, secret: 'fixture-once-secret' } };
      }
      if (url.pathname === '/v1/auth/sessions') return { data: { sessions: state.sessions } };
      if (url.pathname === '/v1/me/connected-apps') return { data: { connected: state.apps } };
      return { data: {} };
    },
  };
}

export async function captureSettingsForms(page, artifactDir) {
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => { applyThemeMode(theme); openProfileModal(null, { tab: 'account' }); }, theme);
    for (const kind of ['email', 'community', 'password', 'two-factor', 'token']) {
      await page.evaluate(kind => kind === 'email' ? handleEditProfileEmail() : openSettingsSubdialog(kind), kind);
      // Compare the same resting state; keyboard focus is verified separately.
      await page.locator('.files-settings-subdialog input').first().evaluate(input => input.blur());
      await page.locator('.files-settings-subdialog').screenshot({ path: path.join(artifactDir, `settings-${kind}-${theme}.png`), animations: 'disabled' });
      await page.locator('[data-close-settings-subdialog]').first().click();
      await page.locator('.files-settings-subdialog').waitFor({ state: 'hidden' });
    }
    await page.locator('button[data-close-profile-modal]').click();
  }
  await page.evaluate(() => applyThemeMode('dark'));
}

export async function checkSettingsForms({ page, fixture, record, artifactDir }) {
  const modal = page.locator('#files-settings-form-root [role="dialog"]');
  const error = page.locator('#files-settings-form-error');
  const open = async kind => {
    await page.evaluate(kind => { openProfileModal(document.querySelector('.profile-button'), { tab: 'account' }); openSettingsSubdialog(kind); }, kind);
    await modal.waitFor();
  };
  const closed = () => modal.waitFor({ state: 'hidden' });
  await open('email');
  assert.equal(await page.locator('.files-app').evaluate(node => node.inert), true);
  assert.equal(await page.locator('#files-profile-modal-layer').isHidden(), true);
  await page.locator('[data-settings-email-address]').fill('New@Example.test');
  await page.locator('[data-settings-email-password]').fill('fixture-password');
  fixture.hold(); const first = fixture.requests.length;
  await page.locator('[data-settings-email-password]').press('Enter');
  await page.waitForFunction(() => document.querySelector('#files-settings-form-root [aria-busy="true"]'));
  await page.locator('[data-settings-subdialog-submit="email"]').evaluate(button => { button.click(); button.click(); });
  await page.keyboard.press('Escape'); assert.equal(await modal.count(), 1);
  assert.equal(await page.locator('[data-settings-email-password]').getAttribute('readonly'), '');
  fixture.release();
  await page.locator('[data-settings-email-code]').waitFor();
  assert.equal(fixture.requests.slice(first).filter(item => item.key === 'POST /v1/me/email-change').length, 1);
  assert.equal(await page.locator('[data-settings-email-code]').evaluate(node => node === document.activeElement), true);
  fixture.state.fail = 'The code was not accepted';
  await page.locator('[data-settings-email-code]').fill('123456'); await page.keyboard.press('Enter');
  await error.waitFor(); assert.equal(await error.textContent(), 'The code was not accepted');
  await page.locator('[data-settings-email-code]').fill('۱۲۳۴۵۶'); await page.keyboard.press('Enter'); await closed();
  assert.equal(await page.evaluate(() => accountProfile.email), 'new@example.test');
  assert.deepEqual(fixture.requests.filter(item => item.key === 'POST /v1/me/email-change/confirm').at(-1).body, { code: '123456' });
  assert.equal(await page.locator('[data-settings-tab="account"]').evaluate(node => node === document.activeElement), true);
  record('React email form uses native Enter, deduplicates pending sends, focuses verification, retries errors and commits the normalized destination');

  await open('community'); fixture.state.fail = '<img src=x onerror=alert(1)> Handle taken';
  await page.locator('[data-settings-community-handle]').fill('Taken'); await page.keyboard.press('Enter');
  await error.waitFor(); assert.equal(await error.locator('img').count(), 0); assert.ok((await error.textContent()).includes('<img'));
  await page.locator('[data-settings-community-handle]').fill('My_Handle'); await page.keyboard.press('Enter'); await closed();
  assert.equal(await page.evaluate(() => communityProfileState.profile.handle), 'my_handle');
  record('React Community form renders server errors as text and publishes only the returned canonical handle');

  await open('password'); await page.locator('[data-settings-password-current]').fill('old-password');
  await page.locator('[data-settings-password-next]').fill('new-password'); await page.locator('[data-settings-password-confirm]').fill('mismatch');
  assert.equal(await page.locator('[data-settings-subdialog-submit="password"]').isDisabled(), true);
  assert.equal(await error.textContent(), "Passwords don't match");
  fixture.state.fail = { status: 401, data: { code: 'invalid_credentials', message: 'invalid credentials' } }; await page.locator('[data-settings-password-confirm]').fill('new-password'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#files-settings-form-error')?.textContent === 'Current password is incorrect');
  await page.locator('[data-settings-password-current]').fill('correct-password'); await page.keyboard.press('Enter'); await closed();
  assert.deepEqual(fixture.requests.filter(item => item.key === 'POST /v1/me/password').at(-1).body, { current_password: 'correct-password', new_password: 'new-password' });
  record('React password form validates matching passwords and sends only the two API credential fields after a corrected failure');

  await open('two-factor'); fixture.state.fail = { status: 401, data: { code: 'invalid_credentials', message: 'invalid credentials' } };
  await page.locator('[data-settings-two-factor-password]').fill('wrong-password'); await page.keyboard.press('Enter'); await error.waitFor();
  assert.equal(await page.locator('[data-settings-two-factor-password]').inputValue(), '');
  await page.locator('[data-settings-two-factor-password]').fill('right-password'); await page.keyboard.press('Enter'); await closed();
  await page.locator('[data-totp-code]').fill('123');
  await page.evaluate(() => renderProfileModalLayer());
  assert.equal(await page.locator('[data-totp-code]').inputValue(), '123');
  await page.locator('[data-totp-code]').fill('۱۲۳۴۵۶'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => totpState.enabled && !totpState.busy);
  await page.locator('[data-settings-action="disable-two-factor"]').click(); await page.locator('[data-settings-two-factor-password]').fill('right-password'); await page.keyboard.press('Enter'); await closed();
  assert.equal(await page.evaluate(() => totpState.enabled), false);
  assert.equal(fixture.requests.filter(item => item.key === 'DELETE /v1/auth/2fa').length, 1);
  record('React 2FA reauthentication clears rejected passwords and preserves setup, confirmation and disable handoffs');

  await open('token'); await page.locator('[data-settings-token-name]').fill('Read only');
  await page.locator('[data-settings-token-expiration]').selectOption('30-days'); await page.locator('[data-settings-token-scope="file_content:read"]').click();
  await page.locator('[data-settings-token-name]').press('Enter'); await closed();
  const token = fixture.requests.filter(item => item.key === 'POST /v1/auth/tokens').at(-1).body;
  assert.deepEqual(token.scopes, ['file_content:read']); assert.equal(token.name, 'Read only');
  assert.ok(Math.abs(Date.parse(token.expires_at) - Date.now() - 30 * 86400000) < 5000);
  assert.equal(await page.evaluate(() => securityState.lastMintedSecret), 'fixture-once-secret');
  await open('token'); assert.equal(await page.locator('[data-settings-token-name]').inputValue(), '');
  assert.equal(await page.locator('[data-settings-token-scope="file_content:read"]').getAttribute('aria-checked'), 'false');
  record('React token form sends selected scopes and expiration, transfers the one-time result and reopens with a clean draft');

  const name = page.locator('[data-settings-token-name]'); await name.fill('Preserve focus');
  await page.evaluate(() => renderProfileModalLayer(null, { preserveScroll: true })); assert.equal(await name.inputValue(), 'Preserve focus');
  assert.equal(await name.evaluate(node => node === document.activeElement), true);
  await page.locator('[data-settings-subdialog-submit="token"]').evaluate(node => node.focus());
  // Invalid submit is disabled, so wrap from the last enabled cancel button.
  await page.locator('.files-settings-subdialog-actions [data-close-settings-subdialog]').focus(); await page.keyboard.press('Tab');
  assert.equal(await page.locator('.files-settings-subdialog-close').evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Escape'); await closed();
  assert.equal(await page.locator('#files-settings-root').evaluate(node => node.inert), false);
  record('React settings forms survive background parent renders, trap keyboard focus and restore the parent modal on Escape');

  await open('community'); await page.locator('[data-settings-community-handle]').fill('late_result');
  fixture.hold(); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.querySelector('#files-settings-form-root [aria-busy="true"]'));
  // Keep a valid fixture session while changing its selected identity. Removing
  // credentials here tests an unrelated background logout/navigation race.
  await page.evaluate(() => { window.__settingsAccounts = loadAccounts(); window.__settingsProfile = { ...accountProfile }; window.__settingsContext = { workspaces: apiWorkspaces, workspaceId: apiWorkspaceId, userId: currentUserId, publicShare: publicShareFeatureEnabled }; saveAccounts([{ user_id: 'different-account', active: true, access_token: 'react-fixture-token', expires_at: Date.now() + 3600000 }]); });
  fixture.release(); await closed(); assert.equal(await page.evaluate(() => communityProfileState.profile), null);
  assert.equal(await page.locator('#files-profile-modal-layer').isHidden(), true);
  fixture.state.profile = { handle: 'my_handle', display_name: 'React migration', avatar_url: null };
  await page.evaluate(async () => { saveAccounts(window.__settingsAccounts); window.FigmigFilesReact.restoreFilesWorkspaceContext(window.__settingsContext); const p = window.__settingsProfile; window.FigmigFilesReact.acceptSettingsAccountProfile({ id: p.user_id, display_name: p.name, email: p.email, avatar_url: p.avatar, role: p.role, language: p.language }); await window.FigmigFilesReact.loadSettingsResource('community', true); });
  record('A settings response arriving after an account change cannot publish its result into the current profile');

  await open('password'); await page.locator('[data-settings-password-current]').fill('do-not-retain');
  await page.keyboard.press('Escape'); await closed(); await open('password'); assert.equal(await page.locator('[data-settings-password-current]').inputValue(), '');
  await page.setViewportSize({ width: 390, height: 844 });
  await modal.screenshot({ path: path.join(artifactDir, 'settings-password-mobile.png'), animations: 'disabled' });
  const box = await modal.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390);
  await page.keyboard.press('Escape'); await closed(); await page.locator('button[data-close-profile-modal]').click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => { window.FigmigFilesReact.acceptSettingsAccountProfile({ email: 'react@example.test' }); syncProfileChrome(); showToast('', { durationMs: 1 }); });
  record('Closing a React settings form clears credentials and its mobile layout fits the viewport');
}
